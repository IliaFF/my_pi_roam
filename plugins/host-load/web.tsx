import { BACKGROUND_CONTEXT, defineFacet, Translations, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { command, plugin, MonitoringIcon, useCommand, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { SessionParts, sidePart, type SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import { Monitor, type Reading, type Result } from "./contract.ts";
import { hostLoad, messages } from "./plugin.ts";
import styles from "./load.module.css";

const openLoad = {id: hostLoad.id("open"), title: messages.message("open"), icon: MonitoringIcon};
export default defineFacet((_host,self) => {
  self.contribute(Translations,messages.translations);
  command(self, openLoad);
  self.contribute(SessionParts, [sidePart({
    token: plugin("local.hostload").sidePart<undefined>("machines"), title: messages.message("title"), icon: MonitoringIcon,
    component: Panel, placement: "beside", commands: ({open}) => { useCommand(openLoad, () => open()); return null; },
  })]);
});

const ru = () => /^ru\b/i.test(document.documentElement.lang || navigator.language);
const tr = (en: string, russian: string) => ru() ? russian : en;
const bytes = (n: number) => `${(n/1073741824).toFixed(1)} ${tr("GiB", "ГиБ")}`;
const noRead = [] as const;
function useMonitor({session}: Pick<SidePartProps<undefined>,"session">) {
  const held = useHeld(Monitor, {session}, noRead);
  return held.kind === "ready" ? held.held.plain.sample : undefined;
}
type Sample = NonNullable<ReturnType<typeof useMonitor>>;
function Panel({session}: SidePartProps<undefined>) {
  const machines = useMachines(session);
  const sample = useMonitor({session});
  const [interval, setIntervalSeconds] = useState(10);
  const [refresh, setRefresh] = useState(0);
  const list = machines.kind === "ready" ? machines.rows.filter(row => row.access === "use") : [];
  return <section className={styles.panel}>
    <header className={styles.toolbar}>
      <strong>{tr("Hosts", "Хосты")} · {list.length}</strong>
      <select aria-label={tr("Auto refresh", "Автообновление")} value={interval} onChange={event => setIntervalSeconds(Number(event.target.value))}>
        {[5,10,30,60,0].map(n => <option value={n} key={n}>{n ? `${n} ${tr("s", "с")}` : tr("Manual", "Вручную")}</option>)}
      </select>
      <button type="button" onClick={() => setRefresh(n => n+1)}>{tr("Refresh", "Обновить")}</button>
    </header>
    {machines.kind === "failed" ? <p>{machines.error}</p> : machines.kind === "unavailable" ? <p>{tr("No access", "Нет доступа")}</p> :
      machines.kind !== "ready" ? <p>…</p> : list.length === 0 ? <p>{tr("No machines with Use access.", "Нет машин с правом использования.")}</p> :
      !sample ? <p>{tr("Waiting for the monitor…", "Ожидаю подключения…")}</p> : list.map(row =>
        <Card key={row.machine} id={row.machine} name={row.name} sample={sample} interval={interval} refresh={refresh} />)}
  </section>;
}
function Card({id,name,sample,interval,refresh}: {id:MachineId; name:string; sample:Sample; interval:number; refresh:number}) {
  const [reading, show] = useState<Result>();
  const [history, record] = useState<number[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let running = false;
    const poll = async () => {
      if (running || controller.signal.aborted || document.hidden) return;
      window.clearTimeout(timer);
      running = true;
      const start = Date.now();
      try {
        const ctx = withAbortSignal(AbortSignal.any([controller.signal,AbortSignal.timeout(11000)]), BACKGROUND_CONTEXT);
        const data = await sample({machine:id},ctx);
        if (controller.signal.aborted) return;
        show(data);
        const value = data.kind === "sample" ? data.cpu : null;
        if (value !== null) record(prev => [...prev.slice(-29),value]);
        else record([]);
      } catch {
        if (!controller.signal.aborted) { show({kind:"offline"}); record([]); }
      } finally {
        running = false;
        if (!controller.signal.aborted && interval) timer = window.setTimeout(poll,Math.max(1000,interval*1000-(Date.now()-start)));
      }
    };
    void poll();
    document.addEventListener("visibilitychange",poll);
    return () => { controller.abort(); window.clearTimeout(timer); document.removeEventListener("visibilitychange",poll); };
  },[id,sample,interval,refresh]);
  return <article className={styles.card}>
    <header><strong>{name}</strong><small>{reading?.kind === "sample" ? new Date(reading.at).toLocaleTimeString() : ""}</small></header>
    {!reading ? <small>{tr("Connecting…", "Подключение…")}</small> : reading.kind !== "sample" ? <small>{reading.kind === "offline" ? tr("Unavailable", "Нет связи") : reading.kind === "unsupported" ? tr("Unsupported OS", "ОС не поддерживается") : tr("No data", "Нет данных")}</small> : <>
      <small>{reading.system}{reading.cores ? ` · ${reading.cores} CPU` : ""}</small>
      <Bar label="CPU" value={reading.cpu} />
      {history.length > 1 && <svg viewBox="0 0 290 38" preserveAspectRatio="none" className={styles.graph} aria-label={tr("CPU history", "Динамика CPU")}>
        <path d="M0 19 H290" stroke="currentColor" strokeOpacity="0.16" strokeDasharray="3 4" />
        <polyline fill="none" stroke="currentColor" strokeWidth="1.7" points={history.map((n,i)=>`${(30-history.length+i)*10},${37-n*0.36}`).join(" ")} />
      </svg>}
      {reading.load.length > 0 && <small>{tr("Load · 1/5/15 min", "Нагрузка · 1/5/15 мин")}: {reading.load.map(n=>n.toFixed(2)).join(" / ")}</small>}
      <Memory label="RAM" data={reading.ram} />
      <Memory label={reading.system === "Windows" ? tr("System disk", "Системный диск") : tr("Disk /", "Диск /")} data={reading.disk} />
      {reading.gpus.map((gpu,i) => <div key={i}><Bar label={`GPU ${gpu.index}`} value={gpu.cpu} /><Memory label="VRAM" data={gpu.memory} /></div>)}
    </>}
  </article>;
}
function Memory({label,data}:{label:string;data:Reading["ram"]}) {
  return <Bar label={label} value={data ? Math.round(100*data.used/data.total) : null}
    detail={data ? `${bytes(data.used)} / ${bytes(data.total)}` : ""} />;
}
function Bar({label,value,detail}:{label:string;value:number|null;detail?:string}) {
  return <div className={styles.metric}>
    <header><span>{label}</span><small>{detail}</small><strong>{value === null ? "—" : `${value}%`}</strong></header>
    {value !== null && <div className={styles.track}><div style={{width:`${value}%`, background:value>=90?"#dc625b":value>=75?"#d99c36":"#30aa91"}} /></div>}
  </div>;
}
