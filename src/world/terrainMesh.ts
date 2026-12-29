import { makeNoise } from './demoTrack';
import { LANDS } from './rough';
import * as THREE from 'three';
import { enhance, GRAIN } from '../graphics/materials';
import { SIGHT } from '../graphics/settings';
import { SURFACES } from '../physics/world';
import { clamp } from '../physics/math';
import type { Rect, Terrain } from './terrain';

const CHUNK = 64; // cells per chunk side
const LODS = [1, 2, 4];
const FAR = 8; // cells per quad beyond the detailed ring

/** Which ground picture each surface uses in Graphics V2: grass, dirt, sand, gravel. */
export const LAYER = [0, 1, 2, 3, 3, 2, 3, 1, 1];
const TONE: [number, number, number] = [0, 0, 0];
/** Far ground is drawn in blocks of GROUP x GROUP chunks, with BLOCK_STEP cells per quad. */
const GROUP = 4, BLOCK_STEP = 16;
interface Block { mesh: THREE.Mesh; x: number; z: number; chunks: Chunk[]; cx: number; cz: number }
interface Chunk { cx: number; cz: number; x: number; z: number; mesh: THREE.Mesh; far?: THREE.BufferGeometry; near?: THREE.BufferGeometry; stale: boolean }

/**
 * Chunked, frustum-culled, LOD'd view of a Terrain. Every chunk has a cheap far
 * version; full detail is built only around the camera, a few chunks a frame,
 * and dropped again behind it. Edits rebuild only what they touch.
 */
export class TerrainMesh {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshStandardMaterial;
  /** Leaves gaps where dug ground is drawn instead. Only used near any, as gaps slow drawing down. */
  private cut: THREE.MeshStandardMaterial;
  /** Is there dug ground this close to a place? Set by Dig. */
  static dug?: (x: number, z: number, r: number) => boolean;
  private chunks: Chunk[] = [];
  private indices = LODS.map((s) => buildIndex(CHUNK / s, s, CHUNK + 1));
  private farIndex = buildIndex(CHUNK / FAR, 1, CHUNK / FAR + 1);
  private blocks: Block[] = [];
  private blockIndex = buildIndex((CHUNK * GROUP) / BLOCK_STEP, 1, (CHUNK * GROUP) / BLOCK_STEP + 1);
  private dirty = new Set<Chunk>();
  private byKey = new Map<string, Chunk>();
  private ring: number;
  private off: () => void;

  /** `see`: nothing further off than this is drawn. `paged`: starts empty, and ground arrives through `addPage`. */
  constructor(private t: Terrain, flat = false, public see = Infinity, private paged = false) {
    const per = paged ? 0 : Math.floor(t.cells / CHUNK);
    this.ring = flat ? 0 : 260 * Math.max(1, t.cell); // flat ground has no detail to add
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
    this.material.onBeforeCompile = detailShader; enhance(this.material, 'ground');
    this.cut = this.material.clone(); this.cut.userData = { key: 'cut' }; this.cut.onBeforeCompile = (s) => { detailShader(s); s.fragmentShader = `#define CUT\n${s.fragmentShader}`; }; enhance(this.cut, 'ground');
    const half = (CHUNK * t.cell) / 2;
    for (let cz = 0; cz < per; cz++) for (let cx = 0; cx < per; cx++) {
      const mesh = new THREE.Mesh(undefined, this.material);
      mesh.receiveShadow = true;
      const c: Chunk = { mesh, cx, cz, x: t.toWorld(cx * CHUNK) + half, z: t.toWorld(cz * CHUNK) + half, stale: false };
      c.far = this.build(c, FAR);
      mesh.geometry = c.far;
      this.chunks.push(c); this.byKey.set(`${cx},${cz}`, c);
      this.group.add(mesh);
    }
    // Only worth it on big maps.
    if (per >= 32) for (let cz = 0; cz + GROUP <= per; cz += GROUP) for (let cx = 0; cx + GROUP <= per; cx += GROUP) {
      const chunks = this.chunks.filter((c) => c.cx >= cx && c.cx < cx + GROUP && c.cz >= cz && c.cz < cz + GROUP), mesh = new THREE.Mesh(this.build({ cx, cz }, BLOCK_STEP, undefined, CHUNK * GROUP), this.material);
      this.blocks.push({ mesh, chunks, cx, cz, x: t.toWorld(cx * CHUNK) + half * GROUP, z: t.toWorld(cz * CHUNK) + half * GROUP }); this.group.add(mesh);
    }
    this.off = t.onChange((r) => this.mark(r));
  }

