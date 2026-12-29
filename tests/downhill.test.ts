import { expect, it } from 'vitest';
import { neutralInput } from '../src/physics/rider';
import { BIKES } from '../src/physics/specs';
import { loadOwn } from '../src/race/board';
import { reversed } from '../src/race/course';
import { RaceRun } from '../src/race/run';
import { BlendBike } from '../src/v3/bike';
import { buildHill, FOOT } from '../src/world/hillclimb';
import { planOf, section, starter } from '../src/world/hillDesign';
import { Terrain } from '../src/world/terrain';

const t = new Terrain();
/** Rides down the best line, weight back, holding its speed with both brakes. */
function descend(h: ReturnType<typeof buildHill>, top = 7) {
  const p = h.hill.plan, c = reversed(h.hill.course), b = new BlendBike(BIKES[0], t), i = neutralInput(), run = new RaceRun(c); b.assists.autoShift = true;
  b.place(c.start.x, c.start.z, c.start.yaw); expect(c.start.z).toBeLessThan(c.gates[0].z);
  let sec = 0, falls = 0, stuck = 0; const log: string[] = [];
  while (!run.done && sec < 260 && falls <= 8) {
    sec += 1 / 120; const u = FOOT - b.pos.z, v = Math.max(b.forwardSpeed, 1), au = u - 4 - v * 0.6, dx = p.middle(au) + p.best(au) - b.pos.x, dz = FOOT - au - b.pos.z, side = -dx * b.heading.z + dz * b.heading.x;
    const want = Math.atan((v * v * 2 * side) / (dx * dx + dz * dz) / 9.81), go = p.trouble.some((o) => u > o.from - 4 && u < o.to + 14) ? top * 0.7 : top;
    i.steer = b.airborne ? 0 : Math.max(-1, Math.min(1, want / 0.7 + (want - b.lean) * 0.8)); i.leanY = b.airborne ? 0 : -Math.min(1, Math.max(0, -b.pitch) * 2);
    i.throttle = b.airborne ? 0 : Math.max(0, Math.min(0.8, (go - v) * 0.3)); i.frontBrake = b.airborne ? 0 : Math.max(0, Math.min(0.8, (v - go - 0.5) * 0.25)); i.clutch = v < 2 ? 1 - i.throttle : 0;
    b.step(1 / 120, i); run.step(b.pos.x, b.pos.z, 1 / 120); stuck = b.speed < 0.4 ? stuck + 1 / 120 : 0;
    if (b.crashed || stuck > 5) { log.push(`${b.crashed || 'stuck'}@${u.toFixed(0)}`); falls++; stuck = 0; const g = run.last ?? c.start; b.place(g.x, g.z, 'yaw' in g ? g.yaw : Math.atan2(-g.tz, g.tx)); run.moved(g.x, g.z); }
  }
  console.log(`> down ${p.name} ${run.done ? run.time.toFixed(1) : 'no finish'} s of ${p.long.toFixed(0)} m, falls ${log}`);
  return { run, falls, c };
}
it.each([1, 2, 3, 42])('random hill %i can be ridden down, through every gate', (seed) => { const h = buildHill(t, seed), r = descend(h); expect(r.run.done).toBe(true); expect(r.falls).toBeLessThanOrEqual(3); expect(r.run.splits.length).toBe(h.hill.course.gates.length - 2); }, 90000);
it('so can a built one, with its jumps turned round to suit', () => {
  const d = starter(); d.sections.splice(1, 0, section({ len: 50, grade: 0.2, half: 4, jump: 1.2 }));
  const up = planOf(d), down = planOf(d, true), steepest = (q: typeof up) => { let m = 0; for (let u = 0; u < up.long; u += 0.1) m = Math.max(m, q.climb(u - 0.1) - q.climb(u)); return m / 0.1; };
  expect(steepest(down)).toBeLessThan(steepest(up) * 0.6); expect(descend(buildHill(t, down)).run.done).toBe(true);
}, 90000);
it('turning it round twice gives the same gates, and down has its own times', () => {
  const c = buildHill(t, 7).hill.course, r = reversed(c), back = reversed(r);
  back.gates.forEach((g, i) => { expect(g.x).toBe(c.gates[i].x); expect(g.at).toBe(c.gates[i].at); expect(g.tz).toBeCloseTo(c.gates[i].tz); });
  expect(r.id).not.toBe(c.id); expect(r.id.length).toBeLessThan(40); expect(loadOwn(r.id).top).toEqual([]);
});
