import { type Context, type defineFacet, invalid, until } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { FoldPanel } from "./contract.ts";
import { DEFAULT_SETTINGS, validSettings } from "./settings.ts";
import { CacheActivity, FoldConfig, FoldState } from "./state.ts";

export function servePanel(host: Parameters<Parameters<typeof defineFacet>[0]>[0]) {
  host.serve(FoldPanel, ({ conversation }, _principal, _admitted, self) => {
    const harness = self.registry(SessionHarness);
    const id = conversationId(conversation);
    const open = async (ctx: Context) => {
      const current = await until(harness, (found) => found !== undefined, ctx);
      if (current === undefined || current.closing || await current.durable.conversation(id, ctx) === undefined) {
        throw invalid("args", "Conversation is unavailable.");
      }
      return current.durable;
    };
    return {
      load: async (_args, ctx) => {
        const durable = await open(ctx);
        const [settings, state] = await Promise.all([
          durable.snapshot(FoldConfig, id, ctx), durable.snapshot(FoldState, id, ctx),
        ]);
        const items = Object.values(state?.folded ?? {});
        const conversation = await durable.conversation(id, ctx);
        const model = (await conversation?.agent(ctx))?.model;
        const activity = await durable.snapshot(CacheActivity, id, ctx);
        return {
          progress: model ? activity?.progress[JSON.stringify([model.provider, model.modelId])] ?? null : null,
          settings: settings ?? DEFAULT_SETTINGS,
          events: state?.events ?? 0,
          indexed: items.length,
          maskedTokens: Math.max(0, Math.floor(items.reduce((sum, item) => sum + item, 0) / 4)),
          unfolded: Object.keys(state?.pinned ?? {}).length,
        };
      },
      cache: async ({ provider, model }, ctx) => {
        const durable = await open(ctx);
        const settings = await durable.snapshot(FoldConfig, id, ctx) ?? DEFAULT_SETTINGS;
        const idleMinutes = settings.enabled ? settings.cacheIdleMinutes : 0;
        if (!settings.enabled) return { settings, idleMinutes, progress: null, reading: null };
        const activity = await durable.snapshot(CacheActivity, id, ctx);
        const key = JSON.stringify([provider, model]);
        return { settings, idleMinutes, progress: activity?.progress[key] ?? null, reading: activity?.samples[key] ?? null };
      },
      save: async (settings, ctx) => {
        if (!validSettings(settings)) throw invalid("args", "Invalid fold settings; the cold threshold cannot exceed the warm threshold.");
        const durable = await open(ctx);
        return durable.commit(async (tx) => {
          const doc = await tx.doc(FoldConfig, id);
          Object.assign(doc, settings);
          return settings;
        }, ctx);
      },
    };
  }, { admit: admitBySessionAccess(FoldPanel) });
}