  dispose() {
    this.off();
    for (const c of this.chunks) { c.far?.dispose(); c.near?.dispose(); }
    for (const b of this.blocks) b.mesh.geometry.dispose();
    this.material.dispose(); this.cut.dispose();
    this.group.removeFromParent();
  }

  private mark(r: Rect) {
    const c = (v: number) => Math.floor(v / CHUNK);
    for (let z = c(r.z0 - 2 + this.gz); z <= c(r.z1 + 2 + this.gz); z++) for (let x = c(r.x0 - 2 + this.gx); x <= c(r.x1 + 2 + this.gx); x++) { const k = this.byKey.get(`${x},${z}`); if (k) this.dirty.add(k); }
  }
  /** Is the ground around a chunk there, so full detail can be built? */
  private ready(c: Chunk) {
    if (this.paged) for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) if (!this.byKey.has(`${c.cx + x},${c.cz + z}`)) return false;
    return true;
  }

  /** Call once a frame: refresh edited chunks and pick detail levels. `all` skips the per-frame limit. */
  update(camera: THREE.Vector3, all = false) {
    for (const c of this.dirty) {
      c.far = this.build(c, FAR, c.far);
      if (c.near) c.near = this.build(c, 1, c.near);
    }
    if (this.dirty.size) for (const b of this.blocks) if (b.chunks.some((c) => this.dirty.has(c))) this.build(b, BLOCK_STEP, b.mesh.geometry, CHUNK * GROUP);
    this.dirty.clear();
    const wanted: [number, Chunk][] = [];
    for (const c of this.chunks) {
      const d = Math.hypot(camera.x - c.x, camera.z - c.z), ring = this.ring * SIGHT.detail;
      if (d < ring && !c.near && this.ready(c)) wanted.push([d, c]);
      else if (d > ring * 1.3 && c.near) { c.near.dispose(); c.near = undefined; }
      this.show(c, d);
      c.mesh.visible = d < this.see + CHUNK * this.t.cell;
      c.mesh.material = d < CHUNK * this.t.cell + 25 && TerrainMesh.dug?.(c.x, c.z, (CHUNK * this.t.cell) / 2) ? this.cut : this.material;
    }
    for (const b of this.blocks) {
      const d = Math.hypot(camera.x - b.x, camera.z - b.z), far = d > Math.max(620, 520 * SIGHT.detail) * this.t.cell;
      b.mesh.visible = far && d < this.see + CHUNK * GROUP * this.t.cell;
      if (far) for (const c of b.chunks) c.mesh.visible = false;
    }
    wanted.sort((a, b) => a[0] - b[0]);
    for (const [d, c] of all ? wanted : wanted.slice(0, 2)) { c.near = this.build(c, 1); this.show(c, d); }
  }

  private show(c: Chunk, d: number) {
    c.mesh.geometry = c.near ?? c.far!;
    if (c.near) { const i = this.indices[d < 62 ? 0 : d < 140 ? 1 : 2]; if (c.near.index !== i) c.near.setIndex(i); }
  }

  private build(c: { cx: number; cz: number }, step: number, reuse?: THREE.BufferGeometry, cells = CHUNK): THREE.BufferGeometry {
    const { t } = this, i0 = c.cx * CHUNK - this.gx, j0 = c.cz * CHUNK - this.gz;
    if (!reuse) return this.wrapUp(groundPatch(t, i0, j0, step, cells), step);
    groundPatch(t, i0, j0, step, cells, reuse.attributes.position.array as Float32Array, reuse.attributes.normal.array as Float32Array, reuse.attributes.color.array as Float32Array, reuse.attributes.kind.array as Uint8Array);
    for (const name of ['position', 'normal', 'color', 'kind']) reuse.attributes[name].needsUpdate = true;
    reuse.computeBoundingSphere();
    return reuse;
  }
  private wrapUp(p: Patch, step: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(p.nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(p.col, 3)); g.setAttribute('kind', new THREE.BufferAttribute(p.kind, 4, true));
    if (p.lane) g.setAttribute('lane', new THREE.BufferAttribute(p.lane, 4));
    g.setIndex(step > FAR ? this.blockIndex : step > 1 ? this.farIndex : this.indices[0]);
    g.computeBoundingSphere();
    return g;
  }

  /** Window vertex 0, 0 as a world grid position. Chunk numbers count from the world's grid, so they survive the window sliding. */
  private get gx() { return this.paged ? this.t.cx - this.t.size / 2 : 0; }
  private get gz() { return this.paged ? this.t.cz - this.t.size / 2 : 0; }
  /** Show a square of ground whose far views were built elsewhere, in the order `pagePatches` makes them. */
  addPage(x: number, z: number, patches: Patch[]) {
    const per = PAGE_CHUNKS, ox = x / CHUNK, oz = z / CHUNK, half = (CHUNK * this.t.cell) / 2, made: Chunk[] = [];
    for (let cz = 0; cz < per; cz++) for (let cx = 0; cx < per; cx++) {
      const far = this.wrapUp(patches[cz * per + cx], FAR), mesh = new THREE.Mesh(far, this.material);
      mesh.receiveShadow = true;
      const c: Chunk = { mesh, far, cx: ox + cx, cz: oz + cz, x: x + cx * CHUNK + half, z: z + cz * CHUNK + half, stale: false };
      made.push(c); this.chunks.push(c); this.byKey.set(`${c.cx},${c.cz}`, c); this.group.add(mesh);
    }
    let q = per * per;
    for (let cz = 0; cz < per; cz += GROUP) for (let cx = 0; cx < per; cx += GROUP) {
      const mesh = new THREE.Mesh(this.wrapUp(patches[q++], BLOCK_STEP), this.material);
      this.blocks.push({ mesh, cx: ox + cx, cz: oz + cz, x: x + cx * CHUNK + half * GROUP, z: z + cz * CHUNK + half * GROUP, chunks: made.filter((c) => c.cx - ox >= cx && c.cx - ox < cx + GROUP && c.cz - oz >= cz && c.cz - oz < cz + GROUP) });
      this.group.add(mesh);
    }
  }
  dropPage(x: number, z: number) {
    const ox = x / CHUNK, oz = z / CHUNK, gone = (c: { cx: number; cz: number }) => c.cx >= ox && c.cx < ox + PAGE_CHUNKS && c.cz >= oz && c.cz < oz + PAGE_CHUNKS;
    for (const c of this.chunks) if (gone(c)) { c.far?.dispose(); c.near?.dispose(); this.group.remove(c.mesh); this.byKey.delete(`${c.cx},${c.cz}`); this.dirty.delete(c); }
    for (const b of this.blocks) if (gone(b)) { b.mesh.geometry.dispose(); this.group.remove(b.mesh); }
    this.chunks = this.chunks.filter((c) => !gone(c)); this.blocks = this.blocks.filter((b) => !gone(b));
  }
}

