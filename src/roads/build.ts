import { clamp, smoothstep } from '../physics/math';
import { makeNoise } from '../world/demoTrack';
import { seeded, type RoadStyle } from './character';
import { LAND, type Cover } from './cover';
import { resample, type Dem } from './elevation';
import type { Frame } from './geo';
import { BANKS, dish, hollow, roughen, type Plot } from '../world/rough';
import { DEEP as WELL } from '../world/mire';
import { boxOf, meets, parseOsm, type Area, type AreaKind, type Box, type Brook, type Building, type Element, type Way } from './osm';

/** The ground is built in square pages this many metres across, one height a metre. */
export const PAGE = 1024;
/** Extra metres built round each page, so its edges match the next one's. */
export const APRON = 24;
const DIRT = 1, SAND = 2, GRAVEL = 3, TARMAC = 4, WATER = 5, STREAM = 6;
/** Water sits this far below its banks, and this deep. */
const DROP = 0.7, DEEP = 0.9, STREAM_DEEP = 0.16;

/** A finished road, for drawing and for naming where you are. */
export interface Road {
  name: string; rank: number; half: number; surface: number; oneway: boolean;
  /** x, z every couple of metres. */
  line: Float32Array;
  /** 1 where a junction interrupts the paint. */
  junction: Uint8Array;
  /** Metres of road before this piece, so dashes carry on across pages. */
  from?: number;
  legal?: string;
  style?: RoadStyle;
}

interface Line { way: Way; x: number[]; z: number[]; s: number[]; h: number[]; node: number[]; box: Box; done: boolean }
interface Flow { brook: Brook; x: number[]; z: number[]; bed: number[]; /** Width against the usual at each point. 0: no water. */ wide?: number[] }

/** A square of finished ground. Everything is n x n, from corner x0, z0, a metre apart. */
export interface Ground {
  x0: number; z0: number; n: number;
  heights: Float32Array; surfaces: Uint8Array;
  /** Metres to the nearest road's edge; FAR_OFF if none is close. */
  gap: Float32Array;
  /** Water level where there is standing water, else NaN. */
  level: Float32Array;
  roads: Road[]; flows: Flow[];
  /** Hollows that fill when it rains: see `Mire`. */
  pools: Float32Array;
  /** Stones set into the trails: x, z, radius, height. */
  stones: Float32Array;
}
export const FAR_OFF = 99;

/** All the map loaded so far around one starting point. Grows as you ride; what's already built never changes. */
export class Region {
  lines: Line[] = [];
  areas: Area[] = [];
  buildings: Building[] = [];
  coast = false;
  private flows: Flow[] = [];
  private brooks: Brook[] = [];
  private seen = new Set<string>();
  /** How many road ends meet at each node. */
  private uses = new Map<number, number>();
  /** `wild`: the second land generator, with rough trails, and streams the map leaves out. */
  constructor(readonly f: Frame, /** Real elevation of height 0. */ public base = 0, readonly wild = false) {}

  private sprung = new Set<string>();
  /**
   * Maps only show the bigger streams. This finds the small ones: from a scatter of springs, water runs down the real slopes until
   * it gathers in a fold of the land, and from there on it's a stream. The heights must be there for `REACH` metres round the box.
   */
  springs(box: Box, at: (x: number, z: number) => number) {
    if (!this.wild) return;
    const G = 190, far = SPRING_REACH + 40;
    for (let j = Math.floor((box[1] - far) / G); j * G <= box[3] + far; j++) for (let i = Math.floor((box[0] - far) / G); i * G <= box[2] + far; i++) {
      const id = `spring${i},${j}`; if (this.sprung.has(id)) continue; this.sprung.add(id);
      const r = seeded(id); if (r() < 0.12) continue;
      let x = (i + r()) * G, z = (j + r()) * G, dx = 0, dz = 0, run = 0; const turn = r() * 90, pts: [number, number][] = [], H = 6, E = 13;
      for (let q = 0; q < SPRING_REACH / H; q++) {
        const e = at(x + E, z), w = at(x - E, z), s = at(x, z + E), n = at(x, z - E), h = at(x, z), gx = (w - e) / (2 * E), gz = (n - s) / (2 * E), g = Math.hypot(gx, gz), fold = (e + w + s + n - 4 * h) / (E * E);
        if (g < 0.006 && (pts.length || q > 6)) break; // it soaks away on the flat
        if (!pts.length && fold > 0.0022 && g < 0.6) run = 1;
        const k = 0.42 + Math.min(0.4, g * 3), bend = SOFT(q / 5 + turn, turn, 2) * 0.55, ux = dx * (1 - k) + (gx / (g || 1)) * k - dz * bend, uz = dz * (1 - k) + (gz / (g || 1)) * k + dx * bend, l = Math.hypot(ux, uz) || 1;
        if (run) pts.push([x, z]);
        dx = ux / l; dz = uz / l; x += dx * H; z += dz * H;
      }
      if (pts.length >= 14) this.brooks.push({ id, pts, river: false, half: 0.75 + r() * 0.75, box: boxOf(pts.flat()), made: true });
    }
  }
  /** Where streams cross trails: distance along, how far the trail has to come down, over what length, and the stream. */
  private fords(l: Line, flows: Flow[]) {
    const out: { s: number; drop: number; r: number; x: number; z: number; bed: number; half: number }[] = [], w = l.way, end = l.s[l.s.length - 1];
    if (!this.wild || w.rank > 2 || w.surface === TARMAC || w.bridge) return out;
    for (const f of flows) if (!f.brook.river && meets(f.brook.box, l.box, 2)) for (let i = 0; i + 1 < f.x.length; i++) for (let q = 0; q + 1 < l.x.length; q++) {
      const ax = l.x[q], az = l.z[q], bx = l.x[q + 1] - ax, bz = l.z[q + 1] - az, cx = f.x[i] - ax, cz = f.z[i] - az; if (Math.abs(cx) > 9 || Math.abs(cz) > 9) continue;
      const dx = f.x[i + 1] - f.x[i], dz = f.z[i + 1] - f.z[i], det = bx * dz - bz * dx; if (Math.abs(det) < 1e-6) continue;
      const u = (cx * dz - cz * dx) / det, v = (cx * bz - cz * bx) / det; if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const s = l.s[q] + (l.s[q + 1] - l.s[q]) * u, bed = f.bed[i] + (f.bed[i + 1] - f.bed[i]) * v, drop = bed - (l.h[q] + (l.h[q + 1] - l.h[q]) * u);
      let room = Math.min(s, end - s, 46); l.node.forEach((id, k) => { if (id && (this.uses.get(id) ?? 0) >= 3) room = Math.min(room, Math.abs(l.s[k] - s)); });
      const r = Math.min(room, 9 + Math.abs(drop) * 9); if (r < 7 || r < Math.abs(drop) * 5.5 || out.some((o) => Math.abs(o.s - s) < 12)) continue; // no room to dip: the stream goes under in a pipe
      out.push({ s, drop, r, x: ax + bx * u, z: az + bz * u, bed, half: f.brook.half });
    }
    return out;
  }

