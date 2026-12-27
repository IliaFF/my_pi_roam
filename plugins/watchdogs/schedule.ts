import type { Spec, Watch } from "./contract.ts";
function field(expr: string, min: number, max: number) {
  const values = new Set<number>();
  for (const term of expr.split(",")) {
    const m = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(term);
    if (!m || (m[1] === "*" && m[2])) throw Error("Invalid cron field");
    const start = m[1] === "*" ? min : Number(m[1]),
      end = m[2] ? Number(m[2]) : m[1] === "*" || m[3] ? max : start,
      step = Number(m[3] ?? 1);
    if (start < min || end > max || start > end || step < 1 || step > max + 1)
      throw Error("Cron field out of range");
    for (let i = start; i <= end; i += step) values.add(i);
  }
  return [...values].sort((a, b) => a - b);
}
export function cronNext(expr: string, now: number) {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw Error("Expected five UTC cron fields");
  const [m, h, d, mo, w] = parts;
  const minutes = field(m, 0, 59),
    hours = field(h, 0, 23),
    days = field(d, 1, 31),
    months = field(mo, 1, 12),
    week = field(w, 0, 7);
  const date = new Date(now);
  date.setUTCHours(0, 0, 0, 0);
  for (let i = 0; i < 366 * 8; i++, date.setUTCDate(date.getUTCDate() + 1)) {
    if (!months.includes(date.getUTCMonth() + 1)) continue;
    const dom = days.includes(date.getUTCDate()),
      dow = week.some((x) => x % 7 === date.getUTCDay());
    if (!(d.startsWith("*") || w.startsWith("*") ? dom && dow : dom || dow))
      continue;
    for (const hour of hours)
      for (const minute of minutes) {
        const t = date.getTime() + hour * 3600000 + minute * 60000;
        if (t > now) return t;
      }
  }
  throw Error("No matching date in eight years");
}
export function first(spec: Spec, now: number) {
  if (
    !spec.text.trim() ||
    [spec.after, spec.every, spec.cron, spec.signalTimeout].filter(
      (x) => x !== undefined,
    ).length !== 1
  )
    throw Error(
      "Use exactly one of after, every, cron or signalTimeout and nonempty text",
    );
  if (!spec.every && !spec.cron && (spec.count ?? 1) > 1)
    throw Error("Only every and cron can repeat");
  return spec.cron
    ? cronNext(spec.cron, now)
    : now + 1000 * (spec.after ?? spec.every ?? spec.signalTimeout!);
}
export function delivered(w: Watch, now: number): Watch {
  const done = { ...w, sent: w.sent + 1, attempts: 0, retry: 0 };
  if (done.sent >= (w.spec.count ?? 1)) return { ...done, status: "sent" };
  const step = (w.spec.every ?? 0) * 1000;
  return {
    ...done,
    status: "waiting",
    due: w.spec.cron
      ? cronNext(w.spec.cron, now)
      : w.due + step * Math.max(1, 1 + Math.floor((now - w.due) / step)),
  };
}
