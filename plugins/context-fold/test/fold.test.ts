import assert from "node:assert/strict";
import { test } from "node:test";
import type { EntryRecord, Message, ToolResultMessage } from "@earendil-works/pi-roam/v1/worker";
import { anchor, candidates, replacement } from "../fold.ts";

const result = (id: string, patch: Partial<ToolResultMessage> = {}): ToolResultMessage => ({
  role: "toolResult", toolName: "read", toolCallId: id, timestamp: 100,
  content: [{ type: "text", text: `Overview\nwarning: keep this\n${"a".repeat(15_000)}` }],
  isError: false, ...patch,
});
const user: Message = { role: "user", timestamp: 100, content: "Keep the user's words" };
const entry = (message: Message) => ({ id: 21, model: [message] }) as unknown as EntryRecord;

test("folds only old, original-matched tool output under pressure", () => {
  const old = result("old");
  const fresh = result("fresh");
  const messages = [old, user, fresh];
  assert.equal(candidates(messages, 100_000).size, 0);
  const targets = candidates(messages, 8_000);
  assert.equal(targets.size, 1);
  assert.equal(anchor(targets, entry(fresh)), undefined);
  assert.equal(anchor(targets, entry(result("old", { content: [{ type: "text", text: "edited" }] }))), undefined);
  const match = anchor(targets, entry(old))!;
  const folded = replacement(match.target, match.id);
  assert.equal(folded.role, "toolResult");
  if (folded.role !== "toolResult") assert.fail("Expected a tool result");
  assert.equal(folded.toolCallId, old.toolCallId);
  assert.equal(folded.content[0]?.type, "text");
  if (folded.content[0]?.type === "text") {
    assert.match(folded.content[0].text, /recall_folded\(\{"entry":21\}\)/);
    assert.match(folded.content[0].text, /warning: keep this/);
    assert.ok(folded.content[0].text.length < 1_000);
  }
  assert.deepEqual(messages, [result("old"), user, result("fresh")]);
});

test("does not fold errors, images, ambiguous IDs, or recent results", () => {
  const error = result("error", { isError: true });
  const image = result("image", { content: [...result("text").content, { type: "image", mimeType: "image/png", data: "test" }] });
  const duplicate = result("duplicate");
  assert.equal(candidates([error, image, duplicate, duplicate, user, result("fresh")], 8_000).size, 0);
  assert.equal(candidates([user, result("fresh"), result("other-fresh")], 8_000).size, 0);
});

test("seed uses active replacement text and anchors only unmodified originals", async () => {
  const { renderSeed } = await import("../seed.ts");
  const old = result("old");
  const edited = result("old", { content: [{ type: "text", text: "replacement visible in context" }] });
  const seed = renderSeed([user, edited], [entry(old)], { goal: "Keep the reproduction small" })!;
  assert.match(seed, /Keep the reproduction small/);
  assert.match(seed, /> replacement visible in context/);
  assert.doesNotMatch(seed, /warning: keep this|· entry 21/);
  assert.match(renderSeed([old], [entry(old)])!, /· entry 21/);
});

test("seed preserves a fixed size and clips older excerpts", async () => {
  const { renderSeed } = await import("../seed.ts");
  const long = Array.from({ length: 300 }, (_, i) => ({ ...user, content: `${i}: ${"x".repeat(250)}` }));
  const seed = renderSeed(long, [])!;
  assert.ok(seed.length <= 14_000);
  assert.match(seed, /299:/);
  assert.match(seed, /Older excerpts omitted/);
});

test("warm ladder batches changes and the hard budget can still trigger immediately", async () => {
  const { shouldFold } = await import("../fold.ts");
  assert.equal(shouldFold(44_000, 20_000, 100_000, true, false), false);
  assert.equal(shouldFold(46_000, 11_000, 100_000, true, false), false);
  assert.equal(shouldFold(46_000, 12_000, 100_000, true, false), true);
  assert.equal(shouldFold(76_000, 1_000, 100_000, true, true), true);
  assert.equal(shouldFold(26_000, 1_000, 100_000, false, false), true);
  assert.equal(shouldFold(80_000, 0, 100_000, true, true), false);
});

test("steering after a tool round does not make its fresh results eligible", () => {
  const assistant = { role: "assistant", content: [{ type: "toolCall", id: "fresh", name: "read", arguments: {} }] } as Message;
  const fresh = result("fresh");
  const targets = candidates([assistant, fresh, result("fresh-other"), user, result("newest")], 8_000);
  assert.equal(anchor(targets, entry(fresh)), undefined);
});

