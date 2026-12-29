import { describe, expect, it } from 'vitest';
import { lap } from './lapper';
import { HELP } from '../src/physics/rider';
import { Terrain } from '../src/world/terrain';
import { buildMountain, DEPTH } from '../src/world/mountain';

const t = new Terrain(), t0 = performance.now(), w = buildMountain(t), ms = performance.now() - t0, { line, fords, streams } = w, n = line.length;

describe('mountain loop', () => {
  it('is one long closed loop with real climbing', () => {
    const lo = Math.min(...line.map((p) => p.h)), hi = Math.max(...line.map((p) => p.h));
    console.log(`> ${ms.toFixed(0)} ms, ${(n * 2 / 1000).toFixed(1)} km, height ${lo.toFixed(0)}..${hi.toFixed(0)}, fords ${fords.map((f) => `${f}(${w.where(line[f].x, line[f].z)} ${line[f].h.toFixed(0)})`)}, plants ${JSON.stringify(w.plants.reduce((s: any, p) => ((s[p.kind] = (s[p.kind] ?? 0) + 1), s), {}))}`);
    expect(n * 2).toBeGreaterThan(12000); expect(hi - lo).toBeGreaterThan(600);
    expect(Math.hypot(line[0].x - w.start.x, line[0].z - w.start.z)).toBe(0); expect(line[0].h).toBeGreaterThan(hi - 3); // starts on top
    const dirt = line.filter((p) => !p.paved).length / n; expect(dirt).toBeGreaterThan(0.75); expect(dirt).toBeLessThan(0.95); expect(w.trees.count).toBeGreaterThan(150000);
    for (let i = 0; i < n; i++) expect(Math.hypot(line[(i + 1) % n].x - line[i].x, line[(i + 1) % n].z - line[i].z)).toBeLessThan(2.3);
  });
  it('is never too steep or too tight', () => {
    let steep = 0, tight = 0, crest = 0, sag = 0, at = [0, 0, 0];
    line.forEach((p, i) => {
      const q = line[(i + 4) % n], k = Math.abs(p.tx * q.tz - p.tz * q.tx) / 8, c = (p.grade - q.grade) / 8; sag = Math.max(sag, -c);
      if (Math.abs(p.grade) > steep) { steep = Math.abs(p.grade); at[0] = i; } if (k > tight) { tight = k; at[1] = i; } if (c > crest) { crest = c; at[2] = i; }
    });
    console.log(`> steepest ${(steep * 100).toFixed(1)}% @${at[0]}, tightest ${(1 / tight).toFixed(0)} m @${at[1]}, sharpest crest radius ${(1 / crest).toFixed(0)} m @${at[2]}, sharpest dip ${(1 / sag).toFixed(0)} m`);
    expect(steep).toBeLessThan(0.3); expect(1 / tight).toBeGreaterThan(7); expect(1 / crest).toBeGreaterThan(18); expect(1 / sag).toBeGreaterThan(18);
  });
  it('the ground under the road matches it, all the way round', () => {
    let worst = 0, at = 0; line.forEach((p, i) => { const e = Math.abs(t.heightAt(p.x, p.z) - p.h); if (e > worst) { worst = e; at = i; } });
    console.log(`> worst road error ${worst.toFixed(2)} @${at}`);
    expect(worst).toBeLessThan(0.15);
  });
  it('crosses several streams through shallow water', () => {
    expect(fords.length).toBeGreaterThanOrEqual(4);
    for (const f of fords) expect(t.surfaceAt(line[f].x, line[f].z).name).toBe('Stream');
  });
  it('streams only run downhill, with water above the bed', () => {
    let high = 0;
    for (const s of streams) for (let i = 1; i < s.x.length; i++) { expect(s.bed[i]).toBeLessThanOrEqual(s.bed[i - 1]); high = Math.max(high, t.heightAt(s.x[i], s.z[i]) - s.bed[i]); }
    console.log(`> bed above plan by at most ${high.toFixed(2)}; streams ${streams.map((s) => s.x.length * 3 + 'm')}`);
    let float = 0, at = ''; for (const s of streams) s.bed.forEach((b, i) => { const f = b - t.heightAt(s.x[i], s.z[i]); if (f > float && b > -1) { float = f; at = `${s.x[i].toFixed(0)},${s.z[i].toFixed(0)}`; } });
    console.log(`> water hangs above the ground by at most ${float.toFixed(2)} at ${at}`);
    let wet = 0; line.forEach((p, i) => { if (t.surfaceAt(p.x, p.z).name === 'Stream' && !fords.some((f) => Math.min(Math.abs(f - i), n - Math.abs(f - i)) < 9)) wet++; });
    console.log(`> wet road away from fords ${wet * 2} m`);
    expect(high).toBeLessThan(DEPTH + 1);
  });
  it('keeps trees off the road', () => {
    for (const p of line) for (const o of t.obstaclesNear(p.x, p.z)) if (Math.hypot(p.x - o.x, p.z - o.z) < p.half + o.r + 0.8) throw new Error(`tree on the trail at ${o.x}, ${o.z}`);
  });
  it('never runs into another part of itself', () => {
    let close = 1e9; for (let i = 0; i < n; i += 2) for (let j = i + 40; j < n && n - j + i > 40; j += 2) close = Math.min(close, Math.hypot(line[i].x - line[j].x, line[i].z - line[j].z));
    expect(close).toBeGreaterThan(15);
  });
});

const bikes = [[0, 14], [1, 12], [2, 12]];
it.each(bikes)('bike %i rides the whole lap, streams and all, at up to %i m/s', (bike, top) => {
  HELP.torque = bike === 2 ? 0.6 : 0; // 200 hp on road tyres needs the slider on dirt
  const r = lap(t, w, bike, top);
  HELP.torque = 0;
  expect(r.crashed).toBe(''); expect(r.done).toBeGreaterThanOrEqual(n); expect(r.off).toBeLessThan(1.5); // beyond the edge
}, 150000);
