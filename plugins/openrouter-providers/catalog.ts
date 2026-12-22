export const BASE_URL = "https://openrouter.ai/api/v1";
const MODEL_PATH = /^[a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.:+-]*$/i;
const TAG = /^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_.-]*)*$/i;
const TIERS = ["/flex", "/priority", "/spot"];
const TOP = 10;

export type Endpoint = {
  tag: string;
  quantization: string | null;
  cache: number | null;
  input: number | null;
  output: number | null;
  speed: number | null;
  eligible: boolean;
};

export function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function nonnegative(value: unknown): number | null {
  if ((typeof value !== "string" || value.trim() === "") && typeof value !== "number") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function perMillion(value: unknown): number | null {
  const n = nonnegative(value);
  return n === null ? null : nonnegative(n * 1_000_000);
}

export function isTag(value: unknown): value is string {
  return typeof value === "string" && value.length <= 160 && TAG.test(value);
}

export function parseCatalog(payload: unknown): Endpoint[] {
  const endpoints = record(record(payload)?.data)?.endpoints;
  if (!Array.isArray(endpoints) || endpoints.length === 0 || endpoints.length > 500) {
    throw new Error("OpenRouter returned an empty or invalid endpoint catalog.");
  }
  const parsed = new Map<string, Endpoint>();
  for (const raw of endpoints) {
    const item = record(raw);
    if (!isTag(item?.tag)) continue;
    const { tag } = item;
    const prices = record(item.pricing);
    const cache = perMillion(prices?.input_cache_read);
    const input = perMillion(prices?.prompt);
    const output = perMillion(prices?.completion);
    const quantization = typeof item.quantization === "string" ? item.quantization.slice(0, 40) : null;
    const speed = nonnegative(record(item.throughput_last_30m)?.p50 ?? item.throughput_last_30m);
    // Same shortlist policy as my_pi's /providers and openrouter-cache-order.mjs.
    const eligible = item.status === 0 && quantization === "fp8" && !TIERS.some((tier) => tag.includes(tier)) &&
      tag !== "stepfun/fp8" && (nonnegative(item.max_completion_tokens) ?? 0) >= 65_536 &&
      cache !== null && input !== null && output !== null;
    if (!parsed.has(tag)) parsed.set(tag, { tag, quantization, cache, input, output, speed, eligible });
  }
  if (parsed.size === 0) throw new Error("OpenRouter returned no valid endpoint tags.");
  return [...parsed.values()];
}

export function layout(endpoints: readonly Endpoint[], order: readonly string[], all: boolean) {
  const sorted = [...endpoints].sort((a, b) => {
    for (const key of ["cache", "input", "output"] as const) {
      const x = a[key] ?? Infinity;
      const y = b[key] ?? Infinity;
      if (x !== y) return x < y ? -1 : 1;
    }
    return a.tag.localeCompare(b.tag);
  });
  const active = order.flatMap((tag) => sorted.find((entry) => entry.tag === tag) ?? []);
  const rest = sorted.filter((entry) => !order.includes(entry.tag));
  const candidates = [...active, ...rest.filter((entry) => entry.eligible)];
  return all ? [...candidates, ...rest.filter((entry) => !entry.eligible)] : candidates.slice(0, TOP);
}

export type Target = { provider: string; model: string };
export type Pin = Target & { tag: string };

export function routesToOpenRouter(baseUrl: unknown): boolean {
  try {
    if (typeof baseUrl !== "string") return false;
    const url = new URL(baseUrl);
    return url.protocol === "https:" && ["openrouter.ai", "us.openrouter.ai", "eu.openrouter.ai"].includes(url.hostname) &&
      url.port === "" && url.username === "" && url.password === "" && url.search === "" && url.hash === "" &&
      /^\/api\/v1\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

export function match(a: Target | null | undefined, b: Target | null | undefined): boolean {
  return a != null && b != null && a.provider === b.provider && a.model === b.model;
}

export function pinPayload(payload: unknown, target: Target, pin: Pin | null | undefined) {
  const body = record(payload);
  if (!match(target, pin) || !isTag(pin?.tag) || body?.model !== target.model) return undefined;
  const existing = record(body.provider) ?? {};
  // Respect an existing allowlist rather than widening it. OpenRouter base slugs include all endpoint variants.
  const only = existing.only;
  if (only !== undefined && (!Array.isArray(only) || (only.length > 0 && !only.some((tag) =>
    isTag(tag) && (pin.tag === tag || (!tag.includes("/") && pin.tag.startsWith(`${tag}/`))))))) {
    throw new Error("The pinned endpoint is outside the configured OpenRouter allowlist. Reset the pin or choose an allowed endpoint.");
  }
  return { ...body, provider: { ...existing, only: [pin.tag], order: [pin.tag], allow_fallbacks: false } };
}

export function allowedEndpoint(routing: unknown, target: Target, tag: string): boolean {
  try { return pinPayload({ model: target.model, provider: routing }, target, { ...target, tag }) !== undefined; }
  catch { return false; }
}

export async function fetchCatalog(model: string, upstream: string, signal: AbortSignal, key?: string, fetcher = fetch) {
  if (model.length > 512 || !MODEL_PATH.test(model) || !routesToOpenRouter(upstream)) {
    throw new Error("This OpenRouter model or API address is not supported.");
  }
  const path = model.split("/").map(encodeURIComponent).join("/");
  const response = await fetcher(`${upstream.replace(/\/$/, "")}/models/${path}/endpoints`, {
    headers: { accept: "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    redirect: "error",
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new Error(`OpenRouter /endpoints: HTTP ${response.status}`);
  return parseCatalog(await response.json());
}
