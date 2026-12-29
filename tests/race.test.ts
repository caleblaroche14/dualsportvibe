import { describe, expect, it } from 'vitest';
import { planCourse } from '../src/race/course';
import { buildMountain } from '../src/world/mountain';
import { Terrain } from '../src/world/terrain';

const t = new Terrain(), m = buildMountain(t), c = planCourse(t), n = c.line.length; c.carve(t);
describe('the race course', () => {
  it('drops a long way, with every jump on it', () => {
    const drop = c.line[0].h - c.line[n - 1].h; let steep = 0, tight = 0; c.line.forEach((p, i) => { const q = c.line[Math.min(n - 1, i + 8)]; steep = Math.max(steep, (p.h - q.h) / 8); tight = Math.max(tight, Math.abs(p.tx * q.tz - p.tz * q.tx) / 8); });
    console.log(`> ${n} m, drops ${drop.toFixed(0)} m, steepest ${steep.toFixed(2)}, tightest ${(1 / tight).toFixed(0)} m, jumps ${c.jumps.map((j) => `${j.name}@${j.at}`)}, gates ${c.gates.map((g) => g.at)}`);
    expect(drop).toBeGreaterThan(300); expect(c.jumps).toHaveLength(12); expect(1 / tight).toBeGreaterThan(14);
  });
  it('the ground follows it, dirt all the way, and stays put when cut again', () => {
    let worst = 0; for (const p of c.line.slice(4, -4)) { worst = Math.max(worst, Math.abs(t.heightAt(p.x, p.z) - p.h)); expect(t.surfaceIndexAt(p.x, p.z)).toBe(1); }
    expect(worst).toBeLessThan(0.45); const was = t.heights.slice(); c.carve(t); let moved = 0; for (let k = 0; k < was.length; k++) moved = Math.max(moved, Math.abs(was[k] - t.heights[k])); expect(moved).toBeLessThan(0.02);
  });
  it('keeps clear of the trail and the streams', () => {
    for (const p of m.line) expect(c.near(p.x, p.z, 8)).toBe(false); for (const s of m.streams) s.x.forEach((x, i) => expect(c.near(x, s.z[i], 5)).toBe(false));
  });
});
