import { Vector3 } from 'three';
import { clamp, smoothstep } from '../physics/math';
import { SURFACES, type Obstacle, type Surface, type World } from '../physics/world';

import type { LaneAt } from './lanes';
import { Mire } from './mire';

export interface Rect { x0: number; z0: number; x1: number; z1: number }
/** Changes the colour of ground at a place: height, how level (1 = flat), colour, and whether it's seen from afar. */
export type Tone = (x: number, z: number, y: number, up: number, rgb: [number, number, number], far: boolean, surface: number) => void;
export type BrushMode = 'raise' | 'lower' | 'smooth' | 'flatten' | 'surface';

const GRID_CELL = 8;

/**
 * Editable heightfield, centred on the origin. This is the single source of
 * truth: physics samples it, the mesh and minimap draw it, the editor paints it.
 */
export class Terrain implements World {
  n!: number; // vertices per side
  size!: number;
  cells!: number;
  cell!: number;
  heights!: Float32Array;
  surfaces!: Uint8Array;
  /** Middle of the ground, in world metres. */
  cx = 0; cz = 0;
  /** World grid position of vertex 0, 0, and how positions wrap in the arrays (-1: they don't). */
  private i0 = 0; private j0 = 0; private wrap = -1;
  obstacles: Obstacle[] = [];
  private grid = new Map<number, Obstacle[]>();
  private listeners: ((r: Rect) => void)[] = [];

  constructor(cells = 768, cell = 0.5) { this.reset(cells, cell); }

  /** Become a different piece of ground. Anything that caches by size (meshes) must be rebuilt after. */
  reset(cells: number, cell: number, heights?: Float32Array, surfaces?: Uint8Array) {
    this.cells = cells; this.cell = cell;
    this.n = cells + 1;
    this.size = cells * cell;
    this.heights = heights ?? new Float32Array(this.n * this.n);
    this.surfaces = surfaces ?? new Uint8Array(this.n * this.n);
    this.cx = this.cz = this.i0 = this.j0 = 0; this.wrap = -1;
    this.traffic = this.tone = this.findObstacles = this.lane = undefined; this.mire.clear();
    this.setObstacles([]);
  }
  /** Become a square window, `n` metres across (a power of two), that can slide over an endless world. */
  resetWindow(n: number, cx: number, cz: number) {
    this.reset(n - 1, 1, new Float32Array(n * n), new Uint8Array(n * n));
    this.size = n; this.wrap = n - 1;
    this.slide(cx, cz);
  }
  /** Move the window. Ground still inside it stays put in the arrays; the rest must be filled in with `put`. */
  slide(cx: number, cz: number) { this.cx = cx; this.cz = cz; this.i0 = cx - this.size / 2; this.j0 = cz - this.size / 2; }
  /** Where vertex i, j lives in `heights` and `surfaces`. */
  index(i: number, j: number) { return ((j + this.j0) & this.wrap) * this.n + ((i + this.i0) & this.wrap); }
  /** Copy in a square of ground, m x m vertices from world corner x, z. `from` is cut out of a larger square, `edge` in from its corner. */
  put(x: number, z: number, m: number, heights: Float32Array, surfaces: Uint8Array, stride = m, edge = 0) {
    for (let j = 0; j < m; j++) {
      const a = (j + edge) * stride + edge, k = ((z + j) & this.wrap) * this.n + (x & this.wrap);
      this.heights.set(heights.subarray(a, a + m), k); this.surfaces.set(surfaces.subarray(a, a + m), k);
    }
  }

  /** Subscribe to edits; rect is in vertex indices, inclusive. */
  onChange(f: (r: Rect) => void) { this.listeners.push(f); return () => { this.listeners = this.listeners.filter((g) => g !== f); }; }
  changed(r: Rect = { x0: 0, z0: 0, x1: this.n - 1, z1: this.n - 1 }) { for (const f of this.listeners) f(r); }