  add(elements: Element[]) {
    const o = parseOsm(elements, this.f), fresh = <T extends { id: string }>(list: T[]) => list.filter((e) => !this.seen.has(e.id) && !!this.seen.add(e.id));
    for (const w of fresh(o.ways)) {
      const l = trace(w);
      l.node.forEach((id, i) => { if (id) this.uses.set(id, (this.uses.get(id) ?? 0) + (i > 0 && i < l.x.length - 1 ? 2 : 1)); });
      this.lines.push(l);
    }
    for (const list of [[this.areas, fresh(o.areas)], [this.brooks, fresh(o.brooks)], [this.buildings, fresh(o.buildings)]] as [unknown[], unknown[]][]) for (const e of list[1]) list[0].push(e);
    this.coast ||= o.coast;
  }

  /** Roads and streams near a square that still need heights, as point lists. */
  pending(box: Box): number[][] {
    const pts: number[][] = [];
    for (const l of this.lines) if (!l.done && meets(l.box, box)) pts.push(l.x.flatMap((x, i) => [x, l.z[i]]));
    for (const b of this.brooks) if (meets(b.box, box)) pts.push(b.pts.flat());
    return pts;
  }
  /** Give everything near a square its heights. Roads done earlier stay as they are, and new ones join onto them. */
  settle(box: Box, at: (x: number, z: number) => number) {
    const h = (x: number, z: number) => (this.coast ? Math.max(0, at(x, z)) : at(x, z)) - this.base, near = this.lines.filter((l) => meets(l.box, box));
    if (near.some((l) => !l.done)) { grade(near, h); for (const l of near) l.done = true; }
    this.brooks = this.brooks.filter((b) => { if (!meets(b.box, box)) return true; this.flows.push(flow(b, h)); return false; });
  }

  /** Build one square of ground. `cover` starts at the same corner, `cell` metres a square. */
  ground(x0: number, z0: number, n: number, dem: Dem, cover?: Cover, cell = 4): Ground {
    const heights = resample(dem, this.f, n, 1, x0, z0), surfaces = new Uint8Array(n * n), all: Box = [x0, z0, x0 + n - 1, z0 + n - 1];
    const lines = this.lines.filter((l) => meets(l.box, all, 20)), flows = this.flows.filter((f) => meets(f.brook.box, all, 60)).sort((a, b) => +!!a.brook.made - +!!b.brook.made || (a.brook.id < b.brook.id ? -1 : 1)).map((f) => ({ ...f }));

    // ---- where the water is: mapped, or seen from above
    let sandy: Uint8Array | undefined;
    const wet = new Uint8Array(n * n), seenWet = cover && smoother(cover.water, cover.m, cell);
    if (cover) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, land = cover.land[Math.min(cover.m - 1, (j / cell) | 0) * cover.m + Math.min(cover.m - 1, (i / cell) | 0)];
      if (this.coast && heights[k] <= 0.3 && (land === LAND.water || land === LAND.none)) wet[k] = 1;
      else if (seenWet!(i, j) > 128 && (land === LAND.water || land === LAND.wet)) wet[k] = 1;
    } else if (this.coast) for (let k = 0; k < wet.length; k++) if (heights[k] <= 0) wet[k] = 1;
    for (const a of this.areas) if (a.kind === 'water' && meets(a.box, all)) fill(a.seg, x0, z0, n, 1, wet, 1);
    for (const w of flows) if (w.brook.river) sweep(w.x, w.z, x0, z0, n, w.brook.half, (k) => { wet[k] = 1; });
    for (let k = 0; k < heights.length; k++) heights[k] = (this.coast && wet[k] ? Math.max(0, heights[k]) : heights[k]) - this.base;
    const level = lakes(heights, wet, surfaces, n);
    // Streams nobody mapped fade in at the spring, out where they soak away, and stop short of towns, bare rock and other water.
    const owner = this.wild ? new Uint16Array(n * n) : undefined;
    flows.forEach((w, f) => {
      if (!w.brook.made) return; const m = w.x.length, own = seeded(w.brook.id)() * 97;
      w.wide = w.x.map((x, i) => {
        const a = Math.round(x - x0), b = Math.round(w.z[i] - z0), k = a >= 0 && b >= 0 && a < n && b < n ? b * n + a : -1, land = k >= 0 && cover ? cover.land[Math.min(cover.m - 1, (b / cell) | 0) * cover.m + Math.min(cover.m - 1, (a / cell) | 0)] : 0;
        // Only what's right here decides, so squares built separately agree.
        return (k >= 0 && (wet[k] || owner![k])) || land === LAND.built || land === LAND.bare || land === LAND.snow ? 0 : smoothstep(0, 9, i) * smoothstep(0, 7, m - 1 - i) * (0.7 + 0.5 * smoothstep(0, 60, i) + 0.3 * SOFT(i / 7, own, 1));
      });
      sweep(w.x, w.z, x0, z0, n, w.brook.half + 1.5, (k, _d, q) => { if (w.wide![q] > 0 && !owner![k]) owner![k] = f + 1; });
    });
    if (owner) flows.forEach((w, f) => { if (!w.brook.made && !w.brook.river) sweep(w.x, w.z, x0, z0, n, w.brook.half + 1.5, (k) => { owner[k] = f + 1; }); });
    for (const w of flows) if (!w.brook.river) {
      const near = new Map<number, number>();
      sweep(w.x, w.z, x0, z0, n, w.brook.half * 1.5 + 4, (k, d, q, t) => {
        const wide = w.wide ? w.wide[q] + (w.wide[q + 1] - w.wide[q]) * t : 1, b = w.brook.half * wide; if (wide < 0.08 || d >= b + 4) return;
        if (wet[k] || d >= (near.get(k) ?? Infinity)) return;
        near.set(k, d);
        const bed = w.bed[q] + (w.bed[q + 1] - w.bed[q]) * t, bank = d < b * 0.6 ? 0 : (d - b * 0.6) * (0.25 + d * 0.12);
        if (bed + bank < heights[k]) heights[k] = bed + bank;
        if (d < b * 0.85) surfaces[k] = STREAM; else if (d < b + 0.7 && surfaces[k] === 0) surfaces[k] = GRAVEL;
        else if (this.wild && d < b + 2.4 && surfaces[k] === 0) { const v = BUMPS[(((k / n) | 0) + z0 & 255) * 256 + ((k % n) + x0 & 255)]; if (v > 0.1 + (d - b) * 0.12) surfaces[k] = GRAVEL; else if (v < -0.08 - (d - b) * 0.1) surfaces[k] = SOFTS; } // shingle here, wet mud there
      });
    }

