import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { Races } from '../server/races';
import { readBoard } from '../src/race/board';
import { daily, seedOf, timeLeft } from '../src/race/daily';
import { planHill, SHORT_HILLS } from '../src/world/hillclimb';

it('is the same hill all day, for everyone, and a new one tomorrow', () => {
  const a = daily('2026-12-28'), b = daily('2026-12-28'), c = daily('2026-12-29');
  expect(a).toEqual(b); expect(a).toMatchObject({ kind: 'hill' }); expect(c.course).not.toBe(a.course); expect(a.course.length).toBeLessThanOrEqual(40);
  const seeds = Array.from({ length: 365 }, (_, i) => seedOf(new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)));
  expect(new Set(seeds).size).toBeGreaterThan(360); expect(Math.min(...seeds)).toBeGreaterThan(0); expect(new Set(seeds.map((s) => planHill(s).name)).size).toBeGreaterThan(60);
});
it('is a climb one day and a downhill run the next, over New Year too', () => {
  const ways = ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map((d) => { const c = daily(d); return c.kind === 'hill' && c.down; });
  for (let i = 1; i < ways.length; i++) expect(ways[i]).toBe(!ways[i - 1]);
});
it('is shorter than a random hill', () => {
  const longs = (from: number) => Array.from({ length: 80 }, (_, i) => planHill(from + 1 + i * 37)), a = longs(SHORT_HILLS), b = longs(0), mid = (v: { long: number }[]) => v.reduce((s, p) => s + p.long, 0) / v.length;
  console.log(`> daily ${Math.min(...a.map((p) => p.long))} to ${Math.max(...a.map((p) => p.long))} m, up ${Math.min(...a.map((p) => p.rise)).toFixed(0)} to ${Math.max(...a.map((p) => p.rise)).toFixed(0)} m; usual about ${mid(b).toFixed(0)} m`);
  expect(Math.max(...a.map((p) => p.long))).toBeLessThan(800); expect(mid(a) / mid(b)).toBeLessThan(0.75); expect(mid(a) / mid(b)).toBeGreaterThan(0.55);
});
it('can be swapped for another hill, a climb or Summit Drop', () => {
  expect(daily('2026-12-28', { kind: 'hill', way: 'up', seed: 7 })).toMatchObject({ seed: 7, down: false, course: 'daily-2026-12-28-7-up' });
  expect(daily('2026-12-28', { kind: 'race' }).course).toBe('summit-drop-1');
});
it('takes times a short downhill run can really have, and the server does too', () => {
  const { course, day } = daily('2026-12-28'), run = { name: 'Ann', time: 31.5, bike: 0, mode: 'v3', splits: [10, 20] };
  expect(readBoard({ day, course, top: [run] })!.top).toHaveLength(1); expect(readBoard({ day, course: 'summit-drop-1', top: [run] })!.top).toHaveLength(0);
  const r = new Races(join(mkdtempSync(join(tmpdir(), 'daily-')), 'races.json'), () => day);
  expect(r.submit('Ann', course, run)!.top[0].time).toBe(31.5); expect(r.submit('Ann', 'summit-drop-1', run)).toBeUndefined();
});
it('counts down to midnight', () => { expect(timeLeft(new Date(2026, 11, 28, 17, 48))).toBe('6 h 12 min'); expect(timeLeft(new Date(2026, 11, 28, 23, 30))).toBe('30 min'); });
