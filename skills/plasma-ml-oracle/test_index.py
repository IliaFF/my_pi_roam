from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path

import index


class IndexTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(os.chdir, Path.cwd())
        os.chdir(temp.name)
        Path("review/net").mkdir(parents=True)
        Path("review/net/README.md").write_text("# Выбор каналов\n")
        Path("review/net/PLAN.md").write_text("# План\n")
        Path("TODO.md").write_text(
            "## In progress\n- [ ] test\n  - [x] review/net/README.md Сеть не достигла цели на внешнем тесте. ID private123\n- [x] контроль\n"
        )

    def test_map(self):
        rows, stats = index.scan()
        self.assertEqual(stats["closed"], 2)
        self.assertEqual(len(rows), 3)
        report = next(row for row in rows if row["ref"] == "TODO.md:3")
        self.assertNotIn("private123", index.encode(report["state"]))
        self.assertIn("external", report["protocols"])
        self.assertIn("limitation", report["signals"])
        self.assertEqual(rows[0]["kind"], "reference")
        index.OUT.mkdir(parents=True)
        index.publish(rows, stats, {report["key"]: ("channels", 0.93)})
        snapshot = json.loads((index.OUT / "index.json").read_text())
        self.assertEqual(len(snapshot["cards"]), 3)
        self.assertIn("Можно ли сократить", (index.OUT / "MAP.md").read_text())

    def test_symlink_and_invalidation(self):
        Path("review/bad.md").symlink_to("../TODO.md")
        rows, stats = index.scan()
        self.assertIn("review/bad.md", stats["skipped"])
        Path("TODO.md").write_text("")
        self.assertNotEqual(stats["revision"], index.scan()[1]["revision"])
        self.assertTrue(all("bad.md" not in row["path"] for row in rows))

    def test_lexicon(self):
        self.assertEqual(set(index.LEXICON), set(index.VOCAB))
        self.assertEqual(
            index.route({"title_concepts": [], "context_concepts": []}),
            ("unresolved", 0.0),
        )
        self.assertEqual(
            index.route(
                {"title_concepts": ["transfer"], "context_concepts": ["error audit"]}
            )[0],
            "transfer",
        )