    for (const a of this.areas) if (a.kind === 'sand' && meets(a.box, all)) { sandy ??= new Uint8Array(n * n); fill(a.seg, x0, z0, n, 1, sandy, 1); }
    if (sandy) for (let k = 0; k < sandy.length; k++) if (sandy[k] && surfaces[k] === 0) surfaces[k] = SAND;

    // ---- carve: every road pulls the ground to its grade, blending where roads meet
    const best = new Float32Array(n * n).fill(Infinity), bestH = new Float32Array(n * n), gap = new Float32Array(n * n).fill(FAR_OFF);
    const dips = new Map(lines.map((l) => [l, this.fords(l, flows)]));
    /** The trail's heights, brought down to the water at each ford. */
    const bedOf = (l: Line) => { const f = dips.get(l)!; return f.length ? l.h.map((h, i) => { for (const o of f) { const d = Math.abs(l.s[i] - o.s); if (d < o.r) h += o.drop * Math.cos((d / o.r) * (Math.PI / 2)) ** 2; } return h; }) : l.h; };
    const sumW = new Float32Array(n * n), sumH = new Float32Array(n * n), hold = new Float32Array(n * n), top = new Uint8Array(n * n);
    for (const l of lines) {
      const H = bedOf(l), w = l.way, core = w.half + 0.6, reach = core + (w.rank >= 3 ? 9 : w.rank === 2 ? 5 : 2.5), touched: number[] = [];
      sweep(l.x, l.z, x0, z0, n, Math.max(reach, w.half + 7), (k, d, q, t) => {
        if (d - w.half < gap[k]) gap[k] = d - w.half;
        if (d >= reach || d >= best[k]) return;
        if (best[k] === Infinity) touched.push(k);
        best[k] = d; bestH[k] = H[q] + (H[q + 1] - H[q]) * t;
      });
      const say = [0, 0.12, 0.4, 1, 1.6, 2.5, 3.5, 4][w.rank];
      for (const k of touched) {
        const d = best[k], pull = 1 - smoothstep(core, reach, d);
        // A road's own bed belongs to it: neighbours (the next hairpin up) barely tug on it.
        const edge = Math.max(0, d - core), w8 = (pull * say) / (0.12 + edge * edge);
        sumW[k] += w8; sumH[k] += w8 * bestH[k];
        hold[k] = Math.max(hold[k], pull);
        if (d <= Math.max(w.half + 0.35, 1) && w.rank > top[k]) { top[k] = w.rank; surfaces[k] = w.surface; }
        else if (w.shoulder && w.surface === TARMAC && !top[k] && surfaces[k] === 0 && d <= w.half + 0.35 + w.shoulder) surfaces[k] = w.shoulder > 0.9 ? GRAVEL : DIRT;
        best[k] = Infinity;
      }
    }
    for (const l of lines) for (const o of dips.get(l)!) { // the ford: a shallow, stony pan as wide as the trail
      const R = l.way.half + 1.3 + o.half;
      for (let j = Math.max(0, Math.ceil(o.z - z0 - R)); j <= Math.min(n - 1, o.z - z0 + R); j++) for (let i = Math.max(0, Math.ceil(o.x - x0 - R)); i <= Math.min(n - 1, o.x - x0 + R); i++) {
        const k = j * n + i, d = Math.hypot(i + x0 - o.x, j + z0 - o.z) - BUMPS[((j + z0) & 255) * 256 + ((i + x0) & 255)] * 1.2; if (d > R || wet[k]) continue;
        const want = o.bed - 0.05 + 0.35 * smoothstep(R * 0.55, R, d); heights[k] = sumW[k] > 0 ? heights[k] : Math.min(heights[k], want + 0.3); if (sumW[k] > 0) { sumH[k] = Math.min(sumH[k] / sumW[k], want) * sumW[k]; }
        if (d < R * 0.72 && top[k] < 3) { surfaces[k] = STREAM; top[k] = top[k] || 1; hold[k] = Math.max(hold[k], 0.9); if (!sumW[k]) { sumW[k] = 1; sumH[k] = o.bed; } } else if (surfaces[k] !== STREAM && top[k] < 3) surfaces[k] = GRAVEL;
      }
      for (const f of flows) if (!f.brook.river) f.x.forEach((x, i) => { const d = Math.hypot(x - o.x, f.z[i] - o.z); if (d < R + 3 && Math.abs(f.bed[i] - o.bed) < 0.6) { f.wide ??= f.x.map(() => 1); f.wide[i] = Math.max(f.wide[i], ((R * 0.95) / f.brook.half) * (1 - smoothstep(R * 0.4, R + 3, d))); } });
    }
    const dirt = cover && smoother(cover.dirt, cover.m, cell), hard = cover && smoother(cover.hard, cover.m, cell);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, b = BUMPS[((j + z0) & 255) * 256 + ((i + x0) & 255)];
      if (sumW[k] > 0) heights[k] += (sumH[k] / sumW[k] - heights[k]) * hold[k];
      if (surfaces[k] === WATER || surfaces[k] === STREAM) continue;
      heights[k] += b * (0.2 * (1 - hold[k]) + (top[k] && surfaces[k] !== TARMAC ? 0.035 : 0));
      // Bare ground and paths the photo shows, but nobody mapped. Ragged edges, like the real thing.
      if (surfaces[k] === 0 && dirt) {
        if (dirt(i, j) + b * 40 > 118) surfaces[k] = cover!.land[Math.min(cover!.m - 1, (j / cell) | 0) * cover!.m + Math.min(cover!.m - 1, (i / cell) | 0)] === LAND.bare && b > 0.3 ? SAND : DIRT;
        else if (hard!(i, j) + b * 40 > 150) surfaces[k] = GRAVEL;
      }
    }
    settleJunctions(lines, this.uses, heights, hold, n, x0, z0);
    const pools: number[] = [], stones: number[] = [], trail = (l: Line) => l.way.rank <= 2 && l.way.surface !== TARMAC && !l.way.bridge;
    if (this.wild) for (const l of lines) if (trail(l)) {
      const w = l.way, H = bedOf(l), end = l.s[l.s.length - 1], apart = dips.get(l)!.map((o) => o.s), joints = l.node.flatMap((id, i) => (id && (this.uses.get(id) ?? 0) >= 3 ? [l.s[i]] : [])), r = seeded(w.id)();
      stones.push(...roughen({ x0, z0, n, heights, surfaces }, { x: l.x, z: l.z, s: l.s, h: H, half: w.half }, { id: w.id, bad: clamp((w.legal ? 0.62 : w.rank === 1 ? 0.6 : 0.42) + (r - 0.5) * 0.7, 0.12, 1), ours: (k) => top[k] === w.rank && !wet[k],
        free: (s) => { let v = smoothstep(0, 7, Math.min(s, end - s)); for (const j of joints) v = Math.min(v, smoothstep(5, 13, Math.abs(s - j))); for (const f of apart) v = Math.min(v, smoothstep(4, 9, Math.abs(s - f))); return v; } }));
    }
    for (const l of lines) if ((l.way.mud || (this.wild && l.way.rank <= 3 && l.way.surface !== TARMAC)) && !l.way.bridge) this.muddy(l, x0, z0, n, heights, surfaces, top, pools, cover, cell, bedOf(l), dips.get(l)!.map((o) => o.s));
    if (this.wild) this.seeps({ x0, z0, n, heights, surfaces }, pools, gap, wet, cover, cell);
    return { x0, z0, n, heights, surfaces, gap, level, roads: this.pieces(lines, x0, z0, n), flows, pools: new Float32Array(pools), stones: new Float32Array(stones) };
  }

  /**
   * Most of a trail is firm. It goes soft in random stretches, more likely where it dips or runs level and water can't get
   * away, and the lowest of those hold a mud hole that fills when it rains. The same whichever page is built first.
   */
  private muddy(l: Line, x0: number, z0: number, n: number, heights: Float32Array, surfaces: Uint8Array, top: Uint8Array, pools: number[], cover?: Cover, cell = 4, lh = l.h, fords: number[] = []) {
    const wild = this.wild, w = { ...l.way, mud: wild ? Math.max(l.way.mud, l.way.rank <= 2 ? 0.7 : 0.15) : l.way.mud }, end = l.s[l.s.length - 1], rnd = seeded(w.id), shift = rnd() * 1000, at = (s: number) => { let a = 0, b = l.s.length - 1; while (b - a > 1) { const c = (a + b) >> 1; if (l.s[c] <= s) a = c; else b = c; } return a; };
    const h = (s: number) => { s = clamp(s, 0, end); const i = at(s), t = clamp((s - l.s[i]) / (l.s[i + 1] - l.s[i] || 1), 0, 1); return lh[i] + (lh[i + 1] - lh[i]) * t; };
    const dry = (k: number) => { if (!cover) return false; const land = cover.land[Math.min(cover.m - 1, (Math.floor(k / n) / cell) | 0) * cover.m + Math.min(cover.m - 1, ((k % n) / cell) | 0)]; return land === LAND.bare || land === LAND.none; };
    /** Above 0 the ground is soft here. */
    const soft = (s: number) => {
      const dip = (h(s - 14) + h(s + 14)) / 2 - h(s), steep = Math.abs(h(s + 6) - h(s - 6)) / 12;
      return SOFT(s / 46 + shift, shift) * 0.75 + clamp(dip * 0.9, -0.3, 0.55) - clamp((steep - 0.03) * 3.5, 0, 0.6) - (1 - w.mud) * 0.35 - 0.05;
    };
    const wetland = (k: number) => surfaces[k] === WATER || surfaces[k] === STREAM;
    const damp = l.s.map(soft);
    sweep(l.x, l.z, x0, z0, n, w.half + 0.3, (k, d, q, t) => {
      if (top[k] !== w.rank || surfaces[k] !== w.surface || (dry(k) && !w.legal)) return;
      const b = BUMPS[(((k / n) | 0) + z0 & 255) * 256 + ((k % n) + x0 & 255)];
      if (damp[q] + (damp[q + 1] - damp[q]) * t + b * 0.22 - (d / w.half) * 0.05 > 0) surfaces[k] = SOFTS;
    });
    // ---- mud holes, in the softest places
    for (let s = 12 + rnd() * 25; s < end - 12;) {
      const r1 = rnd(), r2 = rnd(), r3 = rnd(), next = s + 26 + r3 * 40; let S = s;
      for (let q = -10; q <= 10; q += 2) if (soft(s + q) > soft(S)) S = clamp(s + q, 10, end - 10);
      s = wild ? Math.max(s, S) + 9 + r3 * (w.rank > 2 ? 60 : 24) : next;
      // Now and then one is a proper pond: hub deep or worse, and there's no way round.
      const deep = wild && w.rank <= 2 && r2 * 7.7 % 1 < 0.13 && soft(S) > -0.02;
      if (soft(S) < (wild ? -0.16 : 0.06) && !deep) continue;
      let hl = deep ? 5.2 + r1 * 2.6 : wild ? 1.7 + r1 * r1 * 6.5 : 3 + r1 * 6 * (0.5 + w.mud / 2);
      if (fords.some((f) => Math.abs(f - S) < hl + 12)) continue;
      const fall = (H: number) => { let lo = Infinity, hi = -Infinity; for (let q = -H; q <= H; q += 1) { const v = h(S + q); lo = Math.min(lo, v); hi = Math.max(hi, v); } return [lo, hi - lo]; };
      while (hl > 2.4 && fall(hl)[1] > 0.34) hl *= 0.8;
      const [low, drop] = fall(hl), lip = low + (wild ? drop * 0.4 : 0);
      if ((deep && (hl < 4.4 || drop > 0.34)) || drop > 0.34 || l.node.some((id, i) => id && (this.uses.get(id) ?? 0) >= 3 && Math.abs(l.s[i] - S) < hl + 7)) continue;
      const wide = deep ? w.half + 0.9 + r2 : wild ? Math.min(w.half + 0.2 + r2 * 0.7, hl * 1.1) : w.half + 0.2 + r2 * 0.7, depth = deep ? WELL + 0.04 + r1 * 0.24 : Math.min(0.48, wild ? 0.06 + hl * 0.055 : 0.14 + hl * 0.045) * (0.8 + r2 * 0.35), i = at(S), a = at(S - hl), b = at(S + hl) + 1, cx = l.x[i], cz = l.z[i], L = Math.hypot(l.x[b] - l.x[a], l.z[b] - l.z[a]) || 1, dx = (l.x[b] - l.x[a]) / L, dz = (l.z[b] - l.z[a]) / L;
      const M = wild ? Math.max(hl, wide) * BANKS + 1 : hl + 2, out = wild ? 15 : 12;
      if (cx < x0 - out || cz < z0 - out || cx > x0 + n + out || cz > z0 + n + out) continue;
      let blocked = false; const cut: [number, number, number][] = [];
      for (let j = Math.max(0, Math.floor(cz - z0 - M)); j <= Math.min(n - 1, cz - z0 + M); j++) for (let u = Math.max(0, Math.floor(cx - x0 - M)); u <= Math.min(n - 1, cx - x0 + M); u++) {
        const px = u + x0 - cx, pz = j + z0 - cz, e = Math.hypot((px * dx + pz * dz) / hl, (pz * dx - px * dz) / wide), k = j * n + u;
        if (e >= (wild ? BANKS : 1.35)) continue;
        if (e >= 1.35) { if (!wetland(k) && top[k] <= w.rank) cut.push([k, e, 0]); continue; }
        if (wetland(k) || top[k] > w.rank || (dry(k) && !w.legal)) { blocked = true; break; }
        cut.push([k, e, 0]);
      }
      if (blocked || !cut.length) continue;
      for (const [k, e] of cut) {
        // Down to a flat bottom inside, up to at least the lip round the edge, so it can hold water.
        if (wild) { heights[k] = dish(heights[k], e, lip, depth); if (e >= 1.35) continue; }
        else if (e < 1) heights[k] = Math.min(heights[k], lip - depth * smoothstep(1, 0.35, e)); else heights[k] = Math.max(heights[k], lip + 0.02 * (1.35 - e));
        surfaces[k] = e < 1.02 ? MUD : surfaces[k] === 0 ? 0 : SOFTS;
      }
      pools.push(cx, cz, dx, dz, hl, wide, lip, depth);
    }
  }

  /** Standing water in the woods and meadows: shallow pools wherever the ground is level enough to hold them. */
  private seeps(p: Plot, pools: number[], gap: Float32Array, wet: Uint8Array, cover?: Cover, cell = 4) {
    const { x0, z0, n, surfaces } = p, G = 34;
    for (let j = Math.floor(z0 / G); j * G < z0 + n; j++) for (let i = Math.floor(x0 / G); i * G < x0 + n; i++) {
      const r = seeded(`seep${i},${j}`), x = (i + r()) * G, z = (j + r()) * G, a = 1.8 + r() ** 2 * 4.2, b = a * (0.55 + r() * 0.45), q = r() * 6.283, d = 0.16 + 0.05 * a; if (r() > 0.55 + 0.6 * SOFT(x / 130, z / 130 + 60, 2)) continue;
      const u = Math.floor((x - x0) / cell), v = Math.floor((z - z0) / cell); if (cover && (u < 0 || v < 0 || u >= cover.m || v >= cover.m || !DAMP.has(cover.land[v * cover.m + u]))) continue;
      hollow(p, pools, x, z, Math.cos(q), Math.sin(q), a, b, d, (k) => surfaces[k] === 0 && gap[k] > 1.5 && !wet[k]);
    }
  }

  /** The bits of road inside a square, plus a little over. */
  private pieces(lines: Line[], x0: number, z0: number, n: number): Road[] {
    const out: Road[] = [], x1 = x0 + n - 1, z1 = z0 + n - 1;
    for (const l of lines) {
      const m = l.x.length, inside = (i: number) => l.x[i] >= x0 && l.x[i] <= x1 && l.z[i] >= z0 && l.z[i] <= z1, joints = l.node.flatMap((id, i) => (id && (this.uses.get(id) ?? 0) >= 3 ? [l.s[i]] : []));
      for (let i = 0; i < m; i++) if (inside(i)) {
        const a = Math.max(0, i - 1);
        while (i < m && inside(i)) i++;
        const b = Math.min(m - 1, i), line = new Float32Array((b - a + 1) * 2), junction = new Uint8Array(b - a + 1);
        for (let q = a; q <= b; q++) { line[(q - a) * 2] = l.x[q]; line[(q - a) * 2 + 1] = l.z[q]; if (joints.some((s) => Math.abs(l.s[q] - s) < 8)) junction[q - a] = 1; }
        const { name, rank, half, surface, oneway, legal, style } = l.way;
        if (b > a) out.push({ name, rank, half, surface, oneway, line, junction, from: l.s[a], legal, style });
      }
    }
    return out;
  }

  /** Nearest real road to a spot, pointing along it (and roughly along `heading`, if given). */
  start(x: number, z: number, heading?: number) {
    let best = 2500, start: { x: number; z: number; yaw: number } | undefined;
    for (const l of this.lines) for (let i = 0; i + 1 < l.x.length; i++) {
      const d = Math.hypot(l.x[i] - x, l.z[i] - z) + (heading === undefined && l.way.rank < 2 ? 250 : 0);
      if (d >= best) continue;
      best = d;
      let yaw = Math.atan2(-(l.z[i + 1] - l.z[i]), l.x[i + 1] - l.x[i]);
      if (heading !== undefined && Math.cos(yaw - heading) < 0) yaw += Math.PI;
      start = { x: l.x[i], z: l.z[i], yaw };
    }
    if (!start) throw new Error('No roads are mapped here. Try somewhere nearby.');
    return start;
  }
  /** Mapped land use over a square, for where it's more certain than the photo. */
  mark(kind: AreaKind, x0: number, z0: number, m: number, cell: number, out: Uint8Array, value: number) {
    const box: Box = [x0, z0, x0 + m * cell, z0 + m * cell];
    for (const a of this.areas) if (a.kind === kind && meets(a.box, box)) fill(a.seg, x0 + cell / 2, z0 + cell / 2, m, cell, out, value);
  }
}

