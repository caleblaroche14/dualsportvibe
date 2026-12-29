import * as THREE from 'three';
import { enhance } from '../graphics/materials';
import { GFX } from '../graphics/settings';
import { WEATHER } from '../graphics/weather';
import { TIME } from '../graphics/time';
import { KINDS } from './kinds';
import { shape, wheelShape, type Look } from './shapes';
import type { Traffic } from './traffic';

const ROOM = 40;
const mat = (o: THREE.MeshStandardMaterialParameters) => enhance(new THREE.MeshStandardMaterial({ vertexColors: true, ...o }), 'plain');

/** Draws the traffic: every kind of vehicle in three instanced pieces, plus all the wheels and lamps. */
export class TrafficView {
  readonly group = new THREE.Group();
  private looks: { look: Look; meshes: THREE.InstancedMesh[] }[];
  private wheels: THREE.InstancedMesh; private lamps: THREE.InstancedMesh;
  private mats = [mat({ roughness: 0.34, metalness: 0.15 }), mat({ roughness: 0.08, metalness: 0.2, color: 0x11161b, side: THREE.DoubleSide }), mat({ roughness: 0.7, metalness: 0.1 })];
  private glow = new THREE.MeshBasicMaterial();
  private time = 0;
  private m = new THREE.Matrix4(); private w = new THREE.Matrix4(); private c = new THREE.Color();
  private f = new THREE.Vector3(); private u = new THREE.Vector3(); private r = new THREE.Vector3();

  constructor(private t: Traffic, private ground: (x: number, z: number) => number) {
    const make = (g: THREE.BufferGeometry, m: THREE.Material, n: number, shadow = true) => { const q = new THREE.InstancedMesh(g, m, n); q.frustumCulled = false; q.castShadow = shadow; q.receiveShadow = shadow; q.count = 0; this.group.add(q); return q; };
    this.looks = KINDS.map((k) => { const look = shape(k); return { look, meshes: [make(look.paint, this.mats[0], ROOM), make(look.glass, this.mats[1], ROOM), make(look.trim, this.mats[2], ROOM)] }; });
    this.wheels = make(wheelShape(), this.mats[2], ROOM * 4);
    this.lamps = make(new THREE.BoxGeometry(1, 1, 1), this.glow, ROOM * 4, false);
  }

  /** `behind`: how much of the last physics step hasn't happened yet, in seconds. */
  update(eye: THREE.Vector3, dt: number, behind: number) {
    this.time += dt;
    const { m, w, c, f, u, r } = this, count = KINDS.map(() => 0), gloom = GFX.on ? WEATHER.now.dark + WEATHER.now.fog * 0.5 + TIME.now : 0, hdr = GFX.on ? 1 : 0;
    // Drawn from a nearby corner, so far down an endless road nothing trembles.
    const ox = Math.round(eye.x / 64) * 64, oz = Math.round(eye.z / 64) * 64; this.group.position.set(ox, 0, oz);
    let wheel = 0, lamp = 0;
    for (const car of this.t.cars) {
      if (!car.live) continue;
      const k = car.kind, q = KINDS.indexOf(k), v = car.mover, x = v.x - v.vx * behind, z = v.z - v.vz * behind, far = Math.hypot(x - eye.x, z - eye.z);
      if (count[q] >= ROOM) continue;
      // Sit on the road: pitch and lean with it. Roads are drawn a touch higher far away, and so are cars.
      const h = k.base / 2, side = v.half * 0.8, y1 = this.ground(x + v.tx * h, z + v.tz * h), y0 = this.ground(x - v.tx * h, z - v.tz * h);
      const tip = far < 200 ? this.ground(x - v.tz * side, z + v.tx * side) - this.ground(x + v.tz * side, z - v.tx * side) : 0;
      f.set(v.tx * k.base, y1 - y0, v.tz * k.base).normalize(); r.set(-v.tz * 2 * side, tip, v.tx * 2 * side).normalize(); u.crossVectors(r, f).normalize(); r.crossVectors(f, u);
      m.makeBasis(f, u, r).setPosition(x - ox, (y0 + y1) / 2 + 0.02 + 0.0024 * Math.max(0, far - 8), z - oz);
      const look = this.looks[q], i = count[q]++;
      for (const mesh of look.meshes) mesh.setMatrixAt(i, m);
      look.meshes[0].setColorAt(i, c.set(car.paint));
      for (const end of [1, -1]) for (const s of [1, -1]) {
        const a = -(car.rolled / k.wheel) * s, turn = end > 0 ? -car.steer : 0, R = k.wheel, W = k.truck ? 0.3 : 0.22;
        w.makeRotationY(turn + (s < 0 ? Math.PI : 0)).multiply(_t.makeRotationZ(a)).multiply(_t.makeScale(R, R, W)).setPosition(end * h, R, s * (v.half - W / 2 - 0.02)).premultiply(m);
        this.wheels.setMatrixAt(wheel++, w);
      }
      const blink = car.shaken > 0 && this.time % 0.8 < 0.4;
      for (const [at, front] of [[look.look.front, true], [look.look.rear, false]] as const) for (const s of [1, -1]) {
        w.makeScale(0.03, at[4], at[3]).setPosition(at[0], at[1], at[2] * s).premultiply(m); this.lamps.setMatrixAt(lamp, w);
        if (blink) c.setRGB(1 + 3 * hdr, 0.42 + hdr, 0.02); else if (front) c.setScalar(0.85 + hdr * (0.8 + 5 * gloom)); else c.setRGB(0.32 + car.braking * (0.68 + 3.5 * hdr) + gloom * 0.8, 0.012, 0.012);
        this.lamps.setColorAt(lamp++, c);
      }
    }
    const show = (q: THREE.InstancedMesh, n: number) => { q.count = n; q.instanceMatrix.needsUpdate = true; if (q.instanceColor) q.instanceColor.needsUpdate = true; };
    this.looks.forEach((l, i) => l.meshes.forEach((q) => show(q, count[i]))); show(this.wheels, wheel); show(this.lamps, lamp);
  }
  dispose() {
    for (const q of [...this.looks.flatMap((l) => l.meshes), this.wheels, this.lamps]) { q.geometry.dispose(); q.dispose(); }
    for (const q of [...this.mats, this.glow]) q.dispose();
    this.group.removeFromParent();
  }
}
const _t = new THREE.Matrix4();
