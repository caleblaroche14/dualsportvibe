import * as THREE from 'three';
import { enhance } from '../graphics/materials';
import { clamp, lerp } from '../physics/math';
import { SURFACES } from '../physics/world';
import { CourseView } from '../race/view';
import { buildHill, DRAFT, FOOT, type HillPlan } from '../world/hillclimb';
import { Puddles } from '../world/puddles';
import { Scenery, SUN } from '../world/scenery';
import { stoneMesh } from '../world/stones';
import { Terrain } from '../world/terrain';
import { detailShader, LAYER } from '../world/terrainMesh';
import { Forest } from '../world/trees';
import { Water } from '../world/water';

const FAR = 2600, EDGE = 1022, SKIP = 8;
/** How far off the middle of the climb each column of the ground runs: close together on the trail, wide apart in the hills. */
const COLS = (() => { const a = [0]; for (let d = 0, s = 0.5; d < DRAFT - 4; ) { d += s; if (d > 7) s = Math.min(9, s * 1.24); a.push(Math.min(d, DRAFT - 4)); } a.push(140, 190, 270, 380, 520, 700, 900, 1100); return [...a.slice(1).reverse().map((v) => -v), ...a]; })();
const NEAR = COLS.map((c) => Math.abs(c) <= DRAFT - 4), MOST = 1420 + 60;

/** The hill being built, in a world of its own: cut from the very same code as the one you'll ride, and quick enough to redo many times a second. */
export class HillView {
  readonly scene = new THREE.Scene();
  readonly terrain = new Terrain();
  private scenery: Scenery; private forest: Forest;
  private geo = new THREE.BufferGeometry(); private mat: THREE.MeshStandardMaterial;
  private pos = new Float32Array(MOST * COLS.length * 3); private nor = new Float32Array(MOST * COLS.length * 3); private col = new Float32Array(MOST * COLS.length * 3); private kind = new Uint8Array(MOST * COLS.length * 4);
  private water?: Water; private puddles?: Puddles; private arches?: CourseView; private stones?: THREE.InstancedMesh;
  /** Replaced, and thrown away once their replacements have been drawn, so shaders never have to be made twice. */
  private old: { dispose(): void }[] = [];
  private plan?: HillPlan; private land: (x: number, z: number) => number = () => 0;

