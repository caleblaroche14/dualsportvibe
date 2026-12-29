import { clamp, lerp, smoothstep } from '../physics/math';
import type { Road } from '../roads/build';
import { makeNoise, mulberry, type Plant } from './demoTrack';
import type { Hill } from './hillclimb';
import { DEEP } from './mire';
import { hollow, roughen, woodAt, type Plot } from './rough';
import type { Terrain } from './terrain';
import { KIND, SPECIES, TreeSet } from './trees';

export const MOUNTAIN_NAME = 'Mountain trail';
const CELLS = 4096, STEP = 2, STREAM = 6, GRAVEL = 3, WATER = 5, DIRT = 1, TARMAC = 4;
/** Half widths of the trail and the paved road. */
const TRAIL = 1.6, ROAD = 3.6;
/** The mountain: middle, how far it spreads, and how high it stands over the valley (m). */
export const PEAK = { x: 0, z: -150, spread: 1650, rise: 690 };
/** Lake level. The land is built around it. */
export const LAKE = 0;
/** Roughly where its near shore lies, in z. */
export const SHORE = 1590;
/** Water stands this deep over a stream bed. */
export const DEPTH = 0.2;
/** Half width of the flat stream bed. */
const BED = 2.6;
/** Half width the water may spread to where it crosses the trail, and the road. */
export const FORD = 7, FORD_ROAD = 11;
/** Steepest the trail and the road may get. */
const GRADE = { trail: 0.2, hairpin: 0.1, road: 0.1 };
/** How far to either side the road may reshape the hill. */
const REACH = 44;

/** The trail zigzags down each side of the mountain. `swing` = how far round each leg goes (rad), `grade` = how steeply it drops. */
const SIDES = { east: { swing: 0.92, grade: 0.115, seed: 3 }, west: { swing: 0.86, grade: 0.108, seed: 8 } };
/** Where the streams rise: angle round the mountain (0 = east, + = south) and distance from the top. */
const SPRINGS: [number, number][] = [[-0.42, 330], [0.3, 420], [Math.PI + 0.38, 360], [Math.PI - 0.24, 300], [Math.PI / 2 + 0.12, 620]];
/** And more of them on the wild mountain. */
const WILD_SPRINGS: [number, number][] = [...SPRINGS, [-0.72, 560], [0.02, 640], [0.62, 760], [Math.PI + 0.66, 700], [Math.PI + 0.06, 760], [Math.PI - 0.58, 620]];

export interface Sample { x: number; z: number; tx: number; tz: number; h: number; grade: number; bank: number; section: number; half: number; paved: boolean }
export interface Stream { x: number[]; z: number[]; bed: number[]; /** Half width to draw the water, wider at fords. */ wide: number[] }
export type Cover = (x: number, z: number, y: number, out: { grass: number; tall: number; fern: number; flower: number; crop: number; r?: number; g?: number; b?: number }) => void;
export interface Mountain {
  /** The paved stretch. The rest is painted into the ground. */
  road?: Road; line: Sample[]; streams: Stream[];
  /** Rocks and bushes. */
  plants: Plant[];
  trees: TreeSet;
  /** What grows at a spot, each 0..1. */
  cover: Cover;
  /** Road sample index of each stream crossing. */
  fords: number[];
  start: { x: number; z: number; yaw: number };
  /** Hollows that hold water (see `Mire`), and stones to ride over: x, z, radius, height. */
  pools?: Float32Array; stones?: Float32Array;
  /** Set when this is a random hillclimb instead. */
  hill?: Hill;
  /** Name of the stretch of road at a point, or undefined off the road. */
  where(x: number, z: number): string | undefined;
}

/** Height of the bare cone at a distance from the top, before any hills are added. */
const cone = (r: number) => {
  r = Math.max(0, r - 26); // a small flat top to start from
  const u = clamp((Math.sqrt(r * r + 55 * 55) - 55) / (PEAK.spread - 60), 0, 1);
  return 24 + PEAK.rise * (1 - u) ** 1.3;
};
const radiusAt = (h: number) => { let a = 0, b = PEAK.spread; for (let i = 0; i < 24; i++) { const c = (a + b) / 2; if (cone(c) > h) a = c; else b = c; } return (a + b) / 2; };

/** One side of the loop, top to bottom, as angle and distance from the top. Angles run from -swing (north) to +swing (south). */
function zigzag({ swing, grade, seed }: { swing: number; grade: number; seed: number }) {
  const noise = makeNoise(seed), out: [number, number, boolean][] = [[-0.38, 45, false], [-0.16, 80, false]], ds = 30; // a wide arc off the summit
  let h = cone(103), a = 0.13, dir = 1, s = 0;
  for (let i = 0; i < 900; i++) {
    const r = radiusAt(h), edge = Math.min(swing + 0.2 * (1 - smoothstep(100, 700, r)), 560 / r), left = (edge - a * dir) * r;
    if (dir > 0 && s === 0 && h < 215) break; // last leg: head for the valley road
    if (left < ds) { // hairpin
      const end = edge * dir;
      out.push([end - (dir * 10) / r, r, false], [end + (dir * 10) / r, r + 8, false], [end + (dir * 10) / r, r + 28, false], [end - (dir * 10) / r, r + 36, false]);
      h = cone(r + 38); a = end - (dir * 38) / r; dir = -dir; s = 0;
      continue;
    }
    // Wander, but come out of and into the hairpins straight.
    const free = smoothstep(20, 130, s) * smoothstep(50, 160, left);
    out.push([a, r + free * 13 * noise(i * 0.31, seed, 2), false]);
    h = Math.max(h - grade * ds, 58);
    a += (dir * ds) / r; s += ds;
  }
  const r0 = radiusAt(h), a0 = a, far = 1.42;
  for (let q = 0; q <= 30; q++) { const u = q / 30; out.push([lerp(a0, far, u), lerp(r0, PEAK.spread - 95, smoothstep(0, 0.8, u)) + 26 * Math.sin(u * 13) * smoothstep(0, 0.2, u), u > 0.5]); }
  return out;
}

