import { test } from "node:test";
import assert from "node:assert/strict";
import { cronNext, delivered, first } from "../schedule.ts";
const t = Date.parse("2026-12-25T09:00:00Z");
test("UTC cron: range, step, weekend, leap day", () => {
  assert.equal(cronNext("0 9 * * 1-5", t), t + 3 * 86400000);
  assert.equal(cronNext("*/15 * * * *", t), t + 900000);
  assert.equal(cronNext("0 9 * * 7", t), t + 2 * 86400000);
  assert.equal(cronNext("0 0 29 2 *", t), Date.parse("2028-02-29T00:00Z"));
});
test("invalid schedules", () => {
  for (const expr of [
    "*/0 * * * *",
    "1 -2 * * *",
    "* * 30 2 *",
    "* * *",
    "5 80 * * *",
  ])
    assert.throws(() => cronNext(expr, t));
  assert.throws(() => first({ text: "x", after: 10, every: 60 }, t));
  assert.throws(() => first({ text: "x", after: 10, count: 2 }, t));
});
test("coalesce missed intervals and stop at count", () => {
  const w = delivered(
    {
      spec: { text: "x", every: 60, count: 2 },
      due: t,
      created: t - 60000,
      sent: 0,
      id: "1",
      signal: "",
      retry: 0,
      attempts: 0,
      status: "pending",
    },
    t + 310000,
  );
  assert.equal(w.due, t + 360000);
  assert.equal(delivered(w, w.due).status, "sent");
  assert.equal(first({ text: "x", after: 10 }, t), t + 10000);
});
