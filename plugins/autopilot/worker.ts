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
  switchesTools(self, Kind, {
    description:
      "Autopilot: checkpoint only an active user-started mission. No autonomous initiation.",
    names,
    seed: "Autopilot",
    scope: "main",
  });
  contribute(host, ap.id("agent"), (part) => {
    const session = part.registry(WorkerRuntime).value.session;
    const descriptions = {
      progress:
        "Record intermediate results and next step. Allow automatic continuation.",
      complete: "End after verifying the goal. Include evidence.",
      blocked: "Pause for human input. Explain the decision needed.",
    };
    switchedTools(part, Kind, [
      defineTool({
        name: agentTool(Kind.name, "status"),
        description: "Read this session’s current or last mission.",
        parameters: obj({}),
        structuredOutputSchema: obj({ mission: Maybe }),
        replay: "safe",
        execute: async (_, api, c) =>
          answered({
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
