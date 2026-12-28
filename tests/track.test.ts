import { expect, it } from 'vitest';
import { approach } from '../src/physics/math';
import { buildDemo, scatter } from '../src/world/demoTrack';
import { Terrain } from '../src/world/terrain';
import { countersteer, rig } from './helpers';

const t = new Terrain();
const demo = buildDemo(t);
t.setObstacles(scatter(t, demo.line).trunks);

/** A plain pure-pursuit rider using the same inputs a player has. */
function lap(bike: number, vmax: number, help = false) {
  const { b, inp: i } = rig(bike, t);
  if (help) Object.assign(b.assists, { brakes: true, throttle: true, air: 1, balance: true });
  const line = demo.line, N = line.length, s = demo.start;
  b.place(s.x, s.z, s.yaw);
  let bars = 0, idx = line.findIndex((p) => p.x === s.x && p.z === s.z), done = 0, sec = 0, air = 0;
  while (done < N && sec < 240 && !b.crashed) {
    sec += 1 / 120;
    for (let q = 0; q < 30; q++) {
      const a = line[idx % N], c = line[(idx + 1) % N];
      if (Math.hypot(c.x - b.pos.x, c.z - b.pos.z) >= Math.hypot(a.x - b.pos.x, a.z - b.pos.z)) break;
      idx++; done++;
    }
    const v = Math.max(b.forwardSpeed, 2), la = line[(idx + Math.round((3 + v * 0.75) / 0.4)) % N];
    const dx = la.x - b.pos.x, dz = la.z - b.pos.z, hd = Math.atan2(b.vel.z, b.vel.x);
    const side = -dx * Math.sin(hd) + dz * Math.cos(hd);
    i.steer = Math.max(-1, Math.min(1, Math.atan((v * v * 2 * side) / (dx * dx + dz * dz) / 9.81) / 0.62));
    let corner = false;
    for (let q = 0; q < (v * v) / 9 + 12; q += 4) if (line[(idx + q) % N].bank) corner = true;
    const want = corner ? Math.min(vmax, 9.5) : vmax;
    const gas = b.airborne ? 0 : Math.max(0, Math.min(1, 0.15 + (want - v) * 0.3));
    i.throttle = help ? gas : approach(i.throttle, gas, (gas > i.throttle ? 2.8 : 9) / 120); // same ramp as the keyboard
    i.frontBrake = i.rearBrake = v > want + 1 && !b.airborne ? 0.35 : 0;
    if (!help) {
      if (b.airborne) i.steer = 0; // straight bars for the landing
      i.leanY = b.airborne ? Math.max(-1, Math.min(1, (b.pitch - Math.atan2(b.vel.y, v) * 0.7) * 2.5)) : 0; // level out with body weight
      // Sport leaves pitch to the player: gas lifts the nose in the air, rear brake drops it, and you roll off when the front floats.
      const nose = b.pitch - Math.atan2(b.vel.y, v) * 0.7;
      if (b.airborne && nose > 0.12) i.rearBrake = 1;
      if (b.airborne && nose < -0.12) i.throttle = 0.6;
      if (!b.airborne && b.wheels[0].load < 50 && b.pitchRate > 0.3) i.throttle = Math.min(i.throttle, 0.15);
    }
    i.standing = true;
    if (b.drive.rpm > 7500) b.drive.shift(1, b.wheels[1].omega);
    if (b.drive.rpm < 3000 && b.drive.gear > 1) b.drive.shift(-1, b.wheels[1].omega);
    // Sport: the steer value so far is the lean this rider wants; getting it is down to the bars.
    if (!help) i.steer = approach(bars, b.airborne ? 0 : countersteer(b, i.steer * 0.62), 20 / 120), bars = i.steer;
    b.step(1 / 120, i);
    air = Math.max(air, b.airTime);
  }
  return { crashed: b.crashed && `${b.crashed} at ${(done * 0.4).toFixed(0)} m`, done: done / N, air };
}

it.each([[0, 6], [0, 8], [1, 6], [1, 8]])('bike %i laps the demo track, countersteering by hand, at %i m/s', (bike, v) => {
  const r = lap(bike, v);
  expect(r.crashed).toBe('');
  expect(r.done).toBeGreaterThanOrEqual(1);
}, 30000);

it.each([[0, 9], [1, 9]])('with rider help on, bike %i laps at %i m/s', (bike, v) => {
  const r = lap(bike, v, true);
  expect(r.crashed).toBe('');
  expect(r.done).toBeGreaterThanOrEqual(1);
  expect(r.air).toBeGreaterThan(0.4);
}, 30000);

it('brush edits are what the bike rides on', () => {
  const g = new Terrain(64, 0.5);
  g.brush('raise', 0, 0, 5, 2);
  expect(g.heightAt(0, 0)).toBeCloseTo(2, 1);
  expect(g.heightAt(10, 10)).toBe(0);
  g.brush('flatten', 0, 0, 8, 1, { target: 0 });
  expect(g.heightAt(0, 0)).toBeCloseTo(0, 1);
});
