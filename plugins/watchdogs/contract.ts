import {
  arr,
  int,
  method,
  obj,
  oneOf,
  opt,
  plugin,
  Server,
  SessionId,
  type Static,
  str,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
export const wd = plugin("local.watchdogs");
export const names = ["start", "list", "cancel"] as const;
export const Kind = wd.thing("tools", toolSwitches(names, "Watchdogs"));
export const messages = wd.messages({
  en: {
    title: "Watchdogs",
    open: "Open Watchdogs",
    denied: "Session send permission required.",
    note: "Wake this session on a timer or event.",
    hidden: "Watchdogs tools unavailable.",
    start: "Start",
    list: "List",
    cancel: "Cancel",
  },
  ru: {
    title: "Watchdogs",
    open: "Watchdogs: открыть",
    denied: "Нет права отправки в сессию.",
    note: "Пробуждение сессии по времени или событию.",
    hidden: "Инструменты Watchdogs недоступны.",
    start: "Создать",
    list: "Список",
    cancel: "Остановить",
  },
});
export const Spec = obj({
  text: str({ min: 1, max: 600 }),
  after: opt(int({ min: 5, max: 31536000 })),
  every: opt(int({ min: 60, max: 31536000 })),
  cron: opt(str({ min: 1, max: 100 })),
  signalTimeout: opt(int({ min: 30, max: 2592000 })),
  count: opt(int({ min: 1, max: 100 })),
  busy: opt(oneOf("followUp", "steer")),
});
export type Spec = Static<typeof Spec>;
export const Key = obj({ id: str({ min: 1, max: 64 }) });
export const Watch = obj({
  id: str(),
  spec: Spec,
  created: int(),
  due: int(),
  sent: int(),
  status: oneOf("waiting", "pending", "sent", "cancelled", "failed", "expired"),
  signal: str(),
  attempts: int(),
  retry: int(),
});
export type Watch = Static<typeof Watch>;
export const methods = {
  start: method(Spec, Watch),
  list: method(obj({}), arr(Watch)),
  cancel: method(Key, Watch),
};
export const Watches = wd.remote("watches", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods,
});
