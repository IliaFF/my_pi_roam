"""Build the Plasma ML report map. Run at project root; never sends data itself."""

from __future__ import annotations

import argparse
import collections
import hashlib
import json
import re
import sqlite3
import sys
import tempfile
from pathlib import Path

OUT = Path("build/semantic_index")
MODEL = "typesafe/jev-1.16"
TOPICS = {
    "transfer": "Generalisation across independent sources, devices or days",
    "channels": "Spectral lines, features, ratios, channel selection",
    "physics": "Physical modelling, line ratios, actinometry or kinetic constraints",
    "calibration": "Instrument response, background, uncertainty, calibration",
    "learning": "Estimator, architecture, loss function, ensemble",
    "validation": "Validation design, robustness, leakage or error audit",
    "data": "Reference measurements and dataset provenance",
    "other": "No clear research topic",
}
HYPOTHESES = {
    "transfer": "Сохраняется ли качество при переходе к независимым источникам или установкам?",
    "channels": "Можно ли сократить число каналов или использовать отношения линий без потери качества?",
    "physics": "Улучшает ли физическое ограничение диагностику относительно эмпирического контроля?",
    "calibration": "Снижает ли коррекция отклика, фона или дрейфа ошибку на независимых данных?",
    "learning": "Даёт ли новая модель улучшение против базовой при том же разбиении?",
    "validation": "Сохраняется ли результат после исключения утечки и изменения протокола оценки?",
    "data": "Достаточны ли качество и независимость эталонных измерений для заявленной проверки?",
}
QUESTIONS = {
    "topic": {
        "type": "choice",
        "instructions": "Route this optical plasma diagnostics research item to the best topic using only the supplied method concepts, prioritising the title. Do not infer success.",
        "criteria": TOPICS,
    }
}
# No text, numbers, filenames or identities from the project enter the provider state.
VOCAB = {
    "transfer": r"перенос|transfer|external|внешн|между установ|межднев",
    "independent sources": r"независим|источник|установк|источникам|source|grouped|loso",
    "feature selection": r"отбор|выбор.*канал|сокращен|признак|feature",
    "optical channels": r"канал|спектр|spectr|длин[аы] волн|эмисс",
    "line ratios": r"отношени|ratio|лини[ияй]|яркост",
    "physical constraints": r"физич|кинет|ограничен|physics|баланс|бол[ь]?цман",
    "actinometry": r"актинометр|actinomet",
    "probe reference": r"зонд|probe|ленгмюр",
    "calibration": r"калибр|чувствительнос|calibr|нормиров|дрейф",
    "background": r"фона|фоновой|background|шум",
    "uncertainty": r"неопредел|интервал|интерпол|uncertainty",
    "neural model": r"нейро|сет[ьи]|mlp|neural",
    "estimator": r"регресс|ансамбл|forest|бустинг|boost|регуляризац|машинн|модел",
    "validation split": r"валидац|разбиен|фолд|nested|валидац|split|holdout|leave.one",
    "robustness": r"устойчив|стресс|robust|stress",
    "error audit": r"смещени|аудит|диагностик.*ошиб|утечк|занижен|завышен|bias|leak",
    "data preparation": r"набор|датасет|данны|выборк|dataset|разметк|исходн",
}
TARGET = {
    "temperature": r"температур|\bte?\b",
    "density": r"концентрац|плотност|\bn[e]?\b",
    "field": r"электрическ.{1,10}пол|напряженн|electric field",
    "ions": r"\bион(ов|н|ы)|\bion\b",
}


def encode(value: object) -> str:
    """Use a deterministic representation for hashes and snapshots."""
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def digest(value: object) -> str:
    """Fingerprint a source or a classifier job."""
    return hashlib.sha256(encode(value).encode()).hexdigest()


def match(text: str, patterns: dict[str, str]) -> list[str]:
    """Extract closed vocabulary features only."""
    return [label for label, pat in patterns.items() if re.search(pat, text.lower())]


