import type { Snapshot, Window } from "./contract.ts";

export const CACHE_MS = 30_000;
const ENDPOINT = "https://chatgpt.com/backend-api/wham/usage";
const SHORT = 5 * 3600;
const WEEK = 7 * 86400;

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>) : {};
}

function number(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function parseUsage(payload: unknown, now = Date.now()): Window[] {
  const root = record(payload);
  const base = record(root.rate_limit);
  const list = (value: unknown) => Array.isArray(value) ? (value as unknown[]) : [];
  const result = new Map<Window["kind"], Window>();
  const read = (rate: Record<string, unknown>, spark: boolean) => {
    for (const raw of [rate.primary_window, rate.secondary_window]) {
      const window = record(raw);
      const seconds = number(window.limit_window_seconds);
      const used = number(window.used_percent);
      if (used === undefined || (seconds !== SHORT && seconds !== WEEK)) continue;
      if (spark && seconds !== WEEK) continue;
      const kind = spark ? "spark" : seconds === SHORT ? "short" : "week";
      if (result.has(kind)) continue;
      const reset = number(window.reset_at);
      const after = number(window.reset_after_seconds);
      const absolute = reset !== undefined && reset > 0 ? reset * 1000 :
        after !== undefined && after >= 0 ? now + after * 1000 : undefined;
      result.set(kind, {
        kind,
        remaining: Math.floor(100 - Math.min(100, Math.max(0, used))),
        resetAt: absolute !== undefined && Number.isSafeInteger(Math.floor(absolute)) ? Math.floor(absolute) : null,
      });
    }
  };
  read(base, false);
  for (const entry of [...list(root.additional_rate_limits), ...list(base.additional_rate_limits)]) {
    const item = record(entry);
    if ([item.limit_name, item.metered_feature].some((text) => typeof text === "string" && /spark/i.test(text))) {
      read(record(item.rate_limit), true);
    }
  }
  return (["short", "week", "spark"] as const).flatMap((kind) => {
    const found = result.get(kind);
    return found === undefined ? [] : [found];
  });
}

// A routing hint, not a local authentication decision. The Codex endpoint validates the OAuth token.
function accountId(token: string): string | undefined {
  const part = token.split(".")[1];
  if (part === undefined) return undefined;
  try {
    const claims = record(JSON.parse(Buffer.from(part, "base64url").toString("utf8")));
    const id = record(claims["https://api.openai.com/auth"]).chatgpt_account_id;
    return typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

export const UNAVAILABLE = { kind: "unavailable" } as const;

export async function fetchUsage(token: string, fetcher = fetch): Promise<Snapshot> {
  const account = accountId(token);
  try {
    const response = await fetcher(ENDPOINT, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(account === undefined ? {} : { "ChatGPT-Account-Id": account }),
      },
      signal: AbortSignal.timeout(8_000),
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel();
      return UNAVAILABLE;
    }
    const windows = parseUsage(await response.json());
    return windows.length === 0 ? UNAVAILABLE : { kind: "available", windows };
  } catch {
    // Never return or log upstream errors, bodies, or bearer credentials.
    return UNAVAILABLE;
  }
}

export function usageCache(now = Date.now) {
  const entries = new Map<string, { expires: number; pending: Promise<Snapshot> }>();
  return (key: string, load: () => Promise<Snapshot>): Promise<Snapshot> => {
    const found = entries.get(key);
    if (found !== undefined && found.expires > now()) return found.pending;
    for (const [id, entry] of entries) if (entry.expires <= now()) entries.delete(id);
    if (entries.size >= 64) entries.delete(entries.keys().next().value!);
    const pending = Promise.resolve().then(load).catch(() => UNAVAILABLE);
    entries.set(key, { expires: now() + CACHE_MS, pending });
    return pending;
  };
}
