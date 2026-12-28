import { expect, test } from 'vitest';
import { Weather, type Sky } from '../src/graphics/weather';
import { laneFinder } from '../src/world/lanes';

const run = (w: Weather, s: number, each?: () => void) => { for (let t = 0; t < s; t += 0.05) { w.update(0.05); each?.(); } };
const seeded = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

test('left alone, the weather moves through every kind and never jumps', () => {
  const w = new Weather(seeded(5)), seen = new Set<Sky>(); let was = { ...w.now }, jump = 0;
  run(w, 4 * 3600, () => { seen.add(w.sky); jump = Math.max(jump, Math.abs(w.now.cloud - was.cloud), Math.abs(w.now.fog - was.fog)); was = { ...w.now }; });
  expect([...seen].sort()).toEqual(['clear', 'cloudy', 'fog', 'rain', 'storm']);
  expect(jump).toBeLessThan(0.01);
});
test('a picked sky arrives within seconds and stays', () => {
  const w = new Weather(seeded(5)); w.pick('rain'); run(w, 10);
  expect(w.now.rain).toBeGreaterThan(0.35); run(w, 1800); expect(w.sky).toBe('rain');
});
test('ground gets wet in rain and takes minutes to dry', () => {
  const w = new Weather(seeded(5)); w.pick('storm'); run(w, 60); expect(w.wet).toBeGreaterThan(0.8);
  w.pick('clear'); run(w, 30); expect(w.now.rain).toBeLessThan(0.01); expect(w.wet).toBeGreaterThan(0.5); run(w, 200); expect(w.wet).toBe(0);
});
test('lightning only comes with storms', () => {
  const w = new Weather(seeded(5)); let n = 0; w.onStrike = () => n++;
  w.pick('rain'); run(w, 300); expect(n).toBe(0); w.pick('storm'); run(w, 300); expect(n).toBeGreaterThan(10);
});
test('finds how far across a dirt road a spot is, and ignores tarmac', () => {
  const f = laneFinder([{ line: [0, 0, 100, 0], half: 2, surface: 1 }, { line: [0, 50, 100, 50], half: 3, surface: 4 }]), o = [0, 0, 0];
  expect(f(40, 1.5, o)).toBe(true); expect(o).toEqual([1.5, 2, 1]);
  f(40, -1.5, o); expect(o[0]).toBe(-1.5);
  expect(f(40, 20, o)).toBe(false); expect(f(40, 50, o)).toBe(false);
});
