import { defineFacet, Translations, sessionOf, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Command, command, type EntryRecord, SheetFrame, useAction, useCommand, useHeld, useLinks, useMe, useLocate, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { SessionView } from "@earendil-works/pi-roam/v1/transcript";
import { composerPart, type ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import { receiveSeed, stageSeed } from "./handoff-draft.ts";
import { CacheBadge } from "./cache-badge.tsx";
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
  self.contribute(Translations, messages.translations);
  command(self, Handoff);
  command(self, Settings);
  composerPart(self, { slot: "below", part: contextFold.id("handoff-controls"), component: Commands });
});

function Commands({ where, insert }: ComposerButtonProps) {
  const me = useMe();
  const person = me?.kind === "person" ? me.person : undefined;
  useEffect(() => {
    if (!person || where.session === undefined || where.conversation !== ROOT_MAIN) return;
    return receiveSeed(where.session, insert, person);
  }, [where.session, where.conversation, insert, person]);
  if (where.session === undefined || where.conversation === undefined) return null;
  return <>
    <CacheBadge session={where.session} conversation={where.conversation} />
    <HandoffInSession key={JSON.stringify([where.session, where.conversation])}
      session={where.session} conversation={where.conversation} />
  </>;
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
  const me = useMe();
  const from = useLocate({ kind: "workspace", workspace: session });
  const parent = from.kind === "ready" ? from.path.at(-2)?.workspace : undefined;
  const parentHold = useWorkspace(parent, NO_READ);
  const make = parentHold.kind === "ready" ? parentHold.held.can.make : undefined;
  const create = useAction(make);
  const links = useLinks();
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
  const openNew = async () => {
    if (make === undefined || seed === undefined || me?.kind !== "person") return;
    setError(undefined);
    const currentSeed = seed;
    const result = await create.run(async (ctx) => {
      const { workspace } = await make.makeWorkspace({
        kind: SessionWorkspace.name,
        name: `${ru ? "Продолжение" : "Continue"}: ${goal.trim().replace(/\s+/g, " ")}`.slice(0, 120),
        // A custom default workspace view may not mount a conversation composer.
        input: { shared: false, opensWith: SessionView },
      }, ctx);
      return sessionOf(workspace);
    });
    if (result.kind === "failed") { setError(result.error); return; }
    if (result.kind !== "done") return;
    stageSeed(result.value, currentSeed, me.person);
    links.open({ kind: "workspace", workspace: result.value }, { kind: "view", view: SessionView });
    close();
  };
  const copy = async () => {
    if (seed === undefined) return;
    try {
      await navigator.clipboard.writeText(seed);
      setCopied(true);
      setError(undefined);
    } catch {
      setError(ru ? "Копирование недоступно. Скачай файл или выдели текст." : "Copy is unavailable. Download the file or select the text.");
    }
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
          onChange={(event) => { setGoal(event.target.value); setSeed(undefined); setCopied(false); }} disabled={action.pending || create.pending} />
      </label>
      <button type="button" disabled={action.pending || create.pending || goal.trim() === ""} onClick={() => void generate()}>
        {action.pending ? (ru ? "Читаю историю…" : "Reading history…") : (ru ? "Собрать seed" : "Build seed")}
      </button>
      {error === undefined ? null : <p role="alert">{error}</p>}
      {seed === undefined ? null : <>
        <p>{ru ? "Проверь seed. Можно открыть приватную сессию с черновиком или скачать файл. Старый чат не изменится." : "Review the seed. Open it as a draft in a private session or download it. This conversation stays unchanged."}</p>
        <textarea aria-label="Seed" value={seed} rows={9} disabled={create.pending}
          onChange={(event) => { setSeed(event.target.value); setCopied(false); }} />
        <button type="button" disabled={make === undefined || create.pending || !seed.trim()} onClick={() => void openNew()}>
          {create.pending ? (ru ? "Открываю…" : "Opening…") :
            (ru ? "Открыть новую приватную сессию" : "Open new private session")}
        </button>
        {make === undefined ? <small>{ru ? "Нет доступа к созданию сессии здесь. Можно скачать seed." :
          "You cannot create a session here. You can still download the seed."}</small> : null}
        <button type="button" onClick={() => void copy()}>
          {copied ? (ru ? "Скопировано" : "Copied") : (ru ? "Скопировать" : "Copy")}
        </button>
        <button type="button" onClick={download}>{ru ? "Скачать Markdown" : "Download Markdown"}</button>
      </>}
    </div>
  </SheetFrame>;
}