  /** Recolours natural ground, for looks only: place, height, how level (1 = flat), colour to change. */
  tone?: Tone;
  /** Finds the unpaved road at a place, for drawing its ruts. */
  lane?: LaneAt;
  /** Rain, puddles and stirred-up mud. */
  readonly mire = new Mire();
  /** Cars on the roads. */
  traffic?: World['traffic'];
  /** Finds obstacles some other way than the built-in grid, for worlds with a great many. */
  findObstacles?: (x: number, z: number) => readonly Obstacle[];
  toGrid(v: number, mid = 0) { return (v - mid + this.size / 2) / this.cell; }
  toWorld(i: number, mid = 0) { return i * this.cell - this.size / 2 + mid; }
  /** How far inside the edge a place is (negative: outside). */
  inside(x: number, z: number) { return this.size / 2 - Math.max(Math.abs(x - this.cx), Math.abs(z - this.cz)); }

  heightAt(x: number, z: number) { return this.sample(x, z); }

  // Catmull-Rom bicubic: smooth slopes under the tyres instead of facets.
  private sample(x: number, z: number): number {
    const max = this.n - 1.001;
    const gx = clamp(this.toGrid(x, this.cx), 0, max), gz = clamp(this.toGrid(z, this.cz), 0, max);
    const ix = Math.floor(gx), iz = Math.floor(gz);
    const fx = gx - ix, fz = gz - iz;
    weights(fx, WX); weights(fz, WZ);
    const h = this.heights, n = this.n, w = this.wrap, i0 = this.i0, j0 = this.j0;
    let sum = 0;
    for (let j = 0; j < 4; j++) {
      const row = ((clamp(iz + j - 1, 0, n - 1) + j0) & w) * n;
      let r = 0;
      for (let i = 0; i < 4; i++) r += WX[i] * h[row + ((clamp(ix + i - 1, 0, n - 1) + i0) & w)];
      sum += WZ[j] * r;
    }
    return sum;
  }

  normalAt(x: number, z: number, out: Vector3) {
    const e = 0.06;
    return out.set(
      this.sample(x - e, z) - this.sample(x + e, z), 2 * e,
      this.sample(x, z - e) - this.sample(x, z + e),
    ).normalize();
  }

  surfaceIndexAt(x: number, z: number) {
    const i = clamp(Math.round(this.toGrid(x, this.cx)), 0, this.n - 1), j = clamp(Math.round(this.toGrid(z, this.cz)), 0, this.n - 1);
    return this.surfaces[this.index(i, j)];
  }
  surfaceAt(x: number, z: number): Surface { return SURFACES[this.surfaceIndexAt(x, z)] ?? SURFACES[0]; }

