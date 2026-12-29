import * as THREE from 'three';
import { enhance, twoLooks } from '../graphics/materials';
import type { Motorcycle, Wheel } from '../physics/motorcycle';
import type { Terrain } from '../world/terrain';
import type { World } from '../physics/world';
import { FLUID } from '../graphics/fluid';
import { GFX } from '../graphics/settings';
import { Spray } from './spray';
import { TIME } from '../graphics/time';

const MAX = 900;
const SPRAY = [0.72, 0.8, 0.83] as const, MURK = [0.19, 0.135, 0.088] as const, MUCK = [0.1, 0.062, 0.035] as const;
/** What the tyres throw up and leave behind: dug ground and lit soil and water in Graphics V2 and later, simple dots and stripes in V1. */
export class Effects {
  readonly group = new THREE.Group();
  private old: Simple; private rich?: Spray;
  constructor(private t: Terrain) { this.old = new Simple(t); this.group.add(this.old.group); }
  update(b: Motorcycle, dt: number, viewportH: number) {
    if (!GFX.on) return this.old.update(b, dt, viewportH);
    if (!this.rich) this.group.add((this.rich = new Spray(this.t)).group);
    this.rich.update(b, dt);
  }
  /** Every frame, riding or not. */
  look(eye: THREE.Vector3) { this.old.group.visible = !GFX.on; if (this.rich) { this.rich.group.visible = GFX.on; if (GFX.on) this.rich.look(eye); else FLUID.count = 0; } }
  clearTracks() { this.old.clearTracks(); this.rich?.clear(); }
}

/** Graphics V1's roost, dust and tyre tracks. */
class Simple {
  readonly group = new THREE.Group();
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private data = new Float32Array(MAX * 4); // size, alpha, age, life
  private col = new Float32Array(MAX * 3);
  private grav = new Float32Array(MAX);
  private next = 0;
  /** Wet dirt is darker, and so is the day. */
  private dim = 1;
  private points: THREE.Points;
  private tracks: Track[];
  private ruts: Rut[];

