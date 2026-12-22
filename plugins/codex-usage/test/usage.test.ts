import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchUsage, parseUsage, usageCache } from "../usage.ts";

const now = 1_800_000_000_000;

function window(seconds: number, used: number) {
  return { limit_window_seconds: seconds, used_percent: used, reset_after_seconds: 90 };
}

const weekly = window(604_800, 14);
const hourly = window(18_000, 34);

test("maps windows by duration rather than primary/secondary position", () => {
  assert.deepEqual(parseUsage({ rate_limit: { primary_window: weekly, secondary_window: hourly } }, now), [
    { kind: "short", remaining: 66, resetAt: now + 90_000 },
    { kind: "week", remaining: 86, resetAt: now + 90_000 },
  ]);
});

test("does not invent a short window when only weekly is present", () => {
  assert.deepEqual(parseUsage({ rate_limit: { primary_window: weekly } }, now), [
    { kind: "week", remaining: 86, resetAt: now + 90_000 },
  ]);
});

test("shows Spark on its own and preserves zero remaining", () => {
  assert.deepEqual(parseUsage({
    rate_limit: { primary_window: weekly },
    additional_rate_limits: [{ limit_name: "Codex-Spark", rate_limit: { primary_window: {
      ...window(604_800, 100), reset_at: now / 1000 + 300,
    } } }],
  }, now), [
    { kind: "week", remaining: 86, resetAt: now + 90_000 },
    { kind: "spark", remaining: 0, resetAt: now + 300_000 },
  ]);
});

test("ignores malformed and unknown windows", () => {
  assert.deepEqual(parseUsage({ rate_limit: { primary_window: window(123, 80), secondary_window: window(18_000, NaN) } }), []);
  assert.deepEqual(parseUsage(null), []);
});

test("keeps auth server-side and disables redirects", async () => {
  const claims = Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "test_id" } })).toString("base64url");
  const fixture = `fixture.${claims}.fixture`;
  const result = await fetchUsage(fixture, async (url, init) => {
    assert.equal(url, "https://chatgpt.com/backend-api/wham/usage");
    assert.equal(init?.redirect, "error");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), `Bearer ${fixture}`);
    assert.equal(headers.get("chatgpt-account-id"), "test_id");
    return Response.json({ rate_limit: { primary_window: weekly }, secret: fixture });
  });
  assert.equal(result.kind, "available");
  assert.equal(JSON.stringify(result).includes(fixture), false);
});

test("does not leak upstream failures", async () => {
  assert.deepEqual(await fetchUsage("fixture", async () => new Response("secret", { status: 401 })), { kind: "unavailable" });
  assert.deepEqual(await fetchUsage("fixture", async () => { throw new Error("secret"); }), { kind: "unavailable" });
});

test("deduplicates requests per account for 30 seconds", async () => {
  let clock = now;
  const read = usageCache(() => clock);
  let calls = 0;
  const load = async () => { calls++; return { kind: "unavailable" } as const; };
  await Promise.all([read("a", load), read("a", load), read("b", load)]);
  assert.equal(calls, 2);
  clock += 30_001;
  await read("a", load);
  assert.equal(calls, 3);
});
