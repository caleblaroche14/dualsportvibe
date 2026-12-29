import { clamp, lerp, smoothstep } from '../physics/math';
import type { Obstacle } from '../physics/world';
import { SHORT_HILLS } from '../race/challenge';
import type { Course, CourseSample, Gate } from '../race/course';
import { makeNoise, mulberry, type Plant } from './demoTrack';
import { courseOf, type Design } from './hillDesign';
import { LAKE, type Cover, type Mountain, type Sample, type Stream } from './mountain';
import { LANDS, woodAt } from './rough';
import type { Terrain } from './terrain';
import { KIND, TreeSet } from './trees';

const CELLS = 4096, CELL = 0.5, HALF_MAP = (CELLS * CELL) / 2, GRAVEL = 3, SAND = 2, WATER = 5, STREAM = 6, MUD = 7, SOFT = 8, DIRT = 1;
/** Where the hill starts to rise, in z. Up is north (minus z). */
export const FOOT = 620;
const BASE = 3, RUN_IN = 45, TOP = 46;
/** Half widths of the climb, of the easier way round the wall, and of the creek bed. */
const HALF = 5, EASY = 3.2, BED = 1.6;
const DEPTH = 0.2;

/** Trouble on the way up. `spine`: a thin strip with a drop on both sides. `shelf`: washed out, all but a ledge down one side. `gone`: washed out right across. `tilt`: leans off to one side. */
export interface Trouble { kind: 'spine' | 'shelf' | 'gone' | 'tilt'; from: number; to: number; /** How deep, or how far over it leans. */ deep: number; side: 1 | -1; /** Half the width left to ride on. */ half: number }
export interface HillPlan {
  seed: number; name: string; theme: Theme;
  /** Length on the flat from foot to top, and how high the top stands over the foot (m). */
  long: number; rise: number;
  /** Middle of the climb at a distance `u` from the foot. */
  middle(u: number): number;
  /** Height of the plain hill, and of the climb with its ledges and dips, `u` from the foot. */
  hill(u: number): number; climb(u: number): number;
  /** Flat spots to catch your breath, the last steep pitch, and where the creek crosses. */
  benches: [number, number][]; wall: [number, number]; fords: number[]; ledges: number[]; /** From, to, and how thickly strewn (1 = the usual). */ rocks: [number, number, number?][];
  trouble: Trouble[];
  /** Pitches and flat spots in order: length, grade, flat. */
  pieces: [number, number, boolean][];
  /** The rest is only for hills built by hand. What it was built from, where the mud holes are, what the ground is, and boulders in the way: distance, how far off the middle, size. */
  design?: Design; bogs?: number[]; ground?(u: number): number | undefined; boulders?: [number, number, number][];
  /** Half the width of the climb at `u`, and how far to the side the best line runs. */
  half(u: number): number; best(u: number): number;
  /** The side the easier line past the wall is on. */
  easy: 1 | -1 | 0;
}
export interface Theme { name: string; trees: [number, number][]; thick: number; dirt: number; ground?: [number, number, number]; grass: number; flower: number }
export const THEMES: Theme[] = [
  { name: 'pine', trees: [[KIND.pine, 5], [KIND.spruce, 3], [KIND.fir, 2], [KIND.snag, 0.3]], thick: 1, dirt: DIRT, grass: 0.7, flower: 0.12 },
  { name: 'autumn', trees: [[KIND.autumn, 5], [KIND.maple, 2], [KIND.birch, 2], [KIND.oak, 1], [KIND.pine, 1]], thick: 0.9, dirt: DIRT, ground: [0.2, 0.15, 0.06], grass: 0.65, flower: 0.08 },
  { name: 'alpine', trees: [[KIND.aspen, 4], [KIND.fir, 4], [KIND.larch, 2]], thick: 0.7, dirt: DIRT, grass: 0.85, flower: 0.5 },
  { name: 'desert', trees: [[KIND.juniper, 5], [KIND.cactus, 2], [KIND.sage, 5]], thick: 0.28, dirt: SAND, ground: [0.46, 0.3, 0.17], grass: 0.12, flower: 0.05 },
  { name: 'meadow', trees: [[KIND.oak, 4], [KIND.maple, 3], [KIND.bush, 4]], thick: 0.25, dirt: DIRT, grass: 0.95, flower: 0.7 },
];
const FIRST = ['Widow', 'Goat', 'Thunder', 'Broken Axle', 'Rattlesnake', 'Devil', 'Black Bear', 'Lost Boot', 'Hangman', 'Crow', 'Moose', 'Iron'], LAST = ['Hill', 'Ridge', 'Bluff', 'Knob', 'Climb', 'Face', 'Ladder', 'Mountain'];

/** Height at every distance from the foot, given the grade of each half metre. Corners are eased over a few metres. */
export function profile(long: number, grades: number[]) {
  const raw = [BASE]; for (const g of grades) raw.push(Math.max(BASE, raw[raw.length - 1] + g / 2));
  const at = (v: number[], q: number) => { const k = clamp(q * 2, 0, v.length - 1), i = Math.min(v.length - 2, Math.floor(k)); return lerp(v[i], v[i + 1], k - i); };
  const soft = (r: number) => (q: number) => { let s = 0, w = 0; for (let k = -r; k <= r; k++) { const a = 1 - Math.abs(k) / (r + 1); s += a * at(raw, q + k); w += a; } return s / w; };
  const table = Array.from({ length: (long + 400) * 2 }, (_, i) => soft(5)(i / 2 - 200));
  return (q: number) => { const k = clamp((q + 200) * 2, 0, table.length - 1.001), i = Math.floor(k); return lerp(table[i], table[i + 1], k - i); };
}
/** 1 between a and b, easing off outside. */
export const inside = (q: number, a: number, b: number, ease: number) => smoothstep(a - ease, a + ease * 0.4, q) * (1 - smoothstep(b - ease * 0.4, b + ease, q));
/** How far to the side the best line runs, past the washouts that leave a shelf. */
export const bestLine = (trouble: Trouble[]) => (q: number) => { let s = 0; for (const o of trouble) if (o.kind === 'shelf') s += o.side * (3 - o.half) * inside(q, o.from - 5, o.to + 3, 11); return s; };
export const HILL = { base: BASE, half: HALF, top: TOP };

