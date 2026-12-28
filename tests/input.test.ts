import { expect, it } from 'vitest';
import { Notches } from '../src/input/notches';

const press = (n: Notches, sec: number, l: boolean, r: boolean) => { for (let i = 0; i < Math.round(sec * 60); i++) n.update(1 / 60, l, r); n.update(1 / 60, false, false); };

it('a tap leans one step and stays, taps add up', () => {
  const n = new Notches();
  press(n, 0.1, false, true); expect(n.value).toBeCloseTo(0.2);
  press(n, 1, false, false); expect(n.value).toBeCloseTo(0.2);
  press(n, 0.1, false, true); expect(n.value).toBeCloseTo(0.4);
  press(n, 0.1, true, false); expect(n.value).toBeCloseTo(0.2);
});
it('a hold goes all the way over, and letting go sits back up', () => {
  const n = new Notches(), hold = (sec: number, l: boolean, r: boolean) => { for (let i = 0; i < sec * 60; i++) n.update(1 / 60, l, r); };
  hold(0.5, true, false); expect(n.value).toBe(-1);
  hold(0.1, false, false); expect(n.value).toBe(0);
});
it('swapping keys goes straight across to the other side without stopping', () => {
  const n = new Notches(), hold = (sec: number, l: boolean, r: boolean) => { for (let i = 0; i < sec * 60; i++) n.update(1 / 60, l, r); };
  hold(0.5, true, false); hold(0.75, false, true); expect(n.value).toBe(1);
  hold(0.75, true, false); expect(n.value).toBe(-1);
});
it('holding away from a tapped lean crosses the middle too', () => {
  const n = new Notches();
  for (let i = 0; i < 3; i++) press(n, 0.1, false, true);
  expect(n.value).toBeCloseTo(0.6);
  for (let i = 0; i < 45; i++) n.update(1 / 60, true, false);
  expect(n.value).toBe(-1);
});
it('both keys recentre', () => {
  const n = new Notches();
  press(n, 0.1, true, false); press(n, 0.1, true, true); expect(n.value).toBe(0);
});
