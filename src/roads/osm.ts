import { characterOf, soilAt, type RoadStyle } from './character';
import type { Frame, LatLon } from './geo';

/** One mapped road, in local metres. */
export interface Way {
  id: string;
  nodes: number[];
  pts: [number, number][];
  name: string;
  /** Bigger = more important. 1 path, 2 track, 3 lane .. 7 motorway. */
  rank: number;
  half: number;
  /** Index into SURFACES. */
  surface: number;
  oneway: boolean;
  bridge: boolean;
  /** What the state calls it, if that's Class 4, Class VI or a legal trail. */
  legal?: string;
  /** 0..1, how often its dirt turns soft. */
  mud: number;
  style: RoadStyle;
  /** Width of the dirt or gravel strip beside the pavement (m). */
  shoulder: number;
}
export type Box = [x0: number, z0: number, x1: number, z1: number];
export type AreaKind = 'wood' | 'water' | 'field' | 'grass' | 'scrub' | 'bare' | 'sand' | 'built';
/** A mapped patch of ground. `seg` is loose outline segments [x0, z0, x1, z1, ...]; filled even-odd, so holes just work. */
export interface Area { id: string; kind: AreaKind; seg: number[]; box: Box; needles?: boolean }
export interface Brook { id: string; pts: [number, number][]; half: number; river: boolean; box: Box; /** Worked out from the slopes, not on the map. */ made?: boolean }
export interface Building { id: string; pts: [number, number][]; height: number; kind: string; box: Box }
export interface OsmData { ways: Way[]; areas: Area[]; brooks: Brook[]; buildings: Building[]; coast: boolean }

export interface Element {
  type: string; id?: number; tags?: Record<string, string>; nodes?: number[]; geometry?: (LatLon | null)[];
  members?: { type: string; role: string; geometry?: (LatLon | null)[] }[];
}

// [rank, full width]
const CLASS: Record<string, [number, number]> = {
  motorway: [7, 11], trunk: [7, 9], primary: [6, 7.6], secondary: [5, 7], tertiary: [5, 6.4], unclassified: [4, 5.6], residential: [4, 6.4],
  living_street: [3, 5], road: [3, 5], service: [3, 4], track: [2, 3], bridleway: [1, 1.8], path: [1, 1.6],
};
const TARMAC = 4, GRAVEL = 3, SAND = 2, DIRT = 1;

export function surfaceOf(t: Record<string, string>, rank: number): number {
  const s = t.surface ?? '';
  if (/^(asphalt|paved|concrete|chipseal|paving_stones|sett|cobblestone|metal|wood|bricks?)/.test(s)) return TARMAC;
  if (/gravel|pebble|unpaved|rock|stone/.test(s)) return GRAVEL;
  if (/sand/.test(s)) return SAND;
  if (/dirt|ground|earth|compacted|grass|mud|clay/.test(s)) return DIRT;
  if (rank >= 3) return TARMAC;
  return t.tracktype === 'grade1' || t.tracktype === 'grade2' ? GRAVEL : DIRT;
}

const FARM = /^(farmland|orchard|vineyard)$/, SETTLED = /^(residential|commercial|industrial)$/;
function areaKind(t: Record<string, string>): AreaKind | undefined {
  const n = t.natural, l = t.landuse;
  if (n === 'water') return 'water';
  if (n === 'wood' || l === 'forest') return 'wood';
  if (n === 'scrub' || n === 'heath') return 'scrub';
  if (n === 'sand' || n === 'beach') return 'sand';
  if (n === 'bare_rock' || n === 'scree') return 'bare';
  if (l && FARM.test(l)) return 'field';
  if (l && SETTLED.test(l)) return 'built';
  if (n === 'grassland' || l === 'meadow' || l === 'grass') return 'grass';
}
const HEIGHT: Record<string, number> = { shed: 2.4, garage: 2.7, garages: 2.7, hut: 2.5, cabin: 3, barn: 6, church: 9, industrial: 7, warehouse: 8, retail: 5, commercial: 7, apartments: 12, school: 7, hotel: 12, office: 14 };
export function boxOf(p: ArrayLike<number>): Box {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
  return [x0, z0, x1, z1];
}
export const meets = (a: Box, b: Box, m = 0) => a[0] < b[2] + m && b[0] < a[2] + m && a[1] < b[3] + m && b[1] < a[3] + m;

