import { clamp, smoothstep } from '../physics/math';
import { makeNoise } from '../world/demoTrack';
import type { Terrain, Tone } from '../world/terrain';
import { KIND, SPECIES } from '../world/trees';
import { boxAround, raise, type Mass } from './buildings';
import { fill, smoother, streamLevel, type Ground, type Region } from './build';
import { LAND, type Cover, type Look } from './cover';
import { boxOf, meets, type Box, type Building } from './osm';

/** Metres per square of the cover grids. */
export const CELL = 4;
/** What a page looks like and what grows there, per square of CELL metres, from corner x0, z0. */
export interface Skin {
  x0: number; z0: number; m: number;
  /** Ground colour (sRGB) and how closed the tree canopy is. */
  tint: Uint8Array;
  /** Short grass, tall grass, crops, flowers. */
  grow: Uint8Array;
}
export interface Sheet { pos: Float32Array; flow: Float32Array; idx: Uint32Array }
export interface Dress { trees: Float32Array; seats: Float32Array; skin: Skin; masses: Mass[]; walls: Float32Array; water: Sheet; houses: number }

/** The same number between 0 and 1 for the same spot, every time. */
function dice(i: number, j: number, salt: number) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(salt, 2147483647);
  return () => { h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = (h + 0x6d2b79f5) | 0; return ((h ^ (h >>> 14)) >>> 0) / 4294967296; };
}
const patches = makeNoise(77);
/** Distance between tree spots in closed forest. */
const SPACING = 4.1;