const MUD = 7, SOFTS = 8, SOFT = makeNoise(11), DAMP = new Set<number>([LAND.trees, LAND.range, LAND.wet, LAND.none]);
/** Longest an unmapped stream is followed (m). */
export const SPRING_REACH = 640;

/** Gentle unevenness, repeating every 256 m. */
const BUMPS = (() => {
  const N = 256, noise = makeNoise(3), out = new Float32Array(N * N);
  // Fold the edges together so it repeats without a seam.
  const e = (v: number) => smoothstep(0, 40, Math.min(v, N - 1 - v));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) out[j * N + i] = noise(i / 7, j / 7, 2) * e(i) * e(j);
  return out;
})();

/** Reads a coarse grid smoothly at metre positions. */
export function smoother(a: Uint8Array, m: number, cell: number) {
  return (x: number, z: number) => {
    const u = clamp(x / cell - 0.5, 0, m - 1.001), v = clamp(z / cell - 0.5, 0, m - 1.001), i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * m + i;
    return (a[k] * (1 - p) + a[k + 1] * p) * (1 - q) + (a[k + m] * (1 - p) + a[k + m + 1] * p) * q;
  };
}

/** Calls back for each grid point within `reach` of a line: its index, distance, and where along the line. */
function sweep(X: number[], Z: number[], x0: number, z0: number, n: number, reach: number, f: (k: number, d: number, q: number, t: number) => void) {
  for (let q = 0; q + 1 < X.length; q++) {
    const ax = X[q] - x0, az = Z[q] - z0, dx = X[q + 1] - X[q], dz = Z[q + 1] - Z[q], L2 = dx * dx + dz * dz || 1e-6;
    const i0 = Math.max(0, Math.ceil(Math.min(ax, ax + dx) - reach)), i1 = Math.min(n - 1, Math.floor(Math.max(ax, ax + dx) + reach));
    const j0 = Math.max(0, Math.ceil(Math.min(az, az + dz) - reach)), j1 = Math.min(n - 1, Math.floor(Math.max(az, az + dz) + reach));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = i - ax, pz = j - az, t = clamp((px * dx + pz * dz) / L2, 0, 1), d = Math.hypot(px - t * dx, pz - t * dz);
      if (d < reach) f(j * n + i, d, q, t);
    }
  }
}

