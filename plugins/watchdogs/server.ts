import { mkdir, lstat, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import {
  allow,
  arr,
  BACKGROUND_CONTEXT as bg,
  callerKeyOf,
  constant,
  contribute,
  defineFacet,
  deny,
  invalid,
  json,
  method,
  obj,
  opt,
  PersonId,
  query,
  SessionId,
  type Static,
  str,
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
import { wd, messages, Kind, names, Spec, Watch, Watches } from "./contract.ts";
import { first, delivered } from "./schedule.ts";
const Switches = wd.thingValue(Kind, "switches", switchesValue(names));
const RecordSchema = obj({
  session: SessionId,
  person: opt(PersonId),
  watch: Watch,
});
type Row = Static<typeof RecordSchema>;
const History = wd.table("history", {
  version: 1,
  columns: { id: str(), row: json(RecordSchema, { version: 1 }) },
  key: ["id"],
});
const Engine = wd.local("engine", {
  version: 1,
  params: {},
  members: {
    start: method(
      obj({ session: SessionId, person: opt(PersonId), spec: Spec }),
      Watch,
    ),
    list: method(obj({ session: SessionId }), arr(Watch)),
    cancel: method(obj({ session: SessionId, id: str() }), Watch),
  },
});
const active = (w: Watch) => w.status === "waiting" || w.status === "pending";
// Event paths are generated server-side; never accept arbitrary paths from the client.
const base = join(homedir(), ".local/state/pi/watchdogs");
async function cleanup(w: Watch) {
  if (w.signal && w.signal === join(base, w.id, "ready"))
    await rm(dirname(w.signal), { recursive: true, force: true }).catch(
      () => {},
    );
}
export default defineFacet((host) => {
  serveToolSwitches(host, Kind, names, Switches);
  host.serve(Engine, (_params, self) => {
    const runtime = self.registry(ServerRuntime),
      table = self.table(History),
      rows = new Map<string, Row>(),
      busy = new Set<string>();
    let running = false;
    const own = (session: SessionId) =>
      [...rows.values()]
        .filter((r) => r.session === session)
        .map((r) => r.watch)
        .sort((a, b) => b.created - a.created);
    async function save(row: Row, remove: Watch[] = []) {
      if (!running) throw invalid("args", "Watchdogs starting");
      await self.tx(async (tx) => {
        tx.put(table, { id: row.watch.id, row });
        for (const w of remove) tx.delete(table, { id: w.id });
        return null;
      }, bg);
      for (const w of remove) rows.delete(w.id);
      rows.set(row.watch.id, row);
      if (!active(row.watch)) await cleanup(row.watch);
      return row.watch;
    }
    async function tick(row: Row) {
      let w = row.watch;
      const id = w.id,
        now = Date.now();
      if (
        !active(w) ||
        busy.has(id) ||
        now < w.retry ||
        (!w.signal && w.due > now)
      )
        return;
      busy.add(id);
      try {
        if (w.status === "waiting") {
          if (w.signal) {
            const info = await lstat(w.signal).catch(() => null);
            if (!info?.isFile() || info.mtimeMs > w.due) {
              if (now >= w.due)
                await save({ ...row, watch: { ...w, status: "expired" } });
              return;
            }
          }
          w = await save({ ...row, watch: { ...w, status: "pending" } });
        }
        const item = w;
        try {
          await runtime.value.host.root(
            async (ctx) => {
              if (row.person) {
                const access = await ctx.get(SessionAccess, {
                  session: row.session,
                  callerKey: callerKeyOf({
                    kind: "person",
                    person: row.person,
                  }),
                });
                const answer = await until(
                  access.answer,
                  (v) => v !== undefined,
                  ctx,
                );
                if (!answer?.ticks.includes("send"))
                  throw Error("Permission revoked");
              }
              if (!running) return;
              await (
                await ctx.get(SessionControl, { session: row.session })
              ).send(
                {
                  author: {
                    kind: "plugin",
                    plugin: wd.name,
                    name: "Watchdogs",
                  },
                  requestId: `watch-${id}-${item.sent}`,
                  whenBusy: item.spec.busy ?? "followUp",
                  text: `Watchdog ${id} (${item.sent + 1}/${item.spec.count ?? 1}) · ${item.signal ? "local signal" : "scheduled wake"}. Resume only the previously authorized task. Reminder: ${item.spec.text}`,
                },
                ctx,
              );
            },
            withAbortSignal(AbortSignal.timeout(15000), bg),
          );
        } catch {
          const attempts = w.attempts + 1;
          await save({
            ...row,
            watch: {
              ...w,
              attempts,
              retry: Date.now() + 10000 * attempts,
              status: attempts >= 4 ? "failed" : "pending",
            },
          });
          return;
        }
        await save({ ...row, watch: delivered(w, Date.now()) });
      } finally {
        busy.delete(id);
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
      for (const r of all) rows.set(r.watch.id, r);
      running = true;
      const scan = () => {
        for (const r of rows.values())
          void tick(r).catch(() =>
            console.warn("Watchdog persistence error", r.watch.id),
          );
      };
      const timer = setInterval(scan, 2000);
      try {
        await untilAborted(ctx);
      } finally {
        running = false;
        clearInterval(timer);
      }
    });
    return {
      list: async ({ session }) => own(session),
      start: async ({ session, person, spec }) => {
        const lock = `new:${session}`;
        if (busy.has(lock)) throw invalid("args", "Another start pending");
        busy.add(lock);
        try {
          const previous = own(session),
            created = Date.now();
          if (
            previous.filter(active).length >= 8 ||
            previous.filter((w) => created - w.created < 60000).length >= 8
          )
            throw invalid("args", "Limit: 8 active or 8 starts per minute");
          let due: number;
          try {
            due = first(spec, created);
          } catch (e) {
            throw invalid("args", String(e));
          }
          const id = uuidv7(),
            signal = spec.signalTimeout ? join(base, id, "ready") : "";
          if (signal)
            await mkdir(dirname(signal), { recursive: true, mode: 0o700 });
          const watch: Watch = {
            id,
            spec,
            signal,
            created,
            due,
            status: "waiting",
            sent: 0,
            attempts: 0,
            retry: 0,
          };
          return await save(
            { session, ...(person ? { person } : {}), watch },
            previous.filter((w) => !active(w)).slice(39),
          );
        } finally {
          busy.delete(lock);
        }
      },
      cancel: async ({ session, id }) => {
        const r = rows.get(id);
        if (!r || r.session !== session)
          throw invalid("args", "Unknown watchdog");
        if (!active(r.watch)) return r.watch;
        if (busy.has(id))
          throw invalid("args", "Delivery underway; retry shortly");
        busy.add(id);
        try {
          return await save({
            ...r,
            watch: { ...r.watch, status: "cancelled" },
          });
        } finally {
          busy.delete(id);
        }
      },
    };
  });
  contribute(host, wd.id("keep"), (self) => void self.get(Engine, {}));
  host.serve(
    Watches,
    ({ session }, p, _a, self) => {
      const e = self.get(Engine, {});
      return {
        list: (_, ctx) => e.list({ session }, ctx),
        cancel: ({ id }, ctx) => e.cancel({ session, id }, ctx),
        start: (spec, ctx) =>
          e.start(
            {
              session,
              spec,
              ...(p.kind === "person" ? { person: p.person } : {}),
            },
            ctx,
          ),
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
