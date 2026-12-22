import { BACKGROUND_CONTEXT, defineFacet, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { builtInKindOf, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ConversationChoice, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useHeld, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { composerPart, type ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import styles from "./badge.module.css";
import { type Snapshot, Usage } from "./contract.ts";

const CODEX = builtInKindOf("openai-codex")!;
const MODEL = ["model"] as const;
const ACTIVITY = ["activity"] as const;
const NO_READ = [] as const;

export default defineFacet((_host, self) => {
  composerPart(self, { slot: "below", part: "local.codex-usage.badge", component: CodexQuota });
});

function CodexQuota({ where }: ComposerButtonProps) {
  return where.session === undefined || where.conversation === undefined ? null :
    <InSession session={where.session} conversation={where.conversation} />;
}

function InSession(params: { session: SessionId; conversation: ConversationKey }) {
  const selected = useHeld(ConversationChoice, params, MODEL);
  const list = useThings(params.session, { kind: CODEX });
  const model = selected.kind === "ready" ? selected.held.data.model : null;
  if (model === null || list.kind !== "ready" || !list.rows.some((row) => row.thing === model.provider)) return null;
  return <Badge key={JSON.stringify([params.session, params.conversation, model.provider, model.model])}
    session={params.session} conversation={params.conversation} provider={model.provider} />;
}

function Badge({ session, conversation, provider }: { session: SessionId; conversation: ConversationKey; provider: ProviderId }) {
  const held = useHeld(Usage, { session, conversation }, NO_READ);
  const activity = useWorkspace(session, ACTIVITY);
  const answeredAt = activity.kind === "ready" ? (activity.held.data.activity.summary as SessionSummary | null)?.answeredAt : undefined;
  const load = held.kind === "ready" ? held.held.plain.load : undefined;
  const [snapshot, setSnapshot] = useState<Snapshot>();
  useEffect(() => {
    if (load === undefined) return;
    const controller = new AbortController();
    const ctx = withAbortSignal(controller.signal, BACKGROUND_CONTEXT);
    let pending = false;
    const refresh = async () => {
      if (pending || controller.signal.aborted || document.visibilityState === "hidden") return;
      pending = true;
      try {
        const result = await load({ provider }, ctx);
        if (!controller.signal.aborted) setSnapshot(result);
      } catch {
        if (!controller.signal.aborted) setSnapshot({ kind: "unavailable" });
      } finally {
        pending = false;
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  // Recheck after a final answer even if the RPC handle and choice have not changed.
  }, [load, provider, answeredAt]);
  if (load === undefined || snapshot === undefined || snapshot.kind === "inactive") return null;
  const ru = /^ru\b/i.test(document.documentElement.lang || navigator.language);
  if (snapshot.kind === "unavailable") {
    return <span className={styles.badge} style={style}>{ru ? "Codex: квота недоступна" : "Codex: quota unavailable"}</span>;
  }
  const now = Date.now();
  const labels = ru ? { short: "5 ч", week: "нед.", spark: "Spark" } : { short: "5h", week: "week", spark: "Spark" };
  const short = snapshot.windows.map(({ kind, remaining, resetAt }) =>
    `${labels[kind]} ${remaining}%${resetAt === null ? "" : ` (${remainingTime(resetAt - now, ru)})`}`);
  const detail = snapshot.windows.map(({ kind, remaining, resetAt }) =>
    `${labels[kind]}: ${ru ? "осталось" : "left"} ${remaining}%${resetAt === null ? "" :
      `, ${ru ? "сброс" : "resets"}: ${new Date(resetAt).toLocaleString()}`}`);
  return <span className={styles.badge} style={style} title={detail.join(" · ")} aria-label={`Codex — ${detail.join(" · ")}`}>
    Codex · {short.join(" · ")}
  </span>;
}

const style = { fontSize: "0.75rem", opacity: 0.8, fontVariantNumeric: "tabular-nums" } as const;

function remainingTime(ms: number, ru: boolean) {
  if (ms <= 0) return ru ? "сброс" : "reset";
  const minutes = Math.ceil(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  const rest = minutes % 60;
  return days > 0 ? `${days}${ru ? "д" : "d"} ${hours}${ru ? "ч" : "h"}` : hours > 0
    ? `${hours}${ru ? "ч" : "h"} ${rest}${ru ? "м" : "m"}` : `${rest}${ru ? "м" : "m"}`;
}
