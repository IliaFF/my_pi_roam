import { int, obj, oneOf, str } from "@earendil-works/pi-roam/v1";
// Historical schema. Do not edit: existing databases verify its fingerprint.
const Spec = obj({
  goal: str({ min: 1, max: 2500 }),
  minutes: int({ min: 1, max: 1440 }),
  limit: int({ min: 1, max: 50 }),
});
const Id = str({ min: 1, max: 64 });
export const MissionV1 = obj({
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
