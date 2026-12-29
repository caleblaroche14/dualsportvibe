import { unmercX, unmercY } from './geo';
import type { Element } from './osm';

/** OpenStreetMap as vector tiles, from OpenFreeMap: free, no key, no quota. */
const INDEX = 'https://tiles.openfreemap.org/planet';
export const TILE_ZOOM = 14;
const STORE = 'dualsport-tiles-1', KEEP = 2500;

let address: Promise<string> | undefined;
const newest = () => (address ??= fetch(INDEX).then(async (r) => ((await r.json()) as { tiles: string[] }).tiles[0]).catch((e) => { address = undefined; throw e; }));
/** One tile, from the browser's own store if it's been fetched before. */
export async function fetchTile(x: number, y: number): Promise<Uint8Array> {
  const c = typeof caches === 'undefined' ? undefined : await caches.open(STORE).catch(() => undefined), key = `/osm-tile/${TILE_ZOOM}/${x}/${y}`, had = await c?.match(key);
  if (had) return new Uint8Array(await had.arrayBuffer());
  let last: unknown;
  for (let go = 0; go < 4; go++) {
    if (go) await new Promise((r) => setTimeout(r, 700 * 2 ** go));
    try {
      const r = await fetch((await newest()).replace('{z}', `${TILE_ZOOM}`).replace('{x}', `${x}`).replace('{y}', `${y}`));
      if (!r.ok && r.status !== 404) throw new Error(`The map server said ${r.status}`);
      const b = r.ok ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array(0); // nothing mapped at all: open sea
      await c?.put(key, new Response(b)).catch(() => undefined);
      return b;
    } catch (e) { last = e; }
  }
  throw last;
}
/** Forget the oldest tiles once there are a great many. */
export async function trimTiles() {
  const c = typeof caches === 'undefined' ? undefined : await caches.open(STORE).catch(() => undefined), keys = (await c?.keys()) ?? [];
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) await c!.delete(k);
}

// ------------------------------------------------------- the tile format (Mapbox Vector Tile, a protocol buffer)
export type Pt = [number, number];
export interface Feature { kind: number; tags: Record<string, string | number | boolean>; parts: Pt[][] }
export interface Layer { extent: number; features: Feature[] }
class Reader {
  i = 0;
  constructor(readonly b: Uint8Array, readonly end = b.length) {}
  int() { let r = 0, m = 1, c: number; do { c = this.b[this.i++]; r += (c & 127) * m; m *= 128; } while (c > 127); return r; }
  bytes() { const n = this.int(), a = this.b.subarray(this.i, this.i + n); this.i += n; return a; }
  /** Calls back with each field; the callback must read exactly that field if it returns true. */
  each(f: (field: number) => boolean) { while (this.i < this.end) { const t = this.int(); if (f(t >> 3)) continue; const w = t & 7; if (w === 0) this.int(); else if (w === 1) this.i += 8; else if (w === 2) this.bytes(); else this.i += 4; } }
}
const text = new TextDecoder(), zig = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);
export function readTile(b: Uint8Array, wanted: Set<string>): Record<string, Layer> {
  const out: Record<string, Layer> = {}, top = new Reader(b);
  top.each((f) => {
    if (f !== 3) return false;
    const raw = top.bytes(), l = new Reader(raw), keys: string[] = [], values: (string | number | boolean)[] = [], feats: Uint8Array[] = [];
    let name = '', extent = 4096;
    l.each((q) => {
      if (q === 1) name = text.decode(l.bytes()); else if (q === 2) feats.push(l.bytes()); else if (q === 3) keys.push(text.decode(l.bytes())); else if (q === 5) extent = l.int();
      else if (q === 4) {
        const v = new Reader(l.bytes()), d = new DataView(v.b.buffer, v.b.byteOffset, v.b.length); let val: string | number | boolean = '';
        v.each((t) => { if (t === 1) val = text.decode(v.bytes()); else if (t === 2) { val = d.getFloat32(v.i, true); v.i += 4; } else if (t === 3) { val = d.getFloat64(v.i, true); v.i += 8; } else if (t === 4 || t === 5) val = v.int(); else if (t === 6) val = zig(v.int()); else if (t === 7) val = v.int() === 1; else return false; return true; });
        values.push(val);
      } else return false;
      return true;
    });
    if (!wanted.has(name)) return true;
    out[name] = { extent, features: feats.map((fb) => {
      const r = new Reader(fb), feat: Feature = { kind: 0, tags: {}, parts: [] };
      r.each((q) => {
        if (q === 3) feat.kind = r.int();
        else if (q === 2) { const t = new Reader(r.bytes()); while (t.i < t.end) { const k = t.int(); feat.tags[keys[k]] = values[t.int()]; } }
        else if (q === 4) {
          const g = new Reader(r.bytes()); let x = 0, y = 0, part: Pt[] = [];
          while (g.i < g.end) {
            const c = g.int(), op = c & 7;
            if (op === 7) { if (part.length) part.push([...part[0]]); continue; }
            for (let n = c >> 3; n > 0; n--) { x += zig(g.int()); y += zig(g.int()); if (op === 1) feat.parts.push((part = [])); part.push([x, y]); }
          }
        } else return false;
        return true;
      });
      return feat;
    }) };
    return true;
  });
  return out;
}

