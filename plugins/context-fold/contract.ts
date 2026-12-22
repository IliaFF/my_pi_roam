import { bool, int, method, obj, oneOf, Session, SessionId } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { contextFold } from "./plugin.ts";

export const SettingsValue = obj({
  enabled: bool(),
  compaction: oneOf("index", "native"),
  coldPercent: int({ min: 5, max: 75 }),
  warmPercent: int({ min: 5, max: 75 }),
  stepPercent: int({ min: 1, max: 50 }),
  tailTokens: int({ min: 500, max: 100_000 }),
});

export const FoldPanel = contextFold.remote("panel", {
  version: 1,
  params: { session: SessionId, conversation: ConversationKey },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  methods: {
    load: method(obj({}), obj({ settings: SettingsValue, events: int({ min: 0 }), indexed: int({ min: 0 }),
      maskedTokens: int({ min: 0 }), unfolded: int({ min: 0 }) })),
    save: method(SettingsValue, SettingsValue),
  },
  ticks: { read: { gives: ["load"] }, configure: { gives: ["save"] } },
});