  constructor() {
    this.scenery = new Scenery(this.scene, this.terrain, [], FAR, 0.12);
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 }); this.mat.onBeforeCompile = detailShader; enhance(this.mat, 'ground');
    const n = COLS.length, idx = new Uint32Array((MOST - 1) * (n - 1) * 6); let k = 0;
    for (let j = 0; j + 1 < MOST; j++) for (let i = 0; i + 1 < n; i++) { const a = j * n + i, b = a + n; idx.set([a, b, a + 1, a + 1, b, b + 1], k); k += 6; }
    const add = (name: string, a: Float32Array | Uint8Array, size: number, unit = false) => { const q = new THREE.BufferAttribute(a, size, unit); q.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute(name, q); };
    add('position', this.pos, 3); add('normal', this.nor, 3); add('color', this.col, 3); add('kind', this.kind, 4, true); this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(this.geo, this.mat); mesh.frustumCulled = false; mesh.receiveShadow = true; this.scene.add(mesh);
    this.forest = new Forest(undefined, { heightAt: (x, z) => this.heightAt(x, z) }, FAR); this.scene.add(this.forest.group);
  }

  /** Height of the ground, near the climb or far from it. */
  heightAt(x: number, z: number) { const p = this.plan; return p && Math.abs(x - p.middle(FOOT - z)) < DRAFT - 3 && z < FOOT + 185 && z > FOOT - p.long - 225 ? this.terrain.heightAt(x, z) : this.land(x, z); }

  /** Redo the hill. While something is being dragged only the ground, creek and stones follow; `whole` brings back trees, mud and flags. */
  build(plan: HillPlan, whole: boolean) {
    const t = this.terrain, m = buildHill(t, plan, whole ? 'still' : 'live'), fog = this.scene.fog as THREE.Fog; this.plan = plan; this.land = m.hill.land;
    this.lay(plan);
    if (this.water) this.old.push(this.water); if (this.stones) this.old.push(this.stones.geometry, this.stones.material as THREE.Material, this.stones), this.stones.removeFromParent();
    this.water?.group.removeFromParent(); this.water = new Water(m.streams, fog, SUN, m.hill.pond);
    this.stones = m.hill.stones.length ? stoneMesh(m.hill.stones, (x, z) => t.heightAt(x, z)) : undefined;
    this.scene.add(this.water.group); if (this.stones) this.scene.add(this.stones);
    if (this.arches) { this.old.push(this.arches); this.arches.group.visible = false; this.arches = undefined; }
    if (!whole) { this.forest.settle(); return; }
    this.forest.remove('hill'); for (const _ of this.forest.add('hill', m.trees)) { /* all at once */ }
    this.arches = new CourseView(m.hill.course, (x, z) => this.heightAt(x, z)); this.scene.add(this.arches.group);
    t.mire.clear(); t.mire.add('hill', m.hill.pools); this.puddles ??= new Puddles(t.mire, fog); const holes = this.puddles.mesh(m.hill.pools); if (holes) this.water.group.add(holes);
  }

  private lay(p: HillPlan) {
    const { pos, nor, col, kind, terrain: t } = this, n = COLS.length, rows: number[] = [];
    // One row a metre along the climb, then wider and wider steps out to the edges of the map.
    for (let u = p.long + 220, s = 4; u < FOOT + EDGE; u += s, s *= 1.3) rows.push(u); rows.reverse(); rows.unshift(FOOT + EDGE);
    for (let u = p.long + 70; u < p.long + 218; u += 6) rows.push(u); rows.sort((a, b) => b - a);
    for (let u = p.long + 69; u >= -70; u--) rows.push(u); for (let u = -76, s = 6; u > FOOT - EDGE; u -= s, s *= 1.25) rows.push(u); rows.push(FOOT - EDGE);
    const R = Math.min(rows.length, MOST);
    const { heights: H, n: side } = t, half = t.size / 2;
    for (let j = 0; j < R; j++) {
      const u = rows[j], z = FOOT - u, mid = p.middle(u), close = u > -180 && u < p.long + 220;
      for (let i = 0; i < n; i++) {
        const o = (j * n + i) * 3, x = clamp(mid + COLS[i], -EDGE, EDGE); pos[o] = x; pos[o + 2] = z;
        if (close && NEAR[i] && Math.abs(x) < EDGE) { const gx = (x + half) / t.cell, gz = (z + half) / t.cell, a = Math.floor(gx), b = Math.min(side - 2, Math.floor(gz)), k = b * side + a, f = gx - a, g = gz - b; pos[o + 1] = lerp(lerp(H[k], H[k + 1], f), lerp(H[k + side], H[k + side + 1], f), g); }
        else if (!close || j % SKIP === 0 || j === R - 1) pos[o + 1] = this.land(x, z);
        else pos[o + 1] = NaN;
      }
    }
    // The far hills are only worked out every few rows, and drawn straight between.
    for (let i = 0; i < n; i++) for (let j = 1; j < R; j++) { const at = (q: number) => (q * n + i) * 3 + 1; if (pos[at(j)] === pos[at(j)]) continue; let e = j; while (pos[at(e)] !== pos[at(e)]) e++; const a = pos[at(j - 1)], b = pos[at(e)]; for (let q = j; q < e; q++) pos[at(q)] = lerp(a, b, (q - j + 1) / (e - j + 1)); j = e; }
    const c: [number, number, number] = [0, 0, 0], dirt = SURFACES[1].color; kind.fill(0, 0, R * n * 4);
    for (let j = 0; j < R; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, o = k * 3, l = (i ? k - 1 : k) * 3, r = (i < n - 1 ? k + 1 : k) * 3, a = (j ? k - n : k) * 3, b = (j < R - 1 ? k + n : k) * 3;
      const ax = pos[r] - pos[l], ay = pos[r + 1] - pos[l + 1], az = pos[r + 2] - pos[l + 2], bx = pos[b] - pos[a], by = pos[b + 1] - pos[a + 1], bz = pos[b + 2] - pos[a + 2];
      let nx = bz * -ay + by * az, ny = bz * ax - bx * az, nz = bx * ay - by * ax; const s = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= s; ny *= s; nz *= s;
      nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
      const u = rows[j], id = NEAR[i] && u > -180 && u < p.long + 220 ? t.surfaceIndexAt(pos[o], pos[o + 2]) : 0, q = SURFACES[id].color, steep = clamp((0.86 - ny) * 5, 0, 0.75) * (id ? 0.2 : 1);
      kind[k * 4 + LAYER[id]] = 255; for (let e = 0; e < 3; e++) c[e] = lerp(q[e], dirt[e], steep);
      t.tone?.(pos[o], pos[o + 2], pos[o + 1], ny, c, false, id); col[o] = c[0]; col[o + 1] = c[1]; col[o + 2] = c[2];
    }
    this.geo.setDrawRange(0, (R - 1) * (n - 1) * 6);
    for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['kind', 4]] as const) { const a = this.geo.attributes[name] as THREE.BufferAttribute; a.clearUpdateRanges(); a.addUpdateRange(0, R * n * size); a.needsUpdate = true; }
  }

  update(focus: THREE.Vector3, camera: THREE.PerspectiveCamera, dt: number, fill: number) {
    this.scenery.follow(focus, camera.position, dt); this.forest.update(camera.position); this.water?.update(dt); this.terrain.mire.fill = fill; this.puddles?.update(dt);
  }
  /** After drawing: what was replaced can go now. */
  tidy() { for (const o of this.old) o.dispose(); this.old = []; }
  dispose() {
    this.tidy(); this.water?.dispose(); this.puddles?.dispose(); this.arches?.dispose(); if (this.stones) { this.stones.geometry.dispose(); (this.stones.material as THREE.Material).dispose(); this.stones.dispose(); }
    this.forest.dispose(); this.scenery.dispose(); this.geo.dispose(); this.mat.dispose();
  }
}
