import * as THREE from 'three';
import { PHONE } from './phone';
import { GFX, LOOKS, saveGraphics } from './graphics/settings';
import { WEATHER } from './graphics/weather';
import { Graphics } from './graphics/world';
import { touchControls } from './input/touch';
import { BigMap } from './ui/bigMap';
import { MiniMap, type MapWorld } from './ui/miniMap';
import { MODES, nextMode, savedMode, type Mode } from './ui/modes';
import { BlendBike } from './v3/bike';
import { BikeAudio } from './audio/engineAudio';
import { listen, type Ambience } from './audio/nature';
import { Editor } from './editor/editor';
import { clearSaved, MOUNTAIN, loadSavedPlace, loadTerrain, savePlace, saveTerrain } from './editor/storage';
import { Input, type Action } from './input/input';
import { EasyBike } from './v2/bike';
import { EasyInput } from './v2/input';
import { Motorcycle } from './physics/motorcycle';
import { BIKES } from './physics/specs';
import type { Obstacle } from './physics/world';
import { BikeModel } from './render/bikeModel';
import { CameraRig } from './render/cameras';
import { Effects } from './render/effects';
import { Pose } from './render/pose';
import { RiderModel } from './render/riderModel';
import { Frame } from './roads/geo';
import type { PlaceRequest } from './roads/place';
import { RoadMesh } from './roads/roadMesh';
import { Hud } from './ui/hud';
import { Menu, type Demo } from './ui/menu';
import { buildTuning } from './ui/tuning';
import { buildDemo, scatter, type Plant } from './world/demoTrack';
import { buildEndless, REPEAT, ROAD_NAME } from './world/endlessRoad';
import { Grass } from './world/grass';
import { laneFinder } from './world/lanes';
import { buildMountain, LAKE, PEAK, SHORE, type Mountain } from './world/mountain';
import { Pages, type Edit } from './world/pages';
import { Scenery, SUN } from './world/scenery';
import { Terrain } from './world/terrain';
import { TerrainMesh } from './world/terrainMesh';
import { Forest, KIND, TreeSet } from './world/trees';
import { Water } from './world/water';

const TICK = 1 / 120;
/** How far you can see on the mountain (m). */
const FAR_VIEW = 5500;
/** Riding this far from where a real place was loaded starts a fresh map there (m), to keep numbers precise. */
const TOO_FAR = 40000;

/** Owns the loop and wires the systems together. Physics knows nothing about any of this. */
export class Game {
  readonly terrain = new Terrain();
  bike!: Motorcycle;
  timeScale = 1;
  private bikeIndex = 0;
  private autoShift = false;
  /** V1, raw physics; V2, easy; or V3, easy steering on the raw bike. */
  private mode: Mode = savedMode();
  private map = new MiniMap(this.terrain);
  private bigMap = new BigMap(this.terrain, () => this.input.release());
  private easyInput = new EasyInput();
  private easyShift = true;
  /** What the rider is doing, in whichever mode is on. */
  private get rider() { return this.mode === 'v2' ? this.easyInput.rider : this.input.rider; }
  /** The demo track's middle, for getting back on it. */
  private demoLine?: { x: number; z: number; tx: number; tz: number }[];
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private graphics: Graphics;
  /** The simple plants of the demo and the endless road, which V2 grows properly. */
  private plants: Plant[] = [];
  private camera = new THREE.PerspectiveCamera(60, 1, 0.08, 5600);
  private start = { x: 0, z: 0, yaw: 0 };
  private ground?: TerrainMesh;
  private scenery?: Scenery;
  /** The real place being ridden; undefined on the demo track. */
  private place?: Pages;
  private roads?: RoadMesh;
  /** Riding the endless road: how far along x the scenery has been moved, and its tree trunks. */
  private endless?: { at: number; trunks: Obstacle[] };
  private mountain?: Mountain;
  private water?: Water;
  private forest?: Forest;
  private grass?: Grass;
  private around?: Ambience;
  private hearTimer = 0;
  private loading = false;
  private whereTimer = 0;
  private effects = new Effects(this.terrain);
  private rig = new CameraRig(this.camera, this.terrain);
  private bikeModel!: BikeModel;
  private riderModel!: RiderModel;
  private prev = new Pose();
  private curr = new Pose();
  private shown = new Pose();
  private input = new Input((a) => this.action(a));
  private hud = new Hud();
  private audio = new BikeAudio();
  /** The real place ridden last time, offered again at the start. */
  private lastPlace?: Awaited<ReturnType<typeof loadSavedPlace>>;
  private menu: Menu;
  private editor: Editor;
  private tuning?: ReturnType<typeof buildTuning>;
  private acc = 0;
  private last = 0;
  private fps = 60;
  private jump = { time: 0, from: new THREE.Vector3() };
  private shiftCool = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, PHONE ? 1.4 : 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;

