import { PHONE } from '../phone';
import * as THREE from 'three';
import { enhance } from '../graphics/materials';
import { SIGHT } from '../graphics/settings';
import type { Obstacle } from '../physics/world';
import type { Mass } from '../roads/buildings';
import { PAGE, type Road } from '../roads/build';
import { sampleSkin, toneOf, type Skin } from '../roads/dress';
import { RoadIndex, type PlaceRequest } from '../roads/place';
import type { FromWorker, PageData, ToWorker } from '../roads/place.worker';
import { laneFinder, type LaneAt } from './lanes';
import { RoadMesh, roadMaterial } from '../roads/roadMesh';
import { Grass } from './grass';
import { SUN } from './scenery';
import type { Terrain } from './terrain';
import { detailShader, TerrainMesh, type Patch } from './terrainMesh';
import { Forest, KIND, rockOf, SOLID, SPECIES, TreeSet } from './trees';
import { Puddles } from './puddles';
import { LANDS } from './rough';
import { stoneMaterial, stoneMesh } from './stones';
import type { Wheel } from '../physics/motorcycle';
import { waterMaterial } from './water';

/** Pages each way in the window round the bike. A power of two. */
/** Pages loaded each way. Phones hold a quarter as many, to fit their memory. */
const SPAN = PHONE ? 2 : 4, WINDOW = SPAN * PAGE, CHUNK = 64;
/** Milliseconds a frame for putting new scenery in place. */
const BUDGET = 3;
/** The player's changes to one 64 m square. */
export interface Edit { x: number; z: number; heights: Float32Array; surfaces: Uint8Array }
export interface Start { x: number; z: number; yaw: number }

interface Page { px: number; pz: number; roads: Road[]; index: RoadIndex; skin: Skin; trees: TreeSet; walls: Float32Array; wallsAt: Map<number, number[]>; rails: Float32Array; railsAt: Map<number, number[]>; fine: THREE.Mesh[]; mesh: RoadMesh; group: THREE.Group }
const keyOf = (px: number, pz: number) => `${px},${pz}`, pageOf = (v: number) => Math.floor(v / PAGE);

/**
 * A real place that never ends. A worker builds the country in pages; this keeps a square of them loaded round the
 * bike, fetching the ones ahead and dropping the ones behind. World coordinates never move, so nothing jumps.
 */
export class Pages {
  readonly group = new THREE.Group();
  base = 0;
  start: Start = { x: 0, z: 0, yaw: 0 };
  /** Roads downloaded ahead, out of how many tiles. */
  saved: [number, number] = [0, 0];
  onStep: (s: string) => void = () => {};
  /** Called when the window has moved, so anything remembering array positions can forget them. */
  onSlide: () => void = () => {};
  private worker = new Worker(new URL('../roads/place.worker.ts', import.meta.url), { type: 'module' });
  private pages = new Map<string, Page>();
  private edits = new Map<string, Edit>();
  private quiet = false;
  private jobs: Generator<void>[] = [];
  private ground!: TerrainMesh; private forest!: Forest; private grass!: Grass;
  private puddles!: Puddles;
  private water!: THREE.ShaderMaterial; private paved!: THREE.MeshStandardMaterial; private built = buildingMaterial();
  private back?: THREE.Mesh; private backAt = new THREE.Vector2(1e9, 1e9); private backAsked = new THREE.Vector2(1e9, 1e9);
  private held = { value: Array.from({ length: SPAN * SPAN }, () => new THREE.Vector2(1e9, 1e9)) };
  private near = new Map<number, Obstacle[]>();
  private off = () => {};
  private opened!: { ok: () => void; no: (e: Error) => void };
  private stone = stoneMaterial();
  private waiting?: { x: number; z: number; ok: () => void };
  private live = false; private lastError = '';

  constructor(private t: Terrain, readonly req: PlaceRequest, edits: Edit[] = []) { for (const e of edits) this.edits.set(keyOf(e.x, e.z), e); }

