import { clamp, lerp, smoothstep } from '../physics/math';
import type { Obstacle } from '../physics/world';
import { jumpProfile, Terrain } from './terrain';

/** Seeded value noise + fbm. */
export function makeNoise(seed: number) {
  const hash = (x: number, y: number) => {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const noise = (x: number, y: number) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const f = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
    const u = f(x - ix), v = f(y - iy);
    return lerp(lerp(hash(ix, iy), hash(ix + 1, iy), u), lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), u), v) * 2 - 1;
  };
  return (x: number, y: number, oct = 4) => {
    let a = 1, s = 0, t = 0;
    for (let i = 0; i < oct; i++) { s += a * noise(x, y); t += a; a *= 0.5; x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; }
    return s / t;
  };
}
export function mulberry(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Feature = 'none' | 'tabletop' | 'bigtable' | 'whoops' | 'rollers' | 'double' | 'stepup';
/** Loop corners: x, z, corner radius, feature on the straight that follows, surface of that straight. */
const CORNERS: [number, number, number, Feature, number][] = [
  [-118, 104, 20, 'none', 1],    // start straight
  [96, 108, 21, 'rollers', 1],
  [150, 24, 18, 'tabletop', 1],
  [112, -78, 16, 'none', 3],     // gravel link
  [28, -44, 15, 'whoops', 1],
  [-40, -122, 19, 'bigtable', 1],
  [-160, -126, 18, 'none', 2],   // sand
  [-152, -14, 17, 'double', 1],
  [-66, 20, 15, 'none', 1],
  [-164, 66, 16, 'none', 1],
];
const HALF_WIDTH = 4;

export interface TrackSample { x: number; z: number; tx: number; tz: number; h: number; bank: number; surface: number }
export interface Demo { start: { x: number; z: number; yaw: number }; line: TrackSample[] }

/** Straight segments joined by circular arcs, sampled every ~0.4 m. */
function layout(): (TrackSample & { feature: number })[] {
  const out: (TrackSample & { feature: number })[] = [];
  const n = CORNERS.length;
  const corner = CORNERS.map((c, i) => {
    const p = CORNERS[(i + n - 1) % n], q = CORNERS[(i + 1) % n];
    const ax = c[0] - p[0], az = c[1] - p[1], al = Math.hypot(ax, az);
    const bx = q[0] - c[0], bz = q[1] - c[1], bl = Math.hypot(bx, bz);
    const u = [ax / al, az / al], v = [bx / bl, bz / bl];
    const turn = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
    const cut = c[2] * Math.tan(Math.abs(turn) / 2);
    return { a: [c[0] - u[0] * cut, c[1] - u[1] * cut], b: [c[0] + v[0] * cut, c[1] + v[1] * cut], u, v, turn, r: c[2] };
  });
  for (let i = 0; i < n; i++) {
    const c = corner[i], d = corner[(i + 1) % n];
    const surf = CORNERS[i][4];
    // arc
    const steps = Math.ceil((Math.abs(c.turn) * c.r) / 0.4), sg = Math.sign(c.turn);
    const cx = c.a[0] - c.u[1] * c.r * sg, cz = c.a[1] + c.u[0] * c.r * sg;
    for (let k = 0; k < steps; k++) {
      const a = (c.turn * k) / steps, ca = Math.cos(a), sa = Math.sin(a);
      const rx = c.a[0] - cx, rz = c.a[1] - cz;
      out.push({
        x: cx + rx * ca - rz * sa, z: cz + rx * sa + rz * ca,
        tx: c.u[0] * ca - c.u[1] * sa, tz: c.u[0] * sa + c.u[1] * ca,
        h: 0, bank: sg * smoothstep(0, 0.2, k / steps) * smoothstep(0, 0.2, 1 - k / steps), surface: 1, feature: 0,
      });
    }
    // straight
    const len = Math.hypot(d.a[0] - c.b[0], d.a[1] - c.b[1]);
    const m = Math.max(1, Math.ceil(len / 0.4));
    for (let k = 0; k < m; k++) {
      const s = (k / m) * len;
      out.push({
        x: c.b[0] + c.v[0] * s, z: c.b[1] + c.v[1] * s, tx: c.v[0], tz: c.v[1], h: 0, bank: 0,
        surface: s > 5 && s < len - 6 ? surf : 1, feature: featureHeight(CORNERS[i][3], s, len),
      });
    }
  }
  return out;
}

function featureHeight(f: Feature, s: number, len: number): number {
  const run = (L: number) => s - Math.max(12, (len - L) * 0.42);
  const waves = (count: number, pitch: number, h: number) => {
    const t = run(count * pitch);
    return t > 0 && t < count * pitch ? h * 0.5 * (1 - Math.cos((t * 2 * Math.PI) / pitch)) : 0;
  };
  switch (f) {
    case 'tabletop': return jumpProfile(run(24), 6.5, 6, 11, 1.4);
    case 'bigtable': return jumpProfile(run(36), 9, 10, 16, 2.3);
    case 'double': return jumpProfile(run(28), 5.5, 0.8, 4, 1.2) + jumpProfile(run(28) - 11.5, 3.5, 1.2, 10, 1.1);
    case 'whoops': return waves(8, 4.4, 0.34);
    case 'rollers': return waves(4, 11, 0.6);
    default: return 0;
  }
}

/** Generate the demo: rolling hills, a carved loop, and open ground to sculpt. */
export function buildDemo(t: Terrain, seed = 7): Demo {
  const { n, heights, surfaces } = t;
  const noise = makeNoise(seed);
  const half = t.size / 2;
  surfaces.fill(0);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = t.toWorld(i), z = t.toWorld(j);
    const edge = Math.max(Math.abs(x), Math.abs(z)) / half;
    let h = noise(x / 95, z / 95, 3) * 5 + noise(x / 22, z / 22, 3) * 0.55;
    h += smoothstep(0.88, 1, edge) * (13 + 9 * noise(x / 40, z / 40, 3)); // valley walls
    // Hillclimb in the infield.
    const hx = x - 22, hz = z - 34;
    h += 11 * Math.exp(-(hx * hx) / 700 - (hz * hz) / 380);
    heights[j * n + i] = h;
    if (h > 14 + noise(x / 9, z / 9, 2) * 3) surfaces[j * n + i] = 3;
  }

  const line = layout();
  // Ride height: terrain smoothed hard along the lap, so the track flows.
  const raw = line.map((p) => t.heightAt(p.x, p.z));
  const W = 45, m = line.length;
  for (let i = 0; i < m; i++) {
    let s = 0, w = 0;
    for (let k = -W; k <= W; k++) { const a = 1 - Math.abs(k) / (W + 1); s += a * raw[(i + k + m) % m]; w += a; }
    line[i].h = s / w;
  }

  // Carve: each vertex near the line takes its nearest sample.
  const reach = HALF_WIDTH + 8, gr = Math.ceil(reach / t.cell);
  const best = new Float32Array(n * n).fill(Infinity);
  const owner = new Int32Array(n * n).fill(-1);
  line.forEach((p, idx) => {
    const ci = Math.round(t.toGrid(p.x)), cj = Math.round(t.toGrid(p.z));
    for (let j = Math.max(0, cj - gr); j <= Math.min(n - 1, cj + gr); j++) for (let i = Math.max(0, ci - gr); i <= Math.min(n - 1, ci + gr); i++) {
      const d = Math.hypot(t.toWorld(i) - p.x, t.toWorld(j) - p.z);
      const k = j * n + i;
      if (d < best[k] && d < reach) { best[k] = d; owner[k] = idx; }
    }
  });
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, o = owner[k];
    if (o < 0) continue;
    const p = line[o], d = best[k];
    const x = t.toWorld(i), z = t.toWorld(j);
    // + = right of travel
    const side = -(x - p.x) * p.tz + (z - p.z) * p.tx;
    const out = -side * p.bank; // + = outside of the corner
    const onTrack = 1 - smoothstep(HALF_WIDTH, HALF_WIDTH + 1.6, d);
    let h = p.h + p.feature * onTrack;
    h += Math.abs(p.bank) * 1.15 * smoothstep(0.6, HALF_WIDTH + 0.8, out) * (1 - smoothstep(HALF_WIDTH + 1.6, HALF_WIDTH + 5, d));
    h += noise(x * 0.9, z * 0.9, 2) * 0.018; // texture
    heights[k] = lerp(h, heights[k], smoothstep(HALF_WIDTH + 1, reach, d));
    if (d < HALF_WIDTH + 0.4 * noise(x * 0.4, z * 0.4, 2)) surfaces[k] = p.surface;
  }

  const s = line.findIndex((p) => p.x > -70 && p.z > 90 && p.tx > 0.9);
  const st = line[s];
  t.changed();
  return { start: { x: st.x, z: st.z, yaw: Math.atan2(-st.tz, st.tx) }, line };
}

