import { today } from './board';

/** What a daily challenge can be. Plain data, so it can come from a file or a server one day. */
export type Challenge =
  /** A hill, ridden down or up. Leave `seed` out for a new hill every day, the same one for everybody. */
  | { kind: 'hill'; way: 'down' | 'up'; seed?: number }
  /** Summit Drop, on the mountain. */
  | { kind: 'race' };

/** What the challenge is right now. This is the one thing an admin panel would set. */
export const CHALLENGE: Challenge = { kind: 'hill', way: 'down' };

export type Daily = { day: string; /** The leaderboard its times go on. */ course: string } & ({ kind: 'hill'; seed: number; down: boolean } | { kind: 'race' });

/** The same day always gives the same hill. */
export function seedOf(day: string) { let h = 2166136261; for (const c of `hill ${day}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) % 999999 + 1; }
/** A day's challenge, worked out in full. */
export function daily(day = today(), c: Challenge = CHALLENGE): Daily {
  if (c.kind === 'race') return { day, kind: 'race', course: 'summit-drop-1' };
  const seed = c.seed ?? seedOf(day), down = c.way === 'down';
  return { day, kind: 'hill', seed, down, course: `daily-${day}-${seed}-${c.way}` };
}
/** Time left until the next one, as "6 h 12 min". */
export function timeLeft(now = new Date()) { const m = Math.ceil((new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime()) / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; }
