import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, report } from "../policy.ts";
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
const idle = "other" as const;
const working = "busy" as const;
const answer = (m: Mission) =>
  m.turn > 0 ? ("match" as const) : ("other" as const);
const first = decide(ready, idle, 0);
const checkpoint = { id: first.id, turn: 1, note: "file checked" };
test("no start over busy user, no duplicate while working", () => {
  assert.equal(decide(ready, working, 0).phase, "paused");
  assert.equal(first.turn, 1);
  assert.equal(decide(first, working, 30000), first);
});
test("manual stop or no matching answer cannot continue", () => {
  assert.equal(decide(first, idle, 20000).phase, "paused");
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
import { tailCheck, type Event } from "../tail.ts";
function scan(...entries: Event[]) {
  const check = tailCheck();
  for (const e of entries) {
    const result = check(e);
    if (result) return result;
  }
  return "other" as const;
}
test("ongoing compaction defers, never consumes a turn or overrides deadline", () => {
  for (const m of [ready, first]) {
    assert.equal(decide(m, "compacting", 20000), m);
    assert.equal(decide(m, "compacting", m.deadline).phase, "limit");
  }
});
test("compaction before, after or around a final answer allows one next step", () => {
  for (const history of [
    ["summary", "final", "own"],
    ["final", "summary", "own"],
    ["summary", "final", "summary", ...Array(150).fill("other"), "own"],
  ] as Event[][]) {
    const next = decide(first, scan(...history), 20000);
    assert.equal(next.phase, "running");
    assert.equal(next.turn, 2);
  }
});
test("summary cannot replace a final answer or bridge a stop, reset or new input", () => {
  for (const history of [
    ["summary", "own"],
    ["summary", "other", "final", "own"],
    ["summary", "foreign", "final", "own"],
    ["final", "summary", "foreign", "own"],
    ["final", "reset", "summary", "own"],
    ["final", "summary", "final", "own"],
  ] as Event[][])
    assert.equal(decide(first, scan(...history), 20000).phase, "paused");
});

test("allow step 500 and its report but no step 501", () => {
  const step = decide({
    ...first,
    spec: { ...first.spec, limit: 500 },
    turn: 499,
    lastProgress: 499,
  }, "match", 20000);
  assert.equal(step.turn, 500);
  const updated = report(step, {
    ...checkpoint, kind: "progress", turn: 500,
  }, 21000);
  assert.equal(decide(updated, "match", 40000).phase, "limit");
});