// ------------------------------------------------------- from tiles back to a road network
const LAYERS = new Set(['transportation', 'transportation_name', 'building', 'water', 'waterway', 'landcover', 'landuse']);
export const E = 4096;
/** Points this close (tile units, about 0.4 m each) are the same junction. */
const SAME = 2.5;
/** Gives every spot where roads meet one number, across all tiles. */
export class Nodes {
  private at = new Map<number, [number, number, number][]>(); private next = 1;
  id(x: number, y: number) {
    const i = Math.floor(x / 4), j = Math.floor(y / 4);
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) for (const p of this.at.get((i + a) * 33554432 + j + b) ?? []) if (Math.hypot(p[0] - x, p[1] - y) <= SAME) return p[2];
    const k = i * 33554432 + j, l = this.at.get(k), p: [number, number, number] = [x, y, this.next++];
    if (l) l.push(p); else this.at.set(k, [p]);
    return p[2];
  }
}

/** Cut a line to the tile, so neighbouring tiles share end points instead of overlapping. */
export function clipLine(p: Pt[]): Pt[][] {
  const out: Pt[][] = []; let now: Pt[] = [];
  for (let i = 0; i + 1 < p.length; i++) {
    const [ax, ay] = p[i], dx = p[i + 1][0] - ax, dy = p[i + 1][1] - ay; let t0 = 0, t1 = 1, ok = true;
    for (const [d, q] of [[-dx, ax], [dx, E - ax], [-dy, ay], [dy, E - ay]]) { if (d === 0) { if (q < 0) ok = false; } else { const r = q / d; if (d < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r); } }
    if (!ok || t0 >= t1) { if (now.length) out.push(now); now = []; continue; }
    if (!now.length || t0 > 0) { if (now.length) out.push(now); now = [[ax + dx * t0, ay + dy * t0]]; }
    now.push([ax + dx * t1, ay + dy * t1]);
    if (t1 < 1) { out.push(now); now = []; }
  }
  if (now.length) out.push(now);
  return out.filter((l) => l.length > 1);
}
function clipRing(p: Pt[]): Pt[] {
  for (const [axis, lim, sign] of [[0, 0, 1], [0, E, -1], [1, 0, 1], [1, E, -1]]) {
    const out: Pt[] = [], ins = (q: Pt) => (q[axis] - lim) * sign >= 0;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i];
      if (ins(a) !== ins(b)) { const t = (lim - a[axis]) / (b[axis] - a[axis]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      if (ins(b)) out.push(b);
    }
    p = out;
  }
  return p;
}

