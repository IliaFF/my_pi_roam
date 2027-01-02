"""Build a local, source-linked PINNs/FG7 evidence index without training models."""

from __future__ import annotations

import argparse
import collections
import csv
import hashlib
import io
import json
import math
import re
import sqlite3
from pathlib import Path

ROOT = Path.home() / "workspaces/Personal/VS_2_arch_H_kin/reports"
CACHE = Path.home() / ".cache/pi/research-oracle/fg7-v1.db"
PAIRS = range(385, 390)


def sources(reports: Path, data: Path) -> list[Path]:
    """List the supported snapshot, never searching unrelated folders."""
    return [
        reports / "pinns.tsv",
        reports / "baseline-01/replay.tsv",
        *[data / f"fg7-r{x}-paired.csv" for x in PAIRS],
        *[data / f"fg7-r{x}-summary.txt" for x in (386, 387, 388)],
    ]


def parse(path: Path, raw: bytes) -> list[tuple[int, str, str, str]]:
    """Return source line, family, group key and original row for each observation."""
    text = raw.decode("utf-8-sig")
    series = path.name.split("-")[1] if path.name.startswith("fg7-") else ""
    if path.suffix == ".txt":
        return [
            (n, "note", series, line)
            for n, line in enumerate(text.splitlines(), 1)
            if line.strip()
        ]
    reader = csv.DictReader(
        io.StringIO(text), delimiter="\t" if path.suffix == ".tsv" else ","
    )
    rows = []
    seen = set()
    for row in reader:
        if None in row or None in row.values():
            raise ValueError(f"{path}:{reader.line_num}: malformed row")
        if path.suffix == ".tsv":
            kind = "method" if path.name == "pinns.tsv" else "replay"
            key = row["method"]
            identity = key
        else:
            seed = row.get("seed") or row["run"]
            kind = row.get("kind", "forecast")
            if seed.startswith("oracle"):
                kind = "oracle"
            elif seed not in ("367", "368", "369"):
                kind = "other"
            pair = (
                row.get("pair")
                or row.get("mode")
                or f"{row['variant']}/{row['control']}"
            )
            key = ":".join(
                [
                    series,
                    row.get("dataset", "unlabelled"),
                    kind,
                    row.get("number", "-"),
                    pair,
                ]
            )
            identity = (key, seed)
        if identity in seen:
            raise ValueError(f"{path}:{reader.line_num}: duplicate {identity}")
        seen.add(identity)
        rows.append((reader.line_num, kind, key, json.dumps(row, ensure_ascii=False)))
    return rows


def refresh(db: sqlite3.Connection, files: list[Path]) -> list[str]:
    """Refresh changed files transactionally and drop stale rows for missing sources."""
    db.executescript("""CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY, digest TEXT);
    CREATE TABLE IF NOT EXISTS evidence(path TEXT, line INTEGER, kind TEXT, tag TEXT, body TEXT, PRIMARY KEY(path,line));
    CREATE VIRTUAL TABLE IF NOT EXISTS cards USING fts5(tag,body,refs);""")
    previous = dict(db.execute("SELECT path,digest FROM files"))
    changed = []
    with db:
        for path in files:
            try:
                raw = path.read_bytes()
            except FileNotFoundError:
                continue
            digest = hashlib.sha256(raw).hexdigest()
            name = str(path.resolve())
            if previous.pop(name, None) == digest:
                continue
            rows = parse(path, raw)
            db.execute("DELETE FROM evidence WHERE path=?", (name,))
            db.executemany(
                "INSERT INTO evidence VALUES(?,?,?,?,?)", ((name, *row) for row in rows)
            )
            db.execute("INSERT OR REPLACE INTO files VALUES(?,?)", (name, digest))
            changed.append(name)
        for name in previous:
            db.execute("DELETE FROM files WHERE path=?", (name,))
            db.execute("DELETE FROM evidence WHERE path=?", (name,))
            changed.append(name)
        if changed:
            build_cards(db)
    return changed


def score(rows: list[dict[str, str]]) -> str:
    """Count paired improvements separately from absolute pass counts and failures."""
    parts = []
    for metric in ("median", "maximum", "passed"):
        pairs = [
            (
                float(row[metric]),
                float(
                    row.get("control_" + metric)
                    or row.get("ctrl_" + metric)
                    or row["control"]
                ),
            )
            for row in rows
        ]
        valid = [(x, y) for x, y in pairs if math.isfinite(x) and math.isfinite(y)]
        if metric == "passed":
            parts.append(
                "прохождения опыт:контроль "
                + ", ".join(f"{x:g}:{y:g}" for x, y in valid)
            )
        else:
            wins = sum(x < y for x, y in valid)
            parts.append(f"{metric} ниже {wins}/{len(valid)}")
        if len(valid) != len(pairs):
            parts.append(f"{metric}: нечисловых/сбоев {len(pairs) - len(valid)}")
    return "; ".join(parts)


def build_cards(db: sqlite3.Connection) -> None:
    """Rebuild the small card layer without merging protocols or different controls."""
    grouped = collections.defaultdict(list)
    cards = []
    notes = {}
    for path, line, kind, tag, body in db.execute(
        "SELECT * FROM evidence ORDER BY path,line"
    ):
        ref = f"{Path(path).name}:{line}"
        if kind == "note":
            match = re.match(r"(\d+)\. ", body)
            if match:
                notes[tag, match[1]] = (body, ref)
            cards.append((tag + ":note", body, ref))
        elif kind in ("method", "replay"):
            row = json.loads(body)
            cards.append(
                (
                    kind + ":" + tag,
                    f"median_passed={row['median_passed']}; models={row['models']}; median_limit_ratio={float(row['median_limit_ratio']):.5g}; {row.get('file', '')}",
                    ref,
                )
            )
        else:
            grouped[tag].append((json.loads(body), ref))
    for tag, group in grouped.items():
        series, _, _, number, _ = tag.split(":")
        summary = score([row for row, _ in group])
        refs = ", ".join(ref for _, ref in group)
        if (series, number) in notes:
            _, ref = notes[series, number]
            refs += f"; см. {ref}"
        cards.append((tag, summary, refs))
    db.execute("DELETE FROM cards")
    db.executemany("INSERT INTO cards VALUES(?,?,?)", cards)


