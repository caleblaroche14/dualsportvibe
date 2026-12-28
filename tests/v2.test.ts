import { describe, expect, it } from 'vitest';
import { neutralInput } from '../src/physics/rider';
import { BIKES } from '../src/physics/specs';
import type { World } from '../src/physics/world';
import { EasyBike } from '../src/v2/bike';
import { buildDemo, scatter } from '../src/world/demoTrack';
import { buildMountain } from '../src/world/mountain';
import { Terrain } from '../src/world/terrain';
import { fnWorld } from './helpers';

const DEG = 180 / Math.PI;
interface Keys { w?: number; s?: number; a?: number; d?: number; space?: number; up?: number; down?: number; c?: number }

/** A V2 bike worked by keys that are only ever up or down, with the game's own key ramps and gearbox. */
function sim(bike: number, w: World = fnWorld(() => 0, 4)) {
  const b = new EasyBike(BIKES[bike], w), i = neutralInput(), k: Keys = {};
  b.place(0, 0, 0);
  let cool = 0;
  const ramp = (v: number, t: number, r: number) => (v < t ? Math.min(t, v + r / 120) : Math.max(t, v - r / 120)), on = (v?: number) => v ?? 0;
  const tick = () => {
    i.throttle = ramp(i.throttle, on(k.w), k.w ? 2.8 : 9); i.frontBrake = ramp(i.frontBrake, on(k.s), k.s ? 3 : 9); i.rearBrake = ramp(i.rearBrake, on(k.space), 5);
    i.steer = ramp(i.steer, on(k.d) - on(k.a), 8); i.leanY = ramp(i.leanY, on(k.up) - on(k.down), 5); i.crouch = !!k.c;
    const r = b.drive.rpm;
    if ((cool -= 1 / 120) < 0 && !b.airborne && !b.crashed) {
      if (r > 4300 + i.throttle * (b.spec.engine.redline - 5000) && b.drive.shift(1, b.wheels[1].omega)) cool = 0.5;
      else if (r < 2700 + i.throttle * 1300 && b.drive.gear > 1 && b.drive.shift(-1, b.wheels[1].omega)) cool = 0.4;
    }
    b.step(1 / 120, i);
  };
  const run = (sec: number, keys: Keys, f?: () => void) => { for (const q of ['w', 's', 'a', 'd', 'space', 'up', 'down', 'c'] as const) k[q] = keys[q]; for (let n = 0; n < sec * 120; n++) { f?.(); tick(); } };
  return { b, i, k, run, tick };
}

