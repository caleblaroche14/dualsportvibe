import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Races, raceDesk } from '../server/races';
import { clock, enter, readResult, today, type Result } from '../src/race/board';
import type { Course, Gate } from '../src/race/course';
import { RaceRun } from '../src/race/run';

const dir = mkdtempSync(join(tmpdir(), 'races-')); afterAll(() => rmSync(dir, { recursive: true }));
const res = (name: string, time: number): Result => ({ name, time, bike: 0, mode: 'v3', splits: [10, 20] });
describe('the clock', () => {
  const gate = (x: number): Gate => ({ x, z: 0, tx: 1, tz: 0, half: 5, at: x }), run = () => new RaceRun({ gates: [gate(10), gate(50), gate(90)] } as unknown as Course);
  const go = (r: RaceRun, from: number, to: number, z = 0) => { const d = Math.sign(to - from) * 0.1; for (let k = 0; k <= Math.round(Math.abs(to - from) / 0.1); k++) r.step(from + k * d, z, 0.01); };
  it('times between the lines, not to the nearest tick', () => { const r = run(); go(r, 0.03, 95); expect(r.done).toBe(true); expect(r.time).toBeCloseTo(8, 3); expect(r.splits[0]).toBeCloseTo(4, 3); });
  it('needs every gate, in order, the right way', () => {
    const r = run(); go(r, 0, 30); go(r, 30, 60, 8); go(r, 60, 95); expect(r.done).toBe(false); // round the outside of the middle gate
    const b = run(); go(b, 95, 0); expect(b.state).toBe('ready');
    const m = run(); go(m, 0, 20); m.moved(85, 0); go(m, 85, 95); expect(m.done).toBe(false);
  });
  it('starts afresh from the top', () => { const r = run(); go(r, 0, 60); r.moved(0, 0); go(r, 0, 20); expect(r.time).toBeLessThan(1.1); expect(r.splits).toEqual([]); });
  it('reads like a clock', () => { expect(clock(83.456)).toBe('1:23.45'); expect(clock(59.999)).toBe('0:59.99'); });
});
describe('the leaderboard', () => {
  it("keeps each rider's best, fastest first", () => { let t = enter([], res('A', 100)); t = enter(t, res('B', 90)); t = enter(t, res('A', 80)); t = enter(t, res('B', 95)); expect(t.map((r) => [r.name, r.time])).toEqual([['A', 80], ['B', 90]]); });
  it('turns away what cannot be real', () => { for (const bad of [{ time: 5 }, { time: NaN }, { bike: 9 }, { mode: 'x' }, { splits: [20, 10] }, { splits: [200] }, { splits: 'no' }]) expect(readResult({ ...res('A', 100), ...bad })).toBeUndefined(); });
  it('starts empty each day, keeps old days, and survives a restart', () => {
    const file = join(dir, 'a', 'races.json'); let day = '2030-01-01'; const r = new Races(file, () => day);
    expect(r.submit('Ann', 'summit-drop-1', res('x', 120))!.top[0].name).toBe('Ann'); expect(r.submit('Ann', 'summit-drop-1', res('x', 130))).toBeUndefined();
    expect(r.submit('Ann', '__proto__', res('x', 120))).toBeUndefined();
    day = '2030-01-02'; expect(r.board('summit-drop-1').top).toEqual([]);
    day = '2030-01-01'; expect(new Races(file, () => day).board('summit-drop-1').top).toHaveLength(1);
  });
  it('sets a broken file aside instead of losing it', () => { const file = join(dir, 'b.json'); writeFileSync(file, '{oops'); const r = new Races(file); r.submit('A', 'c', res('A', 100)); expect(JSON.parse(readFileSync(file, 'utf8'))[today()].c).toHaveLength(1); });
  it('tells everyone about a new best', () => {
    const got: string[][] = [[], []], who = got.map((g, i) => ({ name: `R${i}`, socket: { text: (s: string) => void g.push(s) } })), desk = raceDesk(new Races(join(dir, 'c.json')));
    expect(desk(who[0], { t: 'race', course: 'c', ...res('Faker', 100) }, who)).toBe(true); expect(JSON.parse(got[1][0]).board.top[0].name).toBe('R0'); expect(desk(who[0], { t: 'hello' }, who)).toBe(false);
  });
});
