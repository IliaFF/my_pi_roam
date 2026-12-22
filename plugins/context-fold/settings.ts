export type FoldSettings = {
  enabled: boolean;
  compaction: "index" | "native";
  coldPercent: number;
  warmPercent: number;
  stepPercent: number;
  tailTokens: number;
  cacheIdleMinutes: number;
};

export const DEFAULT_SETTINGS: Readonly<FoldSettings> = Object.freeze({
  enabled: true,
  compaction: "index",
  coldPercent: 25,
  warmPercent: 45,
  stepPercent: 12,
  tailTokens: 3_000,
  cacheIdleMinutes: 30,
});

export function validSettings(s: FoldSettings): boolean {
  const within = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
  return typeof s.enabled === "boolean" && (s.compaction === "index" || s.compaction === "native") &&
    within(s.coldPercent, 5, 75) && within(s.warmPercent, 5, 75) && s.coldPercent <= s.warmPercent &&
    within(s.stepPercent, 1, 50) && within(s.tailTokens, 500, 100_000) && within(s.cacheIdleMinutes, 0, 1440);
}
