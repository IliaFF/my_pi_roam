import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedEndpoint, BASE_URL, fetchCatalog, layout, parseCatalog, pinPayload, routesToOpenRouter } from "../catalog.ts";

const raw = (tag: string, patch: Record<string, unknown> = {}) => ({
  tag, status: 0, quantization: "fp8", max_completion_tokens: 65_536,
  pricing: { input_cache_read: "0.00000004", prompt: "0.000002", completion: "0.000005" },
  throughput_last_30m: { p50: 80, p99: 110 }, ...patch,
});
const catalog = (...endpoints: unknown[]) => ({ data: { endpoints } });

test("ranks by cache/input/output, keeps primary and fallback first, caps at ten", () => {
  const rows = parseCatalog(catalog(...Array.from({ length: 11 }, (_, i) => raw(`base${i}/fp8`)),
    raw("fallback", { quantization: "bf16" }), raw("primary", { status: 1 }),
    raw("cheap", { pricing: { input_cache_read: 0, prompt: 0.000002, completion: 0.000005 } }),
    raw("stepfun/fp8"), raw("base/fp8/flex"), raw("small", { max_completion_tokens: 4_096 }),
    raw("no-price", { pricing: { input_cache_read: null, prompt: 0, completion: 0 } })));
  const order = ["primary", "fallback", "absent"];
  const shown = layout(rows, order, false);
  assert.deepEqual(shown.slice(0, 3).map((row) => row.tag), ["primary", "fallback", "cheap"]);
  assert.equal(shown.length, 10);
  assert.equal(layout(rows, order, true).length, rows.length);
  assert.deepEqual(rows.filter((row) => !row.eligible).map((row) => row.tag),
    ["fallback", "primary", "stepfun/fp8", "base/fp8/flex", "small", "no-price"]);
});

test("handles missing and zero prices/speed and rejects malformed catalogs", () => {
  const [zero, missing] = parseCatalog(catalog(raw("zero", { throughput_last_30m: 0 }),
    raw("missing", { throughput_last_30m: null, pricing: { input_cache_read: "", prompt: false, completion: -1 } }), raw("invalid tag")));
  assert.deepEqual([zero!.cache, zero!.input, zero!.output, zero!.speed], [0.04, 2, 5, 0]);
  assert.deepEqual([missing!.cache, missing!.input, missing!.output, missing!.speed], [null, null, null, null]);
  assert.throws(() => parseCatalog({}));
  assert.throws(() => parseCatalog(catalog(raw("../foo"))));
});

test("pin rewrites just routing while keeping filters; reset and unrelated models leave body unchanged", () => {
  const target = { provider: "account-one", model: "some/model" };
  const pin = { ...target, tag: "choice/fp8" };
  const body = { model: target.model, messages: ["message"], provider: {
    order: ["other"], only: ["choice", "other"], allow_fallbacks: true, zdr: true, ignore: ["else"], quantizations: ["fp8"],
  } };
  assert.deepEqual(pinPayload(body, target, pin), { ...body, provider: {
    order: ["choice/fp8"], only: ["choice/fp8"], allow_fallbacks: false, zdr: true, ignore: ["else"], quantizations: ["fp8"],
  } });
  assert.deepEqual(body.provider.order, ["other"]);
  assert.equal(pinPayload(body, target, null), undefined);
  assert.equal(pinPayload(body, { ...target, provider: "account-two" }, pin), undefined);
  assert.equal(pinPayload(body, { ...target, model: "another/model" }, pin), undefined);
  assert.equal(pinPayload({ ...body, model: "different/wire-model" }, target, pin), undefined);
  assert.equal(allowedEndpoint({ only: ["another"] }, target, pin.tag), false);
  assert.equal(allowedEndpoint({ only: ["choice/bf16"] }, target, pin.tag), false);
  assert.equal(allowedEndpoint({ only: ["choice"] }, target, pin.tag), true);
});

test("endpoint requests stay on the selected official host and do not follow redirects", async () => {
  const signal = AbortSignal.timeout(1_000);
  const fetcher: typeof fetch = async (input, init) => {
    assert.equal(input, `${BASE_URL}/models/some/model%3Afree/endpoints`);
    assert.equal(init?.redirect, "error");
    assert.equal(init?.signal, signal);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-key");
    return Response.json(catalog(raw("choice")));
  };
  const [row] = await fetchCatalog("some/model:free", BASE_URL, signal, "test-key", fetcher);
  assert.equal(row?.speed, 80);
  for (const address of ["http://openrouter.ai/api/v1", "https://openrouter.ai@else.net/api/v1", "https://openrouter.ai.else.net/api/v1",
    "https://openrouter.ai:8443/api/v1", "https://openrouter.ai/api/v1?x=1"]) {
    assert.equal(routesToOpenRouter(address), false);
    await assert.rejects(() => fetchCatalog("some/model", address, signal, "test-key", fetcher));
  }
  await assert.rejects(() => fetchCatalog("some/..", BASE_URL, signal, "test-key", fetcher));
});