  /** Fetch enough to start riding. Touches nothing until `enter`. */
  private early: PageData[] = [];
  private farEarly?: Extract<FromWorker, { far: Patch }>;
  load(): Promise<void> {
    return new Promise<void>((ok, no) => {
      this.opened = { ok, no };
      this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.hear(e.data);
      this.worker.onerror = () => no(new Error('Could not build that place'));
      this.send({ open: this.req, wild: LANDS.version > 1 });
      setTimeout(() => no(new Error(this.lastError || 'The map servers took too long. Try again in a minute.')), 150000);
    });
  }
  private send(m: ToWorker) { this.worker.postMessage(m); }
  private hear(m: FromWorker) {
    if ('step' in m) this.onStep(m.step);
    else if ('saved' in m) this.saved = [m.saved, m.of];
    else if ('start' in m) {
      this.start = m.start; this.base = m.base;
      this.send({ want: this.around(m.start.x, m.start.z) }); this.askBack(m.start.x, m.start.z);
    } else if ('error' in m) { this.lastError = m.error; if (m.fatal) this.opened.no(new Error(m.error)); }
    else if ('far' in m) { if (this.live) this.showBack(m); else this.farEarly = m; }
    else if (this.live) this.add(m.page);
    else {
      this.early.push(m.page);
      const { x, z } = this.start, need = this.close(x, z, 180), left = need.filter((k) => !this.early.some((p) => keyOf(p.px, p.pz) === k)).length;
      this.onStep(`Building the country, ${need.length - left} of ${need.length}`);
      if (!left) this.opened.ok();
    }
  }
  /** Pages within `r` of a spot. */
  private close(x: number, z: number, r: number) { const out: string[] = []; for (let j = pageOf(z - r); j <= pageOf(z + r); j++) for (let i = pageOf(x - r); i <= pageOf(x + r); i++) out.push(keyOf(i, j)); return out; }
  private middle(v: number) { return Math.round(v / PAGE) * PAGE; }
  /** The window's pages, nearest first. */
  private around(x: number, z: number, cx = this.middle(x), cz = this.middle(z)) {
    const out: [number, number][] = [], a = cx / PAGE - SPAN / 2, b = cz / PAGE - SPAN / 2, d = (p: [number, number]) => Math.hypot((p[0] + 0.5) * PAGE - x, (p[1] + 0.5) * PAGE - z);
    for (let j = 0; j < SPAN; j++) for (let i = 0; i < SPAN; i++) out.push([a + i, b + j]);
    return out.sort((p, q) => d(p) - d(q));
  }

  /** Become the world: take over the terrain and start drawing. */
  enter(scene: THREE.Scene, see: number) {
    const { t, start: s } = this;
    t.resetWindow(WINDOW, this.middle(s.x), this.middle(s.z));
    const skin = (x: number, z: number) => this.pages.get(keyOf(pageOf(x), pageOf(z)))?.skin, v = [0, 0, 0, 0];
    t.tone = toneOf(skin);
    const lanes = new WeakMap<Page, LaneAt>();
    t.lane = (x, z, out) => { const p = this.pages.get(keyOf(pageOf(x), pageOf(z))); if (!p) return false; let f = lanes.get(p); if (!f) lanes.set(p, (f = laneFinder(p.roads.map((r) => ({ line: r.line, half: r.half, surface: r.surface, soil: r.style?.soil }))))); return f(x, z, out); };
    t.findObstacles = (x, z) => this.obstacles(x, z);
    this.ground = new TerrainMesh(t, false, see, true);
    this.forest = new Forest(undefined, t, see, 0.22, 420);
    this.grass = new Grass(t, (x, z, _y, out) => {
      const p = skin(x, z);
      if (!p) { out.grass = out.tall = out.fern = out.flower = 0; return; }
      sampleSkin(p, p.grow, x, z, v); out.grass = v[0] / 255; out.tall = v[1] / 255; out.crop = v[2] / 255; out.flower = v[3] / 255;
      sampleSkin(p, p.tint, x, z, v); out.r = v[0]; out.g = v[1]; out.b = v[2]; out.fern = (v[3] / 255) * Math.min(1, out.grass * 1.3) * 0.8;
    });
    this.puddles = new Puddles(t.mire, scene.fog as THREE.Fog);
    this.water = waterMaterial(scene.fog as THREE.Fog, SUN);
    this.paved = roadMaterial(this.req.lon < -50 && this.req.lat > 14);
    this.group.add(this.ground.group, this.forest.group, this.grass.group);
    scene.add(this.group);
    this.off = t.onChange((r) => {
      if (this.quiet) return;
      for (let j = Math.floor((r.z0 + t.cz - WINDOW / 2) / CHUNK); j <= Math.floor((r.z1 + t.cz - WINDOW / 2) / CHUNK); j++) for (let i = Math.floor((r.x0 + t.cx - WINDOW / 2) / CHUNK); i <= Math.floor((r.x1 + t.cx - WINDOW / 2) / CHUNK); i++) if (this.pages.has(keyOf(pageOf(i * CHUNK), pageOf(j * CHUNK)))) this.edits.set(keyOf(i * CHUNK, j * CHUNK), { x: i * CHUNK, z: j * CHUNK, heights: new Float32Array(0), surfaces: new Uint8Array(0) });
    });
    this.live = true;
    for (const p of this.early) this.add(p);
    this.early = [];
    if (this.farEarly) this.showBack(this.farEarly);
    while (this.jobs.length) this.work(1000);
    this.ground.update(new THREE.Vector3(s.x, 0, s.z), true);
  }

