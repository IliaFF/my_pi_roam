import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { POSIX, parse } from "../metrics.ts";

test("Linux CPU counter deltas, bytes and GPU memory", () => {
  const result = parse("os Linux\ncores 4\nticks 1000 500\nticks 1100 525\nram 300 500\ndisk 10 100\nload 3 2 1\ngpu 0 46 1 4", 100);
  assert.deepEqual(result, { kind:"sample", system:"Linux", at:100, cores:4, cpu:75, ram:{used:300,total:500}, disk:{used:10,total:100},
    load:[3,2,1], gpus:[{index:0,cpu:46,memory:{used:1048576,total:4194304}}] });
});
test("bad samples are not shown as idle", () => {
  assert.equal(parse("os Linux\nticks 120 3\nticks 0 0").kind, "error");
  assert.equal(parse("os FreeBSD").kind, "unsupported");
  for (const os of ["Windows","Darwin"]) {
    const result = parse(`os ${os}\r\ncpu 0\r\nram 10 5\r\ndisk 0 0\r\n`);
    assert.ok(result.kind === "sample"); assert.equal(result.cpu,0); assert.equal(result.ram,null); assert.equal(result.disk,null);
  }
});
test("local POSIX smoke test", {skip: process.platform !== "linux"}, () => {
  const data = parse(execFileSync("/bin/sh", ["-c", POSIX], { encoding:"utf8", timeout:6000 }));
  assert.ok(data.kind === "sample" && data.cpu !== null && data.ram && data.disk && data.cores);
  console.log(data);
});
