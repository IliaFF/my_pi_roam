import { defineDoc } from "@earendil-works/pi-roam/v1/worker";
import type { Progress } from "./progress.ts";
import type { CacheReading } from "./cache.ts";
import { DEFAULT_SETTINGS, type FoldSettings } from "./settings.ts";

export const FoldState = defineDoc<{ pinned: Record<string, true>; folded: Record<string, number>; events: number }>({
  kind: "local.contextfold.state",
  version: 2,
  scope: "conversation",
  history: "latest",
  fork: "initial",
  initial: () => ({ pinned: {}, folded: {}, events: 0 }),
  migrate: (value) => ({ pinned: (value.pinned ?? {}) as Record<string, true>, folded: {}, events: 0 }),
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= 31,
});

export const FoldConfig = defineDoc<FoldSettings>({
  kind: "local.contextfold.settings",
  version: 3,
  scope: "conversation",
  history: "latest",
  fork: "current",
  initial: () => ({ ...DEFAULT_SETTINGS }),
  migrate: (value) => ({ ...DEFAULT_SETTINGS, ...value }) as FoldSettings,
  checkpointWhen: () => true,
});

export const CacheActivity = defineDoc<{ samples: Record<string, CacheReading>; progress: Record<string, Progress> }>({
  kind: "local.contextfold.cache-activity",
  version: 3,
  scope: "conversation",
  history: "latest",
  fork: "initial",
  initial: () => ({ samples: {}, progress: {} }),
  migrate: (value) => ({ samples: (value.samples ?? {}) as Record<string, CacheReading>, progress:
    Object.fromEntries(Object.entries((value.progress ?? {}) as Record<string, Progress>).map(([key, p]) =>
      [key, { ...p, awaitingRead: 0, wireWarning: false }])) }),
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= 15,
});
