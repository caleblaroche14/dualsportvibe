import { neutralInput } from '../src/physics/rider';
import { BIKES } from '../src/physics/specs';
import { RaceRun } from '../src/race/run';
import { BlendBike } from '../src/v3/bike';
import { FOOT, type buildHill } from '../src/world/hillclimb';
import type { Terrain } from '../src/world/terrain';

/** Rides up the middle, or round the wall on the easier line, leaning forward and easing off when the front comes up. */
export function ride(t: Terrain, h: ReturnType<typeof buildHill>, bike: number, top: number) {
  const { plan: p, course: c } = h.hill, b = new BlendBike(BIKES[bike], t), i = neutralInput(), run = new RaceRun(c); b.place(c.start.x, c.start.z, c.start.yaw); b.assists.autoShift = true;
  let sec = 0, cool = 0, falls = 0, stuck = 0, best = -99; const log: string[] = [];
  const line = (u: number) => { const k = Math.min(1, Math.max(0, (u - p.wall[0] + 42) / 22)) * Math.min(1, Math.max(0, (p.wall[1] + 38 - u) / 16)); let off = p.easy * 11.5 * k + p.best(u); const m = p.middle(u); for (const o of new Set([-8, 0, 8, 16].flatMap((q) => [...t.obstaclesNear(m + off, FOOT - u + q)]))) { const ou = FOOT - o.z, at = o.x - p.middle(ou); if (ou - u > -17 && ou - u < 7 && Math.abs(at - off) < o.r + 1.5) off = at + (at > 0 ? -1 : 1) * (o.r + 1.7); } return m + off; };
  while (!run.done && sec < 260) {
    sec += 1 / 120; const u = FOOT - b.pos.z; best = Math.max(best, u);
    const v = Math.max(b.forwardSpeed, 1), au = u + 5 + v * 0.6, dx = line(au) - b.pos.x, dz = FOOT - au - b.pos.z, side = -dx * b.heading.z + dz * b.heading.x, want = Math.atan((v * v * 2 * side) / (dx * dx + dz * dz) / 9.81);
    i.steer = b.airborne ? 0 : Math.max(-1, Math.min(1, want / 0.7 + (want - b.lean) * 0.8)); i.leanY = 0.2 + Math.max(0, b.pitch) * 1.4; i.leanY = Math.min(1, i.leanY);
    const up = b.wheels[0].load < 60 && b.pitchToGround > 0.12; i.throttle = b.airborne ? 0 : up ? 0.15 : Math.max(0, Math.min(1, 0.35 + ((p.trouble.some((o) => o.kind !== 'tilt' && u > o.from - 16 && u < o.to) ? top * 0.75 : top) - v) * 0.3)); i.rearBrake = up && b.pitchToGround > 0.45 ? 0.6 : 0;
    const r = b.drive.rpm; if ((cool -= 1 / 120) < 0 && !b.airborne) { if (r > 7600 && b.drive.shift(1, b.wheels[1].omega)) cool = 0.5; else if (r < 3400 && b.drive.gear > 1 && b.drive.shift(-1, b.wheels[1].omega)) cool = 0.4; }
    b.step(1 / 120, i); run.step(b.pos.x, b.pos.z, 1 / 120); stuck = b.speed < 0.5 ? stuck + 1 / 120 : 0;
    if (b.crashed || stuck > 4) { log.push(`${b.crashed || 'stuck'}@${u.toFixed(0)}`); if (++falls > 8) break; const g = run.last ?? c.gates[0]; b.place(g.x, g.z, Math.atan2(-g.tz, g.tx)); run.moved(g.x, g.z); stuck = 0; }
  }
  console.log(`> hill ${p.seed} ${BIKES[bike].name}: ${run.done ? run.time.toFixed(1) : 'no finish'} s, best ${best.toFixed(0)}/${p.long}, wall ${p.wall.map(Math.round)}, fords ${p.fords.map(Math.round)}, falls ${log}`);
  return { run, falls };
}