  constructor(private world: World) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('data', new THREE.BufferAttribute(this.data, 4));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { h: { value: 800 } },
      vertexShader: `attribute vec4 data; attribute vec3 color; varying vec4 c; uniform float h;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv;
          gl_PointSize = min(data.x*h/max(-mv.z,.3), 420.); c = vec4(color, data.y); }`,
      fragmentShader: `varying vec4 c; void main(){ float d = length(gl_PointCoord-.5)*2.; float a = c.a*smoothstep(1.,.25,d);
          if(a<.004) discard; gl_FragColor = vec4(c.rgb,a);
          #include <colorspace_fragment>
        }`,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.tracks = [new Track(0.055), new Track(0.075)];
    this.group.add(this.points, ...this.tracks.map((t) => t.mesh));
    this.ruts = [new Rut(world, 0.055), new Rut(world, 0.075)]; this.group.add(...this.ruts.map((t) => t.mesh));
  }

  private emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, alpha: number, life: number, grav: number, c: readonly number[], shade: number) {
    const i = this.next; this.next = (i + 1) % MAX;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3);
    this.data.set([size, alpha, 0, life], i * 4);
    shade *= this.dim; this.col.set([c[0] * shade, c[1] * shade, c[2] * shade], i * 3);
    this.grav[i] = grav;
  }

  update(b: Motorcycle, dt: number, viewportH: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.h.value = viewportH;
    const r = Math.random; this.dim = (1 - 0.55 * (this.world.mire?.wet ?? 0)) * (1 - 0.93 * Math.min(1, TIME.now * 1.25));
    b.wheels.forEach((w: Wheel, idx) => {
      const spd = Math.hypot(w.vx, w.vy);
      const slide = w.load > 0 ? Math.hypot(w.omega * w.spec.radius - w.vx, w.vy) : 0;
      const loose = w.surface.loose;
      const c = w.surface.color, P = w.contact, puddle = w.water > 0.03, boggy = !!w.surface.soft && w.sink > 0.025, soaked = (this.world.mire?.wet ?? 0) > 0.3;
      const wet = puddle || w.surface.name === 'Stream' || w.surface.name === 'Water';
      this.ruts[idx].add(P, b.heading, w.load > 40 && boggy && !b.crashed, w.sink);
      this.tracks[idx].add(P, w.normal, b.heading, w.load > 40 && !wet && !boggy && loose > 0.1 && !b.crashed, Math.min(1, 0.45 + slide * 0.1));
      if (w.load <= 0 || loose <= 0) return;
      if (wet) {
        // Water thrown out to both sides, higher the faster you hit it.
        const fast = Math.min(spd + Math.abs(slide) * 0.5, 28), up = P.y + 0.2 + (puddle ? w.sink + w.water - 0.2 : 0), hue = puddle ? MURK : SPRAY, much = puddle ? Math.min(1.6, 0.5 + w.water * 4) : 1;
        for (let q = fast * 14 * much * dt; q > r(); q--) {
          const s = (r() < 0.5 ? -1 : 1) * (0.5 + r()), k = fast * (0.1 + r() * 0.16);
          this.emit(P.x, up, P.z, b.vel.x * 0.45 - b.heading.z * s * k, k * (0.7 + r() * 0.9), b.vel.z * 0.45 + b.heading.x * s * k, 0.03 + r() * 0.07, 0.75, 1.1, 9.8, hue, 0.85 + r() * 0.3);
        }
        for (let q = fast * 1.6 * dt; q > r(); q--) this.emit(P.x, up, P.z, b.vel.x * 0.4 + (r() - 0.5) * 2, 0.6 + fast * 0.08, b.vel.z * 0.4 + (r() - 0.5) * 2, 0.5, 0.22, 0.7, -0.05, hue, 1);
        return;
      }
      if (boggy) { // mud thrown up and back, in lumps, more the faster the tyre spins
        const flung = w.omega * w.spec.radius - w.vx, fast = Math.min(Math.abs(flung) * 1.6 + spd * 0.35, 26), top = P.y + w.sink + 0.04;
        for (let q = fast * 5 * Math.min(1, w.sink / 0.07) * dt; q > r(); q--) {
          const s = 0.2 + r() * 0.6, side = (r() - 0.5) * (1.2 + fast * 0.1), back = Math.max(flung, spd * 0.25);
          this.emit(P.x, top, P.z, b.vel.x * 0.55 - b.heading.x * back * s - b.heading.z * side, 0.8 + fast * s * 0.42 * (0.4 + r()), b.vel.z * 0.55 - b.heading.z * back * s + b.heading.x * side, 0.035 + r() * r() * 0.1, 1, 1.4, 9.8, MUCK, 0.6 + r() * 0.7);
        }
        return;
      }
      // Roost: clods flung off a spinning tyre
      const spin = w.omega * w.spec.radius - w.vx;
      let n = Math.min(spin * 6 * loose, 45) * dt * 4;
      for (; n > r(); n--) {
        const s = 0.25 + r() * 0.5;
        this.emit(P.x, P.y + 0.03, P.z, b.vel.x * 0.4 - b.heading.x * spin * s + (r() - 0.5) * 2, 1 + spin * s * 0.55 * r() + r(), b.vel.z * 0.4 - b.heading.z * spin * s + (r() - 0.5) * 2, 0.03 + r() * 0.05, 1, 0.9, 9.8, c, 0.7);
      }
      // Dust hanging behind
      let d = soaked ? 0 : (Math.min(spd, 25) * 0.35 + slide * 3) * loose * dt * (idx ? 1.4 : 0.6);
      for (; d > r(); d--) this.emit(P.x + (r() - 0.5) * 0.2, P.y + 0.08, P.z + (r() - 0.5) * 0.2, b.vel.x * 0.18 + (r() - 0.5), 0.35 + r() * 0.7, b.vel.z * 0.18 + (r() - 0.5), 0.3 + r() * 0.3, 0.16 + Math.min(slide * 0.02, 0.16), 1.2 + r() * 1.1, -0.1, c, 1.7);
      // Landing puff
      if (w.load > 4500 && w.xd > 0.8 && !soaked) for (let i = 0; i < 3; i++) this.emit(P.x, P.y + 0.05, P.z, b.vel.x * 0.4 + (r() - 0.5) * 3, r() * 1.2, b.vel.z * 0.4 + (r() - 0.5) * 3, 0.35, 0.25 * loose, 1, 0, c, 1.6);
    });
    for (let i = 0; i < MAX; i++) {
      const o = i * 4;
      if (this.data[o + 1] <= 0) continue;
      const life = this.data[o + 3], age = (this.data[o + 2] += dt);
      if (age > life) { this.data[o + 1] = 0; continue; }
      const p = i * 3, clod = this.grav[i] > 1;
      this.vel[p + 1] -= this.grav[i] * dt;
      if (!clod) {
        const k = Math.exp(-dt * 1.8);
        this.vel[p] *= k; this.vel[p + 1] *= k; this.vel[p + 2] *= k;
        this.data[o] += dt * 0.7;
        this.data[o + 1] *= Math.exp((-dt * 2.6) / life);
        if (age > life * 0.8) this.data[o + 1] *= Math.exp(-dt * 12);
      }
      for (let a = 0; a < 3; a++) this.pos[p + a] += this.vel[p + a] * dt;
      if (clod && this.pos[p + 1] < this.world.heightAt(this.pos[p], this.pos[p + 2])) this.data[o + 1] = 0;
    }
    for (const n of ['position', 'data', 'color']) this.points.geometry.attributes[n].needsUpdate = true;
  }

  clearTracks() { for (const t of [...this.tracks, ...this.ruts]) t.clear(); }
}

