import {
  allow,
  constant,
  deny,
  AssistantEntry,
  CompactionEntry,
  ResetEntry,
  until,
} from "@earendil-works/pi-roam/v1";
import {
  conversationId,
  inputAuthor,
} from "@earendil-works/pi-roam/v1/harness";
import { LiveDoc } from "@earendil-works/pi-roam/v1/worker";
import {
  SessionSettings,
  SessionHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { projectEvidence } from "./project.ts";
import { withChordHost } from "@earendil-works/pi-roam/v1/worker";
import { plasmaFolder } from "./oracle.ts";
import { OracleQuery } from "./contract.ts";
import { str } from "@earendil-works/pi-roam/v1";
import { tailCheck } from "./tail.ts";
import { TurnCheck } from "./contract.ts";
import {
  agentTool,
  contribute,
  defineFacet,
  int,
  obj,
} from "@earendil-works/pi-roam/v1";
import { chord, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
  answered,
  defineTool,
  switchedTools,
  switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Kind, names, Ref, Mission, Maybe, Pilot, ap } from "./contract.ts";
export default defineFacet((host, self) => {
  host.serve(
    TurnCheck,
    (_params, _principal, _admitted, part) => {
      const runtime = part.registry(WorkerRuntime),
        harness = part.registry(SessionHarness),
        settings = part.registry(SessionSettings);
      return {
        evidence: ({ query }, ctx) =>
          projectEvidence(
            harness.value,
            settings.value,
            query,
            withChordHost(runtime.value.host, ctx),
          ),
        plasma: async (_, ctx) => {
          const known = await until(settings, (v) => v !== undefined, ctx);
          if (!known?.known || known.ended) return false;
          const location =
            harness.value?.locations.value[known.main] ?? known.location;
          return plasmaFolder(location?.folder ?? "");
        },
        inspect: async ({ expected }, ctx) => {
          const open = await until(harness, (v) => v !== undefined, ctx);
          const known = await until(settings, (v) => v !== undefined, ctx);
          if (!open || open.closing || !known?.known || known.ended)
            throw Error("Session unavailable");
          const id = conversationId(known.main);
          return open.durable.commit(async (tx) => {
            const live = await tx.doc(LiveDoc, id);
            if (live?.run) return "busy" as const;
            if (live?.compactions?.length) return "compacting" as const;
            if (live?.runFailure || !expected) return "other" as const;
            const check = tailCheck();
            const query = { conversationId: id, order: "descending" } as const;
            let page = await tx.scanEntries(query, 16);
            for (;;) {
              for (const entry of page.items) {
                const author = inputAuthor(entry),
                  msg = entry.model?.[0];
                const verdict = check(
                  CompactionEntry.is(entry)
                    ? "summary"
                    : ResetEntry.is(entry)
                      ? "reset"
                      : author
                        ? author.kind === "plugin" &&
                          author.plugin === ap.name &&
                          author.name === expected
                          ? "own"
                          : "foreign"
                        : msg?.role === "user"
                          ? "foreign"
                          : AssistantEntry.is(entry) &&
                              msg?.role === "assistant" &&
                              msg.stopReason === "stop" &&
                              msg.content.some(
                                (p) => p.type === "text" && p.text.trim(),
                              )
                            ? "final"
                            : "other",
                );
                if (verdict) return verdict;
              }
              if (!page.next) return "other" as const;
              page = await tx.scanEntries(query, 100, page.next);
            }
          }, ctx);
        },
      };
    },
    {
      admit: (_, p) =>
        constant(p.kind === "server" ? allow({}) : deny("Server only")),
    },
  );
  switchesTools(self, Kind, {
    description:
      "Autopilot: checkpoint only an active user-started mission. No autonomous initiation.",
    names,
    seed: "Autopilot",
    scope: "main",
  });
  contribute(host, ap.id("agent"), (part) => {
    const runtime = part.registry(WorkerRuntime),
      harness = part.registry(SessionHarness),
      settings = part.registry(SessionSettings);
    const session = runtime.value.session;
    const descriptions = {
      progress:
        "Record intermediate results and next step. Allow automatic continuation.",
      complete: "End after verifying the goal. Include evidence.",
      blocked: "Pause for human input. Explain the decision needed.",
    };
    switchedTools(part, Kind, [
      defineTool({
        name: agentTool(Kind.name, "status"),
        description:
          "Read current or last mission. For Plasma ML, optional query searches mission checkpoints plus the project hypothesis map, TODO and 4 live reports. Use query map for topics. Check files before repeating work.",
        parameters: OracleQuery,
        structuredOutputSchema: obj({
          mission: Maybe,
          oracle: str(),
          evidence: str(),
        }),
        replay: "safe",
        execute: async (args, api, c) =>
          answered({
            evidence: args.query?.trim()
              ? await projectEvidence(
                  harness.value,
                  settings.value,
                  args.query,
                  withChordHost(runtime.value.host, c),
                )
              : "",
            oracle: await chord(
              async (ctx) =>
                (await ctx.get(Pilot, { session })).oracle(args, ctx),
              c,
            ),
            mission: await chord(
              async (ctx) =>
                (await ctx.get(Pilot, { session })).status({}, ctx),
              c,
            ),
          }),
      }),
      ...(["progress", "complete", "blocked"] as const).map((kind) =>
        defineTool({
          name: agentTool(Kind.name, kind),
          description: descriptions[kind],
          parameters: obj(Ref),
          structuredOutputSchema: Mission,
          replay: "unsafe",
          execute: async (args, _api, c) =>
            answered(
              await chord(
                async (ctx) =>
                  (await ctx.get(Pilot, { session })).report(
                    { ...args, kind },
                    ctx,
                  ),
                c,
              ),
            ),
        }),
      ),
      defineTool({
        name: agentTool(Kind.name, "wait"),
        description:
          "Wait before the next check, then end this turn normally. No separate watchdog required.",
        parameters: obj({ ...Ref, seconds: int({ min: 30, max: 86400 }) }),
        structuredOutputSchema: Mission,
        replay: "unsafe",
        execute: async (args, _api, c) =>
          answered(
            await chord(
              async (ctx) =>
                (await ctx.get(Pilot, { session })).report(
                  { ...args, kind: "wait" },
                  ctx,
                ),
              c,
            ),
          ),
      }),
    ]);
  });
});
