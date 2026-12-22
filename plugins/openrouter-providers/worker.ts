import { contribute, defineFacet, invalid, until, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { builtInKindOf, ModelProvider, SessionModels, type ModelId, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { admitBySessionAccess, defineExtension, GenerationTask, hook } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, type InterfaceHeld, SessionHarness, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { allowedEndpoint, fetchCatalog, isTag, layout, match, pinPayload, record, routesToOpenRouter } from "./catalog.ts";
import { type Catalog, Panel } from "./contract.ts";
import { providers } from "./plugin.ts";
import { Route } from "./state.ts";

const OPENROUTER = builtInKindOf("openrouter")!.name;
type Target = { provider: ProviderId; model: ModelId };
type Held = InterfaceHeld<typeof ModelProvider>;
const changed = () => invalid("args", "The active OpenRouter model changed. Reopen or refresh the panel.");

export default defineFacet((host, facet) => {
  let accounts = new Map<ProviderId, Held>();
  thingHarness(facet, ModelProvider, (held) => {
    accounts = new Map(held.filter((account) => account.kind === OPENROUTER && account.granted.has("use"))
      .map((account) => [account.thing, account]));
    return {};
  });

  host.serve(Panel, ({ session, conversation }, _principal, _admitted, self) => {
    const harness = self.registry(SessionHarness);
    const models = self.get(SessionModels, { workspace: session, agents: "own" });
    const id = conversationId(conversation);
    const readCatalog = async (ctx: Parameters<NonNullable<Held["ref"]["authorize"]>>[1], expected?: Target) => {
      const signal = AbortSignal.any([AbortSignal.timeout(15_000), ...(ctx.abortSignal ? [ctx.abortSignal] : [])]);
      const bounded = withAbortSignal(signal, ctx);
      const open = await until(harness, (found) => found !== undefined, bounded);
      if (open === undefined || open.closing) return undefined;
      await open.ready(bounded);
      const agent = await open.durable.conversation(id, bounded);
      const model = (await agent?.agent(bounded))?.model;
      if (model === undefined || (expected && !match(expected, { provider: model.provider, model: model.modelId }))) return undefined;
      const target = { provider: model.provider as ProviderId, model: model.modelId as ModelId };
      const account = accounts.get(target.provider);
      if (account === undefined) return undefined;
      const definition = record(await models.definition?.(target, bounded));
      const upstream = definition?.baseUrl;
      if (definition?.api !== "openai-completions" || typeof upstream !== "string" || !routesToOpenRouter(upstream)) return undefined;
      const routing = record(record(definition.compat)?.openRouterRouting);
      const configured = Array.isArray(routing?.order) ? [...new Set(routing.order.filter(isTag))].slice(0, 100) : [];
      let key: string | undefined;
      try {
        // Use the ordinary worker grant; never elevate or send credentials to the page. Roam 1.10 refuses a
        // model-less authorization for configured providers. In that case the anonymous catalog still works.
        const auth = (await account.ref.authorize?.({}, bounded))?.auth;
        if (auth?.baseUrl === undefined || auth.baseUrl.replace(/\/$/, "") === upstream.replace(/\/$/, "")) key = auth?.apiKey;
      } catch { signal.throwIfAborted(); }
      if (accounts.get(target.provider) !== account) return undefined;
      let rows;
      try {
        rows = await fetchCatalog(target.model, upstream, signal, key);
      } catch (error) {
        if (!key) throw error;
        signal.throwIfAborted();
        key = undefined;
        rows = await fetchCatalog(target.model, upstream, signal);
      }
      const current = (await agent?.agent(bounded))?.model;
      if (current === undefined || !match(target, { provider: current.provider, model: current.modelId }) ||
          accounts.get(target.provider) !== account) return undefined;
      const state = await open.durable.snapshot(Route, id, bounded);
      const pin = match(target, state?.pin) ? state!.pin : null;
      return { durable: open.durable, target, configured, pin, at: Date.now(), authenticated: Boolean(key),
        warming: account.ref.promptCache.value.warm,
        rows: rows.map((row) => ({ ...row, selectable: allowedEndpoint(routing, target, row.tag) })), signal };
    };
    return {
      load: async (_args, ctx): Promise<Catalog> => {
        const data = await readCatalog(ctx);
        if (data === undefined) return { kind: "inactive" };
        const { target, configured, pin, at, authenticated, warming, rows } = data;
        return { kind: "ready", target, configured, pinned: pin?.tag ?? null, at, authenticated, warming, rows };
      },
      pin: async ({ target, tag }, ctx) => {
        if (!isTag(tag)) throw invalid("args", "Invalid OpenRouter endpoint slug.");
        const data = await readCatalog(ctx, target);
        if (data === undefined) throw changed();
        const effectiveOrder = data.pin ? [data.pin.tag] : data.configured;
        const visible = new Set(layout(data.rows, effectiveOrder, false).map((row) => row.tag));
        if (!data.rows.some((row) => row.tag === tag && row.selectable) || !visible.has(tag)) {
          throw invalid("args", "This endpoint is not in the current shortlist or is outside the configured allowlist.");
        }
        return data.durable.commit(async (tx) => {
          const doc = await tx.doc(Route, id);
          doc.pin = { ...target, tag };
          return tag;
        }, withAbortSignal(data.signal, ctx));
      },
      reset: async ({ target }, ctx) => {
        const bounded = withAbortSignal(AbortSignal.any([AbortSignal.timeout(5_000), ...(ctx.abortSignal ? [ctx.abortSignal] : [])]), ctx);
        const open = await until(harness, (found) => found !== undefined, bounded);
        if (open === undefined || open.closing || await open.durable.conversation(id, bounded) === undefined) throw changed();
        // Reset even if the catalog is unavailable. A stale page cannot erase another model's pin.
        return open.durable.commit(async (tx) => {
          const doc = await tx.doc(Route, id);
          if (match(target, doc.pin)) doc.pin = null;
          return null;
        }, bounded);
      },
    };
  }, { admit: admitBySessionAccess(Panel), untraced: true });

  contribute(host, providers.id("worker"), (self) => {
    self.contribute(HarnessPlugins, [defineExtension({
      name: providers.id("routing"),
      hooks: [hook(GenerationTask, {
        beforeProviderRequest: async ({ model, payload }, api, ctx) => {
          if (model.api !== "openai-completions" || !routesToOpenRouter(model.baseUrl) ||
              !accounts.has(model.provider as ProviderId)) return;
          const state = await api.snapshot(Route, api.conversationId, ctx);
          const replacement = pinPayload(payload, { provider: model.provider, model: model.id }, state?.pin);
          if (replacement !== undefined) return { payload: replacement };
        },
      })],
    })]);
  });
});
