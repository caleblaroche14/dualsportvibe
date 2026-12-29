import * as THREE from 'three';
import { PHONE } from '../../phone';
import { enhance } from '../../graphics/materials';
import type { Beast, Stock } from './load';
import type { Setting } from './undergrowth';

/** Who lives together. `home`: 0 open ground to 1 deep woods. `bold`: how close you get before they run (m). `field`: only on farmland. */
interface Band { who: string[]; least: number; most: number; often: number; home: [number, number]; bold: number; field?: boolean }
const BANDS: Band[] = [
  { who: ['doe', 'doe', 'fawn', 'buck'], least: 2, most: 5, often: 5, home: [0.05, 0.75], bold: 38 }, { who: ['buck'], least: 1, most: 1, often: 1.5, home: [0.2, 1], bold: 45 },
  { who: ['fox'], least: 1, most: 1, often: 1.6, home: [0, 1], bold: 34 }, { who: ['rabbit'], least: 2, most: 4, often: 3, home: [0, 0.4], bold: 15 },
  { who: ['boar'], least: 1, most: 3, often: 1.2, home: [0.4, 1], bold: 26 }, { who: ['bear'], least: 1, most: 1, often: 0.8, home: [0.35, 1], bold: 40 },
  { who: ['cow', 'cow', 'cow2'], least: 4, most: 8, often: 6, home: [0, 0.06], bold: 9, field: true }, { who: ['sheep'], least: 5, most: 9, often: 4, home: [0, 0.06], bold: 13, field: true }, { who: ['horse'], least: 2, most: 4, often: 2.5, home: [0, 0.06], bold: 11, field: true },
];
export const STAND = 0, GRAZE = 1, WALK = 2, RUN = 3;
export interface Animal { kind: string; x: number; y: number; z: number; way: number; tilt: number; size: number; doing: number; was: number; /** How far the change from `was` has got. */ fade: number; /** Rounds of the clip done, and of the one before. */ step: number; before: number; speed: number; timer: number; tx: number; tz: number; band: Herd }
export interface Herd { x: number; z: number; key: string; bold: number; field: boolean; scared: number; all: Animal[] }
/** Whoever they should mind: the bike. */
export interface Threat { x: number; z: number; vx: number; vz: number }

/** Herds come into being out of sight, one place at a time, and are forgotten a long way off. */
const PLOT = 150, SEEN = PHONE ? 130 : 210, GONE = 330, MOST = PHONE ? 10 : 30, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const c = { grass: 0, tall: 0, fern: 0, flower: 0, crop: 0, r: -1, g: -1, b: -1 };

