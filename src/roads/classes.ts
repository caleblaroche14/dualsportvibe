import { unmercX, unmercY } from './geo';
import type { Element } from './osm';
import { clipLine, E, type Nodes, type Pt, TILE_ZOOM } from './tiles';

/**
 * Which roads the state itself calls Class 4, Class VI or a legal trail. OpenStreetMap doesn't record that, so it comes
 * from the road maps Vermont and New Hampshire publish. If they don't answer, the map is simply used without it.
 */
export type LegalClass = 'Class 4' | 'Class VI' | 'Legal trail';
export interface Legal { cls: LegalClass; name: string; surface: 'paved' | 'gravel' | 'dirt'; lines: [number, number][][] }

const VT = 'https://maps.vtrans.vermont.gov/arcgis/rest/services/Layers/s1111_rds/FeatureServer/2/query', NH = 'https://maps.dot.nh.gov/arcgis_server/rest/services/Highways/NHDOT_HIGHWAYS_Routes/MapServer/4/query';
type Row = { attributes: Record<string, string | number | null>; geometry?: { paths: [number, number][][] } };
const tidy = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/(^|[\s-])[a-z]/g, (c) => c.toUpperCase()).replace(/^(Lt|Th)\b/, (c) => c.toUpperCase()).replace(/\b(Rd|Trl|Ln|Hwy|Mtn|Knl)\b/g, (c) => ({ Rd: 'Road', Trl: 'Trail', Ln: 'Lane', Hwy: 'Highway', Mtn: 'Mountain', Knl: 'Knoll' })[c]!);
const STATES: { box: [number, number, number, number]; url: string; where: string; fields: string; read: (a: Row['attributes']) => Omit<Legal, 'lines'> }[] = [
  { box: [-73.45, 42.72, -71.46, 45.02], url: VT, where: 'AOTCLASS IN (4,7,70)', fields: 'AOTCLASS,SURFACETYPE,RDFLNAME,PRIMARYNAME',
    read: (a) => ({ cls: a.AOTCLASS === 4 ? 'Class 4' : 'Legal trail', name: tidy(a.PRIMARYNAME || a.RDFLNAME), surface: a.SURFACETYPE === 1 ? 'paved' : a.SURFACETYPE === 2 ? 'gravel' : 'dirt' }) },
  { box: [-72.56, 42.69, -70.6, 45.31], url: NH, where: "LEGIS_CLASS='VI'", fields: 'STREET,SURF_TYPE',
    read: (a) => ({ cls: 'Class VI', name: tidy(a.STREET), surface: a.SURF_TYPE === 'Paved' ? 'paved' : 'dirt' }) },
];
/** Asked for in squares this big, so there are few requests. */
const BIG = 12, STORE = 'dualsport-classes-1', asked = new Map<string, Promise<Legal[]>>();

/** The special roads in and around one map tile. Never fails: with no answer there are just none. */
export function legalRoads(x: number, y: number): Promise<Legal[]> {
  const d = 2 ** (TILE_ZOOM - BIG), i = Math.floor(x / d), j = Math.floor(y / d), key = `${i}/${j}`; let p = asked.get(key);
  if (!p) { p = square(i, j, key).catch(() => { asked.delete(key); return []; }); asked.set(key, p); }
  return p;
}
async function square(i: number, j: number, key: string): Promise<Legal[]> {
  const k = 2 ** BIG, w = unmercX(i / k), e = unmercX((i + 1) / k), n = unmercY(j / k), s = unmercY((j + 1) / k), near = STATES.filter(({ box: b }) => w < b[2] && e > b[0] && s < b[3] && n > b[1]);
  if (!near.length) return [];
  const c = typeof caches === 'undefined' ? undefined : await caches.open(STORE).catch(() => undefined), had = await c?.match(`/classes/${key}`);
  if (had) return had.json();
  const out: Legal[] = [];
  for (const list of await Promise.all(near.map(async (st) => {
    const q = new URLSearchParams({ where: st.where, geometry: [w, s, e, n].map((v) => v.toFixed(5)).join(), geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326', outFields: st.fields, returnGeometry: 'true', geometryPrecision: '6', f: 'json' });
    const r = await fetch(`${st.url}?${q}`, { signal: AbortSignal.timeout(9000) }), o = (await r.json()) as { features?: Row[] };
    if (!o.features) throw new Error('No answer about road classes');
    return o.features.flatMap((f) => (f.geometry ? [{ ...st.read(f.attributes), lines: f.geometry.paths }] : []));
  }))) out.push(...list);
  await c?.put(`/classes/${key}`, new Response(JSON.stringify(out))).catch(() => undefined);
  return out;
}

const KM = 40075016, ROADS = /^(tertiary|unclassified|residential|living_street|road|service|track|path|bridleway)$/;
interface Seg { a: Pt; b: Pt; legal: Legal; l: number }
/** Nearest point on a segment, as how far along it (0 to 1) and how far off. */
const nearest = (p: Pt, a: Pt, b: Pt): [number, number] => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return [t, Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1])]; };

