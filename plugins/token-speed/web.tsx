import { BACKGROUND_CONTEXT, defineFacet, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { type ConversationView, useHeld } from "@earendil-works/pi-roam/v1/web";
import { composerPart, type ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import styles from "./badge.module.css";
import { Meter, type Reading } from "./meter.ts";

const NO_READ = [] as const;

export default defineFacet((_host, self) => {
  composerPart(self, { slot: "below", part: "local.tokenspeed.badge", component: TokenSpeed });
});

function TokenSpeed({ where }: ComposerButtonProps) {
  if (where.session === undefined || where.conversation === undefined) return null;
  return <Badge key={JSON.stringify([where.session, where.conversation])} session={where.session} conversation={where.conversation} />;
}

function Badge(params: { session: SessionId; conversation: ConversationKey }) {
  const held = useHeld(AgentConversation, params, NO_READ);
  const view = held.kind === "ready" ? held.held.can.read?.view : undefined;
  const [reading, setReading] = useState<Reading>();
  useEffect(() => {
    setReading(undefined);
    if (view === undefined) return;
    const meter = new Meter();
    const controller = new AbortController();
    const ctx = withAbortSignal(controller.signal, BACKGROUND_CONTEXT);
    const read = () => {
      const next = meter.read(performance.now());
      setReading((prev) => prev?.mode === next?.mode && prev?.tps === next?.tps && prev?.ttft === next?.ttft ? prev : next);
    };
    const observe = (value: unknown) => {
      if (typeof value !== "object" || value === null || !("docs" in value) || !("entries" in value)) return;
      meter.observe(value as ConversationView, performance.now());
    };
    void view.watch(ctx).then(async (watch) => {
      if (controller.signal.aborted) { await watch.stop(); return; }
      observe(watch.value);
      read();
      watch.start(async (call) => {
        if (controller.signal.aborted) return;
        if (call.kind === "value") observe(call.value);
      });
    }).catch(() => { if (!controller.signal.aborted) setReading(undefined); });
    const timer = window.setInterval(read, 250);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [view]);
  if (view === undefined || reading === undefined) return null;
  const ru = /^ru\b/i.test(document.documentElement.lang || navigator.language);
  const unit = ru ? "ток/с" : "tok/s";
  const speed = reading.tps === undefined ? (reading.mode === "waiting" ? (ru ? "ожидание" : "waiting") :
    reading.mode === "tools" ? (ru ? "инструменты" : "tools running") : "…") :
    `${reading.mode === "live" ? "≈" : "⌀"}${reading.tps} ${unit}` +
    (reading.mode === "tools" ? (ru ? " · инструменты" : " · tools running") : "");
  const ttft = reading.ttft === undefined ? "" : ` · TTFT ${(reading.ttft / 1000).toFixed(1)}${ru ? "с" : "s"}`;
  const title = reading.mode === "done" || reading.mode === "tools"
    ? (ru ? "Средняя скорость последнего запроса к модели, не скорость выполнения инструментов" : "Average speed of the last model request, not tool execution speed")
    : (ru ? "Оценка скорости по потоку текста и аргументов инструментов за последнюю секунду" : "Estimated streaming speed from text and tool arguments over the last second");
  return <span className={styles.badge} data-token-speed="" style={{ fontSize: "0.75rem", opacity: 0.8, fontVariantNumeric: "tabular-nums" }}
    title={`${title}. ${ru ? "TTFT — время до первого фрагмента, замеченного этой вкладкой." : "TTFT is time to the first content observed by this tab."}`}>
    ⚡ {speed}{ttft}
  </span>;
}