test("an earlier compaction summary is archival, not quoted into the new index", async () => {
  const { renderSeed } = await import("../seed.ts");
  const old = { ...user, content: "previous synthetic summary" };
  const archived = { ...entry(old), kind: "pi.compaction" };
  const seed = renderSeed([old, user], [archived])!;
  assert.match(seed, /Keep the user's words/);
  assert.doesNotMatch(seed, /previous synthetic summary/);
});

test("custom thresholds affect the ladder; inconsistent settings are rejected", async () => {
  const { shouldFold } = await import("../fold.ts");
  const { DEFAULT_SETTINGS, validSettings } = await import("../settings.ts");
  const configured = { ...DEFAULT_SETTINGS, warmPercent: 60, stepPercent: 5 };
  assert.equal(validSettings(configured), true);
  assert.equal(validSettings({ ...configured, coldPercent: 65 }), false);
  assert.equal(validSettings({ ...configured, tailTokens: NaN }), false);
  assert.equal(shouldFold(59_000, 6_000, 100_000, true, false, configured), false);
  assert.equal(shouldFold(60_000, 6_000, 100_000, true, false, configured), true);
});

test("removes only old unsigned thinking without touching the transcript or tool calls", () => {
  const signed = { type: "thinking", thinking: "s".repeat(3_000), thinkingSignature: "signed" };
  const encrypted = { type: "thinking", thinking: "e".repeat(3_000), redacted: true };
  const unsigned = { type: "thinking", thinking: "u".repeat(3_000) };
  const tool = { type: "toolCall", name: "read", id: "old", arguments: { path: "test.txt" } };
  const assistant = { role: "assistant", timestamp: 100, content: [unsigned, signed, encrypted, tool] } as Message;
  const latest = { ...assistant, timestamp: 101 } as Message;
  const targets = candidates([assistant, result("old"), latest, result("newest")], 8_000);
  const match = anchor(targets, entry(assistant))!;
  assert.deepEqual(replacement(match.target, match.id).content, [signed, encrypted, tool]);
  assert.equal(anchor(targets, entry(latest)), undefined);
  assert.deepEqual(assistant.content, [unsigned, signed, encrypted, tool]);
});

test("recoverable spills come from recognized runtime metadata, not arbitrary paths or stdout", async () => {
  const { spillOf } = await import("../spill.ts");
  assert.equal(spillOf("bash", { structuredOutput: { fullOutputPath: "/tmp/tmp-h7R/pi-output-123.log" } }), "/tmp/tmp-h7R/pi-output-123.log");
  assert.equal(spillOf("bash", { structuredOutput: { fullOutputPath: "/etc/passwd" } }), undefined);
  assert.equal(spillOf("bash", { structuredOutput: { fullOutputPath: "/tmp/../x/pi-output-123.log" } }), undefined);
  assert.equal(spillOf("codemode", { details: { fullOutputPath: "/tmp/pi-codemode-abc/output.txt" } }), "/tmp/pi-codemode-abc/output.txt");
  assert.equal(spillOf("arbitrary", { details: { fullOutputPath: "/tmp/pi-codemode-abc/output.txt" } }), undefined);
});

test("cache advisory uses last observed cache reads and estimates the incremental catalog price", async () => {
  const { rebuildEstimate, mayHaveExpired } = await import("../cache.ts");
  const usage = { input: 10_000, cacheRead: 40_000, cacheWrite: 5_000 };
  const cost = { input: 2, cacheRead: 0.2, tiers: [{ inputTokensAbove: 50_000, input: 4, cacheRead: 0.4 }] };
  const estimate = rebuildEstimate(usage, cost);
  assert.equal(estimate, 144_000);
  assert.equal(rebuildEstimate(usage, { input: 0, cacheRead: 0 }), null);
  const reading = { at: 1_000, cachedTokens: usage.cacheRead, addedMicros: estimate };
  assert.equal(mayHaveExpired(reading, 30, 1_800_999), false);
  assert.equal(mayHaveExpired(reading, 30, 1_801_000), true);
  assert.equal(mayHaveExpired(reading, 0, 9_000_000), false);
  assert.equal(mayHaveExpired({ ...reading, cachedTokens: 0 }, 30, 9_000_000), false);
  assert.equal(mayHaveExpired(null, 30, 9_000_000), false);
});
