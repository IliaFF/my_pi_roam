from __future__ import annotations

import sqlite3
import tempfile
import unittest
from pathlib import Path

import oracle

HEADER = "dataset,seed,number,pair,passed,control,gained,lost,median,ctrl_median,maximum,ctrl_maximum\n"
DATA = "fg7,367,2,a/b,0,0,0,0,5,7,inf,8\n"


class IndexTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.path = Path(folder.name) / "fg7-r388-paired.csv"
        self.path.write_text(HEADER + DATA)
        oracle.refresh(self.db, [self.path])

    def test_isolation(self):
        self.path.write_text(
            HEADER
            + DATA
            + DATA.replace("fg7", "synth")
            + DATA.replace("367", "oracle-test")
        )
        oracle.refresh(self.db, [self.path])
        self.assertEqual(len(oracle.search(self.db, "r388", 20)), 3)
        (line,) = oracle.search(self.db, "fg7 forecast", 20)
        self.assertIn("maximum ниже 0/0", line)
        self.assertIn("сбоев 1", line)
        self.assertIn("0:0", line)

    def test_refresh(self):
        self.assertEqual(oracle.refresh(self.db, [self.path]), [])
        self.path.write_text(HEADER + DATA.replace("fg7", "synth"))
        oracle.refresh(self.db, [self.path])
        self.assertNotIn("r388:fg7:", oracle.search(self.db, "forecast", 10)[0])
        self.assertEqual(len(oracle.search(self.db, "synth", 10)), 1)
        self.path.unlink()
        oracle.refresh(self.db, [self.path])
        self.assertFalse(oracle.search(self.db, "synth", 10))

    def test_no_double_count(self):
        self.path.write_text(HEADER + DATA + DATA)
        with self.assertRaises(ValueError):
            oracle.refresh(self.db, [self.path])
        self.assertEqual(
            self.db.execute("select count(*) from evidence").fetchone()[0], 1
        )

    def test_summary_link(self):
        summary = self.path.with_name("fg7-r388-summary.txt")
        summary.write_text("2. Чувствительность\n")
        oracle.refresh(self.db, [self.path, summary])
        matches = oracle.search(self.db, "чувствительн", 10)
        self.assertEqual(len(matches), 2)
        self.assertIn("paired.csv:2", matches[1])
