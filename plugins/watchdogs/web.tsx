import {
  BACKGROUND_CONTEXT,
  defineFacet,
  Translations,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
  CalendarMonthIcon,
  CheckRow,
  command,
  plugin,
  useAction,
  useCommand,
  useHeld,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import {
  SessionParts,
  sidePart,
  type SidePartProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import {
  wd,
  messages,
  Kind,
  names,
  type Spec,
  type Watch,
  Watches,
} from "./contract.ts";
import styles from "./panel.module.css";
const show = {
  id: wd.id("open"),
  title: messages.message("open"),
  icon: CalendarMonthIcon,
};
export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  command(self, show);
  switchesPage(self, Kind, {
    makeRow: CheckRow,
    title: messages.message("title"),
    icon: CalendarMonthIcon,
    switches: names,
    note: messages.message("note"),
    hiddenLine: messages.message("hidden"),
    labels: {
      start: { label: messages.message("start") },
      list: { label: messages.message("list") },
      cancel: { label: messages.message("cancel") },
    },
  });
  self.contribute(SessionParts, [
    sidePart({
      token: plugin("local.watchdogs").sidePart<undefined>("panel"),
      title: messages.message("title"),
      icon: CalendarMonthIcon,
      component: Panel,
      placement: "beside",
      commands: ({ open }) => {
        useCommand(show, () => open());
        return null;
      },
    }),
  ]);
});
const none = [] as const;
const status = {
  waiting: "Ожидает",
  pending: "Отправка",
  sent: "Отправлено",
  failed: "Ошибка доставки",
  expired: "Время истекло",
  cancelled: "Остановлен",
};
function Panel({ session }: SidePartProps<undefined>) {
  const held = useHeld(Watches, { session }, none),
    api = held.kind === "ready" ? held.held.plain : undefined,
    action = useAction(api);
  const [items, setItems] = useState<Watch[]>(),
    [rev, refresh] = useState(0),
    [mode, select] = useState("after"),
    [text, setText] = useState(""),
    [value, setValue] = useState("5"),
    [count, setCount] = useState("1"),
    [error, fail] = useState(false);
  useEffect(() => {
    if (!api) return;
    const ctrl = new AbortController();
    let pending = false;
    const load = async () => {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const rows = await api.list(
          {},
          withAbortSignal(
            AbortSignal.any([ctrl.signal, AbortSignal.timeout(10000)]),
            BACKGROUND_CONTEXT,
          ),
        );
        if (!ctrl.signal.aborted) {
          setItems(rows);
          fail(false);
        }
      } catch {
        if (!ctrl.signal.aborted) fail(true);
      } finally {
        pending = false;
      }
    };
    void load();
    const timer = setInterval(load, 5000);
    return () => {
      ctrl.abort();
      clearInterval(timer);
    };
  }, [api, rev]);
  if (!api)
    return (
      <p>
        {held.kind === "loading" ? "…" : "Нужен доступ к отправке сообщений."}
      </p>
    );
  const repeat = mode === "every" || mode === "cron";
  const start = async () => {
    const spec: Spec = {
      text: text.trim(),
      [mode]: mode === "cron" ? value : Number(value) * 60,
      count: repeat ? Number(count) : 1,
    };
    const result = await action.run((ctx) => api.start(spec, ctx));
    if (result.kind === "done") setText("");
    refresh((n) => n + 1);
  };
  return (
    <div className={styles.panel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <strong>Пробудить агента этой сессии</strong>
        <textarea
          required
          maxLength={600}
          rows={3}
          placeholder="Что нужно проверить?"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <select
          aria-label="Событие"
          value={mode}
          onChange={(e) => {
            select(e.target.value);
            setValue(e.target.value === "cron" ? "0 9 * * 1-5" : "5");
          }}
        >
          <option value="after">Через, мин</option>
          <option value="every">Каждые, мин</option>
          <option value="cron">Cron · UTC</option>
          <option value="signalTimeout">Файл-сигнал · ждать, мин</option>
        </select>
        <input
          aria-label="Интервал или cron"
          required
          type={mode === "cron" ? "text" : "number"}
          min={1}
          max={mode === "signalTimeout" ? 43200 : 525600}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        {repeat && (
          <label>
            Срабатываний{" "}
            <input
              required
              type="number"
              min="1"
              max="100"
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          </label>
        )}
        <small>
          Каждое срабатывание запускает ответ модели. Текст виден участникам
          сессии.
        </small>
        <button disabled={action.pending || !text.trim()}>Создать</button>
      </form>
      {action.error && <p role="alert">{action.error}</p>}
      {error && <p>Не удалось обновить список</p>}
      {items?.length === 0 && <p>Нет наблюдений</p>}
      {items?.map((w) => {
        const live = w.status === "waiting" || w.status === "pending";
        return (
          <article key={w.id}>
            <strong>
              {status[w.status]} · {w.sent}/{w.spec.count ?? 1}
            </strong>
            <span>{w.spec.text}</span>
            {live && (
              <small>
                {w.signal ? "Ждать до" : "Запуск"}:{" "}
                {new Date(w.due).toLocaleString()}
              </small>
            )}
            {w.spec.cron && <code>{w.spec.cron} UTC</code>}
            {live && w.signal && (
              <small>
                Создайте на VPS файл:
                <br />
                <code>{w.signal}</code>
              </small>
            )}
            {live && (
              <button
                disabled={action.pending}
                onClick={async () => {
                  await action.run((ctx) => api.cancel({ id: w.id }, ctx));
                  refresh((n) => n + 1);
                }}
              >
                Остановить
              </button>
            )}
          </article>
        );
      })}
    </div>
  );
}
