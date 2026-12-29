
/** One line of the leaderboard. */
export interface Result { name: string; time: number; bike: number; mode: string; splits: number[] }
export interface Board { day: string; course: string; top: Result[] }

/** 1:23.45 */
export const clock = (t: number) => { const c = Math.floor(t * 100 + 1e-6), m = Math.floor(c / 6000); return `${m}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** A result that could be real, or nothing. Whoever sent it is trusted no further than that. */
export function readResult(o: any, name = String(o?.name ?? 'Rider'), least = 45): Result | undefined {
  const { time, bike, mode, splits } = o ?? {};
  if (!Number.isFinite(time) || time < least || time > 3600 || ![0, 1, 2].includes(bike) || !['v1', 'v2', 'v3'].includes(mode) /* v2: times set before it was retired */ || !Array.isArray(splits) || splits.length > 30) return undefined;
  if (splits.some((s, i) => !Number.isFinite(s) || s <= (splits[i - 1] ?? 0) || s >= time)) return undefined;
  return { name: name.slice(0, 16), time, bike, mode, splits: splits.map(Number) };
}
/** Add a result, keeping each rider's best. */
export function enter(top: Result[], r: Result, most = 50): Result[] {
  const old = top.find((q) => q.name === r.name);
  if (old && old.time <= r.time) return top;
  return [...top.filter((q) => q !== old), r].sort((a, b) => a.time - b.time).slice(0, most);
}
export function readBoard(o: any): Board | undefined {
  if (typeof o?.day !== 'string' || typeof o.course !== 'string' || !Array.isArray(o.top)) return undefined;
  return { day: o.day.slice(0, 10), course: o.course.slice(0, 40), top: o.top.slice(0, 50).map((r: any) => readResult(r, undefined, least(o.course))).filter(Boolean) };
}

/** Hills are short. The quickest anyone could honestly be (s). */
export const least = (course: string) => (isHill(course) || isDaily(course) ? 8 : 45);
const isDaily = (course: string) => course.startsWith('daily-');
/** Random hills' times are kept apart from the daily challenge's and Summit Drop's. */
const isHill = (course: string) => course.startsWith('hill-'), /** A hill someone built keeps its times for good, one shelf each. */
isOwn = (course: string) => course.startsWith('hill-own-'), shelf = (course: string) => (isDaily(course) ? 'races-daily' : isOwn(course) ? `races-${course}` : isHill(course) ? (course.endsWith('-down') ? 'races-hill-down' : 'races-hill') : 'races');
/** Today's times ridden alone, kept in this browser. */
export function loadOwn(course: string): Board {
  try { const b = readBoard(JSON.parse(localStorage.getItem(shelf(course)) ?? 'null')); if (b && b.course === course && (isOwn(course) || b.day === today())) return { ...b, day: today() }; } catch { /* start again */ }
  return { day: today(), course, top: [] };
}
export const saveOwn = (b: Board) => localStorage.setItem(shelf(b.course), JSON.stringify(b));

export const SHORT = ['DR-Z', 'CRF', '1200R'];
/** The race's clock and leaderboard, across the top of the screen. */
export class RaceHud {
  private el = document.getElementById('race')!;
  private time = this.el.querySelector('time')!; private gap = this.el.querySelector<HTMLElement>('.gap')!; private list = this.el.querySelector('ol')!; private title = this.el.querySelector('p')!;
  private hide = 0;
  show(on: boolean) { if (this.el.hidden === on) { this.el.hidden = !on; document.body.classList.toggle('racing', on); } }
  tick(t: number | undefined) { const s = t === undefined ? 'Ride through the start' : clock(t); if (this.time.textContent !== s) this.time.textContent = s; }
  /** Ahead of or behind the leader at a gate. */
  split(d: number | undefined, now: number) { this.hide = now + 4; this.gap.textContent = d === undefined ? '' : `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`; this.gap.className = `gap ${d !== undefined && d < 0 ? 'up' : ''}`; }
  update(now: number) { if (this.hide && now > this.hide) { this.hide = 0; this.gap.textContent = ''; } }
  board(b: Board, name: string, me: string, shared: boolean) {
    this.title.textContent = `${name}, ${isOwn(b.course) ? 'best' : "today's best"}${shared ? '' : ' on this computer'}`;
    const at = b.top.findIndex((r) => r.name === me), rows = b.top.slice(0, 5).map((r, i) => [i, r] as const); if (at >= 5) rows.push([at, b.top[at]]);
    this.list.replaceChildren(...(rows.length ? rows.map(([i, r]) => { const li = document.createElement('li'), cell = (t: string) => { const s = document.createElement('span'); s.textContent = t; return s; }; li.className = i === at ? 'me' : ''; li.append(cell(`${i + 1}`), cell(r.name), cell(`${SHORT[r.bike]} ${r.mode.toUpperCase()}`), cell(clock(r.time))); return li; }) : [Object.assign(document.createElement('li'), { textContent: 'No times yet. Be the first', className: 'none' })]));
  }
}