/** Mark a tile's roads with the class the state gives them, and add the ones the map is missing. */
export function markLegal(els: Element[], legal: Legal[], tx: number, ty: number, nodes: Nodes): Element[] {
  if (!legal.length) return els;
  const k = 2 ** TILE_ZOOM, X = (lon: number) => (((lon + 180) / 360) * k - tx) * E, Y = (lat: number) => ((0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * k - ty) * E;
  const lat = (unmercY((ty + 0.5) / k) * Math.PI) / 180, unit = (KM * Math.cos(lat)) / k / E, m = (v: number) => v / unit; // tile units from metres
  const lines = legal.flatMap((l) => l.lines.flatMap((p) => clipLine(p.map(([lon, la]): Pt => [X(lon), Y(la)])).map((q) => ({ p: q, l }))));
  if (!lines.length) return els;
  const segs: Seg[] = lines.flatMap(({ p, l }) => p.slice(1).map((b, i) => ({ a: p[i], b, legal: l, l: Math.hypot(b[0] - p[i][0], b[1] - p[i][1]) })));
  const geo = ([x, y]: Pt) => ({ lon: unmercX((tx + x / E) / k), lat: unmercY((ty + y / E) / k) }), out: Element[] = [], ways: { e: Element; p: Pt[] }[] = [];
  const along = (ax: number, ay: number, bx: number, by: number) => Math.abs(ax * bx + ay * by) / ((Math.hypot(ax, ay) || 1) * (Math.hypot(bx, by) || 1));

  for (const e of els) {
    if (!e.tags?.highway || !ROADS.test(e.tags.highway) || !e.geometry || !e.nodes) { out.push(e); continue; }
    const p = e.geometry.map((g): Pt => [X(g!.lon), Y(g!.lat)]), of: (Legal | undefined)[] = [];
    for (let i = 0; i + 1 < p.length; i++) {
      const [a, b] = [p[i], p[i + 1]], mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; let best = m(18), hit: Legal | undefined;
      for (const s of segs) { const [, d] = nearest(mid, s.a, s.b); if (d < best && along(b[0] - a[0], b[1] - a[1], s.b[0] - s.a[0], s.b[1] - s.a[1]) > 0.8) { best = d; hit = s.legal; } }
      of.push(hit);
    }
    // One mapped road can be Class 3 for a while and then Class 4: cut it there, but ignore blips.
    const len = (i: number) => Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]), runs: { from: number; to: number; l: number; legal?: Legal }[] = [];
    of.forEach((l, i) => { const r = runs[runs.length - 1]; if (r && r.legal?.cls === l?.cls && r.legal?.surface === l?.surface) { r.to = i + 1; r.l += len(i); } else runs.push({ from: i, to: i + 1, l: len(i), legal: l }); });
    for (let i = 0; runs.length > 1 && i < runs.length;) if (runs[i].l < m(45)) { const j = i ? i - 1 : 1; runs[j].from = Math.min(runs[j].from, runs[i].from); runs[j].to = Math.max(runs[j].to, runs[i].to); runs[j].l += runs[i].l; runs.splice(i, 1); i = 0; } else i++;
    runs.forEach((r, i) => {
      const w: Element = { ...e, id: e.id! + i / 100, geometry: e.geometry!.slice(r.from, r.to + 1), nodes: e.nodes!.slice(r.from, r.to + 1), tags: { ...e.tags, ...(r.legal && { legal: r.legal.cls, ground: r.legal.surface, ...(!e.tags!.name && r.legal.name && { name: r.legal.name }) }) } };
      out.push(w); ways.push({ e: w, p: p.slice(r.from, r.to + 1) });
    });
  }

  // ---- roads the state knows and the map doesn't
  let made = 0; const first = (tx * k + ty) * 100000 + 90000;
  /** Join an end to the road beside it. */
  const tie = (q: Pt): { at: Pt; id: number } => {
    let best = m(30), hit: { w: (typeof ways)[number]; i: number; t: number } | undefined;
    if (q[0] > 1 && q[1] > 1 && q[0] < E - 1 && q[1] < E - 1) for (const w of ways) for (let i = 0; i + 1 < w.p.length; i++) { const [t, d] = nearest(q, w.p[i], w.p[i + 1]); if (d < best) { best = d; hit = { w, i, t }; } }
    if (!hit) return { at: q, id: nodes.id(tx * E + q[0], ty * E + q[1]) };
    const { w, i, t } = hit, L = Math.hypot(w.p[i + 1][0] - w.p[i][0], w.p[i + 1][1] - w.p[i][1]);
    if (t * L < 6) return { at: w.p[i], id: w.e.nodes![i] };
    if ((1 - t) * L < 6) return { at: w.p[i + 1], id: w.e.nodes![i + 1] };
    const at: Pt = [w.p[i][0] + (w.p[i + 1][0] - w.p[i][0]) * t, w.p[i][1] + (w.p[i + 1][1] - w.p[i][1]) * t], id = nodes.id(tx * E + at[0], ty * E + at[1]);
    w.p.splice(i + 1, 0, at); w.e.geometry!.splice(i + 1, 0, geo(at)); w.e.nodes!.splice(i + 1, 0, id);
    return { at, id };
  };
  const known = ways.map((w) => w.p.slice());
  for (const { p, l } of lines) {
    const pts: Pt[] = []; // every 10 m or so
    p.forEach((b, i) => { if (!i) { pts.push(b); return; } const a = p[i - 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / m(10))); for (let q = 1; q <= n; q++) pts.push([a[0] + ((b[0] - a[0]) * q) / n, a[1] + ((b[1] - a[1]) * q) / n]); });
    const bare = pts.map((q, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; return !known.some((w) => { for (let s = 0; s + 1 < w.length; s++) if (nearest(q, w[s], w[s + 1])[1] < m(24) && along(b[0] - a[0], b[1] - a[1], w[s + 1][0] - w[s][0], w[s + 1][1] - w[s][1]) > 0.55) return true; return false; }); });
    for (let i = 0; i < pts.length; i++) if (bare[i]) {
      const from = i; while (i + 1 < pts.length && bare[i + 1]) i++;
      const run = pts.slice(from, i + 1); let L = 0; for (let q = 1; q < run.length; q++) L += Math.hypot(run[q][0] - run[q - 1][0], run[q][1] - run[q - 1][1]);
      const edge = (q: Pt) => q[0] <= 1 || q[1] <= 1 || q[0] >= E - 1 || q[1] >= E - 1;
      if (run.length < 2 || (L < m(70) && !edge(run[0]) && !edge(run[run.length - 1]))) continue;
      const a = tie(run[0]), b = tie(run[run.length - 1]), mid = run.slice(1, -1).filter((q) => Math.hypot(q[0] - a.at[0], q[1] - a.at[1]) > 8 && Math.hypot(q[0] - b.at[0], q[1] - b.at[1]) > 8);
      if (a.id === b.id) continue;
      const w: Element = { type: 'way', id: first + made++, tags: { highway: 'track', legal: l.cls, ground: l.surface, ...(l.name && { name: l.name }) }, geometry: [a.at, ...mid, b.at].map(geo), nodes: [a.id, ...mid.map((q) => nodes.id(tx * E + q[0], ty * E + q[1])), b.id] };
      out.push(w);
    }
  }
  return out;
}
