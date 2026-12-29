import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { enter, least, readResult, today, type Board, type Result } from '../src/race/board.ts';

/** Race times: every day starts an empty board, and old days are kept in a file. */
export class Races {
  private days: Record<string, Record<string, Result[]>> = {};
  private file: string; private day: () => string;
  /** The fastest run of the day on each course, to race against. Passed on as it came: riders' own games check it before drawing it. */
  private ghosts: { day: string; runs: Record<string, object> } = { day: '', runs: {} };
  constructor(file: string, day: () => string = today) {
    this.file = file; this.day = day;
    try { this.ghosts = JSON.parse(readFileSync(this.haunted, 'utf8')); if (typeof this.ghosts?.day !== 'string' || typeof this.ghosts.runs !== 'object') throw 0; } catch { this.ghosts = { day: '', runs: {} }; }
    try { this.days = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') { console.warn(`Could not read ${file}, so it was set aside`); try { renameSync(file, `${file}.bad-${Date.now()}`); } catch { /* nothing more to do */ } } }
  }
  board(course: string): Board { const day = this.day(); return { day, course, top: (this.days[day]?.[course] ?? []).slice(0, 50) }; }
  private get haunted() { return this.file.replace(/\.json$/, '') + '-ghosts.json'; }
  ghost(course: string) { return this.ghosts.day === this.day() && Object.hasOwn(this.ghosts.runs, course) ? this.ghosts.runs[course] : undefined; }
  /** Keep the ride behind the time at the top of the board. Anyone else's is turned away. */
  haunt(name: string, g: Record<string, unknown>) {
    const { course, time, bike, look, data } = g; if (typeof course !== 'string' || typeof data !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(data)) return false;
    const lead = this.board(course).top[0]; if (!lead || lead.name !== name || lead.time !== time || lead.bike !== bike || JSON.stringify(look ?? null).length > 2000) return false;
    if (this.ghosts.day !== this.day()) this.ghosts = { day: this.day(), runs: {} };
    this.ghosts.runs[course] = { v: 1, course, name, time, bike, look, data };
    mkdirSync(dirname(this.file), { recursive: true }); writeFileSync(`${this.haunted}.new`, JSON.stringify(this.ghosts)); renameSync(`${this.haunted}.new`, this.haunted); return true;
  }
  /** Take someone's time off today's board, and their ghost with it. */
  remove(course: string, name: string): Board | undefined {
    const day = this.days[this.day()], was = day && Object.hasOwn(day, course) ? day[course] : [], top = was.filter((r) => r.name !== name); if (top.length === was.length) return undefined;
    day[course] = top; this.save();
    if ((this.ghost(course) as { name?: string } | undefined)?.name === name) { delete this.ghosts.runs[course]; writeFileSync(`${this.haunted}.new`, JSON.stringify(this.ghosts)); renameSync(`${this.haunted}.new`, this.haunted); }
    return this.board(course);
  }
  private save() { mkdirSync(dirname(this.file), { recursive: true }); writeFileSync(`${this.file}.new`, JSON.stringify(this.days)); renameSync(`${this.file}.new`, this.file); }
  /** The new board if this was a rider's best today. */
  submit(name: string, course: unknown, m: unknown): Board | undefined {
    if (typeof course !== 'string' || !/^[a-z0-9-]{1,40}$/.test(course)) return undefined;
    const r = readResult(m, name, least(course)); if (!r) return undefined;
    const day = (this.days[this.day()] ??= {}), was = Object.hasOwn(day, course) ? day[course] : [], top = enter(was, r);
    if (top === was) return undefined;
    if (!Object.hasOwn(day, course) && Object.keys(day).length > 20) return undefined;
    day[course] = top;
    this.save(); return this.board(course);
  }
}
/** Most pieces a ghost can come in. The game's own never need more. */
const PIECES = 40, PIECE = 6000;
type Asker = { name: string; socket: { text(s: string): void } };
/** What riders can ask of it. `ok` says which courses keep times. */
export function raceDesk(races: Races, log: (s: string) => void = () => {}, ok: (course: string) => boolean = () => true) {
  /** Ghosts still arriving. */
  const half = new WeakMap<Asker, { of: number; head: Record<string, unknown>; data: string[] }>();
  return (from: Asker, m: Record<string, unknown>, all: Iterable<{ socket: { text(s: string): void } }>) => {
    const course = typeof m.course === 'string' ? m.course.slice(0, 40) : '';
    if (m.t === 'board') { from.socket.text(JSON.stringify({ t: 'board', board: races.board(course) })); return true; }
    if (m.t === 'ghostfor') { const ghost = races.ghost(course); if (ghost) from.socket.text(JSON.stringify({ t: 'ghost', ghost })); return true; }
    if (m.t === 'ghost') {
      if (typeof m.data !== 'string' || m.data.length > PIECE) return true;
      if (m.part === 0) { if (!Number.isInteger(m.of) || Number(m.of) < 1 || Number(m.of) > PIECES) return true; half.set(from, { of: Number(m.of), head: m, data: [] }); }
      const h = half.get(from); if (!h || h.head.course !== m.course || m.part !== h.data.length) { half.delete(from); return true; }
      h.data.push(m.data); if (h.data.length < h.of) return true;
      half.delete(from); if (races.haunt(from.name, { ...h.head, data: h.data.join('') })) for (const r of all) r.socket.text(JSON.stringify({ t: 'ghostnew', course }));
      return true;
    }
    if (m.t !== 'race') return false;
    if (!ok(course)) return true;
    const b = races.submit(from.name, course, m); if (!b) return true;
    log(`${from.name} did ${course} in ${Number(m.time).toFixed(2)} s`);
    for (const r of all) r.socket.text(JSON.stringify({ t: 'board', board: b, by: from.name }));
    return true;
  };
}
