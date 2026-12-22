import { defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { type Access, type Command, command, SheetFrame, useAction, useCommand, useHeld } from "@earendil-works/pi-roam/v1/web";
import { composerPart, type ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import { layout } from "./catalog.ts";
import { type Catalog, Panel } from "./contract.ts";
import { providers } from "./plugin.ts";
import styles from "./panel.module.css";

const messages = providers.messages({
  en: { open: "OpenRouter: providers for this model (/providers)" },
  ru: { open: "OpenRouter: провайдеры текущей модели (/providers)" },
});
const Open: Command = { id: providers.id("open"), title: messages.message("open") };
const NO_READ = [] as const;
const MODEL = ["model"] as const;
type Params = { session: SessionId; conversation: ConversationKey };
type Read = Access<typeof Panel, "read">;
type Configure = Access<typeof Panel, "configure">;
type Target = Parameters<Configure["reset"]>[0]["target"];

function tr(en: string, ru: string) {
  return /^ru\b/i.test(document.documentElement.lang || navigator.language) ? ru : en;
}

export default defineFacet((_host, self) => {
  command(self, Open);
  composerPart(self, { slot: "below", part: providers.id("controls"), component: Commands });
});

function Commands({ where }: ComposerButtonProps) {
  if (where.session === undefined || where.conversation === undefined) return null;
  return <InConversation key={`${where.session}:${where.conversation}`} session={where.session} conversation={where.conversation} />;
}

function InConversation(params: Params) {
  const [shown, show] = useState(false);
  const choice = useHeld(ConversationChoice, params, MODEL);
  const target = choice.kind === "ready" ? choice.held.data.model ?? undefined : undefined;
  useCommand(Open, choice.kind !== "ready" ? undefined : () => show(true));
  const hold = useHeld(Panel, shown ? params : undefined, NO_READ);
  if (!shown) return null;
  const close = () => show(false);
  return <SheetFrame title={tr("OpenRouter providers", "Провайдеры OpenRouter")} onClose={close}>
    {hold.kind === "ready" && hold.held.can.read !== undefined
      ? <Table key={JSON.stringify([target?.provider, target?.model])} read={hold.held.can.read} configure={hold.held.can.configure} target={target} />
      : <p className={styles.body}>{hold.kind === "failed" ? hold.error : hold.kind === "loading" ? tr("Loading…", "Загрузка…") :
          tr("Panel unavailable.", "Панель недоступна.")}</p>}
  </SheetFrame>;
}

function Table({ read, configure, target }: { read: Read; configure: Configure | undefined; target: Target | undefined }) {
  const [catalog, setCatalog] = useState<Catalog>();
  const [all, setAll] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const { run: load, pending: loading, error: loadError } = useAction(read);
  const { run: save, pending: saving, error: saveError } = useAction(configure);
  const ready = catalog?.kind === "ready" ? catalog : undefined;
  const busy = loading || saving;
  const order = ready?.pinned ? [ready.pinned] : ready?.configured ?? [];
  const rows = ready === undefined ? [] : layout(ready.rows, order, all);
  const shortlist = new Set(ready === undefined ? [] : layout(ready.rows, order, false).map(({ tag }) => tag));
  const selectable = new Set(ready?.rows.filter(({ selectable }) => selectable).map(({ tag }) => tag));
  const absent = order.filter((tag) => !rows.some((row) => row.tag === tag));
  useEffect(() => {
    let live = true;
    void load((ctx) => read.load({}, ctx)).then((result) => {
      if (live && result.kind === "done") setCatalog(result.value);
    });
    return () => { live = false; };
  }, [read, load, refresh]);

  const pin = async (tag: string) => {
    if (!configure || !ready || !shortlist.has(tag) || !selectable.has(tag)) return;
    const result = await save((ctx) => configure.pin({ target: ready.target, tag }, ctx));
    if (result.kind === "done") setCatalog({ ...ready, pinned: result.value });
  };
  const reset = async () => {
    const selected = ready?.target ?? target;
    if (!configure || !selected) return;
    // Do not send the composer's extra model fields (e.g. thinking) in the RPC.
    const result = await save((ctx) => configure.reset({ target: { provider: selected.provider, model: selected.model } }, ctx));
    if (result.kind === "done" && ready) setCatalog({ ...ready, pinned: null });
  };
  return <div className={styles.body}>
    <div className={styles.controls}>
      <button type="button" disabled={busy} onClick={() => setRefresh(refresh + 1)}>{tr("Refresh", "Обновить")}</button>
      <label><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> {tr("All endpoints", "Все провайдеры")}</label>
      {configure && (ready?.pinned || (loadError && target)) ? <button type="button" disabled={busy} onClick={() => void reset()}>
        {tr("Reset to configured route", "Сбросить на маршрут из настроек")}
      </button> : null}
    </div>
    {loading && <p role="status">{tr("Loading OpenRouter catalog…", "Загружаю каталог OpenRouter…")}</p>}
    {loadError && <p role="alert">{loadError}</p>}
    {saveError && <p role="alert">{saveError}</p>}
    {catalog?.kind === "inactive" && <p>{tr("Select a built-in OpenRouter model using the chat-completions API.",
      "Выбери модель встроенного OpenRouter с API chat completions.")}</p>}
    {ready && <>
      <p><strong>{ready.target.model}</strong> · {new Date(ready.at).toLocaleTimeString()}</p>
      <p role="status">{ready.pinned !== null
        ? tr(`Pinned: ${ready.pinned} (no fallbacks)`, `Закреплён: ${ready.pinned} (без фолбэков)`)
        : order.length > 0 ? order.join(" → ") : tr("OpenRouter default routing", "Маршрут OpenRouter по умолчанию")}</p>
      <small>{tr("Prices: USD per 1M tokens. Speed: p50 over 30 min, tokens/s. Route order is not proof of which endpoint served a reply.",
        "Цены: USD за 1 млн токенов. Скорость: p50 за 30 мин, токенов/с. Порядок маршрутов не показывает, кто фактически обработал запрос.")}</small>
      {!ready.authenticated && <small>{tr("Public catalog: speed may be unavailable.", "Публичный каталог: скорость может быть недоступна.")}</small>}
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead><tr>{[tr("Endpoint", "Провайдер"), tr("Type", "Тип"), tr("Cache", "Кеш"), tr("Input", "Вход"), tr("Output", "Выход"),
            tr("Tok/s", "Ток/с"), tr("Route", "Маршрут"), ...(configure ? [tr("Action", "Действие")] : [])].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{rows.map((row) => {
            const index = order.indexOf(row.tag);
            const role = index === 0 ? tr("Primary", "Основной") : index > 0 ? tr(`Fallback ${index}`, `Запасной ${index}`)
              : row.eligible ? tr("Candidate", "Кандидат") : tr("Excluded", "Исключён");
            return <tr key={row.tag}><th scope="row">{row.tag}</th><td>{row.quantization ?? "—"}</td>
              <td>{price(row.cache)}</td><td>{price(row.input)}</td><td>{price(row.output)}</td>
              <td>{row.speed?.toFixed(1) ?? "—"}</td><td>{role}</td>
              {configure && <td>{shortlist.has(row.tag) && selectable.has(row.tag) && row.tag !== ready.pinned
                ? <button type="button" disabled={busy} onClick={() => void pin(row.tag)}>{tr("Pin", "Закрепить")}</button> : "—"}</td>}
            </tr>;
          })}</tbody>
        </table>
      </div>
      {absent.length > 0 && <small>{tr("Missing from the fresh catalog", "Нет в свежем каталоге")}: {absent.join(", ")}</small>}
      {!all && rows.length < ready.rows.length && <small>{tr("Hidden endpoints", "Скрыто провайдеров")}: {ready.rows.length - rows.length}</small>}
      {!configure && <small>{tr("Configure permission is required to change the route.", "Для выбора маршрута нужно право Configure.")}</small>}
      <small>{tr("With the Roam 1.10 routing patch active, the pin also covers compaction and cache warming for this account and model. Otherwise only chat is pinned.",
        "С активным патчем Roam 1.10 закрепление действует и на сжатие, и на подогрев для этого аккаунта и модели. Без патча — только на чат.")}</small>
      {ready.warming && <small>{tr("If needed, turn off Keep cache warm in the provider’s settings.", "При необходимости отключи Keep cache warm в настройках провайдера.")}</small>}
    </>}
  </div>;
}

const price = (value: number | null) => value === null ? "—" : `$${value.toFixed(6)}`;
