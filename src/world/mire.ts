import { clamp } from '../physics/math';
import type { Soak } from '../physics/mud';

/** Numbers kept for each hollow that can hold water: middle x, z; the way it points; half its length and width; height of its lowest lip; depth. */
export const POOL = 8;
const CELL = 16, HALF = 1048576, SPOTS = 60000;
/** Water left in a hollow in dry weather, as a share of its depth. */
const DREGS = 0.16;
/** Hollows this deep (m) reach the water table, so they never dry out much. */
export const DEEP = 0.56;
export const poolLevel = (lip: number, depth: number, fill: number) => lip - 0.02 - depth * (1 - fill) * (1 - (depth > DEEP ? 0.8 : DREGS));

/** How wet the ground is, the puddles that swell and drain with it, and the mud wheels have stirred. */
export class Mire implements Soak {
  wet = 0;
  /** How full the hollows are, 0 to 1. Slower than `wet`. */
  fill = 0;
  private grid = new Map<number, [Float32Array, number][]>(); private sets = new Map<string, Float32Array>();
  private mud = new Map<number, number>();
  private key(x: number, z: number) { return Math.floor(x / CELL) * 65536 + Math.floor(z / CELL); }
  private cells(p: Float32Array, o: number, f: (k: number) => void) { const r = p[o + 4] + 1; for (let a = Math.floor((p[o] - r) / CELL); a <= Math.floor((p[o] + r) / CELL); a++) for (let b = Math.floor((p[o + 1] - r) / CELL); b <= Math.floor((p[o + 1] + r) / CELL); b++) f(a * 65536 + b); }
  add(name: string, pools: Float32Array) {
    this.sets.set(name, pools);
    for (let o = 0; o < pools.length; o += POOL) this.cells(pools, o, (k) => { const l = this.grid.get(k); if (l) l.push([pools, o]); else this.grid.set(k, [[pools, o]]); });
  }
  remove(name: string) {
    const p = this.sets.get(name); if (!p) return;
    this.sets.delete(name);
    for (let o = 0; o < p.length; o += POOL) this.cells(p, o, (k) => { const l = this.grid.get(k)?.filter((e) => e[0] !== p); if (l?.length) this.grid.set(k, l); else this.grid.delete(k); });
  }
  clear() { this.grid.clear(); this.sets.clear(); this.mud.clear(); }

  waterAt(x: number, z: number) {
    if (!this.grid.size) return -Infinity;
    let top = -Infinity;
    for (const [p, o] of this.grid.get(this.key(x, z)) ?? NONE) {
      const dx = x - p[o], dz = z - p[o + 1], a = (dx * p[o + 2] + dz * p[o + 3]) / p[o + 4], b = (dz * p[o + 2] - dx * p[o + 3]) / p[o + 5];
      if (a * a + b * b < 1.1) top = Math.max(top, poolLevel(p[o + 6], p[o + 7], this.fill));
    }
    return top;
  }
  private spot(x: number, z: number) { return (Math.floor(x * 2) + HALF) * HALF * 2 + Math.floor(z * 2) + HALF; }
  churnAt(x: number, z: number) { return this.mud.get(this.spot(x, z)) ?? 0; }
  churn(x: number, z: number, more: number) {
    const k = this.spot(x, z), was = this.mud.get(k);
    if (was === undefined && this.mud.size >= SPOTS) this.mud.delete(this.mud.keys().next().value!); // the oldest has long since settled
    this.mud.set(k, clamp((was ?? 0) + more, 0, 1));
  }
}
const NONE: [Float32Array, number][] = [];