/** Sink the ground under water, with shelving shores. Returns the water's level where there is any. */
function lakes(heights: Float32Array, wet: Uint8Array, surfaces: Uint8Array, n: number) {
  const level = new Float32Array(n * n).fill(NaN), R = 9;
  if (!wet.includes(1)) return level;
  // Distance to the shore, near enough, by two sweeps.
  const d = new Float32Array(n * n);
  for (let k = 0; k < d.length; k++) d[k] = wet[k] ? R : 0;
  for (let j = 1; j < n; j++) for (let i = 1; i < n - 1; i++) { const k = j * n + i; if (d[k]) d[k] = Math.min(d[k], d[k - 1] + 1, d[k - n] + 1, d[k - n - 1] + 1.41, d[k - n + 1] + 1.41); }
  for (let j = n - 2; j >= 0; j--) for (let i = n - 2; i > 0; i--) { const k = j * n + i; if (d[k]) d[k] = Math.min(d[k], d[k + 1] + 1, d[k + n] + 1, d[k + n + 1] + 1.41, d[k + n - 1] + 1.41); }
  // The surface: heights averaged over nearby water only, on an 8 m grid lined up with the world.
  const C = 8, m = Math.ceil(n / C) + 1, sum = new Float64Array(m * m), count = new Float64Array(m * m);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (wet[j * n + i]) { const c = Math.round(j / C) * m + Math.round(i / C); sum[c] += heights[j * n + i]; count[c]++; }
  const mean = new Float32Array(m * m);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    let s = 0, w = 0;
    for (let b = Math.max(0, j - 1); b <= Math.min(m - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(m - 1, i + 1); a++) { s += sum[b * m + a]; w += count[b * m + a]; }
    mean[j * m + i] = w ? s / w : NaN;
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    if (!wet[k]) continue;
    const u = i / C, v = j / C, a = u | 0, b = v | 0;
    let s = 0, w = 0;
    for (const [p, q, x] of [[a, b, (1 - u + a) * (1 - v + b)], [a + 1, b, (u - a) * (1 - v + b)], [a, b + 1, (1 - u + a) * (v - b)], [a + 1, b + 1, (u - a) * (v - b)]]) { const h = mean[q * m + p]; if (h === h) { s += h * x; w += x; } }
    const y = w > 0 ? s / w : heights[k];
    level[k] = y - DROP;
    const deep = smoothstep(0.5, 8, d[k]);
    heights[k] = Math.min(heights[k], y) - (DROP + DEEP) * deep;
    surfaces[k] = d[k] > 2.2 ? WATER : GRAVEL;
  }
  return level;
}

