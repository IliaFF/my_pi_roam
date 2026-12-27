import {
  agentTool,
  arr,
  contribute,
  defineFacet,
  obj,
} from "@earendil-works/pi-roam/v1";
import { chord, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
  answered,
  defineTool,
  switchedTools,
  switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Kind, names, Spec, Watch, Watches, Key, wd } from "./contract.ts";
export default defineFacet((host, self) => {
  switchesTools(self, Kind, {
    description:
      "Watchdogs: wake this session on a timer, UTC schedule or local event. Only on request.",
    names,
    seed: "Watchdogs",
    scope: "main",
  });
  contribute(host, wd.id("agent"), (part) => {
    const session = part.registry(WorkerRuntime).value.session;
    switchedTools(part, Kind, [
      defineTool({
        name: agentTool(Kind.name, "start"),
        description: `Wake this session's main agent with text. Choose ONE: after (seconds >=5), every (seconds >=60), cron (5 numeric fields UTC), signalTimeout (seconds >=30; create the returned signal file on this VPS to trigger, timeout expires silently). For local probes use bash with ~/workspaces/Personal/my_pi_roam/plugins/watchdogs/probe.sh SIGNAL MODE ARGS (see --help). count defaults to 1, max 100. busy defaults to followUp. No secrets. Do not rearm automatically.`,
        parameters: Spec,
        structuredOutputSchema: Watch,
        replay: "unsafe",
        execute: async (args, _api, c) =>
          answered(
            await chord(
              async (ctx) =>
                (await ctx.get(Watches, { session })).start(args, ctx),
              c,
            ),
          ),
      }),
      defineTool({
        name: agentTool(Kind.name, "list"),
        description:
          "List watchdogs for this session. Times in Unix milliseconds.",
        parameters: obj({}),
        structuredOutputSchema: obj({ items: arr(Watch) }),
        replay: "safe",
        execute: async (_, api, c) =>
          answered({
            items: await chord(
              async (ctx) =>
                (await ctx.get(Watches, { session })).list({}, ctx),
              c,
            ),
          }),
      }),
      defineTool({
        name: agentTool(Kind.name, "cancel"),
        description: "Cancel one watchdog in this session by id.",
        parameters: Key,
        structuredOutputSchema: Watch,
        replay: "safe",
        execute: async (args, _api, c) =>
          answered(
            await chord(
              async (ctx) =>
                (await ctx.get(Watches, { session })).cancel(args, ctx),
              c,
            ),
          ),
      }),
    ]);
  });
});
