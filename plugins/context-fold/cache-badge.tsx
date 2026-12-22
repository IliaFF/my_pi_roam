import { BACKGROUND_CONTEXT, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { mayHaveExpired } from "./cache.ts";
import { FoldPanel } from "./contract.ts";
import type { PanelRead } from "./settings-sheet.tsx";

const MODEL = ["model"] as const;
const NO_READ = [] as const;
type Advisory = Awaited<ReturnType<PanelRead["cache"]>>;

export function CacheBadge(params: { session: SessionId; conversation: ConversationKey }) {
  const selected = useHeld(ConversationChoice, params, MODEL);
  const panel = useHeld(FoldPanel, params, NO_READ);
  const model = selected.kind === "ready" ? selected.held.data.model : null;
  const read = panel.kind === "ready" ? panel.held.can.read : undefined;
  if (model === null || read === undefined) return null;
  return <Warning key={JSON.stringify([params.session, params.conversation, model.provider, model.model])}
    read={read} provider={model.provider} model={model.model} />;
}

function Warning({ read, provider, model }: { read: PanelRead; provider: string; model: string }) {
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
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [read, provider, model]);
  if (data === undefined || data.reading === null || !mayHaveExpired(data.reading, data.idleMinutes, now)) return null;
  const ru = /^ru\b/i.test(document.documentElement.lang || navigator.language);
  const tokens = new Intl.NumberFormat(ru ? "ru" : "en", { notation: "compact" }).format(data.reading.cachedTokens);
  const cost = data.reading.addedMicros;
  const price = cost === null || cost === 0 ? "" : ` · +${new Intl.NumberFormat(ru ? "ru" : "en", {
    style: "currency", currency: "USD", maximumFractionDigits: cost < 10_000 ? 4 : 2,
  }).format(cost / 1_000_000)}`;
  const title = ru ? "Оценка доплаты по каталожным тарифам: если ранее кешированный объём придётся обработать по обычной цене. Это не счёт и не подтверждение истечения кеша." :
    "Estimated extra cost at catalog rates if the previously cached input is billed as regular input. Not a bill or confirmation of cache expiry.";
  return <span title={title} style={{ fontSize: "0.75rem", opacity: 0.85 }}>
    {ru ? `⚠ Кеш мог истечь · ≈${tokens} ток.` : `⚠ Cache may have expired · ≈${tokens} tok`}{price}
  </span>;
}