/** A stream's bed: always downhill, without cutting too deep where the elevation data is off. */
function flow(brook: Brook, at: (x: number, z: number) => number): Flow {
  const x: number[] = [], z: number[] = [], p = brook.pts;
  for (let i = 0; i + 1 < p.length; i++) { const L = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]), s = Math.max(1, Math.round(L / 4)); for (let q = 0; q < s; q++) { x.push(p[i][0] + ((p[i + 1][0] - p[i][0]) * q) / s); z.push(p[i][1] + ((p[i + 1][1] - p[i][1]) * q) / s); } }
  x.push(p[p.length - 1][0]); z.push(p[p.length - 1][1]);
  let low = Infinity;
  const raw = x.map((v, i) => { const h = at(v, z[i]); low = Math.max(Math.min(low, h), h - 2); return low - 0.55; });
  const bed = raw.map((_, i) => { let s = 0, c = 0; for (let q = Math.max(0, i - 3); q <= Math.min(raw.length - 1, i + 3); q++) { s += raw[q]; c++; } return s / c; });
  return { brook, x, z, bed };
}
export const streamLevel = (bed: number) => bed + STREAM_DEEP;

/** Even-odd scanline fill of loose segments. */
export function fill(a: ArrayLike<number>, x0: number, z0: number, n: number, cell: number, out: Uint8Array, value: number) {
  const rows = new Map<number, number[]>();
  for (let q = 0; q < a.length; q += 4) {
    let ax = (a[q] - x0) / cell, az = (a[q + 1] - z0) / cell, bx = (a[q + 2] - x0) / cell, bz = (a[q + 3] - z0) / cell;
    if (az > bz) [ax, az, bx, bz] = [bx, bz, ax, az];
    for (let j = Math.max(0, Math.ceil(az)); j < bz && j < n; j++) {
      const x = ax + ((bx - ax) * (j - az)) / (bz - az), r = rows.get(j);
      if (r) r.push(x); else rows.set(j, [x]);
    }
  }
  for (const [j, xs] of rows) {
    xs.sort((p, q) => p - q);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const i0 = Math.max(0, Math.ceil(xs[q])), i1 = Math.min(n - 1, Math.floor(xs[q + 1]));
      if (i1 >= i0) out.fill(value, j * n + i0, j * n + i1 + 1);
    }
  }
}

