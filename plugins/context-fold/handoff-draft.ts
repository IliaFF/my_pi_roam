import type { SessionId } from "@earendil-works/pi-roam/v1";

// Only bridge the time until Roam takes over the draft. Never post or sync seed text.
type Seed = { text: string; expires: number };
const prefix = "local.contextfold.draft.v1:";
const keyOf = (session: SessionId, person: string) => prefix + JSON.stringify([person, session]);
const seeds = new Map<string, Seed>();
const listeners = new Map<string, Set<() => void>>();
const TTL = 24 * 60 * 60 * 1000;

function clear(key: string) {
  seeds.delete(key);
  try { sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
}
function read(key: string): Seed | undefined {
  const memory = seeds.get(key);
  if (memory) return memory;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const value = JSON.parse(raw);
    if (typeof value?.text === "string" && Number.isSafeInteger(value.expires)) return value;
  } catch { /* Unavailable storage or malformed old record. */ }
  clear(key);
}
function prune() {
  const keys = new Set(seeds.keys());
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(prefix)) keys.add(key);
    }
  } catch { /* Private browser mode. */ }
  const active: [string, number][] = [];
  for (const key of keys) {
    const seed = read(key);
    if (!seed || seed.expires <= Date.now()) clear(key);
    else active.push([key, seed.expires]);
  }
  return active.sort((a, b) => a[1] - b[1]);
}
prune();

export function stageSeed(session: SessionId, text: string, person = "") {
  const key = keyOf(session, person);
  const active = prune();
  if (!read(key) && active.length >= 8) clear(active[0]![0]);
  const seed = { text, expires: Date.now() + TTL };
  seeds.set(key, seed);
  try { sessionStorage.setItem(key, JSON.stringify(seed)); } catch { /* Keep memory fallback. */ }
  listeners.get(key)?.forEach((receive) => receive());
}

export function receiveSeed(session: SessionId, insert: (text: string) => void, person = "") {
  const key = keyOf(session, person);
  const receive = () => {
    const seed = read(key);
    if (!seed) return;
    if (seed.expires <= Date.now()) { clear(key); return; }
    try { insert(seed.text); } catch { return; }
    clear(key);
  };
  const group = listeners.get(key) ?? new Set<() => void>();
  listeners.set(key, group);
  group.add(receive);
  receive();
  return () => {
    group.delete(receive);
    if (!group.size) listeners.delete(key);
  };
}
