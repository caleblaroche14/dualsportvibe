import { describe, expect, it } from 'vitest';
import { neutralInput } from '../src/physics/rider';
import { BIKES } from '../src/physics/specs';
import { BlendBike } from '../src/v3/bike';
import { fnWorld } from './helpers';

const DEG = 180 / Math.PI;
interface Keys { w?: number; s?: number; d?: number; space?: number; body?: number; back?: number }
/** A V3 bike worked by keys, with the game's own key ramps and gearbox. */
function sim(bike: number, w = fnWorld(() => 0, 4)) {
  const b = new BlendBike(BIKES[bike], w), i = neutralInput(); b.place(0, 0, 0); let cool = 0;
  const ramp = (v: number, t = 0, r: number) => (v < t ? Math.min(t, v + r / 120) : Math.max(t, v - r / 120));
  const run = (sec: number, k: Keys, f?: () => void) => { for (let n = 0; n < sec * 120; n++) {
    i.throttle = ramp(i.throttle, k.w, k.w ? 2.8 : 9); i.frontBrake = ramp(i.frontBrake, k.s, 3); i.rearBrake = ramp(i.rearBrake, k.space, 5); i.steer = ramp(i.steer, k.d, 8); i.leanX = ramp(i.leanX, k.body, 5); i.leanY = ramp(i.leanY, k.back && -k.back, 5);
    const r = b.drive.rpm;
    if ((cool -= 1 / 120) < 0 && !b.airborne && !b.crashed) { if (r > 4300 + i.throttle * (b.spec.engine.redline - 5000) && b.drive.shift(1, b.wheels[1].omega)) cool = 0.5; else if (r < 2700 + i.throttle * 1300 && b.drive.gear > 1 && b.drive.shift(-1, b.wheels[1].omega)) cool = 0.4; }
    b.step(1 / 120, i); f?.();
  } };
  const go = (v: number) => { for (let n = 0; b.speed < v && n < 120; n++) run(0.1, { w: 0.45 }); };
  return { b, run, go };
}

describe.each([0, 1, 2])('V3, bike %i', (bike) => {
  it('stands, brakes to a stop and backs up', () => {
    const { b, run, go } = sim(bike); run(2, {}); expect(Math.abs(b.lean)).toBeLessThan(0.02);
    go(18); run(8, { s: 1 }); expect(b.forwardSpeed).toBeLessThan(-0.8); expect(b.crashed).toBe('');
  });
  it.each([4, 1])('leans into a held key, swaps sides and stands back up, ground %i', (ground) => {
    const { b, run, go } = sim(bike, fnWorld(() => 0, ground)); go(14);
    run(1.2, { d: 1, w: 0.2 }); expect(b.lean * DEG).toBeGreaterThan(28); expect(-b.omega.y).toBeGreaterThan(0.3);
    run(1.2, { d: -1, w: 0.2 }); expect(b.lean * DEG).toBeLessThan(-28);
    run(1.5, {}); expect(Math.abs(b.lean * DEG)).toBeLessThan(2); expect(b.crashed).toBe('');
  });
  it('turns gently on body weight alone', () => { const { b, run, go } = sim(bike); go(14); run(2, { body: 1 }); expect(b.lean * DEG).toBeGreaterThan(8); expect(-b.omega.y).toBeGreaterThan(0.1); expect(b.crashed).toBe(''); });
  it('lowsides if you stay on the gas and hang off it', () => { const { b, run, go } = sim(bike); go(14); run(1, { d: 1 }); run(4, { d: 1, body: 1, w: 1 }); expect(b.crashed).toBe('Lowside'); });
  it('rides rolling, bumpy ground on part throttle', () => {
    const { b, run } = sim(bike, fnWorld((x, z) => 0.25 * Math.sin(x / 9) * Math.cos(z / 11) + 0.03 * Math.sin(x * 1.3), bike === 2 ? 4 : 1)); // the road bike's tyres can't hold this on dirt
    for (let n = 0; n < 12; n++) run(1.2, { w: b.speed < 14 ? 0.45 : 0, d: [0, 0.7, 0, -0.7][n % 4] }); expect(b.crashed).toBe('');
  });
  it('flies off a jump and lands', () => {
    const { b, run } = sim(bike, fnWorld((x) => (x < 60 ? 0 : x < 72 ? 1.9 * ((x - 60) / 12) ** 1.5 : x < 84 ? 1.9 * (84 - x) / 12 : 0), 1));
    let air = 0; run(11, { w: 0.45 }, () => { air = Math.max(air, b.airTime); if (b.speed > 14) b.vel.multiplyScalar(0.99); });
    expect(air).toBeGreaterThan(0.3); expect(b.crashed).toBe(''); expect(b.pos.x).toBeGreaterThan(95);
  });
});
it('loops out when you sit too far back on the gas', () => { for (const bike of [0, 1, 2]) { const { b, run } = sim(bike); run(4, { w: 1, back: 1 }); expect(b.crashed).toBe('Looped out'); } });
it.each([16, 18, 20, 24])('from %i m/s: highsides when a tyre that slid for a moment bites again on the gas, lowsides when it slid too far', (v) => {
  const slide = (hold: number) => { const { b, run, go } = sim(2); go(v); run(1, { d: 1 }); run(hold, { d: 1, space: 1 }); run(2, { w: 1 }); return b.crashed; };
  expect(slide(0.2)).toBe('Highside'); expect(slide(0.6)).toBe('Lowside');
});
it.each([0, 1, 2])('bike %i: the one brake works both wheels, and stops far shorter than skidding the back', (k) => {
  const stop = (keys: Keys) => { const { b, run, go } = sim(k); go(16); const x = b.pos.x; let front = 0, rear = 0; run(1.5, keys, () => { front -= b.wheels[0].fx; rear -= b.wheels[1].fx; }); expect(b.crashed).toBe(''); return { far: b.pos.x - x, front, rear, v: b.forwardSpeed }; };
  const s = stop({ s: 1 }), space = stop({ space: 1 }); expect(s.front).toBeGreaterThan(0); expect(s.rear).toBeGreaterThan(s.front * 0.08); expect(s.v).toBeLessThan(space.v - 3);
});
