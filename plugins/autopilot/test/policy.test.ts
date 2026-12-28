import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, label, report } from "../policy.ts";
import type { Mission } from "../contract.ts";
const ready: Mission = {
  phase: "ready",
  id: "mission",
  spec: { goal: "check", minutes: 10, limit: 4 },
  turn: 0,
  deadline: 600000,
  next: 0,
  note: "",
  lastProgress: 0,
  reason: "",
};
const idle = { state: "idle", answers: [] } as const;
const working = { state: "working", answers: [] } as const;
const answer = (m: Mission) =>
  ({
    state: "idle",
    answers: [
      { author: { kind: "plugin", plugin: "local.autopilot", name: label(m) } },
    ],
  }) as const;
const first = decide(ready, idle, 0);
const checkpoint = { id: first.id, turn: 1, note: "file checked" };
test("no start over busy user, no duplicate while working", () => {
  assert.equal(decide(ready, working, 0).phase, "paused");
  assert.equal(first.turn, 1);
  assert.equal(decide(first, working, 30000), first);
});
test("manual stop, error, unrelated answer or stale author cannot continue", () => {
  for (const state of [
    idle,
    answer(ready),
    { state: "idle" as const, answers: [{ author: { kind: "person" } }] },
  ])
    assert.equal(decide(first, state, 20000).phase, "paused");
});
test("continue after checkpoint, then finish without a further turn", () => {
  const m = report(first, { ...checkpoint, kind: "progress" }, 1000);
  const second = decide(m, answer(m), 20000);
  assert.equal(second.turn, 2);
  const done = report(
    second,
    { ...checkpoint, kind: "complete", turn: 2 },
    21000,
  );
  assert.equal(decide(done, answer(second), 50000), done);
});
test("timed wait survives serialization", () => {
  const wait = report(
    first,
    { ...checkpoint, kind: "wait", seconds: 60 },
    20000,
  );
  assert.equal(decide(wait, answer(first), 79000), wait);
  assert.equal(
    decide(JSON.parse(JSON.stringify(wait)), answer(first), 80000).turn,
    2,
  );
});
test("stalled, blocked, paused and cancelled missions do not run", () => {
  const second = decide(first, answer(first), 20000);
  assert.equal(decide(second, answer(second), 40000).phase, "paused");
  for (const phase of ["blocked", "paused", "cancelled"] as const) {
    const m = { ...first, phase };
    assert.equal(decide(m, answer(m), 20000), m);
  }
});
test("time and step ceilings, stale reports", () => {
  assert.equal(decide(first, answer(first), 600000).phase, "limit");
  assert.equal(
    decide(
      { ...first, spec: { ...ready.spec, limit: 1 } },
      answer(first),
      20000,
    ).phase,
    "limit",
  );
  assert.throws(() =>
    report(first, { ...checkpoint, turn: 2, kind: "complete" }, 500),
  );
  assert.throws(() =>
    report(first, { ...checkpoint, id: "other", kind: "progress" }, 500),
  );
});
