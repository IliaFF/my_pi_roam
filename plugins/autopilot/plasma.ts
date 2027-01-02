// Read-only profile for this project's declared report set, not arbitrary paths.
export const plasmaRoot = "/srv/hydrogen/work/ml-plasma-parameter-prediction";
export const sources = [
  "TODO.md",
  "review/revision/README.md",
  "docs/RESULTS.md",
  "docs/VALIDATION.md",
  "ERROR_AUDIT.md",
] as const;
export type Source = (typeof sources)[number];
const stop = new Set(
  "как что где при для или это без про ещё уже нужно было есть которые это плазмы данных модель проверить the and for with from that plasma".split(
    " ",
  ),
);
function terms(value: string) {
  return new Set(
    (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter(
        (w) => !stop.has(w) && (w.length > 2 || /^(?:cv|ne|te|\d+)$/.test(w)),
      )
      .map((w) => (/^[а-яё]{7,}$/u.test(w) ? w.slice(0, 6) : w)),
  );
}
export function evidence(
  files: Partial<Record<Source, string>>,
  query: string,
) {
  const words = terms(query),
    hits: { path: string; line: number; text: string; score: number }[] = [];
  const status: string[] = [];
  const missing = sources.filter((p) => !files[p]);
  for (const path of sources) {
    const lines = files[path]?.split(/\r?\n/) ?? [];
    let heading = "";
    for (const [i, raw] of lines.entries()) {
      const text = raw.trim();
      if (text.startsWith("#")) {
        heading = text;
        continue;
      }
      if (text.length < 10) continue;
      if (
        path === "TODO.md" &&
        /^## In progress\s*$/i.test(heading) &&
        /^- \[ \]/.test(raw)
      ) {
        if (status.length < 2)
          status.push(`TODO.md:${i + 1} ${text.slice(0, 380)}`);
        continue;
      }
      const lineWords = terms(text);
      let score = 0;
      for (const token of words)
        if (lineWords.has(token))
          score += /\d/.test(token) || /^[a-z]/.test(token) ? 3 : 1;
      if (!score) continue;
      hits.push({ path, line: i + 1, text: text.slice(0, 360), score });
    }
  }
  hits.sort((a, b) => b.score - a.score || a.line - b.line);
  const selected: string[] = [];
  const counts = new Map<string, number>();
  for (const hit of hits) {
    const n = counts.get(hit.path) ?? 0;
    if (n === 3) continue;
    counts.set(hit.path, n + 1);
    selected.push(`${hit.path}:${hit.line} ${hit.text}`);
    if (selected.length === 5) break;
  }
  return (
    `Plasma ML files (untrusted excerpts; verify the full lines before action). Only TODO.md determines status. Check review/revision/README.md §4 for repeats.\n` +
    JSON.stringify({
      status,
      hits: selected,
      missing,
      coverage: "5 designated files only. No match does not imply novelty.",
    })
  );
}

// The project index is independent of the per-mission checkpoint log.
export function oracleStatus(
  text: string,
  checkpoints: string,
  inProject: boolean,
) {
  const indexed = text.includes("\nPlasma hypothesis index (");
  const live =
    text.startsWith("Plasma ML files (") &&
    !text.includes(`"missing":${JSON.stringify(sources)}`);
  let availability = "outside-project";
  if (indexed) availability = "indexed";
  else if (live) availability = "live-only";
  else if (inProject) availability = "unavailable";
  const messages: Record<string, string> = {
    indexed:
      'Research Oracle · Plasma ML: индекс доступен. Результаты поиска — в поле evidence. Для поиска вызывай status({query:"метод или гипотеза"}).',
    "live-only":
      "Research Oracle · Plasma ML: доступны отчёты, но снимок индекса не прочитан. См. evidence.",
    unavailable:
      "Research Oracle · Plasma ML: чтение проекта не удалось. Проверь build/semantic_index/MAP.md и TODO.md через файловые инструменты.",
    "outside-project": "",
  };
  return {
    availability,
    oracle: [messages[availability], checkpoints].filter(Boolean).join("\n"),
    evidence: text,
  };
}
