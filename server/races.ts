import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { enter, least, readResult, today, type Board, type Result } from '../src/race/board.ts';

/** Race times: every day starts an empty board, and old days are kept in a file. */
export class Races {
  private days: Record<string, Record<string, Result[]>> = {};
  private file: string; private day: () => string;
  constructor(file: string, day: () => string = today) {
    this.file = file; this.day = day;
    try { this.days = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') { console.warn(`Could not read ${file}, so it was set aside`); try { renameSync(file, `${file}.bad-${Date.now()}`); } catch { /* nothing more to do */ } } }
  }
  board(course: string): Board { const day = this.day(); return { day, course, top: (this.days[day]?.[course] ?? []).slice(0, 50) }; }
  /** The new board if this was a rider's best today. */
  submit(name: string, course: unknown, m: unknown): Board | undefined {
    if (typeof course !== 'string' || !/^[a-z0-9-]{1,40}$/.test(course)) return undefined;
    const r = readResult(m, name, least(course)); if (!r) return undefined;
    const day = (this.days[this.day()] ??= {}), was = Object.hasOwn(day, course) ? day[course] : [], top = enter(was, r);
    if (top === was) return undefined;
    if (!Object.hasOwn(day, course) && Object.keys(day).length > 20) return undefined;
    day[course] = top;
    mkdirSync(dirname(this.file), { recursive: true }); writeFileSync(`${this.file}.new`, JSON.stringify(this.days)); renameSync(`${this.file}.new`, this.file);
    return this.board(course);
  }
}
/** What riders can ask of it. */
export const raceDesk = (races: Races, log: (s: string) => void = () => {}) => (from: { name: string; socket: { text(s: string): void } }, m: Record<string, unknown>, all: Iterable<{ socket: { text(s: string): void } }>) => {
  const course = typeof m.course === 'string' ? m.course.slice(0, 40) : '';
  if (m.t === 'board') { from.socket.text(JSON.stringify({ t: 'board', board: races.board(course) })); return true; }
  if (m.t !== 'race') return false;
  const b = races.submit(from.name, course, m); if (!b) return true;
  log(`${from.name} did ${course} in ${Number(m.time).toFixed(2)} s`);
  for (const r of all) r.socket.text(JSON.stringify({ t: 'board', board: b, by: from.name }));
  return true;
};