/** Where roads meet at different slopes there can be a lip; rake it out. */
function settleJunctions(lines: Line[], uses: Map<number, number>, heights: Float32Array, hold: Float32Array, n: number, x0: number, z0: number) {
  const R = 13, spots = new Map<number, [number, number]>(), amount = new Map<number, number>();
  for (const l of lines) l.node.forEach((id, i) => { if (id && (uses.get(id) ?? 0) >= 3) spots.set(id, [Math.round(l.x[i] - x0), Math.round(l.z[i] - z0)]); });
  for (const [cx, cz] of spots.values()) for (let j = Math.max(1, cz - R); j <= Math.min(n - 2, cz + R); j++) for (let i = Math.max(1, cx - R); i <= Math.min(n - 2, cx + R); i++) {
    const k = j * n + i, w = (1 - smoothstep(R * 0.55, R, Math.hypot(i - cx, j - cz))) * smoothstep(0.3, 0.9, hold[k]);
    if (w > (amount.get(k) ?? 0)) amount.set(k, w);
  }
  if (!amount.size) return;
  const cells = [...amount.keys()], w = Float32Array.from(amount.values()), next = new Float32Array(cells.length);
  for (let pass = 0; pass < 14; pass++) {
    cells.forEach((k, q) => {
      const avg = (heights[k] * 4 + (heights[k - 1] + heights[k + 1] + heights[k - n] + heights[k + n]) * 2 + heights[k - n - 1] + heights[k - n + 1] + heights[k + n - 1] + heights[k + n + 1]) / 16;
      next[q] = heights[k] + (avg - heights[k]) * w[q];
    });
    cells.forEach((k, q) => (heights[k] = next[q]));
  }
}

/** Round off the mapped corners a little and resample to about 2 m, keeping every mapped node. */
function trace(way: Way): Line {
  const l: Line = { way, x: [], z: [], s: [], h: [], node: [], box: [0, 0, 0, 0], done: false }, p = way.pts, m = p.length;
  const len = (i: number) => (i < 0 || i >= m - 1 ? Infinity : Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]));
  const loop = way.nodes[0] === way.nodes[m - 1];
  const tan = (i: number) => {
    const a = p[i > 0 ? i - 1 : loop ? m - 2 : 0], b = p[i < m - 1 ? i + 1 : loop ? 1 : m - 1], c = p[i];
    const la = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, lb = Math.hypot(b[0] - c[0], b[1] - c[1]) || 1;
    const ux = (c[0] - a[0]) / la + (b[0] - c[0]) / lb, uz = (c[1] - a[1]) / la + (b[1] - c[1]) / lb, L = Math.hypot(ux, uz) || 1;
    return [ux / L, uz / L];
  };
  const push = (x: number, z: number, node: number) => {
    const k = l.x.length;
    l.s.push(k ? l.s[k - 1] + Math.hypot(x - l.x[k - 1], z - l.z[k - 1]) : 0);
    l.x.push(x); l.z.push(z); l.node.push(node);
  };
  push(p[0][0], p[0][1], way.nodes[0]);
  for (let i = 0; i < m - 1; i++) {
    const L = len(i), a = p[i], b = p[i + 1], ta = tan(i), tb = tan(i + 1);
    const ma = Math.min(L, len(i - 1), 14), mb = Math.min(L, len(i + 1), 14), steps = Math.max(1, Math.ceil(L / 2));
    for (let q = 1; q <= steps; q++) {
      const t = q / steps, t2 = t * t, t3 = t2 * t;
      const h1 = 2 * t3 - 3 * t2 + 1, h2 = t3 - 2 * t2 + t, h3 = 3 * t2 - 2 * t3, h4 = t3 - t2;
      push(h1 * a[0] + h2 * ma * ta[0] + h3 * b[0] + h4 * mb * tb[0], h1 * a[1] + h2 * ma * ta[1] + h3 * b[1] + h4 * mb * tb[1], q === steps ? way.nodes[i + 1] : 0);
    }
  }
  l.box = boxOf(l.x.flatMap((x, i) => [x, l.z[i]]));
  return l;
}

/** Steepest grade each rank is built to, and how far its profile is smoothed (m). */
const MAX_GRADE = [0, 0.42, 0.26, 0.17, 0.15, 0.12, 0.11, 0.07];
const SMOOTH = [0, 7, 12, 18, 24, 30, 34, 50];

/**
 * Give every new road a smooth height profile that agrees wherever roads share a
 * node. Elevation data is too coarse to see a road cut into a hillside, so this
 * does what a road builder does: limit the grade and round the crests and dips.
 * Roads already done keep their heights; the new ones meet them.
 */
function grade(lines: Line[], at: (x: number, z: number) => number) {
  const plain = lines.filter((l) => !l.way.bridge), fixed = new Map<number, number>();
  for (const l of lines) {
    if (l.done) { l.node.forEach((id, i) => { if (id) fixed.set(id, l.h[i]); }); continue; }
    l.h = l.x.map((x, i) => at(x, l.z[i]));
    // Bridges run straight between their ends, unless another road needs to pass under.
    if (l.way.bridge && !plain.some((p) => crosses(l, p))) {
      const m = l.h.length, h0 = l.h[0], h1 = l.h[m - 1], S = l.s[m - 1] || 1;
      l.h = l.s.map((s) => h0 + ((h1 - h0) * s) / S);
    }
  }
  const { runs, next } = chain(lines);
  for (const run of runs) smoothRun(run);

  const ends = new Map<number, number>(), sum = new Map<number, [number, number]>();
  for (const l of lines) l.node.forEach((id, i) => {
    if (!id) return;
    const last = l.x.length - 1, mid = i > 0 && i < last, through = mid || next.has(key(l, i === last));
    // Side roads meet the main road, not the other way round.
    const w = l.way.rank ** 3 * (through ? 8 : 1), s = sum.get(id) ?? [0, 0];
    ends.set(id, (ends.get(id) ?? 0) + (mid ? 2 : 1));
    sum.set(id, [s[0] + w * l.h[i], s[1] + w]);
  });
  const EASE = 40;
  for (const l of lines) {
    if (l.done) continue;
    // Ease each road onto the agreed height at its shared nodes.
    const anchors: [number, number][] = [];
    l.node.forEach((id, i) => {
      const held = fixed.get(id);
      if (!id || (held === undefined && (ends.get(id) ?? 0) < 2)) return;
      const [a, w] = sum.get(id)!, s = l.s[i], last = anchors[anchors.length - 1];
      if (last && s - last[0] > EASE * 2) anchors.push([last[0] + EASE, 0], [s - EASE, 0]);
      else if (!last && s > EASE) anchors.push([s - EASE, 0]);
      anchors.push([s, (held ?? a / w) - l.h[i]]);
    });
    if (!anchors.length) continue;
    anchors.push([anchors[anchors.length - 1][0] + EASE, 0]);
    let q = 0;
    for (let i = 0; i < l.x.length; i++) {
      const s = l.s[i];
      while (q < anchors.length - 2 && anchors[q + 1][0] <= s) q++;
      const [s0, d0] = anchors[q], [s1, d1] = anchors[q + 1];
      if (s >= s0) l.h[i] += d0 + (d1 - d0) * smoothstep(s0, s1, s);
    }
  }
}

