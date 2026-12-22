import { defineDoc } from "@earendil-works/pi-roam/v1/worker";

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
