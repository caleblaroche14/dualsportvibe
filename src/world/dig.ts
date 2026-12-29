import * as THREE from 'three';
import { DIG_FINE as FINE, DIG_LAYER as L, DIG_MAP as MAP, DIG_TILE as TILE } from '../graphics/glsl';
import { enhance, G } from '../graphics/materials';
import { PHONE } from '../phone';
import { clamp } from '../physics/math';
import type { Terrain } from './terrain';
import { detailShader, groundPatch, TerrainMesh } from './terrainMesh';

/** Cells along one side of a tile, and cells copied from each neighbour so that edges match. */
const N = TILE * FINE, EDGE = 2, HALF_FLOAT = THREE.DataUtils.toHalfFloat;
/** Tiles kept, and how far from the eye the ground really changes shape (m). Further off, ruts are only shaded. */
const KEEP = PHONE ? 96 : 250, REACH = PHONE ? 13 : 22;
/** Knobs repeat this often along a tyre (m). The shader has the same number. */
const LUGS = 0.064;
/** Widest patch worked on at once, in cells. */
const WIDE = 128;

interface Tile { i: number; j: number; layer: number; h: Float32Array; /** Where each wheel's tread count starts here. */ from: [number, number]; mesh?: THREE.Mesh; stale: boolean }

/** One bit of a tyre's path, and what it does to the ground. */
export interface Stroke {
  x0: number; z0: number; x1: number; z1: number;
  /** Half the tyre's width. */
  half: number;
  /** How deep the tyre presses, how much more its spinning takes away, and the deepest it can go (m). */
  press: number; eat: number; max: number;
  /** Share of what's dug that is pushed up beside the rut. The rest is thrown clear. */
  heap: number;
  /** Steepest the soil stands: height over distance. */
  steep: number;
  /** 0 to 1: how freshly turned it looks. */
  fresh: number;
  /** Distance the tyre's surface has travelled at the end of the stroke, for its tread print. Leave out when it's slipping. */
  tread?: number;
  wheel: 0 | 1;
}

/**
 * Ground that tyres dig up. The land itself is far too coarse for ruts, so wherever a
 * wheel goes, a 2 m tile of 3 cm cells is laid over it, holding how much higher or lower
 * the soil now is. What's scraped out of a rut is heaped beside it, and steep sides slide.
 */
export class Dig {
  readonly group = new THREE.Group();
  private tiles = new Map<number, Tile>(); private free: number[] = [];
  private data = new Uint16Array(L * L * 4 * KEEP); private map = new Uint8Array(MAP * MAP);
  private tex = new THREE.DataArrayTexture(this.data, L, L, KEEP); private index = new THREE.DataTexture(this.map, MAP, MAP, THREE.RedFormat);
  private mat: THREE.MeshStandardMaterial; private spare: THREE.Mesh[] = [];
  private fineIndex = grid(1); private roughIndex = grid(2);
  private H = new Float32Array(WIDE * WIDE); private F = new Float32Array(WIDE * WIDE); private A = new Float32Array(WIDE * WIDE); private B = new Float32Array(WIDE * WIDE); private W = new Float32Array(WIDE * WIDE); private hit = new Uint8Array(WIDE * WIDE);
  private last?: Tile;
  private off: () => void;

