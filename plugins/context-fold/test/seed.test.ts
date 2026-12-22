import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { EntryRecord, Message, ToolResultMessage } from "@earendil-works/pi-roam/v1/worker";
import { receiveSeed, stageSeed } from "../handoff-draft.ts";
import { rawMessages, renderSeed } from "../seed.ts";

const user = (content: string): Message => ({ role: "user", timestamp: 100, content });
const result = (text: string): ToolResultMessage => ({
  role: "toolResult", toolName: "bash", toolCallId: "tool", timestamp: 100, isError: false, content: [{ type: "text", text }],
});
const entry = (id: number, kind: string, message: Message) => ({ id, kind, model: [message] }) as unknown as EntryRecord;

test("literal index identifies files, commands, diagnostic evidence, tokens and recovery spans", () => {
  const calls = { role: "assistant", content: [
    { type: "thinking", thinking: "secret reasoning" },
    { type: "toolCall", id: "edit", name: "edit", arguments: { path: "src/module.ts" } },
    { type: "toolCall", id: "tool", name: "bash", arguments: { command: "npm test\nmake check" } },
  ] } as Message;
  const output = result(`starting\n${"x".repeat(800)}npm ERR! failed to load\nTypeError: runCheck returned 123.45\nexit code: 9`);
  const entries = [entry(1, "pi.user", user('<sender kind="person"/>\nCheck this')), entry(2, "pi.assistant", calls), entry(3, "pi.tool-result", output)];
  const seed = renderSeed(rawMessages(entries), entries)!;
  assert.equal(seed, renderSeed(rawMessages(entries), entries));
  assert.match(seed, /## User messages\n> Check this/);
  assert.match(seed, /## Files touched.*\n> edit: src\/module.ts/);
  assert.match(seed, /## Commands.*\n> bash: npm test\n> make check/);
  assert.match(seed, /## Errors and risks\n> bash · entry 3 · line 2\n> x+npm ERR! failed to load/);
  assert.match(seed, /> exit code: 9/);
  assert.match(seed, /## Identifiers[^#]*> runCheck/);
  assert.match(seed, /## Numbers\n> 123.45/);
  assert.match(seed, /entry 3 · 4 lines/);
  assert.doesNotMatch(seed, /secret reasoning|<sender/);
});

test("bounded decisions survive repeated compactions without quoting the synthetic index", () => {
  let prior = "## Key Decisions\n- Use the stable API\n## Next Steps\nArchived prose";
  for (let i = 0; i < 4; i++) {
    const summary = user(`<summary>\n${prior}\n</summary>`);
    prior = renderSeed([summary, user(`Task ${i}`)], [entry(i + 1, "pi.compaction", summary)])!;
    assert.match(prior, /## Decisions\n> - Use the stable API/);
    assert.equal(prior.match(/Context Fold seed/g)?.length, 1);
    assert.doesNotMatch(prior, /Archived prose|<summary>/);
  }
});

test("independent budgets keep older risks and skip pre-reset work, ambiguous handles and recall echoes", () => {
  const output = result("before\npermission denied");
  const entries = [entry(1, "pi.user", user("old request")), entry(2, "pi.reset", user("new task")),
    entry(3, "pi.tool-result", output), entry(4, "pi.tool-result", output),
    entry(5, "pi.tool-result", { ...result("warning: echo"), toolName: "recall_folded" })];
  const noise = Array.from({ length: 250 }, (_, i) => result(`${i} ${"z".repeat(300)}`));
  const seed = renderSeed([...rawMessages(entries), ...noise], entries, { goal: "a".repeat(2000), source: "b".repeat(2000) })!;
  assert.ok(seed.length <= 14_000);
  assert.match(seed, /new task/);
  assert.match(seed, /permission denied/);
  assert.doesNotMatch(seed, /old request|echo|· entry/);
});

test("handoff reaches only one matching composer, in either mount order, and expires", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const a = "a" as SessionId;
  const b = "b" as SessionId;
  const received: string[] = [];
  stageSeed(b, "late");
  const stop = receiveSeed(a, (text) => received.push(text));
  const other = receiveSeed(a, (text) => received.push(text));
  stageSeed(a, "early");
  receiveSeed(b, (text) => received.push(text))();
  stop(); other();
  stageSeed(a, "stale");
  t.mock.timers.tick(86_400_000);
  receiveSeed(a, (text) => received.push(text))();
  assert.deepEqual(received, ["early", "late"]);
});

test("draft stays scoped to the intended person and survives a failed insert", () => {
  const id = "new" as SessionId;
  const received: string[] = [];
  stageSeed(id, "private seed", "owner");
  receiveSeed(id, (text) => received.push(text), "other")();
  assert.equal(received.length, 0);
  receiveSeed(id, () => { throw new Error("not mounted"); }, "owner")();
  receiveSeed(id, (text) => received.push(text), "owner")();
  receiveSeed(id, (text) => received.push(text), "owner")();
  assert.deepEqual(received, ["private seed"]);
});
