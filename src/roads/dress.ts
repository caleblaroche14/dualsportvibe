import { clamp, smoothstep } from '../physics/math';
import { makeNoise } from '../world/demoTrack';
import { woodAt } from '../world/rough';
import type { Terrain, Tone } from '../world/terrain';
import { KIND, SPECIES } from '../world/trees';
import { boxAround, raise, type Mass } from './buildings';
import { fill, smoother, streamLevel, type Ground, type Region } from './build';
import { LAND, type Cover, type Look } from './cover';
import { roadside, type Roadside } from './roadside';
import { boxOf, meets, type Box, type Building } from './osm';

/** Metres per square of the cover grids. */
export const CELL = 4;
/** What a page looks like and what grows there, per square of CELL metres, from corner x0, z0. */
export interface Skin {
  x0: number; z0: number; m: number;
  /** Ground colour (sRGB) and how closed the tree canopy is. */
  tint: Uint8Array;
  /** Short grass, tall grass, crops (and how high they stand), flowers. */
  grow: Uint8Array;
}
export interface Sheet { pos: Float32Array; flow: Float32Array; idx: Uint32Array }
export interface Dress { trees: Float32Array; seats: Float32Array; skin: Skin; masses: Mass[]; walls: Float32Array; water: Sheet; houses: number; side: Roadside }

/** The same number between 0 and 1 for the same spot, every time. */
function dice(i: number, j: number, salt: number) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(salt, 2147483647);
  return () => { h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = (h + 0x6d2b79f5) | 0; return ((h ^ (h >>> 14)) >>> 0) / 4294967296; };
}
const patches = makeNoise(77);
/** Distance between tree spots in closed forest. */
const SPACING = 4.1;
/** Ways a parcel of farmland is worked: how common, its colour, how tall it stands (0: no crop, 1: tall corn) and its flowers. */
const FARMING: { share: number; tint: [number, number, number]; tall: number; grass: number; flower: number; bales?: boolean }[] = [
  { share: 0.17, tint: [104, 134, 58], tall: 1, grass: 0, flower: 0 }, // corn
  { share: 0.13, tint: [204, 172, 96], tall: 0.52, grass: 0, flower: 0 }, // ripe grain
  { share: 0.12, tint: [92, 138, 62], tall: 0.34, grass: 0, flower: 0 }, // beans
  { share: 0.13, tint: [190, 174, 106], tall: 0, grass: 0.4, flower: 0, bales: true }, // cut hay
  { share: 0.12, tint: [118, 90, 64], tall: 0, grass: 0.03, flower: 0 }, // ploughed
  { share: 0.18, tint: [122, 150, 74], tall: 0, grass: 0.95, flower: 0.12 }, // pasture
  { share: 0.09, tint: [156, 156, 88], tall: 0, grass: 0.6, flower: 0.9 }, // wild meadow
  { share: 0.06, tint: [196, 188, 58], tall: 0.44, grass: 0, flower: 0.5 }, // rape in flower
];
/** Which parcel of land a spot is in, what's grown there, and how far its edge is (m). Fields are laid out at their own angle in each neighbourhood. */
export function parcelAt(x: number, z: number) {
  const bend = patches(x / 900 + 31, z / 900, 1) * 0.5, turn = (Math.round(patches(x / 5200, z / 5200 + 9, 1) * 4) / 4) * 1.4 + bend * 0.06, c = Math.cos(turn), s = Math.sin(turn);
  const u = x * c + z * s, v = z * c - x * s, row = Math.floor(v / 230), rv = dice(row, 5, 31), long = 110 + rv() * 190, slip = rv() * long, i = Math.floor((u + slip) / long), rnd = dice(i, row, 9), p = rnd();
  let k = 0, sum = 0; for (; k < FARMING.length - 1; k++) { sum += FARMING[k].share; if (p < sum) break; }
  const a = u + slip - i * long, b = v - row * 230;
  return { ...FARMING[k], edge: Math.min(a, long - a, b, 230 - b), hedge: rnd() };
}

