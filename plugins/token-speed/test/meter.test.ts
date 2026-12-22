import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { Meter } from "../meter.ts";

function view(live: object, entries: object[] = []): ConversationView {
  return { docs: { "pi.live": live }, entries } as unknown as ConversationView;
}

const run = { taskId: 1, turns: 0 };
const message = (length: number, timestamp = 1) => ({
  attempt: 1, message: { timestamp, content: [{ type: "text", text: "a".repeat(length) }] },
});

test("measures live throughput and first content from an observed run", () => {
  const meter = new Meter();
  meter.observe(view({}), 0);
  meter.observe(view({ run }), 100);
  assert.deepEqual(meter.read(150), { mode: "waiting" });
  meter.observe(view({ run, generation: message(80) }), 400);
  assert.deepEqual(meter.read(400), { mode: "live", ttft: 300 });
  meter.observe(view({ run, generation: message(160) }), 900);
  assert.deepEqual(meter.read(900), { mode: "live", ttft: 300, tps: 40 });
  assert.deepEqual(meter.read(1900), { mode: "live", ttft: 300, tps: 0 });
});

test("opening during generation does not invent TTFT", () => {
  const meter = new Meter();
  meter.observe(view({ run, generation: message(80) }), 400);
  assert.deepEqual(meter.read(400), { mode: "live" });
});

test("retries have separate throughput samples", () => {
  const meter = new Meter();
  meter.observe(view({}), 0);
  meter.observe(view({ run, generation: message(800) }), 100);
  meter.observe(view({ run, generation: { ...message(1000, 2), attempt: 2 } }), 350);
  assert.deepEqual(meter.read(350), { mode: "live", ttft: 0 });
});

test("final rate is based on reported output and complete request timing", () => {
  const meter = new Meter();
  meter.observe(view({}, [{ kind: "pi.assistant", model: [{
    role: "assistant", usage: { output: 250 }, durationMs: 5000, stopReason: "stop",
  }] }]), 6000);
  assert.deepEqual(meter.read(6000), { mode: "done", tps: 50 });
  meter.observe(view({}, [{ kind: "pi.user" }]), 7000);
  assert.equal(meter.read(7000), undefined);
});

test("estimates live speed for model-generated tool arguments without text", () => {
  const meter = new Meter();
  const call = (length: number) => ({ attempt: 1, message: { timestamp: 200, content: [
    { type: "toolCall", name: "edit", arguments: { replacement: "a".repeat(length) } },
  ] } });
  meter.observe(view({}), 0);
  meter.observe(view({ run }), 100);
  meter.observe(view({ run, generation: call(20) }), 200);
  meter.observe(view({ run, generation: call(100) }), 700);
  assert.deepEqual(meter.read(700), { mode: "live", tps: 40, ttft: 100 });
});

test("shows model request average while tools run without counting their output", () => {
  const meter = new Meter();
  const entries = [{ kind: "pi.assistant", model: [{
    role: "assistant", usage: { output: 250 }, durationMs: 5000, stopReason: "toolUse",
  }] }];
  meter.observe(view({ run, tools: [{ output: "a".repeat(10_000) }] }, entries), 5_000);
  assert.deepEqual(meter.read(5_000), { mode: "tools", tps: 50 });
  meter.observe(view({ run, generation: message(80) }, entries), 8_000);
  assert.deepEqual(meter.read(8_000), { mode: "live" });
});
