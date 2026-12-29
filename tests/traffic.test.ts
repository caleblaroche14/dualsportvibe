import { expect, test } from 'vitest';
import { Traffic, type Target } from '../src/traffic/traffic';
import { Straight, ThereAndBack } from '../src/traffic/route';
import { BlendBike } from '../src/v3/bike';
import { neutralInput } from '../src/physics/rider';
import { BIKES } from '../src/physics/specs';
import { fnWorld } from './helpers';

const seeded = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const DT = 1 / 120;
const line = new Float32Array(600); for (let i = 0; i < 300; i++) { line[i * 2] = i * 3; line[i * 2 + 1] = 60 * Math.sin(i / 25); }
const run = (t: Traffic, sec: number, targets: () => Target[], each?: () => void) => { for (let i = 0; i < sec * 120; i++) { t.step(DT, targets()); t.advance(DT); each?.(); } };
/** Closest any two cars come: how much air is left between them, along or across. */
const tightest = (t: Traffic) => { let g = 99; for (const a of t.cars) for (const b of t.cars) if (a !== b && a.live && b.live) { const m = a.mover, o = b.mover, dx = o.x - m.x, dz = o.z - m.z; g = Math.min(g, Math.max(Math.abs(dx * m.tx + dz * m.tz) - (a.kind.long + b.kind.long) / 2, Math.abs(dz * m.tx - dx * m.tz) - m.half - o.half)); } return g; };
const endless = (n = 12) => new Traffic([new Straight(1, 4), new Straight(-1, 4)], 26, n, () => 0, seeded(3));

test('the there-and-back route closes, keeps right and slows to turn round', () => {
  const r = new ThereAndBack(line, 3.6), a = { x: 0, z: 0, tx: 0, tz: 0 }, b = { ...a };
  for (let s = 0; s < r.length; s++) { r.at(s, a); r.at(s + 1, b); expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(1.2); expect(a.tx * b.tx + a.tz * b.tz).toBeGreaterThan(0.9); }
  const f = r.find(line[300], line[301]); expect(f.length).toBe(2); for (const q of f) expect(q.lat).toBeCloseTo(-1.8, 0);
  let least = 99; for (let s = 0; s < r.length; s++) least = Math.min(least, r.limit(s)); expect(least).toBeLessThan(4); expect(least).toBeGreaterThan(2);
});
test('cars never touch each other, on either kind of road, busy', () => {
  for (const [t, me] of [[endless(16), { x: 0, z: 400, vx: 0, vz: 0, r: 0.4 }], [new Traffic([new ThereAndBack(line, 3.6)], 15, 16, () => 0, seeded(9)), { x: 400, z: 300, vx: 0, vz: 0, r: 0.4 }]] as [Traffic, Target][]) {
    t.fill(1, me.x, me.z); let g = 99, far = 0; run(t, 150, () => [me], () => { g = Math.min(g, tightest(t)); }); for (const c of t.cars) far += c.rolled;
    expect(g).toBeGreaterThan(0.2); expect(far / t.cars.length).toBeGreaterThan(700);
  }
});
test('drivers stop for a rider lying in the lane, then go round', () => {
  const t = endless(8), me = { x: 0, z: 2, vx: 0, vz: 0, r: 0.6 }; t.fill(1, 0, 2); t.clear(0, 2, 90);
  let near = 99, passed = 0; const was = new Map(t.cars.map((c) => [c, c.s]));
  run(t, 90, () => [me], () => { for (const c of t.cars) if (c.route === t.cars[0].route) { const m = c.mover, a = Math.abs((me.x - m.x) * m.tx + (me.z - m.z) * m.tz) - c.kind.long / 2, b = Math.abs((me.z - m.z) * m.tx - (me.x - m.x) * m.tz) - m.half; near = Math.min(near, Math.max(a, b)); if (was.get(c)! < 0 && c.s >= 0 && c.s < 50) passed++; was.set(c, c.s); } });
  expect(near).toBeGreaterThan(0.5); expect(passed).toBeGreaterThan(1);
});
test('faster cars pass a slow bike without touching it', () => {
  const t = endless(6); let x = 0, near = 99, passed = 0; const was = new Map<object, number>(); t.fill(1, 0, 2); t.clear(0, 2, 60);
  run(t, 120, () => [{ x, z: 2.2, vx: 11, vz: 0, r: 0.4 }], () => { x += 11 * DT; for (const c of t.cars) if (c.route === t.cars[0].route) { const m = c.mover, d = m.x - x; near = Math.min(near, Math.max(Math.abs(d) - c.kind.long / 2 - 1, Math.abs(2.2 - m.z) - m.half - 0.4)); if ((was.get(c) ?? 0) < 0 && d >= 0 && d < 50) passed++; was.set(c, d); } });
  expect(near).toBeGreaterThan(0.3); expect(passed).toBeGreaterThan(1);
});
test('hitting a car throws you off, a head-on hurts more than running into one going your way', () => {
  for (const Bike of [BlendBike]) {
    const crash = (their: number, mine: number, z = 0) => {
      const t = endless(1), w = fnWorld(() => 0, 4); t.fill(1, 0, 400); const c = t.cars[0], m = c.mover; t.cars = [c]; t.movers = [m]; w.traffic = t;
      const b = new Bike(BIKES[0], w), inp = neutralInput(); b.place(0, z, 0); inp.clutch = 1;
      m.x = 12; m.z = 0; m.tx = Math.sign(their) || 1; m.vx = their; m.vz = 0;
      b.vel.set(mine, 0, 0); b.rider.vel.set(mine, 0, 0); b.wheels[0].omega = mine / b.spec.front.radius; b.wheels[1].omega = mine / b.spec.rear.radius;
      for (let i = 0; i < 480; i++) b.step(DT, inp);
      for (const v of [b.pos, b.vel, b.rider.pos]) expect(Number.isFinite(v.x + v.y + v.z)).toBe(true);
      return { why: b.crashed, worst: b.ragdoll?.log.injuries.length ?? 0, push: Math.abs(m.px), high: b.pos.y, fast: b.vel.length() };
    };
    const head = crash(-20, 15), chase = crash(8, 18), still = crash(0, 15), struck = crash(-20, 0), tap = crash(0, 2.5);
    expect(head.why).toMatch(/^Hit (by )?a (car|truck)$/); expect(chase.why).toMatch(/^Hit a /); expect(still.why).toMatch(/^Hit a /); expect(struck.why).toMatch(/^Hit by a /);
    expect(tap.why).not.toMatch(/^Hit/); expect(head.push).toBeGreaterThan(chase.push);
    expect(head.high).toBeLessThan(6); expect(head.fast).toBeLessThan(40);
  }
}, 60000);
