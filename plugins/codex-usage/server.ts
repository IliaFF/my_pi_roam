import { defineFacet, PI_WORKSPACE, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { builtInKindOf, ModelProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { admitOwner, ServerRuntime, Things, thingAs } from "@earendil-works/pi-roam/v1/server";
import { listOffers } from "@earendil-works/pi-roam/v1/server/providers";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { Usage } from "./contract.ts";
import { fetchUsage, UNAVAILABLE, usageCache } from "./usage.ts";

const CODEX = builtInKindOf("openai-codex")!.name;
const INACTIVE = { kind: "inactive" } as const;

export default defineFacet((host) => {
  const cached = usageCache();
  host.serve(Usage, (params, _principal, _admitted, self) => {
    const runtime = self.registry(ServerRuntime);
    const asProvider = thingAs(self, ModelProvider);
    return {
      load: async ({ provider }, ctx) => {
        const budget = AbortSignal.any([AbortSignal.timeout(13_000), ...(ctx.abortSignal ? [ctx.abortSignal] : [])]);
        const context = withAbortSignal(budget, ctx);
        try {
          const choice = await ctx.get(ConversationChoice, params);
          const watched = await choice.model.watch(context);
          const model = watched.value;
          await watched.stop();
          if (model === null || model.provider !== provider) return INACTIVE;
          // Only the owner can call this method. Elevate on the server to read the selected
          // provider's ordinary per-request auth, never exposing the credential to the page.
          return await runtime.value.host.root(async (root) => {
            const things = await root.get(Things, {});
            if (await things.kindOf({ thing: provider }, root) !== CODEX) return INACTIVE;
            const offers = await root.get(SessionModels, { workspace: params.session, agents: "own" });
            if (!await listOffers(offers, model, root)) return INACTIVE;
            const held = await asProvider({ workspace: PI_WORKSPACE, thing: provider }, root);
            try {
              if (held.info?.value.method !== "oauth") return INACTIVE;
              if (held.info.value.status !== "signedIn" || held.authorize === undefined) return UNAVAILABLE;
              const authorize = held.authorize;
              return await cached(provider, async () => {
                // No configured routes or headers: only the built-in Codex OAuth request.
                const { auth } = await authorize({}, root);
                return auth.apiKey ? fetchUsage(auth.apiKey) : UNAVAILABLE;
              });
            } finally {
              held.release();
            }
          }, context);
        } catch {
          return UNAVAILABLE;
        }
      },
    };
  }, { admit: admitOwner, untraced: true });
});
