import { defineDoc } from "@earendil-works/pi-roam/v1/worker";
import type { Pin } from "./catalog.ts";

export const Route = defineDoc<{ pin: Pin | null }>({
  kind: "local.openrouter-providers.route",
  scope: "conversation",
  version: 1,
  history: "latest",
  fork: "initial",
  initial: () => ({ pin: null }),
  checkpointWhen: () => true,
});