const PAGE_CHUNKS = 16, EDGE = makeNoise(23), GAUSS = [0.35, 0.8, 1, 0.8, 0.35], W4 = [0, 0, 0, 0];
/** Vertices of one piece of ground, ready to draw. */
export interface Patch { pos: Float32Array; nor: Float32Array; col: Float32Array; /** Share of grass, dirt, sand and gravel at each point, for Graphics V2. */ kind: Uint8Array; /** Up close only: metres (x 256) from the middle of the dirt road here, its half width, 1 to 2 (x 256) by the colour of its earth, below 0 if it's gravel, and how muddy (x 256). */ lane?: Int16Array }
/** All the far views of a 1024 m page: 16 x 16 chunks, then 4 x 4 blocks. `edge` is where the page starts in `t`. */
export function pagePatches(t: Terrain, edge: number): Patch[] {
  const out: Patch[] = [];
  for (let cz = 0; cz < PAGE_CHUNKS; cz++) for (let cx = 0; cx < PAGE_CHUNKS; cx++) out.push(groundPatch(t, edge + cx * CHUNK, edge + cz * CHUNK, FAR, CHUNK));
  for (let cz = 0; cz < PAGE_CHUNKS; cz += GROUP) for (let cx = 0; cx < PAGE_CHUNKS; cx += GROUP) out.push(groundPatch(t, edge + cx * CHUNK, edge + cz * CHUNK, BLOCK_STEP, CHUNK * GROUP));
  return out;
}

