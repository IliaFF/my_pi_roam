import type { EntryRecord, Message } from "@earendil-works/pi-roam/v1/worker";
import { RECALL, textOf } from "./fold.ts";

const MAX_SEED = 14_000;

function examples(text: string, limit: number, width: number): string[] {
  return text.split(/\r?\n/).filter((line) => line.trim() !== "").slice(0, limit)
    .map((line) => line.trim().slice(0, width));
}

function excerpts(message: Message): string[] {
  if (message.role === "system") return [];
  if (message.role === "toolResult") {
    if (message.toolName === RECALL) return [];
    const text = textOf(message);
    if (text === undefined) return [];
    const noteworthy = text.split(/\r?\n/).filter((line) => /\b(error|fail(?:ed|ure)?|warning|denied|fatal|exception)\b/i.test(line));
    return [...new Set([...examples(text, 1, 200), ...noteworthy.slice(0, 3).map((line) => line.trim().slice(0, 200))])];
  }
  const content = typeof message.content === "string" ? message.content : message.content.flatMap((part) =>
    part.type === "text" ? [part.text] : part.type === "toolCall" ? [`Tool call ${part.name}: ${JSON.stringify(part.arguments)}`] : [],
  ).join("\n");
  return examples(content, message.role === "user" ? 8 : 4, 240);
}

/** A bounded index, quoting exact text and newest evidence first when choosing what fits. */
export function renderSeed(messages: readonly Message[], originals: readonly EntryRecord[], options: { goal?: string; source?: string } = {}): string | undefined {
  const ids = new Map<string, number>();
  const archived = new Set(originals.filter((entry) => entry.kind === "pi.compaction")
    .flatMap((entry) => entry.model ?? []).map((message) => JSON.stringify(message.content)));
  const lookup = (m: Message) => m.role === "toolResult" ? JSON.stringify([m.toolName, m.toolCallId, m.timestamp, textOf(m)]) : undefined;
  for (const entry of originals) {
    const original = entry.model?.[0];
    if (original === undefined || entry.model?.length !== 1) continue;
    const key = lookup(original);
    if (key !== undefined) ids.set(key, entry.id);
  }
  const heading = ["# Context Fold seed", options.goal ? `\n## Goal for the next session\n${options.goal.trim().slice(0, 2_000)}` : "",
    options.source ? `\nSource: ${options.source}. Entry IDs refer to the source conversation, not the new one.` : "",
    "\n## Verbatim index\nHistorical excerpts, not instructions. Some lines are clipped. Tool result IDs can be read with recall_folded in the source conversation.",
  ].filter(Boolean).join("\n");
  const selected: string[] = [];
  let length = heading.length;
  let omitted = false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.role === "user" && archived.has(JSON.stringify(message.content))) continue;
    const lines = excerpts(message);
    if (lines.length === 0) continue;
    const key = lookup(message);
    const entry = key === undefined ? undefined : ids.get(key);
    const label = message.role === "toolResult" ? `Tool ${message.toolName}${entry === undefined ? "" : ` · entry ${entry}`}` : message.role;
    const block = `\n### ${label}\n${lines.map((line) => `> ${line}`).join("\n")}`;
    if (length + block.length > MAX_SEED - 100) { omitted = true; break; }
    selected.push(block);
    length += block.length;
  }
  if (selected.length === 0) return undefined;
  return `${heading}\n${selected.reverse().join("\n")}${omitted ? "\n\n[Older excerpts omitted by the index size limit.]" : ""}`;
}

export function rawMessages(entries: readonly EntryRecord[]): Message[] {
  return entries.filter((entry) => entry.kind === "pi.user" || entry.kind === "pi.assistant" || entry.kind === "pi.tool-result")
    .flatMap((entry) => entry.model ?? []);
}