/** How animals behave. No drawing, so it can be tested. */
export class Wildlife {
  herds: Herd[] = [];
  private tried = new Map<string, number>(); private wait = 0; private clock = 0;
  /** `farms`: whether there are fields for cattle, sheep and horses. */
  constructor(private s: Setting, private stock: { beasts: Record<string, Pick<Beast, 'clips' | 'long'>> }, private farms: boolean, private rnd: () => number = Math.random) {}
  get count() { return this.herds.reduce((n, h) => n + h.all.length, 0); }
  /** Everything has hopped along by this much, as the endless road does. */
  shift(dx: number, dz: number) { for (const h of this.herds) { h.x += dx; h.z += dz; for (const a of h.all) { a.x += dx; a.z += dz; a.tx += dx; a.tz += dz; } } this.tried.clear(); }
  private woods(x: number, z: number) { let n = 0; for (const [a, b] of [[0, 0], [16, 0], [-16, 0], [0, 16], [0, -16]]) n += this.s.trees(x + a, z + b); return Math.min(1, n / 9); }
  /** Somewhere an animal can stand: loaded, natural, not too steep, and dry. */
  private good(x: number, z: number, room = 0) {
    const t = this.s.terrain; if (!this.s.has(x, z) || t.inside(x, z) < 12 || t.surfaceIndexAt(x, z)) return false;
    if (Math.hypot(t.heightAt(x + 2, z) - t.heightAt(x - 2, z), t.heightAt(x, z + 2) - t.heightAt(x, z - 2)) > 2) return false;
    for (let a = 0; a < 6 && room; a++) if (t.surfaceIndexAt(x + Math.cos(a * 1.047) * room, z + Math.sin(a * 1.047) * room)) return false; return true;
  }
  private blocked(x: number, z: number, r: number) { return this.s.terrain.obstaclesNear(x, z).some((o) => o.h > 0.3 && Math.hypot(o.x - x, o.z - z) < o.r + r); }
  private settle(ex: number, ez: number) {
    if (this.count >= MOST) return; const i0 = Math.floor(ex / PLOT), j0 = Math.floor(ez / PLOT);
    for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
      const key = `${i},${j}`; if (this.herds.some((h) => h.key === key) || (this.tried.get(key) ?? -1e9) > this.clock - 45) continue;
      const x = (i + 0.15 + this.rnd() * 0.7) * PLOT, z = (j + 0.15 + this.rnd() * 0.7) * PLOT, away = Math.hypot(x - ex, z - ez); if (away < 70 || away > SEEN || !this.s.has(x, z)) continue;
      this.tried.set(key, this.clock); if (this.tried.size > 200) this.tried.clear(); if (this.rnd() > 0.7 || !this.good(x, z, 7)) continue;
      const w = this.woods(x, z); c.crop = 0; this.s.cover(x, z, this.s.terrain.heightAt(x, z), c); if (c.grass + c.tall + c.fern < 0.2 || c.crop > 0.2) continue; // bare or sown ground feeds nobody
      const field = this.farms && w <= 0.06, fits = BANDS.filter((b) => w >= b.home[0] && w <= b.home[1] && (!b.field || field)); let roll = this.rnd() * fits.reduce((n, b) => n + b.often, 0); const b = fits.find((q) => (roll -= q.often) <= 0); if (!b) continue;
      const n = Math.min(MOST - this.count, b.least + Math.floor(this.rnd() * (b.most - b.least + 1))), h: Herd = { x, z, key, bold: b.bold, field: !!b.field, scared: 0, all: [] };
      for (let k = 0, go = 0; k < n && go < n * 5; go++) { const a = this.rnd() * 6.283, d = (b.field ? 5 : 2.5) * Math.sqrt(k) + this.rnd() * 2, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (!this.good(px, pz) || this.blocked(px, pz, 0.8) || h.all.some((o) => Math.hypot(o.x - px, o.z - pz) < 1.8)) continue; k++;
        h.all.push({ kind: b.who[Math.floor(this.rnd() * b.who.length)], x: px, y: this.s.terrain.heightAt(px, pz), z: pz, way: this.rnd() * 6.283, tilt: 0, size: 0.93 + this.rnd() * 0.14, doing: this.rnd() < 0.7 ? GRAZE : STAND, was: STAND, fade: 1, step: this.rnd(), before: 0, speed: 0, timer: this.rnd() * 8, tx: px, tz: pz, band: h }); }
      if (h.all.length) this.herds.push(h); return; // one at a time
    }
  }
  private turnTo(a: Animal, doing: number) { if (a.doing === doing) return; a.was = a.doing; a.before = a.step; a.doing = doing; a.fade = 0; a.step = doing >= WALK && a.was >= WALK ? a.step : this.rnd(); }
  update(eye: { x: number; z: number }, threat: Threat | undefined, dt: number) {
    this.clock += dt; if ((this.wait -= dt) < 0) { this.wait = 0.5; this.settle(eye.x, eye.z); this.herds = this.herds.filter((h) => { h.all = h.all.filter((a) => Math.hypot(a.x - eye.x, a.z - eye.z) < GONE && this.s.has(a.x, a.z)); return h.all.length > 0; }); }
    for (const h of this.herds) {
      if (threat) { const fast = Math.hypot(threat.vx, threat.vz), near = h.all.reduce((m, a) => Math.min(m, Math.hypot(a.x - threat.x, a.z - threat.z)), 1e9); if (near < h.bold * (0.55 + Math.min(1, fast / 18) * 0.75)) h.scared = h.field ? 2.5 + this.rnd() : 5 + this.rnd() * 3; }
      h.scared = Math.max(0, h.scared - dt); let mx = 0, mz = 0; for (const a of h.all) { this.live(a, h, threat, dt); mx += a.x; mz += a.z; } if (h.scared) { h.x = mx / h.all.length; h.z = mz / h.all.length; }
    }
  }
  private live(a: Animal, h: Herd, threat: Threat | undefined, dt: number) {
    const clips = this.stock.beasts[a.kind].clips, t = this.s.terrain, walk = clips[WALK].dist / clips[WALK].time * a.size, run = clips[RUN].dist / clips[RUN].time * a.size; let goal = 0, want = a.way; a.timer -= dt;
    if (h.scared && threat) {
      // Away from the bike, and out of its path rather than along it.
      let dx = a.x - threat.x, dz = a.z - threat.z; const d = Math.hypot(dx, dz) || 1, v = Math.hypot(threat.vx, threat.vz); dx /= d; dz /= d;
      if (v > 2) { const side = Math.sign(dx * -threat.vz + dz * threat.vx) || 1; dx += (-threat.vz / v) * side * 1.1; dz += (threat.vx / v) * side * 1.1; } dx += (h.x - a.x) * 0.02; dz += (h.z - a.z) * 0.02;
      want = Math.atan2(dx, dz); goal = run * (h.field ? 0.75 : 1); a.timer = 1 + this.rnd() * 4; a.tx = a.x; a.tz = a.z;
    } else if (a.doing === RUN || a.timer < 0) {
      // Calm again, or done with what it was doing: graze, look about, or wander a little.
      const r = this.rnd(); a.timer = 4 + this.rnd() * 9; if (a.doing === RUN) { h.x = a.x; h.z = a.z; } if (r < 0.35) { const q = this.rnd() * 6.283, d = 3 + this.rnd() * 10; a.tx = h.x + Math.cos(q) * d; a.tz = h.z + Math.sin(q) * d; } else { a.tx = a.x; a.tz = a.z; this.turnTo(a, r < 0.85 ? GRAZE : STAND); }
    }
    if (!h.scared) { const d = Math.hypot(a.tx - a.x, a.tz - a.z); if (d > 0.8) { want = Math.atan2(a.tx - a.x, a.tz - a.z); goal = walk; } else if (a.doing >= WALK && a.speed < walk * 0.4) this.turnTo(a, this.rnd() < 0.75 ? GRAZE : STAND); }
    if (goal) { // look where it's going: round trees, back from roads, water and cliffs when it has the choice
      const look = Math.max(2.2, a.speed * 0.55), free = (w: number) => { const x = a.x + Math.sin(w) * look, z = a.z + Math.cos(w) * look, s = t.surfaceIndexAt(x, z); return this.s.has(x, z) && t.inside(x, z) > 4 && !this.blocked(x, z, 0.7) && (h.scared ? s !== 5 : !s) && Math.abs(t.heightAt(x, z) - a.y) < look * 0.8; };
      const turns = [0, 0.5, -0.5, 1, -1, 1.7, -1.7], k = turns.find((q) => free(want + q)); if (k === undefined) { goal = h.scared ? walk : 0; if (!goal) { a.tx = a.x; a.tz = a.z; } } else want += k;
    }
    const spin = wrap(want - a.way), most = (goal > walk * 1.5 ? 3.2 : 1.5) * dt; if (goal || a.speed > 0.1) a.way = wrap(a.way + Math.max(-most, Math.min(most, spin)));
    if (goal && Math.abs(spin) > 1.2) goal = Math.min(goal, walk * 1.4);
    a.speed += Math.max(-7 * dt, Math.min(6 * dt, goal - a.speed)); if (a.speed < 0.02) a.speed = 0;
    const mid = Math.max(walk * 1.7, run * 0.3); if (a.speed > mid) this.turnTo(a, RUN); else if (a.speed > walk * 0.2) this.turnTo(a, WALK);
    a.x += Math.sin(a.way) * a.speed * dt; a.z += Math.cos(a.way) * a.speed * dt; const L = 0.45 * this.stock.beasts[a.kind].long, sx = Math.sin(a.way) * L, sz = Math.cos(a.way) * L, f = t.heightAt(a.x + sx, a.z + sz), b = t.heightAt(a.x - sx, a.z - sz), ease = Math.min(1, dt * 9);
    a.y += ((f + b) / 2 - a.y) * Math.min(1, dt * 20); a.tilt += (Math.atan2(f - b, 2 * L) - a.tilt) * ease;
    // Feet keep pace with the ground.
    const rate = (k: number) => (k >= WALK ? Math.max(0.35, a.speed / a.size / (clips[k].dist / clips[k].time)) : 1) / clips[k].time; a.step = (a.step + rate(a.doing) * dt) % 1; a.before = (a.before + rate(a.was) * dt) % 1; a.fade = Math.min(1, a.fade + dt / 0.35);
  }
}