/** One square of ground from vertex i0, j0: a grid plus a skirt all round to hide cracks. */
export function groundPatch(t: Terrain, i0: number, j0: number, step: number, cells: number, pos?: Float32Array, nor?: Float32Array, col?: Float32Array, kinds?: Uint8Array): Patch {
  const Q = cells / step, skirt = step > FAR ? 22 : step > 1 ? 7 : 1.2, count = ((Q + 1) ** 2 + 4 * (Q + 1)) * 3, far = step > 1;
  pos ??= new Float32Array(count); nor ??= new Float32Array(count); col ??= new Float32Array(count); kinds ??= new Uint8Array((count / 3) * 4); kinds.fill(0);
  const lane = step === 1 && t.lane ? new Int16Array((count / 3) * 4) : undefined, road = [0, 0, 0, 0];
  const n = t.n, h = t.heights, at = (i: number, j: number) => t.index(clamp(i, 0, n - 1), clamp(j, 0, n - 1)), H = (i: number, j: number) => h[at(i, j)];
  let k = 0;
  const put = (a: number, b: number, drop: number) => {
    const i = i0 + a * step, j = j0 + b * step, y = H(i, j);
    const dx = H(i - step, j) - H(i + step, j), dz = H(i, j - step) - H(i, j + step), dy = 2 * t.cell * step;
    const l = 1 / Math.hypot(dx, dy, dz);
    const o = k * 3;
    pos[o] = t.toWorld(i, t.cx); pos[o + 1] = y - drop; pos[o + 2] = t.toWorld(j, t.cz);
    nor[o] = dx * l; nor[o + 1] = dy * l; nor[o + 2] = dz * l;
    // Blend surface colour with neighbours so painted edges feather. The wild land wanders its borders and blends over three times the width.
    const soft = LANDS.version > 1 && !far, wx = pos[o], wz = pos[o + 2];
    let r = 0, gg = 0, bb = 0;
    for (let q = 0; q < 5; q++) {
      const id = t.surfaces[at(i + (q === 1 ? 1 : q === 2 ? -1 : 0), j + (q === 3 ? 1 : q === 4 ? -1 : 0))], s = SURFACES[id].color;
      kinds![k * 4 + LAYER[id]] += 51;
      r += s[0]; gg += s[1]; bb += s[2];
    }
    if (soft) {
      for (let q = 0; q < 4; q++) kinds![k * 4 + q] = 0;
      const s0 = t.surfaces[at(i, j)]; let same = true; for (let b = -2; b <= 2 && same; b += 2) for (let a = -2; a <= 2; a += 2) if (t.surfaces[at(i + a, j + b)] !== s0) { same = false; break; }
      if (same) kinds![k * 4 + LAYER[s0]] = 255;
      else {
        const u = EDGE(wx / 2.7, wz / 2.7, 2) * 1.9 / t.cell, v = EDGE(wx / 2.7 + 50, wz / 2.7, 2) * 1.9 / t.cell; let sum = 0; W4.fill(0);
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const g = GAUSS[a + 2] * GAUSS[b + 2]; W4[LAYER[t.surfaces[at(Math.round(i + a + u), Math.round(j + b + v))]]] += g; sum += g; }
        W4[LAYER[s0]] += sum * 0.35; sum *= 1.35; for (let q = 0; q < 4; q++) kinds![k * 4 + q] = (W4[q] / sum) * 255;
      }
    }
    // Bare earth shows through on steep faces.
    const kind = t.surfaces[at(i, j)], steep = clamp((0.86 - dy * l) * 5, 0, 0.75) * (kind === 0 ? 1 : 0.2);
    const e = SURFACES[1].color;
    col[o] = (r / 5) * (1 - steep) + e[0] * steep;
    col[o + 1] = (gg / 5) * (1 - steep) + e[1] * steep;
    col[o + 2] = (bb / 5) * (1 - steep) + e[2] * steep;
    if (t.tone) {
      TONE[0] = col[o]; TONE[1] = col[o + 1]; TONE[2] = col[o + 2];
      t.tone(pos[o], pos[o + 2], y, dy * l, TONE, far, kind);
      col[o] = TONE[0]; col[o + 1] = TONE[1]; col[o + 2] = TONE[2];
    }
    if (lane && t.lane!(pos[o], pos[o + 2], road)) { lane[k * 4] = road[0] * 256; lane[k * 4 + 1] = road[1] * 256; lane[k * 4 + 2] = (road[2] === 3 ? -256 : 256) * (1 + road[3]); }
    if (lane) { let mud = 0; for (let q = 0; q < 5; q++) { const id = t.surfaces[at(i + (q === 1 ? 1 : q === 2 ? -1 : 0), j + (q === 3 ? 1 : q === 4 ? -1 : 0))]; mud += id === 7 ? 51 : id === 8 ? 22 : 0; } lane[k * 4 + 3] = mud; }
    k++;
  };
  for (let j = 0; j <= Q; j++) for (let i = 0; i <= Q; i++) put(i, j, 0);
  for (let i = 0; i <= Q; i++) put(i, 0, skirt);
  for (let i = 0; i <= Q; i++) put(i, Q, skirt);
  for (let j = 0; j <= Q; j++) put(0, j, skirt);
  for (let j = 0; j <= Q; j++) put(Q, j, skirt);
  return { pos, nor, col, kind: kinds, lane };
}