def card(path: str, body: str, linked: list[tuple[int, str]]) -> dict:
    """Keep a labelled extract, never turn a plan into a completed experiment."""
    lines = body.splitlines()
    title = next((x.strip("# ") for x in lines if x.startswith("# ")), Path(path).stem)[
        :128
    ]
    options = []
    section = ""
    for number, line in enumerate(lines, 1):
        if line.startswith("#"):
            section = line.lower()
            continue
        if len(line) < 35 or line.lstrip().startswith(("|", "```", "http", "![")):
            continue
        weight = 3 * bool(
            re.search("вывод|итог|результат|заключен|вердикт|conclusion", section)
        ) + 2 * bool(
            re.search(
                r"%|не достиг|не улучш|не подтверж|лучше|хуже|показал", line.lower()
            )
        )
        options.append((weight, -number, line.strip()))
    if linked:
        number, text = linked[0]
        ref = f"TODO.md:{number}"
    elif options:
        _, neg, text = max(options)
        ref = f"{path}:{-neg}"
    else:
        text = title
        ref = f"{path}:1"
    context = title + " " + text[:600]
    state = {
        "title_concepts": match(title, VOCAB),
        "context_concepts": match(text[:400], VOCAB)[:6],
    }
    target = match(context, TARGET)
    protocols = match(
        context,
        {
            "external": r"внешн|независим|external|transfer",
            "nested": r"вложенн|nested",
            "group": r"групп|group|loso",
            "internal": r"интерполяц|внутри",
            "stress": r"stress|стресс",
        },
    )
    signals = match(
        text,
        {
            "limitation": r"не достиг|не улучш|не подтверж|не перенос|хуже|провал",
            "gain": r"\bулучшил|\bвыигрыш|\bлучше|цель достигнута",
        },
    )
    plan = bool(
        re.search(
            r"\b(plan|protocol|план|протокол)\b",
            (Path(path).stem + " " + title).lower(),
        )
    )
    kind = "reference" if plan else "document"
    if linked:
        kind = "linked"
    return {
        "path": path,
        "title": title,
        "ref": ref,
        "text": text[:300],
        "kind": kind,
        "targets": target,
        "protocols": protocols,
        "signals": signals,
        "state": state,
        "key": digest([MODEL, QUESTIONS, state]),
        "links": [n for n, _ in linked],
    }


def scan() -> tuple[list[dict], dict]:
    """Index Markdown and closed TODO entries; report exclusions instead of hiding them."""
    todo = Path("TODO.md").read_text(encoding="utf-8")
    links = collections.defaultdict(list)
    closed = []
    for n, line in enumerate(todo.splitlines(), 1):
        if re.match(r"^\s*[-*] \[[xX]\]", line):
            closed.append((n, line.strip()))
            for path in set(re.findall(r"(?:review|docs)/[^\s`\)\]]+?\.md", line)):
                links[path].append((n, line.strip()))
    reports = {Path("ERROR_AUDIT.md"), Path("PROJECT_METADATA.md")}
    for folder in ("review", "docs"):
        reports.update(p for p in Path(folder).rglob("*") if p.suffix.lower() == ".md")
    paths = sorted(reports)
    rows = []
    skipped = []
    covered = set()
    fingerprints = []
    for path in paths:
        if (
            path.resolve() != path.absolute()
            or not path.is_file()
            or path.stat().st_size > 2097152
        ):
            skipped.append(str(path))
            continue
        try:
            body = path.read_text(encoding="utf-8")
        except (UnicodeError, OSError):
            skipped.append(str(path))
            continue
        fingerprints.append((str(path), digest(body)))
        found = links.get(str(path), [])
        rows.append(card(str(path), body, found))
        covered.update(n for n, _ in found[:1])
    for n, line in closed:
        if n not in covered:
            rows.append(card(f"TODO.md:{n}", "# " + line[:115], [(n, line)]))
    return rows, {
        "documents": len(fingerprints),
        "closed": len(closed),
        "todoHash": hashlib.sha256(todo.encode()).hexdigest(),
        "cards": len(rows),
        "skipped": skipped,
        "revision": digest([fingerprints, todo])[:16],
    }


def write(name: str, content: str) -> None:
    """Publish an artifact atomically."""
    with tempfile.NamedTemporaryFile(
        "w", dir=OUT, encoding="utf-8", delete=False
    ) as out:
        out.write(content)
    Path(out.name).replace(OUT / name)


