import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { defineDoc, type ExecutionEnv, type HookApi, type ToolExecutionResult, type ToolHookCall } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";

import { spillOf } from "./spill.ts";

const MAX_FILE_BYTES = 1_048_576;
const MAX_STORED_CHARS = 2_000_000;

export type ArchivedOutput = { text: string; clipped: boolean };
export const OutputArchive = defineDoc<{ calls: Record<string, ArchivedOutput> }>({
  kind: "local.contextfold.outputs",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "initial",
  initial: () => ({ calls: {} }),
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= 15,
});

async function collect(env: ExecutionEnv, path: string, ctx: Context): Promise<ArchivedOutput | undefined> {
  const opened = await env.openBinaryReader(path, { noFollow: true }, ctx);
  if (!opened.ok) return;
  const file = opened.value;
  try {
    const info = await file.info(ctx);
    if (!info.ok || info.value.size === 0) return;
    const chunks: Uint8Array[] = [];
    const limit = Math.min(info.value.size, MAX_FILE_BYTES);
    let offset = 0;
    while (offset < limit) {
      const page = await file.read(offset, Math.min(64 * 1024, limit - offset), ctx);
      if (!page.ok || page.value.length === 0) return;
      chunks.push(page.value);
      offset += page.value.length;
    }
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const clipped = info.value.size > limit;
    const text = chunks.map((chunk, index) => decoder.decode(chunk, { stream: clipped || index < chunks.length - 1 })).join("");
    if (text.includes("\0")) return;
    return { text, clipped };
  } finally {
    await file.close(ctx);
  }
}

/** Store bounded text before the harness commits its truncated result. Originals remain scoped to the same conversation. */
export async function archiveOutput(open: OpenHarness | undefined, call: ToolHookCall, result: ToolExecutionResult, api: HookApi, outer: Context) {
  if (open === undefined || open.closing || call.parent !== undefined ||
    ["recall_folded", "unfold", "context_fold_status"].includes(call.name)) return;
  const path = spillOf(call.name, result);
  const textParts = result.output?.filter((part) => part.type === "text") ?? [];
  if (path === undefined && textParts.some((part) => /\[(?:Could not save the full output|Full output):/i.test(part.text))) return;
  const chars = textParts.reduce((sum, part) => sum + part.text.length + 1, 0);
  const manyLines = chars > 2_000 && textParts.some((part) => part.text.split("\n", 2_001).length === 2_001);
  if (path === undefined && chars < 8_000 && !manyLines) return;
  const budget = AbortSignal.any([AbortSignal.timeout(3_000), ...(outer.abortSignal ? [outer.abortSignal] : [])]);
  const ctx = withAbortSignal(budget, outer);
  try {
    const code = String(api.taskId);
    const archived = await api.snapshot(OutputArchive, api.conversationId, ctx);
    if (archived?.calls[code] !== undefined) return;
    let item: ArchivedOutput | undefined;
    if (path !== undefined) {
      const at = await open.location(conversationKey(api.conversationId), ctx);
      if (at !== undefined) {
        const env = await open.env(at, ctx);
        if (env !== undefined) item = await collect(env, path, ctx);
      }
      // Do not label truncated stdout as a complete spill on errors.
      if (item === undefined) return;
    } else {
      let text = "";
      for (const part of textParts) {
        if (text.length >= MAX_FILE_BYTES) break;
        text += (text.length > 0 ? "\n" : "") + part.text.slice(0, MAX_FILE_BYTES - text.length);
      }
      item = { text, clipped: chars > MAX_FILE_BYTES || text.endsWith("\ufffd") };
    }
    const saved = item;
    await open.durable.commit(async (tx) => {
      const doc = await tx.doc(OutputArchive, api.conversationId);
      if (doc.calls[code] !== undefined) return;
      const ids = Object.keys(doc.calls);
      let size = ids.reduce((n, id) => n + (doc.calls[id]?.text.length ?? 0), 0);
      for (const id of ids) {
        if (size + saved.text.length <= MAX_STORED_CHARS && Object.keys(doc.calls).length < 100) break;
        size -= doc.calls[id]?.text.length ?? 0;
        delete doc.calls[id];
      }
      doc.calls[code] = saved;
    }, ctx);
  } catch {
    // Archiving is best-effort; cancellation or a missing spill does not change the result of the original tool.
  }
}
