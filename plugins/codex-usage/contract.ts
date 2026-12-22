import { arr, int, lit, method, nul, obj, oneOf, Server, SessionId, type Static, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { codexUsage } from "./plugin.ts";

const Window = obj({
  kind: oneOf("short", "week", "spark"),
  remaining: int({ min: 0, max: 100 }),
  resetAt: union([int({ min: 0 }), nul()]),
});
export type Window = Static<typeof Window>;

const Snapshot = union([
  obj({ kind: lit("available"), windows: arr(Window) }),
  obj({ kind: lit("unavailable") }),
  obj({ kind: lit("inactive") }),
]);
export type Snapshot = Static<typeof Snapshot>;

export const Usage = codexUsage.remote("usage", {
  version: 1,
  hostAddress: () => Server(),
  admission: obj({}),
  params: { session: SessionId, conversation: ConversationKey },
  methods: { load: method(obj({ provider: ProviderId }), Snapshot) },
});
