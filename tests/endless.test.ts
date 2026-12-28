import { expect, it } from 'vitest';
import { buildEndless, REPEAT } from '../src/world/endlessRoad';
import { Terrain } from '../src/world/terrain';
import { countersteer, holdSpeed, rig } from './helpers';

it('is flat tarmac however far you go, and repeats without a seam', () => {
  const t = new Terrain(64, 1), { plants, start } = buildEndless(t);
  for (const x of [0, 1500, 5e4, -2e5]) { expect(t.heightAt(x, 2)).toBe(0); expect(t.surfaceAt(x, 2).name).toBe('Tarmac'); }
  expect(t.surfaceAt(0, 12).name).toBe('Grass');
  expect(REPEAT % 9).toBe(0); // paint dashes
  expect(REPEAT % 128).toBe(0); // tree blocks
  const key = (x: number, z: number) => `${x.toFixed(3)},${z.toFixed(3)}`, all = new Set(plants.map((p) => key(p.x, p.z)));
  for (const p of plants) if (p.x < 1536 - REPEAT) expect(all.has(key(p.x + REPEAT, p.z))).toBe(true);
  expect(Math.min(...plants.map((p) => Math.abs(p.z)))).toBeGreaterThan(8);
  // Still rides normally a very long way out.
  const { b, inp, run } = rig(0, t);
  b.place(1e5, start.z, start.yaw);
  run(20, (tt, i, bike) => { holdSpeed(12)(tt, i, bike); i.steer = countersteer(bike, (2 - bike.pos.z) * 0.05 - bike.vel.z * 0.08); });
  expect(inp && b.crashed).toBe('');
  expect(b.pos.x).toBeGreaterThan(1e5 + 150);
  expect(Math.abs(b.pos.z - 2)).toBeLessThan(1);
});