export { SHORT_HILLS };
/** Everything about a hill that's decided by its number alone. */
export function planHill(seed: number): HillPlan {
  const rnd = mulberry(seed * 7919 + 13), noise = makeNoise(seed + 3);
  // ---- pitches that get steeper, with a flat spot after each, then the wall
  const pieces: [number, number, boolean][] = [], count = seed > SHORT_HILLS ? 6 + Math.floor(rnd() * 2) : 9 + Math.floor(rnd() * 3), hard = rnd();
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    pieces.push([50 + rnd() * 38, 0.3 + 0.17 * t + (rnd() - 0.3) * 0.1 + hard * 0.04, false], [15 + rnd() * 8, 0.03 + rnd() * 0.03, true]);
  }
  pieces.push([26 + rnd() * 16, 0.55 + hard * 0.07 + rnd() * 0.03, false]);
  const long = Math.round(pieces.reduce((s, p) => s + p[0], 0)), benches: [number, number][] = [], grades: number[] = [];
  let u = 0; for (const [l, g, flat] of pieces) { if (flat) benches.push([u, u + l]); while (grades.length < (u + l) * 2) grades.push(g); u += l; }
  const wall: [number, number] = [long - pieces[pieces.length - 1][0], long];
  const hill = profile(long, grades);
  // ---- the creek crosses at some of the flat spots; the rest hold bogs
  const fords = benches.slice(0, -1).filter((_, i) => i === 0 || rnd() < 0.42).slice(0, 5).map(([a, b]) => a + (b - a) * 0.45);
  const trouble: Trouble[] = [], ledges: number[] = [], rocks: [number, number][] = [];
  pieces.reduce((q, [l, , flat], i) => {
    const last = i === pieces.length - 1;
    if (!flat && i > 0 && !last) {
      // Every pitch after the first has something wrong with it, and every hill has a spine and a washout.
      const high = i / pieces.length, add = (a0: number, room: number) => {
      const n = trouble.length, kind = n === 0 ? (hard < 0.5 ? 'spine' : 'gone') : n === 1 ? (hard < 0.5 ? 'shelf' : 'spine') : (['spine', 'shelf', 'gone', 'tilt', 'spine'] as const)[Math.floor(rnd() * 5)];
      const long = kind === 'gone' ? 12 + rnd() * 5 : kind === 'shelf' ? 13 + rnd() * 9 : 16 + rnd() * 16, a = a0 + 4 + rnd() * Math.max(0, room - long - 9), side = rnd() < 0.5 ? 1 : -1;
      trouble.push({ kind, from: a, to: Math.min(a + long, a0 + room - 3), side, deep: kind === 'spine' ? 2.5 + high * 3 + rnd() * 3 : kind === 'shelf' ? 1.1 + high * 0.8 + rnd() * 1.1 : kind === 'gone' ? 0.6 + high * 0.35 + rnd() * 0.35 : 0.1 + rnd() * 0.09, half: kind === 'spine' ? 0.95 - high * 0.35 + rnd() * 0.35 : kind === 'shelf' ? 0.85 - high * 0.25 + rnd() * 0.3 : 3 });
      };
      // Higher up there's often a second one straight after.
      // The last pitch before the wall ends clean, where the easier line sets off.
      const room = i === pieces.length - 3 ? l - 24 : l;
      if (room > 62 && rnd() < 0.35 + high * 0.6) { add(q, room / 2); add(q + room / 2, room / 2); } else add(q, room);
      if (rnd() < 0.45) rocks.push([q + 10, q + 10 + Math.min(l - 18, 18 + rnd() * 16)]); else for (let e = q + 12 + rnd() * 8; e < q + l - 10; e += 13 + rnd() * 12) if (!trouble.some((o) => o.kind !== 'tilt' && e > o.from - 6 && e < o.to + 6)) ledges.push(e); }
    return q + l;
  }, 0);
  if (!rocks.length) rocks.push([12, 34]);
  const steps = ledges.map(() => 0.16 + rnd() * 0.16), waves = rnd() < 0.6;
  const climb = (q: number) => {
    let h = hill(q);
    for (let i = 0; i < ledges.length; i++) { const d = q - ledges[i]; if (d > -7 && d < 1) h += steps[i] * (d < 0 ? -smoothstep(-7, 0, d) : -(1 - smoothstep(0, 1, d))); } // worn down below, then a step up
    if (waves && q > 8 && q < 40) h += 0.17 * (1 - Math.cos(((q - 8) / 8) * Math.PI * 2)); // rollers to begin with
    return h;
  };
  // ---- how wide it is: full width where it's flat, narrower as it climbs, and down to nothing much at a spine
  const usual = 1.9 + rnd() * 1.1, wander = rnd() * 90;
  const half = (q: number) => {
    let w = Math.max(1.1, usual + noise(q / 26 + wander, 5, 2) * 2.4); w = lerp(w, HALF, Math.max(1 - smoothstep(-2, 16, q), smoothstep(long - 3, long + 6, q)));
    for (const [a, b] of benches) w = lerp(w, HALF, inside(q, a, b, 6));
    for (const o of trouble) if (o.kind === 'spine') w = lerp(w, o.half, inside(q, o.from, o.to, 6)); else w = lerp(w, Math.max(w, 3), inside(q, o.from, o.to, 5));
    return w;
  };
  const best = bestLine(trouble);
  const sway = 20 + rnd() * 22, shift = rnd() * 50, middle = (q: number) => sway * noise(q / 170 + shift, seed % 97, 1) * 1.4 * smoothstep(-20, 90, q);
  return { seed, name: `${FIRST[Math.floor(rnd() * FIRST.length)]} ${LAST[Math.floor(rnd() * LAST.length)]}`, theme: THEMES[Math.floor(rnd() * THEMES.length)], long, rise: hill(long + 20) - BASE, middle, hill, climb, benches, wall, fords, ledges, rocks, trouble, pieces, half, best, easy: rnd() < 0.5 ? 1 : -1 };
}

