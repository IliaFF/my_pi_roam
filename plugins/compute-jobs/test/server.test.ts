import "@earendil-works/pi-roam/v1/testing/register";
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { BACKGROUND_CONTEXT as c, PI_WORKSPACE, Workspace, sessionOf, until } from '@earendil-works/pi-roam/v1';
import { owner, testServer } from '@earendil-works/pi-roam/v1/testing';
import { Machines } from '@earendil-works/pi-roam/v1/environments';
import { SessionWorkspace } from '@earendil-works/pi-roam/v1/sessions';
import { Jobs } from '../contract.ts';

test('isolated Pi: run a real kept shell and retain its output', {timeout:40000},async()=>{
  const server=await testServer({plugins:[process.cwd()]},c);
  try {
    const client=await server.client(await owner(server,c),c);
    await client.root(async ctx=>{
      const workspace=await ctx.get(Workspace,{workspace:PI_WORKSPACE});
      const made=await workspace.makeWorkspace!({kind:SessionWorkspace.name,name:'Test compute jobs',input:{shared:false}},ctx);
      const session=sessionOf(made.workspace);
      const machines=await ctx.get(Machines,{workspace:session});
      const rows=await until(machines.machines,r=>r.rows.length>0,ctx);
      const machine=rows.rows.find(m=>m.access==='use')!.machine;
      const jobs=await ctx.get(Jobs,{session});
      const spec={machine,folder:'',command:'printf test-output; exit 7',name:'test',notify:false};
      const id=await jobs.start(spec,ctx);
      for(let i=0;i<60;i++){
        const [row]=await jobs.list({},ctx);
        if(row?.ended){assert.equal(row.id,id);assert.equal(row.code,7);assert.equal(row.status,'failed');assert.match(row.log,/test-output/);break;}
        await sleep(100);
      }
      await jobs.forget({id},ctx);
      assert.deepEqual(await jobs.list({},ctx),[]);
      const normal=await jobs.start({...spec,command:'echo success; sleep 0.1',notify:true},ctx);
      for(let i=0;i<60;i++){
        const [row]=await jobs.list({},ctx);
        if(row?.notification==='sent' || row?.notification==='failed') break;
        await sleep(100);
      }
      const [done]=await jobs.list({},ctx);
      assert.equal(done?.id,normal);assert.equal(done?.status,'completed');assert.equal(done?.notification,'sent');
      const running=await jobs.start({...spec,command:'sleep 10'},ctx);
      await jobs.stop({id:running},ctx);
      assert.equal((await jobs.list({},ctx))[0]?.status,'stopped');
    },c);
    assert.deepEqual(server.errors,[]);
  }finally{await server.close(c)}
});

test('reattach after restarting an isolated server; no command replay', {timeout:40000},async()=>{
  let server=await testServer({plugins:[process.cwd()]},c);
  try {
    const user=await owner(server,c);
    const client=await server.client(user,c);
    const {id,session}=await client.root(async ctx=>{
      const workspace=await ctx.get(Workspace,{workspace:PI_WORKSPACE});
      const made=await workspace.makeWorkspace!({kind:SessionWorkspace.name,name:'Reconnect',input:{shared:false}},ctx);
      const session=sessionOf(made.workspace);
      const machines=await ctx.get(Machines,{workspace:session});
      const rows=await until(machines.machines,r=>r.rows.length>0,ctx);
      const machine=rows.rows.find(m=>m.access==='use')!.machine;
      const jobs=await ctx.get(Jobs,{session});
      const id=await jobs.start({machine,folder:'',command:'echo before; sleep 2; echo after',name:'test',notify:false},ctx);
      return {id,session};
    },c);
    server=await server.restart(c);
    const next=await server.client(user,c);
    await next.root(async ctx=>{
      const jobs=await ctx.get(Jobs,{session});
      for(let i=0;i<200;i++){
        const [row]=await jobs.list({},ctx);
        if(row?.ended){assert.equal(row.id,id);assert.equal(row.status,'completed');assert.equal(row.log.trim(),'before\nafter');return;}
        await sleep(100);
      }
      assert.fail('timed out waiting for reattached job');
    },c);
    assert.deepEqual(server.errors,[]);
  }finally{await server.close(c)}
});