  // ------------------------------------------------------------- obstacles
  private key(x: number, z: number) { return Math.floor((x + 2000) / GRID_CELL) * 1000 + Math.floor((z + 2000) / GRID_CELL); }
  setObstacles(list: Obstacle[]) {
    this.obstacles = list;
    this.grid.clear();
    for (const o of list) {
      // Register in neighbours too, so a single lookup finds everything within reach.
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const k = this.key(o.x + i * GRID_CELL, o.z + j * GRID_CELL);
        const cell = this.grid.get(k);
        if (cell) cell.push(o); else this.grid.set(k, [o]);
      }
    }
  }
  obstaclesNear(x: number, z: number): readonly Obstacle[] { return this.findObstacles?.(x, z) ?? this.grid.get(this.key(x, z)) ?? NONE; }

  // --------------------------------------------------------------- editing
  /**
   * Apply one dab of a brush. `strength` is metres (raise/lower) or a 0..1
   * blend (smooth/flatten). Returns the touched area.
   */
  brush(mode: BrushMode, x: number, z: number, radius: number, strength: number, opt: { target?: number; surface?: number } = {}): Rect {
    const { n, heights: h, cell } = this;
    const gx = this.toGrid(x, this.cx), gz = this.toGrid(z, this.cz), gr = radius / cell;
    const r: Rect = {
      x0: clamp(Math.floor(gx - gr), 0, n - 1), x1: clamp(Math.ceil(gx + gr), 0, n - 1),
      z0: clamp(Math.floor(gz - gr), 0, n - 1), z1: clamp(Math.ceil(gz + gr), 0, n - 1),
    };
    // Smoothing reads a copy, so results don't depend on the order cells are visited.
    const a0 = r.x0 - 2, b0 = r.z0 - 2, wide = r.x1 - r.x0 + 5, src = new Float32Array(mode === 'smooth' ? wide * (r.z1 - r.z0 + 5) : 0);
    if (src.length) for (let j = r.z0 - 2; j <= r.z1 + 2; j++) for (let i = r.x0 - 2; i <= r.x1 + 2; i++) if (i >= 0 && j >= 0 && i < n && j < n) src[(j - b0) * wide + i - a0] = h[this.index(i, j)];
    for (let j = r.z0; j <= r.z1; j++) for (let i = r.x0; i <= r.x1; i++) {
      const d = Math.hypot(i - gx, j - gz) / gr;
      if (d >= 1) continue;
      const w = 1 - smoothstep(0, 1, d);
      const k = this.index(i, j);
      switch (mode) {
        case 'raise': h[k] += strength * w; break;
        case 'lower': h[k] -= strength * w; break;
        case 'flatten': h[k] += ((opt.target ?? 0) - h[k]) * clamp(strength * w * 2, 0, 1); break;
        case 'smooth': {
          let s = 0, c = 0;
          for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
            const ii = i + a, jj = j + b;
            if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
            s += src[(jj - b0) * wide + ii - a0]; c++;
          }
          h[k] += (s / c - h[k]) * clamp(strength * w * 2, 0, 1);
          break;
        }
        case 'surface': if (d < 0.9) this.surfaces[k] = opt.surface ?? 1; break;
      }
    }
    this.changed(r);
    return r;
  }

  /** Drop a rideable jump: curved take-off, flat deck, long landing. yaw 0 = +x. */
  stampJump(x: number, z: number, yaw: number, height: number, width = 5): Rect {
    const up = 3.2 + height * 2.6, deck = 2 + height * 2, down = 5 + height * 4.5;
    const c = Math.cos(yaw), s = -Math.sin(yaw);
    const reach = up + deck + down + width;
    const r: Rect = {
      x0: clamp(Math.floor(this.toGrid(x - reach, this.cx)), 0, this.n - 1), x1: clamp(Math.ceil(this.toGrid(x + reach, this.cx)), 0, this.n - 1),
      z0: clamp(Math.floor(this.toGrid(z - reach, this.cz)), 0, this.n - 1), z1: clamp(Math.ceil(this.toGrid(z + reach, this.cz)), 0, this.n - 1),
    };
    for (let j = r.z0; j <= r.z1; j++) for (let i = r.x0; i <= r.x1; i++) {
      const dx = this.toWorld(i, this.cx) - x, dz = this.toWorld(j, this.cz) - z;
      const along = dx * c + dz * s, across = Math.abs(-dx * s + dz * c);
      const side = 1 - smoothstep(width / 2, width / 2 + 0.8 + height * 0.8, across);
      const k = this.index(i, j), add = jumpProfile(along, up, deck, down, height) * side;
      this.heights[k] += add;
      if (add > 0.02) this.surfaces[k] = 1;
    }
    this.changed(r);
    return r;
  }
}

/** Height of a jump at distance `s` from the foot of its take-off. */
export function jumpProfile(s: number, up: number, deck: number, down: number, h: number): number {
  if (s <= 0 || s >= up + deck + down) return 0;
  if (s < up) return h * Math.pow(s / up, 1.6);
  if (s < up + deck) return h;
  const t = (s - up - deck) / down;
  return h * (1 - t) * (1 - t) * (1 + 2 * t);
}

const NONE: Obstacle[] = [];
const WX = [0, 0, 0, 0], WZ = [0, 0, 0, 0];
function weights(t: number, w: number[]) {
  const t2 = t * t, t3 = t2 * t;
  w[0] = -0.5 * t3 + t2 - 0.5 * t;
  w[1] = 1.5 * t3 - 2.5 * t2 + 1;
  w[2] = -1.5 * t3 + 2 * t2 + 0.5 * t;
  w[3] = 0.5 * t3 - 0.5 * t2;
}
