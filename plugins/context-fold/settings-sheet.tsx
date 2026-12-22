import { type Access, SheetFrame, useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { FoldPanel } from "./contract.ts";
import { DEFAULT_SETTINGS, type FoldSettings, validSettings } from "./settings.ts";

export type PanelRead = Access<typeof FoldPanel, "read">;
export type PanelConfigure = Access<typeof FoldPanel, "configure">;

type Stats = Awaited<ReturnType<PanelRead["load"]>>;
type Numeric = "coldPercent" | "warmPercent" | "stepPercent" | "tailTokens" | "cacheIdleMinutes";

export function SettingsSheet({ read, configure, close }: {
  read: PanelRead; configure: PanelConfigure | undefined; close: () => void;
}) {
  const { run: load, pending: loading, error: loadError } = useAction(read);
  const { run: save, pending: saving, error: saveError } = useAction(configure);
  const [stats, setStats] = useState<Stats>();
  const [draft, setDraft] = useState<FoldSettings>();
  const [saved, setSaved] = useState(false);
  const ru = /^ru\b/i.test(document.documentElement.lang || navigator.language);
  const tr = (en: string, russian: string) => ru ? russian : en;
  useEffect(() => {
    let live = true;
    void load((ctx) => read.load({}, ctx)).then((result) => {
      if (live && result.kind === "done") { setStats(result.value); setDraft(result.value.settings); }
    });
    return () => { live = false; };
  }, [read, load]);
  const edit = (values: Partial<FoldSettings>) => {
    setDraft((prior) => prior === undefined ? undefined : ({ ...prior, ...values }));
    setSaved(false);
  };
  const commit = async () => {
    if (draft === undefined || configure === undefined || !validSettings(draft)) return;
    const result = await save((ctx) => configure.save(draft, ctx));
    if (result.kind === "done") {
      setDraft(result.value);
      setStats((current) => current === undefined ? undefined : { ...current, settings: result.value });
      setSaved(true);
    }
  };
  const fields: ReadonlyArray<[Numeric, string, number, number]> = [
    ["coldPercent", tr("Cold-cache threshold (%)", "Порог без попаданий в кеш (%)"), 5, 75],
    ["warmPercent", tr("Warm-cache threshold (%)", "Порог при попаданиях в кеш (%)"), 5, 75],
    ["stepPercent", tr("Warm-cache fold step (%)", "Шаг сворачивания при тёплом кеше (%)"), 1, 50],
    ["cacheIdleMinutes", tr("Cache idle warning (minutes; 0 = off)", "Предупреждение о простое кеша (минуты; 0 = выкл.)"), 0, 1440],
    ["tailTokens", tr("Recent context to keep (approx. tokens)", "Оставлять свежий контекст (примерно токенов)"), 500, 100000],
  ];
  return <SheetFrame title={tr("Context Fold settings", "Настройки Context Fold")} onClose={close}>
    <div style={{ display: "grid", gap: "0.7rem", padding: "1rem" }}>
      <small>{tr("Applies to this conversation. The original transcript is never changed.", "Только для этой беседы. История чата не меняется.")}</small>
      {loadError ? <p role="alert">{loadError}</p> : null}
      {saveError ? <p role="alert">{saveError}</p> : null}
      {loading ? <p>{tr("Loading…", "Загрузка…")}</p> : null}
      {stats === undefined ? null : <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "0.25rem 1rem" }}>
        <dt>{tr("Fold events", "Сворачиваний")}</dt><dd>{stats.events}</dd>
        <dt>{tr("Indexed results", "Результатов в индексе")}</dt><dd>{stats.indexed}</dd>
        <dt>{tr("Estimated tokens masked across the index", "Токенов свёрнуто по индексу (оценка)")}</dt><dd>{stats.maskedTokens.toLocaleString()}</dd>
        <dt>{tr("Pinned open", "Закреплено развёрнутыми")}</dt><dd>{stats.unfolded}</dd>
      </dl>}
      {draft === undefined ? null : <form onSubmit={(event) => { event.preventDefault(); void commit(); }}>
        <fieldset disabled={configure === undefined || saving} style={{ display: "grid", gap: "0.7rem", border: 0, padding: 0 }}>
          <label><input type="checkbox" checked={draft.enabled} onChange={(event) => edit({ enabled: event.target.checked })} /> {tr("Enable Context Fold", "Включить Context Fold")}</label>
          <label style={{ display: "grid", gap: "0.3rem" }}>{tr("Compaction mode", "Режим сжатия")}
            <select value={draft.compaction} onChange={(event) => edit({ compaction: event.target.value === "native" ? "native" : "index" })}>
              <option value="index">{tr("Verbatim index (no model call)", "Дословный индекс (без запроса к модели)")}</option>
              <option value="native">{tr("Native Pi Roam summary", "Штатная сводка Pi Roam")}</option>
            </select>
          </label>
          {fields.map(([key, title, min, max]) => <label key={key} style={{ display: "grid", gap: "0.3rem" }}>{title}
            <input type="number" required min={min} max={max} step={1} value={Number.isNaN(draft[key]) ? "" : draft[key]}
              onChange={(event) => edit({ [key]: event.target.valueAsNumber })} />
          </label>)}
          {draft.coldPercent > draft.warmPercent ? <p role="alert">{tr("The cold threshold cannot exceed the warm threshold.", "Порог без кеша не может быть выше порога с кешем.")}</p> : null}
          {configure === undefined ? null : <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem" }}>
            <button type="submit" disabled={!validSettings(draft)}>{saving ? tr("Saving…", "Сохраняю…") : tr("Save", "Сохранить")}</button>
            <button type="button" onClick={() => edit(DEFAULT_SETTINGS)}>{tr("Restore defaults", "Вернуть значения по умолчанию")}</button>
          </div>}
        </fieldset>
        {configure === undefined ? <small>{tr("Read only: editing requires Configure access.", "Только просмотр: для изменений нужен доступ к настройкам сессии.")}</small> : null}
        {saved ? <small role="status">{tr("Saved. Applies to subsequent requests and compactions.", "Сохранено. Действует со следующих запросов и сжатий.")}</small> : null}
      </form>}
    </div>
  </SheetFrame>;
}