# Jev was given each vocabulary label separately, never a project record.
LEXICON = {
    "transfer": {
        "calibration": 0,
        "channels": 0,
        "data": 0,
        "learning": 0,
        "other": 0,
        "physics": 0,
        "transfer": 1,
        "validation": 0,
    },
    "independent sources": {
        "calibration": 0,
        "channels": 0,
        "data": 0.02,
        "learning": 0,
        "other": 0.01,
        "physics": 0,
        "transfer": 0.96,
        "validation": 0.01,
    },
    "feature selection": {
        "calibration": 0,
        "channels": 0.93,
        "data": 0,
        "learning": 0.05,
        "other": 0.02,
        "physics": 0,
        "transfer": 0,
        "validation": 0,
    },
    "optical channels": {
        "calibration": 0,
        "channels": 0.99,
        "data": 0,
        "learning": 0,
        "other": 0.01,
        "physics": 0,
        "transfer": 0,
        "validation": 0,
    },
    "line ratios": {
        "calibration": 0,
        "channels": 0.08,
        "data": 0,
        "learning": 0,
        "other": 0,
        "physics": 0.92,
        "transfer": 0,
        "validation": 0,
    },
    "physical constraints": {
        "calibration": 0,
        "channels": 0,
        "data": 0,
        "learning": 0,
        "other": 0.02,
        "physics": 0.98,
        "transfer": 0,
        "validation": 0,
    },
    "actinometry": {
        "calibration": 0,
        "channels": 0,
        "data": 0,
        "learning": 0,
        "other": 0,
        "physics": 1,
        "transfer": 0,
        "validation": 0,
    },
    "probe reference": {
        "calibration": 0.13,
        "channels": 0,
        "data": 0.76,
        "learning": 0,
        "other": 0.11,
        "physics": 0,
        "transfer": 0,
        "validation": 0,
    },
    "calibration": {
        "calibration": 1,
        "channels": 0,
        "data": 0,
        "learning": 0,
        "other": 0,
        "physics": 0,
        "transfer": 0,
        "validation": 0,
    },
    "background": {
        "calibration": 0.99,
        "channels": 0,
        "data": 0,
        "learning": 0,
        "other": 0.01,
        "physics": 0,
        "transfer": 0,
        "validation": 0,
    },
    "uncertainty": {
        "calibration": 0.99,
        "channels": 0,
        "data": 0,
        "learning": 0,
        "other": 0.01,
        "physics": 0,
        "transfer": 0,
        "validation": 0,
    },
    "neural model": {
        "calibration": 0,
        "channels": 0,
        "data": 0,
        "learning": 0.99,
        "other": 0.01,
        "physics": 0,
        "transfer": 0,
        "validation": 0,
    },
    "estimator": {
        "calibration": 0,
        "channels": 0,
        "data": 0,
        "learning": 1,
        "other": 0,
        "physics": 0,
        "transfer": 0,
        "validation": 0,
    },
    "validation split": {
        "calibration": 0,
        "channels": 0,
        "data": 0,
        "learning": 0,
        "other": 0,
        "physics": 0,
        "transfer": 0,
        "validation": 1,
    },
    "robustness": {
        "calibration": 0,
        "channels": 0,
        "data": 0,
        "learning": 0,
        "other": 0.01,
        "physics": 0,
        "transfer": 0,
        "validation": 0.99,
    },
    "error audit": {
        "calibration": 0,
        "channels": 0,
        "data": 0,
        "learning": 0,
        "other": 0,
        "physics": 0,
        "transfer": 0,
        "validation": 1,
    },
    "data preparation": {
        "calibration": 0.02,
        "channels": 0,
        "data": 0.5,
        "learning": 0,
        "other": 0.48,
        "physics": 0,
        "transfer": 0,
        "validation": 0,
    },
}


def route(state: dict) -> tuple[str, float]:
    """Rank topics locally by title-weighted votes, not a probability of success."""
    scores = collections.Counter()
    title = set(state["title_concepts"])
    for key in sorted(title | set(state["context_concepts"])):
        weight = 3 if key in title else 1
        for topic, value in LEXICON[key].items():
            scores[topic] += weight * value
    if not scores:
        return "unresolved", 0.0
    topic, score = scores.most_common(1)[0]
    return topic, round(score / sum(scores.values()), 3)


