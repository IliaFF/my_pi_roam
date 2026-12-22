import type { SessionId } from "@earendil-works/pi-roam/v1";

/** Ephemeral until the target composer's own draft store receives it. Never send it to the agent. */
const seeds = new Map<SessionId, { text: string; expires: number; timer: ReturnType<typeof setTimeout> }>();
const listeners = new Map<SessionId, Set<() => void>>();
const TTL = 120_000;

function takeSeed(session: SessionId): string | undefined {
  const seed = seeds.get(session);
  if (!seed) return;
  seeds.delete(session);
  clearTimeout(seed.timer);
  return seed.expires > Date.now() ? seed.text : undefined;
}

export function stageSeed(session: SessionId, text: string) {
  takeSeed(session);
  if (seeds.size >= 8) takeSeed(seeds.keys().next().value!);
  const timer = setTimeout(() => seeds.delete(session), TTL);
  seeds.set(session, { text, expires: Date.now() + TTL, timer });
  listeners.get(session)?.forEach((receive) => receive());
}

/** A pane can mount before or after creation resolves. Only one composer should insert. */
export function receiveSeed(session: SessionId, insert: (text: string) => void) {
  const receive = () => {
    const text = takeSeed(session);
    if (text !== undefined) insert(text);
  };
  const group = listeners.get(session) ?? new Set<() => void>();
  listeners.set(session, group);
  group.add(receive);
  receive();
  return () => {
    group.delete(receive);
    if (!group.size) listeners.delete(session);
  };
}
