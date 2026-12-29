import { POOL } from '../world/mire';
import { Terrain } from '../world/terrain';
import { groundPatch, pagePatches, type Patch } from '../world/terrainMesh';
import type { Mass } from './buildings';
import { APRON, PAGE, Region, SPRING_REACH, type Road } from './build';
import { LAND, readCover } from './cover';
import { CELL, dress, toneOf, type Sheet, type Skin } from './dress';
import { DemTiles, resample } from './elevation';
import { Frame, mercX, mercY } from './geo';
import { LandCover, landImage, photograph } from './imagery';
import type { Box } from './osm';
import type { PlaceRequest } from './place';
import { legalRoads, markLegal } from './classes';
import { fetchTile, Nodes, TILE_ZOOM, tileElements, trimTiles } from './tiles';
import { roadStrips, type Strip } from './roadMesh';

export interface PageData {
  px: number; pz: number; heights: Float32Array; surfaces: Uint8Array; patches: Patch[];
  trees: Float32Array; seats: Float32Array; skin: Skin; masses: Mass[]; walls: Float32Array; tall: Mass[]; small: Mass[]; rails: Float32Array; water: Sheet; roads: Road[]; strips: Strip[]; pools: Float32Array; stones: Float32Array;
}
export type FromWorker = { step: string } | { start: { x: number; z: number; yaw: number }; base: number } | { page: PageData } | { far: Patch; x: number; z: number; size: number } | { saved: number; of: number } | { error: string; fatal: boolean };
export type ToWorker = { open: PlaceRequest; /** Use the second land generator. */ wild?: boolean } | { want: [number, number][] } | { far: [number, number, number] } | { rest: boolean };
const post = postMessage as (m: FromWorker, t?: Transferable[]) => void;

const why = (e: unknown) => (e instanceof TypeError && /fetch|network|load failed/i.test(e.message) ? 'Could not reach the map servers. Check your connection.' : (e as Error).message);
/** How far past a page its roads must be known, so they get the same heights whichever page is built first. */
const REACH = 1200;

let resting = false;
class Place {
  readonly f: Frame; region: Region; dem: DemTiles; coarse: DemTiles; cover: LandCover;
  private asked = new Map<string, Promise<void>>();
  private version = 0;
  private want: [number, number][] = []; private going = new Set<string>(); private done = new Set<string>();
  constructor(readonly req: PlaceRequest, private wild = false) { this.f = new Frame(req); this.region = new Region(this.f, 0, wild); this.dem = new DemTiles(this.f); this.coarse = new DemTiles(this.f, 45); this.cover = new LandCover(this.f); }

  private tilesOver(b: Box) {
    const k = 2 ** TILE_ZOOM, out: [number, number][] = [];
    for (let y = Math.floor(mercY(this.f.lat(b[1])) * k); y <= Math.floor(mercY(this.f.lat(b[3])) * k); y++) for (let x = Math.floor(mercX(this.f.lon(b[0])) * k); x <= Math.floor(mercX(this.f.lon(b[2])) * k); x++) out.push([x, y]);
    return out;
  }
  private nodes = new Nodes();
  private tile(x: number, y: number) {
    const key = `${x}/${y}`; let p = this.asked.get(key);
    if (!p) {
      p = Promise.all([fetchTile(x, y), legalRoads(x, y)]).then(([b, legal]) => { this.region.add(markLegal(tileElements(b, x, y, this.nodes), legal, x, y, this.nodes)); this.version++; });
      p.catch(() => this.asked.delete(key)); this.asked.set(key, p);
    }
    return p;
  }
  private land(b: Box) { return Promise.all(this.tilesOver(b).map(([x, y]) => this.tile(x, y))); }

  async open() {
    post({ step: 'Downloading roads' });
    await Promise.all([this.land([-REACH, -REACH, REACH, REACH]), this.dem.cover(-REACH, -REACH, REACH, REACH)]);
    const start = this.region.start(0, 0, this.req.heading);
    await this.dem.cover(start.x - 5, start.z - 5, start.x + 5, start.z + 5);
    this.region.base = Math.round(this.dem.at(start.x, start.z));
    post({ start, base: this.region.base });
    post({ step: 'Reading satellite images and planting trees' });
  }

