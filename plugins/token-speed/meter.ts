import type { ConversationView, LiveState } from "@earendil-works/pi-roam/v1/web";

const WINDOW_MS = 1_000;

export type Reading = {
  readonly mode: "waiting" | "live" | "tools" | "done";
  readonly tps?: number;
  readonly ttft?: number;
};

type Sample = { at: number; count: number };

function estimate(content: NonNullable<NonNullable<LiveState["generation"]>["message"]>["content"]): number {
  let count = 0;
  for (const part of content) {
    // Roam exposes the parsed partial arguments, not the raw model deltas.
    const size = part.type === "text" ? part.text.length : part.type === "thinking" ? part.thinking.length :
      part.name.length + JSON.stringify(part.arguments).length;
    count += size / 4;
  }
  return count;
}

export class Meter {
  #seen = false;
  #run: number | undefined;
  #started: number | undefined;
  #ttft: number | undefined;
  #stream: string | undefined;
  #samples: Sample[] = [];
  #final: number | undefined;
  #tools = false;
  #toolRate: number | undefined;

  observe(view: ConversationView, now: number): void {
    const live = view.docs["pi.live"] as LiveState | undefined;
    const run = live?.run;
    if (run?.taskId !== this.#run) {
      if (run !== undefined) {
        this.#started = this.#seen && this.#run === undefined ? now : undefined;
        this.#ttft = undefined;
        this.#final = undefined;
      }
      this.#run = run?.taskId;
      this.#stream = undefined;
      this.#samples = [];
    }
    this.#seen = true;
    const message = live?.generation?.message;
    const count = message === undefined ? 0 : estimate(message.content);
    if (run !== undefined && message !== undefined && count > 0) {
      if (this.#ttft === undefined && this.#started !== undefined) this.#ttft = now - this.#started;
      const key = `${run.turns}:${live?.generation?.attempt}:${message.timestamp}`;
      if (this.#stream !== key || count < (this.#samples.at(-1)?.count ?? 0)) {
        this.#stream = key;
        this.#samples = [{ at: now, count }];
      } else {
        if (count > (this.#samples.at(-1)?.count ?? 0)) this.#samples.push({ at: now, count });
        this.#trim(now);
      }
    } else {
      this.#stream = undefined;
      this.#samples = [];
    }
    this.#tools = run !== undefined && (live?.tools?.length ?? 0) > 0;
    if (this.#tools || run === undefined) {
      const last = view.entries.findLast((entry) => entry.kind === "pi.assistant" || entry.kind === "pi.user");
      const response = last?.kind === "pi.assistant" ? last.model?.[0] : undefined;
      const rate = response?.role === "assistant" && response.stopReason === (this.#tools ? "toolUse" : "stop") &&
        response.durationMs !== undefined && response.durationMs > 0 && response.usage.output > 0
        ? Math.round(response.usage.output * 1_000 / response.durationMs) : undefined;
      if (this.#tools) this.#toolRate = rate;
      else this.#final = rate;
    }
  }

  read(now: number): Reading | undefined {
    const ttft = this.#ttft === undefined ? {} : { ttft: this.#ttft };
    if (this.#stream !== undefined) {
      this.#trim(now);
      const first = this.#samples[0];
      const last = this.#samples.at(-1);
      if (first === undefined || last === undefined || now - first.at < 200) return { mode: "live", ...ttft };
      const tps = now - last.at >= WINDOW_MS ? 0 : Math.round((last.count - first.count) * 1_000 / Math.min(WINDOW_MS, now - first.at));
      return { mode: "live", tps, ...ttft };
    }
    if (this.#tools) return this.#toolRate === undefined ? { mode: "tools", ...ttft } :
      { mode: "tools", tps: this.#toolRate, ...ttft };
    if (this.#run !== undefined) return { mode: "waiting", ...ttft };
    return this.#final === undefined ? undefined : { mode: "done", tps: this.#final, ...ttft };
  }

  #trim(now: number) {
    // Keep the most recent sample preceding the window as a baseline.
    while (this.#samples[1] !== undefined && this.#samples[1].at <= now - WINDOW_MS) this.#samples.shift();
  }
}
