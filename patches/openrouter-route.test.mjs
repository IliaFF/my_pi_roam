// Run from the patched Roam source root (Node 26, with the testing register). No network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { loadProvider, ProviderDoc } from '@earendil-works/pi-roam/v1/worker';
import { heldProvider } from './plugins/providers/held-provider.ts';
import { CacheWarming } from './plugins/providers/cache-warming.ts';
import { Route } from './plugins/providers/conversation-route.ts';

test('chat, summary, warming, repin and reset through bound OpenRouter adapter', async () => {
  const code = await loadProvider('openrouter');
  const provider = 'test-account';
  const model = { ...code.getModels().find(m => m.api === 'openai-completions'), provider,
    cost: {input: 100, cacheWrite: 0, cacheRead: 0.1, output: 1}, promptCache: {short: 11},
    compat: {openRouterRouting: {zdr: true, order:['configured']}} };
  const id = 42;
  const messages = [{role:'user', content:'ping', timestamp:1}];
  const tx = {scanConversations: async () => ({items:[{id},{id:43}]}), conversation: async () => ({id})};
  const observers = new Set();
  let pin = {provider, model:model.id, tag:'selected/fp8'};
  const harness = {
    commit: async cb => cb(tx),
    snapshot: async (token,n) => token === ProviderDoc ? {sessionId:`session-${n}`} : token === Route ? {pin:n===id?pin:null} : {},
    conversation: async () => ({agent:async()=>({model:{provider, modelId:model.id}}),context:async()=>({messages})}),
    observeCommits(o){observers.add(o);return {detach:()=>observers.delete(o)}}
  };
  let busy = 0;
  const outgoing=[];
  const send = async (url, init) => {
    outgoing.push(JSON.parse(init.body));
    const event = {id:'test',choices:[{index:0,delta:{content:'ok'},finish_reason:'stop'}],usage:{prompt_tokens:100000,completion_tokens:1}};
    return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`,{headers:{'content-type':'text/event-stream'}});
  };
  let replay;
  const warming = new CacheWarming({harness:()=>harness, warm:()=>true,busy:n=>busy+=n,
    models:()=>({completeSimple: async (m,c,o)=>{replay=o;await held.streamSimple(m,c,o).result();return undefined}})});
  const held=heldProvider({thing:provider,kind:'pi.providers.openrouter',ref:{info:{value:{providerName:'OpenRouter'}},
    promptCache:{value:{retention:'short'}},authorize:async()=>({auth:{apiKey:'mock-test-key'}})}}, {
    definition:()=>({kind:'bound',model,revision:'v1'}),code:async()=>code,
    route:warming.route.bind(warming),sent:warming.sent.bind(warming),dispatchable:warming.dispatchable.bind(warming)
  });
  const request = async (extra={})=>{
    const result=await held.streamSimple(model,{messages},{sessionId:'session-42',fetch:send,maxRetries:0,...extra}).result();
    assert.notEqual(result.stopReason,'error',result.errorMessage);
    return result;
  };
  const change = tag => { pin=tag?{provider,model:model.id,tag}:null;
    for(const o of observers)o.advance({changes:[{type:'document',conversationId:id,record:{kind:Route.definition.kind}}]}); };
  const expectRoute = tag => assert.deepEqual(outgoing.at(-1).provider,tag?
    {zdr:true,order:[tag],only:[tag],allow_fallbacks:false}:{zdr:true,order:['configured']});
  try {
    await request({cacheRetention:'none'}); expectRoute(pin.tag);
    await request({sessionId:'session-43'}); expectRoute(null);
    const reply=await request({onPayload:body=>({...body, user:'preserved'})});expectRoute(pin.tag);
    assert.equal(outgoing.at(-1).user,'preserved');
    warming.hooks[0].handlers.afterResponse(reply,{conversationId:id});
    assert.equal(busy,1);
    for(let i=0;i<60 && outgoing.length<4;i++)await wait(50);
    assert.equal(outgoing.length,4); expectRoute(pin.tag);assert.equal(replay.maxTokens,1);
    change('second');assert.equal(busy,0);assert.ok(replay.signal.aborted);assert.equal(observers.size,0);
    const second=await request();expectRoute(pin.tag);
    warming.hooks[0].handlers.afterResponse(second,{conversationId:id});
    change(null);assert.equal(busy,0);await request({cacheRetention:'none'});expectRoute(null);
    const stale=await request();change('third');warming.hooks[0].handlers.afterResponse(stale,{conversationId:id});
    await wait(10);assert.equal(busy,0);
  } finally {warming.close()}
});

import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/pi-roam/v1';
import { testServer, testHarness, TEST_MODEL_PROVIDER } from '@earendil-works/pi-roam/v1/testing';
import { ownerOf, routeOf } from './plugins/providers/conversation-route.ts';

test('provider sessions resolve to the right durable pin even after worker restart',async()=>{
  const server=await testServer({plugins:[TEST_MODEL_PROVIDER]},ctx);
  try {
    const h=await testHarness(server,{plugins:[]},ctx);
    try {
      const {durable}=await h.harness(ctx);
      const root=await durable.root(ctx);
      const sessionId=await durable.commit(async tx=>{
        const state=await tx.doc(Route,root.id);
        state.pin={provider:'account',model:'a/b',tag:'selected'};
        return (await tx.doc(ProviderDoc,root.id)).sessionId;
      },ctx);
      for(const restart of [false,true]) {
        if(restart) await h.restart(ctx);
        const current=(await h.harness(ctx)).durable;
        const id=await ownerOf(current,sessionId);
        assert.equal(id,root.id);
        assert.equal(await routeOf(current,id,'account','a/b'),'selected');
        assert.equal(await routeOf(current,id,'other','a/b'),null);
        await assert.rejects(ownerOf(current,'not-a-provider-session'));
      }
    } finally {await h.close(ctx)}
  } finally {await server.close(ctx)}
});