def publish(rows: list[dict], stats: dict, labels: dict) -> None:
    """Map related claims by question and target, with evidence and uncertainty."""
    groups = collections.defaultdict(list)
    compact = []
    routes = collections.Counter()
    for row in rows:
        if row["key"] in labels:
            label, confidence = labels[row["key"]]
            topic = label if confidence >= 0.55 else "unresolved"
        else:
            label, confidence = route(row["state"])
            topic = label if confidence >= 0.4 else "unresolved"
        routes[topic] += 1
        target = "+".join(row["targets"]) or "unspecified"
        protocol = "+".join(row["protocols"]) or "unknown"
        groups[topic, target, protocol].append(row)
        compact.append(
            [
                topic,
                target,
                row["kind"],
                row["title"],
                row["text"],
                row["ref"],
                row["path"],
                confidence,
                protocol,
                row["signals"],
            ]
        )
    stats["classified"] = len(rows) - routes["unresolved"]
    stats["topics"] = dict(routes)
    stats["policy"] = "local weighted Jev vocabulary; per-descriptor overrides optional"
    stats["model"] = MODEL
    stats["pending_overrides"] = stats.pop("pending", 0)
    stats["groups"] = len(groups)
    lines = [
        "# Plasma ML · карта исследовательских вопросов",
        "",
        encode(stats),
        "Jev: размечен только словарь методов. Темы — локальная группировка, не подтверждение гипотезы. unresolved: недостаточно признаков или голоса разделились. Протоколы и цели извлечены эвристически.",
        "",
        "Навигация по свидетельствам, не реестр статуса. Только TODO.md определяет статус. Одно исследование может иметь несколько документов. Фрагменты требуют проверки в оригинале.",
    ]
    for (topic, target, protocol), items in sorted(groups.items()):
        lines.extend(
            [
                "",
                f"## {topic} / {target} / {protocol} ({len(items)})",
                HYPOTHESES.get(topic, "Гипотеза не определена — проверить вручную"),
                TOPICS.get(topic, "Требуется ручная проверка"),
                "",
            ]
        )
        for item in items:
            lines.append(
                f"- ({item['kind']}) {item['title']} — {item['text']} [{item['ref']}; {item['path']}]"
            )
    write("MAP.md", "\n".join(lines) + "\n")
    write("index.json", encode({"version": 1, "stats": stats, "cards": compact}))


def main() -> None:
    """Build the local snapshot, page pending descriptors or save model tags."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["build", "pending", "save"])
    args = parser.parse_args()
    if (
        not Path("TODO.md").is_file()
        or not Path("review").is_dir()
        or OUT.resolve() != OUT.absolute()
    ):
        parser.error("Run at Plasma ML root, no symlinks")
    OUT.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(OUT / "labels.sqlite") as db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS labels(id TEXT PRIMARY KEY, label TEXT, confidence REAL)"
        )
        if args.action == "build":
            rows, stats = scan()
            write("records.json", encode([rows, stats]))
        else:
            rows, stats = json.loads((OUT / "records.json").read_text(encoding="utf-8"))
        jobs = {r["key"]: r["state"] for r in rows if any(r["state"].values())}
        if args.action == "save":
            for uid, choice, confidence in json.load(sys.stdin):
                if uid not in jobs or choice not in TOPICS or not 0 <= confidence <= 1:
                    raise ValueError("invalid label")
                db.execute(
                    "INSERT OR IGNORE INTO labels VALUES(?,?,?)",
                    (uid, choice, confidence),
                )
        labels = {
            key: (topic, confidence)
            for key, topic, confidence in db.execute("SELECT * FROM labels")
        }
        pending = [(key, state) for key, state in jobs.items() if key not in labels]
        if args.action == "pending":
            print(
                encode(
                    {
                        "jobs": pending[:24],
                        "pending": len(pending),
                        "questions": QUESTIONS,
                        "model": MODEL,
                    }
                )
            )
            return
        stats.update({"descriptors": len(jobs), "pending": len(pending)})
        publish(rows, stats, labels)
        print(encode(stats))


if __name__ == "__main__":
    main()
