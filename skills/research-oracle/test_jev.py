from __future__ import annotations

import sqlite3
import unittest

import jev
import oracle


class JevTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        oracle.refresh(self.db, [])
        self.db.execute("insert into cards values('r388:note','2. test','report:3')")
        self.db.commit()
        self.item = jev.entries(self.db)[0]
        self.reply = {
            "id": self.item["id"],
            "model": jev.MODEL,
            "answers": {
                "topic": {"choice": "loss", "confidence": 0.87},
                "finding": {"choice": "mixed", "confidence": 0.83},
            },
        }

    def test_invalidation(self):
        jev.save(self.db, [self.reply])
        self.assertEqual(jev.entries(self.db)[0]["labels"]["finding"][0], "mixed")
        self.db.execute("update cards set body='2. changed'")
        self.assertIsNone(jev.entries(self.db)[0]["labels"])
        with self.assertRaises(ValueError):
            jev.save(self.db, [self.reply])

    def test_invalid_result(self):
        self.reply["answers"]["finding"]["choice"] = "invented"
        with self.assertRaises(ValueError):
            jev.save(self.db, [self.reply])
        self.assertIsNone(jev.entries(self.db)[0]["labels"])
