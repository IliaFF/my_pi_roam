import { allow, defineFacet, deny, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, Things } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer, MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { Monitor, type Result } from "./contract.ts";
import { messages } from "./plugin.ts";
import { parse, POSIX, WINDOWS } from "./metrics.ts";

export default defineFacet((host) => {
  const cache = new Map<string, { until: number; sample: Promise<Result> }>();
  host.serve(Monitor, ({ session }, principal, _admitted, self) => {
    const caller = callerOfPrincipal(principal);
    const things = self.get(Things, {});
    const keeper = self.registry(MachineConnections);
    return {
      sample: async ({ machine }, ctx) => {
        checkMachine(machine, caller, await machineAnswer(things, session, machine, caller, ctx));
        ctx.abortSignal?.throwIfAborted();
        const last = cache.get(machine);
        if (last && last.until > Date.now()) return last.sample;
        const measure = async (): Promise<Result> => {
          const context = withAbortSignal(AbortSignal.any([AbortSignal.timeout(8000), ...(ctx.abortSignal ? [ctx.abortSignal] : [])]), ctx);
          const target = await reachMachine(things, keeper.value, session, machine, context);
          if (!target) return { kind: "offline" };
          const cmd = target.platform === "windows" ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", WINDOWS] : ["/bin/sh", "-c", POSIX];
          let stdout = "";
          const result = await target.env.exec(cmd, { timeout: 5, cwd: target.home,
            onOutput(chunk, _ctx, info) { if (info.stream === "stdout" && stdout.length < 8192) stdout += chunk.slice(0, 8192 - stdout.length); },
          }, context);
          if (!result.ok || result.value.exitCode !== 0) return { kind: "error" };
          return parse(stdout);
        };
        for (const [id, entry] of cache) if (entry.until <= Date.now()) cache.delete(id);
        const entry = { until: Date.now() + 8500, sample: measure().catch((): Result => ({ kind: "offline" })) };
        cache.set(machine, entry);
        await entry.sample;
        entry.until = Date.now() + 3000;
        return entry.sample;
      },
    };
  }, { admit: ({ session }, principal, self) => {
    const answers = givesTo(self, session, callerOfPrincipal(principal));
    return self.derive([answers], ([map]) => principal.kind === "person" && Object.hasOwn(map, session)
      ? allow({}) : deny("hostload: no session access", messages.message("denied")));
  } });
});