  constructor(private t: Terrain) {
    Object.assign(this.tex, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); this.tex.needsUpdate = true;
    Object.assign(this.index, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, unpackAlignment: 1 }); this.index.needsUpdate = true;
    G.gDig.value = this.tex; G.gDigMap.value = this.index; G.gDigFar.value = REACH;
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 }); this.mat.userData.key = 'dug';
    this.mat.onBeforeCompile = (s) => { detailShader(s); s.vertexShader = `#define DUG\n${s.vertexShader}`; }; enhance(this.mat, 'ground');
    this.free = Array.from({ length: KEEP }, (_, k) => KEEP - 1 - k);
    TerrainMesh.dug = (x, z, r) => { for (const q of this.tiles.values()) if (q.mesh && Math.abs((q.i + 0.5) * TILE - x) < r + TILE && Math.abs((q.j + 0.5) * TILE - z) < r + TILE) return true; return false; };
    this.off = t.onChange((r) => { for (const q of this.tiles.values()) { const a = t.toGrid(q.i * TILE, t.cx), b = t.toGrid(q.j * TILE, t.cz), m = TILE / t.cell; if (a + m >= r.x0 - 1 && a <= r.x1 + 1 && b + m >= r.z0 - 1 && b <= r.z1 + 1) q.stale = true; } });
  }
  dispose() { this.off(); this.clear(); this.tex.dispose(); this.index.dispose(); this.mat.dispose(); for (const m of this.spare) m.geometry.dispose(); }

  private key(i: number, j: number) { return (i + 1048576) * 2097152 + j + 1048576; }
  private at(i: number, j: number) { const l = this.last; return l && l.i === i && l.j === j ? l : (this.last = this.tiles.get(this.key(i, j)) ?? this.last, this.last?.i === i && this.last.j === j ? this.last : undefined); }
  /** How far a cell has been raised or dug, m. */
  private cell(gx: number, gz: number) { const i = Math.floor(gx / N), j = Math.floor(gz / N), q = this.at(i, j); return q ? q.h[(gz - j * N + EDGE) * L + gx - i * N + EDGE] : 0; }
  /** How much higher (or lower, below 0) the soil is at a place than it was. */
  rise(x: number, z: number) {
    const a = x * FINE, b = z * FINE, i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j;
    if (!this.at(Math.floor(i / N), Math.floor(j / N))) return 0;
    return (this.cell(i, j) * (1 - u) + this.cell(i + 1, j) * u) * (1 - v) + (this.cell(i, j + 1) * (1 - u) + this.cell(i + 1, j + 1) * u) * v;
  }
  /** Height of the undug ground as it's drawn, which is flat between grid points where the physics curves. */
  drawn(x: number, z: number) {
    const { t } = this, a = clamp(t.toGrid(x, t.cx), 0, t.n - 1.001), b = clamp(t.toGrid(z, t.cz), 0, t.n - 1.001), i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, h = t.heights;
    const p = h[t.index(i, j)], q = h[t.index(i + 1, j)], r = h[t.index(i, j + 1)], s = h[t.index(i + 1, j + 1)];
    return u + v <= 1 ? p + u * (q - p) + v * (r - p) : s + (1 - u) * (r - s) + (1 - v) * (q - s);
  }
  /** Height of the ground as it is now. */
  ground(x: number, z: number) { return this.drawn(x, z) + this.rise(x, z); }

  /** Dig along a stroke. Returns how much soil was thrown clear, m³. */
  carve(s: Stroke) {
    const { H, F, A, B, W, hit } = this, out = s.half * 3 + 0.05, dx = s.x1 - s.x0, dz = s.z1 - s.z0, len = Math.hypot(dx, dz), ux = len > 1e-5 ? dx / len : 1, uz = len > 1e-5 ? dz / len : 0;
    const gx = Math.floor((Math.min(s.x0, s.x1) - out) * FINE), gz = Math.floor((Math.min(s.z0, s.z1) - out) * FINE), w = Math.ceil((Math.max(s.x0, s.x1) + out) * FINE) - gx + 1, d = Math.ceil((Math.max(s.z0, s.z1) + out) * FINE) - gz + 1;
    if (w > WIDE || d > WIDE) return 0;
    let dug = 0, room = 0, moved = 0;
    for (let b = 0, k = 0; b < d; b++) for (let a = 0; a < w; a++, k++) {
      const h = this.cell(gx + a, gz + b), px = (gx + a) / FINE - s.x0, pz = (gz + b) / FINE - s.z0, along = px * ux + pz * uz, on = clamp(along, 0, len), r = Math.hypot(px - on * ux, pz - on * uz) / s.half;
      H[k] = h; hit[k] = 0; W[k] = 0; F[k] = 0;
      if (r > 3) continue;
      const n = lumps(gx + a, gz + b);
      if (r < 1.25) {
        const deep = r < 0.8 ? 1 : 1 - (r - 0.8) / 0.45, want = -s.press * (0.82 + 0.36 * n);
        let to = h; if (want < to) to += (want - to) * deep;
        if (s.eat > 0 && -to < s.max) to -= Math.min(s.eat * deep * (1 + to / s.max) ** 1.5 * (0.5 + n), s.max + to);
        dug += h - to; moved = Math.max(moved, h - to); H[k] = to;
        F[k] = s.fresh * deep; if (deep > 0.15) { hit[k] = 1; A[k] = s.tread === undefined ? 0 : s.tread - len + along; B[k] = s.tread === undefined ? 9 : (px * -uz + pz * ux) / s.half; }
      } else { const q = (r - 1.05) / 1.95; W[k] = q <= 0 ? 0 : (q < 0.3 ? q / 0.3 : ((1 - q) / 0.7) ** 1.6) * (0.35 + 1.3 * n); room += W[k]; }
    }
    if (moved < 0.0004) return 0;
    // Soil takes up more room once it's loose.
    const up = room > 0 ? (dug * s.heap * 1.2) / room : 0;
    if (up > 0) for (let k = 0; k < w * d; k++) if (W[k] > 0) { const add = Math.min(up * W[k], 0.03) * clamp(1 - H[k] / (s.max * 0.55 + 0.02), 0, 1); H[k] += add; F[k] = Math.max(F[k], Math.min(1, add * 90) * s.fresh); }
    this.slide(w, d, s.steep / FINE);
    this.write(gx, gz, w, d, s.wheel);
    return (dug * (1 - s.heap)) / (FINE * FINE);
  }
  /** Let soil that stands too steeply slip down. */
  private slide(w: number, d: number, most: number) {
    const { H } = this;
    for (let pass = 0; pass < 2; pass++) for (let b = 1; b < d - 2; b++) for (let a = 1; a < w - 2; a++) {
      const k = b * w + a;
      for (const o of [1, w]) { const over = H[k] - H[k + o]; if (over > most) { const m = (over - most) * 0.3; H[k] -= m; H[k + o] += m; } else if (over < -most) { const m = (-over - most) * 0.3; H[k] += m; H[k + o] -= m; } }
    }
  }
  /** A clod has landed: leave a little heap, if anything has been dug here. */
  drop(x: number, z: number, size: number) {
    const gx = Math.round(x * FINE) - 2, gz = Math.round(z * FINE) - 2; if (!this.at(Math.floor((gx + 2) / N), Math.floor((gz + 2) / N))) return;
    for (let b = 0, k = 0; b < 5; b++) for (let a = 0; a < 5; a++, k++) { const h = this.cell(gx + a, gz + b), r = Math.hypot((gx + a) / FINE - x, (gz + b) / FINE - z) * FINE; this.H[k] = h + size * Math.max(0, 1 - r / 2.1) * clamp(1 - h / 0.07, 0, 1); this.F[k] = Math.max(0, 0.75 - r * 0.35); this.hit[k] = 0; }
    this.write(gx, gz, 5, 5, 0);
  }

  /** Copy the worked patch back into every tile it touches, laying new ones where they're needed. */
  private write(gx: number, gz: number, w: number, d: number, wheel: 0 | 1) {
    const { H, F, A, B, hit, data } = this; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let b = 0, k = 0; b < d; b++) for (let a = 0; a < w; a++, k++) if (Math.abs(H[k]) > 0.0008) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); z0 = Math.min(z0, b); z1 = Math.max(z1, b); }
    if (x1 >= x0) for (let j = Math.floor((gz + z0 - 1) / N); j <= Math.floor((gz + z1) / N); j++) for (let i = Math.floor((gx + x0 - 1) / N); i <= Math.floor((gx + x1) / N); i++) if (!this.at(i, j)) this.lay(i, j, gx, gz);
    for (let j = Math.floor((gz - EDGE) / N); j <= Math.floor((gz + d + EDGE) / N); j++) for (let i = Math.floor((gx - EDGE) / N); i <= Math.floor((gx + w + EDGE) / N); i++) {
      const q = this.at(i, j); if (!q) continue;
      const a0 = Math.max(0, i * N - EDGE - gx), a1 = Math.min(w, i * N - EDGE + L - gx), b0 = Math.max(0, j * N - EDGE - gz), b1 = Math.min(d, j * N - EDGE + L - gz); let from: number | undefined;
      if (a0 >= a1 || b0 >= b1) continue;
      for (let b = b0; b < b1; b++) for (let a = a0; a < a1; a++) {
        const k = b * w + a, c = (gz + b - j * N + EDGE) * L + gx + a - i * N + EDGE, o = (q.layer * L * L + c) * 4, h = Math.abs(H[k]) < 0.0008 ? 0 : H[k];
        q.h[c] = h; data[o] = HALF_FLOAT(h);
        if (F[k] > 0.01) { const f = HALF_FLOAT(F[k]); if (hit[k] || f > data[o + 1]) data[o + 1] = f; }
        if (hit[k]) { // counted from near here, as a half float has few digits to spare
          if (from === undefined) { if (!(Math.abs(A[k] - q.from[wheel]) < 5)) q.from[wheel] = Math.floor(A[k] / LUGS) * LUGS; from = q.from[wheel]; }
          data[o + 2] = HALF_FLOAT(B[k]); data[o + 3] = HALF_FLOAT(clamp(A[k] - from, -30, 30));
        }
      }
      this.tex.addLayerUpdate(q.layer); this.tex.needsUpdate = true;
    }
  }
  private lay(i: number, j: number, gx: number, gz: number) {
    if (!this.free.length) { let far = -1, old: Tile | undefined; for (const q of this.tiles.values()) { const d = Math.hypot(q.i - gx / N, q.j - gz / N); if (d > far) { far = d; old = q; } } if (old) this.lift(old); }
    const q: Tile = { i, j, layer: this.free.pop()!, h: new Float32Array(L * L), from: [NaN, NaN], stale: false }, o = q.layer * L * L * 4;
    this.data.fill(0, o, o + L * L * 4);
    // Its edges overlap its neighbours'.
    for (let b = 0; b < L; b++) for (let a = 0; a < L; a++) if (a <= EDGE || b <= EDGE || a >= L - 1 - EDGE || b >= L - 1 - EDGE) { const h = this.cell(i * N + a - EDGE, j * N + b - EDGE); if (h) { q.h[b * L + a] = h; this.data[o + (b * L + a) * 4] = HALF_FLOAT(h); } }
    this.tiles.set(this.key(i, j), q); this.map[(j & (MAP - 1)) * MAP + (i & (MAP - 1))] = q.layer + 1; this.index.needsUpdate = true; this.last = q;
  }
  private lift(q: Tile) {
    this.tiles.delete(this.key(q.i, q.j)); this.free.push(q.layer); this.map[(q.j & (MAP - 1)) * MAP + (q.i & (MAP - 1))] = 0; this.index.needsUpdate = true; if (this.last === q) this.last = undefined;
    this.hide(q);
  }
  private hide(q: Tile) { if (q.mesh) { q.mesh.visible = false; this.spare.push(q.mesh); q.mesh = undefined; } }
  clear() { for (const q of [...this.tiles.values()]) this.lift(q); }

  /** Once a frame: shape the ground near the eye, and forget what's far behind. */
  update(eye: THREE.Vector3) {
    let built = 0;
    for (const q of this.tiles.values()) {
      const x = (q.i + 0.5) * TILE, z = (q.j + 0.5) * TILE, d = Math.hypot(eye.x - x, eye.z - z);
      if (d > (MAP * TILE) / 2 - 10) { this.lift(q); continue; } // the map would come round again
      if (d > REACH + TILE) { this.hide(q); continue; }
      if (!q.mesh && built++ < 6) { q.mesh = this.spare.pop() ?? this.blank(); q.mesh.visible = true; q.stale = true; }
      if (!q.mesh) continue;
      if (q.stale) { q.stale = false; this.shape(q); }
      const idx = d < 8 ? this.fineIndex : this.roughIndex; if (q.mesh.geometry.index !== idx) q.mesh.geometry.setIndex(idx);
    }
  }
  private blank() {
    const g = new THREE.BufferGeometry(), V = (N + 1) ** 2 + 4 * (N + 1);
    for (const [name, k] of [['position', 3], ['normal', 3], ['color', 3], ['kind', 4], ['lane', 4]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(V * k), k));
    const m = new THREE.Mesh(g, this.mat); m.receiveShadow = true; g.boundingSphere = new THREE.Sphere(); this.group.add(m); return m;
  }
  /** Cut a tile's fine grid out of the coarse ground, exactly along its triangles, so the seam can't be seen. */
  private shape(q: Tile) {
    const { t } = this, C = TILE / t.cell, S = C + 1, p = groundPatch(t, Math.round(t.toGrid(q.i * TILE, t.cx)), Math.round(t.toGrid(q.j * TILE, t.cz)), 1, C), at = q.mesh!.geometry.attributes;
    const copy = (from: ArrayLike<number> | undefined, name: string, k: number, scale: number) => {
      const to = (at[name] as THREE.BufferAttribute).array as Float32Array; at[name].needsUpdate = true; if (!from) { to.fill(0); return; }
      for (let b = 0, v = 0; b <= N; b++) for (let a = 0; a <= N; a++, v++) {
        const x = (a / N) * C, z = (b / N) * C, i = Math.min(C - 1, Math.floor(x)), j = Math.min(C - 1, Math.floor(z)), u = x - i, w = z - j, A = (j * S + i) * k, B = A + k, D = A + S * k, E = D + k;
        for (let c = 0; c < k; c++) to[v * k + c] = (u + w <= 1 ? from[A + c] + u * (from[B + c] - from[A + c]) + w * (from[D + c] - from[A + c]) : from[E + c] + (1 - u) * (from[D + c] - from[E + c]) + (1 - w) * (from[B + c] - from[E + c])) * scale;
      }
      let v = (N + 1) ** 2; for (let e = 0; e < 4; e++) for (let a = 0; a <= N; a++, v++) { const f = (e === 0 ? a : e === 1 ? N * (N + 1) + a : e === 2 ? a * (N + 1) : a * (N + 1) + N) * k; for (let c = 0; c < k; c++) to[v * k + c] = to[f + c]; if (name === 'position') to[v * k + 1] -= 0.04; }
    };
    copy(p.pos, 'position', 3, 1); copy(p.nor, 'normal', 3, 1); copy(p.col, 'color', 3, 1); copy(p.kind, 'kind', 4, 1 / 255); copy(p.lane, 'lane', 4, 1);
    const s = q.mesh!.geometry.boundingSphere!; let lo = Infinity, hi = -Infinity; for (let v = 0; v < S * S; v++) { lo = Math.min(lo, p.pos[v * 3 + 1]); hi = Math.max(hi, p.pos[v * 3 + 1]); }
    s.center.set((q.i + 0.5) * TILE, (lo + hi) / 2, (q.j + 0.5) * TILE); s.radius = Math.hypot(TILE * 0.71, (hi - lo) / 2 + 0.3);
  }
}