  wants(list: [number, number][]) { this.want = list; const now = new Set(list.map(String)); for (const k of this.done) if (!now.has(k)) this.done.delete(k); this.next(); }
  private next() {
    while (this.going.size < 4) {
      const p = this.want.find((w) => !this.going.has(String(w)) && !this.done.has(String(w)));
      if (!p) { if (!this.going.size) { this.dem.trim(); void this.ahead(); } return; }
      const key = String(p); this.going.add(key);
      this.build(p[0], p[1]).then(() => { this.going.delete(key); this.done.add(key); this.next(); }, (e) => {
        post({ error: why(e), fatal: false });
        setTimeout(() => { this.going.delete(key); this.next(); }, 6000);
      });
    }
  }

  private async build(px: number, pz: number) {
    const page: Box = [px * PAGE, pz * PAGE, (px + 1) * PAGE, (pz + 1) * PAGE], x0 = page[0] - APRON, z0 = page[1] - APRON, n = PAGE + 2 * APRON + 1, m = (PAGE + 2 * APRON) / CELL;
    const wide: Box = [page[0] - REACH, page[1] - REACH, page[2] + REACH, page[3] + REACH];
    const [land, look] = await Promise.all([
      this.cover.grid(x0, z0, m, CELL).catch(() => new Uint8Array(m * m)), photograph(this.f, x0, z0, m, CELL),
      this.dem.cover(x0, z0, x0 + n, z0 + n), this.land(wide),
    ]);
    for (let v = -1; v !== this.version;) { v = this.version; await this.dem.along(this.region.pending(wide)); }
    if (!this.want.some((w) => w[0] === px && w[1] === pz)) return;
    if (this.wild) { const R = 2 * SPRING_REACH + 60; await this.dem.cover(page[0] - R, page[1] - R, page[2] + R, page[3] + R); this.region.springs(page, this.dem.at); await this.dem.along(this.region.pending(wide)); }
    this.region.settle(wide, this.dem.at);
    if (!look && land.every((l) => l === LAND.none)) this.region.mark('wood', x0, z0, m, CELL, land, LAND.trees);
    const cover = readCover(m, land, look), g = this.region.ground(x0, z0, n, this.dem.patch(x0, z0, x0 + n, z0 + n), cover, CELL);
    const t = new Terrain(1, 1); t.reset(n - 1, 1, g.heights, g.surfaces); t.cx = x0 + (n - 1) / 2; t.cz = z0 + (n - 1) / 2;
    const d = dress(g, t, cover, look, this.region, page);
    t.tone = toneOf(() => d.skin);
    const roads = g.roads, strips = roadStrips(roads, t, page), patches = pagePatches(t, APRON);
    const heights = new Float32Array(PAGE * PAGE), surfaces = new Uint8Array(PAGE * PAGE);
    for (let j = 0; j < PAGE; j++) { const a = (j + APRON) * n + APRON; heights.set(g.heights.subarray(a, a + PAGE), j * PAGE); surfaces.set(g.surfaces.subarray(a, a + PAGE), j * PAGE); }
    const out: PageData = { px, pz, heights, surfaces, patches, trees: d.trees, seats: d.seats, skin: d.skin, masses: d.masses, walls: d.walls, tall: d.side.tall, small: d.side.small, rails: d.side.rails, water: d.water, roads, strips, pools: mine(g.pools, page), stones: mine(g.stones, page, 4) };
    post({ page: out }, buffers(out));
  }

