export type FoldSettings = {
  confirmCold: boolean;
  aggressive: boolean;
  budgetPercent: number;
  budgetCap: number;
  expiryMinutes: number;
  footer: "full" | "compact" | "off";
  enabled: boolean;
  compaction: "index" | "native";
  coldPercent: number;
  warmPercent: number;
  stepPercent: number;
  tailTokens: number;
  cacheIdleMinutes: number;
};

export const DEFAULT_SETTINGS: Readonly<FoldSettings> = Object.freeze({
  confirmCold: false, aggressive: false, budgetPercent: 75, budgetCap: 200_000, expiryMinutes: 0, footer: "full",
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
  return typeof s.confirmCold === "boolean" && typeof s.aggressive === "boolean" && ["full", "compact", "off"].includes(s.footer) &&
    within(s.budgetPercent, 10, 100) && within(s.budgetCap, 0, 10_000_000) && within(s.expiryMinutes, 0, 1440) && typeof s.enabled === "boolean" && (s.compaction === "index" || s.compaction === "native") &&
    within(s.coldPercent, 5, 75) && within(s.warmPercent, 5, 75) && s.coldPercent <= s.warmPercent &&
    within(s.stepPercent, 1, 50) && within(s.tailTokens, 500, 100_000) && within(s.cacheIdleMinutes, 0, 1440);
}