    this.graphics = new Graphics(this.renderer, this.scene, SUN);
    this.graphics.ground = (x, z) => this.terrain.heightAt(x, z); this.graphics.thunder = (away) => this.audio.thunder(away);
    this.menu = new Menu({
      bike: (i) => this.setBike(i),
      go: () => { void this.audio.start(this.bike.spec); this.showMenu(false); },
      demo: () => { if (this.place || this.endless || this.mountain) void this.useDemo(); },
      mountain: () => { if (!this.mountain) void this.climb(); },
      endless: () => { if (!this.endless) this.useEndless(); },
      place: (p) => void this.rideAt(p),
      again: () => { if (this.lastPlace) void this.rideAt(this.lastPlace.req, this.lastPlace.edits); },
      start: (k) => void this.startDemo(k),
      mode: (m) => this.setMode(m),
      look: () => this.relook(),
    });
    this.editor = new Editor(this.terrain, this.camera, canvas, this.input, {
      rideHere: (x, z, yaw) => { this.bike.place(x, z, yaw); this.toggleEditor(); },
      reset: () => void this.startOver(),
      save: () => (this.place ? savePlace({ req: this.place.req, edits: this.place.changes() }) : saveTerrain(this.terrain, this.mountain ? MOUNTAIN : 'current')),
      edited: () => { this.scenery?.settle(); this.forest?.settle(); this.grass?.reset(); this.roads?.build(); this.map.use(); this.bigMap.use(); this.place?.settle(this.camera.position.x, this.camera.position.z); this.effects.clearTracks(); },
      toast: (s) => this.hud.toast(s),
    });
    let at = [0, 0], finger = -1;
    const drag = (e: PointerEvent) => {
      if (!this.rig.dragging) return;
      const dx = PHONE ? e.clientX - at[0] : e.movementX, dy = PHONE ? e.clientY - at[1] : e.movementY; // phones don't all report movement
      if (PHONE && e.pointerId !== finger) return;
      at = [e.clientX, e.clientY];
      this.rig.yaw -= dx * 0.005;
      this.rig.pitch = Math.max(-0.4, Math.min(1.3, this.rig.pitch + dy * 0.004));
    };
    canvas.addEventListener('pointerdown', (e) => { if (this.editor.active || (PHONE && this.rig.dragging)) return; this.rig.dragging = true; at = [e.clientX, e.clientY]; finger = e.pointerId; });
    for (const n of ['pointerup', 'pointercancel'] as const) addEventListener(n, (e) => { if (!PHONE || e.pointerId === finger) this.rig.dragging = false; });
    addEventListener('pointermove', drag);
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.audio.update(this.bike, true); });
  }

  async init() {
    this.scene.add(this.effects.group);
    this.editor.addTo(this.scene);
    this.lastPlace = await loadSavedPlace();
    this.graphics.apply();
    await this.useDemo(); // something to look at behind the question
    this.setBike(0);
    this.menu.markMode(this.mode);
    const press = (id: string, a: Action) => { const el = document.getElementById(id)!; el.onclick = () => { el.blur(); this.action(a); }; }; // blur, so Space stays a brake
    press('hud-road', 'remount'); press('hud-swap', 'mode'); press('minimap', 'map'); press('hud-camera', 'camera'); this.showView();
    if (PHONE) touchControls(this.input, (a) => this.action(a));
    this.resize();
    this.showMenu(true); this.menu.ask(this.lastPlace?.req);
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  // ------------------------------------------------------------------ worlds
  /** Put scenery on whatever ground `terrain` now holds. */
  private dress(plants: Plant[], view: number, flat = false, clear?: number) {
    this.ground?.dispose(); this.scenery?.dispose(); this.roads?.dispose(); this.ground = this.roads = undefined;
    this.water?.dispose(); this.forest?.dispose(); this.grass?.dispose(); this.water = this.forest = this.grass = this.around = undefined;
    this.plants = plants;
    this.ground = new TerrainMesh(this.terrain, flat, view);
    this.scenery = new Scenery(this.scene, this.terrain, plants, view, clear);
    this.scene.add(this.ground.group);
    this.effects.clearTracks();
    this.editor.forget();
  }

  /** Returns true if the player's own edits were restored. */
  private async useDemo() {
    const t = this.terrain;
    this.leave(); this.endless = this.mountain = undefined;
    t.reset(768, 0.5);
    const { line, start } = buildDemo(t), { plants, trunks } = scatter(t, line);
    this.demoLine = line;
    const restored = await loadTerrain(t);
    t.setObstacles(trunks);
    this.start = start;
    t.lane = laneFinder([{ line: line.flatMap((p) => [p.x, p.z]), half: 4, surface: 1 }]);
    this.dress(plants, 420);
    this.arrive();
    return restored;
  }

  private usePlace(p: Pages) {
    this.leave(); this.place = p; this.endless = this.mountain = undefined;
    this.terrain.reset(64, 1); // let go of the old ground first
    this.dress([], FAR_VIEW, true, 0.1);
    this.ground!.dispose(); this.ground = undefined; // the pages bring their own
    p.onSlide = () => this.editor.forget();
    p.enter(this.scene, FAR_VIEW);
    this.start = p.start;
    this.arrive();
  }
  /** Give the mini map whatever world is now loaded. */
  private chart() {
    const p = this.place, m = this.mountain, t = this.terrain;
    const strip = (pts: { x: number; z: number }[], half: number, surface: number) => ({ line: Float32Array.from(pts.flatMap((q) => [q.x, q.z])), half, surface });
    const roads = m ? [strip([...m.line], 2, 1), m.road] : [];
    const w: MapWorld = p ? { grows: true, has: (x, z) => p.has(x, z), trees: (x, z) => p.treesAt(x, z), roads: () => p.roads(), walls: () => p.walls() }
      : { grows: false, has: (x, z) => !!this.endless || t.inside(x, z) > 0, trees: (x, z) => m?.trees.density(x, z) ?? 0, roads: () => roads, walls: () => [] };
    this.map.use(w); this.bigMap.use(w, p?.req);
  }
  private leave() { this.place?.dispose(); this.place = undefined; }

  private async useMountain() {
    this.leave(); this.endless = undefined;
    const m = this.mountain = buildMountain(this.terrain);
    await loadTerrain(this.terrain, MOUNTAIN);
    this.start = m.start;
    const runs: number[][] = [[]]; // the dirt parts of the trail
    for (const p of m.line) if (p.paved) { if (runs[runs.length - 1].length) runs.push([]); } else runs[runs.length - 1].push(p.x, p.z);
    this.terrain.lane = laneFinder(runs.map((line) => ({ line, half: 1.6, surface: 1 })));
    this.dress(m.plants, FAR_VIEW, false, 0.08); // thin haze from close up, but you can see right across the valley
    this.roads = new RoadMesh([m.road], this.terrain, true);
    this.water = new Water(m.streams, this.scene.fog as THREE.Fog, SUN);
    this.forest = new Forest(m.trees, this.terrain, FAR_VIEW);
    this.grass = new Grass(this.terrain, m.cover);
    this.scene.add(this.roads.group, this.water.group, this.forest.group, this.grass.group);
    this.ground!.update(new THREE.Vector3(m.start.x, 0, m.start.z), true);
    this.arrive();
  }
  /** Go to the mountain from the menu. It takes a couple of seconds to build, so say so first. */
  private async climb() {
    if (this.loading) return;
    this.loading = true; this.menu.busy(true);
    this.hud.toast('Building the mountain', 60000);
    await new Promise((r) => setTimeout(r, 60));
    try { await this.useMountain(); } finally { this.loading = false; this.menu.busy(false); this.last = performance.now(); this.hud.toast('Mountain trail'); }
  }
  /** Set the bike down on the nearest bit of road or track, facing roughly the way it was going. */
  private backToRoad(why = 'Back on the road') {
    const b = this.bike, at = b.crashed ? b.rider.pos : b.pos, f = _f.set(1, 0, 0).applyQuaternion(b.quat);
    const go = b.vel.length() > 3 && !b.crashed ? b.vel : f;
    let x = 0, z = 0, tx = 1, tz = 0, best = Infinity, lane = 0;
    const near = (px: number, pz: number, dx: number, dz: number, side: number) => {
      const d = Math.hypot(px - at.x, pz - at.z);
      if (d < best) { best = d; x = px; z = pz; tx = dx; tz = dz; lane = side; }
    };
    if (this.endless) near(at.x, 0, 1, 0, 2);
    else if (this.place) {
      for (const r of this.place.roads()) for (let i = 0, L = r.line, n = L.length / 2; i < n - 1; i++) {
        if (!this.place.has(L[i * 2], L[i * 2 + 1])) continue;
        const dx = L[i * 2 + 2] - L[i * 2], dz = L[i * 2 + 3] - L[i * 2 + 1], l = Math.hypot(dx, dz) || 1;
        near(L[i * 2], L[i * 2 + 1], dx / l, dz / l, r.oneway ? 0 : r.half / 2);
      }
    } else if (this.mountain) for (const p of this.mountain.line) near(p.x, p.z, p.tx, p.tz, p.paved ? p.half / 2 : 0);
    else for (const p of this.demoLine ?? []) near(p.x, p.z, p.tx, p.tz, 0);
    if (best === Infinity) return this.restart();
    if (tx * go.x + tz * go.z < 0 && (this.endless || this.place || this.mountain)) { tx = -tx; tz = -tz; } // the demo track is one-way
    b.place(x - tz * lane, z + tx * lane, Math.atan2(-tz, tx)); this.settle(); this.hud.toast(why);
  }

  private useEndless() {
    this.leave(); this.mountain = undefined;
    const { road, plants, trunks, start } = buildEndless(this.terrain);
    this.terrain.setObstacles(trunks);
    this.endless = { at: 0, trunks };
    this.start = start;
    this.dress(plants, 900, true);
    this.roads = new RoadMesh([road], this.terrain, true);
    this.scene.add(this.roads.group);
    this.arrive();
  }
  /** Keep the endless road's scenery centred on the bike. The ground is flat, so physics needs only the trees moved. */
  private keepUp() {
    const e = this.endless, x = Math.round(this.bike.pos.x / REPEAT) * REPEAT;
    if (!e || x === e.at) return;
    e.at = x;
    this.ground!.group.position.x = this.roads!.group.position.x = x;
    this.scenery!.slide(x);
    this.terrain.setObstacles(e.trunks.map((o) => ({ ...o, x: o.x + x })));
  }

  private arrive() {
    this.grow();
    this.chart();
    const kind = this.place ? 'place' : this.endless ? 'endless' : this.mountain ? 'mountain' : 'demo';
    this.menu.markWorld(kind, this.place?.req.name);
    document.getElementById('credit')!.hidden = !this.place;
    if (this.bike) { this.restart(); this.hud.setWhere(''); }
  }

  /** Load a real place from the menu. Picked on the start screen, the ride begins as soon as it's ready. */
  private async rideAt(req: PlaceRequest, edits: Edit[] = []) {
    const asked = this.menu.asking;
    if (asked) void this.audio.start(this.bike.spec); // sound has to begin with a click
    if (await this.travel(req, edits) && asked) this.showMenu(false);
  }
  /** Skip the question: straight onto a demo. */
  private async startDemo(k: Demo) {
    void this.audio.start(this.bike.spec);
    this.showMenu(false);
    if (k === 'mountain') await this.climb(); else if (k === 'endless') this.useEndless();
  }

  /** Fetch a real place, then go there. Leaves the current world alone if anything fails. */
  private async travel(req: PlaceRequest, edits: Edit[] = []) {
    if (this.loading) return false;
    this.loading = true; this.menu.busy(true);
    const say = (m: string) => { this.menu.say(m); if (!this.menu.open) this.hud.toast(m, 160000); }, p = new Pages(this.terrain, req, edits);
    p.onStep = say;
    this.place?.rest(true);
    try {
      await p.load();
      this.usePlace(p);
      this.menu.say(`${req.name} is ready. Press Ride.`);
      this.hud.toast(req.name);
      void savePlace({ req, edits }).catch(() => this.hud.toast('Could not keep this place for next time'));
      return true;
    } catch (e) {
      if (this.place !== p) { p.dispose(); this.place?.rest(false); }
      const m = (e as Error).message;
      this.menu.say(m);
      if (!this.menu.open) this.hud.toast(m, 5000);
      return false;
    } finally { this.loading = false; this.menu.busy(false); this.last = performance.now(); this.input.release(); }
  }
  /** Outran the download: wait where you are until the ground ahead is there. */
  private async holdOn() {
    if (this.loading) return;
    const p = this.place!, b = this.bike, slow = setTimeout(() => this.hud.toast(p.trouble || 'Loading the next tile', 60000), 250);
    this.loading = true;
    await Promise.race([p.arrival(b.pos.x, b.pos.z), new Promise((r) => setTimeout(r, 45000))]);
    clearTimeout(slow); this.loading = false; this.last = performance.now(); this.hud.toast('', 1);
    if (this.place === p && !p.has(b.pos.x, b.pos.z)) this.backToRoad(p.trouble || 'That tile would not load, so back you go');
  }

  /** Throw away terrain edits. */
  private async startOver() {
    if (this.mountain) {
      await clearSaved(MOUNTAIN).catch(() => {});
      await this.useMountain();
    } else if (!this.place) {
      await clearSaved('current').catch(() => {});
      await this.useDemo();
    } else {
      if (!(await this.travel(this.place.req))) return;
    }
    this.editor.open(this.bike.pos, this.start.yaw);
  }

  /** A very long way from the start: begin a fresh map here and carry on. */
  private async rideOn() {
    const p = this.place!, b = this.bike, f = new Frame(p.req), yaw = Math.atan2(-b.heading.z, b.heading.x), { x, z } = b.pos;
    if (await this.travel({ lat: f.lat(z), lon: f.lon(x), size: p.req.size, name: p.req.name, heading: yaw }) || this.place !== p) return;
    b.place(x * 0.999, z * 0.999, yaw + Math.PI); this.settle();
  }

  // --------------------------------------------------------------- graphics
  /** In V2, real trees and grass stand in for the simple ones on the demo track and the endless road. */
  private grow() {
    if (this.place || this.mountain) return;
    this.forest?.dispose(); this.grass?.dispose(); this.forest = this.grass = undefined;
    if (!GFX.on) return;
    const set = new TreeSet(this.terrain.size + 16);
    this.plants.forEach((p, i) => {
      const k = p.kind === 'pine' ? (i % 3 ? KIND.pine : KIND.spruce) : p.kind === 'rock' ? KIND.boulder : i % 4 ? KIND.bush : KIND.sage;
      set.add(p.x, p.z, p.scale * (p.kind === 'pine' ? 0.5 : p.kind === 'rock' ? 1.1 : 0.95), p.rot, k);
    });
    set.finish();
    this.forest = new Forest(set, this.terrain, this.endless ? 900 : 420);
    this.grass = new Grass(this.terrain, (x, z, _y, c) => { const patch = Math.sin(x * 0.043 + Math.sin(z * 0.031) * 2) * Math.cos(z * 0.052) * 0.5 + 0.5; c.grass = 0.5 + 0.3 * patch; c.tall = patch * 0.35; c.fern = 0; c.flower = patch * 0.25; });
    this.scene.add(this.forest.group, this.grass.group);
  }
  /** After Graphics V1 or V2 is picked, or a slider moves. */
  private relook() {
    this.graphics.apply(); this.scenery?.look(); this.forest?.look(); this.place?.look();
    if (this.mountain) this.grass = this.grass?.again();
    this.grow(); this.resize(); this.menu.markLook(); saveGraphics();
  }

  // ------------------------------------------------------------------ setup
  setBike(i: number) {
    const old = this.bike;
    this.bikeIndex = i;
    const spec = BIKES[i];
    this.bike = new { v1: Motorcycle, v2: EasyBike, v3: BlendBike }[this.mode](spec, this.terrain);
    if (old) this.bike.place(old.pos.x, old.pos.z, Math.atan2(-old.heading.z, old.heading.x)); else this.restart();
    this.applyAutoShift();
    for (const m of [this.bikeModel, this.riderModel]) if (m) {
      this.scene.remove(m.root);
      m.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    }
    this.bikeModel = new BikeModel(spec);
    this.riderModel = new RiderModel(spec);
    this.scene.add(this.bikeModel.root, this.riderModel.root);
    this.audio.setBike(spec);
    this.settle();
    this.tuning?.destroy(); this.tuning = undefined;
    this.menu.mark(i);
  }
  /** Swap between V1, V2 and V3, carrying on from the same spot. */
  private setMode(m: Mode) {
    if (m === this.mode) return;
    this.mode = m;
    localStorage.setItem('mode', m);
    this.setBike(this.bikeIndex);
    this.menu.markMode(m);
  }
  private applyAutoShift() {
    const auto = this.mode === 'v2' ? this.easyShift : this.autoShift;
    this.bike.assists.autoShift = auto;
    this.hud.setStatus(this.bike.spec.name, auto, this.mode);
  }

  private restart() { const s = this.start; this.bike.place(s.x, s.z, s.yaw); this.keepUp(); this.settle(); }
  /** After a teleport: no interpolation from the old spot. */
  private settle() {
    this.curr.capture(this.bike); this.prev.copy(this.curr);
    this.rig.snap(); this.jump.time = 0; this.input.release(); this.easyInput.update(1, this.input);
  }
  private showMenu(on: boolean) { this.menu.show(on); this.hud.el.hidden = on || this.editor.active; if (on) this.input.release(); }
  private showView() { document.getElementById('hud-view')!.textContent = `Camera: ${this.rig.now.name}`; }
  private toggleEditor() {
    if (this.editor.active) {
      this.editor.close();
      if (this.bike.crashed) this.bike.remount();
      else this.bike.place(this.bike.pos.x, this.bike.pos.z, Math.atan2(-this.bike.heading.z, this.bike.heading.x));
      this.settle();
    } else this.editor.open(this.bike.pos, Math.atan2(-this.bike.heading.z, this.bike.heading.x));
    this.hud.el.hidden = this.editor.active;
  }

  private action(a: Action) {
    if (this.loading) return;
    if (this.menu.open) { if (a === 'menu') { void this.audio.start(this.bike.spec); this.showMenu(false); } return; }
    if (this.bigMap.open) { if (a === 'map' || a === 'menu') this.bigMap.close(); return; }
    if (a === 'menu') return this.showMenu(true);
    if (a === 'editor') return this.endless ? this.hud.toast('No terrain editing on the endless road') : this.toggleEditor();
    if (a === 'mute') return this.hud.toast(this.audio.toggleMute() ? 'Sound off' : 'Sound on');
    if (this.editor.active) return;
    const b = this.bike;
    switch (a) {
      case 'shiftUp': b.drive.shift(1, b.wheels[1].omega); break;
      case 'shiftDown': b.drive.shift(-1, b.wheels[1].omega); break;
      case 'remount': this.backToRoad(); break;
      case 'pickUp': b.remount(); this.settle(); break;
      case 'mode': this.setMode(nextMode(this.mode)); this.hud.toast(MODES[this.mode]); break;
      case 'look': GFX.on = !GFX.on; this.relook(); this.hud.toast(LOOKS[GFX.on ? 'v2' : 'v1']); break;
      case 'map': this.input.release(); this.bigMap.show(b); break;
      case 'restart': this.restart(); break;
      case 'camera': this.rig.next(); this.showView(); break;
      case 'bike': this.setBike((this.bikeIndex + 1) % BIKES.length); this.hud.toast(this.bike.spec.name); break;
      case 'auto': if (this.mode === 'v2') this.easyShift = !this.easyShift; else this.autoShift = !this.autoShift; this.applyAutoShift(); this.hud.toast(this.bike.assists.autoShift ? 'Auto shift' : 'Manual shift'); break;
      case 'neutral': b.drive.toggleNeutral(b.wheels[1].omega); break;
      case 'starter': b.drive.start(); break;
      case 'units': this.hud.metric = !this.hud.metric; break;
      case 'telemetry': this.hud.toggleTelemetry(); break;
      case 'tune': if (this.tuning) { this.tuning.destroy(); this.tuning = undefined; } else this.tuning = buildTuning(b, this); break;
    }
  }

  // ------------------------------------------------------------------- loop
  private frame(now: number) {
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
    const riding = !this.menu.open && !this.editor.active && !this.loading && !this.bigMap.open;
    if (riding) {
      this.input.update(dt); this.easyInput.update(dt, this.input);
      this.acc += dt * this.timeScale;
      while (this.acc >= TICK && !this.loading) { this.acc -= TICK; this.tick(); }
    }
    this.render(dt, riding);
  }

  private tick() {
    const b = this.bike;
    this.prev.copy(this.curr);
    if (b.assists.autoShift) this.autoBox();
    b.step(TICK, this.rider);
    this.curr.capture(b);

    if (b.airborne && !b.crashed) {
      if (this.jump.time === 0) this.jump.from.copy(b.pos);
      this.jump.time = b.airTime;
    } else if (this.jump.time > 0) {
      if (this.jump.time > 0.45 && !b.crashed) {
        const d = Math.hypot(b.pos.x - this.jump.from.x, b.pos.z - this.jump.from.z);
        this.hud.toast(`${this.jump.time.toFixed(1)} s, ${this.hud.metric ? `${d.toFixed(0)} m` : `${(d * 3.281).toFixed(0)} ft`}`);
      }
      this.jump.time = 0;
    }
    if (b.impact > 1500) { this.audio.thud(b.impact); this.rig.bump(b.impact / 16000); }
    b.impact = 0;
    if (b.ragdoll) {
      const log = b.ragdoll.log;
      if (log.thump > 1500) { this.audio.thud(log.thump); this.rig.bump(log.thump / 16000); }
      log.thump = 0;
    }
    if (this.place) { if (!this.place.has(b.pos.x, b.pos.z)) void this.holdOn(); else if (Math.hypot(b.pos.x, b.pos.z) > TOO_FAR) void this.rideOn(); return; }
    if (this.mountain && b.pos.y < LAKE - 0.9) this.backToRoad('Out of the lake, back to the road');
    const lim = this.terrain.size / 2 - 3;
    if (this.endless) {
      this.keepUp();
      if (Math.abs(b.pos.z) > 600) { b.place(b.pos.x, 2, 0); this.settle(); this.hud.toast('Back to the road'); }
    } else if (Math.abs(b.pos.x) > lim || Math.abs(b.pos.z) > lim) {
      if (this.mountain) this.backToRoad('Edge of the map'); else { this.restart(); this.hud.toast('Edge of the map'); }
    }
  }

  private autoBox() {
    const b = this.bike, d = b.drive, rpm = d.rpm;
    this.shiftCool -= TICK;
    if (this.shiftCool > 0 || d.shifting || b.airborne || b.wheels[1].rho > 2) return;
    const up = 4300 + this.rider.throttle * (d.spec.redline - 5000);
    if (d.gear > 0 && d.engagement > 0.95 && rpm > up && d.shift(1, b.wheels[1].omega)) this.shiftCool = 0.5;
    else if (d.gear > 1 && rpm < 2700 + this.rider.throttle * 1300 && d.shift(-1, b.wheels[1].omega)) this.shiftCool = 0.4;
  }

  private render(dt: number, riding: boolean) {
    const b = this.bike, p = this.shown.lerp(this.prev, this.curr, riding ? this.acc / TICK : 1);
    this.bikeModel.update(p, this.rider.frontBrake + this.rider.rearBrake > 0.05);
    this.riderModel.headVisible = !(this.rig.now.first && !this.editor.active);
    this.riderModel.update(p, this.bikeModel, { attached: b.rider.attached, feet: b.brain.out.feet, push: b.brain.out.push, steer: b.steer, dt: riding ? dt * this.timeScale : 0 });
    if (riding) this.effects.update(b, dt * this.timeScale, this.renderer.domElement.height);
    if (this.editor.active) this.editor.update(dt); else this.rig.update(b, p, dt);
    this.scenery?.follow(this.editor.active ? b.pos : p.pos, this.camera.position, dt);
    const slid = this.endless?.at ?? 0, eye = _e.copy(this.camera.position); eye.x -= slid; // the endless road moves its plants along
    if (this.forest) { this.forest.group.position.x = slid; this.forest.update(eye); } if (this.grass) { this.grass.group.position.x = slid; this.grass.update(eye, dt); }
    this.ground?.update(this.camera.position); this.place?.update(b.pos.x, b.pos.z, this.camera.position, dt);
    if (this.endless && (this.whereTimer -= dt) < 0) {
      this.whereTimer = 0.4;
      const d = Math.abs(b.pos.x) / 1000;
      this.hud.setWhere(`${ROAD_NAME}, ${this.hud.metric ? `${d.toFixed(1)} km` : `${(d * 0.6214).toFixed(1)} mi`}`);
    }
    this.water?.update(dt);
    if (this.mountain && (this.whereTimer -= dt) < 0) {
      this.whereTimer = 0.4;
      const e = b.pos.y - LAKE;
      this.hud.setWhere(`${this.mountain.where(b.pos.x, b.pos.z) ?? 'Off road'}, ${this.hud.metric ? `${e.toFixed(0)} m` : `${(e * 3.281).toFixed(0)} ft`}`);
    }
    if (this.place && (this.whereTimer -= dt) < 0) {
      this.whereTimer = 0.4;
      const e = this.place.base + b.pos.y, road = this.place.roadAt(b.pos.x, b.pos.z)?.name ?? 'Off road';
      this.hud.setWhere(`${road}, ${this.hud.metric ? `${e.toFixed(0)} m` : `${(e * 3.281).toFixed(0)} ft`}`);
    }
    if (this.mountain && (this.hearTimer -= dt) < 0) {
      this.hearTimer = 0.1;
      const f = _f.set(0, 0, -1).applyQuaternion(this.camera.quaternion), l = Math.hypot(f.x, f.z) || 1;
      this.around = listen(this.mountain.streams, SHORE, PEAK.rise, b.pos.x, b.pos.y, b.pos.z, -f.z / l, f.x / l);
    }
    this.audio.update(b, !riding, this.around, GFX.on ? WEATHER.now.rain : 0, GFX.on ? WEATHER.now.wind : 0);
    if (!this.hud.el.hidden) { this.hud.update(b, this.rider, this.fps); this.map.update(b, dt); }
    this.bigMap.draw();
    this.graphics.render(this.camera, dt);
  }

  private resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    void this.canvas;
  }
}
const _f = new THREE.Vector3(), _e = new THREE.Vector3();
