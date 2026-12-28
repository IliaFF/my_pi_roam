import { MissionV1 } from "./history.ts";
import {
  allow,
  BACKGROUND_CONTEXT as bg,
  callerKeyOf,
  constant,
  contribute,
  defineFacet,
  deny,
  evolveTable,
  invalid,
  json,
  method,
  obj,
  PersonId,
  query,
  SessionId,
  type Static,
  until,
  untilAborted,
  uuidv7,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import {
  ServerRuntime,
  SessionAccess,
} from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
  ap,
  messages,
  Kind,
  names,
  Mission,
  Maybe,
  Spec,
  Report,
  Control,
  Pilot,
  TurnCheck,
} from "./contract.ts";
import {
  active,
  decide,
  label,
  limit,
  pause,
  prompt,
  report,
} from "./policy.ts";
const Switches = ap.thingValue(Kind, "switches", switchesValue(names));
const RecordSchema = obj({ session: SessionId, person: PersonId, m: Mission });
type Row = Static<typeof RecordSchema>;
const RecordV1 = obj({ session: SessionId, person: PersonId, m: MissionV1 });
const HistoryV1 = ap.table("missions", {
  version: 1,
  columns: { session: SessionId, row: json(RecordV1, { version: 1 }) },
  key: ["session"],
});
const History = evolveTable(HistoryV1, (t) =>
  t.json("row", json(RecordSchema, { version: 2, migrate: (old) => old as Row })),
);
const Engine = ap.local("engine", {
  version: 2,
  params: {},
  members: {
    start: method(
      obj({ session: SessionId, person: PersonId, spec: Spec }),
      Mission,
    ),
    status: method(obj({ session: SessionId }), Maybe),
    control: method(
      obj({ session: SessionId, person: PersonId, input: Control }),
      Mission,
    ),
    report: method(obj({ session: SessionId, r: Report }), Mission),
  },
});
function fail(text: string): never {
  throw invalid("args", text);
}
export default defineFacet((host) => {
  serveToolSwitches(host, Kind, names, Switches);
  host.serve(Engine, (_params, self) => {
    const runtime = self.registry(ServerRuntime),
      table = self.table(History),
      rows = new Map<SessionId, Row>(),
      busy = new Set<SessionId>();
    let running = false;
    async function save(row: Row) {
      if (!running) fail("Autopilot not ready");
      await self.tx(async (tx) => {
        tx.put(table, { session: row.session, row });
        return null;
      }, bg);
      rows.set(row.session, row);
      return row.m;
    }
    async function change(
      session: SessionId,
      fn: (row: Row | undefined) => Promise<Mission>,
    ) {
      if (!running || busy.has(session)) fail("Autopilot busy, retry shortly");
      busy.add(session);
      try {
        return await fn(rows.get(session));
      } finally {
        busy.delete(session);
      }
    }
    async function tick(row: Row) {
      const { session, m, person } = row;
      if (
        !active(m) ||
        busy.has(session) ||
        Date.now() < Math.min(m.next, m.deadline)
      )
        return;
      busy.add(session);
      try {
        if (Date.now() >= m.deadline) {
          await save({ ...row, m: limit(m) });
          return;
        }
        await runtime.value.host.root(
          async (ctx) => {
            const a = await ctx.get(SessionAccess, {
              session,
              callerKey: callerKeyOf({ kind: "person", person }),
            });
            const access = await until(a.answer, (v) => v !== undefined, ctx);
            if (!access?.ticks.includes("send"))
              throw Error("Permission revoked");
            const check = await ctx.get(TurnCheck, { session });
            const observation = await check.inspect(
              { expected: m.phase === "ready" ? "" : label(m) },
              ctx,
            );
            const next = decide(m, observation, Date.now());
            if (next === m) return;
            // Reserve the step before sending. On ambiguous failures stop, never resend blindly.
            await save({ ...row, m: next });
            if (next.turn === m.turn || !running) return;
            if (Date.now() >= m.deadline) {
              await save({ ...row, m: limit(next) });
              return;
            }
            const agent = await ctx.get(SessionControl, { session });
            await agent.send(
              {
                author: { kind: "plugin", plugin: ap.name, name: label(next) },
                requestId: `pilot-${next.id}-${next.turn}`,
                text: prompt(next),
                whenBusy: "followUp",
              },
              ctx,
            );
          },
          withAbortSignal(AbortSignal.timeout(12000), bg),
        );
      } catch {
        if (running)
          await save({
            ...row,
            m: pause(
              rows.get(session)?.m ?? m,
              "Ошибка доступа или доставки. Проверьте сессию.",
            ),
          });
      } finally {
        busy.delete(session);
      }
    }
    self.onLive(async (ctx) => {
      const all = await self.tx(async (tx) => {
        const loaded: Row[] = [];
        for await (const r of tx.rows(table, query(History)))
          loaded.push(r.row);
        return loaded;
      }, ctx);
      rows.clear();
      for (const r of all) rows.set(r.session, r);
      running = true;
      const timer = setInterval(() => {
        for (const r of rows.values())
          void tick(r).catch(() =>
            console.warn("Autopilot persistence error", r.session),
          );
      }, 5000);
      try {
        await untilAborted(ctx);
      } finally {
        running = false;
        clearInterval(timer);
      }
    });
    return {
      status: async ({ session }) => rows.get(session)?.m ?? null,
      start: ({ session, person, spec }) =>
        change(session, async (row) => {
          if (
            !spec.goal.trim() ||
            (row &&
              ["ready", "running", "waiting", "paused", "blocked"].includes(
                row.m.phase,
              ))
          )
            fail("Finish or cancel the existing goal first");
          const now = Date.now();
          return save({
            session,
            person,
            m: {
              spec,
              id: uuidv7(),
              phase: "ready",
              turn: 0,
              deadline: now + spec.minutes * 60000,
              next: now,
              note: "",
              lastProgress: 0,
              reason: "",
            },
          });
        }),
      control: ({ session, person, input }) =>
        change(session, async (row) => {
          if (!row || row.m.id !== input.id) fail("Mission changed");
          const m = row.m;
          if (!active(m) && m.phase !== "paused" && m.phase !== "blocked")
            fail("Mission ended");
          if (input.action === "cancel")
            return save({
              ...row,
              m: { ...m, phase: "cancelled", reason: "" },
            });
          if (input.action === "pause")
            return save({ ...row, m: pause(m, "Пауза по запросу") });
          if (active(m) || row.person !== person)
            fail("Only the original sender can resume a paused goal");
          if (m.deadline <= Date.now() || m.turn >= m.spec.limit)
            return save({ ...row, m: limit(m) });
          return save({
            ...row,
            m: {
              ...m,
              phase: "ready",
              next: Date.now(),
              lastProgress: m.turn,
              reason: "",
            },
          });
        }),
      report: ({ session, r }) =>
        change(session, async (row) => {
          if (!row) fail("No mission");
          let m: Mission;
          try {
            m = report(row.m, r, Date.now());
          } catch {
            fail("Not the active turn or invalid report");
          }
          return save({ ...row, m });
        }),
    };
  });
  contribute(host, ap.id("keep"), (self) => void self.get(Engine, {}));
  host.serve(
    Pilot,
    ({ session }, p, _a, self) => {
      const e = self.get(Engine, {});
      return {
        status: (_, ctx) => e.status({ session }, ctx),
        control: (input, ctx) =>
          p.kind === "person"
            ? e.control({ session, person: p.person, input }, ctx)
            : fail("Person only"),
        start: (spec, ctx) =>
          p.kind === "person"
            ? e.start({ session, spec, person: p.person }, ctx)
            : fail("Person only"),
        report: (r, ctx) =>
          p.kind === "worker"
            ? e.report({ session, r }, ctx)
            : fail("Worker only"),
      };
    },
    {
      admit: ({ session }, p, self) => {
        const no = deny("No access", messages.message("denied"));
        if (p.kind === "worker" && p.session === session)
          return constant(allow({}));
        if (p.kind !== "person") return constant(no);
        const a = self.get(SessionAccess, {
          session,
          callerKey: callerKeyOf({ kind: "person", person: p.person }),
        });
        return self.derive([a.answer], ([answer]) =>
          answer?.ticks.includes("send") ? allow({}) : no,
        );
      },
      untraced: true,
    },
  );
});
