import { test } from "node:test";
import assert from "node:assert/strict";
import {
  brief,
  plasmaFolder,
  plasmaGoal,
  recall,
  remember,
} from "../oracle.ts";
import type { Mission } from "../contract.ts";
const m: Mission = {
  phase: "running",
  turn: 5,
  id: "m",
  spec: { goal: "check plasma", limit: 12, minutes: 120 },
  deadline: 123,
  next: 0,
  note: "rf validation split AUC baseline unchanged",
  lastProgress: 4,
  reason: "",
};
test("route only Plasma ML path components or explicit goal prefix", () => {
  for (const path of [
    "/srv/Plasma ML",
    "C:\\work\\plasma_ml\\runs",
    "/research/plasma-ml",
    "/PlasmaML",
    "/srv/hydrogen/work/ml-plasma-parameter-prediction",
  ])
    assert.ok(plasmaFolder(path));
  for (const path of [
    "/research/PINNs_FP",
    "/tmp/plasma-ml-old",
    "/srv/hydrogen/work/ml-plasma-parameter-prediction-backup",
    "/research/other",
  ])
    assert.ok(!plasmaFolder(path));
  assert.ok(plasmaGoal("[Plasma ML] test"));
  assert.ok(!plasmaGoal("Compare against Plasma ML"));
});
test("old evidence is found beyond recent reports; repeat is flagged and text is bounded", () => {
  const entries = Array.from({ length: 500 }, (_, i) => ({
    turn: i + 1,
    note: i === 0 ? m.note : "x".repeat(1500),
  }));
  const value = brief({ ...m, turn: 500 }, entries);
  assert.match(value, /Possible repeated checkpoint #1;/);
  assert.match(value, /#1 rf/);
  assert.ok(value.length < 3200);
  assert.match(recall(entries, "validation", 500), /#1 rf/);
});
test("new checkpoint replaces same step and leaves old snapshot intact", () => {
  const first = [{ turn: 1, note: "before" }];
  const after = remember(first, {
    id: m.id,
    kind: "progress",
    turn: 1,
    note: "after",
  });
  assert.equal(first[0].note, "before");
  assert.deepEqual(after, [{ turn: 1, note: "after" }]);
});
import { evidence } from "../plasma.ts";
test("current status only from TODO; retrieve references, not full files", () => {
  const result = evidence(
    {
      "TODO.md":
        "## In progress\n- [ ] проверить ток\n  - [x] net5_bias диагноз\n## Done\n- [ ] другое исследование",
      "docs/RESULTS.md":
        "## In progress\n- [ ] не статус\nмодель net5_bias не помогла",
    },
    "net5_bias",
  );
  const data = JSON.parse(result.split("\n")[1]);
  assert.equal(data.status.length, 1);
  assert.match(data.status[0], /TODO.md:2/);
  assert.equal(data.hits.length, 2);
  assert.equal(data.missing.length, 3);
});
test("no invented hits and bounded context", () => {
  const files = {
    "TODO.md": ("net5 " + "word ".repeat(250) + "\n").repeat(100),
  };
  assert.ok(evidence(files, "net5").length < 2000);
  assert.match(evidence(files, "unknown"), /"hits":\[\]/);
});
import { semantic } from "../semantic.ts";
import { createHash } from "node:crypto";
test("map matches aliases, scores exact experiment names first, marks changed TODO", () => {
  const stats = {
    todoHash: createHash("sha256").update("today").digest("hex"),
    classified: 2,
    pending: 0,
  };
  const cards = [
    [
      "transfer",
      "density",
      "linked",
      "A",
      "source holdout",
      "TODO.md:4",
      "review/a/README.md",
      0.86,
      "external",
      [],
    ],
    [
      "channels",
      "temperature",
      "document",
      "B",
      "net5",
      "TODO.md:10",
      "review/net5/README.md",
      0.77,
      "nested",
      [],
    ],
  ];
  const raw = JSON.stringify({ version: 1, stats, cards });
  const result = (q: string, t: string) =>
    JSON.parse(semantic(raw, q, t).split("): ").at(-1)!);
  assert.equal(result("перенос", "today").detail[0].ref, "TODO.md:4");
  assert.equal(result("net5 перенос", "today").detail[0].ref, "TODO.md:10");
  assert.equal(result("map", "today").summary.stale, false);
  assert.equal(result("map", "changed").summary.stale, true);
  assert.equal(result("map", "today").detail.length, 2);
  assert.equal(semantic("broken", "anything"), "");
});
import { oracleStatus } from "../plasma.ts";
test("index availability must not depend on a mission", () => {
  const files = evidence(
    { "TODO.md": "## In progress\n- [ ] проверить ток" },
    "map",
  );
  const result = oracleStatus(
    files + "\nPlasma hypothesis index (test)",
    "",
    true,
  );
  assert.equal(result.availability, "indexed");
  assert.ok(result.oracle);
  assert.ok(result.evidence);
  assert.equal(oracleStatus(files, "", true).availability, "live-only");
  assert.equal(
    oracleStatus(evidence({}, "map"), "", true).availability,
    "unavailable",
  );
  assert.equal(oracleStatus("", "", false).availability, "outside-project");
});
