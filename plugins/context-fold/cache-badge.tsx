import { BACKGROUND_CONTEXT, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ConversationChoice, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { gauge } from "./progress.ts";
import { useCacheGuard } from "./guard.ts";
import { mayHaveExpired } from "./cache.ts";
import { FoldPanel } from "./contract.ts";
import type { PanelRead } from "./settings-sheet.tsx";

const MODEL = ["model"] as const;
const NO_READ = [] as const;
type Advisory = Awaited<ReturnType<PanelRead["cache"]>>;

export function CacheBadge(params: { session: SessionId; conversation: ConversationKey }) {
  const activity = useWorkspace(params.session, ["activity"] as const);
  const summary = activity.kind === "ready" ? activity.held.data.activity.summary as SessionSummary | null : null;
  const selected = useHeld(ConversationChoice, params, MODEL);
  const panel = useHeld(FoldPanel, params, NO_READ);
  const model = selected.kind === "ready" ? selected.held.data.model : null;
  const read = panel.kind === "ready" ? panel.held.can.read : undefined;
  if (model === null || read === undefined) return null;
  return <Warning key={JSON.stringify([params.session, params.conversation, model.provider, model.model])}
    busy={Boolean(summary?.busy)} answeredAt={summary?.answeredAt ?? 0} read={read} provider={model.provider} model={model.model} />;
}

function Warning({ read, provider, model, busy, answeredAt }: { busy: boolean; answeredAt: number; read: PanelRead; provider: string; model: string }) {
  const [data, setData] = useState<Advisory>();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const refresh = async () => {
      if (pending || controller.signal.aborted || document.visibilityState === "hidden") return;
      pending = true;
      try {
        const ctx = withAbortSignal(AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]), BACKGROUND_CONTEXT);
        const answer = await read.cache({ provider, model }, ctx);
        if (!controller.signal.aborted) { setData(answer); setNow(Date.now()); }
      } catch {
        if (!controller.signal.aborted) setData(undefined);
      } finally { pending = false; }
    };
    void refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    document.addEventListener("contextfold:save", refresh);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("contextfold:save", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [read, provider, model, busy, answeredAt]);
  const span = useRef<HTMLSpanElement>(null);
  const ru = /^ru\b/i.test(document.documentElement.lang || navigator.language);
  const tr = (en: string, russian: string) => ru ? russian : en;
  const fmt = new Intl.NumberFormat(ru ? "ru" : "en", { notation: "compact", maximumFractionDigits: 1 });
  const p = data?.progress;
  const retained = p?.tokens ?? data?.reading?.cachedTokens ?? 0;
  const expired = !busy && data?.reading && mayHaveExpired({ ...data.reading, cachedTokens: retained }, data.idleMinutes, now);
  const cost = data?.reading?.addedMicros;
  const price = !cost ? "" : ` · ≈+${new Intl.NumberFormat(ru ? "ru" : "en", {
    style: "currency", currency: "USD", maximumFractionDigits: cost < 10_000 ? 4 : 2,
  }).format(cost / 1_000_000)}`;
  const warning = expired ? `${tr("Cache may have expired", "Кеш мог истечь")} · ≈${fmt.format(retained)} ${tr("tok", "ток.")}${price}` : undefined;
  useCacheGuard(span, data?.settings.confirmCold && warning ? `${warning}. ${tr("Send anyway or keep the draft for Fold handoff?", "Отправить или оставить черновик для Fold handoff?")}` : undefined);
  if (!data?.settings.enabled) return null;
  const cold = p && !busy && p.coldAt > 0 && now - p.coldAt < 120_000 && now >= p.coldAt;
  const parts: string[] = [];
  if (p && data.settings.footer !== "off") {
    parts.push(`⧉ ×${p.events} · ≈${fmt.format(p.masked)} ${tr("masked", "скрыто")}`);
    const next = gauge(p, data.settings, ru);
    if (data.settings.footer === "full" || next.startsWith("⚠")) parts.push(next);
  }
  if (p?.wireWarning) parts.push(tr("⚠ Fold not reflected in cache", "⚠ Кеш не отразил сворачивание"));
  if (warning) parts.push(`⚠ ${warning}`);
  else if (p && cold) parts.push(tr(`No cache hits · ${fmt.format(p.coldTokens)} fresh tokens`, `Без попаданий в кеш · ${fmt.format(p.coldTokens)} входных токенов`));
  if (!parts.length) return null;
  const detail = p ? [
    `${tr("Last request", "Последний запрос")}: ${p.tokens.toLocaleString()} / ${p.window.toLocaleString()}`,
    `${tr("Cache hits", "Попадания в кеш")}: ${Math.round(100 * p.read / Math.max(1, p.input))}%`,
    `${tr("Total estimated masked", "Всего скрыто за запросы, оценка")}: ${p.maskedTotal.toLocaleString()}`,
    p.unknownWrites ? tr("Cache rewrite cost unknown", "Затраты на перезапись кеша неизвестны") :
      `${tr("Writes on fold turns / estimated net", "Записи в кеш при сворачивании / оценка разницы")}: ${p.writeTotal} / ${p.maskedTotal - p.writeTotal}`,
  ] : [];
  if (warning) detail.push(tr("Catalog estimate only, not a confirmed expiry or charge. Consider Fold handoff.", "Оценка по тарифам, не подтверждение списания или истечения кеша. Можно перенести контекст через Fold handoff."));
  return <span ref={span} title={detail.join("\n")} style={{ fontSize: "0.75rem", opacity: 0.85, textAlign: "end" }}>
    {parts.join(" · ")}
  </span>;
}
