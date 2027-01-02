import { semantic } from "./semantic.ts";
import {
  BACKGROUND_CONTEXT,
  type Context,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type {
  OpenHarness,
  SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { evidence, plasmaRoot, sources, type Source } from "./plasma.ts";

// Only use the main conversation's existing execution environment. An unavailable
// remote or stale session must not block a continuation or cause a retry loop.
export async function projectEvidence(
  open: OpenHarness | undefined,
  known: SessionSettings | null | undefined,
  query: string,
  context: Context,
) {
  if (!open || open.closing || !known?.known || known.ended) return "";
  const location = open.locations.value[known.main] ?? known.location;
  if (!location || location.folder !== plasmaRoot) return "";
  const timeout = AbortSignal.timeout(3500);
  const ctx = withAbortSignal(
    context.abortSignal
      ? AbortSignal.any([context.abortSignal, timeout])
      : timeout,
    context,
  );
  try {
    const env = await open.env(location, ctx);
    if (!env) return "Project unavailable; verify sources manually.";
    const files: Partial<Record<Source, string>> = {};
    const indexPath = "build/semantic_index/index.json";
    let index = "";
    await Promise.allSettled(
      ([...sources, indexPath] as const).map(async (path) => {
        const full = plasmaRoot + "/" + path;
        const real = await env.canonicalPath(full, ctx);
        if (!real.ok || real.value !== full) return;
        const reader = await env.openBinaryReader(
          full,
          { noFollow: true },
          ctx,
        );
        if (!reader.ok) return;
        try {
          const limit =
            path === indexPath
              ? 1536 * 1024
              : path === "TODO.md"
                ? 512 * 1024
                : 128 * 1024;
          const info = await reader.value.info(ctx);
          if (!info.ok || info.value.size > limit) return;
          const bytes = new Uint8Array(info.value.size);
          for (let offset = 0; offset < bytes.length; ) {
            const part = await reader.value.read(
              offset,
              Math.min(65536, bytes.length - offset),
              ctx,
            );
            if (!part.ok || !part.value.length) return;
            bytes.set(part.value, offset);
            offset += part.value.length;
          }
          const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
          if (path === indexPath) index = text;
          else files[path] = text;
        } finally {
          await reader.value.close(
            withAbortSignal(AbortSignal.timeout(750), BACKGROUND_CONTEXT),
          );
        }
      }),
    );
    return (
      evidence(files, query) +
      (semantic(index, query, files["TODO.md"]) ||
        "\nSemantic snapshot unavailable. Check build/semantic_index/index.json; use live sources.")
    );
  } catch {
    return "Project lookup unavailable; check TODO.md and review/revision/README.md manually.";
  }
}
