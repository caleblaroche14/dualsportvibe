/** What the daily challenge is. Shared by the game and the server, so nothing here may need the rest of the game. */

/** Hills numbered past this are the short ones, for the daily challenge. */
export const SHORT_HILLS = 1_000_000;
/** What a daily challenge can be. Plain data: the admin page sets it and the server hands it out. */
export type Challenge =
  /** A short hill, ridden down, up, or each on alternate days. Leave `seed` out for a new hill every day, the same one for everybody. */
  | { kind: 'hill'; way: 'down' | 'up' | 'either'; seed?: number }
  /** Summit Drop, on the mountain. */
  | { kind: 'race' };
/** What it is unless a server says otherwise. */
export const CHALLENGE: Challenge = { kind: 'hill', way: 'either' };
export type Daily = { day: string; /** The leaderboard its times go on. */ course: string } & ({ kind: 'hill'; seed: number; down: boolean } | { kind: 'race' });

export const isDay = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(`${d}T00:00:00Z`));
/** A challenge that makes sense, or nothing. */
export function readChallenge(o: any): Challenge | undefined {
  if (o?.kind === 'race') return { kind: 'race' };
  if (o?.kind !== 'hill' || !['down', 'up', 'either'].includes(o.way)) return undefined;
  if (o.seed === undefined || o.seed === null) return { kind: 'hill', way: o.way };
  return Number.isInteger(o.seed) && o.seed > 0 && o.seed < 1e7 ? { kind: 'hill', way: o.way, seed: o.seed } : undefined;
}
/** The same day always gives the same hill. */
export function seedOf(day: string) { let h = 2166136261; for (const c of `hill ${day}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) % 999999 + 1 + SHORT_HILLS; }
/** Down one day, up the next. */
const wayOn = (day: string) => (Math.round(Date.parse(`${day}T00:00:00Z`) / 864e5) % 2 ? 'up' : 'down');
/** A day's challenge, worked out in full. */
export function dailyOf(day: string, c: Challenge = CHALLENGE): Daily {
  if (c.kind === 'race') return { day, kind: 'race', course: 'summit-drop-1' };
  const seed = c.seed ?? seedOf(day), way = c.way === 'either' ? wayOn(day) : c.way, down = way === 'down';
  return { day, kind: 'hill', seed, down, course: `daily-${day}-${seed}-${way}` };
}