export function parseOsm(elements: Element[], f: Frame): OsmData {
  const out: OsmData = { ways: [], areas: [], brooks: [], buildings: [], coast: false };
  let made = 0;
  const outline = (lines: ((LatLon | null)[] | undefined)[]) => {
    const seg: number[] = [];
    for (const g of lines) if (g) for (let i = 1; i < g.length; i++) {
      const a = g[i - 1], b = g[i];
      if (a && b) seg.push(f.x(a.lon), f.z(a.lat), f.x(b.lon), f.z(b.lat));
    }
    return seg;
  };
  const points = (g: (LatLon | null)[]) => g.filter((p) => p !== null).map((p): [number, number] => [f.x(p.lon), f.z(p.lat)]);
  for (const e of elements) {
    const t = e.tags ?? {}, id = e.id === undefined ? `made${made++}` : e.type[0] + e.id;
    if (e.type === 'way' && t.highway) {
      const cls = CLASS[t.highway.replace('_link', '')];
      if (!cls || !e.geometry || !e.nodes || e.geometry.length < 2) continue;
      if (t.tunnel && t.tunnel !== 'no') continue; // a heightfield has no underneath
      const rough = !!t.legal && t.ground !== 'paved' && t.surface !== 'paved';
      const [rank, width] = rough ? (t.ground === 'gravel' ? [3, 4] : [2, t.legal === 'Legal trail' ? 2.6 : 3.2]) : cls, link = t.highway.endsWith('_link');
      const tagged = parseFloat(t.width ?? ''), lanes = parseInt(t.lanes ?? '');
      let w = tagged > 1 && tagged < 30 ? tagged : rank >= 3 && lanes > 0 && lanes < 9 ? Math.max(lanes * 3.2, 3.6) : link || (t.oneway === 'yes' && rank < 7) ? Math.min(width, 5) : width;
      w = Math.max(w, 1.6);
      const nodes: number[] = [], pts: [number, number][] = [];
      e.geometry.forEach((g, i) => {
        if (!g) return;
        const x = f.x(g.lon), z = f.z(g.lat), p = pts[pts.length - 1];
        if (p && Math.hypot(p[0] - x, p[1] - z) < 0.3) return;
        pts.push([x, z]); nodes.push(e.nodes![i]);
      });
      if (pts.length < 2) continue;
      const name = [t.ref?.split(';')[0], t.name].filter(Boolean).join(' · ') || (rank <= 1 ? 'Trail' : rank === 2 ? 'Dirt track' : 'Unnamed road');
      const { wide, shoulder, ...style } = characterOf(name, id, rank, soilAt(f.origin.lat, f.origin.lon, pts[0][0], pts[0][1]));
      if (!(tagged > 1)) w *= wide;
      out.ways.push({
        id, nodes, pts, rank, style, shoulder, half: w / 2, surface: rough ? (t.ground === 'gravel' ? GRAVEL : DIRT) : surfaceOf(t, rank), legal: t.legal, mud: rough ? (t.ground === 'gravel' ? 0 : 1) : rank <= 2 && !t.surface && !t.tracktype ? 0.45 : 0, oneway: t.oneway === 'yes' || t.highway === 'motorway', bridge: !!t.bridge && t.bridge !== 'no',
        name,
      });
    } else if (t.natural === 'coastline') out.coast = true;
    else if (t.building) {
      if (!e.geometry || e.geometry.length < 4) continue;
      const pts = points(e.geometry); pts.pop();
      const tagged = parseFloat(t.height ?? ''), levels = parseFloat(t['building:levels'] ?? '');
      const box = boxOf(pts.flat()), big = (box[2] - box[0]) * (box[3] - box[1]) > 700;
      out.buildings.push({ id, pts, box, kind: t.building, height: tagged > 1 && tagged < 500 ? tagged : levels > 0 && levels < 150 ? levels * 3.1 + 0.4 : HEIGHT[t.building] ?? (big ? 6 : 4.6) });
    } else if (t.waterway) {
      if (!e.geometry || e.geometry.length < 2) continue;
      const pts = points(e.geometry), river = t.waterway !== 'stream', w = parseFloat(t.width ?? '');
      if (t.intermittent !== 'yes') out.brooks.push({ id, pts, river, half: (w > 0.5 && w < 200 ? w : river ? 9 : 2.4) / 2, box: boxOf(pts.flat()) });
    } else {
      const kind = areaKind(t);
      if (t.sea) out.coast = true;
      if (!kind) continue;
      const seg = e.type === 'way' ? outline([e.geometry]) : outline((e.members ?? []).filter((m) => m.type === 'way').map((m) => m.geometry));
      if (seg.length >= 12) out.areas.push({ id, kind, seg, box: boxOf(seg), needles: t.leaf_type ? t.leaf_type === 'needleleaved' : undefined });
    }
  }
  return out;
}

/** Look a place up by name, or read "lat, lon" straight from the text. */
export async function findPlace(q: string): Promise<(LatLon & { name: string })[]> {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(q);
  if (m && Math.abs(+m[1]) < 80 && Math.abs(+m[2]) <= 180) return [{ lat: +m[1], lon: +m[2], name: `${(+m[1]).toFixed(4)}, ${(+m[2]).toFixed(4)}` }];
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error('Place search is not answering');
  return ((await r.json()) as { lat: string; lon: string; display_name: string }[]).map((p) => ({ lat: +p.lat, lon: +p.lon, name: p.display_name }));
}
