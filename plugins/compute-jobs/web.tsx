import { BACKGROUND_CONTEXT, defineFacet, Translations, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { command, plugin, TerminalIcon, useAction, useCommand, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { SessionParts, sidePart, useSessionSide, type SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import { Jobs, type Job, type Spec } from "./contract.ts";
import { jobs, messages } from "./plugin.ts";
import styles from "./jobs.module.css";

const loadPane = plugin("local.hostload").sidePart<undefined>("machines");
const openJobs = {id:jobs.id("open"),title:messages.message("open"),icon:TerminalIcon};
export default defineFacet((_host,self)=>{
  self.contribute(Translations,messages.translations);
  command(self,openJobs);
  self.contribute(SessionParts,[sidePart({
    token:plugin("local.computejobs").sidePart<undefined>("jobs"),title:messages.message("title"),icon:TerminalIcon,
    component:Panel,placement:"beside",commands:({open})=>{useCommand(openJobs,()=>open());return null},
  })]);
});
const tr=(en:string,ru:string)=>/^ru\b/i.test(document.documentElement.lang||navigator.language)?ru:en;
const duration=(ms:number)=>{
  const s=Math.floor(Math.max(0,ms)/1000);
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,"0")).join(":");
};
const none=[] as const;
function Panel({session}:SidePartProps<undefined>){
  const machines=useMachines(session);
  const side=useSessionSide();
  const hasLoad=useRegistry(SessionParts)?.some(part=>part.slot==="side" && part.part===loadPane.part);
  const held=useHeld(Jobs,{session},none);
  const access=held.kind==="ready"?held.held.plain:undefined;
  const action=useAction(access);
  const [results,setResults]=useState<Job[]>();
  const [edit,setEdit]=useState<Partial<Spec>>();
  const [expanded,expand]=useState<string>();
  const [filter,select]=useState("");
  const [revision,update]=useState(0);
  const [error,setError]=useState(false);
  useEffect(()=>{
    if(!access) return;
    const controller=new AbortController();let timer:number|undefined;let active=false;
    const refresh=async()=>{
      if(active || document.hidden || controller.signal.aborted) return;
      active=true;window.clearTimeout(timer);
      let delay=10000;
      try {
        const ctx=withAbortSignal(AbortSignal.any([controller.signal,AbortSignal.timeout(18000)]),BACKGROUND_CONTEXT);
        const items=await access.list({},ctx);
        if(controller.signal.aborted)return;
        if(items.some(job=>!job.ended || job.notification==="pending")) delay=2500;
        setResults(items);setError(false);
      } catch {if(!controller.signal.aborted){setResults(undefined);setError(true)}}
      finally {active=false;if(!controller.signal.aborted) timer=window.setTimeout(refresh,delay)}
    };
    void refresh();document.addEventListener("visibilitychange",refresh);
    return ()=>{controller.abort();window.clearTimeout(timer);document.removeEventListener("visibilitychange",refresh)};
  },[access,revision]);
  const hosts=machines.kind==="ready" ? machines.rows.filter(m=>m.access==="use"):[];
  if(!access || machines.kind!=="ready") return <div className={styles.panel}>{held.kind==="failed"?held.error:machines.kind==="failed"?machines.error:held.kind==="unavailable"||machines.kind==="unavailable"?tr("No access","Нет доступа"):"…"}</div>;
  const launch=async()=>{
    if(!edit || !edit.command?.trim() || !hosts.some(m=>m.machine===edit.machine))return;
    const spec={machine:edit.machine!,command:edit.command,folder:edit.folder?.trim()??"",name:edit.name?.trim()??"",notify:edit.notify===true};
    const result=await action.run(ctx=>access.start(spec,ctx));
    if(result.kind==="done"){expand(result.value);setEdit(undefined);select("")}
    update(n=>n+1);
  };
  const change=async(job:Job,mode:"stop"|"forget")=>{
    if(!window.confirm(mode==="stop"?tr("Stop this job?","Остановить задание?"):tr("Delete this job and its log?","Удалить задание и его журнал?")))return;
    await action.run(ctx=>access[mode]({id:job.id},ctx));update(n=>n+1);
  };
  const states={starting:tr("Starting","Запуск"),running:tr("Running","В работе"),reconnecting:tr("Reconnecting","Нет связи"),completed:tr("Completed","Готово"),failed:tr("Failed","Ошибка"),stopped:tr("Stopped","Остановлено"),lost:tr("Exit unknown","Результат неизвестен")};
  const shown=results?.filter(job=>!filter||job.spec.machine===filter);
  return <section className={styles.panel}>
    <header><strong>{tr("My jobs","Мои задания")} · {shown?.length??"…"}</strong>
      {side && hasLoad?<button type="button" onClick={()=>side.open(loadPane)}>{tr("Host load","Нагрузка")}</button>:null}
      <button className={styles.primary} type="button" disabled={!hosts.length || !!edit} onClick={()=>setEdit({machine:(filter||hosts[0]!.machine) as MachineId})}>+ {tr("New job","Задание")}</button>
    </header>
    {hosts.length===0?<p>{tr("No machines with Use access.","Нет доступных машин.")}</p>:null}
    {edit ? <form onSubmit={event=>{event.preventDefault();void launch()}}>
      <fieldset disabled={action.pending}>
        <label>{tr("Machine","Хост")}<select required value={edit.machine} onChange={event=>setEdit({...edit,machine:event.target.value as MachineId})}>{hosts.map(m=><option key={m.machine} value={m.machine}>{m.name}</option>)}</select></label>
        <label>{tr("Name","Название")}<input maxLength={80} value={edit.name??""} onChange={event=>setEdit({...edit,name:event.target.value})}/></label>
        <label>{tr("Working directory","Рабочая папка")}<input maxLength={4096} placeholder={tr("Absolute path or home by default","Полный путь или домашняя папка")} value={edit.folder??""} onChange={event=>setEdit({...edit,folder:event.target.value})}/></label>
        <label>{tr("Shell command","Команда")}<textarea spellCheck={false} rows={4} required maxLength={16000} placeholder="python3 -u train.py" value={edit.command??""} onChange={event=>setEdit({...edit,command:event.target.value})}/></label>
        <label><input type="checkbox" checked={!!edit.notify} onChange={event=>setEdit({...edit,notify:event.target.checked})}/> {tr("Notify agent on exit (may start a reply in this session)","Уведомить агента по завершении (может вызвать ответ в сессии)")}</label>
        <small>{tr("Commands and output are saved. Do not enter secrets.","Команда и вывод сохраняются. Не вводите секреты.")}</small>
        <header><button type="button" onClick={()=>setEdit(undefined)}>{tr("Cancel","Отмена")}</button>
          <button type="submit" className={styles.primary} disabled={!edit.command?.trim() || !hosts.some(m=>m.machine===edit.machine)}>{action.pending?"…":tr("Run in background","Запустить в фоне")}</button></header>
      </fieldset>
    </form>:null}
    {action.error?<p role="alert">{action.error}</p>:null}
    {error?<p role="alert">{tr("Could not load jobs. Retrying…","Не удалось загрузить задания. Повторяю…")}</p>:null}
    <header><select aria-label={tr("Filter machines","Фильтр по хосту")} value={filter} onChange={event=>select(event.target.value)}><option value="">{tr("All machines","Все хосты")}</option>{hosts.map(m=><option key={m.machine} value={m.machine}>{m.name}</option>)}</select><button type="button" onClick={()=>update(n=>n+1)}>↻ {tr("Refresh","Обновить")}</button></header>
    {!shown?.length && results?<p>{tr("No jobs here yet. Create one to follow it after closing this pane.","Здесь пока нет заданий. После запуска можно закрыть панель — выполнение продолжится.")}</p>:null}
    {shown?.map(job=><article key={job.id}>
      <button className={styles.summary} type="button" aria-expanded={expanded===job.id} onClick={()=>expand(expanded===job.id?undefined:job.id)}>
        <strong>{job.spec.name||job.spec.command.slice(0,72)}</strong>
        <small>{hosts.find(m=>m.machine===job.spec.machine)?.name} · {new Date(job.started).toLocaleString()}</small>
        <span className={styles.line}><span data-state={job.status}>{states[job.status]}{job.code===null?"":` · ${job.code}`}</span><code>{duration((job.ended||Date.now())-job.started)}</code></span>
      </button>
      {expanded===job.id?<div className={styles.details}>
        <small>{job.id} · {job.spec.folder||"~"}</small>
        <pre>{job.spec.command}</pre>
        <small>{tr("Output","Вывод")}{job.truncated?tr(" · tail only"," · только конец"):""}</small>
        <pre ref={node=>{if(node)node.scrollTop=node.scrollHeight}}>{job.log||"—"}</pre>
        {job.notification!=="off"?<small>{tr("Agent notification","Уведомление агента")}: {job.notification}</small>:null}
        <header>{job.ended?<><button type="button" disabled={action.pending} onClick={()=>void change(job,"forget")}>{tr("Remove","Удалить")}</button><button type="button" disabled={!!edit} onClick={()=>setEdit(job.spec)}>{tr("Run again…","Повторить…")}</button></>:<button type="button" disabled={job.status!=="running"||action.pending} onClick={()=>void change(job,"stop")}>{tr("Stop","Остановить")}</button>}</header>
      </div>:null}
    </article>)}
  </section>;
}
