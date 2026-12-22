import { MIN_ADVISORY_TOKENS } from "./cache.ts";
import type { FoldSettings } from "./settings.ts";

export type Turn = {
  window: number; masked: number; pending: number; folded: boolean; events: number;
};
export type Progress = Turn & {
  tokens: number; input: number; read: number; warm: boolean; coldAt: number; coldTokens: number;
  awaitingRead: number; wireWarning: boolean;
  streak: boolean; maskedTotal: number; writeTotal: number; unknownWrites: boolean; lastTask: number;
};
export function limits(window: number, warm: boolean, settings: Readonly<FoldSettings>) {
  const budget = Math.min(settings.budgetCap || window, Math.floor(window * settings.budgetPercent / 100));
  const base = settings.aggressive ? budget : window;
  const threshold = Math.min(budget, Math.ceil(base * (warm ? settings.warmPercent : settings.coldPercent) / 100));
  const step = Math.ceil(base * settings.stepPercent / 100);
  return { budget, threshold, step };
}

export function observe(previous: Progress | undefined, turn: Turn, usage: {
  cacheRead: number; cacheWrite: number; input: number; output: number;
}, task: number, at: number, final: boolean, seenSinceLoad: boolean): Progress {
  if (previous?.lastTask === task) return previous;
  const input = usage.input + usage.cacheRead + usage.cacheWrite;
  const cold = final && seenSinceLoad && !turn.folded && usage.cacheRead === 0 && usage.input >= MIN_ADVISORY_TOKENS;
  const freshNotice = cold && !previous?.streak;
  const streak = usage.cacheRead === 0 && (cold || previous?.streak === true);
  const before = turn.folded ? previous?.input ?? 0 : previous?.awaitingRead ?? 0;
  const wireWarning = previous?.wireWarning === true || (before > 0 && usage.cacheRead >= before);
  return { ...turn, wireWarning, awaitingRead: input > 0 ? 0 : before, lastTask: task, tokens: input + usage.output, input, read: usage.cacheRead,
    warm: usage.cacheRead > 0 || previous?.warm === true, streak,
    coldAt: freshNotice ? at : streak ? previous?.coldAt ?? 0 : 0,
    coldTokens: freshNotice ? usage.input : streak ? previous?.coldTokens ?? 0 : 0,
    maskedTotal: (previous?.maskedTotal ?? 0) + turn.masked,
    writeTotal: (previous?.writeTotal ?? 0) + (turn.folded ? usage.cacheWrite : 0),
    unknownWrites: previous?.unknownWrites === true || (turn.folded && usage.cacheWrite === 0),
  };
}

export function gauge(progress: Progress, settings: Readonly<FoldSettings>, ru: boolean) {
  const { budget, threshold, step } = limits(progress.window, progress.warm, settings);
  const fmt = new Intl.NumberFormat(ru ? "ru" : "en", { notation: "compact", maximumFractionDigits: 1 });
  const n = (value: number) => fmt.format(value);
  const label = ru ? "следующее" : "next fold";
  if (progress.tokens >= budget && progress.pending === 0) return ru ? "⚠ сверх бюджета" : "⚠ over budget";
  if (!progress.masked && progress.tokens < threshold) return `${label} ${ru ? "при" : "at"} ${Math.ceil(100 * threshold / progress.window)}%`;
  if (!progress.warm && (!progress.masked || settings.aggressive)) return ru ? "при появлении данных" : "when eligible";
  return `${label} ${n(progress.pending)}/${n(step)}`;
}