/** Put everything on a square of ground. Only what stands inside `page` is kept, so pages never repeat each other. */
export function dress(g: Ground, t: Terrain, cover: Cover, look: Look | undefined, region: Region, page: Box): Dress {
  const { n, x0, z0 } = g, { m } = cover, { lat, lon } = region.f.origin, k = (x: number, z: number) => Math.round(z - z0) * n + Math.round(x - x0);
  const inPage = (x: number, z: number) => x >= page[0] && x < page[2] && z >= page[1] && z < page[3];
  const land = (x: number, z: number) => cover.land[clamp(Math.floor((z - z0) / CELL), 0, m - 1) * m + clamp(Math.floor((x - x0) / CELL), 0, m - 1)];

  // ---- how dry it is here: decides sagebrush or ferns
  let open = 0, warm = 0, green = 0, dryLand = 0;
  for (let c = 0; c < m * m; c++) {
    if (cover.land[c] === LAND.range || cover.land[c] === LAND.bare) dryLand++;
    if (!look || cover.open[c] + cover.dirt[c] < 130) continue;
    const r = look.rgb[c * 3], gr = look.rgb[c * 3 + 1], b = look.rgb[c * 3 + 2]; open++; warm += (r - b) / (r + gr + b + 1); green += (2 * gr - r - b) / (r + gr + b + 1);
  }
  const arid = look && open > 50 ? smoothstep(0.07, 0.17, warm / open - 1.4 * (green / open)) * smoothstep(0.2, 0.5, dryLand / (m * m)) : Math.abs(lat) > 15 && Math.abs(lat) < 38 ? smoothstep(0.7, 0.95, dryLand / (m * m)) : 0;

  // ---- buildings: every mapped one, plus houses along the streets where the imagery shows a town nobody has drawn
  const all: Box = [x0, z0, x0 + n - 1, z0 + n - 1], mapped = region.buildings.filter((b) => meets(b.box, all)), taken = new Uint8Array(n * n);
  const clear = (b: { pts: [number, number][] }) => b.pts.every(([x, z]) => { const q = x > x0 && z > z0 && x < x0 + n - 1 && z < z0 + n - 1 ? k(x, z) : -1; return q < 0 || (g.gap[q] > 0.6 && !(g.level[q] > -1e9)); });
  const standing = mapped.filter(clear), houses = invent(g, cover, look, mapped, land), block = [...standing, ...houses];
  for (const b of block) {
    const o = boxAround(b.pts), A = o.a + 1.6, B = o.b + 1.6, c = [[-A, -B], [A, -B], [A, B], [-A, B]].map(([a, q]) => [o.x + o.ux * a - o.uz * q, o.z + o.uz * a + o.ux * q]);
    fill(c.flatMap((p, i) => [...p, ...c[(i + 1) % 4]]), x0, z0, n, 1, taken, 1);
  }
  const mid = (b: Building): [number, number] => [(b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2];
  // In four quarters, so only what's in view gets drawn.
  const quarters = [0, 1, 2, 3].map((q) => raise(block.filter((b) => { const [x, z] = mid(b); return inPage(x, z) && +(x >= (page[0] + page[2]) / 2) + 2 * +(z >= (page[1] + page[3]) / 2) === q; }), (x, z) => t.heightAt(x, z), { tiles: lat > 34 && lat < 47.5 && lon > -10 && lon < 30 }));
  const walls = Float32Array.from(quarters.flatMap((q) => [...q.walls]));

  // ---- trees, as thick as the photo shows them
  const wood = new Uint8Array(m * m); region.mark('wood', x0, z0, m, CELL, wood, 1);
  const crown = new Uint8Array(m * m), needles = new Uint8Array(m * m);
  for (const a of region.areas) if (a.needles !== undefined && meets(a.box, all)) fill(a.seg, x0 + CELL / 2, z0 + CELL / 2, m, CELL, needles, a.needles ? 1 : 2);
  for (let c = 0; c < m * m; c++) {
    let s = cover.tree[c] / 255;
    if (wood[c]) s = look?.sharp ? Math.min(1, s * 1.4) : Math.max(s, 0.85);
    else if (cover.land[c] === LAND.crops) s = s < 0.6 ? 0 : s; // a dark crop is not a wood; only clear clumps and hedges count
    // Err on the side of forest: anything that looks half wooded grows in thick, faint speckle stays thin.
    crown[c] = 255 * clamp(s < 0.22 ? s * 0.4 : 0.09 + (s - 0.22) * 1.55, 0, 1);
  }
  const canopy = smoother(crown, m, CELL), trees: number[] = [], base = region.base;
  const up = (x: number, z: number) => 1 / Math.hypot(1, (t.heightAt(x + 2, z) - t.heightAt(x - 2, z)) / 4, (t.heightAt(x, z + 2) - t.heightAt(x, z - 2)) / 4);
  const seats: number[] = [], put = (x: number, z: number, s: number, turn: number, kind: number) => { trees.push(x, z, s, turn, kind); seats.push(t.heightAt(x, z)); };
  /** Go over the page in jittered squares. */
  const scatter = (gap: number, salt: number, f: (x: number, z: number, q: number, rnd: () => number) => void) => {
    for (let j = Math.floor(page[1] / gap); j * gap < page[3]; j++) for (let i = Math.floor(page[0] / gap); i * gap < page[2]; i++) {
      const rnd = dice(i, j, salt), x = (i + 0.08 + rnd() * 0.84) * gap, z = (j + 0.08 + rnd() * 0.84) * gap;
      if (inPage(x, z)) f(x, z, k(x, z), rnd);
    }
  };
  const redwoods = lat > 36 && lat < 42.5 && lon > -124.6 && lon < -121.9;
  const pick = (x: number, z: number, q: number, e: number, rnd: () => number) => {
    const stand = patches(x / 170, z / 170 + 80, 2), r = rnd(), leaf = needles[clamp(Math.floor((z - z0) / CELL), 0, m - 1) * m + clamp(Math.floor((x - x0) / CELL), 0, m - 1)];
    const cold = clamp((Math.abs(lat) - 40) / 13 + Math.max(0, e - 700) / 1100, 0.06, 0.97), evergreen = leaf === 1 ? 0.95 : leaf === 2 ? 0.05 : clamp(cold + stand * 0.7 + arid * 0.5, 0.03, 0.97);
    if (q >= 0 && r < 0.012) return KIND.snag;
    if (redwoods && e < 900 && stand > -0.1 && r < 0.2) return KIND.giant;
    if (rnd() > evergreen) return rnd() < clamp(0.25 + (Math.abs(lat) - 38) / 30 + stand * 0.5, 0.05, 0.75) ? KIND.birch : KIND.maple;
    return arid > 0.4 ? KIND.pine : e > 1500 || Math.abs(lat) > 52 ? (rnd() < 0.72 ? KIND.spruce : KIND.fir) : stand > 0.12 ? KIND.spruce : rnd() < 0.6 ? KIND.pine : KIND.fir;
  };
  scatter(SPACING, 1, (x, z, q, rnd) => {
    const d = canopy(x - x0, z - z0) / 255;
    if (rnd() > d || taken[q] || g.surfaces[q] > 2 || g.level[q] > -1e9) return;
    const y = t.heightAt(x, z), kind = pick(x, z, q, y + base, rnd), sp = SPECIES[kind];
    // Trees in the open spread out; dry country and high ground keep them small.
    const size = (0.68 + rnd() ** 1.5 * 0.7) * (d < 0.4 ? 0.85 : 1) * (1 - 0.62 * arid) * (1 - 0.35 * smoothstep(1700, 2500, (y + base) * (Math.abs(lat) > 40 ? 1.15 : 0.8)));
    if (kind === KIND.giant && rnd() > 0.45) return;
    if (g.gap[q] < (kind === KIND.spruce || kind === KIND.fir ? 0.9 + 0.55 * sp.far.w * size : 1.7 + sp.trunk * size) + (kind === KIND.giant ? 0.9 : 0)) return;
    put(x, z, size, rnd() * 6.283, kind);
  });
  scatter(5.5, 2, (x, z, q, rnd) => {
    if (taken[q] || g.surfaces[q] > 2 || g.level[q] > -1e9 || g.gap[q] < 1.2) return;
    const d = canopy(x - x0, z - z0) / 255, l = land(x, z), r = rnd(), steep = 1 - up(x, z);
    const rock = (l === LAND.bare ? 0.1 : 0.006) + smoothstep(0.12, 0.35, steep) * 0.16, scrub = l === LAND.crops ? 0.004 : l === LAND.built ? 0.06 : l === LAND.range ? 0.16 + arid * 0.3 : l === LAND.bare ? 0.05 + arid * 0.1 : l === LAND.wet ? 0.3 : 0.05 + d * 0.16;
    if (r < rock) put(x, z, 0.5 + rnd() ** 3 * 3.4, rnd() * 6.283, KIND.boulder);
    else if (r < rock + scrub) put(x, z, (0.6 + rnd() * 0.9) * (arid > 0.4 ? 0.8 : 1), rnd() * 6.283, arid > 0.4 ? KIND.sage : KIND.bush);
  });
  const field = new Uint8Array(m * m); region.mark('field', x0, z0, m, CELL, field, 1);
  /** Farmland is worked in parcels: some in crop, some in cut hay, some in grass. */
  const parcel = (x: number, z: number) => dice(Math.floor((x + patches(z / 400, 3, 1) * 60) / 210), Math.floor(z / 260), 9)();
  scatter(27, 3, (x, z, q, rnd) => {
    if (land(x, z) !== LAND.crops || taken[q] || g.surfaces[q] > 0 || g.gap[q] < 5 || canopy(x - x0, z - z0) > 60) return;
    const p = parcel(x, z);
    if (p > 0.6 && p < 0.78 && rnd() < 0.5) put(x, z, 0.9 + rnd() * 0.2, rnd() * 6.283, KIND.bale);
  });

  // ---- ground colour and undergrowth
  const tint = new Uint8Array(m * m * 4), grow = new Uint8Array(m * m * 4), gain = look?.sharp === false ? 1.62 : 1.12;
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const c = j * m + i, x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL, l = cover.land[c], d = crown[c] / 255, o = cover.open[c] / 255, p = parcel(x, z), farm = l === LAND.crops || field[c] === 1;
    if (look) {
      const [r, gr, b] = [look.rgb[c * 3], look.rgb[c * 3 + 1], look.rgb[c * 3 + 2]], grey = (r + gr + b) / 3, more = (v: number) => clamp((grey + (v - grey) * 1.45) * gain, 0, 255);
      // Photo shadows are blue and look like paint on the ground, so hold the blue down.
      const R = more(r), G = more(gr); tint[c * 4] = R; tint[c * 4 + 1] = G; tint[c * 4 + 2] = Math.min(more(b), Math.max(R, G) * 0.78);
    } else tint.set(farm ? (p < 0.6 ? [128, 140, 78] : [176, 160, 104]) : l === LAND.bare ? [172, 150, 122] : l === LAND.snow ? [235, 238, 242] : arid > 0.4 ? [168, 150, 112] : [122, 138, 82], c * 4);
    tint[c * 4 + 3] = crown[c];
    const lush = 1 - 0.7 * arid, rows = farm && p < 0.6 && d < 0.3 && o > 0.4;
    grow[c * 4] = 255 * clamp(l === LAND.bare || l === LAND.snow ? 0.08 : l === LAND.built ? o * 0.7 : Math.max(o * 0.85, d * 0.6) * lush, 0, 1);
    grow[c * 4 + 1] = 255 * (farm ? (p < 0.78 ? 0.04 : 0.6) : l === LAND.range || l === LAND.wet ? 0.5 * lush : l === LAND.built ? 0.02 : 0.2 * (1 - d) * lush);
    grow[c * 4 + 2] = rows ? 255 : 0;
    grow[c * 4 + 3] = 255 * (l === LAND.range ? 0.35 * lush : l === LAND.built || farm ? 0.03 : 0.12 * lush);
  }
  return { trees: Float32Array.from(trees), seats: Float32Array.from(seats), skin: { x0, z0, m, tint, grow }, masses: quarters.map((q) => q.mass).filter((q) => q.pos.length), walls, water: surface(g, t, page), houses: houses.length };
}

