import { describe, expect, it } from 'vitest';
import { planCourse } from '../src/race/course';
import { Region, SPRING_REACH } from '../src/roads/build';
import { Frame, mercX, mercY, unmercX, unmercY } from '../src/roads/geo';
import { DEEP, POOL } from '../src/world/mire';
import { buildMountain } from '../src/world/mountain';
import { woodAt } from '../src/world/rough';
import { Terrain } from '../src/world/terrain';
import { KIND } from '../src/world/trees';

describe('wild mountain', () => {
  const t0 = new Terrain(), a = buildMountain(t0), plain = planCourse(t0), t = new Terrain(), at = performance.now(), w = buildMountain(t, 5, true), ms = performance.now() - at, { line, fords } = w, n = line.length, pools = w.pools!, stones = w.stones!;
  it('keeps the same route, with more water, rocks and puddles, some deep', () => {
    let deep = 0; for (let o = 0; o < pools.length; o += POOL) if (pools[o + 7] > DEEP) deep++;
    const count = (m: typeof w, k: number) => { let c = 0; for (let i = 0; i < m.trees.count; i++) if (m.trees.data[i * 5 + 4] === k) c++; return c; };
    console.log(`> ${ms.toFixed(0)} ms, fords ${a.fords.length} -> ${fords.length}, puddles ${pools.length / POOL} (${deep} deep), stones ${stones.length / 4}, trees ${a.trees.count} -> ${w.trees.count}, bushes ${count(w, KIND.bush)}, boulders ${count(w, KIND.boulder)}`);
    expect(pools.every(Number.isFinite)).toBe(true); expect(t.heights.every(Number.isFinite)).toBe(true);
    expect(line.length).toBe(a.line.length); expect(fords.length).toBeGreaterThan(a.fords.length + 4); expect(deep).toBeGreaterThan(2); expect(deep).toBeLessThan(pools.length / POOL / 8); expect(stones.length / 4).toBeGreaterThan(400);
  });
  it('is rough but rideable: no cliffs across the trail', () => {
    let steep = 0, where = 0, sum = 0; line.forEach((p, i) => { if (p.paved) return; const g = Math.abs(t.heightAt(p.x + p.tx * 0.5, p.z + p.tz * 0.5) - t.heightAt(p.x - p.tx * 0.5, p.z - p.tz * 0.5)); sum += g; if (g > steep) { steep = g; where = i; } });
    let grade = 0; for (const p of line) grade = Math.max(grade, Math.abs(p.grade)); console.log('> steep grades at', line.flatMap((p, i) => (Math.abs(p.grade) > 0.3 ? [i + ':' + p.h.toFixed(0) + ':' + fords.map((f) => Math.abs(f - i)).sort((a, b) => a - b)[0]] : [])).join(' ')); console.log(`> steepest metre ${(steep * 100).toFixed(0)}% @${where}, average ${((sum / n) * 100).toFixed(1)}%, trail grade ${(grade * 100).toFixed(0)}%`);
    expect(steep).toBeLessThan(0.55); expect(grade).toBeLessThan(0.4); // short pitches down to the streams
    for (const f of fords) expect(t.surfaceAt(line[f].x, line[f].z).name).toBe('Stream');
  });
  it('leaves Summit Drop exactly as it was', () => { const c = planCourse(t); let off = 0; c.line.forEach((p, i) => { off = Math.max(off, Math.abs(p.h - plain.line[i].h)); }); console.log('> Summit Drop moved', off.toFixed(4)); expect(off).toBeLessThan(0.02); });
  it('keeps trunks off the trail', () => { for (const p of line) for (const o of t.obstaclesNear(p.x, p.z)) if (Math.hypot(p.x - o.x, p.z - o.z) < p.half + o.r + (o.rock ? 0 : 0.5)) throw new Error(`in the way at ${o.x}, ${o.z}`); });
});
describe('wild woods', () => {
  it('range from open glades to packed thickets and old groves', () => {
    let glade = 0, thick = 0, old = 0, N = 0; for (let x = 0; x < 3000; x += 20) for (let z = 0; z < 3000; z += 20) { const w = woodAt(x, z); N++; if (w.share < 0.2) glade++; if (w.share > 0.95) thick++; if (w.age > 1.2) old++; }
    console.log('> glade, thicket, old', [glade, thick, old].map((v) => `${((v / N) * 100).toFixed(0)}%`)); for (const v of [glade, thick, old]) { expect(v / N).toBeGreaterThan(0.05); expect(v / N).toBeLessThan(0.45); }
  });
});
describe('wild real places', () => {
  const f = new Frame({ lat: 44.44, lon: -72.5 }), h = (x: number, z: number) => 300 + z * -0.04 + 14 * Math.cos(x / 60 + Math.sin(z / 150)) + 5 * Math.sin(z / 110) + 3 * Math.sin(x / 35 + z / 47), zoom = 14, W = 256 * 2 ** zoom, o = f.origin, w = 260, X0 = Math.floor(mercX(o.lon) * W) - 130, Y0 = Math.floor(mercY(o.lat) * W) - 130, data = new Float32Array(w * w);
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) data[j * w + i] = h(f.x(unmercX((X0 + i + 0.5) / W)), f.z(unmercY((Y0 + j + 0.5) / W)));
  const dem = { zoom, x0: X0, y0: Y0, w, h: w, data }, cover = (m: number) => ({ m, land: new Uint8Array(m * m).fill(2), water: new Uint8Array(m * m), dirt: new Uint8Array(m * m), hard: new Uint8Array(m * m), tree: new Uint8Array(m * m).fill(220), open: new Uint8Array(m * m) }) as never;
  const R = new Region(f, 300, true), way = (id: number, pts: [number, number][]) => ({ type: 'way', id, tags: { highway: 'track' }, nodes: pts.map((_, i) => id * 100 + i), geometry: pts.map(([x, z]) => ({ lat: f.lat(z), lon: f.lon(x) })) });
  R.add([way(1, [[-420, 60], [-200, 20], [0, 40], [200, 10], [420, 50]]), way(2, [[0, 40], [30, 250], [-20, 420]])] as never); R.springs([-300, -300, 300, 300], h); R.settle([-900, -900, 900, 900], h);
  const a = R.ground(-256, -256, 513, dem, cover(129));
  it('finds streams in the folds of the land, always running down, and the trail fords them', () => {
    const made = a.flows.filter((q) => q.brook.made); let wetTrail = 0, crossings = 0, on = false; for (let x = -250; x < 250; x++) { const z = Math.round(x < -200 ? 20 : x < 0 ? 20 + (x + 200) * 0.1 : 40 - x * 0.15); let wet = false; for (let q = -3; q <= 3; q++) { const k = (z + q + 256) * 513 + x + 256; if (a.surfaces[k] === 6 && a.gap[k] < 0) wet = true; } if (wet) wetTrail++; if (wet && !on) crossings++; on = wet; }
    console.log('> streams', made.length, 'metres', made.reduce((s, q) => s + q.x.length * 4, 0), 'crossings', crossings, 'wet trail', wetTrail, 'pools', a.pools.length / POOL, 'stones', a.stones.length / 4, 'reach', SPRING_REACH);
    expect(a.pools.every(Number.isFinite)).toBe(true); expect(a.heights.every(Number.isFinite)).toBe(true);
    expect(made.length).toBeGreaterThan(3); expect(crossings).toBeGreaterThan(0); expect(a.stones.length / 4).toBeGreaterThan(10); expect(a.pools.length / POOL).toBeGreaterThan(5);
    for (const q of made) for (let i = 1; i < q.bed.length; i++) expect(q.bed[i]).toBeLessThan(q.bed[i - 1] + 0.6);
  });
  it('is the same ground whichever square is built', () => {
    const b = R.ground(-128, -256, 385, dem, cover(97)); let off = 0, worst = 0; for (let j = 40; j < 470 && j < 385 - 30; j++) for (let i = 30; i < 355; i++) { const p = j * 513 + i + 128, q = j * 385 + i; if (a.surfaces[p] !== b.surfaces[q]) off++; worst = Math.max(worst, Math.abs(a.heights[p] - b.heights[q])); }
    console.log('> differences', off, worst.toFixed(4)); expect(off).toBe(0); expect(worst).toBeLessThan(0.002);
  });
});
