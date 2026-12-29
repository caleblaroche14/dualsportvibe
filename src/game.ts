import * as THREE from 'three';
import { PHONE } from './phone';
import { FULL_VIEW, GFX, HAZE, LOOKS, lookNow, saveGraphics, saveSight, setLook, SIGHT } from './graphics/settings';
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
import { HillBuilder } from './editor/hillBuilder';
import { clearSaved, MOUNTAIN, WILD_MOUNTAIN, loadSavedPlace, loadTerrain, savePlace, saveTerrain } from './editor/storage';
import { Input, type Action } from './input/input';
import { Motorcycle } from './physics/motorcycle';
import { BIKES } from './physics/specs';
import type { Obstacle } from './physics/world';
import { dressed } from './render/models';
import { Garage } from './ui/garage';
import { GARAGE, loadGarage, painted } from './garage/setup';
import { CameraRig } from './render/cameras';
import { Effects } from './render/effects';
import { Pose } from './render/pose';
import { Frame } from './roads/geo';
import type { PlaceRequest } from './roads/place';
import { RoadMesh } from './roads/roadMesh';
import { Hud } from './ui/hud';
import { Menu, type Start } from './ui/menu';
import { daily, serve } from './race/daily';
import { loadTrees, TREES } from './graphics/v4/trees';
import { buildTuning } from './ui/tuning';
import { buildDemo, scatter, type Plant } from './world/demoTrack';
import { buildEndless, REPEAT, ROAD_NAME } from './world/endlessRoad';
import { Grass } from './world/grass';
import { Straight, ThereAndBack } from './traffic/route';
import { Traffic, type Target } from './traffic/traffic';
import { TrafficView } from './traffic/view';
import { TRAFFIC } from './ui/prefs';
import { planCourse, reversed, type Course } from './race/course';
import { clock, enter, loadOwn, RaceHud, readBoard, saveOwn, today, type Board } from './race/board';
import { RaceRun } from './race/run';
import { CourseView } from './race/view';
import { Group, pack, readLink, sameWhere, type Where } from './net/group';
import { cssOf, Riders } from './render/riders';
import { laneFinder } from './world/lanes';
import { buildHill, FOOT, planHill } from './world/hillclimb';
import { decode, designOf, encode, planOf, type Design } from './world/hillDesign';
import { buildMountain, LAKE, PEAK, SHORE, type Mountain } from './world/mountain';
import { Pages, type Edit } from './world/pages';
import { pickTime, TIME, TIMES } from './graphics/time';
import { Music } from './audio/music';
import { Headlight } from './render/headlight';
import { press as pressGhost, readGhost, type Ghost } from './replay/ghost';
import { HAUNT, keepGhost, myGhost, parcels } from './replay/ghosts';
import { GhostView } from './replay/ghostView';
import { Replay } from './replay/replay';
import { Tape, type Shot } from './replay/tape';
import { STYLE, TrickHud } from './tricks/hud';
import { Tricks } from './tricks/tricks';
import type { Peer } from './net/group';
import { Crowd } from './net/crowd';
import { apart } from './net/rooms';
import { Scenery, SUN } from './world/scenery';
import { Terrain } from './world/terrain';
import { TerrainMesh } from './world/terrainMesh';
import { Forest, KIND, TreeSet } from './world/trees';
import { LANDS } from './world/rough';
import { Life } from './world/life/life';
import { loadLife } from './world/life/load';
import { stoneMaterial, stoneMesh } from './world/stones';
import { Puddles } from './world/puddles';
import { Water } from './world/water';

const TICK = 1 / 120;
/** Riding this far from where a real place was loaded starts a fresh map there (m), to keep numbers precise. */
const TOO_FAR = 40000;

/** Owns the loop and wires the systems together. Physics knows nothing about any of this. */
const newSeed = () => 1 + Math.floor(Math.random() * 999999);

