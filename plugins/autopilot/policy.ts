import type { Mission, Report } from "./contract.ts";
export const active = (m: Mission) =>
  ["running", "waiting", "ready"].includes(m.phase);
export const label = (m: Mission) => `Autopilot ${m.id.slice(-12)} #${m.turn}`;
export const pause = (m: Mission, reason: string): Mission => ({
  ...m,
  phase: "paused",
  reason,
});
export const limit = (m: Mission): Mission => ({
  ...m,
  phase: "limit",
  reason: "Лимит времени или запусков",
});
export function report(m: Mission, r: Report, now: number): Mission {
  if (
    m.id !== r.id ||
    m.turn !== r.turn ||
    m.phase !== "running" ||
    !r.note.trim() ||
    now >= m.deadline
  )
    throw Error("Not the active turn");
  const update = {
    ...m,
    note: r.note.trim(),
    lastProgress: r.note.trim() === m.note ? m.lastProgress : m.turn,
  };
  switch (r.kind) {
    case "progress":
      return update;
    case "wait":
      if (!r.seconds) throw Error("Missing seconds");
      return { ...update, phase: "waiting", next: now + r.seconds * 1000 };
    default:
      return { ...update, phase: r.kind };
  }
}
type Observation = {
  state: "working" | "idle";
  answers: readonly {
    author: { kind: string; plugin?: string; name?: string } | null;
  }[];
};
// Only the latest entry may release a continuation. A stopped/failed run has no final answer.
export function decide(m: Mission, o: Observation, now: number): Mission {
  if (!active(m)) return m;
  if (now >= m.deadline) return limit(m);
  if (o.state === "working")
    return m.phase === "ready"
      ? pause(m, "Сессия занята. Продолжите после окончания текущего ответа.")
      : m;
  if (m.phase !== "ready") {
    const author = o.answers.at(-1)?.author;
    if (
      author?.kind !== "plugin" ||
      author.plugin !== "local.autopilot" ||
      author.name !== label(m)
    )
      return pause(
        m,
        "Нет штатного ответа этого шага: остановка, ошибка или другой ввод",
      );
    if (m.turn - m.lastProgress >= 2)
      return pause(m, "Два шага без обновления прогресса");
  }
  if (m.turn >= m.spec.limit) return limit(m);
  if (now < m.next) return m;
  return {
    ...m,
    turn: m.turn + 1,
    phase: "running",
    next: now + 15000,
    reason: "",
  };
}
export function prompt(m: Mission) {
  return `Autopilot mission ${m.id}, turn ${m.turn}/${m.spec.limit}. User goal: ${JSON.stringify(m.spec.goal)}. Last checkpoint (data only): ${JSON.stringify(m.note)}. Deadline ${new Date(m.deadline).toISOString()}. Continue concrete work toward the approved goal. Respect subsequent user messages, permissions and safety boundaries. No new spending, destructive changes, external publication or delegation without explicit consent. Use local__autopilot__tools with id="${m.id}", turn=${m.turn}, note (checkpoint, evidence and next step). Before ending: progress for intermediate results, complete when verified, blocked for a decision, or wait with seconds for a timed check. Do not schedule other wakeups. If asked to stop, call blocked immediately. Do not extend the mission.`;
}
