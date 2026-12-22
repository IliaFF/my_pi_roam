import type { SessionId } from "@earendil-works/pi-roam/v1";

/** Ephemeral until the target composer's own draft store receives it. Never send it to the agent. */
const seeds = new Map<SessionId, { text: string; expires: number }>();

export function stageSeed(session: SessionId, text: string) {
  const seed = { text, expires: Date.now() + 120_000 };
  if (seeds.size >= 8) seeds.delete(seeds.keys().next().value!);
  seeds.set(session, seed);
  setTimeout(() => { if (seeds.get(session) === seed) seeds.delete(session); }, 120_000);
}

export function takeSeed(session: SessionId): string | undefined {
  const seed = seeds.get(session);
  seeds.delete(session);
  return seed !== undefined && seed.expires >= Date.now() ? seed.text : undefined;
}