/** Shared index buffer for `quads` per side, using every `step`th vertex of an S-wide grid, with skirts to hide cracks. */
function buildIndex(quads: number, step: number, S: number) {
  const idx: number[] = [], last = quads * step;
  const v = (i: number, j: number) => j * S + i;
  for (let j = 0; j < last; j += step) for (let i = 0; i < last; i += step) {
    const a = v(i, j), b = v(i + step, j), c = v(i, j + step), d = v(i + step, j + step);
    idx.push(a, c, b, b, c, d);
  }
  const base = S * S;
  const edge = (top: (q: number) => number, o: number, flip: boolean) => {
    for (let q = 0; q < last; q += step) {
      const a = top(q), b = top(q + step), c = base + o * S + q, d = c + step;
      if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
    }
  };
  edge((q) => v(q, 0), 0, false);
  edge((q) => v(q, last), 1, true);
  edge((q) => v(0, q), 2, true);
  edge((q) => v(last, q), 3, false);
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
}

GRAIN.code = `{
        float dist = length(vViewPosition);
        float fine = 1. - smoothstep(12., 45., dist);
        float mid = 1. - smoothstep(60., 170., dist);
        float n = (vn(vWp.xz*14.)-.5)*.42*fine + (vn(vWp.xz*4.1)-.5)*.34*mid + (vn(vWp.xz*.6)-.5)*.34 + (vn(vWp.xz*.09)-.5)*.3;
        diffuseColor.rgb *= 1. + n;
        float pebble = smoothstep(.84, .95, vn(vWp.xz*19.)*.7+vn(vWp.xz*43.)*.3) * fine;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*1.55, pebble*.6);
      }`;
/** Procedural grain at several scales, so ground reads as ground without textures. */
export function detailShader(s: { vertexShader: string; fragmentShader: string }) {
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.)).xyz;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec3 vWp;
      float h21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
${GRAIN.code}`);
}