interface Track { p: Pt[]; tags: Record<string, string>; bridge: boolean }
/** Put back the junctions: tiles keep the shapes of roads but not the points they share. */
function join(roads: Track[]) {
  const cells = new Map<number, [number, number][]>(), C = 48, key = (i: number, j: number) => i * 4096 + j, extra = new Map<string, [number, Pt][]>();
  const over = (ax: number, ay: number, bx: number, by: number, f: (k: number) => void) => { for (let j = Math.floor((Math.min(ay, by) - 3) / C); j <= Math.floor((Math.max(ay, by) + 3) / C); j++) for (let i = Math.floor((Math.min(ax, bx) - 3) / C); i <= Math.floor((Math.max(ax, bx) + 3) / C); i++) f(key(i + 8, j + 8)); };
  roads.forEach((r, n) => { for (let s = 0; s + 1 < r.p.length; s++) over(...r.p[s], ...r.p[s + 1], (k) => { const l = cells.get(k); if (l) l.push([n, s]); else cells.set(k, [[n, s]]); }); });
  const add = (n: number, s: number, t: number, p: Pt) => { const [a, b] = [roads[n].p[s], roads[n].p[s + 1]]; if (Math.hypot(a[0] - p[0], a[1] - p[1]) <= SAME || Math.hypot(b[0] - p[0], b[1] - p[1]) <= SAME) return; const k = `${n},${s}`, l = extra.get(k); if (l) l.push([t, p]); else extra.set(k, [[t, p]]); };
  const done = new Set<string>();
  for (const list of cells.values()) for (let a = 0; a < list.length; a++) for (let b = 0; b < list.length; b++) {
    const [n, s] = list[a], [m, q] = list[b];
    if (n === m || done.has(`${n},${s},${m},${q}`)) continue;
    done.add(`${n},${s},${m},${q}`);
    const A = roads[n].p, [c, d] = [roads[m].p[q], roads[m].p[q + 1]], ex = d[0] - c[0], ey = d[1] - c[1], L2 = ex * ex + ey * ey || 1;
    // A point of this road lying on the other one. On a bridge only the ends touch anything.
    for (const v of [s, s + 1]) {
      const end = v === 0 || v === A.length - 1;
      if ((roads[n].bridge && !end) || (roads[m].bridge && !end)) continue;
      const t = ((A[v][0] - c[0]) * ex + (A[v][1] - c[1]) * ey) / L2;
      if (t > 0 && t < 1 && Math.hypot(c[0] + ex * t - A[v][0], c[1] + ey * t - A[v][1]) <= (end ? SAME : 1.2)) add(m, q, t, A[v]);
    }
    if (n > m || roads[n].bridge || roads[m].bridge) continue;
    // Two roads crossing where neither kept a point.
    const [g, h] = [A[s], A[s + 1]], fx = h[0] - g[0], fy = h[1] - g[1], z = fx * ey - fy * ex;
    if (Math.abs(z) < 1e-6) continue;
    const u = ((c[0] - g[0]) * ey - (c[1] - g[1]) * ex) / z, w = ((c[0] - g[0]) * fy - (c[1] - g[1]) * fx) / z;
    if (u > 0 && u < 1 && w > 0 && w < 1) { const p: Pt = [g[0] + fx * u, g[1] + fy * u]; add(n, s, u, p); add(m, q, w, p); }
  }
  for (const [n, r] of roads.entries()) {
    const out: Pt[] = [];
    r.p.forEach((p, s) => {
      const mid = (extra.get(`${n},${s}`) ?? []).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
      for (const q of [p, ...mid]) { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > SAME + 0.6) out.push(q); else if (s === r.p.length - 1 && out.length > 1) out[out.length - 1] = q; }
    });
    r.p = out;
  }
}

