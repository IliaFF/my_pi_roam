import { test } from "node:test";
import assert from "node:assert/strict";
import { observe, limits, gauge, budgetAction } from "../progress.ts";
import { DEFAULT_SETTINGS } from "../settings.ts";
import { shouldFold } from "../fold.ts";

const turn = { window: 100_000, masked: 3000, pending: 900, folded: false, events: 0 };
const usage = { cacheRead: 0, input: 31_000, output: 100, cacheWrite: 0 };

test("ignore first, intermediate and post-fold responses; one cold notice per streak", () => {
  const first = observe(undefined, turn, usage, 1, 100, true, false);
  assert.equal(first.coldAt, 0);
  const tool = observe(first, turn, usage, 2, 200, false, true);
  assert.equal(tool.coldAt, 0);
  const postFold = observe(tool, { ...turn, folded: true }, usage, 3, 300, true, true);
  assert.equal(postFold.coldAt, 0);
  assert.equal(postFold.unknownWrites, true);
  const cold = observe(postFold, turn, usage, 4, 400, true, true);
  assert.equal(cold.coldAt, 400);
  const again = observe(cold, turn, usage, 5, 500, true, true);
  assert.equal(again.coldAt, 400);
  const warm = observe(again, turn, { ...usage, cacheRead: 5000 }, 6, 600, true, true);
  assert.equal(warm.coldAt, 0);
  assert.equal(observe(warm, turn, usage, 7, 700, true, true).coldAt, 700);
});

test("fold cost totals are scoped to the fold request and count each task once", () => {
  const first = observe(undefined, { ...turn, folded: true }, { ...usage, cacheWrite: 2000 }, 1, 100, true, false);
  const next = observe(first, turn, { ...usage, cacheWrite: 9000 }, 2, 200, true, true);
  assert.equal(next.maskedTotal, 6000);
  assert.equal(next.writeTotal, 2000);
  assert.equal(observe(next, turn, usage, 2, 300, true, true), next);
});

test("gauge identifies threshold, step, and irreducible budget", () => {
  const p = observe(undefined, turn, { ...usage, cacheRead: 10_000 }, 1, 100, true, false);
  assert.match(gauge({ ...p, masked: 0 }, DEFAULT_SETTINGS, false), /45%/);
  assert.match(gauge({ ...p, events: 1 }, DEFAULT_SETTINGS, false), /900\/12K/);
  assert.match(gauge({ ...p, pending: 0, tokens: 80_000 }, DEFAULT_SETTINGS, false), /over budget/);
});

test("aggressive sizes thresholds by budget; expiry and cap are independent triggers", () => {
  const settings = { ...DEFAULT_SETTINGS, aggressive: true };
  assert.deepEqual(limits(100_000, true, settings), { budget: 75_000, threshold: 33_750, step: 9000 });
  assert.equal(shouldFold(20_000, 2500, 100_000, true, false, settings, true), true);
  assert.equal(shouldFold(20_000, 2500, 100_000, true, false, DEFAULT_SETTINGS, true), false);
  assert.equal(shouldFold(200_001, 100, 1_000_000, true, false, DEFAULT_SETTINGS), true);
});

test("wire advisory waits for usage and flags a full pre-fold cache hit only after a fold", () => {
  const first = observe(undefined, turn, usage, 1, 100, true, false);
  const empty = observe(first, { ...turn, folded: true }, { ...usage, input: 0 }, 2, 200, false, true);
  assert.equal(empty.wireWarning, false);
  const full = { ...usage, cacheRead: first.input };
  assert.equal(observe(empty, turn, full, 3, 300, true, true).wireWarning, true);
  assert.equal(observe(first, turn, full, 2, 200, true, true).wireWarning, false);
});

test("budget compaction waits for folding, suppresses repeats and rearms", () => {
  const p = observe(undefined, { ...turn, pending: 0 }, { ...usage, input: 74900 }, 1, 100, false, false);
  assert.equal(budgetAction(p, DEFAULT_SETTINGS, false), "compact");
  assert.equal(budgetAction({ ...p, pending: 1 }, DEFAULT_SETTINGS, false), "skip");
  assert.equal(budgetAction(p, DEFAULT_SETTINGS, true), "skip");
  assert.equal(budgetAction(p, { ...DEFAULT_SETTINGS, enabled: false }, false), "skip");
  const next = observe({ ...p, compactAt: p.tokens }, { ...turn, pending: 0 }, { ...usage, input: 80000 }, 2, 200, true, true);
  assert.equal(budgetAction(next, DEFAULT_SETTINGS, false), "skip");
  assert.equal(budgetAction({ ...next, tokens: 82500 }, DEFAULT_SETTINGS, false), "compact");
  assert.equal(budgetAction({ ...next, tokens: 74000 }, DEFAULT_SETTINGS, false), "rearm");
});