  private add(d: PageData) {
    const { t } = this, key = keyOf(d.px, d.pz), x = d.px * PAGE, z = d.pz * PAGE;
    if (this.pages.has(key) || t.inside(x + PAGE / 2, z + PAGE / 2) < 0) return;
    t.put(x, z, PAGE, d.heights, d.surfaces);
    const trees = new TreeSet(PAGE, x + PAGE / 2, z + PAGE / 2); trees.data = d.trees; trees.count = d.trees.length / 5; trees.finish();
    const group = new THREE.Group(), mesh = new RoadMesh(d.roads, t, false, [x, z, x + PAGE, z + PAGE], d.strips, this.paved), wallsAt = new Map<number, number[]>(), railsAt = new Map<number, number[]>(), fine = d.small.map((q) => this.block(q));
    for (const [list, at] of [[d.walls, wallsAt], [d.rails, railsAt]] as const) for (let i = 0; i < list.length; i += 5) {
      const [a, b, c, e] = list.subarray(i, i + 4);
      for (let v = Math.floor(Math.min(b, e) / 16 - 0.1); v <= Math.floor(Math.max(b, e) / 16 + 0.1); v++) for (let u = Math.floor(Math.min(a, c) / 16 - 0.1); u <= Math.floor(Math.max(a, c) / 16 + 0.1); u++) { const k = v * 65536 + u, l = at.get(k); if (l) l.push(i); else at.set(k, [i]); }
    }
    group.add(mesh.group);
    this.pages.set(key, { px: d.px, pz: d.pz, roads: d.roads, index: new RoadIndex(d.roads), skin: d.skin, trees, walls: d.walls, wallsAt, rails: d.rails, railsAt, fine, mesh, group });
    this.near.clear();
    this.held.value[(d.pz & (SPAN - 1)) * SPAN + (d.px & (SPAN - 1))].set(d.px, d.pz);
    this.ground.addPage(x, z, d.patches);
    if (d.water.idx.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(d.water.pos, 3)); g.setAttribute('flow', new THREE.BufferAttribute(d.water.flow, 4)); g.setIndex(new THREE.BufferAttribute(d.water.idx, 1));
      const m = new THREE.Mesh(g, this.water); m.renderOrder = 2; group.add(m);
    }
    t.mire.add(key, d.pools); const wet = this.puddles.mesh(d.pools); if (wet) group.add(wet);
    // Stones in the trail, a square at a time, so only those close by are drawn.
    const heaps = new Map<number, number[]>(); for (let i = 0; i < d.stones.length; i += 4) { const k = Math.floor(d.stones[i + 1] / 64) * 65536 + Math.floor(d.stones[i] / 64), l = heaps.get(k); if (l) l.push(...d.stones.subarray(i, i + 4)); else heaps.set(k, [...d.stones.subarray(i, i + 4)]); }
    for (const l of heaps.values()) { const s = stoneMesh(Float32Array.from(l), (a, b) => t.heightAt(a, b), this.stone) as unknown as Page['fine'][number]; group.add(s); fine.push(s as never); }
    for (const q of d.masses) group.add(this.block(q));
    for (const q of d.tall) group.add(this.block(q)); for (const q of fine) if (!(q instanceof THREE.InstancedMesh)) { q.geometry.computeBoundingSphere(); group.add(q); }
    this.group.add(group);
    // Bring back what the player changed here.
    this.quiet = true;
    let changed = false;
    for (const e of this.edits.values()) if (e.heights.length && pageOf(e.x) === d.px && pageOf(e.z) === d.pz) { t.put(e.x, e.z, CHUNK, e.heights, e.surfaces); const i = e.x - t.cx + WINDOW / 2, j = e.z - t.cz + WINDOW / 2; t.changed({ x0: i, z0: j, x1: i + CHUNK - 1, z1: j + CHUNK - 1 }); changed = true; }
    this.quiet = false;
    if (changed) { mesh.build(); this.jobs.push(this.forest.add(key, trees)); } else this.jobs.push(this.forest.add(key, trees, d.seats));
    if (this.waiting && this.has(this.waiting.x, this.waiting.z)) { this.waiting.ok(); this.waiting = undefined; }
  }
  private block(m: Mass) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(m.col, 3)); g.setAttribute('wall', new THREE.BufferAttribute(m.wall, 4));
    const mesh = new THREE.Mesh(g, this.built); mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
  private drop(key: string, p: Page) {
    for (const e of this.edits.values()) if (pageOf(e.x) === p.px && pageOf(e.z) === p.pz) this.keep(e);
    this.pages.delete(key); this.near.clear(); this.t.mire.remove(key);
    const h = this.held.value[(p.pz & (SPAN - 1)) * SPAN + (p.px & (SPAN - 1))]; if (h.x === p.px && h.y === p.pz) h.set(1e9, 1e9);
    this.ground.dropPage(p.px * PAGE, p.pz * PAGE); this.forest.remove(key);
    p.mesh.dispose(); this.group.remove(p.group);
    p.group.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); else if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }
  /** Copy a changed square out of the live ground. */
  private keep(e: Edit) {
    const { t } = this, i = e.x - t.cx + WINDOW / 2, j = e.z - t.cz + WINDOW / 2;
    if (i < 0 || j < 0 || i >= WINDOW || j >= WINDOW || !this.pages.has(keyOf(pageOf(e.x), pageOf(e.z)))) return;
    e.heights = new Float32Array(CHUNK * CHUNK); e.surfaces = new Uint8Array(CHUNK * CHUNK);
    for (let b = 0; b < CHUNK; b++) { const a = t.index(i, j + b); e.heights.set(t.heights.subarray(a, a + CHUNK), b * CHUNK); e.surfaces.set(t.surfaces.subarray(a, a + CHUNK), b * CHUNK); }
  }
  /** Stop downloading, to leave the map servers free for another place; or carry on. */
  rest(on: boolean) { this.send({ rest: on }); if (!on) this.send({ want: this.around(this.t.cx, this.t.cz, this.t.cx, this.t.cz) }); }
  /** Everything the player changed, for saving. */
  changes(): Edit[] { for (const e of this.edits.values()) this.keep(e); return [...this.edits.values()]; }

  /** Is the ground there, `room` metres all round? */
  has(x: number, z: number, room = 14) { return this.close(x, z, room).every((k) => this.pages.has(k)); }
  /** Resolves once the ground at a spot has arrived. */
  arrival(x: number, z: number) { return new Promise<void>((ok) => { if (this.has(x, z)) ok(); else this.waiting = { x, z, ok }; }); }
  get trouble() { return this.lastError; }

  /** Once a frame: keep the window round the bike and put new pages in place. */
  update(x: number, z: number, eye: THREE.Vector3, dt: number, wheels?: Wheel[], cam?: THREE.Camera) {
    const { t } = this, far = PAGE * 0.62;
    if (Math.abs(x - t.cx) > far || Math.abs(z - t.cz) > far) {
      const cx = Math.abs(x - t.cx) > far ? this.middle(x) : t.cx, cz = Math.abs(z - t.cz) > far ? this.middle(z) : t.cz, a = cx / PAGE - SPAN / 2, b = cz / PAGE - SPAN / 2;
      for (const [k, p] of [...this.pages]) if (p.px < a || p.pz < b || p.px >= a + SPAN || p.pz >= b + SPAN) this.drop(k, p);
      t.slide(cx, cz); this.lastError = '';
      this.send({ want: this.around(x, z, cx, cz) }); this.onSlide();
    }
    if (Math.hypot(x - this.backAsked.x, z - this.backAsked.y) > 1800) this.askBack(x, z);
    this.work(BUDGET);
    this.water.uniforms.time.value += dt; this.puddles.update(dt, wheels);
    for (const p of this.pages.values()) for (const m of p.fine) { const low = m instanceof THREE.InstancedMesh, s = low ? m.boundingSphere! : m.geometry.boundingSphere!; m.visible = Math.hypot(s.center.x - eye.x, s.center.z - eye.z) < (low ? 85 : 420) * SIGHT.detail + s.radius; }
    this.forest.update(eye); this.grass.update(eye, dt, cam); this.ground.update(eye);
  }
  private work(ms: number) { const end = performance.now() + ms; while (this.jobs.length && performance.now() < end) if (this.jobs[0].next().done) this.jobs.shift(); }
  /** Redraw what sits on the ground, after an edit near a spot. */
  settle(x: number, z: number) {
    this.forest.settle(x, z); this.grass.reset();
    for (const k of this.close(x, z, 300)) this.pages.get(k)?.mesh.build();
  }

  roadAt(x: number, z: number) { return this.pages.get(keyOf(pageOf(x), pageOf(z)))?.index.at(x, z); }
  /** Every loaded piece of road. */
  *roads() { for (const p of this.pages.values()) yield* p.roads; }

  /** For the mini map. */
  *walls() { for (const p of this.pages.values()) yield p.walls; }
  treesAt(x: number, z: number) { return this.pages.get(keyOf(pageOf(x), pageOf(z)))?.trees.density(x, z) ?? 0; }

  /** Trunks and walls near a spot, found once per 8 m square. */
  private obstacles(x: number, z: number): readonly Obstacle[] {
    const i = Math.floor(x / 8), j = Math.floor(z / 8), key = j * 65536 + i;
    let list = this.near.get(key);
    if (list) return list;
    if (this.near.size > 3000) this.near.clear();
    list = [];
    const mx = (i + 0.5) * 8, mz = (j + 0.5) * 8;
    for (const k of this.close(mx, mz, 12)) {
      const p = this.pages.get(k);
      if (!p) continue;
      const d = p.trees.data;
      p.trees.near(mx, mz, 8, (q) => { const o = q * 5, r = SPECIES[d[o + 4]].trunk; if (r) list!.push({ x: d[o], z: d[o + 1], r: r * d[o + 2], h: d[o + 4] === BALE ? 1.4 : 6 }); else if (LANDS.version > 1 && d[o + 4] === KIND.boulder && d[o + 2] > SOLID) list!.push(rockOf(d, o)); });
      const seen = new Set<number>();
      for (let v = Math.floor((mz - 6) / 16); v <= Math.floor((mz + 6) / 16); v++) for (let u = Math.floor((mx - 6) / 16); u <= Math.floor((mx + 6) / 16); u++) for (const q of p.wallsAt.get(v * 65536 + u) ?? []) {
        if (seen.has(q)) continue; seen.add(q);
        // A wall is a row of overlapping posts just inside it.
        const [a, b, c, e, h] = p.walls.subarray(q, q + 5), L = Math.hypot(c - a, e - b), n = Math.max(1, Math.ceil(L / 0.7)), r = 0.9;
        for (let s = 0; s <= n; s++) { const f = s / n, X = a + (c - a) * f - ((e - b) / L) * r, Z = b + (e - b) * f + ((c - a) / L) * r; if (Math.abs(X - mx) < 6.5 && Math.abs(Z - mz) < 6.5) list.push({ x: X, z: Z, r, h, wall: true }); }
      }
      // Fences and poles: thinner posts, a little closer together.
      const been = new Set<number>();
      for (let v = Math.floor((mz - 6) / 16); v <= Math.floor((mz + 6) / 16); v++) for (let u = Math.floor((mx - 6) / 16); u <= Math.floor((mx + 6) / 16); u++) for (const q of p.railsAt.get(v * 65536 + u) ?? []) {
        if (been.has(q)) continue; been.add(q);
        const [a, b, c, e, h] = p.rails.subarray(q, q + 5), n = Math.ceil(Math.hypot(c - a, e - b) / 0.4);
        for (let s = n ? 1 : 0; s <= n; s++) { const f = n ? s / n : 0, X = a + (c - a) * f, Z = b + (e - b) * f; if (Math.abs(X - mx) < 6.5 && Math.abs(Z - mz) < 6.5) list.push({ x: X, z: Z, r: n ? 0.22 : 0.15, h, fence: n > 0 }); }
      }
    }
    this.near.set(key, list);
    return list;
  }

  /** After the graphics change. */
  mow(on: boolean) { if (this.live) this.grass.group.visible = !on; }
  look() { if (this.live) { this.forest.look(); this.grass = this.grass.again(); } }
  /** Draw this far from now on. */
  see(view: number) { if (!this.live) return; this.ground.see = this.forest.see = view; if (this.backStep !== backStep()) this.askBack(this.backAsked.x, this.backAsked.y); }
  private backStep = 0;
  private askBack(x: number, z: number) { this.backStep = backStep(); x = Math.round(x / 256) * 256; z = Math.round(z / 256) * 256; this.backAsked.set(x, z); this.send({ far: [x, z, this.backStep] }); }
  private showBack(m: Extract<FromWorker, { far: Patch }>) {
    const Q = 208, idx = new Uint32Array(Q * Q * 6); let o = 0;
    for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) { const a = j * (Q + 1) + i, c = a + Q + 1; idx.set([a, c, a + 1, a + 1, c, c + 1], o); o += 6; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.far.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.far.nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(m.far.col, 3)); g.setAttribute('kind', new THREE.BufferAttribute(m.far.kind, 4, true)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(m.x, 0, m.z), m.size);
    this.backAt.set(m.x, m.z);
    if (this.back) { this.back.geometry.dispose(); this.back.geometry = g; return; }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    mat.onBeforeCompile = (s) => {
      detailShader(s); s.uniforms.held = this.held;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec2 held[${SPAN * SPAN}];`)
        // Step aside wherever the real ground is loaded.
        .replace('#include <color_fragment>', `vec2 pg = floor(vWp.xz / ${PAGE.toFixed(1)}); ivec2 ip = ivec2(pg) & ${SPAN - 1};\nif (distance(held[ip.y * ${SPAN} + ip.x], pg) < .5) discard;\n#include <color_fragment>`);
    };
    enhance(mat, 'ground'); mat.userData.key = 'back';
    this.back = new THREE.Mesh(g, mat); this.back.receiveShadow = false;
    this.group.add(this.back);
  }

  dispose() {
    this.worker.terminate(); this.off();
    if (!this.live) return;
    this.live = false; this.jobs = [];
    for (const [k, p] of [...this.pages]) this.drop(k, p);
    this.ground.dispose(); this.forest.dispose(); this.grass.dispose(); this.water.dispose(); this.puddles.dispose(); this.stone.dispose(); this.paved.dispose(); this.built.dispose();
    if (this.back) { this.back.geometry.dispose(); (this.back.material as THREE.Material).dispose(); }
    this.group.removeFromParent();
  }
}
/** Metres a square of the distant land, which decides how far it reaches. */
const backStep = () => (SIGHT.view > 6000 ? 128 : 64);
const BALE = SPECIES.findIndex((s) => s.name === 'bale');

function buildingMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 wall; varying vec4 vWall;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = wall;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vWall;').replace('#include <color_fragment>', `#include <color_fragment>
      if (vWall.w > .9) {
        float len = (vWall.w - floor(vWall.w)) * 1000., n = max(1., floor(len / 2.8)), gap = len / n;
        vec2 p = vec2(mod(vWall.x, gap) - gap * .5, mod(vWall.y, 3.) - 1.6), aa = fwidth(vWall.xy) + .01;
        float storey = floor(vWall.y / 3.) * 3.;
        float has = step(vWall.w, 1.9) * step(0., vWall.y) * step(storey + 2.5, vWall.z) * step(1.8, len);
        vec2 d = abs(p) - vec2(.55, .68);
        float frame = (1. - smoothstep(.0, aa.x + .02, d.x - .09)) * (1. - smoothstep(.0, aa.y + .02, d.y - .09)), glass = (1. - smoothstep(-aa.x, .0, d.x)) * (1. - smoothstep(-aa.y, .0, d.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62), frame * has);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.035,.05,.065), glass * has);
        diffuseColor.rgb *= .93 + .07 * step(.08, fract(vWall.y * 5.)); // siding
        diffuseColor.rgb *= mix(.55, 1., smoothstep(-.2, .1, vWall.y));   // footings
      }`);
  };
  return enhance(m, 'building');
}
