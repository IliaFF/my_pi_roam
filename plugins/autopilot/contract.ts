import {
  int,
  bool,
  arr,
  method,
  obj,
  oneOf,
  opt,
  Server,
  Session,
  SessionId,
  type Static,
  str,
  nul,
  union,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { autopilotPlugin as ap } from "./plugin.ts";
export { ap };
export const names = [
  "status",
  "progress",
  "wait",
  "blocked",
  "complete",
] as const;
export const Kind = ap.thing("tools", toolSwitches(names, "Autopilot"));
const en = {
  title: "Autopilot",
  open: "Open Autopilot",
  denied: "Session send permission required.",
  note: "Report progress for an active mission.",
  hidden: "Autopilot reporting unavailable.",
  status: "Status",
  progress: "Progress",
  wait: "Wait",
  blocked: "Blocked",
  complete: "Complete",
};
export const messages = ap.messages({
  en,
  ru: {
    ...en,
    open: "Autopilot: открыть",
    note: "Отчёты агента во время автономной работы.",
    denied: "Нужно право отправки в сессию.",
    hidden: "Отчёты отключены.",
    status: "Статус",
    progress: "Прогресс",
    wait: "Ожидание",
    blocked: "Препятствие",
    complete: "Завершение",
  },
});
export const MAX_TURNS = 500;
export const Spec = obj({
  goal: str({ min: 1, max: 2500 }),
  minutes: int({ min: 1, max: 1440 }),
  limit: int({ min: 1, max: MAX_TURNS }),
});
const Id = str({ min: 1, max: 64 });
export const Ref = {
  id: Id,
  turn: int({ min: 1, max: MAX_TURNS }),
  note: str({ min: 1, max: 1500 }),
};
export const Report = obj({
  ...Ref,
  kind: oneOf("progress", "blocked", "complete", "wait"),
  seconds: opt(int({ min: 30, max: 86400 })),
});
export type Report = Static<typeof Report>;
export const Mission = obj({
  id: Id,
  spec: Spec,
  phase: oneOf(
    "ready",
    "running",
    "waiting",
    "paused",
    "blocked",
    "complete",
    "limit",
    "cancelled",
  ),
  turn: int(),
  deadline: int(),
  next: int(),
  note: str(),
  lastProgress: int(),
  reason: str(),
});
export type Mission = Static<typeof Mission>;
export const Maybe = union([Mission, nul()]);
export const Control = obj({
  id: Id,
  action: oneOf("pause", "cancel", "resume"),
});
export const OracleQuery = obj({ query: opt(str({ max: 300 })) });
export const OracleBook = obj({
  mission: str(),
  entries: arr(obj({ turn: int(), note: str() })),
});
export const Pilot = ap.remote("pilot", {
  version: 3,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    start: method(Spec, Mission),
    control: method(Control, Mission),
    report: method(Report, Mission),
    status: method(obj({}), Maybe),
    oracle: method(OracleQuery, str()),
    connect: method(obj({ id: Id }), str()),
  },
});

// Only the verdict leaves the session worker, never the transcript.
export const TurnCheck = ap.remote("turn-check", {
  version: 3,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  methods: {
    plasma: method(obj({}), bool()),
    evidence: method(obj({ query: str({ max: 4200 }) }), str()),
    inspect: method(
      obj({ expected: str({ max: 100 }) }),
      oneOf("busy", "compacting", "match", "other"),
    ),
  },
});