def ranking(db: sqlite3.Connection) -> list[str]:
    """Rank aggregate methods and check the matching replay fields, not source weights."""
    replay = {
        tag: (json.loads(body), line)
        for tag, body, line in db.execute(
            "SELECT tag,body,line FROM evidence WHERE kind='replay'"
        )
    }
    results = []
    for method, body, line in db.execute(
        "SELECT tag,body,line FROM evidence WHERE kind='method'"
    ):
        row = json.loads(body)
        score_value = float(row["median_passed"])
        check = "нет replay"
        if method in replay:
            other, n = replay[method]
            match = all(row.get(k) == v for k, v in other.items())
            verdict = "совпадает" if match else "РАСХОЖДЕНИЕ"
            check = f"{verdict} replay.tsv:{n}"
        results.append(
            (
                score_value,
                f"{method}: {score_value:g} (n={row['models']}); pinns.tsv:{line}; {check}",
            )
        )
    return [line for _, line in sorted(results, reverse=True)]


def overview(db: sqlite3.Connection) -> str:
    """Summarize coverage and the strongest within-protocol observations."""
    counts = dict(db.execute("SELECT kind,count(*) FROM evidence GROUP BY kind"))
    series = {
        json.loads(body)["file"]
        for (body,) in db.execute("SELECT body FROM evidence WHERE kind='method'")
    }
    lines = [
        f"PINNs_FP: {len(series)} серий, {counts.get('method', 0)} методов. Лидеры по median_passed:",
        *ranking(db)[:5],
        "FG7: число строк, не число независимых запусков: "
        + str(
            {k: v for k, v in counts.items() if k not in ("method", "replay", "note")}
        ),
    ]
    for tag, body, refs in db.execute(
        "SELECT * FROM cards WHERE tag LIKE '%:forecast:%' AND tag NOT LIKE '%:synth:%' AND body LIKE 'median ниже 3/3; maximum ниже 3/3;%' ORDER BY tag"
    ):
        lines.append(f"{tag} — {body} [{refs}]")
    lines.append(
        "Не объединять протоколы; unlabelled = в CSV нет dataset. Отсутствие результата в срезе не доказывает, что опыт не проводился."
    )
    return "\n".join(lines)


def search(db: sqlite3.Connection, query: str, limit: int) -> list[str]:
    """Search literal token prefixes; expand numbered report hits to the linked pairs."""
    terms = re.findall(r"\w+", query)
    if not terms:
        raise ValueError("Укажите слова для поиска")
    expr = " AND ".join(f'"{word}"*' for word in terms)
    hits = list(
        db.execute(
            "SELECT * FROM cards WHERE cards MATCH ? ORDER BY rank LIMIT ?",
            ("{tag body} : (" + expr + ")", limit),
        )
    )
    related = []
    for tag, body, ref in hits:
        if tag.endswith(":note") and re.match(r"^\d+\. ", body):
            related.extend(
                db.execute(
                    "SELECT * FROM cards WHERE refs LIKE ? ORDER BY tag LIMIT 12",
                    ("%см. " + ref,),
                )
            )
    return [
        f"{tag}: {body} [{refs}]" for tag, body, refs in dict.fromkeys(hits + related)
    ][:limit]


def main() -> None:
    """Run the read-only evidence assistant on the configured snapshot."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "action",
        choices=["overview", "search", "evidence", "ranking", "sources", "map"],
    )
    parser.add_argument("query", nargs="*")
    parser.add_argument("--limit", type=int, default=15)
    args = parser.parse_args()
    if not 1 <= args.limit <= 200:
        parser.error("limit: 1..200")
    files = sources(ROOT, Path("/mnt/data"))
    CACHE.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(CACHE)
    try:
        refresh(db, files)
        for path in files:
            if not path.is_file():
                print("НЕТ ИСТОЧНИКА:", path)
        query = " ".join(args.query)
        if args.action == "overview":
            print(overview(db))
        elif args.action == "ranking":
            print(*ranking(db)[: args.limit], sep="\n")
        elif args.action == "sources":
            for row in db.execute("SELECT path,digest FROM files ORDER BY path"):
                print(*row)
        elif args.action == "map":
            for row in db.execute(
                "SELECT tag,body,refs FROM cards WHERE tag LIKE '%:note' ORDER BY rowid"
            ):
                print(*row)
        elif args.action == "evidence":
            name, sep, line = query.rpartition(":")
            if not sep or not line.isdigit():
                parser.error("Ожидается имя_файла:строка")
            for path, body in db.execute(
                "SELECT path,body FROM evidence WHERE line=?", (int(line),)
            ):
                if Path(path).name == name:
                    print(path, line, body)
                    break
            else:
                print("Нет такой строки в индексе")
        else:
            if not re.search(r"\w", query):
                parser.error("Нужны ключевые слова")
            print(
                *(
                    search(db, query, args.limit)
                    or ["Нет совпадений в доступном срезе."]
                ),
                sep="\n",
            )
    finally:
        db.close()


if __name__ == "__main__":
    main()