export interface Plant { x: number; z: number; scale: number; rot: number; kind: 'pine' | 'bush' | 'rock' }
/** Scatter vegetation on open ground, clear of the track and infield. */
export function scatter(t: Terrain, line: TrackSample[], seed = 11): { plants: Plant[]; trunks: Obstacle[] } {
  const rnd = mulberry(seed), noise = makeNoise(seed);
  const plants: Plant[] = [], trunks: Obstacle[] = [];
  const near = new Set<number>();
  const key = (x: number, z: number) => Math.floor((x + 500) / 4) * 1000 + Math.floor((z + 500) / 4);
  for (const p of line) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) near.add(key(p.x + i * 4, p.z + j * 4));
  const half = t.size / 2 - 4;
  for (let i = 0; i < 5200; i++) {
    const x = (rnd() * 2 - 1) * half, z = (rnd() * 2 - 1) * half;
    const edge = Math.max(Math.abs(x), Math.abs(z)) / half;
    const density = clamp(noise(x / 34, z / 34, 2) * 1.3 + smoothstep(0.8, 0.98, edge) * 0.9 - 0.12, 0.02, 1);
    if (rnd() > density || near.has(key(x, z))) continue;
    if (Math.hypot(x - 22, z - 34) < 48) continue; // keep the hillclimb open
    const roll = rnd(), scale = 0.75 + rnd() * 0.7;
    const kind = roll < 0.5 ? 'pine' : roll < 0.88 ? 'bush' : 'rock';
    plants.push({ x, z, scale, rot: rnd() * 6.28, kind });
    if (kind === 'pine') trunks.push({ x, z, r: 0.17 * scale, h: 4 });
  }
  return { plants, trunks };
}
