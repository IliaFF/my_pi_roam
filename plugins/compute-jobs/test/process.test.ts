import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {argv,finished,LIMIT,Tail} from "../process.ts";
import type {Job} from "../contract.ts";

test("shell exits with command status and preserves quoting",()=>{
  const [shell,...args]=argv("printf '%s' 'a b'; exit 7",false);
  const result=spawnSync(shell!,args,{encoding:"utf8"});
  assert.equal(result.status,7);assert.equal(result.stdout,"a b");
  assert.throws(()=>argv("  ",false));
});
test("live output preserves split codepoints and bounds terminal data",()=>{
  const tail=new Tail();const data=new TextEncoder().encode("привет\r\n\x1b[31mred\x1b[0m");
  tail.push(data.slice(0,3),0);tail.push(data.slice(3),3);assert.equal(tail.plain(),"привет\nred");
  tail.push(new Uint8Array(100000).fill(97),data.length);assert.equal(tail.text.length,LIMIT);assert.ok(tail.truncated);
});
test("terminal states are final and notifications opt-in",()=>{
  const job={spec:{notify:true},ended:0} as Job;
  const success=finished(job,0);assert.equal(success.status,"completed");assert.equal(success.notification,"pending");
  assert.equal(finished(success,null,true),success);assert.equal(finished(job,7).status,"failed");
  assert.equal(finished(job,null).status,"lost");assert.equal(finished(job,null,true).notification,"off");
  assert.equal(finished({...job,spec:{...job.spec,notify:false}},1).notification,"off");
});