/** Closed Catmull-Rom through both sides of the mountain, joined over the top and along the lake, resampled to even steps. */
function trace(): Sample[] {
  const at3 = (side: 1 | -1) => ([a, r, paved]: [number, number, boolean]): [number, number, boolean] => [PEAK.x + side * r * Math.cos(a), PEAK.z + r * Math.sin(a), paved];
  const route = [[0, PEAK.z, false] as [number, number, boolean], ...zigzag(SIDES.east).map(at3(1)), ...zigzag(SIDES.west).map(at3(-1)).reverse()];
  const n = route.length, px: number[] = [], pz: number[] = [], sec: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map((k) => route[(i + k + n) % n]);
    // Centripetal spacing, so uneven points never make a loop or a kink.
    const gap = (p: typeof a, q: typeof a) => Math.max(1e-3, Math.hypot(q[0] - p[0], q[1] - p[1]) ** 0.5), t1 = gap(a, b), t2 = t1 + gap(b, c), t3 = t2 + gap(c, d);
    for (let k = 0; k < 24; k++) {
      const t = t1 + ((t2 - t1) * k) / 24;
      const f = (e: 0 | 1) => {
        const A = (a[e] * (t1 - t) + b[e] * t) / t1, B = (b[e] * (t2 - t) + c[e] * (t - t1)) / (t2 - t1), C = (c[e] * (t3 - t) + d[e] * (t - t2)) / (t3 - t2);
        return ((A * (t2 - t) + B * t) / t2 * (t2 - t) + (B * (t3 - t) + C * (t - t1)) / (t3 - t1) * (t - t1)) / (t2 - t1);
      };
      px.push(f(0)); pz.push(f(1)); sec.push(b[2]);
    }
  }
  const m = px.length, at = [0];
  for (let i = 1; i <= m; i++) at.push(at[i - 1] + Math.hypot(px[i % m] - px[i - 1], pz[i % m] - pz[i - 1]));
  const count = Math.round(at[m] / STEP), out: Sample[] = [];
  for (let i = 0, k = 0; i < count; i++) {
    const s = (i / count) * at[m];
    while (at[k + 1] < s) k++;
    const u = (s - at[k]) / (at[k + 1] - at[k]), j = (k + 1) % m;
    out.push({ x: lerp(px[k], px[j], u), z: lerp(pz[k], pz[j], u), tx: 0, tz: 0, h: 0, grade: 0, bank: 0, section: 0, half: sec[k] ? ROAD : TRAIL, paved: sec[k] });
  }
  out.forEach((p, i) => {
    const a = out[(i + count - 1) % count], b = out[(i + 1) % count], l = Math.hypot(b.x - a.x, b.z - a.z);
    p.tx = (b.x - a.x) / l; p.tz = (b.z - a.z) / l;
  });
  return out;
}

/** Weighted average round a closed ring of values. */
function smoothRing(v: number[], reach: number) {
  const n = v.length;
  return v.map((_, i) => { let s = 0, w = 0; for (let k = -reach; k <= reach; k++) { const a = 1 - Math.abs(k) / (reach + 1); s += a * v[(i + k + n) % n]; w += a; } return s / w; });
}

