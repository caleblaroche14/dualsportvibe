import { clamp } from '../physics/math';
import { makeNoise } from '../world/demoTrack';

/** What sets one road apart from the next. All 0 to 1, always the same for the same road. */
export interface RoadStyle {
  /** Pavement: fresh black to old and pale. */
  tone: number;
  /** Cracks, patches and crumbled edges. */
  wear: number;
  /** Which markings: dashed, double, solid beside dashed, or nearly worn away. */
  line: number;
  /** Earth or stone colour: dark loam, brown, sand, red clay, grey shale. */
  soil: number;
}
export const PLAIN_ROAD: RoadStyle = { tone: 0.3, wear: 0.35, line: 0.1, soil: 0.25 };

/** A run of numbers from 0 to 1 that is always the same for the same words. */
export function seeded(id: string) { let a = 2166136261; for (let i = 0; i < id.length; i++) a = Math.imul(a ^ id.charCodeAt(i), 16777619); return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const GEOLOGY = makeNoise(41);
/** The colour of the earth hereabouts. It drifts over a few kilometres, and dry red country is red. */
export function soilAt(lat: number, lon: number, x: number, z: number) {
  const red = lat > 30 && lat < 39.5 && lon > -115 && lon < -103 ? 0.75 : lat < -15 && lat > -35 && lon > 113 && lon < 145 ? 0.75 : undefined;
  const drift = GEOLOGY(x / 1900 + lat * 7, z / 1900 + lon * 7, 2);
  return red !== undefined ? clamp(red + drift * 0.3, 0, 1) : clamp(0.36 + drift * 0.75, 0, 1);
}
const NAMELESS = /^(Unnamed road|Dirt track|Trail)$/;
/** Roads with a name keep their looks for their whole length, however the map cuts them up. */
export function characterOf(name: string, id: string, rank: number, soil: number): RoadStyle & { wide: number; shoulder: number } {
  const known = !NAMELESS.test(name), r = seeded(known ? name : id), a = r(), b = r(), c = r(), d = r(), e = r(), f = r();
  const big = clamp((rank - 3) / 4, 0, 1); // main roads are kept up better
  return {
    tone: clamp(a * 1.1 - big * 0.15, 0, 1), wear: clamp(b * (1.15 - 0.75 * big), 0, 1), line: c, soil: clamp(soil + (d - 0.5) * 0.28, 0, 1),
    wide: known ? 0.86 + e * 0.32 : 1,
    // Some roads have grass right up to the edge, others a strip of dirt or gravel.
    shoulder: rank < 4 ? (f < 0.4 ? 0.4 : 0) : f < 0.3 ? 0 : f < 0.65 ? 0.5 + big * 0.4 : 1.1 + big * 0.7,
  };
}
