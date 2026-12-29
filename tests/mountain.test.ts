import { describe, expect, it } from 'vitest';
import { rig } from './helpers';
import { HELP } from '../src/physics/rider';
import { approach } from '../src/physics/math';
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
/** Rides the trail and the right-hand lane of the road, slowing for corners, fords and crests, with only the player's controls. */
function lap(bike: number, top: number) {
  const { b, run } = rig(bike, t);
  b.place(w.start.x, w.start.z, w.start.yaw);
  let at = 0, bars = 0, lean = 0, cool = 0, done = 0, off = 0, fast = 0;
  const log: string[] = [];
  const lane = (p: { paved: boolean }) => (p.paved ? 1.8 : 0);
  const pace = line.map((p, i) => {
    let k = 0; for (let q = 0; q < 6; q++) { const a = line[(i + q) % n], c = line[(i + q + 3) % n]; k = Math.max(k, Math.abs(a.tx * c.tz - a.tz * c.tx) / 6); }
    let crest = 1e-3; for (let q = -2; q < 3; q++) crest = Math.max(crest, (line[(i + q + n) % n].grade - line[(i + q + 4 + n) % n].grade) / 8);
    return Math.min(top, Math.sqrt((p.paved ? 4.2 : bike === 2 ? 2.2 : 3) / Math.max(k, 1e-3)), Math.sqrt(7 / crest), fords.some((f) => Math.min(Math.abs(f - i), n - Math.abs(f - i)) < 10) ? 10 : 99);
  });
  for (let i = n * 2 - 1; i >= 0; i--) pace[i % n] = Math.min(pace[i % n], Math.sqrt(pace[(i + 1) % n] ** 2 + 2 * 1.4 * 2));
  for (let s = 0; s < 3000 && done < n && !b.crashed; s += 0.25) run(0.25, (_, i, m) => {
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
    const slow = Math.max(0, -e - 0.3); i.frontBrake = Math.min(0.32, slow * 0.2) * (Math.abs(m.lean) < 0.25 ? 1 : 0.4); i.rearBrake = Math.min(0.35, slow * 0.25);
    // Look up the trail and lean for the curve that gets there.
    const u = line[(at + Math.round((4.5 + m.speed * 1.05) / 2)) % n], dx = u.x - u.tz * lane(u) - m.pos.x, dz = u.z + u.tx * lane(u) - m.pos.z;
    const need = (2 * (-dx * m.heading.z + dz * m.heading.x)) / (dx * dx + dz * dz);
    lean = approach(lean, Math.max(-0.55, Math.min(0.55, Math.atan((m.speed ** 2 * need) / 9.81))), 2.2 / 120);
    i.steer = bars = approach(bars, Math.max(-1, Math.min(1, lean / 0.7 + (lean - m.lean) * 0.8)), 8 / 120);
  });
  if (b.crashed) log.push(`crashed "${b.crashed}" at ${at} (${w.where(b.pos.x, b.pos.z)}, near ford ${fords.some((f) => Math.abs(f - at) < 15)}) ${b.speed.toFixed(0)} m/s`);
  console.log(`> lap bike ${bike} top ${top}: ${done}/${n} samples, furthest from the middle ${off.toFixed(1)} m, fastest ${fast.toFixed(1)} m/s ${log}`);
  return { done, crashed: b.crashed, off };
}
it.each(bikes)('bike %i rides the whole lap, streams and all, at up to %i m/s', (bike, top) => {
  HELP.torque = bike === 2 ? 0.6 : 0; // 200 hp on road tyres needs the slider on dirt
  const r = lap(bike, top);
  HELP.torque = 0;
  expect(r.crashed).toBe(''); expect(r.done).toBeGreaterThanOrEqual(n); expect(r.off).toBeLessThan(1.5); // beyond the edge
}, 150000);
