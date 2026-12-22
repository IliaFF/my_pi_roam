import { bool, int, method, nul, obj, oneOf, opt, Session, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { contextFold } from "./plugin.ts";

export const SettingsValue = obj({
  confirmCold: bool(), aggressive: bool(), footer: oneOf("full", "compact", "off"),
  budgetPercent: int({ min: 10, max: 100 }), budgetCap: int({ min: 0, max: 10_000_000 }),
  expiryMinutes: int({ min: 0, max: 1440 }),
  enabled: bool(),
  compaction: oneOf("index", "native"),
  coldPercent: int({ min: 5, max: 75 }),
  warmPercent: int({ min: 5, max: 75 }),
  stepPercent: int({ min: 1, max: 50 }),
  tailTokens: int({ min: 500, max: 100_000 }),
  cacheIdleMinutes: int({ min: 0, max: 1440 }),
});

const N = int({ min: 0 });
const ProgressValue = union([obj({
  window: N, masked: N, pending: N, folded: bool(), events: N, tokens: N, input: N, read: N, warm: bool(),
  awaitingRead: N, wireWarning: bool(), coldAt: N, coldTokens: N, streak: bool(), maskedTotal: N, writeTotal: N, unknownWrites: bool(), lastTask: N, compactAt: opt(N),
}), nul()]);
export const FoldPanel = contextFold.remote("panel", {
  version: 6,
  params: { session: SessionId, conversation: ConversationKey },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  methods: {
    load: method(obj({}), obj({ progress: ProgressValue, settings: SettingsValue, events: int({ min: 0 }), indexed: int({ min: 0 }),
      maskedTokens: int({ min: 0 }), unfolded: int({ min: 0 }) })),
    cache: method(obj({ provider: str({ min: 1, max: 256 }), model: str({ min: 1, max: 512 }) }), obj({
      settings: SettingsValue, progress: ProgressValue,
      idleMinutes: int({ min: 0, max: 1440 }),
      reading: union([obj({ at: int({ min: 0 }), cachedTokens: int({ min: 0 }), addedMicros: union([int({ min: 0 }), nul()]) }), nul()]),
    })),
    save: method(SettingsValue, SettingsValue),
  },
  ticks: { read: { gives: ["load", "cache"] }, configure: { gives: ["save"] } },
});