describe.each([0, 1, 2])('V2, bike %i', (bike) => {
  it('stands still by itself, pulls away, stops, and backs up on the brake key', () => {
    const { b, run } = sim(bike);
    run(3, {}); expect(Math.hypot(b.pos.x - b.spec.com[0], b.pos.z)).toBeLessThan(0.05); expect(Math.abs(b.lean)).toBeLessThan(0.02);
    run(6, { w: 1 }); expect(b.speed).toBeGreaterThan(22); expect(b.pitch).toBeLessThan(0.3);
    run(9, { s: 1 }); expect(b.forwardSpeed).toBeLessThan(-0.8); expect(b.crashed).toBe('');
  });
  it('leans into a held key, swaps sides quickly, and stands up when let go', () => {
    const { b, run } = sim(bike);
    let gas = 0; while (b.speed < 16 && gas++ < 40) run(0.25, { w: 1 });
    run(0.12, { d: 1 }); run(0.15, {}); const tap = b.lean * DEG;
    run(1, {}); expect(tap).toBeGreaterThan(3); expect(tap).toBeLessThan(28);
    let nudge = 0; run(1, { d: 1 }, () => { nudge = Math.min(nudge, b.steer); });
    expect(nudge).toBeLessThan(-0.005); // bars flick left to go right
    expect(b.lean * DEG).toBeGreaterThan(36); expect(-b.omega.y).toBeGreaterThan(0.4);
    let t = 0, swapped = 0; run(1.4, { a: 1 }, () => { t += 1 / 120; if (!swapped && b.lean * DEG < -30) swapped = t; });
    expect(swapped).toBeGreaterThan(0.4); expect(swapped).toBeLessThan(1.1);
    run(1.2, {}); expect(Math.abs(b.lean * DEG)).toBeLessThan(2); expect(Math.abs(b.omega.y)).toBeLessThan(0.06); expect(b.crashed).toBe('');
  });
  it('holds a full-lean corner without the bars twitching', () => {
    const { b, run } = sim(bike);
    while (b.speed < 18) run(0.25, { w: 1 });
    const bars: number[] = [];
    run(1.5, { d: 1 }); run(2, { d: 1 }, () => bars.push(b.steer * DEG));
    let shake = 0; for (let n = 12; n < bars.length; n++) shake = Math.max(shake, Math.abs(bars[n] - bars[n - 12]));
    expect(shake).toBeLessThan(1.5);
  });
  it.each([4, 1, 0, 2, 6])('never falls over however the keys are mashed, ground %i', (surface) => {
    let s = bike * 100 + surface + 1; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
    const { b, run } = sim(bike, fnWorld((x, z) => 0.25 * Math.sin(x / 9) * Math.cos(z / 11), surface));
    for (let n = 0; n < 90; n++) {
      const r = rnd();
      run(0.1 + rnd() * 1.2, { w: +(rnd() < 0.65), s: +(rnd() < 0.2), a: +(r < 0.35), d: +(r > 0.65), space: +(rnd() < 0.15), down: +(rnd() < 0.15), up: +(rnd() < 0.1), c: +(rnd() < 0.1) });
      expect(`${b.crashed}${Number.isFinite(b.pos.y) ? '' : 'lost'}`).toBe('');
      expect(Math.abs(b.lean)).toBeLessThan(1);
    }
  });
  it('slides on the rear brake and gathers itself up', () => {
    const { b, run } = sim(bike, fnWorld(() => 0, 1));
    while (b.speed < 14) run(0.25, { w: 1 });
    let out = 0; const drift = () => Math.abs(Math.atan2(-b.vel.x * b.heading.z + b.vel.z * b.heading.x, b.forwardSpeed));
    run(0.9, { d: 1, space: 1 }, () => { out = Math.max(out, drift()); });
    expect(out * DEG).toBeGreaterThan(6);
    run(1.5, { w: 1 }); expect(drift() * DEG).toBeLessThan(5); expect(b.crashed).toBe('');
  });
  it('wheelies when sitting back on the gas, without looping', () => {
    const { b, run } = sim(bike);
    run(0.8, { w: 1 }); let high = 0; run(2.5, { w: 1, down: 1 }, () => { high = Math.max(high, b.pitch); });
    expect(high * DEG).toBeGreaterThan(8); expect(high * DEG).toBeLessThan(50); run(1.5, {}); expect(b.crashed).toBe('');
  });
  it('flies off a jump, lines itself up and lands', () => {
    const ramp = (x: number) => (x < 60 ? 0 : x < 72 ? 1.9 * ((x - 60) / 12) ** 1.5 : x < 73.5 ? 1.9 * (73.5 - x) / 1.5 : 0); // a steep but not sheer back side
    const { b, run } = sim(bike, fnWorld(ramp, 1));
    let air = 0; run(9, { w: 1 }, () => { air = Math.max(air, b.airTime); if (b.speed > 17) b.vel.multiplyScalar(0.995); });
    expect(air).toBeGreaterThan(0.4); expect(b.crashed).toBe(''); expect(b.pos.x).toBeGreaterThan(100);
  });
  it('still hurts to fall off a cliff', () => {
    const { b, run } = sim(bike, fnWorld((x) => (x < 40 ? 0 : -30), 1));
    run(12, { w: 1 }); expect(b.crashed).not.toBe(''); expect(b.ragdoll).toBeTruthy();
    b.place(0, 0, 0); run(1, {}); expect(b.crashed).toBe('');
  });
});