  /** The country beyond the pages: a coarse sheet coloured by land cover. */
  async far(x: number, z: number, q = 64) {
    const size = 208 * q, m = size / q, x0 = x - size / 2, z0 = z - size / 2;
    const [kind, look] = await Promise.all([landImage(this.f, x0, z0, size, 416).catch(() => () => 0), photograph(this.f, x0, z0, m, q, true), this.coarse.cover(x0, z0, x0 + size, z0 + size)]);
    const heights = resample(this.coarse.patch(x0, z0, x0 + size, z0 + size), this.f, m + 1, q, x0, z0), surfaces = new Uint8Array((m + 1) ** 2), tint = new Uint8Array(m * m * 4), gain = look?.sharp === false ? 1.62 : 1.12;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const c = j * m + i, k = kind(x0 + (i + 0.5) * q, z0 + (j + 0.5) * q), base = k === LAND.bare ? [172, 150, 122] : k === LAND.crops ? [150, 150, 90] : [122, 138, 82];
      for (let b = 0; b < 3; b++) { const top = b === 2 ? Math.max(tint[c * 4], tint[c * 4 + 1]) * 0.78 : 255, v = look ? Math.min(top, look.rgb[c * 3 + b] * gain) : base[b]; tint[c * 4 + b] = v; }
      tint[c * 4 + 3] = k === LAND.trees ? 235 : 0;
    }
    for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) {
      const c = j * (m + 1) + i, k = kind(x0 + i * q, z0 + j * q), sea = this.region.coast && heights[c] < 0;
      heights[c] = (sea ? 0 : heights[c]) - this.region.base + (k === LAND.trees ? 7 : k === LAND.water ? -0.7 : 0);
      if (k === LAND.water || sea) surfaces[c] = 5;
    }
    const t = new Terrain(1, 1); t.reset(m, q, heights, surfaces); t.cx = x; t.cz = z;
    const tone = toneOf(() => skin), skin: Skin = { x0: 0, z0: 0, m, tint, grow: tint };
    t.tone = (a, b, y, up, c, _f, s) => tone(((a - x0) / q) * CELL, ((b - z0) / q) * CELL, y, up, c, true, s);
    const p = groundPatch(t, 0, 0, 1, m);
    post({ far: p, x, z, size }, buffers(p));
  }

  /** Keep downloading the chosen area while you ride, nearest first. */
  private started = false;
  private async ahead() {
    if (this.started || typeof caches === 'undefined') return;
    this.started = true;
    const h = this.req.size / 2, list = this.tilesOver([-h, -h, h, h]), k = 2 ** TILE_ZOOM, cx = mercX(this.req.lon) * k - 0.5, cy = mercY(this.req.lat) * k - 0.5;
    list.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
    await trimTiles();
    let n = 0;
    for (const [x, y] of list) {
      while (resting) await new Promise((r) => setTimeout(r, 2000));
      // Only into the browser's store: it's read when a page needs it.
      try { await fetchTile(x, y); if (++n % 5 === 0 || n === list.length) post({ saved: n, of: list.length }); } catch { /* it will be asked for again if you ride there */ }
      await new Promise((r) => setTimeout(r, 60));
    }
  }
}
/** The hollows whose middle is on this page. */
function mine(p: Float32Array, b: Box, size = POOL) { const out: number[] = []; for (let o = 0; o < p.length; o += size) if (p[o] >= b[0] && p[o] < b[2] && p[o + 1] >= b[1] && p[o + 1] < b[3]) out.push(...p.subarray(o, o + size)); return new Float32Array(out); }
/** Every typed array in a message, to hand over instead of copying. */
function buffers(v: unknown, out = new Set<ArrayBuffer>()): ArrayBuffer[] {
  if (ArrayBuffer.isView(v)) { if (v.byteLength) out.add(v.buffer as ArrayBuffer); }
  else if (v && typeof v === 'object') for (const q of Object.values(v)) buffers(q, out);
  return [...out];
}

let place: Place | undefined;
onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if ('open' in m) { place = new Place(m.open, m.wild); place.open().catch((err) => post({ error: why(err), fatal: true })); }
  else if ('want' in m) place?.wants(m.want);
  else if ('rest' in m) { resting = m.rest; if (resting) place?.wants([]); }
  else place?.far(m.far[0], m.far[1], m.far[2]).catch(() => undefined);
};
