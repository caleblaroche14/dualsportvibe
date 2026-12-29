import { allKept, fetchKept, keep, throwOut } from '../store';
import { readGhost, type Ghost } from './ghost';

export type Haunt = 'best' | 'day' | 'off';
/** Which ghost to race: your own best, the day's fastest rider, or none. */
export const HAUNT: { who: Haunt } = { who: 'best' };
export const loadHaunt = () => { const s = globalThis.localStorage?.getItem('ghost'); if (s === 'best' || s === 'day' || s === 'off') HAUNT.who = s; };
export const saveHaunt = () => localStorage.setItem('ghost', HAUNT.who);

/** Runs kept in this browser at most. The oldest go first. */
const ROOM = 60;
interface Kept { ghost: Ghost; at: number }
/** Your best run on a course, if it was kept. */
export async function myGhost(course: string) { try { return readGhost((await fetchKept<Kept>('ghosts', course))?.ghost); } catch { return undefined; } }
/** Keep a run if it beats the one there. True if it did. */
export async function keepGhost(g: Ghost) {
  const old = await myGhost(g.course); if (old && old.time <= g.time) return false;
  await keep('ghosts', g.course, { ghost: g, at: Date.now() } satisfies Kept);
  const all = await allKept<Kept>('ghosts'); for (const k of all.sort((a, b) => b.at - a.at).slice(ROOM)) await throwOut('ghosts', k.ghost.course);
  return true;
}

/** Longest piece of a ghost sent at once: the host only takes short messages. */
export const PIECE = 6000;
/** The messages that send a ghost to the host. */
export function parcels(g: Ghost) {
  const { data, ...rest } = g, n = Math.ceil(data.length / PIECE);
  return Array.from({ length: n }, (_, i) => ({ t: 'ghost', ...(i ? { course: g.course } : rest), part: i, of: n, data: data.slice(i * PIECE, (i + 1) * PIECE) }));
}