/** Reads the recorded pose straight from a picture of every bone, so a whole herd costs one draw and no work here. */
const POSE = `attribute vec4 bone, pull, clipA, clipB; uniform highp sampler2D film;
  mat4 rowOf(int b, int y){ return mat4(texelFetch(film, ivec2(b*3, y), 0), texelFetch(film, ivec2(b*3+1, y), 0), texelFetch(film, ivec2(b*3+2, y), 0), vec4(0.,0.,0.,1.)); }
  mat4 poseOf(vec4 c){ mat4 m = mat4(0.); for (int i = 0; i < 4; i++) { float w = pull[i]; if (w < .01) continue; int b = int(bone[i] + .5); m += (rowOf(b, int(c.x + .5))*(1.-c.z) + rowOf(b, int(c.y + .5))*c.z)*w; } return m; }
  mat4 pose(){ mat4 m = poseOf(clipA); if (clipB.w < .99) m = m*clipB.w + poseOf(clipB)*(1.-clipB.w); return m; }`;
/** The rows were stored, not the columns, hence the point on the left. `lit`: the drawn animal rather than its shadow. */
const patch = (film: THREE.Texture, lit: boolean): THREE.Material['onBeforeCompile'] => (s) => {
  s.uniforms.film = { value: film }; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${POSE}`);
  if (lit) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'mat4 pose_ = pose(); vec3 objectNormal = normalize((vec4(normal, 0.)*pose_).xyz);');
  s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = (vec4(position, 1.)*${lit ? 'pose_' : 'pose()'}).xyz;`);
};

