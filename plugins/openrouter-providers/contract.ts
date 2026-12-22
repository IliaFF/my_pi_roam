import { arr, bool, int, lit, method, nul, num, obj, Session, SessionId, str, type Static, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { providers } from "./plugin.ts";

const Tag = str({ min: 1, max: 160 });
const MaybeNumber = union([num({ min: 0 }), nul()]);
const Target = obj({ provider: ProviderId, model: ModelId });
const Row = obj({ tag: Tag, quantization: union([str({ max: 40 }), nul()]), cache: MaybeNumber,
  input: MaybeNumber, output: MaybeNumber, speed: MaybeNumber, eligible: bool(), selectable: bool() });
const Catalog = union([
  obj({ kind: lit("inactive") }),
  obj({ kind: lit("ready"), target: Target, rows: arr(Row), configured: arr(Tag), pinned: union([Tag, nul()]),
    at: int({ min: 0 }), authenticated: bool(), warming: bool() }),
]);
export type Catalog = Static<typeof Catalog>;

export const Panel = providers.remote("panel", {
  version: 1,
  params: { session: SessionId, conversation: ConversationKey },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  methods: {
    load: method(obj({}), Catalog),
    pin: method(obj({ target: Target, tag: Tag }), Tag),
    reset: method(obj({ target: Target }), nul()),
  },
  ticks: { read: { gives: ["load"] }, configure: { gives: ["pin", "reset"] } },
});
