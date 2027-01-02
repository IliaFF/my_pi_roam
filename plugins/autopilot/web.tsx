import {
  BACKGROUND_CONTEXT,
  defineFacet,
  Translations,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
  BoltIcon,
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
  ap,
  messages,
  Kind,
  names,
  type Mission,
  MAX_TURNS,
  Pilot,
} from "./contract.ts";
import styles from "./panel.module.css";
const show = {
  id: ap.id("open"),
  title: messages.message("open"),
  icon: BoltIcon,
};
export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  command(self, show);
  switchesPage(self, Kind, {
    makeRow: CheckRow,
    title: messages.message("title"),
    icon: BoltIcon,
    switches: names,
    note: messages.message("note"),
    hiddenLine: messages.message("hidden"),
    labels: {
      status: { label: messages.message("status") },
      progress: { label: messages.message("progress") },
      wait: { label: messages.message("wait") },
      blocked: { label: messages.message("blocked") },
      complete: { label: messages.message("complete") },
    },
  });
  self.contribute(SessionParts, [
    sidePart({
      token: plugin("local.autopilot").sidePart<undefined>("panel"),
      title: messages.message("title"),
      icon: BoltIcon,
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
const labels = {
  ready: "Ожидает запуска",
  running: "Работает",
  waiting: "Ожидание",
  blocked: "Нужен ваш ответ",
  paused: "Пауза",
  complete: "Завершено",
  cancelled: "Остановлено",
  limit: "Достигнут лимит",
};
function Panel({ session }: SidePartProps<undefined>) {
  return <Dashboard key={session} session={session} />;
}
function Dashboard({ session }: Pick<SidePartProps<undefined>, "session">) {
  const held = useHeld(Pilot, { session }, none),
    api = held.kind === "ready" ? held.held.plain : undefined,
    action = useAction(api);
  const [m, set] = useState<Mission | null>(),
    [rev, refresh] = useState(0),
    [goal, edit] = useState(""),
    [plasma, enablePlasma] = useState(false),
    [oracle, showOracle] = useState(""),
    [minutes, duration] = useState("30"),
    [limit, cap] = useState("5"),
    [error, fail] = useState(false);
  useEffect(() => {
    if (!api) return;
    const ctrl = new AbortController();
    let pending = false;
    const load = async () => {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const value = await api.status(
          {},
          withAbortSignal(
            AbortSignal.any([ctrl.signal, AbortSignal.timeout(10000)]),
            BACKGROUND_CONTEXT,
          ),
        );
        const summary = value
          ? await api.oracle(
              {},
              withAbortSignal(
                AbortSignal.any([ctrl.signal, AbortSignal.timeout(10000)]),
                BACKGROUND_CONTEXT,
              ),
            )
          : "";
        if (!ctrl.signal.aborted) {
          showOracle(summary);
          set(value);
          fail(false);
        }
      } catch {
        if (!ctrl.signal.aborted) fail(true);
      } finally {
        pending = false;
      }
    };
    void load();
    const timer = setInterval(load, 4000);
    return () => {
      ctrl.abort();
      clearInterval(timer);
    };
  }, [api, rev]);
  if (!api)
    return (
      <p>{held.kind === "loading" ? "…" : "Нужно право отправки сообщений."}</p>
    );
  const change = async (mode: "start" | "pause" | "resume" | "cancel") => {
    const result = await action.run((ctx) =>
      mode === "start"
        ? api.start(
            {
              goal:
                (plasma && !/^\s*\[plasma[ _-]*ml\]/i.test(goal)
                  ? "[Plasma ML] "
                  : "") + goal.trim(),
              minutes: Number(minutes),
              limit: Number(limit),
            },
            ctx,
          )
        : api.control({ id: m!.id, action: mode }, ctx),
    );
    if (result.kind === "done") {
      set(result.value);
      if (mode === "start") edit("");
    }
    refresh((n) => n + 1);
  };
  const ended = !m || ["complete", "limit", "cancelled"].includes(m.phase),
    paused = m?.phase === "blocked" || m?.phase === "paused";
  return (
    <div className={styles.panel}>
      {error && <p role="alert">Не удалось обновить состояние.</p>}
      {action.error && <p role="alert">{action.error}</p>}
      {m === undefined && "…"}
      {m && (
        <article>
          <strong>
            {labels[m.phase]} · {m.turn}/{m.spec.limit}
          </strong>
          <span style={{ whiteSpace: "pre-wrap" }}>{m.spec.goal}</span>
          {!ended && !oracle && (
            <button
              disabled={action.pending}
              onClick={async () => {
                const r = await action.run((ctx) =>
                  api.connect({ id: m.id }, ctx),
                );
                if (r.kind === "done") showOracle(r.value);
                refresh((n) => n + 1);
              }}
            >
              Подключить Oracle · Plasma ML
            </button>
          )}
          {oracle && (
            <details>
              <summary>Research Oracle · Plasma ML</summary>
              <small style={{ whiteSpace: "pre-wrap" }}>{oracle}</small>
            </details>
          )}
          <small>Лимит до {new Date(m.deadline).toLocaleString()}</small>
          {m.phase === "waiting" && (
            <small>
              Проверка не раньше {new Date(m.next).toLocaleString()}
            </small>
          )}
          {m.note && <span style={{ whiteSpace: "pre-wrap" }}>{m.note}</span>}
          {m.reason && <small>{m.reason}</small>}
          {!ended ? (
            <>
              <button
                disabled={action.pending}
                onClick={() => void change(paused ? "resume" : "pause")}
              >
                {paused ? "Продолжить" : "Пауза"}
              </button>
              <button
                disabled={action.pending}
                onClick={() => void change("cancel")}
              >
                Завершить автопилот
              </button>
              <small>
                Пауза и завершение запрещают новые шаги. Текущий ответ
                прерывается кнопкой «Стоп» в чате. Время на паузе учитывается.
              </small>
            </>
          ) : (
            <button onClick={() => edit(m.spec.goal)}>Скопировать цель</button>
          )}
        </article>
      )}
      {m !== undefined && ended && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void change("start");
          }}
        >
          <strong>Автономная задача</strong>
          <label>
            <input
              type="checkbox"
              checked={plasma}
              onChange={(e) => enablePlasma(e.target.checked)}
            />{" "}
            Research Oracle · Plasma ML
          </label>
          <small>
            В папке Plasma ML подключается автоматически. В других папках
            отметьте вручную.
          </small>
          <textarea
            required
            maxLength={plasma ? 2488 : 2500}
            rows={6}
            placeholder="Цель, ограничения и как проверить результат"
            value={goal}
            onChange={(e) => edit(e.target.value)}
          />
          <label>
            Минут (1–1440){" "}
            <input
              required
              type="number"
              min="1"
              max="1440"
              value={minutes}
              onChange={(e) => duration(e.target.value)}
            />
          </label>
          <label>
            Запусков (1–{MAX_TURNS}){" "}
            <input
              required
              type="number"
              min="1"
              max={MAX_TURNS}
              value={limit}
              onChange={(e) => cap(e.target.value)}
            />
          </label>
          <small>
            Каждый запуск вызывает модель. Лимиты ограничивают новые запуски, а
            не стоимость или длительность текущего ответа. Цель и отчёт видны
            участникам сессии.
          </small>
          <button disabled={action.pending || !goal.trim()}>
            Запустить в этой сессии
          </button>
        </form>
      )}
    </div>
  );
}