/** Lumpy soil: 0 to 1, a couple of cells across, the same every time for the same place. */
const chance = (x: number, z: number) => { let h = Math.imul(x, 374761393) + Math.imul(z, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function lumps(x: number, z: number) { const i = x >> 1, j = z >> 1, u = (x & 1) * 0.5, v = (z & 1) * 0.5; return ((chance(i, j) * (1 - u) + chance(i + 1, j) * u) * (1 - v) + (chance(i, j + 1) * (1 - u) + chance(i + 1, j + 1) * u) * v) * 0.75 + chance(x + 77, z) * 0.25; }

/** A tile's triangles, using every `step`th cell, with a lip hanging down all round. */
function grid(step: number) {
  const idx: number[] = [], S = N + 1, lip = S * S;
  for (let j = 0; j < N; j += step) for (let i = 0; i < N; i += step) { const a = j * S + i, b = a + step, c = a + step * S, d = c + step; idx.push(a, c, b, b, c, d); }
  for (let e = 0; e < 4; e++) for (let q = 0; q < N; q += step) {
    const at = (k: number) => (e === 0 ? k : e === 1 ? N * S + k : e === 2 ? k * S : k * S + N), a = at(q), b = at(q + step), c = lip + e * S + q, d = c + step;
    if (e === 0 || e === 3) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
}
