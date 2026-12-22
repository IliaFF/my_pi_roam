import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { CompactionEntry } from "@earendil-works/pi-roam/v1/worker";
import { testHarness, TEST_MODEL_PROVIDER, testServer } from "@earendil-works/pi-roam/v1/testing";
import { CacheActivity, FoldConfig } from "../state.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
test("budget crossing schedules one real compaction before the native threshold", async () => {
  const server = await testServer({ plugins: [TEST_MODEL_PROVIDER, ROOT] }, ctx);
  try {
    const h = await testHarness(server, { plugins: [ROOT] }, ctx);
    try {
      const { durable } = await h.harness(ctx);
      const root = await durable.root(ctx);
      await durable.commit(async (tx) => { (await tx.doc(FoldConfig, root.id)).budgetCap = 24000; }, ctx);
      const history = async () => (await root.entries({order:"descending"}, 100, undefined, ctx)).items;
      for (let i=0;i<4;i++) {
        h.respond([(_context, _options, _state, model) => ({
          role: "assistant", provider: model.provider, model: model.id, api: model.api,
          content: [{type:"text",text:"OK"}], stopReason:"stop", timestamp: Date.now(),
          usage: {input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},
        })]);
        await h.ask(`Question ${i}: ` + "word ".repeat(6500), ctx);
      }
      for (let i=0;i<100 && !(await history()).some(e=>e.kind===CompactionEntry.kind);i++) await wait(25);
      assert.equal((await history()).filter(e=>e.kind===CompactionEntry.kind).length,1);
      assert.deepEqual(h.errors, []);
    } finally { await h.close(ctx); }
  } finally { await server.close(ctx); }
});