/** `wild`: the second land generator. Same mountain and the same route, but rough, wet and with far more varied woods. */
export function buildMountain(t: Terrain, seed = 5, wild = false): Mountain & { road: Road } {
  t.reset(CELLS, 1);
  const { n, heights, surfaces } = t, noise = makeNoise(seed), half = CELLS / 2;

  // ---- lie of the land: one big mountain with ribs and gullies, a valley round it, a lake to the south
  const land = (x: number, z: number) => {
    const dx = x - PEAK.x, dz = z - PEAK.z, r = Math.hypot(dx, dz), body = smoothstep(90, 420, r) * (1 - smoothstep(1350, 1750, r));
    let h = cone(r) - 16 * smoothstep(-1200, 1500, z) * smoothstep(1300, 1700, r);
    h += body * (noise(x / 420, z / 420, 2) * 40 + (0.5 - Math.abs(noise(x / 190 + 4, z / 190, 2))) * 26 + noise(x / 75, z / 75 + 9, 2) * 6);
    h += noise(x / 60, z / 60 + 5, 2) * 1.8;
    // Foothills hide the edges of the world.
    const rim = Math.max(smoothstep(1720, 2048, Math.abs(x)) * (1 - smoothstep(1350, 1650, z)), smoothstep(-1700, -2048, z));
    h += rim * (190 + 110 * noise(x / 170, z / 170, 3));
    return lerp(h, LAKE - 3, smoothstep(SHORE - 50 + 45 * noise(x / 260, 3, 2), SHORE + 110, z));
  };
  // Worked out every 4 m and filled in smoothly: the big shapes don't need more.
  const C = 4, cn = CELLS / C + 3, coarse = new Float32Array(cn * cn);
  for (let j = 0; j < cn; j++) for (let i = 0; i < cn; i++) coarse[j * cn + i] = land((i - 1) * C - half, (j - 1) * C - half);
  const w = [0, 1, 2, 3].map((k) => { const u = k / C, a = 1 - u; return [(a * a * a) / 6, (3 * u * u * u - 6 * u * u + 4) / 6, (-3 * u * u * u + 3 * u * u + 3 * u + 1) / 6, (u * u * u) / 6]; });
  const row = new Float32Array(cn);
  for (let j = 0; j < n; j++) {
    const cj = Math.min(Math.floor(j / C), cn - 4), wj = w[(j - cj * C) % C];
    for (let i = 0; i < cn; i++) row[i] = wj[0] * coarse[cj * cn + i] + wj[1] * coarse[(cj + 1) * cn + i] + wj[2] * coarse[(cj + 2) * cn + i] + wj[3] * coarse[Math.min(cj + 3, cn - 1) * cn + i];
    for (let i = 0; i < n; i++) {
      const ci = Math.min(Math.floor(i / C), cn - 4), wi = w[(i - ci * C) % C];
      heights[j * n + i] = wi[0] * row[ci] + wi[1] * row[ci + 1] + wi[2] * row[ci + 2] + wi[3] * row[ci + 3];
    }
  }
  const ground = (x: number, z: number) => heights[clamp(Math.round(z + half), 0, n - 1) * n + clamp(Math.round(x + half), 0, n - 1)];

  // ---- streams: roll downhill from each spring to the lake
  const streams: Stream[] = (wild ? WILD_SPRINGS : SPRINGS).map(([angle, far], q) => {
    const s: Stream = { x: [], z: [], bed: [], wide: [] };
    let x = PEAK.x + far * Math.cos(angle), z = PEAK.z + far * Math.sin(angle), dx = Math.cos(angle), dz = Math.sin(angle), bed = Infinity;
    for (let i = 0; i < 1700 && z < half - 4; i++) {
      bed = Math.min(bed - 0.004, ground(x, z) - 1.3);
      s.x.push(x); s.z.push(z); s.bed.push(Math.max(bed, LAKE - 1.2));
      if (bed < LAKE - 1.2) break;
      const e = 14, gx = ground(x - e, z) - ground(x + e, z), gz = ground(x, z - e) - ground(x, z + e), g = Math.hypot(gx, gz) + 2;
      const wind = 0.5 * noise(i / 14, q * 7.7, 2);
      // Off the mountain first, then along the valley to the lake.
      const ox = x - PEAK.x, oz = z - PEAK.z, or = Math.hypot(ox, oz), low = smoothstep(1450, 1680, or);
      const ax = dx * 3 + (gx / g) * 0.9 + wind + 0.5 * (1 - low) * (ox / or) - 0.9 * low * smoothstep(1640, 1800, Math.abs(x)) * Math.sign(x), az = dz * 3 + (gz / g) * 0.9 + 0.5 * (1 - low) * (oz / or) + 0.9 * low, l = Math.hypot(ax, az);
      dx = ax / l; dz = az / l; x = clamp(x + dx * 3, -half + 40, half - 40); z += dz * 3;
    }
    return s;
  });

  // ---- road height: the ground, smoothed until it flows, then dipped to meet each stream
  const line = trace(), m = line.length;
  // Ease the width in and out where dirt meets pavement.
  smoothRing(line.map((p) => p.half), 6).forEach((v, i) => { line[i].half = v; });
  const raw = line.map((p) => ground(p.x, p.z)), smooth = smoothRing(smoothRing(raw, 45), 30), rolling = smoothRing(smoothRing(raw, 9), 6);
  // The road is graded smooth; the trail takes the hill as it comes.
  const paved = smoothRing(line.map((p) => +p.paved), 25), natural = raw.map((_, i) => lerp(rolling[i], smooth[i], paved[i]));
  // Where each stream meets the road: road sample, stream, point along the stream.
  const meets: [number, number, number][] = [];
  streams.forEach((s, q) => {
    for (let i = 1; i < s.x.length; i++) {
      const mx = (s.x[i] + s.x[i - 1]) / 2, mz = (s.z[i] + s.z[i - 1]) / 2, ex = s.x[i] - s.x[i - 1], ez = s.z[i] - s.z[i - 1];
      for (let k = 0; k < m; k++) {
        const a = line[k], b = line[(k + 1) % m];
        if (Math.abs(a.x - mx) > 6 || Math.abs(a.z - mz) > 6) continue;
        const side = (p: Sample) => (p.x - s.x[i]) * ez - (p.z - s.z[i]) * ex, along = (px: number, pz: number) => (px - a.x) * (b.z - a.z) - (pz - a.z) * (b.x - a.x);
        if (side(a) * side(b) <= 0 && along(s.x[i], s.z[i]) * along(s.x[i - 1], s.z[i - 1]) <= 0) meets.push([k, q, i]);
      }
    }
  });
  streams.forEach((s, q) => { s.wide = s.x.map((_, i) => { let d = 9, wide = FORD; for (const k of meets) if (k[1] === q) { const e = Math.abs(k[2] - i); if (e < d) { d = e; wide = line[k[0]].paved ? FORD_ROAD : FORD; } } return lerp(wide, BED + 1.5, smoothstep(2, 5, d)); }); });
  const fords = meets.map((q) => q[0]), bends = smoothRing(line.map((p, i) => { const q = line[(i + 4) % m]; return Math.abs(p.tx * q.tz - p.tz * q.tx) / (4 * STEP); }), 7);
  // Hairpins are flatter than the straights between them.
  const steps = line.map((_, i) => lerp(lerp(GRADE.trail, GRADE.hairpin, smoothstep(0.02, 0.05, bends[i])), GRADE.road, paved[i]) * STEP);
  const level = () => {
    let h = natural.slice();
    for (const [k, q, i] of meets) {
      const drop = streams[q].bed[i] - h[k], r = Math.min(Math.floor(Math.max(24, Math.abs(drop) * (paved[k] > 0.5 ? 18 : 9)) / STEP), (m >> 1) - 1);
      for (let o = -r; o <= r; o++) h[(k + o + m) % m] += drop * Math.cos((o / r) * (Math.PI / 2)) ** 2;
    }
    // Hold the grade: split the difference between the lowest and highest road that never exceeds it...
    const low = h.slice(), high = h.slice();
    for (let i = 0; i < m * 2; i++) { const a = i % m, b = (i + 1) % m, g = steps[a]; low[b] = Math.min(low[b], low[a] + g); high[b] = Math.max(high[b], high[a] - g); }
    for (let i = m * 2; i > 0; i--) { const a = i % m, b = (i - 1) % m, g = steps[a]; low[b] = Math.min(low[b], low[a] + g); high[b] = Math.max(high[b], high[a] - g); }
    h = h.map((_, i) => {
      let v = (low[i] + high[i]) / 2;
      // ...but always meet the water, with a short flat floor.
      for (const [k, q, j] of meets) { const d = Math.abs(i - k), far = Math.max(0, Math.min(d, m - d) - 2) * steps[k]; v = clamp(v, streams[q].bed[j] - far, streams[q].bed[j] + far); }
      return v;
    });
    const tight = smoothRing(h, 4), loose = smoothRing(h, 7);
    h = h.map((_, i) => lerp(tight[i], loose[i], paved[i]));
    // Smoothing lifts the bottom of each dip a little. Put it back on the stream bed.
    for (const [k, q, i] of meets) { const lift = h[k] - streams[q].bed[i]; for (let o = -12; o <= 12; o++) h[(k + o + m) % m] -= lift * Math.cos((o / 12) * (Math.PI / 2)) ** 2; }
    return h;
  };
  /** Ground height once the road is cut in: `d` from the road's middle, at `road` height there. */
  const cutting = (was: number, road: number, d: number, half: number) => { const soft = (half - TRAIL) / (ROAD - TRAIL); return lerp(road, was, smoothstep(half + 0.5 + 0.4 * soft, Math.min(REACH - 2, half + 3 + 4 * soft + Math.abs(was - road) * (1.7 + 0.5 * soft)), d)); };
  // A road cutting beside a stream would leave it hanging in the air, and lowering the
  // stream lowers the fords. Let the two settle against each other.
  const nearRoad = streams.map((s) => s.x.map((x, i) => { let d = REACH, o = -1; line.forEach((p, k) => { const e = Math.hypot(p.x - x, p.z - s.z[i]); if (e < d) { d = e; o = k; } }); return [d, o]; }));
  let h = level();
  for (let round = 0; round < 6; round++) {
    let moved = 0;
    streams.forEach((s, q) => s.bed.forEach((was, i) => {
      const [d, o] = nearRoad[q][i];
      let bed = i ? Math.min(was, s.bed[i - 1] - 0.004) : was;
      if (o >= 0) bed = Math.min(bed, cutting(ground(s.x[i], s.z[i]), h[o], d, line[o].half) - 0.9 * smoothstep(line[o].half + 1, line[o].half + 6, d));
      s.bed[i] = Math.max(bed, Math.min(was, LAKE - 1.2)); moved = Math.max(moved, was - s.bed[i]);
    }));
    h = level();
    if (moved < 0.05) break;
  }
  const turn = smoothRing(line.map((p, i) => { const q = line[(i + 1) % m]; return Math.asin(clamp(p.tx * q.tz - p.tz * q.tx, -1, 1)) / STEP; }), 8);
  line.forEach((p, i) => { p.h = h[i]; p.grade = (h[(i + 1) % m] - h[(i + m - 1) % m]) / (2 * STEP); 
    // Lean the road into the corner, but keep fords and the start level.
    let near = Math.min(i, m - i); for (const f of fords) { const d = Math.abs(i - f); near = Math.min(near, d, m - d); }
    p.bank = clamp(turn[i] * (p.paved ? 3.2 : 4), p.paved ? -0.07 : -0.24, p.paved ? 0.07 : 0.24) * smoothstep(4, 16, near);
  });

  // ---- carve the road in, cutting and filling as far out as the slope needs
  const away = new Float32Array(n * n).fill(REACH), owner = new Int16Array(n * n).fill(-1);
  line.forEach((p, q) => {
    const ci = Math.round(p.x + half), cj = Math.round(p.z + half), R = REACH;
    for (let j = Math.max(0, cj - R); j <= Math.min(n - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(n - 1, ci + R); i++) {
      const dx = i - half - p.x, dz = j - half - p.z;
      if (Math.abs(dx * p.tx + dz * p.tz) > 1.6 + 0.12 * Math.abs(dz * p.tx - dx * p.tz)) continue;
      const d = Math.sqrt(dx * dx + dz * dz), k = j * n + i;
      if (d < away[k]) { away[k] = d; owner[k] = q; }
    }
  });
  const rough = (x: number, z: number) => noise(x / 8, z / 8, 2) * 0.16;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, o = owner[k], x = i - half, z = j - half;
    if (o < 0) { heights[k] += rough(x, z); continue; }
    const p = line[o], dx = x - p.x, dz = z - p.z, side = dz * p.tx - dx * p.tz, d = Math.abs(side);
    const H = p.half, soft = (H - TRAIL) / (ROAD - TRAIL), road = p.h + p.grade * (dx * p.tx + dz * p.tz) - p.bank * clamp(side, -H - 1, H + 1);
    const cut = smoothstep(H + 0.5, H + 5, d), bumps = (1 - soft) * noise(x / 5, z / 5, 2) * 0.07; // a trail is never quite flat
    heights[k] = cutting(heights[k], road, d, H) + rough(x, z) * cut + bumps * (1 - cut) - 0.12 * soft * smoothstep(H, H + 1.5, d) * (1 - cut);
    if (p.paved) { if (d < H) surfaces[k] = TARMAC; else if (d < H + 1.1) surfaces[k] = GRAVEL; }
    else {
      // Ragged edges, with stony and sandy patches.
      const edge = H + 0.35 * noise(x / 4, z / 4 + 40, 2), patch = noise(x / 60, z / 60 - 30, 2);
      if (d < edge) surfaces[k] = patch > 0.42 ? GRAVEL : DIRT;
    }
  }

  // ---- cut the stream beds, leaving the road where it already dips to them
  const wet = new Float32Array(n * n).fill(99), water = new Float32Array(n * n).fill(-1e9);
  for (const s of streams) for (let q = 0; q < s.x.length; q++) {
    const R = 22, ci = Math.round(s.x[q] + half), cj = Math.round(s.z[q] + half), a = Math.max(0, q - 1), b = Math.min(s.x.length - 1, q + 1);
    const l = Math.hypot(s.x[b] - s.x[a], s.z[b] - s.z[a]) || 1, tx = (s.x[b] - s.x[a]) / l, tz = (s.z[b] - s.z[a]) / l, fall = (s.bed[b] - s.bed[a]) / l;
    for (let j = Math.max(0, cj - R); j <= Math.min(n - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(n - 1, ci + R); i++) {
      const dx = i - half - s.x[q], dz = j - half - s.z[q], al = dx * tx + dz * tz;
      if (Math.abs(al) > 2.6) continue;
      const k = j * n + i, d = Math.abs(dz * tx - dx * tz), far = Math.hypot(d, al);
      if (far < wet[k]) { wet[k] = far; water[k] = s.bed[q] + al * fall + DEPTH; }
      const bank = d < BED ? 0 : d < BED + 1.4 ? (d - BED) * 0.3 : 0.42 + (d - BED - 1.4) * 0.6;
      const cut = Math.min(heights[k], s.bed[q] + al * fall + bank), near = owner[k] < 0 ? TRAIL : line[owner[k]].half;
      heights[k] = lerp(heights[k], cut, smoothstep(near + 0.2, near + (near > 2.5 ? 4 : 1.8), away[k]));
    }
  }
  for (let k = 0; k < wet.length; k++) {
    if (heights[k] < LAKE - 0.02) surfaces[k] = WATER;
    else if (heights[k] < water[k] - 0.02 && wet[k] < (owner[k] >= 0 && away[k] < line[owner[k]].half + 2 ? (line[owner[k]].paved ? FORD_ROAD : FORD) : BED + 1)) surfaces[k] = STREAM;
    else if (wet[k] < BED + 2.2 && surfaces[k] === 0) surfaces[k] = GRAVEL;
  }

  // ---- wear and weather: the trail breaks up, and water stands wherever it can
  const pools: number[] = [], stones: number[] = [], plot: Plot = { x0: -half, z0: -half, n, heights, surfaces };
  if (wild) {
    const a0 = line.findIndex((p) => p.paved), a1 = line.reduce((a, p, i) => (p.paved ? i : a), a0), onTrail = (k: number) => owner[k] >= 0 && !line[owner[k]].paved;
    for (const [from, to] of [[0, a0 - 1], [a1 + 1, m - 1]]) {
      const run = line.slice(from, to + 1), len = (run.length - 1) * STEP, wets = fords.filter((f) => f >= from && f <= to).map((f) => (f - from) * STEP);
      const free = (s: number) => { let v = smoothstep(0, 26, Math.min(s, len - s)); for (const f of wets) v = Math.min(v, smoothstep(9, 17, Math.abs(s - f))); return v; };
      stones.push(...roughen(plot, { x: run.map((p) => p.x), z: run.map((p) => p.z), s: run.map((_, i) => i * STEP), h: run.map((p) => p.h), half: TRAIL }, { id: `mountain${from ? 'west' : 'east'}`, bad: 0.8, free, ours: onTrail }));
      const r = mulberry(seed + 900 + from);
      for (let s = 30 + r() * 20; s < len - 20;) {
        const a = r(), b = r(), c = r(), big = c < 0.12, long = big ? 5.5 + a * 3 : 1.7 + a * a * 5, at = Math.round(s / STEP); s += 13 + r() * 36; let i = at;
        for (let q = -8; big && q <= 8; q++) if (run[at + q] && Math.abs(run[at + q].grade) < Math.abs(run[i].grade)) i = at + q; // the big ones find the flattest place nearby
        const p = run[i]; if (free(i * STEP) < 1 || Math.abs(p.grade) > (big ? 0.085 : 0.09)) continue;
        if (hollow(plot, pools, p.x, p.z, p.tx, p.tz, long, big ? TRAIL + 0.9 + b : Math.min(TRAIL + 0.3 + b * 0.6, long * 1.1), big ? DEEP + 0.04 + b * 0.2 : 0.06 + long * 0.055 + b * 0.04, (k) => surfaces[k] !== STREAM && surfaces[k] !== WATER)) s += long * 2;
      }
    }
    const r = mulberry(seed + 950); // and in the woods
    for (let q = 0; q < 9000; q++) { const x = (r() * 2 - 1) * (half - 30), z = (r() * 2 - 1) * (half - 30), a = 1.8 + r() ** 2 * 4.5, turn = r() * 6.283, deep = 0.18 + 0.05 * a; if (z < PEAK.z + 30 && Math.abs(x) < 330) continue; /* Summit Drop comes down here, and must be the same for everyone */ hollow(plot, pools, x, z, Math.cos(turn), Math.sin(turn), a, a * 0.75, deep, (k) => surfaces[k] === 0 && (owner[k] < 0 || away[k] > line[owner[k]].half + 2) && wet[k] > BED + 4 && heights[k] > LAKE + 0.6); }
    for (let k = 0; k < wet.length; k++) if (wet[k] < BED + 4.5 && surfaces[k] === 0) { const v = noise((k % n) / 4, Math.floor(k / n) / 4 + 70, 2) - (wet[k] - BED - 2) * 0.14; if (v > 0.08) surfaces[k] = GRAVEL; else if (v < -0.45) surfaces[k] = 8; } // ragged banks
  }

  // ---- names, and what grows where
  line.forEach((p, i) => { p.section = p.paved ? 0 : p.h > 640 ? 1 : p.h > 520 ? 2 : (p.h > 360 ? 3 : p.h > 180 ? 4 : 5) + (i > m / 2 ? 3 : 0); });
  const patches = makeNoise(seed + 70), y = (k: number) => heights[k], idx = (x: number, z: number) => clamp(Math.round(z + half), 0, n - 1) * n + clamp(Math.round(x + half), 0, n - 1);
  const meadow = meadowMap(patches);

  // One byte per square metre: taken by the trail, water or another tree.
  const taken = new Uint8Array(n * n);
  for (let k = 0; k < taken.length; k++) {
    const o = owner[k];
    if ((o >= 0 && away[k] < line[o].half + (line[o].paved ? 2.6 : 1.1)) || wet[k] < BED + 1.4 || heights[k] < LAKE + 0.5 || (wild && surfaces[k] === 7)) taken[k] = 1;
  }
  const claim = (x: number, z: number, room: number) => {
    const R = Math.ceil(room), ci = Math.round(x + half), cj = Math.round(z + half);
    for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) if (a * a + b * b <= room * room) { const i = ci + a, j = cj + b; if (i >= 0 && j >= 0 && i < n && j < n) taken[j * n + i] = 1; }
  };
  /** Is the trail at least `room` clear of here? */
  const clear = (k: number, room: number) => owner[k] < 0 || away[k] > line[owner[k]].half + room;

  const rnd = mulberry(seed + 40), plants: Plant[] = [], trees = new TreeSet(CELLS);
  const [PINE, SPRUCE, FIR, GIANT, MAPLE, BIRCH, SNAG] = SPECIES.map((_, i) => i);
  /** Which tree suits this spot: broadleaves low down, giants in their groves, hardy spruce up high. */
  const pick = (x: number, z: number, h: number) => {
    const q = rnd(), grove = patches(x / 210 + 50, z / 210, 2), stand = patches(x / 130, z / 130 + 80, 2);
    if (q < 0.025) return SNAG;
    if (h > 520) return q < 0.7 ? SPRUCE : FIR;
    if (h > 130 && h < 400 && grove > 0.12) return q < 0.42 ? GIANT : q < 0.8 ? FIR : SPRUCE;
    if (h < 230 - stand * 90) return stand > 0.05 ? (q < 0.75 ? BIRCH : MAPLE) : q < 0.6 ? MAPLE : q < 0.8 ? BIRCH : PINE;
    return stand > 0.1 ? (q < 0.7 ? SPRUCE : PINE) : q < 0.62 ? PINE : q < 0.9 ? FIR : BIRCH;
  };
  const plantTree = (x: number, z: number) => {
    if (Math.abs(x) > half - 6 || Math.abs(z) > half - 6) return;
    const k = idx(x, z);
    if (taken[k]) return;
    const h = y(k), wood = (1 - meadow(x, z)) * (1 - smoothstep(560, 625, h));
    const w = wild ? woodAt(x, z) : undefined;
    if (rnd() > (w ? wood * w.share : wood)) return;
    const kind = pick(x, z, h), sp = SPECIES[kind], size = (0.7 + rnd() ** 1.5 * 0.75) * (w ? w.age : 1) * (1 - 0.45 * smoothstep(440, 620, h));
    // Low boughs would hang across the trail, so those trees stand further back.
    if (!clear(k, (kind === SPRUCE || kind === FIR ? 0.9 + 0.55 * sp.far.w * size : 1.9 + sp.trunk * size) + (kind === GIANT ? 0.9 : 0))) return;
    trees.add(x, z, size, rnd() * 6.283, kind);
    claim(x, z, kind === GIANT ? 4.4 * size : 1.5 + 0.9 * size);
  };
  // Thick along the trail, where you see it, then the rest of the mountain.
  for (const p of line) for (let q = 0; q < (p.paved ? 11 : 15); q++) {
    const d = (p.half + 2 + 78 * rnd() ** 1.5) * (rnd() < 0.5 ? -1 : 1), a = (rnd() - 0.5) * 3;
    plantTree(p.x - p.tz * d + p.tx * a, p.z + p.tx * d + p.tz * a);
  }
  for (let i = 0; i < 230000; i++) plantTree((rnd() * 2 - 1) * half, (rnd() * 2 - 1) * half);
  if (wild) { // young growth in the thickets, and brush along the edges and the trail
    const young = (x: number, z: number, more: number) => {
      if (Math.abs(x) > half - 6 || Math.abs(z) > half - 6) return; const k = idx(x, z), h = y(k), a = rnd(), b = rnd(), c = rnd(); if (taken[k] || h > 600) return;
      const w = woodAt(x, z), open = meadow(x, z); if (a > (0.8 * w.brush + more) * (1 - 0.85 * open) + 1.6 * open * (1 - open)) return;
      const bush = b < 0.45, kind = bush ? KIND.bush : pick(x, z, h), size = bush ? 0.5 + c * 1.1 : 0.16 + c ** 1.6 * 0.32; if (kind === GIANT || kind === SNAG || !clear(k, bush ? 0.5 : 0.6 + 0.55 * SPECIES[kind].far.w * size)) return;
      trees.add(x, z, size, rnd() * 6.283, kind); claim(x, z, bush ? 0.8 : 0.9);
    };
    for (const p of line) for (let q = 0; q < 9; q++) { const d = (p.half + 0.8 + 34 * rnd() ** 1.7) * (rnd() < 0.5 ? -1 : 1), a = (rnd() - 0.5) * 3; young(p.x - p.tz * d + p.tx * a, p.z + p.tx * d + p.tz * a, 0.12); }
    for (let i = 0; i < 90000; i++) young((rnd() * 2 - 1) * half, (rnd() * 2 - 1) * half, 0);
    // Outcrops, each with its rubble, and rocks down every stream.
    const rock = (x: number, z: number, s: number, gap: number) => { if (Math.abs(x) > half - 8 || Math.abs(z) > half - 8) return; const k = idx(x, z); if (clear(k, gap + s * 0.6) && heights[k] > LAKE + 0.3) trees.add(x, z, s, rnd() * 6.283, KIND.boulder); };
    for (let q = 0; q < 1500; q++) { const x = (rnd() * 2 - 1) * half, z = (rnd() * 2 - 1) * half, big = 1.6 + rnd() ** 2 * 5; for (let c = 0, count = 5 + rnd() * 9; c < count; c++) { const a = rnd() * 6.283, d = c ? big * (0.4 + rnd() * 1.6) : 0; rock(x + Math.cos(a) * d, z + Math.sin(a) * d, c ? 0.3 + rnd() ** 2 * big * 0.5 : big, 1); } }
    for (const s of streams) for (let q = 0; q < s.x.length; q++) for (let c = 0; c < 3; c++) rock(s.x[q] + (rnd() - 0.5) * 9, s.z[q] + (rnd() - 0.5) * 9, 0.3 + rnd() ** 2 * 1.6, 0.9);
    trees.solid = true;
  }
  trees.finish();

  const put = (kind: Plant['kind'], x: number, z: number, scale: number, gap: number) => {
    if (Math.abs(x) > half - 8 || Math.abs(z) > half - 8) return;
    const k = idx(x, z);
    if (clear(k, gap) && heights[k] > LAKE + 0.3 && !(kind === 'bush' && taken[k])) plants.push({ x, z, scale, rot: rnd() * 6.28, kind });
  };
  for (const p of line) if (rnd() < 0.55) { const d = (p.half + 1 + 30 * rnd() ** 1.6) * (rnd() < 0.5 ? -1 : 1), s = 0.4 + rnd() ** 2 * 1.5; put(p.h > 560 || rnd() < 0.4 ? 'rock' : 'bush', p.x - p.tz * d, p.z + p.tx * d, s, 0.7 + s * 0.7); }
  for (let i = 0; i < 9000; i++) { const x = (rnd() * 2 - 1) * half, z = (rnd() * 2 - 1) * half, high = smoothstep(480, 640, y(idx(x, z))); if (rnd() < 0.25 + high) put('rock', x, z, 0.7 + rnd() ** 2 * (2 + 3 * high), 4); }
  for (const s of streams) for (let q = 0; q < s.x.length; q++) if (rnd() < 0.8) put('rock', s.x[q] + (rnd() - 0.5) * 12, s.z[q] + (rnd() - 0.5) * 12, 0.3 + rnd() * 0.9, 1.4);

  dressGround(t, meadow, patches, wild);

  // ---- the paved part, for drawing
  const first = line.findIndex((p) => p.paved), last = line.reduce((a, p, i) => (p.paved ? i : a), first), count = last - first + 1, pts = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) { pts[i * 2] = line[first + i].x; pts[i * 2 + 1] = line[first + i].z; }
  const road: Road = { name: MOUNTAIN_NAME, rank: 6, half: ROAD, surface: TARMAC, oneway: false, line: pts, junction: new Uint8Array(count) };
  for (const f of fords) for (let q = -4; q <= 4; q++) if (f + q >= first && f + q <= last) road.junction[f + q - first] = 1; // no paint under water
  t.setObstacles([]);
  t.findObstacles = trees.finder();
  t.changed();
  return { road, line, streams, plants, trees, fords, pools: wild ? Float32Array.from(pools) : undefined, stones: wild ? Float32Array.from(stones) : undefined, cover: covering(meadow, wild), start: { x: line[0].x, z: line[0].z, yaw: Math.atan2(-line[0].tz, line[0].tx) }, where: naming(line, owner, n) };
}

