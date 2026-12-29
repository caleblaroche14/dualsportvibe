/** What time of day it is, in every look. */
export const TIMES = { day: 'Day', dusk: 'Dusk', night: 'Night', cycle: 'Changes by itself' } as const;
export type Hour = keyof typeof TIMES;
/** Minutes a whole day and night takes when it changes by itself. */
const LONG = 18;
const AT = { day: 0, dusk: 0.5, night: 1 };

export class Clock {
  choice: Hour = 'day';
  /** 0 full day, 0.5 dusk, 1 deep night. */
  now = 0;
  /** Where in its day it is when it changes by itself, 0 to 1. */
  private hour = 0.35;
  pick(h: Hour) { this.choice = h; if (h === 'cycle') this.hour = this.now > 0.75 ? 0.65 : this.now > 0.25 ? 0.45 : 0.2; }
  update(dt: number) {
    if (this.choice === 'cycle') { this.hour = (this.hour + dt / (LONG * 60)) % 1; this.now = dark(this.hour); return; }
    const to = AT[this.choice]; this.now += Math.sign(to - this.now) * Math.min(Math.abs(to - this.now), dt * 0.45);
  }
}
/** Light until 0.4, dark from 0.52 to 0.88, then light again. */
function dark(h: number) { const s = (a: number, b: number) => { const u = Math.max(0, Math.min(1, (h - a) / (b - a))); return u * u * (3 - 2 * u); }; return s(0.4, 0.52) - s(0.88, 1); }
export const TIME = new Clock();
export function loadTime() { const s = globalThis.localStorage?.getItem('time'); if (s && s in TIMES) { TIME.pick(s as Hour); if (s !== 'cycle') TIME.now = AT[s as 'day']; } }
export function pickTime(h: Hour) { TIME.pick(h); localStorage.setItem('time', h); }

/** The sun's light (or the moon's), the shade's, and the haze on the horizon: day, dusk and night. */
const MIX = { sun: [[1, 0.716, 0.407], [1, 0.36, 0.12], [0.34, 0.5, 1]], haze: [[0.584, 0.672, 0.716], [0.17, 0.10, 0.15], [0.0055, 0.0095, 0.02]] };
const blend = (l: number[][], n: number) => { const [a, b, u] = n < 0.5 ? [l[0], l[1], n * 2] : [l[1], l[2], n * 2 - 1]; return a.map((v, i) => v + (b[i] - v) * u) as [number, number, number]; };
export const sunTint = (n: number) => blend(MIX.sun, n), hazeTint = (n: number) => blend(MIX.haze, n);
/** Share of full daylight left. */
export const sunLeft = (n: number) => blend([[1], [0.2], [0.05]], n)[0];
