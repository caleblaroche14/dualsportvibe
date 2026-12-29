import { today } from './board';
import { CHALLENGE, dailyOf, isDay, readChallenge, type Challenge, type Daily } from './challenge';
export { CHALLENGE, seedOf, type Challenge, type Daily } from './challenge';

/** What the server we're on says the challenge is, and when it ends by our own clock (ms). It may be in another time zone. */
let served: { day: string; challenge: Challenge; ends: number } | undefined;
export function serve(o?: any) { const c = readChallenge(o?.challenge); served = c && isDay(o.day) && Number.isFinite(o.left) ? { day: o.day, challenge: c, ends: Date.now() + o.left } : undefined; }
/** A day's challenge, worked out in full. Today's comes from the server when there is one. */
export const daily = (day = served?.day ?? today(), c: Challenge = served?.challenge ?? CHALLENGE): Daily => dailyOf(day, c);
/** Time left until the next one, as "6 h 12 min". */
export function timeLeft(now = new Date()) { const m = Math.max(1, Math.ceil(((served?.ends ?? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()) - now.getTime()) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; }
