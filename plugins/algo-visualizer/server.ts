import {
  callerKeyOf,
  defineFacet,
  forbidden,
  invalid,
  sessionOf,
  str,
  until,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
  callerKey,
  Gives,
  ServerRuntime,
  SessionAccess,
  thingServer,
  WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import {
  SessionControl,
  SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { algo } from "./plugin.ts";
import { MapKind, messages, Question } from "./contract.ts";
import { validateSnapshot } from "./snapshot.mjs";

const Store = algo.thingValue(MapKind, "snapshot", {
  version: 1,
  schema: str(),
  empty: "",
});
function decode(base64: string) {
  try {
    const bytes = Buffer.from(base64, "base64");
    if (bytes.toString("base64") !== base64) throw new Error("Invalid base64");
    const snapshot = JSON.stringify(
      validateSnapshot(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      ),
    );
    if (Buffer.byteLength(snapshot) > 3 * 1024 * 1024)
      throw new Error("Output too large");
    return snapshot;
  } catch {
    throw invalid("args", "Invalid algorithm snapshot", {
      message: messages.message("bad"),
    });
  }
}

export default defineFacet((host) => {
  thingServer(host, MapKind, {
    values: [Store],
    making: async ({ thing, input }, ctx) => {
      await Store.start(thing, decode(input.base64), ctx);
    },
    implement: ({ thing, self, workspace, caller }) => {
      const store = Store.at(self, thing);
      const given = self.get(Gives, {
        workspace,
        callerKey: callerKeyOf(caller),
      }).answers;
      const place = self.get(WorkspaceKindOf, { workspace }).kind;
      const runtime = self.registry(ServerRuntime);
      return {
        snapshot: () => store.value,
        getSnapshot: async (_args, ctx) => ({
          snapshot: await until(store.value, () => true, ctx),
        }),
        replace: async ({ base64 }, ctx) => {
          const next = decode(base64);
          await store.update(() => next, ctx);
          return null;
        },
        // As with document comments, only the signed-in person may send, and only
        // to the map's own session while both the map and Send remain available.
        ask: async ({ text, requestId }, ctx) => {
          const principal = ctx.principal;
          if (principal?.kind !== "person")
            throw forbidden("Only people can send questions");
          if (
            (await until(given, () => true, ctx))[thing]?.depth !== 0 ||
            (await until(place, () => true, ctx)) !== SessionWorkspace.name
          )
            throw invalid("args", "Not a session map", {
              message: messages.message("session"),
            });
          const session = sessionOf(workspace);
          const access = await ctx.get(SessionAccess, {
            session,
            callerKey: callerKey(principal),
          });
          const lost = new AbortController(),
            watching = new AbortController();
          const stop = () => lost.abort();
          const sends = (now?: { readonly ticks: readonly string[] } | null) =>
            now?.ticks.includes("send") === true;
          try {
            if (!sends(await until(access.answer, (x) => x !== undefined, ctx)))
              throw forbidden("Send unavailable");
            const watch = withAbortSignal(watching.signal, ctx);
            void until(access.answer, (x) => !sends(x), watch).then(stop, stop);
            void until(given, (x) => x[thing]?.depth !== 0, watch).then(
              stop,
              stop,
            );
            await runtime.value.host.root(
              async (root) =>
                (await root.get(SessionControl, { session })).send(
                  {
                    text: `Algo Visualizer (map ${thing}):\n${text}`,
                    author: {
                      kind: "person",
                      person: principal.person,
                      name: principal.name,
                    },
                    entry: { kind: Question.kind, data: { map: thing, text } },
                    requestId: `${thing}:${requestId}`,
                    whenBusy: "followUp",
                  },
                  root,
                ),
              withAbortSignal(lost.signal, ctx),
            );
          } finally {
            watching.abort();
            access.release();
          }
          return null;
        },
      };
    },
  });
});
