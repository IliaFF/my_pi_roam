import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BACKGROUND_CONTEXT as context,
  until,
} from "@earendil-works/pi-roam/v1";
import { kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { MapKind } from "../contract.ts";
import { algo } from "../plugin.ts";
import server from "../server.ts";
import { execFileSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const sample = execFileSync(
  process.execPath,
  [root + "pack.mjs", root + "examples/analysis-contract", "analysis.json"],
  { encoding: "utf8" },
);
const base64 = Buffer.from(sample).toString("base64");

test("native map: read, replace, rejected update, session-only questions", async () => {
  const k = await kindServer(
    { name: algo.name, root, server },
    MapKind,
    context,
  );
  try {
    const map = await k.thingIn(k.pi, "Sample", { base64 });
    const user = await k.person("Ada");
    for (const role of ["viewer", "editor"] as const) {
      await k.role(k.pi, map, { kind: "person", person: user.person }, role);
      await k.holding(user, k.pi, map, async (ref, ctx) => {
        const first = await until(
          ref.snapshot!,
          (x) => !!x,
          within("sample", ctx),
        );
        assert.deepEqual(JSON.parse(first), JSON.parse(sample));
        assert.equal((await ref.getSnapshot!({}, ctx)).snapshot, first);
        await assert.rejects(ref.ask!({ text: "Why?", requestId: "one" }, ctx));
        if (role === "viewer") return assert.equal(ref.replace, undefined);
        await assert.rejects(ref.replace!({ base64: "e30=" }, ctx));
        assert.equal((await ref.getSnapshot!({}, ctx)).snapshot, first);
        const next = JSON.parse(first);
        next.data.title = "New";
        await ref.replace!(
          { base64: Buffer.from(JSON.stringify(next)).toString("base64") },
          ctx,
        );
        await until(
          ref.snapshot!,
          (x) => JSON.parse(x).data.title === "New",
          within("update", ctx),
        );
      });
    }
  } finally {
    await k.close();
  }
});