const NAMES = ['Lakeside road', 'The summit', 'Alpine ridge', 'Spruce descent', 'Giant grove', 'Birch woods', 'Dark timber', 'Cathedral trees', 'Old maples'];
// These live outside the builder so the big working arrays above can be freed.
function naming(line: Sample[], owner: Int16Array, n: number) {
  return (x: number, z: number) => {
    const k = clamp(Math.round(z + n / 2), 0, n - 1) * n + clamp(Math.round(x + n / 2), 0, n - 1), p = line[owner[k]];
    return p && Math.abs((z - p.z) * p.tx - (x - p.x) * p.tz) < p.half + 3 ? NAMES[p.section] : undefined;
  };
}
type Noise = ReturnType<typeof makeNoise>;
/** 1 in open meadow, 0 in the woods. */
function meadowMap(noise: Noise) {
  return (x: number, z: number) => Math.max(smoothstep(0.34, 0.46, noise(x / 230 - 20, z / 230, 2)) * 0.98, 0.9 * smoothstep(1230, 1330, z) * smoothstep(-0.25, 0.1, noise(x / 160, z / 160 + 7, 2)));
}
function covering(meadow: ReturnType<typeof meadowMap>, wild: boolean): Cover {
  return (x, z, y, out) => {
    const open = Math.max(meadow(x, z), wild ? woodAt(x, z).glade * 0.85 : 0), high = smoothstep(560, 640, y);
    out.tall = open * (1 - high); out.fern = (1 - open) * (1 - smoothstep(430, 540, y)) * 0.75;
    out.grass = Math.max(open, 0.62, high * 0.9); out.flower = Math.max(open * 0.6, high * 0.45, 0.06);
  };
}
/** Needles under the trees, bare rock and old snow up high. */
function dressGround(t: Terrain, meadow: ReturnType<typeof meadowMap>, noise: Noise, wild: boolean) {
  t.tone = (x, z, y, up, c, _far, surface) => {
    if (surface !== 0) return;
    const mix = (r: number, g: number, b: number, k: number) => { c[0] += (r - c[0]) * k; c[1] += (g - c[1]) * k; c[2] += (b - c[2]) * k; };
    const spot = noise(x / 26, z / 26, 2);
    mix(0.13, 0.12, 0.055, (1 - meadow(x, z)) * (wild ? 1 - 0.8 * woodAt(x, z).glade : 1) * clamp(0.7 + spot * 0.8, 0.2, 0.95) * (1 - smoothstep(1500, 1560, z)));
    const rock = Math.max(smoothstep(560, 690, y + spot * 60) * 0.7, smoothstep(0.84, 0.7, up) * smoothstep(150, 420, y));
    mix(0.3, 0.29, 0.28, rock);
    mix(0.86, 0.9, 0.95, smoothstep(0.18, 0.3, noise(x / 38 + 9, z / 38, 3)) * smoothstep(610, 660, y));
  };
}
