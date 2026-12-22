export type CacheReading = {
  at: number;
  cachedTokens: number;
  addedMicros: number | null;
};

export const MIN_ADVISORY_TOKENS = 20_000;

export function rebuildEstimate(usage: { input: number; cacheRead: number; cacheWrite: number }, cost: {
  input: number; cacheRead: number;
  tiers?: readonly { inputTokensAbove: number; input: number; cacheRead: number }[] | undefined;
}): CacheReading["addedMicros"] {
  const total = usage.input + usage.cacheRead + usage.cacheWrite;
  let rates = cost;
  let threshold = -1;
  for (const tier of cost.tiers ?? []) {
    if (total > tier.inputTokensAbove && tier.inputTokensAbove > threshold) {
      threshold = tier.inputTokensAbove;
      rates = tier;
    }
  }
  if (!Number.isFinite(rates.input) || rates.input <= 0 || !Number.isFinite(rates.cacheRead) || rates.cacheRead < 0) return null;
  // Rates are USD per million tokens, so the result is in microdollars.
  const value = Math.round(usage.cacheRead * Math.max(0, rates.input - rates.cacheRead));
  return Number.isSafeInteger(value) ? value : null;
}

export function mayHaveExpired(reading: CacheReading | null, idleMinutes: number, now: number): boolean {
  return reading !== null && idleMinutes > 0 && reading.cachedTokens >= MIN_ADVISORY_TOKENS && now - reading.at >= idleMinutes * 60_000;
}
