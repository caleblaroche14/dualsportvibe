import { describe, expect, it } from 'vitest';
import { readWhere, sameWhere } from '../src/net/group';
import { buildHill, FOOT, planHill } from '../src/world/hillclimb';
import { Terrain } from '../src/world/terrain';

const SEEDS = [1, 2, 3, 7, 42, 99, 500, 1234, 70664, 901234, 1000001, 1070664, 1901234], t = new Terrain();
describe('random hills', () => {
  it('differ from one another, and the same number is always the same hill', () => {
    const all = Array.from({ length: 60 }, (_, i) => planHill(i * 17 + 1));
    expect(new Set(all.map((p) => p.long)).size).toBeGreaterThan(35); expect(new Set(all.map((p) => p.theme.name)).size).toBe(5); expect(new Set(all.map((p) => p.name)).size).toBeGreaterThan(30);
    const rises = all.map((p) => p.rise); console.log(`> climbs ${Math.min(...rises).toFixed(0)} to ${Math.max(...rises).toFixed(0)} m`); expect(Math.min(...rises)).toBeGreaterThan(230); expect(Math.max(...rises) - Math.min(...rises)).toBeGreaterThan(50);
    buildHill(t, 9); const a = t.heights.slice(); buildHill(t, 9); expect(t.heights.every((v, i) => v === a[i])).toBe(true);
  }, 30000);
  it('can be shared with a ride by number', () => {
    expect(readWhere({ kind: 'hill', seed: 12 })).toEqual({ kind: 'hill', seed: 12 }); expect(readWhere({ kind: 'hill', seed: 'x' })).toBeUndefined();
    expect(sameWhere({ kind: 'hill', seed: 1 }, { kind: 'hill', seed: 2 })).toBe(false);
  });
  it.each(SEEDS)('hill %i has it all', (seed) => {
    const t0 = performance.now(), m = buildHill(t, seed), ms = performance.now() - t0, { plan: p, course: c, pools } = m.hill, s = m.streams[0], found = new Set<string>();
    for (const q of m.line) for (let d = -4.5; d <= 4.5; d += 0.5) found.add(t.surfaceAt(q.x + d, q.z).name);
    expect([...found]).toEqual(expect.arrayContaining(['Stream', 'Mud', 'Gravel'])); expect(found.has('Packed dirt') || found.has('Sand')).toBe(true);
    expect(t.surfaceAt(m.hill.pond.x, m.hill.pond.z).name).toBe('Water'); expect(pools.length).toBeGreaterThan(0); expect(m.hill.stones.length / 4).toBeGreaterThan(15); expect(m.trees.count).toBeGreaterThan(800);
    let float = 0, high = 0; s.bed.forEach((b, i) => { if (i) expect(b).toBeLessThanOrEqual(s.bed[i - 1]); const g = t.heightAt(s.x[i], s.z[i]); if (b > -1) { float = Math.max(float, b - g); high = Math.max(high, g - b); } });
    // Thin in places, washed out in places, and wide enough to rest where it's flat.
    const wide = m.line.filter((q) => q.z < FOOT - 10 && q.z > FOOT - p.long).map((q) => q.half); expect(Math.min(...wide)).toBeLessThan(1.5); for (const [a, b] of p.benches) expect(p.half((a + b) / 2)).toBeGreaterThan(4.5);
    const kinds = p.trouble.map((o) => o.kind); expect(kinds).toContain('spine'); expect(kinds.some((k) => k === 'shelf' || k === 'gone')).toBe(true);
    for (const o of p.trouble) if (o.kind === 'spine') { const u = (o.from + o.to) / 2, x = p.middle(u), z = FOOT - u, h = t.heightAt(x, z); for (const s of [-6, 6]) expect(h - t.heightAt(x + s, z)).toBeGreaterThan(0.8); }
    const steep = Math.max(...m.line.map((q) => q.grade));
    console.log(`> ${seed} ${p.name} (${p.theme.name}) ${ms.toFixed(0)} ms, ${p.long} m long, ${p.rise.toFixed(0)} m up, steepest ${(steep * 100).toFixed(0)}%, trees ${m.trees.count}, thinnest ${(Math.min(...wide) * 2).toFixed(1)} m, ${kinds}, water floats ${float.toFixed(2)} buried ${high.toFixed(2)}`);
    expect(high).toBeLessThan(0.2 + 0.15); expect(float).toBeLessThan(0.7);
    for (const g of c.gates) expect(t.obstaclesNear(g.x, g.z).some((o) => Math.hypot(o.x - g.x, o.z - g.z) < 2)).toBe(false);
  }, 30000);
});
