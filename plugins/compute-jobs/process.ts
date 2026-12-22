import type { Job } from "./contract.ts";
export const LIMIT = 16384;
export function argv(command: string, windows: boolean) {
  if (!command.trim() || command.includes("\0")) throw new Error("Empty or invalid command");
  return windows ? ["powershell.exe","-NoProfile","-NonInteractive","-Command",command] : ["/bin/sh","-c",command];
}
export function finished(job: Job, code: number | null, stopped=false, now=Date.now()): Job {
  if (job.ended) return job;
  return {...job, ended:now, code, status:stopped?"stopped":code===null?"lost":code===0?"completed":"failed",
    notification:job.spec.notify && !stopped && code!==null ? "pending" : "off"};
}
export class Tail {
  #decoder = new TextDecoder();
  text = "";
  truncated = false;
  push = (bytes:Uint8Array, offset:number) => {
    if (!this.text && offset > 0) this.truncated=true;
    if (bytes.length>LIMIT*4) { bytes=bytes.slice(-LIMIT*4); this.truncated=true; }
    const next = this.text + this.#decoder.decode(bytes,{stream:true});
    if (next.length>LIMIT) this.truncated=true;
    this.text=next.slice(-LIMIT);
  };
  plain() {
    return this.text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,"").replace(/\r\n?/g,"\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g,"");
  }
}
