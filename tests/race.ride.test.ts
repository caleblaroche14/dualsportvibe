import { describe, expect, it } from 'vitest';
import { planCourse, type Course } from '../src/race/course';
import { RaceRun } from '../src/race/run';
import { neutralInput } from '../src/physics/rider';
import { BIKES } from '../src/physics/specs';
import { BlendBike } from '../src/v3/bike';
import { buildMountain } from '../src/world/mountain';
import { Terrain } from '../src/world/terrain';

const t = new Terrain(), m = buildMountain(t), c: Course = planCourse(t); c.carve(t); m.trees.remove((x, z) => c.near(x, z, 5)); t.findObstacles = m.trees.finder();
/** Rides the course like a careful player: slows for bends, stays off the gas in the air. */
function ride(B: typeof BlendBike, bike: number, top: number, part?: { from: number; to: number; side: number }) {
  const b = new B(BIKES[bike], t), i = neutralInput(), run = new RaceRun(c), L = c.line, n = L.length; b.place(c.start.x, c.start.z, c.start.yaw); b.assists.autoShift = true;
  let at = 3, sec = 0, cool = 0, falls = 0, air = 0, stuck = 0; const log: string[] = [], pace = L.map((p, k) => { const q = L[Math.min(n - 1, k + 8)], bend = Math.abs(p.tx * q.tz - p.tz * q.tx) / 8; const teeth = c.jumps.some((j) => /Washboard|Teeth/.test(j.name) && k > j.from - 4 && k < j.to); return Math.min(top, teeth ? 8 : 99, Math.sqrt(5.2 / Math.max(bend, 1e-3))); });
  for (let k = n - 2; k >= 0; k--) pace[k] = Math.min(pace[k], Math.sqrt(pace[k + 1] ** 2 + 2 * 2.6));
  if (part) { const s = L[part.from]; b.place(s.x - s.tz * part.side, s.z + s.tx * part.side, Math.atan2(-s.tz, s.tx)); b.vel.set(s.tx * 7, 0, s.tz * 7); at = part.from; }
  while (!run.done && sec < 400 && !(part && at >= part.to)) {
    sec += 1 / 120;
    while (at < n - 2 && (b.pos.x - L[at + 1].x) * L[at].tx + (b.pos.z - L[at + 1].z) * L[at].tz > 0) at++;
    const v = Math.max(b.forwardSpeed, 1), a = L[Math.min(n - 1, at + Math.round(4 + v * 0.7))], dx = a.x - b.pos.x, dz = a.z - b.pos.z, side = -dx * b.heading.z + dz * b.heading.x, need = (2 * side) / (dx * dx + dz * dz), e = pace[at] - v;
    const want = Math.atan((v * v * need) / 9.81), lean = b.lean;
    i.steer = b.airborne ? 0 : Math.max(-1, Math.min(1, want / 0.7 + (want - lean) * 0.8)); i.throttle = b.airborne ? 0 : Math.max(0, Math.min(B === BlendBike ? 0.25 + v * 0.04 : 1, 0.1 + e * 0.25)); const nose = b.pitch - Math.atan2(b.vel.y, v) * 0.7; i.standing = true; i.leanY = b.airborne ? Math.max(-1, Math.min(1, nose * 2.5)) : 0; i.frontBrake = b.airborne ? 0 : Math.max(0, Math.min(0.6, -e * 0.25 - 0.1));
    // In V3 the nose is the rider's job: gas lifts it in the air, the rear brake drops it, and a wheelie means off the gas.
    i.rearBrake = 0; if (B === BlendBike) { if (b.airborne) { if (nose < -0.08) i.throttle = 0.7; else if (nose > 0.15) i.rearBrake = 1; } else if (b.wheels[0].load < 50 && b.pitchToGround > 0.05) { i.throttle = 0; i.leanY = 1; if (b.pitchToGround > 0.4) i.rearBrake = 0.6; } }
    const r = b.drive.rpm; if ((cool -= 1 / 120) < 0 && !b.airborne) { if (r > 6500 && b.drive.shift(1, b.wheels[1].omega)) cool = 0.5; else if (r < 2900 && b.drive.gear > 1 && b.drive.shift(-1, b.wheels[1].omega)) cool = 0.4; }
    b.step(1 / 120, i); run.step(b.pos.x, b.pos.z, 1 / 120); air = Math.max(air, b.airTime);
    stuck = b.speed < 0.5 ? stuck + 1 / 120 : 0;
    if (b.crashed || stuck > 5) { log.push(`${b.crashed || 'stuck'}@${at} off ${((b.pos.z - L[at].z) * L[at].tx - (b.pos.x - L[at].x) * L[at].tz).toFixed(0)} v${v.toFixed(0)}${c.jumps.filter((j) => at >= j.from - 3 && at < j.to + 30).map((j) => ` ${j.name}`)}`); if (++falls > 8) break; const g = run.last ?? c.gates[0]; b.place(g.x, g.z, Math.atan2(-g.tz, g.tx)); run.moved(b.pos.x, b.pos.z); at = g.at; sec += 1; stuck = 0; }
  }
  console.log(`> ${B.name} ${BIKES[bike].name} top ${top}: ${run.done ? run.time.toFixed(2) : `no finish, wants gate ${run.ahead.at}`} s, ${falls} falls, air ${air.toFixed(2)} s ${log}`);
  return { run, falls, air };
}
describe('riding the race', () => {
  // Not above 11 m/s: from 12 on, whether this simple test rider lands the last leap is down to luck.
  it.each([[0, 9], [1, 10], [1, 11]])('V3 bike %i gets down at up to %i m/s', (bike, top) => { const r = ride(BlendBike, bike, top); expect(r.run.done).toBe(true); expect(r.falls).toBeLessThanOrEqual(3); }, 30000);
  it.each([0, 1])('V3 bike %i holds on over the washboards, whichever line it takes', (bike) => {
    for (const j of c.jumps.filter((j) => /Washboard|Teeth/.test(j.name))) for (const side of [-1, -0.5, 0, 0.5, 1]) expect(ride(BlendBike, bike, 11, { from: Math.max(3, j.from - 25), to: j.to + 8, side }).falls).toBe(0);
  }, 30000);
});