/** A tile as plain OpenStreetMap-like elements, cut to the tile's own square. */
export function tileElements(b: Uint8Array, tx: number, ty: number, nodes: Nodes): Element[] {
  const l = readTile(b, LAYERS), out: Element[] = [], k = 2 ** TILE_ZOOM; let made = 0;
  const first = (tx * k + ty) * 100000, geo = (p: Pt[]) => p.map(([x, y]) => ({ lon: unmercX((tx + x / E) / k), lat: unmercY((ty + y / E) / k) }));
  const str = (v: unknown) => (v === undefined ? '' : String(v));
  // ---- roads
  const names = new Map<number, [Pt, Pt, string, string][]>(), cell = (x: number, y: number) => Math.floor(x / 64) * 1000 + Math.floor(y / 64);
  for (const f of l.transportation_name?.features ?? []) for (const p of f.parts) for (let i = 0; i + 1 < p.length; i++) {
    const n = Math.max(1, Math.ceil(Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) / 50)), seen = new Set<number>();
    for (let q = 0; q <= n; q++) { const c = cell(p[i][0] + ((p[i + 1][0] - p[i][0]) * q) / n, p[i][1] + ((p[i + 1][1] - p[i][1]) * q) / n); if (seen.has(c)) continue; seen.add(c); const e: [Pt, Pt, string, string] = [p[i], p[i + 1], str(f.tags.name), str(f.tags.ref)], g = names.get(c); if (g) g.push(e); else names.set(c, [e]); }
  }
  const nameAt = ([x, y]: Pt) => {
    let best = 5, hit: [Pt, Pt, string, string] | undefined;
    for (let b2 = -1; b2 <= 1; b2++) for (let a = -1; a <= 1; a++) for (const e of names.get(cell(x + a * 64, y + b2 * 64)) ?? []) {
      const [p, q] = e, dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(p[0] + dx * t - x, p[1] + dy * t - y);
      if (d < best) { best = d; hit = e; }
    }
    return hit;
  };
  const roads: Track[] = [];
  for (const f of l.transportation?.features ?? []) {
    const t = f.tags, c = str(t.class), sub = str(t.subclass);
    if (f.kind !== 2 || t.brunnel === 'tunnel') continue;
    const highway = c === 'minor' ? 'unclassified' : c === 'raceway' ? 'service' : c === 'path' ? (sub === 'path' || sub === 'bridleway' ? sub : '') : c;
    if (!highway) continue;
    const small = c === 'path' || c === 'track', surface = t.surface === 'paved' ? 'paved' : t.surface === 'unpaved' && !small ? 'dirt' : '';
    const tags = { highway: highway + (Number(t.ramp) === 1 ? '_link' : ''), ...(surface && { surface }), ...(Number(t.oneway) && { oneway: 'yes' }), ...(t.brunnel === 'bridge' && { bridge: 'yes' }) };
    for (const part of f.parts) for (const p of clipLine(part)) roads.push({ p, tags, bridge: t.brunnel === 'bridge' });
  }
  join(roads);
  for (const r of roads) {
    if (r.p.length < 2) continue;
    const m = r.p.length >> 1, n = nameAt([(r.p[m - 1][0] + r.p[m][0]) / 2, (r.p[m - 1][1] + r.p[m][1]) / 2]);
    out.push({ type: 'way', id: first + made++, tags: { ...r.tags, ...(n?.[2] && { name: n[2] }), ...(n?.[3] && { ref: n[3] }) }, geometry: geo(r.p), nodes: r.p.map(([x, y]) => nodes.id(tx * E + x, ty * E + y)) });
  }
  // ---- buildings: whole ones belong to the tile holding their middle, ones cut by the edge are split
  for (const f of l.building?.features ?? []) for (const p of f.parts) {
    if (p.length < 4 || area(p) <= 0) continue; // holes
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const cut = x0 < -40 || y0 < -40 || x1 > E + 40 || y1 > E + 40;
    if (!cut && (cx < 0 || cy < 0 || cx >= E || cy >= E)) continue;
    const ring = cut ? clipRing(p.slice(0, -1)) : p.slice(0, -1);
    if (ring.length < 3) continue;
    const h = Number(f.tags.render_height ?? 5);
    out.push({ type: 'way', id: first + made++, tags: { building: 'yes', ...(h > 5 && { height: `${h}` }) }, geometry: geo([...ring, ring[0]]) });
  }
  // ---- water and land
  const patch = (parts: Pt[][], tags: Record<string, string>) => { if (parts.length) out.push({ type: 'relation', id: first + made++, tags, members: parts.map((p) => ({ type: 'way', role: '', geometry: geo(p) })) }); };
  for (const f of l.water?.features ?? []) { if (f.kind !== 3 || f.tags.class === 'swimming_pool' || Number(f.tags.intermittent) === 1 || f.tags.brunnel === 'tunnel') continue; patch(f.parts, { natural: 'water', ...(f.tags.class === 'ocean' && { sea: 'yes' }) }); }
  for (const f of l.waterway?.features ?? []) {
    const c = str(f.tags.class);
    if (f.kind !== 2 || !/^(river|stream|canal)$/.test(c) || f.tags.brunnel === 'tunnel' || Number(f.tags.intermittent) === 1) continue;
    for (const part of f.parts) for (const p of clipLine(part)) out.push({ type: 'way', id: first + made++, tags: { waterway: c }, geometry: geo(p) });
  }
  for (const f of l.landcover?.features ?? []) { const c = str(f.tags.class); if (f.kind === 3 && (c === 'wood' || c === 'farmland' || c === 'sand')) patch(f.parts, c === 'wood' ? { natural: 'wood' } : c === 'sand' ? { natural: 'sand' } : { landuse: 'farmland' }); }
  return out;
}
const area = (p: Pt[]) => { let s = 0; for (let i = 0; i + 1 < p.length; i++) s += p[i][0] * p[i + 1][1] - p[i + 1][0] * p[i][1]; return s; };