type End = { l: Line; tail: boolean };
const ids = new WeakMap<Line, number>();
let nextId = 1;
const key = (l: Line, tail: boolean) => { let k = ids.get(l); if (!k) ids.set(l, (k = nextId++)); return k * 2 + (tail ? 1 : 0); };

/** Maps split roads into many short ways. Join them back up, end to end. */
function chain(lines: Line[]) {
  const at = new Map<number, End[]>(), next = new Map<number, End>();
  for (const l of lines) for (const tail of [false, true]) {
    const id = l.node[tail ? l.x.length - 1 : 0], e = at.get(id);
    if (e) e.push({ l, tail }); else at.set(id, [{ l, tail }]);
  }
  const dir = ({ l, tail }: End) => { const m = l.x.length, a = tail ? m - 1 : 0, b = tail ? m - 2 : 1; return Math.atan2(l.z[b] - l.z[a], l.x[b] - l.x[a]); };
  for (const list of at.values()) {
    const pairs: [number, End, End][] = [];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.l === b.l) continue;
      const straight = -Math.cos(dir(a) - dir(b)), same = a.l.way.name === b.l.way.name, gap = Math.abs(a.l.way.rank - b.l.way.rank);
      if (list.length > 2 && (straight < 0.3 || gap > 1)) continue;
      pairs.push([straight + (same ? 2 : 0) - gap, a, b]);
    }
    pairs.sort((p, q) => q[0] - p[0]);
    for (const [, a, b] of pairs) {
      const ka = key(a.l, a.tail), kb = key(b.l, b.tail);
      if (next.has(ka) || next.has(kb)) continue;
      next.set(ka, b); next.set(kb, a);
    }
  }
  const seen = new Set<Line>(), runs: { l: Line; flip: boolean }[][] = [];
  const walk = (l0: Line, flip0: boolean) => {
    const run: { l: Line; flip: boolean }[] = [];
    for (let l: Line | undefined = l0, flip = flip0; l && !seen.has(l);) {
      seen.add(l); run.push({ l, flip });
      const n: End | undefined = next.get(key(l, !flip));
      if (n) flip = n.tail;
      l = n?.l;
    }
    runs.push(run);
  };
  for (const l of lines) if (!seen.has(l)) { if (!next.has(key(l, false))) walk(l, false); else if (!next.has(key(l, true))) walk(l, true); }
  for (const l of lines) if (!seen.has(l)) walk(l, false); // closed loops
  return { runs, next };
}

function smoothRun(run: { l: Line; flip: boolean }[]) {
  const S: number[] = [], H: number[] = [], G: number[] = [], back: [Line, number][] = [];
  let off = 0, window = 0, total = 0;
  for (const { l, flip } of run) {
    const m = l.x.length, len = l.s[m - 1];
    for (let q = 0; q < m; q++) { const i = flip ? m - 1 - q : q; S.push(off + (flip ? len - l.s[i] : l.s[i])); H.push(l.h[i]); G.push(MAX_GRADE[l.way.rank]); back.push([l, i]); }
    off += len; window += SMOOTH[l.way.rank] * len; total += len;
  }
  const STEP = 2, n = Math.max(2, Math.ceil(off / STEP) + 1), ds = off / (n - 1);
  if (!(off > 0)) return;
  let h: Float64Array = new Float64Array(n);
  const g = new Float64Array(n);
  for (let i = 0, q = 0; i < n; i++) {
    const s = i * ds;
    while (q < S.length - 2 && S[q + 1] < s) q++;
    const t = clamp((s - S[q]) / Math.max(S[q + 1] - S[q], 1e-6), 0, 1);
    h[i] = H[q] + (H[q + 1] - H[q]) * t; g[i] = G[q] * ds;
  }
  const W = Math.round(window / total / ds);
  const box = () => {
    const pre = new Float64Array(n + 1), out = new Float64Array(n);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + h[i];
    for (let i = 0; i < n; i++) { const r = Math.min(W, i, n - 1 - i); out[i] = (pre[i + r + 1] - pre[i - r]) / (2 * r + 1); }
    h = out;
  };
  box();
  // Tightest profiles above and below that respect the grade; halfway between shares the cut and fill.
  const hi = h.slice(), lo = h.slice();
  for (let i = 1; i < n; i++) { hi[i] = Math.min(hi[i], hi[i - 1] + g[i]); lo[i] = Math.max(lo[i], lo[i - 1] - g[i]); }
  for (let i = n - 2; i >= 0; i--) { hi[i] = Math.min(hi[i], hi[i + 1] + g[i]); lo[i] = Math.max(lo[i], lo[i + 1] - g[i]); }
  for (let i = 0; i < n; i++) h[i] = (hi[i] + lo[i]) / 2;
  box(); box();
  back.forEach(([l, i], q) => {
    if (l.done) return;
    const p = clamp(S[q] / ds, 0, n - 1.0001), k = Math.floor(p);
    l.h[i] = h[k] + (h[k + 1] - h[k]) * (p - k);
  });
}

function crosses(a: Line, b: Line) {
  if (!meets(a.box, b.box)) return false;
  const shared = new Set(a.way.nodes);
  if (b.way.nodes.some((n) => shared.has(n))) return false;
  const side = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  for (let i = 1; i < a.x.length; i++) for (let j = 1; j < b.x.length; j++) {
    const [ax, az, bx, bz, cx, cz, dx, dz] = [a.x[i - 1], a.z[i - 1], a.x[i], a.z[i], b.x[j - 1], b.z[j - 1], b.x[j], b.z[j]];
    if (side(ax, az, bx, bz, cx, cz) !== side(ax, az, bx, bz, dx, dz) && side(cx, cz, dx, dz, ax, az) !== side(cx, cz, dx, dz, bx, bz)) return true;
  }
  return false;
}

