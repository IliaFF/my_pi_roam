import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { owner, ROOT_CONVERSATION, testHarness, TEST_MODEL_PROVIDER, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Panel } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

test("the worker exposes the panel for a real session without calling the catalog for a non-OpenRouter model", async () => {
  const server = await testServer({ plugins: [TEST_MODEL_PROVIDER, ROOT] }, ctx);
  try {
    const harness = await testHarness(server, { plugins: [ROOT] }, ctx);
    try {
      const client = await server.client(await owner(server, ctx), ctx);
      const panel = await client.get(Panel, { session: harness.session, conversation: ROOT_CONVERSATION }, ctx);
      assert.ok(panel.load);
      assert.deepEqual(await panel.load({}, ctx), { kind: "inactive" });
      assert.deepEqual(harness.errors, []);
    } finally {
      await harness.close(ctx);
    }
  } finally {
    await server.close(ctx);
  }
});