/** Put everything on a square of ground. Only what stands inside `page` is kept, so pages never repeat each other. */
export function dress(g: Ground, t: Terrain, cover: Cover, look: Look | undefined, region: Region, page: Box): Dress {
  const wild = region.wild, { n, x0, z0 } = g, { m } = cover, { lat, lon } = region.f.origin, k = (x: number, z: number) => Math.round(z - z0) * n + Math.round(x - x0);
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

  // ---- trees, as thick as the photo shows them. Every stand has its own kind, age and floor
  const autumn = Math.abs(lat) > 39 && Math.abs(lat) < 52 && (lon > -98 && lon < -60 || lon > 125 && lon < 146), rockies = lon < -100 && lon > -125 && lat > 34, south = Math.abs(lat) < 28, warmDry = lat > 32 && lat < 45 && lon > -10 && lon < 42;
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
    const mix = patches(x / 260 + 50, z / 260, 2) + (rnd() - 0.5) * 0.35; // which neighbours a stand grows with
    if (south && e < 700 && arid < 0.5 && rnd() < 0.3 + mix) return KIND.palm;
    if (arid > 0.55 && lat > 29 && lat < 35 && lon < -109 && lon > -115 && e < 1300) return rnd() < 0.45 ? KIND.cactus : KIND.juniper;
    if (arid > 0.4 && rnd() < 0.6 + mix * 0.6) return KIND.juniper;
    if (warmDry && e < 800) { if (mix > 0.22) return KIND.cypress; if (mix < -0.05 && leaf !== 1) return KIND.oak; }
    if (rockies && e > 1700 && mix > 0.2 && leaf !== 1) return KIND.aspen;
    if (rnd() > evergreen) {
      if (autumn && mix > 0.08 && rnd() < 0.62) return KIND.autumn;
      if (mix < -0.12 && Math.abs(lat) < 50 && rnd() < 0.75) return KIND.oak;
      return rnd() < clamp(0.25 + (Math.abs(lat) - 38) / 30 + stand * 0.5, 0.05, 0.75) ? KIND.birch : KIND.maple;
    }
    if (e > 1200 && Math.abs(lat) > 43 && mix > 0.24) return KIND.larch;
    return arid > 0.4 ? KIND.pine : e > 1500 || Math.abs(lat) > 52 ? (rnd() < 0.72 ? KIND.spruce : KIND.fir) : stand > 0.12 ? KIND.spruce : rnd() < 0.6 ? KIND.pine : KIND.fir;
  };
  scatter(SPACING, 1, (x, z, q, rnd) => {
    let d = canopy(x - x0, z - z0) / 255; const age = patches(x / 120 + 200, z / 120, 2);
    // A soft photo can't show clearings and thickets, so they're filled in.
    const w = wild ? woodAt(x, z) : undefined; // a sharp photo already shows most of it
    if (w) d = Math.min(1, d * (look?.sharp ? 0.45 + 0.55 * w.share : w.share)); else if (!look?.sharp) d *= clamp(0.95 + patches(x / 95, z / 95 + 300, 2) * 1.3, 0.12, 1.15);
    if (rnd() > d || taken[q] || g.surfaces[q] > 2 || g.level[q] > -1e9) return;
    const y = t.heightAt(x, z), kind = pick(x, z, q, y + base, rnd), sp = SPECIES[kind];
    // Trees in the open spread out; dry country and high ground keep them small.
    const size = (0.68 + rnd() ** 1.5 * 0.7) * (w ? w.age : clamp(1.02 + age * 0.75, 0.62, 1.42)) * (d < 0.4 ? 0.85 : 1) * (1 - 0.62 * arid) * (1 - 0.35 * smoothstep(1700, 2500, (y + base) * (Math.abs(lat) > 40 ? 1.15 : 0.8)));
    if (kind === KIND.giant && rnd() > 0.45) return;
    if (g.gap[q] < (kind === KIND.spruce || kind === KIND.fir ? 0.9 + 0.55 * sp.far.w * size : 1.7 + sp.trunk * size) + (kind === KIND.giant ? 0.9 : 0)) return;
    put(x, z, size, rnd() * 6.283, kind);
  });
  if (wild) {
    // Young growth: saplings packed into thickets, and leaning in along the edges of the wood, so it doesn't end like a wall.
    scatter(2.7, 7, (x, z, q, rnd) => {
      const r = rnd(), d = canopy(x - x0, z - z0) / 255; if (d < 0.07 || r > 0.62 || taken[q] || g.surfaces[q] > 0 || g.level[q] > -1e9 || g.gap[q] < 1.3) return;
      const w = woodAt(x, z), edge = smoothstep(0.07, 0.25, d) * (1 - smoothstep(0.35, 0.7, d)), side = 1 - smoothstep(2, 7, g.gap[q]); if (r > (0.42 * w.brush * smoothstep(0.1, 0.5, d) + 0.16 * edge + 0.07 * side * d) * (1 - 0.7 * arid)) return;
      const y = t.heightAt(x, z), bush = rnd() < 0.42, kind = bush ? (arid > 0.4 ? KIND.sage : KIND.bush) : pick(x, z, q, y + base, rnd), size = bush ? 0.5 + rnd() * 1.1 : 0.16 + rnd() ** 1.6 * 0.3;
      if (kind === KIND.giant || kind === KIND.snag || (!bush && g.gap[q] < 0.9 + 0.6 * SPECIES[kind].far.w * size)) return; put(x, z, size, rnd() * 6.283, kind);
    });
    // Rocks and brush keep to the streams.
    for (const f of g.flows) if (!f.brook.river) f.x.forEach((X, i) => {
      if (f.wide && f.wide[i] < 0.1) return; const rnd = dice(Math.round(X * 4), Math.round(f.z[i] * 4), 41), a = Math.max(0, i - 1), b = Math.min(f.x.length - 1, i + 1), dx = f.x[b] - f.x[a], dz = f.z[b] - f.z[a], l = Math.hypot(dx, dz) || 1, half = f.brook.half * (f.wide?.[i] ?? 1);
      for (let c = 0; c < 4; c++) { const e = rnd(), off = (rnd() < 0.5 ? -1 : 1) * (c < 2 ? half * (0.3 + 1.1 * e) : half + 0.8 + e * 3), al = (rnd() - 0.5) * 5, x = X - (dz / l) * off + (dx / l) * al, z = f.z[i] + (dx / l) * off + (dz / l) * al, s = rnd(), what = rnd(); if (!inPage(x, z) || g.gap[k(x, z)] < 0.7 || g.gap[k(x, z)] < s * 1.2 || taken[k(x, z)]) continue;
        if (c < 2 ? what < 0.6 : what < 0.35) put(x, z, 0.3 + s ** 2.2 * 1.7, rnd() * 6.283, KIND.boulder); else if (c > 1 && what < 0.62 && arid < 0.5) put(x, z, 0.6 + s * 0.8, rnd() * 6.283, KIND.bush); }
    });
  }
  scatter(5.5, 2, (x, z, q, rnd) => {
    if (taken[q] || g.surfaces[q] > 2 || g.level[q] > -1e9 || g.gap[q] < 1.2) return;
    const d = canopy(x - x0, z - z0) / 255, l = land(x, z), r = rnd(), steep = 1 - up(x, z);
    const rock = (l === LAND.bare ? 0.1 : 0.006) + smoothstep(0.12, 0.35, steep) * 0.16, crag = patches(x / 60 + 90, z / 60, 2), hedge = l === LAND.crops && parcelAt(x, z), hedged = hedge && hedge.edge < 3.2 && hedge.hedge > 0.55, scrub = hedged ? 0.75 : l === LAND.crops ? 0.004 : l === LAND.built ? 0.06 : l === LAND.range ? 0.16 + arid * 0.3 : l === LAND.bare ? 0.05 + arid * 0.1 : l === LAND.wet ? 0.3 : 0.05 + d * 0.16;
    if (wild && l !== LAND.crops && l !== LAND.built) { // outcrops: a big one with its rubble round it, more of them on steep and stony ground
      const c = patches(x / 34 + 510, z / 34, 2), v = smoothstep(0.26, 0.46, c + steep * 0.35); if (r < 0.02 + 0.3 * v) { const s = 0.35 + rnd() ** 2.6 * (1 + 4.6 * v); if (g.gap[q] > 0.5 + s * 0.6) return put(x, z, s, rnd() * 6.283, KIND.boulder); }
    }
    if (hedged && rnd() < 0.24 && g.gap[q] > 4) return put(x, z, 0.55 + rnd() * 0.5, rnd() * 6.283, pick(x, z, q, t.heightAt(x, z) + base, rnd));
    if (r < rock + (crag > 0.42 && l !== LAND.crops && l !== LAND.built ? (crag - 0.42) * 1.1 : 0)) return put(x, z, 0.5 + rnd() ** 3 * (crag > 0.42 ? 5.5 : 3.4), rnd() * 6.283, KIND.boulder);
    if (r < rock + scrub) put(x, z, (0.6 + rnd() * 0.9) * (arid > 0.4 ? 0.8 : 1), rnd() * 6.283, arid > 0.4 ? KIND.sage : KIND.bush);
  });
  const field = new Uint8Array(m * m); region.mark('field', x0, z0, m, CELL, field, 1);
  scatter(27, 3, (x, z, q, rnd) => {
    if (land(x, z) !== LAND.crops || taken[q] || g.surfaces[q] > 0 || g.gap[q] < 5 || canopy(x - x0, z - z0) > 60) return;
    const p = parcelAt(x, z);
    if (p.bales && p.edge > 6 && rnd() < 0.5) put(x, z, 0.9 + rnd() * 0.2, rnd() * 6.283, KIND.bale);
  });

  // ---- ground colour and undergrowth
  const tint = new Uint8Array(m * m * 4), grow = new Uint8Array(m * m * 4), gain = look?.sharp === false ? 1.62 : 1.12;
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const c = j * m + i, x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL, l = cover.land[c], d = crown[c] / 255, o = cover.open[c] / 255, farm = l === LAND.crops || field[c] === 1, p = farm ? parcelAt(x, z) : undefined;
    if (look) {
      const [r, gr, b] = [look.rgb[c * 3], look.rgb[c * 3 + 1], look.rgb[c * 3 + 2]], grey = (r + gr + b) / 3, more = (v: number) => clamp((grey + (v - grey) * 1.45) * gain, 0, 255);
      // Photo shadows are blue and look like paint on the ground, so hold the blue down.
      const R = more(r), G = more(gr); tint[c * 4] = R; tint[c * 4 + 1] = G; tint[c * 4 + 2] = Math.min(more(b), Math.max(R, G) * 0.78);
    } else tint.set(p ? p.tint : l === LAND.bare ? [172, 150, 122] : l === LAND.snow ? [235, 238, 242] : arid > 0.4 ? [168, 150, 112] : [122, 138, 82], c * 4);
    if (p && look && d < 0.3 && p.edge > 2) { const lum = (tint[c * 4] + tint[c * 4 + 1]) / (p.tint[0] + p.tint[1]), k = clamp(lum, 0.7, 1.35); for (let b = 0; b < 3; b++) tint[c * 4 + b] += (Math.min(255, p.tint[b] * k) - tint[c * 4 + b]) * 0.55; }
    tint[c * 4 + 3] = crown[c];
    const lush = 1 - 0.7 * arid, rows = p && p.tall && d < 0.3 && o > 0.4 && p.edge > 1.5, wild = patches(x / 75 + 400, z / 75, 2), thick = clamp(0.9 + wild * 1.2, 0.25, 1.5);
    grow[c * 4] = 255 * clamp(l === LAND.bare || l === LAND.snow ? 0.08 : l === LAND.built ? o * 0.7 : p && d < 0.3 ? p.grass * thick : Math.max(o * 0.85, d * 0.6) * lush * thick, 0, 1);
    grow[c * 4 + 1] = 255 * clamp(p ? (p.bales || p.tall ? 0.03 : p.grass * 0.45 * thick) : l === LAND.range || l === LAND.wet ? 0.5 * lush * thick : l === LAND.built ? 0.02 : 0.2 * (1 - d) * lush * thick, 0, 1);
    grow[c * 4 + 2] = rows ? 255 * p.tall : 0;
    grow[c * 4 + 3] = 255 * clamp(p ? p.flower : l === LAND.built ? 0.03 : (l === LAND.range ? 0.35 : 0.12) * lush * Math.max(0.1, 1 + patches(x / 48, z / 48 + 700, 1) * 3), 0, 1);
  }
  const side = roadside(g, t, region, page, land, (x, z) => canopy(x - x0, z - z0) / 255, taken);
  return { side, trees: Float32Array.from(trees), seats: Float32Array.from(seats), skin: { x0, z0, m, tint, grow }, masses: quarters.map((q) => q.mass).filter((q) => q.pos.length), walls, water: surface(g, t, page, region.wild), houses: houses.length };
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

