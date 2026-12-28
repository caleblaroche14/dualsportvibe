import type { Road } from './build';

/** Somewhere real: the middle of the chosen square, and its side in metres. */
export interface PlaceRequest { lat: number; lon: number; size: number; name: string; /** Direction of travel, when riding on from another area. */ heading?: number }

/** Quick "what road am I on". */
export class RoadIndex {
  private grid = new Map<number, [Road, number][]>();
  private key(x: number, z: number) { return Math.floor(x / 16) * 65536 + Math.floor(z / 16); }
  constructor(roads: Road[]) {
    for (const r of roads) for (let i = 0; i < r.junction.length; i++) {
      const k = this.key(r.line[i * 2], r.line[i * 2 + 1]), c = this.grid.get(k);
      if (c) c.push([r, i]); else this.grid.set(k, [[r, i]]);
    }
  }
  at(x: number, z: number): Road | undefined {
    let best = 0, hit: Road | undefined;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [r, i] of this.grid.get(this.key(x + a * 16, z + b * 16)) ?? []) {
      const over = r.half + 2.5 - Math.hypot(r.line[i * 2] - x, r.line[i * 2 + 1] - z);
      if (over > best) { best = over; hit = r; }
    }
    return hit;
  }
}
