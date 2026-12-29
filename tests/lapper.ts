import { approach } from '../src/physics/math';
import { DEEP, POOL } from '../src/world/mire';
import type { Mountain } from '../src/world/mountain';
import type { Terrain } from '../src/world/terrain';
import { rig } from './helpers';

/** Rides the trail and the right-hand lane of the road, slowing for corners, fords and crests, with only the player's controls. */
export function lap(t: Terrain, w: Mountain, bike: number, top: number) {
  const { line, fords } = w, n = line.length, ponds: number[] = [];
  if (w.pools) for (let o = 0; o < w.pools.length; o += POOL) if (w.pools[o + 7] > DEEP) line.forEach((p, i) => { if (Math.hypot(p.x - w.pools![o], p.z - w.pools![o + 1]) < w.pools![o + 4] + 3) ponds.push(i); });
  const { b, run } = rig(bike, t);
  b.place(w.start.x, w.start.z, w.start.yaw);
  let at = 0, bars = 0, lean = 0, cool = 0, done = 0, moved = 0, off = 0, fast = 0;
  const log: string[] = [];
  const lane = (p: { paved: boolean }) => (p.paved ? 1.8 : 0);
  const pace = line.map((p, i) => {
    let k = 0; for (let q = 0; q < 6; q++) { const a = line[(i + q) % n], c = line[(i + q + 3) % n]; k = Math.max(k, Math.abs(a.tx * c.tz - a.tz * c.tx) / 6); }
    let crest = 1e-3; for (let q = -2; q < 3; q++) crest = Math.max(crest, (line[(i + q + n) % n].grade - line[(i + q + 4 + n) % n].grade) / 8);
    return Math.min(top, Math.sqrt((p.paved ? 4.2 : bike === 2 ? 2.2 : 3) / Math.max(k, 1e-3)), Math.sqrt(7 / crest), fords.some((f) => Math.min(Math.abs(f - i), n - Math.abs(f - i)) < 10) ? 10 : 99, w.pools && !p.paved ? 9 : 99, ponds.includes(i) ? 5 : 99);
  });
  for (let i = n * 2 - 1; i >= 0; i--) pace[i % n] = Math.min(pace[i % n], Math.sqrt(pace[(i + 1) % n] ** 2 + 2 * 1.4 * 2));
  for (let s = 0; s < 3000 && done < n && !b.crashed && s - moved < 15; s += 0.25) { const was = done; run(0.25, (_, i, m) => {
    for (;;) { const a = line[(at + 1) % n]; if ((m.pos.x - a.x) * a.tx + (m.pos.z - a.z) * a.tz < 0) break; at = (at + 1) % n; done++; }
    const p = line[at], side = -(m.pos.x - p.x) * p.tz + (m.pos.z - p.z) * p.tx;
    off = Math.max(off, Math.abs(side) - p.half); fast = Math.max(fast, m.speed);
    const red = m.drive.spec.redline;
    if ((cool -= 1 / 120) < 0) {
      if (m.drive.rpm > red * 0.62 && m.drive.shift(1, m.wheels[1].omega)) cool = 0.7;
      else if (m.drive.rpm < red * 0.27 && m.drive.gear > 1 && m.drive.shift(-1, m.wheels[1].omega)) cool = 0.7;
    }
    const v = Math.max(4, pace[at] * Math.max(0.5, Math.min(1, 1.3 - Math.abs(side - lane(p)) * 0.3))), e = v - m.forwardSpeed;
    i.throttle = Math.min(bike === 2 ? 0.3 : 1, Math.max(0, (bike === 2 ? 0.08 : 0.2) + p.grade * 3 + e * (bike === 2 ? 0.08 : 0.25)));
    if (w.pools) { const hx = m.heading.x * 0.7, hz = m.heading.z * 0.7, up = m.pitch - Math.atan((t.heightAt(m.pos.x + hx, m.pos.z + hz) - t.heightAt(m.pos.x - hx, m.pos.z - hz)) / 1.4); i.throttle *= Math.max(0, Math.min(1, 1 - (up - 0.1) * 4)); } // roll off when the front comes up
    const slow = Math.max(0, -e - 0.3); i.frontBrake = Math.min(0.32, slow * 0.2) * (Math.abs(m.lean) < 0.25 ? 1 : 0.4); i.rearBrake = Math.min(0.35, slow * 0.25);
    // Look up the trail and lean for the curve that gets there.
    const u = line[(at + Math.round((4.5 + m.speed * 1.05) / 2)) % n], dx = u.x - u.tz * lane(u) - m.pos.x, dz = u.z + u.tx * lane(u) - m.pos.z;
    const need = (2 * (-dx * m.heading.z + dz * m.heading.x)) / (dx * dx + dz * dz);
    lean = approach(lean, Math.max(-0.55, Math.min(0.55, Math.atan((m.speed ** 2 * need) / 9.81))), 2.2 / 120);
    i.steer = bars = approach(bars, Math.max(-1, Math.min(1, lean / 0.7 + (lean - m.lean) * 0.8)), 8 / 120);
  }); if (done > was) moved = s; }
  if (!b.crashed && done < n) log.push(`stuck at ${at} (${w.where(b.pos.x, b.pos.z)}) pitch ${b.pitch.toFixed(2)} pond ${ponds.includes(at)}`);
  if (b.crashed) log.push(`crashed "${b.crashed}" at ${at} (${w.where(b.pos.x, b.pos.z)}, near ford ${fords.some((f) => Math.abs(f - at) < 15)}) ${b.speed.toFixed(0)} m/s`);
  console.log(`> lap bike ${bike} top ${top}: ${done}/${n} samples, furthest from the middle ${off.toFixed(1)} m, fastest ${fast.toFixed(1)} m/s ${log}`);
  return { done, crashed: b.crashed, off };
}
