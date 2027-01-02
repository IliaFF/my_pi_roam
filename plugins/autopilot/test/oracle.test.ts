import { test } from "node:test";
import assert from "node:assert/strict";
import {
  brief,
  plasmaFolder,
  plasmaGoal,
  recall,
  remember,
} from "../oracle.ts";
import type { Mission } from "../contract.ts";
const m: Mission = {
  phase: "running",
  turn: 5,
  id: "m",
  spec: { goal: "check plasma", limit: 12, minutes: 120 },
  deadline: 123,
  next: 0,
  note: "rf validation split AUC baseline unchanged",
  lastProgress: 4,
  reason: "",
};
test("route only Plasma ML path components or explicit goal prefix", () => {
  for (const path of [
    "/srv/Plasma ML",
    "C:\\work\\plasma_ml\\runs",
    "/research/plasma-ml",
    "/PlasmaML",
  ])
    assert.ok(plasmaFolder(path));
  for (const path of [
    "/research/PINNs_FP",
    "/tmp/plasma-ml-old",
    "/research/other",
  ])
    assert.ok(!plasmaFolder(path));
  assert.ok(plasmaGoal("[Plasma ML] test"));
  assert.ok(!plasmaGoal("Compare against Plasma ML"));
});
test("old evidence is found beyond recent reports; repeat is flagged and text is bounded", () => {
  const entries = Array.from({ length: 500 }, (_, i) => ({
    turn: i + 1,
    note: i === 0 ? m.note : "x".repeat(1500),
  }));
  const value = brief({ ...m, turn: 500 }, entries);
  assert.match(value, /Possible repeated checkpoint #1;/);
  assert.match(value, /#1 rf/);
  assert.ok(value.length < 3200);
  assert.match(recall(entries, "validation", 500), /#1 rf/);
});
test("new checkpoint replaces same step and leaves old snapshot intact", () => {
  const first = [{ turn: 1, note: "before" }];
  const after = remember(first, {
    id: m.id,
    kind: "progress",
    turn: 1,
    note: "after",
  });
  assert.equal(first[0].note, "before");
  assert.deepEqual(after, [{ turn: 1, note: "after" }]);
});
