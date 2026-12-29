import { expect, it } from 'vitest';
import { Euler, Quaternion, Vector3 } from 'three';
import { clear, Ears } from '../src/audio/space';
import { listen } from '../src/audio/nature';

// The camera looks down its own -z. Turned a quarter turn right, it looks along +x.
const facing = (turn: number) => new Quaternion().setFromEuler(new Euler(0, turn, 0));

it('hears things on the side they are on, whichever way the head faces', () => {
  const e = new Ears(), o = new Vector3(); e.set(new Vector3(100, 5, 50), facing(-Math.PI / 2));
  expect(e.local(110, 5, 50, o).z).toBeCloseTo(-10); // ahead
  expect(e.local(90, 5, 50, o).z).toBeCloseTo(10); // behind
  expect(e.local(100, 5, 60, o).x).toBeCloseTo(10); // right
  expect(e.local(100, 15, 50, o).y).toBeCloseTo(10); // above
  e.set(new Vector3(100, 5, 50), facing(Math.PI / 2)); // turn round
  expect(e.local(110, 5, 50, o).z).toBeCloseTo(10); expect(e.local(100, 5, 60, o).x).toBeCloseTo(-10);
});

it('pitches up as something comes and down as it goes, and not when it keeps pace', () => {
  const e = new Ears(); e.set(new Vector3(), facing(0)); e.vel.set(0, 0, -20);
  expect(e.shift(0, 0, -50, 0, 0, 20)).toBeGreaterThan(1.1); expect(e.shift(0, 0, 50, 0, 0, 20)).toBeLessThan(0.92);
  expect(e.shift(5, 0, -30, 0, 0, -20)).toBeCloseTo(1);
});

it('dulls sounds that are far off or behind, more so on speakers', () => {
  for (const on of ['headphones', 'speakers'] as const) { expect(clear(200, 0, on)).toBeLessThan(clear(5, 0, on)); expect(clear(5, 1, on)).toBeLessThan(clear(5, 0, on)); }
  expect(clear(5, 1, 'speakers')).toBeLessThan(clear(5, 1, 'headphones'));
});

it('places a stream at its nearest point, between the marks along it too', () => {
  const s = { x: [0, 40, 80], z: [0, 0, 0], bed: [10, 8, 6], wide: [1, 1, 1] }, a = listen([s], 500, 1000, 20, 12, 9);
  expect(a.streamAt[0]).toBeCloseTo(20); expect(a.streamAt[1]).toBeCloseTo(9); expect(a.streamAt[2]).toBeCloseTo(0); expect(a.stream).toBeGreaterThan(0.3);
  expect(a.lakeAt).toEqual([20, 0, 500]);
});