export class Game {
  readonly terrain = new Terrain();
  bike!: Motorcycle;
  timeScale = 1;
  private bikeIndex = 0;
  private autoShift = false;
  /** V3, the main physics: easy steering on the raw bike. Or V1, real and close to impossible. */
  private mode: Mode = savedMode();
  private map = new MiniMap(this.terrain);
  private bigMap = new BigMap(this.terrain, () => this.input.release());
  /** What the rider is doing, in whichever mode is on. */
  private get rider() { return this.input.rider; }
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
  private water?: Water; private puddles?: Puddles;
  private forest?: Forest;
  private grass?: Grass;
  private around?: Ambience;
  private hearTimer = 0;
  private traffic?: Traffic; private cars?: TrafficView;
  private targets: Target[] = [{ x: 0, z: 0, vx: 0, vz: 0, r: 0.4 }];
  /** Friends riding along, and drawing them. */
  private group = new Group({
    floor: (x, z) => (this.place && !this.place.has(x, z, 0) ? undefined : this.terrain.heightAt(x, z)),
    changed: () => this.company(), said: (s) => this.hud.toast(s, 2600),
    follow: (w) => void this.goTo(w).then((ok) => { if (ok && this.menu.home) this.showMenu(false); }), joined: (host, lead) => void this.joined(host, lead),
    other: (m) => {
      if (m.t === 'ghost') { const g = readGhost(m.ghost); if (g) { this.dayGhost = g; if (HAUNT.who === 'day') void this.haunt(); } return; }
      if (m.t === 'ghostnew') { if (HAUNT.who === 'day' && this.race?.course.id === m.course) this.group.tell({ t: 'ghostfor', course: m.course }); return; }
      if (m.t === 'ghostgone') { if (this.dayGhost?.course === m.course) { this.dayGhost = undefined; void this.haunt(); } return; }
      if (m.t === 'hi' || m.t === 'daily') { if (m.t === 'hi') this.news = { version: String(m.version ?? ''), welcome: String(m.welcome ?? '').slice(0, 140) }; serve(m.daily); this.menu.today(this.myName); if (m.t === 'daily' && !this.menu.open) this.hud.toast("There's a new daily challenge", 5000); if (m.t === 'daily') this.group.tell({ t: 'board', course: daily().course }); return; }
      if (m.t === 'say') return this.hud.toast(String(m.text).slice(0, 140), 9000);
      const b = m.t === 'board' && readBoard(m.board); if (b && this.race?.course.id === b.course) this.post(b); if (b && b.course === daily().course) this.menu.today(this.myName, b);
    },
  });
  private riders = new Riders();
  /** They can be run into on the test track. */
  private crowd = new Crowd();
  /** The course being raced: Summit Drop on the mountain, or whichever hill this is. */
  private race?: { course: Course; run: RaceRun; view: CourseView; board: Board; near: boolean; until: number };
  private raceHud = new RaceHud();
  /** The last few minutes of riding, and watching them back. */
  private tape = new Tape(); private replay: Replay;
  /** Where the latest timed run is on the tape: when it began, and when it finished. */
  private runFrom = 0; private runTo = -1e9;
  private ghost = new GhostView(); private dayGhost?: Ghost; private asked = 0; private staleGhost = false;
  private tricks = new Tricks(); private trickHud = new TrickHud();
  private music = new Music(); private light = new Headlight();
  /** The replayed bike, for its engine to be heard as another rider's would be. */
  private echo = { pose: new Pose(), now: undefined as Shot['now'] | undefined };
  /** The tuning panel has been opened, so times are no longer comparable. */
  private tuned = false;
  /** The ground has been sculpted by hand, so it isn't what friends have. */
  private edited = false;
  private loading = false;
  private whereTimer = 0;
  private besideAt = ''; private news = { version: '', welcome: '' };
  private effects = new Effects(this.terrain);
  private rig = new CameraRig(this.camera, this.terrain);
  private bikeModel!: ReturnType<typeof dressed>['bike'];
  private riderModel!: ReturnType<typeof dressed>['rider'];
  private garage: Garage;
  /** How the bike stands while it's being worked on. */
  private stand = new Pose();
  private prev = new Pose();
  private curr = new Pose();
  private shown = new Pose();
  private input = new Input((a) => this.action(a));
  private hud = new Hud();
  private audio = new BikeAudio();
  /** The real place ridden last time, offered again at the start. */
  private lastPlace?: Awaited<ReturnType<typeof loadSavedPlace>>;
  private menu: Menu;
  private editor: Editor; private builder: HillBuilder;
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
    this.graphics.ground = (x, z) => this.terrain.heightAt(x, z); this.graphics.thunder = (away, way) => this.audio.thunder(away, way);
    this.menu = new Menu({
      bike: (i) => this.setBike(i),
      go: () => { this.sound(); this.showMenu(false); },
      own: (d) => { this.downhill = false; void this.rideOwn(d); },
      place: (p) => void this.rideAt(p),
      again: () => { if (this.lastPlace) void this.rideAt(this.lastPlace.req, this.lastPlace.edits); },
      start: (k) => void this.begin(k), restart: () => { this.showMenu(false); if (this.race && (this.mountain?.hill || this.racing)) this.backToRoad(); else this.restart(); },
      daily: () => { this.menu.today(this.myName); if (this.group.connected) this.group.tell({ t: 'board', course: daily().course }); }, options: this.options(),
      mode: (m) => this.setMode(m),
      look: () => this.relook(), sight: () => this.resight(),
      land: () => { if (this.place) void this.travel(this.place.req, this.place.changes()); else if (this.mountain) void this.climb(this.mountain.hill ? this.mountain.hill.plan.design ?? this.mountain.hill.plan.seed : undefined); },
      garage: () => this.toggleGarage(true),
      lobby: (k) => void this.lobby(k), meet: (id) => void this.meet(id), online: (name) => { localStorage.setItem('online', '1'); if (name) localStorage.setItem('name', name); if (this.group.on) this.group.leave(); void this.online(); },
      join: (l, name) => this.join(l, name), leave: () => this.part(), visit: (id) => this.visit(id),
      listen: (on) => this.audio.listenOn(on),
      haunt: () => { if (HAUNT.who === 'day' && this.sharing && this.race) this.group.tell({ t: 'ghostfor', course: this.race.course.id }); void this.haunt(); }, music: this.music, say: (t) => this.hud.toast(t, 3000),
      traffic: () => this.traffic?.fill(TRAFFIC.level, this.bike.pos.x, this.bike.pos.z),
    });
    this.music.started = (t) => this.hud.toast(`Playing ${t.name}`, 2600); void this.music.load();
    this.replay = new Replay(this.tape, this.camera, this.terrain, { traffic: () => this.traffic, closed: () => { this.rig.view = this.wasView; this.rig.snap(); this.input.release(); this.last = performance.now(); } });
    loadGarage();
    this.garage = new Garage({ bike: () => this.bikeIndex, pick: (i) => this.setBike(i), changed: () => this.outfit(), closed: () => { this.rig.snap(); this.last = performance.now(); } });
    canvas.addEventListener('wheel', (e) => { if (this.garage.open) { e.preventDefault(); this.garage.zoom(e.deltaY); } }, { passive: false });
    this.editor = new Editor(this.terrain, this.camera, canvas, this.input, {
      rideHere: (x, z, yaw) => { this.bike.place(x, z, yaw); this.toggleEditor(); },
      reset: () => void this.startOver(),
      save: () => (this.place ? savePlace({ req: this.place.req, edits: this.place.changes() }) : this.mountain?.hill ? Promise.resolve() : saveTerrain(this.terrain, this.mountain ? (LANDS.version > 1 ? WILD_MOUNTAIN : MOUNTAIN) : 'current')),
      edited: () => { if (!this.edited) { this.edited = true; if (this.group.open) { this.announce(); this.hud.toast('This ground is now only yours, so the others are gone until you go back to the shared track', 5000); } } this.scenery?.settle(); this.forest?.settle(); this.grass?.reset(); this.roads?.build(); this.map.use(); this.bigMap.use(); this.place?.settle(this.camera.position.x, this.camera.position.z); this.effects.clearTracks(); },
      toast: (s) => this.hud.toast(s),
    });
    this.builder = new HillBuilder(this.camera, canvas, this.input, {
      ride: (d, from) => void this.rideOwn(d, from), close: () => this.closeBuilder(true), saved: () => this.menu.hills(), toast: (s) => this.hud.toast(s), metric: () => this.hud.metric,
    });
    let at = [0, 0], finger = -1;
    const drag = (e: PointerEvent) => {
      if (!this.rig.dragging) return;
      const dx = PHONE ? e.clientX - at[0] : e.movementX, dy = PHONE ? e.clientY - at[1] : e.movementY; // phones don't all report movement
      if (PHONE && e.pointerId !== finger) return;
      at = [e.clientX, e.clientY];
      if (this.garage.open) return this.garage.drag(dx, dy);
      if (this.replay.open) this.replay.drag(dx, dy);
      this.rig.yaw -= dx * 0.005;
      this.rig.pitch = Math.max(-0.4, Math.min(1.3, this.rig.pitch + dy * 0.004));
    };
    canvas.addEventListener('pointerdown', (e) => { if (this.editor.active || this.builder.open || (PHONE && this.rig.dragging)) return; this.rig.dragging = true; at = [e.clientX, e.clientY]; finger = e.pointerId; });
    for (const n of ['pointerup', 'pointercancel'] as const) addEventListener(n, (e) => { if (!PHONE || e.pointerId === finger) this.rig.dragging = false; });
    addEventListener('pointermove', drag);
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.audio.update(this.bike, true); });
  }

  /** Settings that are also on keys. Kept for next time. */
  private options() {
    const g = this;
    return {
      get auto() { return g.autoShift; }, set auto(v) { g.autoShift = v; localStorage.setItem('auto', `${+v}`); g.applyAutoShift(); },
      get metric() { return g.hud.metric; }, set metric(v) { g.hud.metric = v; localStorage.setItem('metric', `${+v}`); },
      get sound() { return !g.audio.muted; }, set sound(v) { if (v === g.audio.muted) g.audio.toggleMute(); g.music.mute(!v); localStorage.setItem('mute', `${+!v}`); },
      get view() { return g.rig.view; }, set view(v) { g.rig.pick(v); g.showView(); },
    };
  }
  private set = this.options();

  async init() {
    this.autoShift = localStorage.getItem('auto') === '1'; this.hud.metric = localStorage.getItem('metric') === '1'; this.audio.muted = localStorage.getItem('mute') === '1'; this.music.mute(this.audio.muted); this.tricks.best = Number(localStorage.getItem('best-combo')) || 0;
    this.scene.add(this.effects.group, this.riders.group, this.ghost.group, this.light.group);
    this.editor.addTo(this.scene);
    this.lastPlace = await loadSavedPlace();
    if (GFX.next) { // on a slow connection, start with the older trees and swap these in when they arrive
      let late = false; const trees = loadLife().then(loadTrees).then(() => { if (late) this.relook(); }, () => {});
      await Promise.race([trees, new Promise((r) => setTimeout(r, 1500))]); late = !TREES.ready;
    }
    this.graphics.apply(); this.camera.far = Math.max(5600, SIGHT.view * 1.02);
    await this.useDemo(); // something to look at behind the question
    this.setBike(0);
    this.menu.markMode(this.mode);
    const press = (id: string, a: Action) => { const el = document.getElementById(id)!; el.onclick = () => { el.blur(); this.action(a); }; }; // blur, so Space stays a brake
    press('hud-road', 'remount'); press('hud-menu', 'menu'); press('hud-race', 'race'); press('hud-hill', 'newHill'); press('hud-flip', 'flip'); press('minimap', 'map'); press('hud-camera', 'camera'); press('hud-replay', 'replay'); this.showView();
    if (PHONE) touchControls(this.input, (a) => this.action(a));
    this.resize();
    this.showMenu(true); this.menu.last(this.lastPlace?.req); this.invited(); this.wait(); if (!readLink(location.href)) void this.online();
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  // ------------------------------------------------------------------ worlds
  /** Put scenery on whatever ground `terrain` now holds. */
  private dress(plants: Plant[], view: number, flat = false, clear?: number) {
    this.ground?.dispose(); this.scenery?.dispose(); this.roads?.dispose(); this.ground = this.roads = undefined;
    this.race?.view.dispose(); this.race = undefined; this.raceHud.show(false); this.ghost.clear();
    for (const [m] of this.heaps) m.dispose(); if (this.heaps.length) (this.heaps[0][0].material as THREE.Material).dispose(); this.heaps = []; this.stones?.removeFromParent(); this.stones = undefined; this.water?.dispose(); this.puddles?.dispose(); this.puddles = undefined; this.forest?.dispose(); this.grass?.dispose(); this.water = this.forest = this.grass = this.around = undefined;
    this.plants = plants; this.clear = clear ?? 0.26; this.full = view; view = this.reach();
    this.ground = new TerrainMesh(this.terrain, flat, view);
    this.scenery = new Scenery(this.scene, this.terrain, plants, view, clear);
    this.scene.add(this.ground.group);
    this.effects.clearTracks();
    this.editor.forget();
  }

  /** How far this world is drawn at full view distance, and where its haze starts. */
  private full = 420; private clear = 0.26;
  private reach() { return this.full >= FULL_VIEW ? SIGHT.view : Math.min(this.full, SIGHT.view); }
  /** After the view distance changes. */
  private resight() {
    const v = this.reach(), fog = this.scene.fog as THREE.Fog; saveSight();
    fog.near = v * this.clear; fog.far = v; HAZE.set(fog.near, v); this.camera.far = Math.max(5600, v * 1.02); this.camera.updateProjectionMatrix();
    if (this.ground) this.ground.see = v; if (this.forest) this.forest.see = v; this.place?.see(v);
    this.forest?.look(); this.place?.look(); if (this.mountain) this.grass = this.grass?.again(); this.grow();
  }

  /** Returns true if the player's own edits were restored. */
  private async useDemo(shared = this.group.led) {
    const t = this.terrain;
    this.leave(); this.endless = this.mountain = undefined;
    t.reset(768, 0.5);
    const { line, start } = buildDemo(t), { plants, trunks } = scatter(t, line);
    this.demoLine = line;
    const restored = this.edited = !shared && await loadTerrain(t);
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
    this.dress([], FULL_VIEW, true, 0.1);
    this.ground!.dispose(); this.ground = undefined; // the pages bring their own
    p.onSlide = () => this.editor.forget();
    p.enter(this.scene, SIGHT.view);
    this.start = p.start;
    this.arrive();
  }
  private life?: Life;
  /** Animals, undergrowth and fallen logs for whatever world is now loaded. */
  private enliven() {
    this.life?.dispose(); const p = this.place, m = this.mountain, t = this.terrain;
    this.life = new Life({ terrain: t, has: (x, z) => (p ? p.has(x, z, 2) : !!this.endless || t.inside(x, z) > 0), trees: (x, z) => (p ? p.treesAt(x, z) : m?.trees.density(x, z) ?? 0), cover: (x, z, y, c) => { const g = p?.['grass'] ?? this.grass; if (g) g['cover'](x, z, y, c); else c.grass = c.tall = c.fern = c.flower = 0; } }, !!p || !!this.endless);
    this.scene.add(this.life.group);
  }
  /** Give the mini map whatever world is now loaded. */
  private chart() {
    const p = this.place, m = this.mountain, t = this.terrain;
    const strip = (pts: { x: number; z: number }[], half: number, surface: number) => ({ line: Float32Array.from(pts.flatMap((q) => [q.x, q.z])), half, surface });
    const roads = m ? [strip([...m.line], m.hill ? 5 : 2, 1), ...(this.race && !m.hill ? [strip(this.race.course.line, 3.4, 1)] : []), ...(m.road ? [m.road] : [])] : [];
    const riders = () => [...this.group.nearby()].filter((q) => q.now).map((q) => ({ x: q.pose.pos.x, z: q.pose.pos.z, name: q.name, colour: cssOf(q.id) }));
    const w: MapWorld = p ? { grows: true, has: (x, z) => p.has(x, z), trees: (x, z) => p.treesAt(x, z), roads: () => p.roads(), walls: () => p.walls(), riders }
      : { grows: false, has: (x, z) => !!this.endless || t.inside(x, z) > 0, trees: (x, z) => m?.trees.density(x, z) ?? 0, roads: () => roads, walls: () => [], cars: () => this.traffic?.movers ?? [], riders };
    this.map.use(w); this.bigMap.use(w, p?.req);
  }
  private leave() { this.place?.dispose(); this.place = undefined; }

  private async useMountain() {
    this.leave(); this.endless = undefined;
    const m = this.mountain = buildMountain(this.terrain, 5, LANDS.version > 1);
    const course = planCourse(this.terrain); // before any edits, so it's the same for everyone
    this.edited = !this.group.led && await loadTerrain(this.terrain, LANDS.version > 1 ? WILD_MOUNTAIN : MOUNTAIN);
    course.carve(this.terrain); m.trees.remove((x, z) => course.near(x, z, 5)); this.terrain.findObstacles = m.trees.finder(); m.plants = m.plants.filter((p) => !course.near(p.x, p.z, 3 + p.scale));
    this.start = m.start;
    const runs: number[][] = [[]]; // the dirt parts of the trail
    for (const p of m.line) if (p.paved) { if (runs[runs.length - 1].length) runs.push([]); } else runs[runs.length - 1].push(p.x, p.z);
    this.terrain.lane = laneFinder([...runs.map((line) => ({ line, half: 1.6, surface: 1 })), { line: course.line.flatMap((p) => [p.x, p.z]), half: 3.4, surface: 1 }]);
    this.dress(m.plants, FULL_VIEW, false, 0.08); this.scenery!.keep = true; // thin haze from close up, but you can see right across the valley
    this.roads = new RoadMesh([m.road], this.terrain, true);
    this.water = new Water(m.streams, this.scene.fog as THREE.Fog, SUN);
    if (m.pools) { this.terrain.mire.add('mountain', m.pools); this.puddles = new Puddles(this.terrain.mire, this.scene.fog as THREE.Fog); const wet = this.puddles.mesh(m.pools); if (wet) this.water.group.add(wet); }
    if (m.stones) this.scene.add((this.stones = this.pebbles(m.stones)));
    this.forest = new Forest(m.trees, this.terrain, SIGHT.view);
    this.grass = new Grass(this.terrain, m.cover);
    this.scene.add(this.roads.group, this.water.group, this.forest.group, this.grass.group);
    this.race = { course, run: new RaceRun(course), view: new CourseView(course, (x, z) => this.terrain.heightAt(x, z)), board: loadOwn(course.id), near: false, until: 0 }; this.scene.add(this.race.view.group); this.newGhost();
    this.ground!.update(new THREE.Vector3(m.start.x, 0, m.start.z), true);
    this.arrive();
  }
  /** Stones in heaps of 64 m, so only the ones in view are drawn. */
  private pebbles(list: Float32Array) {
    const g = new THREE.Group(), at = new Map<string, number[]>(), mat = stoneMaterial(); for (let i = 0; i < list.length; i += 4) { const k = `${Math.floor(list[i] / 64)},${Math.floor(list[i + 1] / 64)}`, l = at.get(k); if (l) l.push(...list.subarray(i, i + 4)); else at.set(k, [...list.subarray(i, i + 4)]); }
    for (const l of at.values()) { const m = stoneMesh(Float32Array.from(l), (x, z) => this.terrain.heightAt(x, z), mat), s = m.boundingSphere!; g.add(m); this.heaps.push([m, s.center.x, s.center.z]); }
    return g;
  }
  private heaps: [THREE.InstancedMesh, number, number][] = []; private stones?: THREE.Group;
  /** The loading screen, or with nothing to say, take it away. */
  private wait(title?: string, text = '') { const e = document.getElementById('loading')!; e.hidden = !title; if (title) { e.querySelector('strong')!.textContent = title; e.querySelector('span')!.textContent = text; } }
  /** Hills are ridden from the top down instead of up. Stays that way for the next one. */
  private downhill = false;
  /** Swap ends of the hill being ridden. */
  private async flipHill() {
    const h = this.mountain?.hill; if (!h || this.loading) return;
    this.downhill = !this.downhill; const d = h.plan.design;
    if (d?.sections.some((s) => s.jump)) return this.climb(d); // its jumps are shaped for the way they are ridden
    this.hillRace(); this.restart(); this.hillWay(); this.hud.toast(this.hillSays(), 4000);
  }
  /** Gates, arches and times for whichever way it is ridden. */
  private hillRace() {
    const m = this.mountain!, d = daily(), way = this.downhill ? reversed(m.hill!.course) : m.hill!.course; this.race?.view.dispose();
    const course = d.kind === 'hill' && m.hill!.plan.seed === d.seed && !m.hill!.plan.design && this.downhill === d.down ? { ...way, id: d.course } : way; // today's hill has its own times
    this.race = { course, run: new RaceRun(course), view: new CourseView(course, (x, z) => this.terrain.heightAt(x, z)), board: loadOwn(course.id), near: false, until: 0 };
    this.scene.add(this.race.view.group); this.start = course.start; this.newGhost();
  }
  private hillWay() { const b = document.getElementById('hud-flip')!; b.hidden = !this.mountain?.hill; document.getElementById('hud-road')!.firstChild!.textContent = this.mountain?.hill ? 'Restart run ' : 'Back to road '; b.querySelector('span')!.textContent = this.downhill ? 'Ride up' : 'Ride down'; }
  private hillSays() { const p = this.mountain!.hill!.plan; return `${p.name}: ${this.hud.metric ? `${p.rise.toFixed(0)} m` : `${(p.rise * 3.281).toFixed(0)} ft`} ${this.downhill ? 'down' : 'to climb'}`; }
  /** A random hill. The same seed is always the same hill. */
  private useHill(seed: number | Design) {
    this.leave(); this.endless = undefined; this.edited = false;
    const m = this.mountain = buildHill(this.terrain, typeof seed === 'number' ? seed : planOf(seed, this.downhill)), { pools, pond } = m.hill, far = 2600;
    this.terrain.lane = laneFinder(m.line.slice(0, -1).map((p, i) => ({ line: [p.x, p.z, m.line[i + 1].x, m.line[i + 1].z], half: p.half, surface: 1 })));
    this.dress(m.plants, far, false, 0.12);
    this.terrain.mire.add('hill', pools); const fog = this.scene.fog as THREE.Fog; this.puddles = new Puddles(this.terrain.mire, fog);
    this.water = new Water(m.streams, fog, SUN, pond); const holes = this.puddles.mesh(pools); if (holes) this.water.group.add(holes);
    this.water.group.add(stoneMesh(m.hill.stones, (x, z) => this.terrain.heightAt(x, z)));
    this.forest = new Forest(m.trees, this.terrain, this.reach());
    this.grass = new Grass(this.terrain, m.cover);
    this.hillRace(); this.scene.add(this.water.group, this.forest.group, this.grass.group);
    this.ground!.update(new THREE.Vector3(this.start.x, 0, this.start.z), true);
    this.arrive();
  }
  /** Times are shared with the ride for the daily challenge and Summit Drop. Other hills keep their own. */
  private get sharing() { return this.group.connected && !this.edited && (!this.mountain?.hill || this.race?.course.id === daily().course); }
  /** Go to the mountain from the menu. It takes a couple of seconds to build, so say so first. */
  private async climb(seed?: number | Design) {
    if (this.loading) return;
    this.loading = true;
    if (seed === undefined) this.wait('The mountain', 'Raising the summit, planting the forest'); else this.wait(typeof seed === 'number' ? planHill(seed).name : seed.name, 'Cutting the trail');
    await new Promise((r) => setTimeout(r, 60));
    try { if (seed === undefined) await this.useMountain(); else this.useHill(seed); } finally { this.loading = false; this.wait(); this.last = performance.now(); this.hud.toast(this.mountain?.hill ? this.hillSays() : 'Mountain trail', 4000); }
  }
  /** Ride a hill someone built, from the foot or from partway up. */
  private async rideOwn(d: Design, from?: number) {
    if (this.loading) return;
    this.sound();
    if (this.builder.open) this.closeBuilder(false);
    this.showMenu(false); await this.climb(d); const p = this.mountain?.hill?.plan;
    if (from && p) { const u = from + 3, x = p.middle(u) + p.best(u), dx = p.middle(u + 1) + p.best(u + 1) - x; this.bike.place(x, FOOT - u, this.downhill ? Math.atan2(-1, -dx) : Math.atan2(1, dx)); this.settle(); }
  }
  /** Shape a hill: the one being ridden, or whatever was being built last. */
  private openBuilder(d?: Design) {
    if (this.loading || this.builder.open) return;
    if (this.editor.active) this.toggleEditor();
    this.fromMenu = this.menu.open; const home = this.menu.home; this.showMenu(false); this.wasHome = home; this.hud.el.hidden = true; this.input.release(); this.builder.show(d);
  }
  private fromMenu = false; private wasHome = false;
  private closeBuilder(back: boolean) { this.builder.hide(); HAZE.set((this.scene.fog as THREE.Fog).near, (this.scene.fog as THREE.Fog).far); this.last = performance.now(); this.input.release(); if (back) { this.menu.home = this.wasHome; this.showMenu(this.fromMenu); } }
  /** The hill being ridden, as something to change. */
  private thisHill() { const p = this.mountain?.hill?.plan; return p && (p.design ?? designOf(p.seed)); }
  /** Set the bike down on the nearest bit of road or track, facing roughly the way it was going. */
  private backToRoad(why = 'Back on the road') {
    const b = this.bike, at = b.crashed ? b.rider.pos : b.pos, f = _f.set(1, 0, 0).applyQuaternion(b.quat);
    const go = b.vel.length() > 3 && !b.crashed ? b.vel : f;
    if (this.mountain?.hill && this.race) { this.race.run.reset(); this.restart(); return this.hud.toast(why === 'Back on the road' ? 'Back to the start' : why); } // hill runs are all or nothing
    if (this.racing) { this.raceLine(); return this.hud.toast(why === 'Back on the road' ? 'Back to the start' : why); } // so is Summit Drop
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
    } else if (this.mountain) { for (const p of this.mountain.line) near(p.x, p.z, p.tx, p.tz, p.paved ? p.half / 2 : 0); for (const p of this.race?.course.line ?? []) near(p.x, p.z, p.tx, p.tz, 0); }
    else for (const p of this.demoLine ?? []) near(p.x, p.z, p.tx, p.tz, 0);
    if (best === Infinity) return this.restart();
    if (tx * go.x + tz * go.z < 0 && (this.endless || this.place || this.mountain)) { tx = -tx; tz = -tz; } // the demo track is one-way
    b.place(x - tz * lane, z + tx * lane, Math.atan2(-tz, tx)); this.settle(); this.hud.toast(why); this.sayDamage();
  }

  private useEndless() {
    this.leave(); this.mountain = undefined; this.edited = false;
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
  private keepUp(at = this.bike.pos.x) {
    const e = this.endless, x = Math.round(at / REPEAT) * REPEAT;
    if (!e || x === e.at) return;
    e.at = x;
    this.ground!.group.position.x = this.roads!.group.position.x = x;
    this.scenery!.slide(x);
    this.terrain.setObstacles(e.trunks.map((o) => ({ ...o, x: o.x + x })));
  }

  /** Riders here can hit each other. */
  private get bumping() { return this.group.open && this.group.collide && !this.edited && this.where.kind === 'demo'; }
  /** Put cars on the roads that have them. */
  private drive() {
    this.cars?.dispose(); this.cars = this.traffic = this.terrain.traffic = undefined;
    if (this.bumping) this.terrain.traffic = this.crowd; this.crowd.clear();
    if (this.group.led || this.beside.size) return; // everyone would see different cars
    const e = this.endless, m = this.mountain, few = PHONE ? 0.6 : 1, floor = (x: number, z: number) => this.terrain.heightAt(x, z);
    if (e) this.traffic = new Traffic([new Straight(1, 4), new Straight(-1, 4)], 25, 16 * few, () => 0);
    else if (m?.road) { const way = new ThereAndBack(m.road.line, m.road.half); this.traffic = new Traffic([way], 16.5, Math.min(38, way.length / 130) * few, floor); }
    if (!this.traffic) return;
    this.traffic.fill(TRAFFIC.level, this.start.x, this.start.z); this.terrain.traffic = this.traffic;
    this.cars = new TrafficView(this.traffic, e ? () => 0 : floor); this.scene.add(this.cars.group);
  }
  /** The bike, and the rider too once they've parted. */
  private inTheWay() {
    const b = this.bike, t = this.targets, set = (i: number, p: THREE.Vector3, v: THREE.Vector3, r: number) => { const o = (t[i] ??= { x: 0, z: 0, vx: 0, vz: 0, r }); o.x = p.x; o.z = p.z; o.vx = v.x; o.vz = v.z; o.r = r; };
    set(0, b.pos, b.vel, b.crashed ? 0.8 : 0.4);
    if (b.crashed) set(1, b.rider.pos, b.rider.vel, 0.8); else t.length = 1;
    return t;
  }

  private arrive() {
    this.enliven();
    this.tape.clear(); this.runTo = -1e9;
    this.grow(); this.drive();
    this.chart();
    const kind = this.place ? 'place' : this.endless ? 'endless' : this.mountain?.hill ? 'hill' : this.mountain ? 'mountain' : 'demo';
    this.menu.markWorld(kind === 'hill' ? (this.mountain!.hill!.plan.design ? 'build' : this.downhill ? 'down' : 'hill') : kind, this.place?.req.name ?? { hill: this.mountain?.hill?.plan.name ?? '', mountain: 'Mountain trail', endless: 'Endless road', demo: 'Demo track', place: '' }[kind], kind === 'hill' ? 'Restart run' : 'Back to start'); document.getElementById('hud-race')!.hidden = !this.mountain || !!this.mountain.hill; { const b = document.getElementById('hud-hill')!, p = this.mountain?.hill?.plan; b.hidden = !p; b.querySelector('span')!.textContent = p?.design ? 'Edit hill' : 'New hill'; this.hillWay(); }
    document.getElementById('credit')!.hidden = !this.place;
    if (this.bike) { this.restart(); this.hud.setWhere(''); }
    this.announce(); if (this.edited && this.group.open && !this.menu.home) this.hud.toast("You've reshaped the ground here, so you're riding alone. Ride together has the shared track", 6000);
  }

  // -------------------------------------------------------- riding together
  /** Tell the others where we are. On an open server, not before we've set off, nor on ground only we have. */
  private announce() { this.group.here(this.group.open && (this.edited || this.menu.home) ? undefined : this.where); this.company(); }
  /** If this page came from an always-on server, go online, unless asked not to. */
  private async online() {
    if (this.group.on) return;
    const r = await fetch('/about', { signal: AbortSignal.timeout(6000) }).then((q) => q.json()).catch(() => undefined); if (r?.game !== 'dual sport' || !r.open) return;
    this.served = true; if (localStorage.getItem('online') === '0' || this.group.on) return this.company();
    if (!localStorage.getItem('name')) localStorage.setItem('name', `Rider ${100 + Math.floor(Math.random() * 900)}`);
    this.group.play(location.origin, this.myName);
  }
  /** This page came from an always-on server. */
  private served = false;
  /** Who we could see from here, for saying who comes and goes. */
  private beside = new Map<number, string>();
  /** To one of the shared places. */
  private async lobby(k: 'demo' | 'daily') {
    if (this.loading) return; if (k === 'daily') return this.begin('daily');
    this.sound(); this.showMenu(false);
    if (!this.edited && this.where.kind === 'demo') this.restart(); else await this.useDemo(true);
  }
  /** To wherever someone is. */
  private async meet(id: number) {
    const p = this.group.peers.get(id), w = p?.where; if (!p || !w || this.loading) return this.hud.toast('They have gone');
    this.sound(); if (this.group.beside(p) && p.now) return this.visit(id);
    if (w.kind === 'place') return this.rideAt({ ...w.req!, ...(p.spot ?? {}), size: 4096 });
    this.showMenu(false); if (w.kind === 'demo') return this.lobby('demo'); await this.goTo(w);
  }
  private get where(): Where { return this.place ? { kind: 'place', req: this.place.req } : this.mountain?.hill ? this.mountain.hill.plan.design ? { kind: 'hill', code: encode(this.mountain.hill.plan.design) } : { kind: 'hill', seed: this.mountain.hill.plan.seed } : { kind: this.endless ? 'endless' : this.mountain ? 'mountain' : 'demo' }; }
  /** The page was opened from a ride link. The host's key is kept out of the address bar, where it might get copied to a friend. */
  private invited() {
    const l = readLink(location.href);
    if (!l) return;
    if (l.key) { sessionStorage.setItem('host', l.key); history.replaceState(null, '', `#ride=${l.code}`); }
    this.menu.invite(location.href);
  }
  private join(text: string, name: string) {
    const l = readLink(text);
    if (!l) return this.hud.toast('That is not a ride link. It ends in #ride= and a code', 4000);
    if (l.address === location.origin) l.key ??= sessionStorage.getItem('host') ?? undefined;
    this.sound(); // sound has to begin with a click
    this.group.join(l, name || 'Rider');
  }
  private part() {
    const open = this.group.open; this.group.leave(); serve(); this.drive(); this.menu.today(this.myName); this.hud.toast(open ? 'You are riding offline' : 'You left the ride');
    if (open) localStorage.setItem('online', '0'); else if (this.served) void this.online(); this.company();
  }
  private company() {
    const g = this.group, was = this.beside;
    if (g.open || was.size) {
      const now = (this.beside = new Map(g.open ? [...g.peers.values()].filter((p) => g.beside(p)).map((p) => [p.id, p.name]) : [])), key = g.spot || this.where.kind !== 'place' ? JSON.stringify(this.where) : ''; // on real roads, wait until we know who is close
      if (key && key === this.besideAt) { for (const [id, n] of now) if (!was.has(id)) this.hud.toast(`${n} is riding here`, 2600); for (const [id, n] of was) if (!now.has(id) && g.connected) this.hud.toast(`${n} left`, 2600); }
      else if (key && now.size && !this.menu.home) this.hud.toast(`Riding here: ${[...now.values()].slice(0, 5).join(', ')}${now.size > 5 ? ` and ${now.size - 5} more` : ''}`, 4500);
      this.besideAt = key; if (!was.size !== !now.size || this.bumping !== (this.terrain.traffic === this.crowd)) this.drive();
    }
    if (g.open || (this.served && !g.on)) { const d = daily(), far = (p: Peer) => (p.spot && g.spot ? apart(p.spot, g.spot) : undefined);
      this.menu.server({ on: g.on, connected: g.connected, name: this.myName, collide: g.collide, people: [...g.peers.values()].map((p) => ({ id: p.id, name: p.name, colour: cssOf(p.id), at: !p.where ? '' : d.kind === 'hill' && p.where.kind === 'hill' && p.where.seed === d.seed ? 'daily' : p.where.kind, place: p.where?.req?.name, far: far(p), here: g.beside(p) })) }); return; }
    this.menu.company({ on: this.group.on, connected: this.group.connected, host: this.group.host, links: this.group.links,
      people: [...this.group.peers.values()].map((p) => ({ id: p.id, name: p.name, host: p.host, here: sameWhere(p.where, this.where), colour: cssOf(p.id) })) });
  }
  /** We're in. Go where the host is, or as the host, say where we are. */
  private async joined(host: boolean, lead?: Where) {
    if (this.group.open) {
      const v = this.group.version, now = this.news.version, hello = this.news.welcome; this.group.version = now; if (v && v !== now) this.hud.toast('The game has been updated. Reload the page to get it', 12000); else if (!v && hello) this.hud.toast(hello, 7000);
      this.announce(); this.drive(); this.group.tell({ t: 'board', course: daily().course }); return;
    }
    if (this.editor.active) this.toggleEditor(); if (this.builder.open) this.closeBuilder(true);
    if (!host && lead) { if (await this.goTo(lead)) this.showMenu(false); return; }
    if (!host) this.hud.toast("You're in. The host hasn't picked a place yet", 4000);
    if (this.edited) await this.goTo(this.where, true);
    this.drive(); this.group.here(this.where); this.company();
  }
  /** Follow the ride to another place, as soon as whatever is loading has finished. */
  private async goTo(w: Where, fresh = false) {
    while (this.loading) await new Promise((r) => setTimeout(r, 200));
    if (!this.group.on) return false;
    if (!this.group.open && LANDS.version < 2) { LANDS.version = 2; fresh = true; } // everyone in a shared ride needs the same ground
    if (sameWhere(w, this.where) && !this.edited && !fresh) { this.drive(); this.restart(); this.group.here(this.where); this.company(); return true; }
    if (w.kind === 'place') return this.travel(w.req!);
    { const d = daily(); if (d.kind === 'hill' && w.seed === d.seed) this.downhill = d.down; }
    if (w.kind === 'hill') await this.climb(w.code ? decode(w.code) : w.seed); else if (w.kind === 'mountain') await this.climb(); else if (w.kind === 'endless') this.useEndless(); else await this.useDemo();
    return true;
  }
  /** Drop in just behind another rider. */
  private visit(id: number) {
    const p = this.group.peers.get(id);
    if (!p?.now || !sameWhere(p.where, this.where)) return this.hud.toast('They are somewhere else');
    const f = _f.set(1, 0, 0).applyQuaternion(p.pose.quat), l = Math.hypot(f.x, f.z) || 1;
    this.bike.place(p.pose.pos.x - (f.x / l) * 5, p.pose.pos.z - (f.z / l) * 5, Math.atan2(-f.z, f.x)); this.settle(); this.showMenu(false); this.hud.toast(`With ${p.name}`);
  }

  /** Load a real place from the menu. Picked on the start screen, the ride begins as soon as it's ready. */
  private async rideAt(req: PlaceRequest, edits: Edit[] = []) {
    if (this.loading) return;
    this.sound(); // sound has to begin with a click
    if (await this.travel(req, edits)) this.showMenu(false);
  }
  /** Straight onto something from the menu. */
  private async begin(k: Start): Promise<void> {
    if (this.loading) return;
    if (k === 'build') return this.openBuilder(this.thisHill());
    this.sound();
    this.showMenu(false);
    if (k === 'daily') { const d = daily(); if (d.kind === 'race') return this.begin('race'); this.downhill = d.down; return this.climb(d.seed); }
    if (k === 'hill' || k === 'down') { this.downhill = k === 'down'; return this.climb(newSeed()); }
    if (k === 'race' || k === 'mountain') { if (!this.mountain || this.mountain.hill) await this.climb(); else if (k === 'mountain') this.restart(); if (k === 'race') await this.goRace(); return; }
    if (k === 'endless') { if (this.endless) this.restart(); else this.useEndless(); } else if (this.place || this.endless || this.mountain) await this.useDemo(); else this.restart();
  }

  // ---------------------------------------------------------------- the race
  /** To the start line, over on the mountain if need be. */
  private async goRace() {
    if (!this.mountain) await this.climb();
    const r = this.race; if (!r) return;
    this.raceLine();
    if (this.sharing) this.group.tell({ t: 'board', course: r.course.id }); this.hud.toast('Ride through the arch to start the clock', 3500);
  }
  /** Onto the start line with the clock at zero. */
  private raceLine() {
    const r = this.race!, s = r.course.start, n = this.group.connected ? this.group.id : 1, out = ((n % 3) - 1) * 1.3;
    r.run.reset(); this.bike.damage.fix(); this.bike.place(s.x + Math.sin(s.yaw) * out, s.z + Math.cos(s.yaw) * out, s.yaw); this.settle();
  }
  /** Crashed out of a run, and not set down again yet. */
  private fell = false;
  /** On a timed run, or just crashed out of one. */
  private get racing() { return this.fell || this.race?.run.state === 'running'; }
  private get myName() { return localStorage.getItem('name') || (this.group.on ? 'Rider' : 'You'); }
  private post(b: Board) { const r = this.race; if (r) { r.board = b; this.raceHud.board(b, r.course.name, this.myName, this.sharing); } }
  private raceTick() {
    const r = this.race!, { run } = r, what = run.step(this.bike.pos.x, this.bike.pos.z, TICK);
    if (!what) return;
    const now = performance.now() / 1000;
    if (what === 'start') { this.runFrom = this.tape.end; if (this.staleGhost) void this.haunt(); if (r.board.day !== today() && !this.sharing) this.post(loadOwn(r.course.id)); this.raceHud.split(undefined, now); return; }
    const lead = r.board.top[0];
    if (what === 'split') { const i = run.splits.length - 1, best = lead?.splits[i]; this.raceHud.split(best === undefined ? undefined : run.splits[i] - best, now); return; }
    this.runTo = this.tape.end; r.until = now + 40; this.raceHud.split(lead && run.time - lead.time, now + 8);
    if (this.tuned || this.timeScale !== 1) return this.hud.toast(`${clock(run.time)}. Tuned bikes don't go on the board`, 5000);
    const result = { name: this.myName, time: run.time, bike: this.bikeIndex, mode: this.mode, splits: run.splits }, place = r.board.top.filter((q) => q.name !== result.name && q.time < run.time).length + 1;
    if (this.sharing) this.group.tell({ t: 'race', course: r.course.id, ...result });
    else { const own = loadOwn(r.course.id); own.top = enter(own.top, result); saveOwn(own); this.post(own); }
    const data = pressGhost(this.tape, this.runFrom, this.runFrom + run.time);
    if (data) {
      const g: Ghost = { v: 1, course: r.course.id, name: this.myName, time: run.time, bike: this.bikeIndex, look: { bike: GARAGE.bikes[this.bikeIndex], rider: GARAGE.rider }, data };
      void keepGhost(g).then((better) => { if (better) this.staleGhost = true; }, () => {}); // raced from the next run on
      if (this.sharing && place === 1) parcels(g).forEach((m, i) => setTimeout(() => this.group.tell(m), Math.floor(i / 4) * 250)); // spaced out: the ride drops riders' messages past 60 a second
    }
    this.hud.toast(place === 1 ? `${clock(run.time)}. Best of the day!` : `${clock(run.time)}, number ${place} today`, 6000);
  }
  /** A course was laid out: find who to race on it. */
  private newGhost() { if (this.group.connected && this.race) this.group.tell({ t: 'ghostfor', course: this.race.course.id }); this.ghost.clear(); void this.haunt(); }
  /** Put the chosen ghost on this course, if there is one. */
  private async haunt() {
    const course = this.race?.course.id, n = ++this.asked; this.staleGhost = false; if (!course || HAUNT.who === 'off') return this.ghost.show(undefined);
    const day = HAUNT.who === 'day' && this.sharing && this.dayGhost?.course === course ? this.dayGhost : undefined, mine = day ? undefined : await myGhost(course);
    if (n === this.asked && this.race?.course.id === course) this.ghost.show(day ?? mine, !day || day.name === this.myName);
  }
  private raceShow() {
    const r = this.race, now = performance.now() / 1000;
    if (!r) return;
    const road = document.getElementById('hud-road')!.firstChild!, label = this.mountain?.hill || this.racing ? 'Restart run ' : 'Back to road '; if (road.textContent !== label) road.textContent = label;
    const p = this.bike.pos, near = r.run.state === 'running' || now < r.until || r.course.near(p.x, p.z, 30);
    if (near && !r.near) this.sharing ? (this.group.tell({ t: 'board', course: r.course.id }), HAUNT.who === 'day' && this.group.tell({ t: 'ghostfor', course: r.course.id })) : this.post(loadOwn(r.course.id));
    r.near = near; this.raceHud.show(near); if (near) { this.raceHud.tick(r.run.state === 'ready' ? undefined : r.run.time); this.raceHud.update(now); }
  }

  /** Fetch a real place, then go there. Leaves the current world alone if anything fails. */
  private async travel(req: PlaceRequest, edits: Edit[] = []) {
    if (this.loading) return false;
    if (this.group.led) edits = [];
    this.loading = true; this.wait(req.name, 'Finding the roads');
    const say = (m: string) => this.wait(req.name, m), p = new Pages(this.terrain, req, edits);
    p.onStep = say;
    this.place?.rest(true);
    try {
      await p.load();
      this.edited = edits.length > 0; this.usePlace(p);
      this.menu.say(''); this.hud.toast(req.name);
      void savePlace({ req, edits }).catch(() => this.hud.toast('Could not keep this place for next time'));
      return true;
    } catch (e) {
      if (this.place !== p) { p.dispose(); this.place?.rest(false); }
      const m = (e as Error).message;
      this.menu.say(m);
      if (!this.menu.open) this.hud.toast(m, 5000);
      return false;
    } finally { this.loading = false; this.wait(); this.last = performance.now(); this.input.release(); }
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
    if (this.mountain?.hill) this.useHill(this.mountain.hill.plan.design ?? this.mountain.hill.plan.seed);
    else if (this.mountain) {
      await clearSaved(LANDS.version > 1 ? WILD_MOUNTAIN : MOUNTAIN).catch(() => {});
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
    if (GFX.next && !TREES.ready) void loadTrees().then(() => this.relook(), () => {});
    this.graphics.apply(); this.scenery?.look(); this.forest?.look(); this.place?.look();
    if (this.mountain) this.grass = this.grass?.again();
    this.grow(); this.resize(); this.menu.markLook(); saveGraphics();
  }

  // ------------------------------------------------------------------ setup
  setBike(i: number) {
    const old = this.bike;
    this.bikeIndex = i;
    const spec = BIKES[i];
    this.bike = new { v1: Motorcycle, v3: BlendBike }[this.mode](spec, this.terrain);
    if (old) this.bike.place(old.pos.x, old.pos.z, Math.atan2(-old.heading.z, old.heading.x)); else this.restart();
    this.applyAutoShift();
    this.outfit();
    this.tape.clear(); this.settle();
    this.tuning?.destroy(); this.tuning = undefined;
    this.menu.mark(i);
  }
  /** Build the bike and rider as the garage has them, and let everyone else know. */
  private outfit() {
    const i = this.bikeIndex, spec = BIKES[i], set = GARAGE.bikes[i], m = dressed(spec, set, GARAGE.rider, PHONE ? 0.5 : 1);
    this.bikeModel?.dispose(); this.riderModel?.dispose(); this.bikeModel = m.bike; this.riderModel = m.rider; this.scene.add(m.bike.root, m.rider.root);
    this.audio.setBike(painted(spec, set)); this.group.dress({ bike: set, rider: GARAGE.rider });
  }
  private toggleGarage(on = !this.garage.open) {
    if (on && (this.loading || this.editor.active)) return;
    if (on && this.bike.crashed) { const p = this.bike.pos; this.bike.place(p.x, p.z, Math.atan2(-this.bike.heading.z, this.bike.heading.x)); this.settle(true); }
    if (on) this.bike.damage.fix(); this.garage.show(on);
  }
  /** Swap between the two ways of riding, carrying on from the same spot. */
  private setMode(m: Mode) {
    if (m === this.mode) return;
    this.mode = m;
    localStorage.setItem('mode', m);
    this.setBike(this.bikeIndex);
    this.menu.markMode(m);
  }
  private applyAutoShift() {
    const auto = this.autoShift;
    this.bike.assists.autoShift = auto;
    this.hud.setStatus(this.bike.spec.name, auto);
  }

  private restart() {
    this.bike.damage.fix();
    // Riding together, line up side by side instead of on top of each other.
    const s = this.start, n = this.group.connected ? this.group.id : 0, out = n ? ((n % 3) - 1) * 0.9 : 0, back = n ? (Math.floor(n / 3) % 5) * 2.6 : 0, c = Math.cos(s.yaw), q = Math.sin(s.yaw);
    this.bike.place(s.x - c * back + q * out, s.z + q * back + c * out, s.yaw); this.keepUp(); this.settle(); }
  /** After a teleport: no interpolation from the old spot. */
  private settle(racing = false) {
    // Nobody should be about to run you over as you're set down. Picked up on the spot, cars that stopped for you stay put.
    const p = this.bike.pos, was = this.targets[0], hop = Math.hypot(p.x - was.x, p.z - was.z); if (hop > 25 && !racing && this.race?.run.state === 'running') this.race.run.reset(); this.race?.run.moved(p.x, p.z); this.traffic?.clear(p.x, p.z, hop < 10 ? 5 : 60); this.crowd.clear(); was.x = p.x; was.z = p.z;
    this.fell = false; this.tape.cut(); this.tricks.drop(); this.curr.capture(this.bike); this.prev.copy(this.curr);
    this.rig.snap(); this.jump.time = 0; this.input.release();
  }
  /** Sound has to begin with a click. */
  private sound() { void this.audio.start(painted(this.bike.spec, GARAGE.bikes[this.bikeIndex])); this.music.begin(); }
  /** What's bent, as you get back on, and how to put it right. */
  private sayDamage() { const d = this.bike.damage.list(); if (d.length) this.hud.toast(`${d.length > 1 ? `${d[0]} and more` : d[0]}. ${PHONE ? 'Back to start, in the menu,' : 'Backspace or the garage'} fixes the bike`, 4500); }
  private wasView = 0;
  private openReplay() {
    const run = this.race?.run.done && this.tape.end - this.runTo < 25 ? this.runFrom - 1.5 : undefined;
    this.wasView = this.rig.view; if (!this.replay.show(run)) return this.hud.toast('Nothing to replay yet'); this.input.release(); this.rig.dragging = false; this.rig.yaw = this.rig.pitch = 0;
  }
  private showMenu(on: boolean) { if (!on && this.menu.tour) this.rig.snap(); const set = !on && this.menu.home; this.menu.show(on); if (set && this.group.open) setTimeout(() => { if (!this.loading) this.announce(); }); else if (on) this.company(); this.hud.el.hidden = on || this.editor.active || this.builder.open; if (on) this.input.release(); }
  private showView() { document.getElementById('hud-view')!.textContent = this.rig.now.name; }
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
    if (this.loading || this.replay.open) return;
    if (a === 'song' && !this.menu.open) { if (this.music.songs.length) { this.music.on = true; this.music.next(); } else this.hud.toast('No songs yet. Add some in Settings, Sound', 3000); return; }
    if (this.garage.open) { if (a === 'menu' || a === 'garage') this.toggleGarage(false); return; }
    if (this.builder.open) { if (a === 'menu' || a === 'editor') this.closeBuilder(true); return; }
    if (this.menu.open) { if (a === 'menu') { this.sound(); this.showMenu(false); } return; }
    if (this.bigMap.open) { if (a === 'map' || a === 'menu') this.bigMap.close(); return; }
    if (a === 'menu') return this.showMenu(true);
    if (a === 'editor' && this.mountain?.hill) return this.openBuilder(this.thisHill());
    if (a === 'editor' && this.group.led) return this.hud.toast('No terrain editing while riding together');
    if (a === 'editor') return this.endless ? this.hud.toast('No terrain editing on the endless road') : this.toggleEditor();
    if (a === 'mute') { this.set.sound = !this.set.sound; return this.hud.toast(this.set.sound ? 'Sound on' : 'Sound off'); }
    if (this.editor.active) return;
    if (a === 'garage') return this.toggleGarage(true);
    const b = this.bike;
    switch (a) {
      case 'shiftUp': b.drive.shift(1, b.wheels[1].omega); break;
      case 'shiftDown': b.drive.shift(-1, b.wheels[1].omega); break;
      case 'remount': this.backToRoad(); break;
      case 'pickUp': b.remount(); this.settle(); this.sayDamage(); break;
      case 'replay': this.openReplay(); break;
      case 'night': pickTime(({ day: 'dusk', dusk: 'night', night: 'day', cycle: 'day' } as const)[TIME.choice]); this.hud.toast(TIMES[TIME.choice]); break;
      case 'mode': this.setMode(nextMode(this.mode)); this.hud.toast(MODES[this.mode]); break;
      case 'look': setLook(({ v1: 'v2', v2: 'v3', v3: 'v4', v4: 'v1' } as const)[lookNow()]); this.relook(); this.hud.toast(LOOKS[lookNow()]); break;
      case 'map': this.input.release(); this.bigMap.show(b); break;
      case 'race': if (this.mountain) void this.goRace(); else this.hud.toast('Summit Drop is on the mountain. Pick it in the menu'); break;
      case 'flip': void this.flipHill(); break;
      case 'newHill': if (this.mountain?.hill?.plan.design) this.openBuilder(this.mountain.hill.plan.design); else if (this.mountain?.hill) void this.climb(newSeed()); break;
      case 'restart': this.restart(); break;
      case 'camera': this.rig.next(); this.showView(); break;
      case 'bike': this.setBike((this.bikeIndex + 1) % BIKES.length); this.hud.toast(this.bike.spec.name); break;
      case 'auto': this.set.auto = !this.set.auto; this.hud.toast(this.bike.assists.autoShift ? 'Auto shift' : 'Manual shift'); break;
      case 'neutral': b.drive.toggleNeutral(b.wheels[1].omega); break;
      case 'starter': b.drive.start(); break;
      case 'units': this.set.metric = !this.set.metric; break;
      case 'telemetry': this.hud.toggleTelemetry(); break;
      case 'tune': if (this.tuning) { this.tuning.destroy(); this.tuning = undefined; } else { this.tuning = buildTuning(b, this); this.tuned = true; } break;
    }
  }

  // ------------------------------------------------------------------- loop
  private frame(now: number) {
    const dt = Math.max(0, Math.min((now - this.last) / 1000, 0.1)); // after a load, `last` can be later than this frame's own time
    this.last = now;
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
    const riding = !this.menu.open && !this.editor.active && !this.builder.open && !this.loading && !this.bigMap.open && !this.garage.open && !this.replay.open;
    if (riding) {
      this.input.update(dt);
      this.acc += dt * this.timeScale;
      while (this.acc >= TICK && !this.loading) { this.acc -= TICK; this.tick(); }
    }
    else if (this.replay.open) { const p = this.input.menuPad(); if (p) this.replay.press(p); }
    else if ((this.menu.open || this.garage.open) && !this.loading) { const p = this.input.menuPad(); if (p) this.menu.press(p); }
    this.render(dt, riding);
  }

  private tick() {
    const b = this.bike;
    this.prev.copy(this.curr);
    if (b.assists.autoShift) this.autoBox();
    const whole = !b.crashed;
    this.traffic?.step(TICK, this.inTheWay());
    b.step(TICK, this.rider);
    if (whole && /(a (car|truck)|another rider)$/.test(b.crashed)) this.audio.crunch(Math.min(1, 0.35 + b.speed / 25));
    if (this.race && b.crashed) { if (this.race.run.state === 'running') { this.race.run.reset(); this.raceHud.split(undefined, 0); this.fell = true; } } // a crash ends the run
    else if (this.race) this.raceTick();
    this.curr.capture(b); this.tape.step(b, this.bikeIndex, this.rider.frontBrake + this.rider.rearBrake > 0.05, this.traffic?.cars);
    if (whole && b.crashed) this.tape.mark('crash');
    { const said = STYLE.on ? this.tricks.step(b, TICK) : undefined; if (said) { this.trickHud.said(said, this.tricks.best); if (said.kind === 'banked' && said.best) localStorage.setItem('best-combo', `${said.points}`); } }
    if (b.airborne && !b.crashed) {
      if (this.jump.time === 0) this.jump.from.copy(b.pos);
      this.jump.time = b.airTime;
    } else if (this.jump.time > 0) {
      if (this.jump.time > 0.45 && !b.crashed) {
        const d = Math.hypot(b.pos.x - this.jump.from.x, b.pos.z - this.jump.from.z);
        this.tape.mark('air', this.jump.time); if (!STYLE.on) this.hud.toast(`${this.jump.time.toFixed(1)} s, ${this.hud.metric ? `${d.toFixed(0)} m` : `${(d * 3.281).toFixed(0)} ft`}`);
      }
      this.jump.time = 0;
    }
    if (b.impact > 1500) { this.audio.thud(b.impact); this.rig.bump(b.impact / 16000); }
    b.impact = 0;
    if (b.ragdoll) {
      const log = b.ragdoll.log;
      if (log.thump > 1500) this.rig.bump(log.thump / 16000);
      log.thump = 0;
    }
    if (this.place) { if (!this.place.has(b.pos.x, b.pos.z)) void this.holdOn(); else if (Math.hypot(b.pos.x, b.pos.z) > TOO_FAR * (this.group.on ? 4 : 1)) void this.rideOn(); return; }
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
    const up = this.rider.throttle < 0.05 ? d.spec.redline - 400 : 4300 + this.rider.throttle * (d.spec.redline - 5000); // off the gas, stay in the gear that's holding you back
    if (d.gear > 0 && d.engagement > 0.95 && rpm > up && d.shift(1, b.wheels[1].omega)) this.shiftCool = 0.5;
    else if (d.gear > 1 && rpm < 2700 + this.rider.throttle * 1300 && d.shift(-1, b.wheels[1].omega)) this.shiftCool = 0.4;
  }

  private render(dt: number, riding: boolean) {
    if (this.builder.open) { this.builder.update(dt, GFX.on ? WEATHER.pools : 0); this.audio.update(this.bike, true); this.graphics.render(this.camera, dt, this.builder.scene); this.builder.tidy(); return; }
    const b = this.bike, watch = this.replay.open ? this.replay.step(dt) : undefined, p = watch?.pose ?? this.shown.lerp(this.prev, this.curr, riding ? this.acc / TICK : 1), shop = this.garage.open, slow = watch ? this.replay.rate : 0, wheels = watch?.wheels ?? b.wheels;
    const seat = watch && this.replay.watch === 'First person', chase = watch && this.replay.watch === 'Chase'; if (watch) this.keepUp(p.pos.x);
    if (shop) { const s = b.spec, yaw = Math.atan2(-b.heading.z, b.heading.x), q = this.stand.copy(p); q.quat.setFromAxisAngle(_f.set(0, 1, 0), yaw); q.pos.y = this.terrain.heightAt(q.pos.x, q.pos.z) + s.com[1]; q.steer = -0.28; q.frontX = s.front.sag; q.rearX = s.rear.sag; q.rider.set(s.rider.pos[0] - s.com[0], s.rider.pos[1] - s.com[1], 0).applyQuaternion(q.quat).add(q.pos); }
    this.bikeModel.update(shop ? this.stand : p, watch ? watch.now.braking : this.rider.frontBrake + this.rider.rearBrake > 0.05); this.light.update(shop ? this.stand : p, b.damage.lamp, dt);
    this.riderModel.headVisible = watch ? !seat : shop || this.menu.tour || !(this.rig.now.first && !this.editor.active); this.riderModel.root.visible = !shop || this.garage.tab === 'rider';
    if (watch) this.riderModel.update(p, this.bikeModel, { attached: watch.now.attached, feet: watch.now.feet, push: watch.now.push, steer: p.steer, dt: dt * slow });
    else this.riderModel.update(shop ? this.stand : p, this.bikeModel, { attached: b.rider.attached, feet: shop ? 0 : b.brain.out.feet, push: shop ? 0 : b.brain.out.push, steer: shop ? 0 : b.steer, dt: riding ? dt * this.timeScale : 0 });
    if (riding) this.effects.update(b, dt * this.timeScale, this.renderer.domElement.height); else if (watch && slow) this.effects.update(watch as unknown as Motorcycle, dt * slow, this.renderer.domElement.height);
    if (watch) { if (seat || chase) { this.rig.view = seat ? 3 : 0; this.rig.update(this.stuntman(watch), p, dt * Math.max(slow, 0.02), this.riderModel.eyes); } else this.replay.aim(watch, dt); }
    else if (this.editor.active) this.editor.update(dt); else if (shop) this.garage.aim(this.camera, this.stand.pos, Math.atan2(-b.heading.z, b.heading.x), (x, z) => this.terrain.heightAt(x, z), dt); else if (this.menu.tour) this.circle(p.pos, dt); else this.rig.update(b, p, dt, this.riderModel.eyes);
    this.scenery?.follow(this.editor.active ? b.pos : p.pos, this.camera.position, dt);
    const slid = this.endless?.at ?? 0, eye = _e.copy(this.camera.position); eye.x -= slid; // the endless road moves its plants along
    this.place?.mow(this.garage.mown); if (this.grass) this.grass.group.visible = !this.garage.mown;
    if (this.forest) { this.forest.group.position.x = slid; this.forest.update(eye); } if (this.grass) { this.grass.group.position.x = slid; this.grass.update(eye, dt, this.camera); }
    this.life?.update(eye, this.garage.open ? undefined : { x: p.pos.x - slid, z: p.pos.z, vx: b.vel.x, vz: b.vel.z }, watch || riding ? dt * (watch ? slow : this.timeScale) : 0, this.garage.mown, slid);
    this.effects.look(this.camera.position); this.ground?.update(this.camera.position); this.place?.update(p.pos.x, p.pos.z, this.camera.position, dt, wheels, this.camera);
    this.terrain.mire.wet = GFX.on ? WEATHER.wet : 0; this.terrain.mire.fill = GFX.on ? WEATHER.pools : 0;
    if (this.endless && (this.whereTimer -= dt) < 0) {
      this.whereTimer = 0.4;
      const d = Math.abs(b.pos.x) / 1000;
      this.hud.setWhere(`${ROAD_NAME}, ${this.hud.metric ? `${d.toFixed(1)} km` : `${(d * 0.6214).toFixed(1)} mi`}`);
    }
    this.water?.update(dt); this.puddles?.update(dt, wheels); for (const [m, x, z] of this.heaps) m.visible = Math.hypot(x - this.camera.position.x, z - this.camera.position.z) < 85 * SIGHT.detail + 45; this.raceShow(); this.haunted(dt, watch && this.replay.at);
    if (this.mountain && (this.whereTimer -= dt) < 0) {
      this.whereTimer = 0.4;
      const e = b.pos.y - LAKE;
      this.hud.setWhere(`${this.mountain.where(b.pos.x, b.pos.z) ?? 'Off road'}, ${this.hud.metric ? `${e.toFixed(0)} m` : `${(e * 3.281).toFixed(0)} ft`}`);
    }
    if (this.place && (this.whereTimer -= dt) < 0) {
      this.whereTimer = 0.4;
      const e = this.place.base + b.pos.y, on = this.place.roadAt(b.pos.x, b.pos.z), road = on ? `${on.name}${on.legal ? ` (${on.legal})` : ''}` : 'Off road';
      this.hud.setWhere(`${road}, ${this.hud.metric ? `${e.toFixed(0)} m` : `${(e * 3.281).toFixed(0)} ft`}`);
    }
    if (this.mountain && (this.hearTimer -= dt) < 0) {
      this.hearTimer = 0.1;
      const e = this.camera.position;
      this.around = listen(this.mountain.streams, this.mountain.hill ? 1e9 : SHORE, this.mountain.hill ? this.mountain.hill.plan.rise * 1.1 : PEAK.rise, e.x, e.y, e.z);
    }
    this.cars?.update(this.camera.position, riding ? dt * this.timeScale : 0, riding ? TICK - this.acc : 0);
    this.audio.ears.set(this.camera.position, this.camera.quaternion); if (watch) this.audio.ears.vel.set(0, 0, 0); else this.audio.ears.vel.copy(b.crashed ? b.rider.vel : b.vel);
    this.audio.fall(b.ragdoll?.log, b.rider.pos, dt, !riding);
    this.audio.cars(this.traffic?.cars, !riding && !slow, GFX.on ? WEATHER.wet : 0);
    if (this.group.on) {
      const at = performance.now() / 1000, braking = this.rider.frontBrake + this.rider.rearBrake > 0.05;
      this.group.send(at, () => pack(at, b, this.bikeIndex, braking, !riding, this.terrain.heightAt(b.pos.x, b.pos.z)));
      if (this.place) this.group.at(at, () => { const f = new Frame(this.place!.req); return { lat: f.lat(b.pos.z), lon: f.lon(b.pos.x) }; });
      this.riders.update(this.group.nearby(), this.camera.position, at, dt); if (this.terrain.traffic === this.crowd) this.crowd.update(this.group.nearby(), b.pos);
      this.audio.others(this.group.nearby(), !riding);
    } else this.riders.update([], this.camera.position, 0, dt);
    // In slow motion the engine drops in pitch, though not so far that it stops sounding like one.
    if (watch) { this.echo.pose = p; this.echo.now = { ...watch.now, paused: false, rpm: watch.now.rpm * Math.max(slow, 0.05) ** 0.4 }; this.audio.others([this.echo as unknown as Peer], !slow); } else if (this.echo.now) { this.echo.now = undefined; if (!this.group.on) this.audio.others([], true); }
    this.audio.update(b, !riding, p, this.around, GFX.on ? WEATHER.now.rain : 0, GFX.on ? WEATHER.now.wind : 0);
    if (!this.hud.el.hidden) { this.hud.update(b, this.rider, this.fps); this.hud.damage(b.damage.list()); this.trickHud.update(this.tricks); this.map.update(b, dt); }
    this.bigMap.draw();
    this.graphics.render(this.camera, dt);
  }

  /** Enough of a bike for the riding camera to follow a replay with. */
  private stuntman(s: Shot) {
    const q = _f.set(0, 0, 1).applyQuaternion(s.pose.quat), v = s.vel;
    return { crashed: s.crashed, rider: { vel: v }, vel: v, heading: s.heading, lean: Math.asin(Math.max(-1, Math.min(1, -q.y))), steer: s.pose.steer, forwardSpeed: v.x * s.heading.x + v.z * s.heading.z, airborne: s.wheels.every((w) => w.load <= 0) } as unknown as Motorcycle;
  }
  /** The ghost waits at the line, goes when you go, and carries on after you finish. */
  private haunted(dt: number, replaying?: number) {
    const r = this.race; if (!r || !this.ghost.run) { this.ghost.group.visible = false; return; }
    const t = replaying !== undefined ? (replaying >= this.runFrom && this.runFrom > 0 && (r.run.done || r.run.state === 'running') ? replaying - this.runFrom : undefined) : r.run.state === 'running' ? r.run.time : r.run.done ? r.run.time + this.tape.end - this.runTo : r.near && !this.fell ? 0 : undefined;
    this.ghost.update(t, this.camera.position, dt);
  }

  private round = 2.5;
  /** Behind the title: slowly round the bike, kept clear of the menu. */
  private circle(at: THREE.Vector3, dt: number) {
    const c = this.camera, wide = c.aspect > 1, d = wide ? 4.6 : 6.5, tan = Math.tan((36 * Math.PI) / 360); this.round += dt * 0.06;
    c.fov = 36; c.updateProjectionMatrix(); c.up.set(0, 1, 0); c.position.set(at.x + Math.cos(this.round) * d, at.y + 0.55, at.z + Math.sin(this.round) * d);
    c.position.y = Math.max(c.position.y, this.terrain.heightAt(c.position.x, c.position.z) + 0.45); c.lookAt(at.x, at.y + 0.3, at.z);
    if (wide) c.translateX(-tan * d * c.aspect * 0.62); else c.translateY(-tan * d * 0.45); c.updateMatrixWorld();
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