/** Follows a line the way a person on a keyboard does: looks ahead, taps full left or right, and is 0.15 s late. */
function lap(bike: number, t: Terrain, line: { x: number; z: number; tx: number; tz: number; grade?: number }[], from: number, top: number, lane: number, step: number, grip = 5) {
  const { b, k, tick } = sim(bike, t), n = line.length, s = line[from];
  b.place(s.x - s.tz * lane, s.z + s.tx * lane, Math.atan2(-s.tz, s.tx));
  let at = from, done = 0, off = 0, fast = 0, time = 0, wasted = 0;
  const late: Keys[] = [], ahead = (m: number) => line[(at + Math.round(m / step)) % n];
  while (done < n && time < 2600 && !b.crashed) {
    time += 1 / 120;
    for (let q = 0; q < 40; q++) { const a = line[(at + 1) % n]; if ((b.pos.x - a.x) * a.tx + (b.pos.z - a.z) * a.tz < 0) break; at = (at + 1) % n; done++; }
    const p = line[at], side = -(b.pos.x - p.x) * p.tz + (b.pos.z - p.z) * p.tx, v = Math.max(b.speed, 3);
    off = Math.max(off, Math.abs(side)); fast = Math.max(fast, v);
    if (Math.round(time * 120) % 6 === 0) {
      const g = ahead(5 + v * 0.75), dx = g.x - g.tz * lane - b.pos.x, dz = g.z + g.tx * lane - b.pos.z;
      const need = (2 * (-dx * b.heading.z + dz * b.heading.x)) / (dx * dx + dz * dz), now = Math.tan(b.brain.leanTarget) * 9.81 / (v * v), slack = 1.1 / (v * v) + 0.002;
      let bend = 0; for (let m = 0; m < v * v / 5 + 12; m += 4) { const a = ahead(m), c = ahead(m + 8); bend = Math.max(bend, Math.abs(a.tx * c.tz - a.tz * c.tx) / 8); }
      let crest = 0; for (let m = 0; m < v * 1.5 + 6; m += 4) crest = Math.max(crest, ((ahead(m).grade ?? 0) - (ahead(m + 8).grade ?? 0)) / 8);
      const pace = Math.max(0.5, Math.min(1, 1.3 - Math.abs(side - lane) * 0.3)) * Math.min(top, Math.sqrt(grip / Math.max(bend, 1e-3)), Math.sqrt(11 / Math.max(crest, 1e-3)));
      late.push({ d: +(need - now > slack && need > 0 || need > -slack && now < -slack * 2 && need > now), a: +(need - now < -slack && need < 0 || need < slack && now > slack * 2 && need < now), w: +(v < pace), s: +(v > pace + 1.5) });
      if (late.length > 3) { const o = late.shift()!; if (Math.sign(+o.d!) && need < -slack || Math.sign(+o.a!) && need > slack) wasted++; Object.assign(k, o, { a: o.d && o.a ? 0 : o.a, d: o.d && o.a ? 0 : o.d }); }
    }
    tick();
  }
  console.log(`> V2 bike ${bike}: ${done}/${n}, ${time.toFixed(0)} s, fastest ${fast.toFixed(0)} m/s, furthest from middle ${off.toFixed(1)} m ${b.crashed && `${b.crashed} at ${at}, ${b.speed.toFixed(0)} m/s`}`);
  return { crashed: b.crashed, done: done / n, off };
}
describe('V2 laps with on/off keys', () => {
  it.each([[0, 20], [1, 18], [2, 17]])('bike %i rides the mountain trail at up to %i m/s', (bike, top) => {
    const t = new Terrain(), m = buildMountain(t), r = lap(bike, t, m.line, 0, top, 0, 2, 2.6);
    expect(r.crashed).toBe(''); expect(r.done).toBeGreaterThanOrEqual(1); expect(r.off).toBeLessThan(6);
  }, 150000);
  it.each([[0, 11], [1, 11]])('bike %i laps the demo track, jumps and all, at up to %i m/s', (bike, top) => {
    const t = new Terrain(), d = buildDemo(t); t.setObstacles(scatter(t, d.line).trunks);
    const r = lap(bike, t, d.line, d.line.findIndex((p) => p.x === d.start.x && p.z === d.start.z), top, 0, 0.4);
    expect(r.crashed).toBe(''); expect(r.done).toBeGreaterThanOrEqual(1);
  }, 60000);
});