/** Houses for built-up land with streets but no mapped buildings. */
function invent(g: Ground, cover: Cover, look: Look | undefined, mapped: Building[], land: (x: number, z: number) => number): Building[] {
  const out: Building[] = [], near = new Set<string>(), key = (x: number, z: number) => `${Math.floor(x / 45)},${Math.floor(z / 45)}`, hard = smoother(cover.hard, cover.m, CELL);
  for (const b of mapped) near.add(key((b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2));
  const spots: [number, number][] = [];
  for (const r of g.roads) {
    if (r.rank < 3 || r.rank > 5) continue;
    let s = r.from ?? 0;
    for (let i = 0; i + 1 < r.line.length / 2; i++) {
      const x = r.line[i * 2], z = r.line[i * 2 + 1], dx = r.line[i * 2 + 2] - x, dz = r.line[i * 2 + 3] - z, L = Math.hypot(dx, dz) || 1, was = Math.floor(s / 21);
      s += L;
      if (Math.floor(s / 21) === was) continue;
      for (const side of [-1, 1]) {
        const rnd = dice(Math.round(x), Math.round(z), 20 + side), w = 9 + rnd() * 6, d = 7.5 + rnd() * 3, off = (r.half + 6.5 + rnd() * 6 + d / 2) * side, ux = dx / L, uz = dz / L, cx = x - uz * off, cz = z + ux * off;
        if (land(cx, cz) !== LAND.built || rnd() < 0.12) continue;
        if (look?.sharp && Math.max(hard(cx - g.x0, cz - g.z0), hard(cx - g.x0 - uz * 5, cz - g.z0 + ux * 5), hard(cx - g.x0 + uz * 5, cz - g.z0 - ux * 5)) < 55) continue;
        let free = true;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (near.has(key(cx + a * 45, cz + b * 45))) free = false;
        if (!free || spots.some(([a, b]) => Math.hypot(a - cx, b - cz) < 16.5)) continue;
        const pts = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([a, b]): [number, number] => [cx + (ux * a - uz * b) / 2, cz + (uz * a + ux * b) / 2]);
        if (!pts.every(([a, b]) => { const i2 = Math.round(a - g.x0), j2 = Math.round(b - g.z0); if (i2 < 0 || j2 < 0 || i2 >= g.n || j2 >= g.n) return false; const q = j2 * g.n + i2; return g.gap[q] > 2 && !(g.level[q] > -1e9); })) continue;
        spots.push([cx, cz]);
        out.push({ id: `made${cx},${cz}`, pts, height: rnd() < 0.45 ? 5.4 : 3.3, kind: 'house', box: boxOf(pts.flat()) });
      }
    }
  }
  return out;
}

