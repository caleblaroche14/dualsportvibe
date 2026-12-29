import { describe, expect, it } from 'vitest';
import { Motorcycle } from '../src/physics/motorcycle';
import { neutralInput } from '../src/physics/rider';
import { BIKES } from '../src/physics/specs';
import { BlendBike } from '../src/v3/bike';
import { countersteer, fnWorld } from './helpers';

const MODES = [['main physics', BlendBike]] as const;
function rolling(B: typeof Motorcycle, bike: number, v: number, gear: number) {
  const b = new B(BIKES[bike], fnWorld(() => 0, 4)), i = neutralInput(), manual = B === Motorcycle; b.place(0, 0, 0);
  b.vel.set(v, 0, 0); b.rider.vel.set(v, 0, 0); if ('vc' in b) (b as unknown as { vc: { set(x: number, y: number, z: number): void } }).vc.set(v, 0, 0);
  for (const w of b.wheels) w.omega = v / w.spec.radius;
  b.drive.gear = gear; if (gear) b.drive.omega = b.wheels[1].omega * b.drive.ratio(gear);
  const run = (sec: number, f?: () => void) => { for (let q = 0; q < sec * 120; q++) { if (manual) i.steer = countersteer(b, 0); b.step(1 / 120, i); f?.(); } };
  /** Slowing over the next second, in g. */
  const slowing = () => { run(0.4); const a = b.forwardSpeed; run(1); return (a - b.forwardSpeed) / 9.81; };
  return { b, i, run, slowing };
}
describe.each(MODES)('%s', (_n, B) => {
  it.each([0, 1, 2])('bike %i: shutting the gas slows it, harder in a lower gear, and hardly at all with the clutch in', (k) => {
    const by = [2, 4].map((g) => rolling(B, k, 14, g).slowing()), free = rolling(B, k, 14, 2); free.i.clutch = 1;
    const coast = free.slowing();
    expect(by[0]).toBeGreaterThan(by[1] * 1.3); expect(by[1]).toBeGreaterThan(coast * 1.5);
    expect(by[0]).toBeGreaterThan(0.15); expect(by[0]).toBeLessThan(0.5); expect(coast).toBeLessThan(0.07);
  });
  it.each([0, 1, 2])('bike %i: pulls away and holds a steady speed without the chain snatching', (k) => {
    const { b, i, run } = rolling(B, k, 0, 1); i.throttle = 0.35; i.leanY = 0.6; run(2.5);
    expect(b.crashed).toBe(''); expect(b.forwardSpeed).toBeGreaterThan(3);
    const c = rolling(B, k, 14, 3); let lo = 1e9, hi = 0;
    c.run(3, () => { c.i.throttle = Math.max(0, Math.min(1, 0.12 + (14 - c.b.forwardSpeed) * 0.2)); });
    c.run(1, () => { c.i.throttle = Math.max(0, Math.min(1, 0.12 + (14 - c.b.forwardSpeed) * 0.2)); lo = Math.min(lo, c.b.drive.rpm); hi = Math.max(hi, c.b.drive.rpm); });
    expect(hi - lo).toBeLessThan(250);
  });
});
it.each([0, 1, 2])('bike %i idles at its idle speed in neutral', (k) => { const { b, run } = rolling(BlendBike, k, 0, 0); run(4); expect(Math.abs(b.drive.rpm - BIKES[k].engine.idle)).toBeLessThan(150); });
it('a careless downshift drags the rear tyre; blipping the gas does not', () => {
  const worst = (gas: number) => { const { b, i, run } = rolling(BlendBike, 0, 13, 3); run(0.3); let s = 0; b.drive.shift(-1, b.wheels[1].omega); run(0.15, () => { i.throttle = gas; }); i.throttle = 0; run(0.5, () => { s = Math.min(s, b.wheels[1].slipX); }); return s; };
  expect(worst(0)).toBeLessThan(worst(0.6) * 1.3);
});
it.each([0, 1])('bike %i: first gear with the gas shut holds you to a crawl down a steep hill, second lets you run faster', (k) => {
  const down = (gear: number) => { const b = new BlendBike(BIKES[k], fnWorld((x) => -x * 0.3, 4)), i = neutralInput(); b.place(0, 0, 0); i.leanY = -0.6; b.drive.gear = gear; b.vel.set(4, -1.2, 0); b.rider.vel.copy(b.vel); if ('vc' in b) (b as unknown as { vc: { copy(v: unknown): void } }).vc.copy(b.vel); for (const w of b.wheels) w.omega = 4 / w.spec.radius; b.drive.omega = b.wheels[1].omega * b.drive.ratio(gear); for (let q = 0; q < 120 * 8; q++) b.step(1 / 120, i); return b.forwardSpeed * 2.237; };
  expect(down(1)).toBeLessThan(11); expect(down(2)).toBeGreaterThan(down(1) * 1.3);
});
it.each([0, 1])('bike %i: on a dirt hill too steep for plain grip the tyre digs in, so first gear still holds it well under its rev limit', (k) => {
  const b = new BlendBike(BIKES[k], fnWorld((x) => -x * 0.6, 1)), i = neutralInput(); b.place(0, 0, 0); b.drive.gear = 1; b.vel.set(4, -2.4, 0); b.rider.vel.copy(b.vel); for (const w of b.wheels) w.omega = 4 / w.spec.radius; b.drive.omega = b.wheels[1].omega * b.drive.ratio(1);
  for (let q = 0; q < 120 * 20; q++) b.step(1 / 120, i);
  expect(b.crashed).toBe(''); expect(b.forwardSpeed * 2.237).toBeLessThan(32); expect(b.drive.rpm).toBeGreaterThan(3500); expect(b.drive.rpm).toBeLessThan(b.drive.spec.redline);
});
