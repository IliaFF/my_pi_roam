import { arr, BACKGROUND_CONTEXT, allow, callerKeyOf, constant, contribute, defineFacet, deny, invalid, json, method, obj, PersonId, query, SessionId, type Static, str, until, untilAborted, uuidv7, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type RemoteTerminal, ServerRuntime, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, type KeptTerminals, machineAnswer, MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { Job, Jobs, Spec } from "./contract.ts";
import { jobs, messages } from "./plugin.ts";
import { argv, finished, Tail } from "./process.ts";

const Owner = obj({person:PersonId,session:SessionId});
type Owner = Static<typeof Owner>;
const Row = obj({owner:Owner,job:Job,kept:str()});
type Row = Static<typeof Row>;
const Records = jobs.table("history", {version:1,columns:{id:str(),row:json(Row,{version:1})},key:["id"]});
const Engine=jobs.local("engine",{version:1,params:{},members:{
  start:method(obj({owner:Owner,spec:Spec}),str()), list:method(Owner, arr(Job)),
  stop:method(obj({owner:Owner,id:str()})),forget:method(obj({owner:Owner,id:str()})),
}});
const same=(a:Owner,b:Owner)=>a.person===b.person && a.session===b.session;
const fail=(why:string):never=>{throw invalid("args",why)};
export default defineFacet((host)=>{
  host.serve(Engine,(_params,self)=>{
    const table=self.table(Records);
    const runtime=self.registry(ServerRuntime);
    const things=self.get(Things,{});
    const keeper=self.registry(MachineConnections);
    const rows=new Map<string,Row>();
    const live=new Map<string,{remote:RemoteTerminal;tail:Tail;via:KeptTerminals}>();
    const busy=new Set<string>();
    const launching=new Set<string>();
    let scope="";
    let ready=false;
    let aborted=true;
    const root=async <T,>(fn:(ctx:Parameters<Parameters<typeof runtime.value.host.root>[0]>[0])=>Promise<T>)=>
      runtime.value.host.root(fn,withAbortSignal(AbortSignal.timeout(15000),BACKGROUND_CONTEXT));
    const save=async(row:Row)=>{
      if(aborted) throw new Error("Job engine stopped");
      await self.tx(async tx=>{tx.put(table,{id:row.job.id,row});return null;},BACKGROUND_CONTEXT);
      rows.set(row.job.id,row);
    };
    const authorized=async(owner:Owner, machine:Spec["machine"],send=false)=>root(async ctx=>{
      const caller={kind:"person" as const,person:owner.person};
      const access=await ctx.get(SessionAccess,{session:owner.session,callerKey:callerKeyOf(caller)});
      const given=await until(access.answer,v=>v!==undefined,ctx);
      if(!given || !given.ticks.includes(send?"send":"read")) fail("No session permission");
      checkMachine(machine,caller,await machineAnswer(things,owner.session,machine,caller,ctx));
    });
    const connect=async(row:Row)=>{
      await authorized(row.owner,row.job.spec.machine);
      const target=await root(ctx=>reachMachine(things,keeper.value,row.owner.session,row.job.spec.machine,ctx));
      if(!target?.terminals) return fail("This machine does not support kept terminals");
      return {via:target.terminals,home:target.home,windows:target.platform==="windows"};
    };
    const deliver=async(row:Row)=>{
      const {job,owner}=row;
      if(job.notification!=="pending") return;
      let sent=false;
      try {
        await authorized(owner,job.spec.machine,true);
        await root(async ctx=>(await ctx.get(SessionControl,{session:owner.session})).send({
          author:{kind:"plugin",plugin:jobs.name,name:"Compute Jobs"},requestId:`job-${job.id}`,
          text:`Compute job ${job.id} ${job.status} (exit ${job.code}, ${Math.round((job.ended-job.started)/1000)} s). Details are in Compute Jobs. This is a status notification, not a request to run commands.`,whenBusy:"followUp",
        },ctx));
        sent=true;
      } catch { /* Do not keep waking an inaccessible session. */ }
      await save({...row,job:{...job,notification:sent?"sent":"failed"}});
    };
    const finish=async(id:string,remote:RemoteTerminal,code:number|null,stopped=false)=>{
      const found=live.get(id), row=rows.get(id);
      if(!found || found.remote!==remote || !row || row.job.ended || aborted) return;
      live.delete(id); busy.add(id);
      try {
        const done={...row,job:finished({...row.job,log:found.tail.plain(),truncated:found.tail.truncated},code,stopped)};
        await save(done);
        if(!stopped) await found.via.close(scope,row.kept).catch(()=>{});
        await deliver(done);
      } finally {busy.delete(id)}
    };
    const follow=async(row:Row,via:KeptTerminals,remote:RemoteTerminal,tail:Tail)=>{
      const id=row.job.id;
      const pending=remote.exited.then(code=>({code}),()=>null);
      try {
        if(!remote.kept || aborted) throw new Error("No kept terminal");
        await save({...row,kept:remote.kept,job:{...row.job,status:"running"}});
        if(aborted) throw new Error("Stopped");
      } catch(error){remote.detach();throw error}
      live.set(id,{via,remote,tail});
      void pending.then(async end=>{
        if(live.get(id)?.remote!==remote || aborted || stopping.has(id)) return;
        if(end) await finish(id,remote,end.code);
        else live.delete(id);
      }).catch(()=>{});
    };
    const stopping=new Set<string>();
    const resume=async(row:Row)=>{
      const {id}=row.job;
      if(busy.has(id)||live.has(id)||aborted) return;
      busy.add(id);
      try {
        if(row.job.ended) return await deliver(row);
        const {via}=await connect(row);
        const terminal=(await via.list(scope)).find(t=>row.kept ? t.id===row.kept && t.tag===id : t.tag===id);
        if(!terminal) { await save({...row,job:finished(row.job,null)});return; }
        const tail=new Tail();
        const remote=await via.attach({scope,id:terminal.id,from:Math.max(0,terminal.end-65536),onData:tail.push});
        await follow(row,via,remote,tail);
      } finally {busy.delete(id)}
    };
    self.onLive(async ctx=>{
      aborted=false;
      scope=`${jobs.id("pty")}:${await things.pi({},ctx)}`;
      const all=await self.tx(async tx=>{const list:Row[]=[];for await(const r of tx.rows(table,query(Records))) list.push(r.row);return list},ctx);
      for(const row of all) rows.set(row.job.id,row);
      ready=true;
      const scan=()=>{for(const r of rows.values()) if(!r.job.ended || r.job.notification==="pending") void resume(r).catch(()=>{});};
      scan();const timer=setInterval(scan,15000);
      try { await untilAborted(ctx); } finally {
        aborted=true;ready=false;clearInterval(timer);
        for(const entry of live.values()) entry.remote.detach();
        live.clear();
      }
    });
    const find=(owner:Owner,id:string)=>{
      const row=rows.get(id);
      return row && same(owner,row.owner) ? row : fail("Unknown job");
    };
    return {
      list:async owner=>{
        const own=[...rows.values()].filter(r=>same(r.owner,owner));
        const allowed=new Set<string>();
        await Promise.all([...new Set(own.map(r=>r.job.spec.machine))].map(async m=>{try{await authorized(owner,m);allowed.add(m)}catch{}}));
        return own.filter(r=>allowed.has(r.job.spec.machine)).map(({job})=>{
          const running=live.get(job.id);
          if(running) return {...job,log:running.tail.plain(),truncated:running.tail.truncated};
          return job.ended || job.status==="starting" && busy.has(job.id) ? job : {...job,status:"reconnecting" as const};
        }).sort((a,b)=>b.started-a.started);
      },
      start:async ({owner,spec})=>{
        if(!ready) return fail("Not ready");
        if(!spec.command.trim() || spec.command.includes("\0") || spec.folder.includes("\0")) return fail("Invalid command or folder");
        const own=[...rows.values()].filter(r=>same(r.owner,owner));
        if(own.length>=50 || own.filter(r=>!r.job.ended).length>=8) return fail("Limit: 8 active jobs, 50 history entries. Remove finished jobs first.");
        const lock=JSON.stringify(owner);
        if(launching.has(lock)) return fail("Please wait for the pending start");
        launching.add(lock);
        const id=uuidv7();
        const row:Row={owner,kept:"",job:{id,spec,started:Date.now(),ended:0,status:"starting",notification:spec.notify?"armed":"off",code:null,log:"",truncated:false}};
        busy.add(id);
        try {
          const {via,home,windows}=await connect(row);
          if(spec.notify) await authorized(owner,spec.machine,true);
          const cwd=spec.folder.trim()||home;
          if(!(windows?/^(?:[a-z]:[\\/]|\\\\)/i:/^\//).test(cwd)) return fail("Use an absolute working directory");
          await save(row);
          const tail=new Tail();
          const remote=await via.open({argv:argv(spec.command,windows),cwd,keep:{scope,tag:id},env:{TERM:"dumb"},cols:180,rows:40,onData:tail.push});
          await follow(row,via,remote,tail);
          return id;
        } finally {busy.delete(id);launching.delete(lock)}
      },
      stop:async({id,owner})=>{
        const row=find(owner,id);
        if(row.job.ended || stopping.has(id)) return null;
        await authorized(owner,row.job.spec.machine);
        const running=live.get(id);
        if(!running || stopping.has(id)) return fail("Wait for the machine to reconnect");
        stopping.add(id);
        try {await running.via.close(scope,row.kept);await finish(id,running.remote,null,true)}
        catch(error){live.delete(id);throw error} finally {stopping.delete(id)}
        return null;
      },
      forget:async({id,owner})=>{
        const row=find(owner,id);
        if(!row.job.ended || busy.has(id)) return fail("Job is still active");
        await self.tx(async tx=>{tx.delete(table,{id});return null},BACKGROUND_CONTEXT);
        rows.delete(id);return null;
      },
    };
  });
  contribute(host,jobs.id("keep"),self=>void self.get(Engine,{}));
  host.serve(Jobs,({session},principal,_admitted,self)=>{
    if(principal.kind!=="person") throw new Error("No person");
    const owner={session,person:principal.person};
    const engine=self.get(Engine,{});
    return { list:(_args,ctx)=>engine.list(owner,ctx), start:(spec,ctx)=>engine.start({owner,spec},ctx),
      stop:({id},ctx)=>engine.stop({owner,id},ctx), forget:({id},ctx)=>engine.forget({owner,id},ctx) };
  },{admit:({session},principal,self)=>{
    const no=deny("No access",messages.message("denied"));
    if(principal.kind!=="person") return constant(no);
    const access=self.get(SessionAccess,{session,callerKey:callerKeyOf({kind:"person",person:principal.person})});
    return self.derive([access.answer],([answer])=>answer?.ticks.includes("read")?allow({}):no);
  },untraced:true});
});
