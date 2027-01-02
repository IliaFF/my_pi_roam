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
    await Promise.all(
      sources.map(async (path) => {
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
          const limit = path === "TODO.md" ? 512 * 1024 : 128 * 1024;
          const info = await reader.value.info(ctx);
          if (!info.ok || info.value.size > limit) return;
          const data = await reader.value.read(0, info.value.size, ctx);
          if (data.ok && data.value.length === info.value.size)
            files[path] = new TextDecoder("utf-8", { fatal: true }).decode(
              data.value,
            );
        } finally {
          await reader.value.close(
            withAbortSignal(AbortSignal.timeout(750), BACKGROUND_CONTEXT),
          );
        }
      }),
    );
    return evidence(files, query);
  } catch {
    return "Project lookup unavailable; check TODO.md and review/revision/README.md manually.";
  }
}