/** A rut ploughed through mud: a dark trough with a shiny lip squeezed up each side. */
class Rut {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private N = 800; private i = 0; private on = false;
  private last = new THREE.Vector3(); private side = new THREE.Vector3(); private row = new Float32Array(21); private rowN = new Float32Array(21); private was = new Float32Array(21); private wasN = new Float32Array(21);
  constructor(private world: World, private half: number) {
    const g = new THREE.BufferGeometry(), idx: number[] = [], V = this.N * 14, col = new Float32Array(V * 4), shade = [0.9, 1, 0.7, 0.34, 0.7, 1, 0.9], solid = [0, 0.8, 1, 1, 1, 0.8, 0];
    for (let s = 0; s < this.N; s++) for (let c = 0; c < 6; c++) { const a = s * 14 + c; idx.push(a, a + 1, a + 7, a + 1, a + 8, a + 7); }
    for (let v = 0; v < V; v++) col.set([...MUCK.map((q) => q * 0.62 * shade[v % 7]), solid[v % 7]], v * 4);
    g.setIndex(idx); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(V * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(V * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    this.mesh = new THREE.Mesh(g, enhance(new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, roughness: 0.42, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 'plain'));
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 1;
  }
  add(p: THREE.Vector3, dir: THREE.Vector3, down: boolean, sink: number) {
    if (!down) { this.on = false; return; }
    const far = p.distanceTo(this.last);
    if (this.on && far < 0.12) return;
    this.side.set(-dir.z, 0, dir.x).normalize();
    // Across the rut: how far out (tyre half-widths), how high (share of the depth), which way the face leans.
    const lift = 0.012 + Math.min(sink, 0.16) * (0.34 + Math.random() * 0.3), S = this.side;
    for (let c = 0; c < 7; c++) {
      const [out, up, lean] = ACROSS[c], o = out * this.half * (1 + sink * 2.4), x = p.x + S.x * o, z = p.z + S.z * o;
      this.row.set([x, this.world.heightAt(x, z) + 0.012 + up * lift, z], c * 3); _ta.set(S.x * lean, 1, S.z * lean).normalize().toArray(this.rowN, c * 3);
    }
    if (this.on && far < 2.5) {
      const g = this.mesh.geometry.attributes, o = this.i * 42, P = g.position as THREE.BufferAttribute, Q = g.normal as THREE.BufferAttribute;
      P.array.set(this.was, o); P.array.set(this.row, o + 21); Q.array.set(this.wasN, o); Q.array.set(this.rowN, o + 21);
      P.needsUpdate = Q.needsUpdate = true; this.i = (this.i + 1) % this.N;
    }
    this.was.set(this.row); this.wasN.set(this.rowN); this.last.copy(p); this.on = true;
  }
  clear() { const P = this.mesh.geometry.attributes.position as THREE.BufferAttribute; P.array.fill(0); P.needsUpdate = true; this.on = false; }
}
const ACROSS = [[-3, 0, -0.7], [-1.75, 1, 0.1], [-1, 0.4, 1.4], [0, 0, 0], [1, 0.4, -1.4], [1.75, 1, -0.1], [3, 0, 0.7]];

/** Ring-buffer ribbon pressed into the ground behind a tyre. */
class Track {
  readonly mesh: THREE.Mesh;
  private N = 700;
  private pos = new Float32Array(this.N * 4 * 3);
  private alpha = new Float32Array(this.N * 4);
  private i = 0;
  private last = new THREE.Vector3();
  private side = new THREE.Vector3();
  private edge = [new THREE.Vector3(), new THREE.Vector3()];
  private lastA = 0;
  private on = false;

  constructor(private half: number) {
    const g = new THREE.BufferGeometry(), idx: number[] = [];
    for (let q = 0; q < this.N; q++) { const o = q * 4; idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: 'attribute float alpha; varying float a; void main(){ a = alpha; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float a; void main(){ gl_FragColor = vec4(.09,.055,.03, a); }',
    }));
    twoLooks(this.mesh.material as THREE.ShaderMaterial, () => ({ fragmentShader: 'varying float a; uniform float gNight; void main(){ gl_FragColor = vec4(vec3(.022,.014,.009)*(1.-.9*gNight), a*1.15);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  add(p: THREE.Vector3, n: THREE.Vector3, dir: THREE.Vector3, down: boolean, strength: number) {
    if (!down) { this.on = false; return; }
    if (this.on && p.distanceToSquared(this.last) < 0.05) return;
    const jump = p.distanceTo(this.last) > 3;
    this.side.copy(dir).cross(n).normalize().multiplyScalar(this.half);
    const a = _ta.copy(p).addScaledVector(n, 0.025).sub(this.side), b = _tb.copy(p).addScaledVector(n, 0.025).add(this.side);
    const al = strength * 0.5;
    if (this.on && !jump) {
      const o = this.i * 4;
      this.edge[0].toArray(this.pos, o * 3); this.edge[1].toArray(this.pos, (o + 1) * 3);
      a.toArray(this.pos, (o + 2) * 3); b.toArray(this.pos, (o + 3) * 3);
      this.alpha.set([this.lastA, this.lastA, al, al], o);
      this.i = (this.i + 1) % this.N;
      this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.alpha.needsUpdate = true;
    }
    this.edge[0].copy(a); this.edge[1].copy(b);
    this.lastA = al; this.last.copy(p); this.on = true;
  }
  clear() { this.alpha.fill(0); this.on = false; this.mesh.geometry.attributes.alpha.needsUpdate = true; }
}
const _ta = new THREE.Vector3(), _tb = new THREE.Vector3();