/** The drawn water: a sheet over ponds, lakes and rivers, and a ribbon down each stream. */
function surface(g: Ground, t: Terrain, page: Box): Sheet {
  const pos: number[] = [], flow: number[] = [], idx: number[] = [], S = 4, at = new Map<number, number>(), { n } = g;
  const a0 = page[0] - g.x0, b0 = page[1] - g.z0, Q = (page[2] - page[0]) / S;
  const level = (i: number, j: number) => { // a dry corner borrows the level of the water next to it
    let s = 0, c = 0;
    const own = g.level[j * n + i]; if (own === own) return own;
    for (let y = -S; y <= S; y += 2) for (let x = -S; x <= S; x += 2) { const q = i + x, w = j + y; if (q < 0 || w < 0 || q >= n || w >= n) continue; const v = g.level[w * n + q]; if (v === v) { s += v; c++; } }
    return c ? s / c : NaN;
  };
  const vertex = (i: number, j: number) => {
    const key = j * (Q + 1) + i; let v = at.get(key);
    if (v === undefined) { const y = level(a0 + i * S, b0 + j * S); v = y === y ? pos.length / 3 : -1; if (v >= 0) { pos.push(page[0] + i * S, y, page[1] + j * S); flow.push(0, 0, 0, 0); } at.set(key, v); }
    return v;
  };
  if (g.level.some((v) => v === v)) for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) {
    const o = (b0 + j * S) * n + a0 + i * S; let wet = false;
    for (const q of [0, S / 2, S, (S / 2) * n, (S / 2) * n + S / 2, S * n, S * n + S]) { const v = g.level[o + q]; if (v === v) { wet = true; break; } }
    if (!wet) continue;
    const a = vertex(i, j), b = vertex(i + 1, j), c = vertex(i, j + 1), d = vertex(i + 1, j + 1);
    if (a >= 0 && b >= 0 && c >= 0) idx.push(a, c, b);
    if (b >= 0 && c >= 0 && d >= 0) idx.push(b, c, d);
  }
  for (const f of g.flows) {
    if (f.brook.river) continue;
    const w = f.brook.half * 0.95; let last = -1, along = 0;
    for (let i = 0; i < f.x.length; i++) {
      const x = f.x[i], z = f.z[i], a = Math.max(0, i - 1), b = Math.min(f.x.length - 1, i + 1), dx = f.x[b] - f.x[a], dz = f.z[b] - f.z[a], l = Math.hypot(dx, dz) || 1;
      along += i ? Math.hypot(x - f.x[i - 1], z - f.z[i - 1]) : 0;
      if (x < page[0] - 4 || z < page[1] - 4 || x > page[2] + 4 || z > page[3] + 4) { last = -1; continue; }
      const k = Math.round(z - g.z0) * n + Math.round(x - g.x0);
      if (g.level[k] === g.level[k] || t.heightAt(x, z) > f.bed[i] + 0.8) { last = -1; continue; } // joined a lake, or runs under a road
      const here = pos.length / 3;
      for (const o of [-w, 0, w]) { pos.push(x - (dz / l) * o, streamLevel(f.bed[i]), z + (dx / l) * o); flow.push(o, along, clamp((f.bed[a] - f.bed[b]) / l, 0, 1), 1); }
      if (last >= 0) for (const c of [0, 1]) idx.push(last + c, last + c + 1, here + c, last + c + 1, here + c + 1, here + c);
      last = here;
    }
  }
  return { pos: Float32Array.from(pos), flow: Float32Array.from(flow), idx: Uint32Array.from(idx) };
}