/** Draws them. */
export class HerdView {
  readonly group = new THREE.Group();
  private sets = new Map<string, [THREE.InstancedMesh, THREE.InstancedMesh]>(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ'); private p = new THREE.Vector3(); private s = new THREE.Vector3();
  constructor(private stock: Stock, private life: Wildlife) {}
  /** Made the first time that kind turns up. */
  private of(kind: string) {
    let set = this.sets.get(kind); if (set) return set; const b = this.stock.beasts[kind], mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }); mat.onBeforeCompile = patch(b.film, true); enhance(mat, 'plain'); const depth = new THREE.MeshDepthMaterial(); depth.onBeforeCompile = patch(b.film, false);
    set = [b.near, b.far].map((from) => { const g = new THREE.BufferGeometry(); for (const k of Object.keys(from.attributes)) g.setAttribute(k, from.attributes[k]); g.setIndex(from.index); for (const k of ['clipA', 'clipB']) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4)); const mesh = new THREE.InstancedMesh(g, mat, MOST); mesh.customDepthMaterial = depth; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0; this.group.add(mesh); return mesh; }) as THREE.Mesh[] as [THREE.InstancedMesh, THREE.InstancedMesh];
    this.sets.set(kind, set); return set;
  }
  update(eye: THREE.Vector3) {
    for (const set of this.sets.values()) for (const m of set) m.count = 0;
    for (const h of this.life.herds) for (const a of h.all) {
      const away = Math.hypot(a.x - eye.x, a.y - eye.y, a.z - eye.z); if (away > 260) continue; const b = this.stock.beasts[a.kind], mesh = this.of(a.kind)[away < (PHONE ? 14 : 32) * Math.max(0.5, b.long) ? 0 : 1], n = mesh.count++; if (n >= MOST) { mesh.count = MOST; continue; }
      mesh.setMatrixAt(n, this.m.compose(this.p.set(a.x, a.y, a.z), this.q.setFromEuler(this.e.set(-a.tilt, a.way, 0)), this.s.setScalar(a.size)));
      const row = (attr: string, k: number, step: number, w: number) => { const f = step * b.steps, i = Math.floor(f) % b.steps; (mesh.geometry.attributes[attr] as THREE.InstancedBufferAttribute).setXYZW(n, k * b.steps + i, k * b.steps + ((i + 1) % b.steps), f - Math.floor(f), w); }; row('clipA', a.doing, a.step, 1); row('clipB', a.was, a.before, a.fade * a.fade * (3 - 2 * a.fade));
    }
    for (const set of this.sets.values()) for (const m of set) { m.visible = m.count > 0; if (!m.visible) continue; m.instanceMatrix.needsUpdate = true; m.geometry.attributes.clipA.needsUpdate = m.geometry.attributes.clipB.needsUpdate = true; }
  }
  dispose() { for (const set of this.sets.values()) { (set[0].material as THREE.Material).dispose(); set[0].customDepthMaterial!.dispose(); for (const m of set) { m.geometry.dispose(); m.dispose(); } } this.group.removeFromParent(); }
}
