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