/** Colours the ground from the photo: litter under trees close by, treetops from afar. */
export function toneOf(find: (x: number, z: number) => Skin | undefined): Tone {
  const v = [0, 0, 0, 0];
  return (x, z, _y, up, c, far, surface) => {
    if (surface > 3) return;
    const s = find(x, z);
    if (!s) return;
    sampleSkin(s, s.tint, x, z, v);
    const lin = (a: number) => (a / 255) ** 2.2, mix = (r: number, g: number, b: number, k: number) => { c[0] += (r - c[0]) * k; c[1] += (g - c[1]) * k; c[2] += (b - c[2]) * k; };
    mix(lin(v[0]), lin(v[1]), lin(v[2]), surface === 0 ? 0.78 * smoothstep(0.55, 0.85, up) + 0.1 : surface === 3 ? 0.2 : 0.4);
    if (surface === 3) { c[0] *= 0.62; c[1] *= 0.62; c[2] *= 0.62; }
    if (surface !== 0) return;
    const shade = v[3] / 255;
    if (far) mix(0.05, 0.085, 0.028, shade * 0.88); else mix(0.12, 0.11, 0.05, shade * 0.8);
  };
}
/** Smoothly read four bytes a square. */
export function sampleSkin(s: Skin, a: Uint8Array, x: number, z: number, out: number[]) {
  const m = s.m, u = clamp((x - s.x0) / CELL - 0.5, 0, m - 1.001), v = clamp((z - s.z0) / CELL - 0.5, 0, m - 1.001), i = u | 0, j = v | 0, p = u - i, q = v - j, k = (j * m + i) * 4, r = k + m * 4;
  for (let c = 0; c < 4; c++) out[c] = (a[k + c] * (1 - p) + a[k + 4 + c] * p) * (1 - q) + (a[r + c] * (1 - p) + a[r + 4 + c] * p) * q;
}