/** A stream with a point every metre or so, for water that follows every step in its bed. */
function finer(f: Ground['flows'][number]) {
  const x: number[] = [], z: number[] = [], bed: number[] = [], wide: number[] = [], N = f.x.length;
  for (let i = 0; i < N; i++) { const j = Math.min(N - 1, i + 1), m = i < N - 1 ? Math.max(1, Math.round(Math.hypot(f.x[j] - f.x[i], f.z[j] - f.z[i]) / 1.3)) : 1, a = f.wide?.[i] ?? 1, b = f.wide?.[j] ?? 1; for (let q = 0; q < m; q++) { const u = q / m; x.push(f.x[i] + (f.x[j] - f.x[i]) * u); z.push(f.z[i] + (f.z[j] - f.z[i]) * u); bed.push(f.bed[i] + (f.bed[j] - f.bed[i]) * u); wide.push(a + (b - a) * u); } }
  return { brook: f.brook, x, z, bed, wide };
}
/** The drawn water: a sheet over ponds, lakes and rivers, and a ribbon down each stream. */
function surface(g: Ground, t: Terrain, page: Box, wild: boolean): Sheet {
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
  for (const run of g.flows) {
    if (run.brook.river) continue;
    const f = wild ? finer(run) : run;
    const w = f.brook.half * 0.95; let last = -1, along = 0;
    for (let i = 0; i < f.x.length; i++) {
      const x = f.x[i], z = f.z[i], lie = wild ? t.heightAt(x, z) : 0, a = Math.max(0, i - 1), b = Math.min(f.x.length - 1, i + 1), W = w * (f.wide?.[i] ?? 1), dx = f.x[b] - f.x[a], dz = f.z[b] - f.z[a], l = Math.hypot(dx, dz) || 1;
      along += i ? Math.hypot(x - f.x[i - 1], z - f.z[i - 1]) : 0;
      if (x < page[0] - 4 || z < page[1] - 4 || x > page[2] + 4 || z > page[3] + 4) { last = -1; continue; }
      const k = Math.round(z - g.z0) * n + Math.round(x - g.x0);
      if (W < 0.12 || g.level[k] === g.level[k] || t.heightAt(x, z) > f.bed[i] + 0.8) { last = -1; continue; } // joined a lake, or runs under a road
      const here = pos.length / 3;
      for (const o of [-W, 0, W]) { const X = x - (dz / l) * o, Z = z + (dx / l) * o, up = wild ? Math.max(streamLevel(f.bed[i]), lie + 0.07) : streamLevel(f.bed[i]); pos.push(X, wild && o ? Math.min(up, t.heightAt(X, Z) + 0.03) : up, Z); flow.push(o, along, clamp((f.bed[a] - f.bed[b]) / l, 0, 1), 1); }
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
    if (shade < 0.02) return;
    // Treetops from afar drift from blue-green to gold; the floor close by goes from needles to moss to old leaves.
    const a = patches(x / 170, z / 170 + 80, 2), b = patches(x / 38 + 60, z / 38, 2);
    if (far) mix(0.05 + a * -0.03 + b * 0.012, 0.085 + b * 0.015, 0.028 - a * -0.012, shade * 0.88);
    else if (b > 0.12) mix(0.075, 0.105, 0.032, shade * 0.8); else if (b < -0.2) mix(0.175, 0.105, 0.05, shade * 0.8); else mix(0.125, 0.105, 0.052, shade * 0.8);
  };
}
/** Smoothly read four bytes a square. */
export function sampleSkin(s: Skin, a: Uint8Array, x: number, z: number, out: number[]) {
  const m = s.m, u = clamp((x - s.x0) / CELL - 0.5, 0, m - 1.001), v = clamp((z - s.z0) / CELL - 0.5, 0, m - 1.001), i = u | 0, j = v | 0, p = u - i, q = v - j, k = (j * m + i) * 4, r = k + m * 4;
  for (let c = 0; c < 4; c++) out[c] = (a[k + c] * (1 - p) + a[k + 4 + c] * p) * (1 - q) + (a[r + c] * (1 - p) + a[r + 4 + c] * p) * q;
}