export interface Hill { /** The plain lie of the land, before anything is cut into it. */ land(x: number, z: number): number; plan: HillPlan; course: Course; pools: Float32Array; /** Stones to ride over: x, z, radius, height. */ stones: Float32Array; pond: { x: number; z: number; r: number } }

/** Scratch space for drafts, so building many a second doesn't pile up garbage. */
let damp: Uint8Array | undefined;
/** Drafts only fill in this far to either side of the climb (m). */
export const DRAFT = 112;
/**
 * Build a hill into `t`, from its number or a plan. The same number always gives the same hill.
 * Drafts are for the hill builder: the same ground, but only near the climb, and `live` ones leave out trees and boulders too.
 */
export function buildHill(t: Terrain, what: number | HillPlan, draft?: 'live' | 'still'): Mountain & { hill: Hill } {
  const p = typeof what === 'number' ? planHill(what) : what, { seed } = p;
  if (draft && t.cells === CELLS && t.cell === CELL) t.tone = t.findObstacles = undefined; else t.reset(CELLS, CELL);
  const { n, heights, surfaces } = t, noise = makeNoise(seed + 11), rnd = mulberry(seed + 77), zOf = (u: number) => FOOT - u;
  const mids = new Float64Array(n * 2 + 2).fill(NaN), X = (z: number) => { const k = (z + HALF_MAP) / CELL; if (k !== (k | 0) || k < 0 || k >= mids.length) return p.middle(FOOT - z); const m = mids[k]; return m === m ? m : (mids[k] = p.middle(FOOT - z)); }, pondSide = rnd() < 0.5 ? 1 : -1, pond = { x: pondSide * (84 + rnd() * 20), z: FOOT + 62, r: 36 + rnd() * 16 }, top = p.hill(p.long + 60);

  // ---- lie of the land: the climb runs up its middle, shoulders fall away, hills stand all round
  const land = (x: number, z: number) => {
    const d = Math.abs(x - X(z)), out = smoothstep(10, 90, d), u = FOOT - z + out * 34 * noise(x / 120, z / 120 + 7, 2), over = Math.max(0, u - p.long - TOP - 14);
    let h = p.hill(u); if (over) h = BASE + (top - BASE) * (1 - 0.72 * smoothstep(0, 420, over));
    h = BASE + (h - BASE) * (1 - 0.78 * smoothstep(120, 640, d + 26 * noise(x / 90 + 30, z / 90, 2)));
    h += out * (noise(x / 105 + 9, z / 105, 3) * 15 * smoothstep(FOOT + 60, FOOT - 80, z) + noise(x / 38, z / 38 + 3, 2) * 2.2);
    const edge = smoothstep(790, 1015, Math.max(Math.abs(x), Math.abs(z))); h += edge * (p.rise * 0.4 + 55 * noise(x / 150 + 2, z / 150, 3));
    h = Math.max(h, BASE - 1.4);
    const w = Math.hypot(x - pond.x, z - pond.z) / (pond.r * (1 + 0.28 * noise(x / 30, z / 30 + 20, 2)));
    return lerp(LAKE - 2.6, h, smoothstep(0.55, 1.35, w));
  };
  // Worked out every 4 m and filled in smoothly.
  const zEnd = draft ? Math.max(-HALF_MAP, FOOT - p.long - 230) : -HALF_MAP, zStart = draft ? FOOT + 190 : HALF_MAP;
  const C = 8, cn = CELLS / C + 3, coarse = new Float32Array(cn * cn), row = new Float32Array(cn);
  for (let j = 0; j < cn; j++) for (let i = 0; i < cn; i++) { const x = (i - 1) * C * CELL - HALF_MAP, z = (j - 1) * C * CELL - HALF_MAP; if (!draft || (Math.abs(x - X(z)) < DRAFT + 14 && z > zEnd - 14 && z < zStart + 14)) coarse[j * cn + i] = land(x, z); }
  const w4 = Array.from({ length: C }, (_, k) => { const u = k / C, a = 1 - u; return [(a * a * a) / 6, (3 * u * u * u - 6 * u * u + 4) / 6, (-3 * u * u * u + 3 * u * u + 3 * u + 1) / 6, (u * u * u) / 6]; });
  const first0 = Math.max(0, Math.round((zEnd + HALF_MAP) / CELL)), last0 = Math.min(n - 1, Math.round((zStart + HALF_MAP) / CELL)), span = (j: number): [number, number] => { if (!draft) return [0, n - 1]; const m = (X(j * CELL - HALF_MAP) + HALF_MAP) / CELL; return [Math.max(0, Math.ceil(m - DRAFT / CELL)), Math.min(n - 1, Math.floor(m + DRAFT / CELL))]; };
  const wet = draft ? (damp ??= new Uint8Array(n * n)) : new Uint8Array(n * n);
  for (let j = first0; j <= last0; j++) {
    const [i0, i1] = span(j); if (draft) { surfaces.fill(0, j * n + i0 - 40, j * n + i1 + 40); wet.fill(0, j * n + i0 - 40, j * n + i1 + 40); }
    const cj = Math.min(Math.floor(j / C), cn - 4), a = w4[(j - cj * C) % C];
    for (let i = Math.floor(i0 / C); i <= Math.min(cn - 1, Math.floor(i1 / C) + 4); i++) row[i] = a[0] * coarse[cj * cn + i] + a[1] * coarse[(cj + 1) * cn + i] + a[2] * coarse[(cj + 2) * cn + i] + a[3] * coarse[(cj + 3) * cn + i];
    for (let i = i0; i <= i1; i++) { const ci = Math.min(Math.floor(i / C), cn - 4), b = w4[(i - ci * C) % C]; heights[j * n + i] = b[0] * row[ci] + b[1] * row[ci + 1] + b[2] * row[ci + 2] + b[3] * row[ci + 3]; }
  }
  const idx = (x: number, z: number) => clamp(Math.round((z + HALF_MAP) / CELL), 0, n - 1) * n + clamp(Math.round((x + HALF_MAP) / CELL), 0, n - 1), ground = (x: number, z: number) => heights[idx(x, z)];

  // ---- the creek zigzags down across the climb and into the pond
  let side = (p.fords.length % 2 ? -pondSide : pondSide) as number;
  const fords = [...p.fords].sort((a, b) => b - a), way: [number, number][] = [], spot = (u: number, off: number) => way.push([p.middle(u) + off, zOf(u)]);
  if (fords.length) { spot(fords[0] + 85, side * 74); spot(fords[0] + 48, side * 52); } else for (let q = Math.min(p.long * 0.6, 300); q > 50; q -= 45) spot(q, side * (56 + 12 * noise(q / 40, 8, 1))); // never crosses, just keeps you company
  for (const u of fords) { spot(u + 9, side * 30); spot(u + 2.2, side * 10); spot(u - 2.2, -side * 10); spot(u - 10, -side * 30); side = -side; const next = fords[fords.indexOf(u) + 1] ?? 6; for (let q = u - 50; q > next + 45; q -= 45) spot(q, side * (46 + 12 * noise(q / 40, 8, 1))); }
  spot(6, side * 50); way.push([pond.x, pond.z - pond.r * 0.75], [pond.x, pond.z]);
  const curve: [number, number][] = [];
  for (let i = 0; i + 1 < way.length; i++) { const [a, b, c, d] = [way[Math.max(0, i - 1)], way[i], way[i + 1], way[Math.min(way.length - 1, i + 2)]], L = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1, ta = L / (Math.hypot(c[0] - a[0], c[1] - a[1]) || 1), tb = L / (Math.hypot(d[0] - b[0], d[1] - b[1]) || 1);
    for (let k = 0; k < 40; k++) { const u = k / 40, u2 = u * u, u3 = u2 * u, f = (e: 0 | 1) => (2 * u3 - 3 * u2 + 1) * b[e] + (u3 - 2 * u2 + u) * (c[e] - a[e]) * ta + (3 * u2 - 2 * u3) * c[e] + (u3 - u2) * (d[e] - b[e]) * tb; curve.push([f(0), f(1)]); } }
  const creek: Stream = { x: [], z: [], bed: [], wide: [] };
  for (let i = 1, s = 0, want = 0, bed = Infinity; i < curve.length; i++) {
    const [a, b] = [curve[i - 1], curve[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (want <= s + l) { const f = l ? (want - s) / l : 0, x = lerp(a[0], b[0], f), z = lerp(a[1], b[1], f), near = Math.abs(x - X(z)); bed = Math.min(bed - 0.004, ground(x, z) - 0.75); creek.x.push(x); creek.z.push(z); creek.bed.push(Math.max(bed, LAKE - 1.2)); creek.wide.push(lerp(3.6, BED + 0.9, smoothstep(HALF, HALF + 5, near))); want += 3; }
    s += l;
  }
  /** The climb's height, dipped to meet the creek. */
  const meets = fords.map((u) => { let best = 0, d = 1e9; creek.x.forEach((x, i) => { const e = Math.hypot(x - p.middle(u), creek.z[i] - zOf(u)); if (e < d) { d = e; best = i; } }); return { u: FOOT - creek.z[best], bed: creek.bed[best] }; });
  const course = (u: number) => { let h = p.climb(u); for (const m of meets) { const drop = m.bed - p.climb(m.u), r = 8 + Math.abs(drop) * 5, d = Math.abs(u - m.u); if (d < r) h += drop * Math.cos((d / r) * (Math.PI / 2)) ** 2; } return h; };
  const gentle = (u: number) => { let s = 0; for (let k = -24; k <= 24; k += 3) s += p.hill(u + k); return s / 17; };
  const H: number[] = [], G: number[] = [], M: number[] = [], W: number[] = [], len = (p.long + TOP + RUN_IN + 60) * 4; for (let i = 0; i < len; i++) { const u = i / 4 - RUN_IN - 30; H.push(course(u)); G.push(gentle(u)); M.push(p.middle(u)); W.push(p.half(u)); }

  // ---- cut the climb: ragged edges, ruts, rock, soft stretches
  const { dirt } = p.theme, ruts = [noise, makeNoise(seed + 21), makeNoise(seed + 22)], bypass = (u: number) => smoothstep(p.wall[0] - 34, p.wall[0] - 14, u) * smoothstep(p.wall[1] + 34, p.wall[1] + 16, u);
  const bumps: { x: number; z: number; r: number; h: number }[] = [], plants: Plant[] = [], stones: Obstacle[] = [];
  const j0 = Math.floor((zOf(p.long + TOP + 10) + HALF_MAP) / CELL), j1 = Math.ceil((FOOT + RUN_IN + 14 + HALF_MAP) / CELL);
  for (let j = j0; j <= j1; j++) {
    const z = j * CELL - HALF_MAP, u = FOOT - z, k0 = Math.round((u + RUN_IN + 30) * 4), h = H[k0], g = G[k0], hw = W[k0], cx = M[k0], by = bypass(u), ends = smoothstep(-RUN_IN - 12, -RUN_IN - 2, u) * smoothstep(p.long + TOP + 9, p.long + TOP, u);
    const steep = (H[k0 + 8] - H[k0 - 8]) / 4, soft = noise(u / 34, seed % 31, 2), line = ruts.map((q, i) => (i - 1) * 2.4 + 1.5 * q(u / 40 + 5 * i, 3, 1));
    const here = p.trouble.map((o) => [o, smoothstep(o.from - 4, o.from + 2, u) * (1 - smoothstep(o.to - 2, o.to + 4, u))] as const).filter((o) => o[1] > 0), brook = here.length ? creek.x.flatMap((x, i) => (Math.abs(creek.z[i] - z) < 18 ? [[x, creek.z[i]]] : [])) : [];
    const laid = p.ground?.(u);
    for (let i = Math.floor((cx - 40 + HALF_MAP) / CELL); i <= (cx + 40 + HALF_MAP) / CELL; i++) {
      const x = i * CELL - HALF_MAP, d = x - cx, a = Math.abs(d), k = j * n + i, was = heights[k], e = d * p.easy;
      if ((a > 22 || !here.length) && !by && a > hw + 3 + Math.abs(was - h) * 1.7) continue; // out of reach of everything below
      const rag = noise(x / 3.5, z / 3.5, 2);
      let v = lerp(h, was, smoothstep(hw + 0.4, hw + 3 + Math.abs(was - h) * 1.7, a)), on = a < hw + rag * Math.min(0.8, hw * 0.3), torn = false;
      if (by > 0) { const q = Math.abs(e - 11.5), f = 1 - smoothstep(EASY, EASY + 2 + Math.abs(g - v) * 0.8, q); if (e > HALF + 1) { v = lerp(v, g, f * by); on ||= q < EASY + rag * 0.5 && by > 0.3; } }
      if (on) { v += noise(x / 2.6, z / 2.6 + 50, 2) * 0.05; if (a < hw) for (const r of line) v -= 0.1 * smoothstep(0.08, 0.3, steep) * Math.exp(-(((d - r) / 0.42) ** 2)); }
      let dry = 1; if (brook.length) { let q = 1e9; for (const [bx, bz] of brook) q = Math.min(q, (bx - x) ** 2 + (bz - z) ** 2); dry = smoothstep(5, 17, Math.sqrt(q)); } // don't dig under the creek
      for (const [o, f0] of here) {
        const f = o.kind === 'tilt' ? f0 : f0 * dry, s = d * o.side;
        if (o.kind === 'spine') { const cut = smoothstep(hw + 0.15, hw + 2.6 + o.deep * 0.5, a) * (1 - smoothstep(8, 21, a)); v -= f * o.deep * cut * (0.85 + rag * 0.4); if (cut > 0.05 && cut < 0.97 && a < 9 && rag > -0.2) torn = true; }
        else if (o.kind === 'shelf') { // the shelf runs down one side; everything else has slumped into a gully
          const edge = 3 - 2 * o.half + rag * 0.25, cut = smoothstep(edge + 0.1, edge - 1.1, s) * (1 - smoothstep(4, 9, -s)); v -= f * o.deep * cut * (0.8 + 0.45 * noise(x / 2.2, z / 5, 2)); if (cut > 0.1 && f > 0.3 && a < 7) torn = true;
        } else if (o.kind === 'gone') { const c = Math.max(0, Math.sin(clamp((u - o.from) / (o.to - o.from), 0, 1) * Math.PI)) ** 2 * (1 - smoothstep(7, 14, a)); v -= o.deep * c * (0.9 + 0.35 * noise(x / 3, z / 9 + 40, 1)); if (c > 0.12) torn = true; }
        else v += f * o.deep * s * (1 - smoothstep(hw + 1, hw + 7, a));
      }
      if (torn) { v += rag * 0.09; on = true; }
      heights[k] = lerp(was, v, ends);
      if (on && ends > 0.5) surfaces[k] = laid !== undefined && !(torn && rag > 0.12) ? laid : torn ? (rag > 0.12 ? GRAVEL : rag < -0.2 ? SOFT : dirt) : soft + rag * 0.25 > 0.27 && steep < 0.42 ? SOFT : noise(x / 14 + 60, z / 14, 2) > 0.33 ? GRAVEL : dirt;
    }
  }
  const wetAt = (u: number, room: number) => meets.some((m) => Math.abs(m.u - u) < room);
  /** Low rocks set into the ground: the ground itself bulges, and the stone you see sits on the bulge. */
  for (const [a, b, thick = 1] of p.rocks) for (let q = 0, m = Math.round((b - a) * 3.4 * thick); q < m; q++) {
    const u = a + rnd() * (b - a), off = (rnd() * 2 - 1) * (p.half(u) + 0.6), r = 0.42 + rnd() * 0.4, x = p.middle(u) + off, z = zOf(u);
    if (wetAt(u, 7) || p.trouble.some((o) => o.kind !== 'tilt' && u > o.from - 3 && u < o.to + 3) || bumps.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + r + 0.25)) continue;
    bumps.push({ x, z, r, h: 0.09 + r * 0.17 });
  }
  // Rubble in the washouts, off the best line where there is one.
  for (const o of p.trouble) if (o.kind === 'gone' || o.kind === 'shelf') for (let q = 0; q < 26; q++) {
    const u = o.from + rnd() * (o.to - o.from), off = (rnd() * 2 - 1) * 5, r = 0.3 + rnd() * 0.4, x = p.middle(u) + off, z = zOf(u);
    if ((o.kind === 'shelf' && Math.abs(off - p.best(u)) < o.half + 0.8) || bumps.some((e) => Math.hypot(e.x - x, e.z - z) < e.r + r + 0.3)) continue;
    bumps.push({ x, z, r, h: 0.07 + r * 0.15 });
  }
  for (const o of bumps) {
    for (let j = Math.floor((o.z - 1.6 + HALF_MAP) / CELL); j <= (o.z + 1.6 + HALF_MAP) / CELL; j++) for (let i = Math.floor((o.x - 1.6 + HALF_MAP) / CELL); i <= (o.x + 1.6 + HALF_MAP) / CELL; i++) { const d = Math.hypot(i * CELL - HALF_MAP - o.x, j * CELL - HALF_MAP - o.z) / o.r; heights[j * n + i] += o.h * Math.exp(-d * d * 1.1); if (d < 1) surfaces[j * n + i] = GRAVEL; }
  }

  // ---- creek bed, pond, and the mud where the creek leaves the climb wet
  creek.x.forEach((sx, q) => {
    const a = Math.max(0, q - 1), b = Math.min(creek.x.length - 1, q + 1), l = Math.hypot(creek.x[b] - creek.x[a], creek.z[b] - creek.z[a]) || 1, tx = (creek.x[b] - creek.x[a]) / l, tz = (creek.z[b] - creek.z[a]) / l, fall = (creek.bed[b] - creek.bed[a]) / l;
    for (let j = Math.max(0, Math.floor((creek.z[q] - 14 + HALF_MAP) / CELL)); j <= Math.min(n - 1, (creek.z[q] + 14 + HALF_MAP) / CELL); j++) for (let i = Math.max(0, Math.floor((sx - 14 + HALF_MAP) / CELL)); i <= Math.min(n - 1, (sx + 14 + HALF_MAP) / CELL); i++) {
      const x = i * CELL - HALF_MAP, z = j * CELL - HALF_MAP, dx = x - sx, dz = z - creek.z[q], al = dx * tx + dz * tz; if (Math.abs(al) > 1.8) continue;
      const d = Math.abs(dz * tx - dx * tz), k = j * n + i, bed = creek.bed[q] + al * fall, off = Math.abs(x - X(z)), free = smoothstep(HALF - 2, HALF + 0.6, off), bank = d < BED ? 0 : 0.5 * (d - BED) + 0.02;
      heights[k] = lerp(heights[k], Math.min(heights[k], bed + bank), free);
      if (d < (off < HALF + 1 ? 3.2 : BED + 0.9) && heights[k] < bed + DEPTH - 0.02) { surfaces[k] = STREAM; wet[k] = 1; } else if (d < BED + 2 && !wet[k]) { if (surfaces[k] === 0) surfaces[k] = GRAVEL; if (d < BED + 1.4) wet[k] = Math.max(wet[k], 1); }
    }
  });
  const pools: number[] = [];
  /** A hollow across the climb with a level lip, so it holds water. */
  const bog = (u: number, hl: number, wide: number, off: number) => {
    const x0 = p.middle(u) + off, z0 = zOf(u); let lip = Infinity; for (let q = -hl; q <= hl; q += 0.5) lip = Math.min(lip, course(u + q));
    const depth = 0.24 + rnd() * 0.16;
    for (let j = Math.floor((z0 - hl * 1.4 + HALF_MAP) / CELL); j <= (z0 + hl * 1.4 + HALF_MAP) / CELL; j++) for (let i = Math.floor((x0 - wide * 1.4 + HALF_MAP) / CELL); i <= (x0 + wide * 1.4 + HALF_MAP) / CELL; i++) {
      const e = Math.hypot((j * CELL - HALF_MAP - z0) / hl, (i * CELL - HALF_MAP - x0) / wide), k = j * n + i; if (e >= 1.35) continue;
      if (e < 1) heights[k] = Math.min(heights[k], lip - depth * smoothstep(1, 0.35, e)); else heights[k] = Math.max(heights[k], lip + 0.02 * (1.35 - e));
      surfaces[k] = e < 1.03 ? MUD : surfaces[k] === 0 ? 0 : SOFT;
    }
    pools.push(x0, z0, 0, 1, hl, wide, lip, depth);
  };
  if (p.bogs) for (const u of p.bogs) bog(u, 3 + rnd() * 1.6, 3.4 + rnd() * 1.4, (rnd() - 0.5) * 2.6);
  else for (const [a, b] of p.benches) { const u = (a + b) / 2; if (!meets.some((m) => m.u > a - 3 && m.u < b + 3)) bog(u, 3 + rnd() * 1.6, 3.4 + rnd() * 1.4, (rnd() - 0.5) * 2.6); }
  bog(-24, 3.4, 3.2, pondSide * 1.8);
  for (const m of meets) for (let q = 0; q < 900; q++) { const u = m.u + 3.5 + rnd() * 7, x = p.middle(u) + (rnd() * 2 - 1) * HALF, k = idx(x, zOf(u)); if (surfaces[k] !== STREAM && surfaces[k] !== 0 && noise(x / 5, u / 5, 2) > -0.18) surfaces[k] = MUD; }
  for (let j = first0; j <= last0; j++) { const [a, b] = span(j); for (let k = j * n + a, e = j * n + b; k <= e; k++) if (heights[k] < LAKE - 0.02) surfaces[k] = WATER; }

  // ---- the line of the climb, its gates and its clock
  const line: Sample[] = [], first = -RUN_IN + 4, count = Math.floor(p.long + TOP - 6 - first);
  for (let i = 0; i <= count; i++) { const u = first + i, a = p.middle(u - 1), b = p.middle(u + 1), l = Math.hypot(b - a, 2), z = zOf(u); line.push({ x: p.middle(u), z, tx: (b - a) / l, tz: -2 / l, h: t.heightAt(p.middle(u), z), grade: (course(u + 1) - course(u - 1)) / l, bank: 0, section: 0, half: p.half(u), paved: false }); }
  const samples: CourseSample[] = line.map((q) => ({ x: q.x, z: q.z, tx: q.tx, tz: q.tz, h: q.h, bank: 0, half: q.half })), gate = (u: number, half = 17): Gate => { const at = clamp(Math.round(u - first), 0, count), q = line[at]; return { x: q.x, z: q.z, tx: q.tx, tz: q.tz, half, at }; };
  const run: Course = { id: p.design ? `hill-own-${courseOf(p.design)}` : `hill-${seed}`, name: p.name, line: samples, jumps: [], gates: [gate(-7), ...p.benches.map(([, b]) => gate(b - 2.5)), gate(p.long + 16)], start: { x: line[6].x, z: line[6].z, yaw: Math.atan2(-line[6].tz, line[6].tx) }, carve() {}, near: (x, z, room) => { const u = FOOT - z; return u > first - room && u < p.long + TOP + room && Math.abs(x - X(z)) < HALF + room; } };

  // ---- trees, boulders and brush
  const trees = new TreeSet(CELLS * CELL), taken = new Uint8Array(n * n), { theme } = p, all = theme.trees.reduce((s, q) => s + q[1], 0);
  const keepOut = (x: number, z: number, room: number) => { const u = FOOT - z, d = x - X(z); return u > -RUN_IN - 16 && u < p.long + TOP + 12 && (Math.abs(d) < Math.max(3, p.half(u)) + room || (bypass(u) > 0 && Math.abs(d * p.easy - 11.5) < EASY + room)); };
  const patch = makeNoise(seed + 90), glade = (x: number, z: number) => smoothstep(0.24, 0.42, patch(x / 95, z / 95, 2));
  if (draft !== 'live') for (let q = 0; q < 80000; q++) {
    const near = rnd() < 0.4, z = near ? zOf(rnd() * (p.long + 160) - 100) : (rnd() * 2 - 1) * (HALF_MAP - 6), x = near ? X(z) + (rnd() < 0.5 ? -1 : 1) * (9 + 75 * rnd() ** 1.4) : (rnd() * 2 - 1) * (HALF_MAP - 6), k = idx(x, z);
    if (draft && (Math.abs(x - X(z)) > DRAFT - 4 || z < zEnd + 4 || z > zStart - 4)) continue;
    if (rnd() > theme.thick * (1 - glade(x, z)) || taken[k] || wet[k] || heights[k] < LAKE + 0.5) continue;
    let r = rnd() * all, kind = theme.trees[0][0]; for (const [c, s] of theme.trees) { kind = c; if ((r -= s) < 0) break; }
    const size = 0.6 + rnd() ** 1.5 * 0.65; if (keepOut(x, z, 3.2 + size * 1.6)) continue;
    trees.add(x, z, size, rnd() * 6.283, kind);
    const R = Math.ceil((1.3 + size) / CELL), ci = k % n, cj = Math.floor(k / n); for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) if (a * a + b * b <= R * R) { const u = ci + a, v = cj + b; if (u >= 0 && v >= 0 && u < n && v < n) taken[v * n + u] = 1; }
  }
  // The wild land thins the woods into glades and packs them into thickets. It has its own dice, so the hill itself never changes.
  if (LANDS.version > 1 && draft !== 'live') {
    const own = mulberry(seed + 4001); trees.finish(); trees.remove((x, z) => own() > woodAt(x, z).share * 0.9 + 0.1); for (let i = 0; i < trees.count; i++) { const o = i * 5, a = woodAt(trees.data[o], trees.data[o + 1]).age; trees.data[o + 2] *= keepOut(trees.data[o], trees.data[o + 1], 14) ? Math.min(1, a) : a; } // never closer in on the trail
    for (let q = 0; q < 30000; q++) {
      const near = own() < 0.5, z = near ? zOf(own() * (p.long + 160) - 100) : (own() * 2 - 1) * (HALF_MAP - 6), x = near ? X(z) + (own() < 0.5 ? -1 : 1) * (6 + 60 * own() ** 1.5) : (own() * 2 - 1) * (HALF_MAP - 6), k = idx(x, z), w = woodAt(x, z), a = own(), b = own(), c = own(); let r = own() * all, kind = theme.trees[0][0];
      if ((draft && (Math.abs(x - X(z)) > DRAFT - 4 || z < zEnd + 4 || z > zStart - 4)) || taken[k] || wet[k] || heights[k] < LAKE + 0.5 || a > w.brush * Math.min(1, theme.thick + 0.15) * 0.8) continue;
      for (const [e, s] of theme.trees) { kind = e; if ((r -= s) < 0) break; } const bush = b < 0.4; if (bush) kind = theme.name === 'desert' ? KIND.sage : KIND.bush; const size = bush ? 0.5 + c : 0.16 + c ** 1.6 * 0.34;
      if (kind !== KIND.snag && !keepOut(x, z, bush ? 1.4 + size * 2 : 6)) { trees.add(x, z, size, own() * 6.283, kind); taken[k] = 1; }
    }
  }
  /** Boulders are solid: `radius` metres across the middle. */
  const boulder = (x: number, z: number, r: number) => { const k = idx(x, z); if (wet[k] || heights[k] < LAKE - 0.5) return; plants.push({ x, z, scale: r * 1.9, rot: rnd() * 6.28, kind: 'rock' }); stones.push({ x, z, r: r * 0.85, h: r * 0.9, rock: true }); };
  for (const [u, off, r] of p.boulders ?? []) boulder(p.middle(u) + off, zOf(u), r);
  let clearTo = p.boulders ? Infinity : 34;
  for (let u = 14; u < p.long; u += 5) {
    const s = rnd() < 0.5 ? -1 : 1, off = HALF + 1.6 + rnd() ** 2 * 12, z = zOf(u), x = X(z) + s * off;
    if (rnd() < 0.62 && !keepOut(x, z, 1.4)) boulder(x, z, 0.45 + rnd() ** 2 * 1.3);
    // A few in the way, on the lower pitches, always with room to pass on both sides.
    if (u > clearTo && u < p.wall[0] - 12 && rnd() < 0.14 && p.half(u) > 2.4 && !p.trouble.some((o) => u > o.from - 10 && u < o.to + 8) && !wetAt(u, 9) && !p.benches.some(([a, b]) => u > a - 5 && u < b + 18)) { boulder(X(z) + (rnd() - 0.5) * 3, z, 0.4 + rnd() * 0.22); clearTo = u + 28; }
  }
  for (let q = 0; q < 1500; q++) { const x = (rnd() * 2 - 1) * 480, z = (rnd() * 2 - 1) * 800; if (draft && (draft === 'live' || Math.abs(x - X(z)) > DRAFT - 4 || z < zEnd + 4)) continue; if (!keepOut(x, z, 2)) { if (rnd() < 0.45) boulder(x, z, 0.4 + rnd() ** 3 * 2); else if (!wet[idx(x, z)] && ground(x, z) > LAKE + 0.4) plants.push({ x, z, scale: 0.5 + rnd() * 0.8, rot: rnd() * 6.28, kind: 'bush' }); } }
  creek.x.forEach((x, i) => { for (const s of [-1, 1]) if (rnd() < 0.6) { const px = x + s * (BED + 0.5 + rnd() * 1.6), pz = creek.z[i] + (rnd() - 0.5) * 3; if (!keepOut(px, pz, 0.6)) plants.push({ x: px, z: pz, scale: 0.35 + rnd() * 0.8, rot: rnd() * 6.28, kind: 'rock' }); } });

  // ---- what the bike can hit, and how the ground looks
  for (const q of plants) trees.add(q.x, q.z, q.scale, q.rot, q.kind === 'rock' ? KIND.boulder : theme.name === 'desert' ? KIND.sage : KIND.bush);
  trees.finish();
  const grid = new Map<number, Obstacle[]>(), trunks = trees.finder(), key = (x: number, z: number) => Math.floor(z / 8) * 65536 + Math.floor(x / 8), both = new Map<number, readonly Obstacle[]>();
  for (const o of stones) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = key(o.x + a * 8, o.z + b * 8), l = grid.get(k); if (l) l.push(o); else grid.set(k, [o]); }
  t.setObstacles([]);
  t.findObstacles = (x, z) => { const k = key(x, z), rocks = grid.get(k); if (!rocks) return trunks(x, z); let l = both.get(k); if (!l) both.set(k, (l = [...trunks(x, z), ...rocks])); return l; };
  t.tone = (x, z, _y, up, c, _far, surface) => {
    if (surface !== 0) return;
    const mix = (r: number, g: number, b: number, k: number) => { c[0] += (r - c[0]) * k; c[1] += (g - c[1]) * k; c[2] += (b - c[2]) * k; }, s = patch(x / 24, z / 24 + 9, 2);
    if (theme.ground) mix(...theme.ground, clamp(0.62 + s, 0.15, 0.95)); else mix(0.13, 0.12, 0.055, theme.thick * (1 - glade(x, z)) * clamp(0.6 + s, 0, 0.85));
    mix(0.33, 0.31, 0.28, smoothstep(0.84, 0.7, up) * 0.85);
  };
  const cover: Cover = (x, z, _y, out) => { const open = glade(x, z), s = clamp(0.8 + patch(x / 40 + 70, z / 40, 2), 0, 1.3); out.grass = clamp(theme.grass * s, 0, 1); out.tall = clamp((open * 0.8 + 0.12) * theme.grass * s, 0, 1); out.fern = (1 - open) * theme.thick * 0.5 * (theme.name === 'desert' ? 0 : 1); out.flower = clamp(theme.flower * s, 0, 1); };
  if (!draft) t.changed();
  return { line, streams: [creek], plants: [], trees, fords: meets.map((m) => Math.round(m.u - first)), cover, start: run.start, where: (x, z) => (run.near(x, z, 2) ? p.name : undefined), hill: { land, plan: p, course: run, pools: Float32Array.from(pools), stones: Float32Array.from(bumps.flatMap((o) => [o.x, o.z, o.r, o.h])), pond } };
}
