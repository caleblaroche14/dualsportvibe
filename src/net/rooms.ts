/** Which riders can see each other on an open server. */

/** Where someone is, as the game sends it. Only looked at, never trusted. */
export interface Where { kind: 'demo' | 'mountain' | 'endless' | 'place' | 'hill'; seed?: number; code?: string; req?: { lat: number; lon: number; name?: string } }
/** Everyone in the same room rides together. On real roads it's `ROADS` for all, and then it depends how far apart they are. */
export const ROADS = 'roads';
export function roomOf(w: unknown): string | undefined {
  const o = w as Where | null; if (!o || typeof o !== 'object') return undefined;
  if (o.kind === 'demo' || o.kind === 'mountain' || o.kind === 'endless') return o.kind;
  if (o.kind === 'hill') return typeof o.code === 'string' ? `hill ${o.code}` : Number.isInteger(o.seed) ? `hill ${o.seed}` : undefined;
  return o.kind === 'place' && Number.isFinite(o.req?.lat) && Number.isFinite(o.req?.lon) ? ROADS : undefined;
}
export interface Spot { lat: number; lon: number }
export function readSpot(o: any): Spot | undefined { return Number.isFinite(o?.lat) && Number.isFinite(o?.lon) && Math.abs(o.lat) <= 85 && Math.abs(o.lon) <= 181 ? { lat: o.lat, lon: o.lon } : undefined; }
/** Metres between two spots, near enough for this. */
export function apart(a: Spot, b: Spot) { const k = 111320, d = Math.abs(a.lon - b.lon); return Math.hypot((a.lat - b.lat) * k, Math.min(d, 360 - d) * k * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180)); }
/** Riders on real roads see each other within this many metres. */
export const SIGHT = 4000;
