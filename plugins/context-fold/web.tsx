import { defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { type Command, command, type EntryRecord, SheetFrame, useAction, useCommand, useHeld } from "@earendil-works/pi-roam/v1/web";
import { composerPart, type ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { FoldPanel } from "./contract.ts";
import { SettingsSheet } from "./settings-sheet.tsx";
import { contextFold } from "./plugin.ts";
import { rawMessages, renderSeed } from "./seed.ts";

const messages = contextFold.messages({
  en: { handoff: "Fold handoff: export context seed", settings: "Context Fold: settings and status" },
  ru: { handoff: "Fold handoff: экспорт контекста", settings: "Context Fold: настройки и статус" },
});
const Handoff: Command = { id: contextFold.id("handoff"), title: messages.message("handoff") };
const Settings: Command = { id: contextFold.id("settings"), title: messages.message("settings") };
const NO_READ = [] as const;

export default defineFacet((_host, self) => {
  command(self, Handoff);
  command(self, Settings);
  composerPart(self, { slot: "controls", part: contextFold.id("handoff-controls"), component: Commands });
});

function Commands({ where }: ComposerButtonProps) {
  if (where.session === undefined || where.conversation === undefined) return null;
  return <HandoffInSession key={JSON.stringify([where.session, where.conversation])}
    session={where.session} conversation={where.conversation} />;
}

function HandoffInSession(params: { session: SessionId; conversation: ConversationKey }) {
  const held = useHeld(AgentConversation, params, NO_READ);
  const read = held.kind === "ready" ? held.held.can.read : undefined;
  const [open, setOpen] = useState<"handoff" | "settings">();
  const panel = useHeld(FoldPanel, open === "settings" ? params : undefined, NO_READ);
  useCommand(Handoff, read === undefined ? undefined : () => { setOpen("handoff"); });
  useCommand(Settings, read === undefined ? undefined : () => { setOpen("settings"); });
  const close = () => setOpen(undefined);
  if (open === "handoff" && read !== undefined) return <HandoffSheet read={read} {...params} close={close} />;
  if (open !== "settings" || read === undefined) return null;
  if (panel.kind === "ready" && panel.held.can.read !== undefined) {
    return <SettingsSheet read={panel.held.can.read} configure={panel.held.can.configure} close={close} />;
  }
  return <SheetFrame title="Context Fold" onClose={close}><p style={{ padding: "1rem" }}>
    {panel.kind === "failed" ? panel.error : panel.kind === "loading" ? "…" : (panel.kind === "unavailable" ? panel.why : undefined) ?? "Settings unavailable"}
  </p></SheetFrame>;
}

function HandoffSheet({ read, session, conversation, close }: {
  read: NonNullable<Extract<ReturnType<typeof useHeld<typeof AgentConversation>>, { kind: "ready" }>["held"]["can"]["read"]>;
  session: SessionId; conversation: ConversationKey; close: () => void;
}) {
  const action = useAction(read);
  const [goal, setGoal] = useState("");
  const [seed, setSeed] = useState<string>();
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);
  const ru = /^ru\b/i.test(document.documentElement.lang || navigator.language);
  const generate = async () => {
    setError(undefined); setCopied(false); setSeed(undefined);
    const result = await action.run(async (ctx) => {
      const entries: EntryRecord[] = [];
      let maxEntry: EntryRecord["id"] | undefined;
      for (let i = 0; i < 5; i++) {
        const page = await read.entries({ order: "descending", limit: 100, ...(maxEntry === undefined ? {} : { maxEntry }) }, ctx);
        const rows = page.items as readonly EntryRecord[];
        // Roam returns each page oldest-first even when the scan walks backwards.
        entries.unshift(...rows);
        const last = rows[0]?.id;
        if (!page.more || last === undefined || last <= 1) break;
        maxEntry = (last - 1) as EntryRecord["id"];
      }
      return renderSeed(rawMessages(entries), entries, { goal, source: `Pi Roam session ${session}, conversation ${conversation}` });
    });
    if (result.kind === "done") {
      if (result.value === undefined) setError(ru ? "В истории пока нет материала для индекса." : "No usable history for a seed yet.");
      else setSeed(result.value);
    } else if (result.kind === "failed") setError(result.error);
  };
  const download = () => {
    if (seed === undefined) return;
    const url = URL.createObjectURL(new Blob([seed], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "fold-handoff.md";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };
  return <SheetFrame title={ru ? "Перенос контекста" : "Fold handoff"} onClose={close}>
    <div style={{ display: "grid", gap: "0.6rem", padding: "1rem" }}>
      <label>{ru ? "Цель следующей сессии" : "Goal for the next session"}
        <textarea value={goal} maxLength={2000} rows={2} style={{ display: "block", width: "100%" }}
          onChange={(event) => { setGoal(event.target.value); setSeed(undefined); setCopied(false); }} disabled={action.pending} />
      </label>
      <button type="button" disabled={action.pending || goal.trim() === ""} onClick={() => void generate()}>
        {action.pending ? (ru ? "Читаю историю…" : "Reading history…") : (ru ? "Собрать seed" : "Build seed")}
      </button>
      {error === undefined ? null : <p role="alert">{error}</p>}
      {seed === undefined ? null : <>
        <p>{ru ? "Проверь seed, затем вставь в новую сессию. Старый чат не изменится." : "Review the seed, then paste it into a new session. This conversation will stay unchanged."}</p>
        <textarea aria-label="Seed" readOnly value={seed} rows={9} />
        <button type="button" onClick={() => void navigator.clipboard.writeText(seed).then(() => setCopied(true), () =>
          setError(ru ? "Копирование недоступно. Скачай файл или выдели текст." : "Copy is unavailable. Download the file or select the text."))}>
          {copied ? (ru ? "Скопировано" : "Copied") : (ru ? "Скопировать" : "Copy")}
        </button>
        <button type="button" onClick={download}>{ru ? "Скачать Markdown" : "Download Markdown"}</button>
      </>}
    </div>
  </SheetFrame>;
}
