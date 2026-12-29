import * as THREE from 'three';
import { FLUID } from '../graphics/fluid';
import { SOILS } from '../graphics/art';
import { AIR } from '../graphics/glsl';
import { enhance, G } from '../graphics/materials';
import { level } from '../graphics/settings';
import { PHONE } from '../phone';
import type { Motorcycle, Wheel } from '../physics/motorcycle';
import { clamp, smoothstep } from '../physics/math';
import { Dig } from '../world/dig';
import { RINGS } from '../world/puddles';
import type { Terrain } from '../world/terrain';

/** What a tyre does to each kind of ground: how deep it presses (m), how deep it can dig, how quickly, how steep the soil stands, its colour (see TINT), and how much of it lifts in lumps rather than crumbs. */
interface Soil { press: number; max: number; bite: number; steep: number; tint: number; lumps: number }
const SOIL: Record<string, Soil> = {
  Grass: { press: 0.004, max: 0.075, bite: 0.55, steep: 1.3, tint: 0, lumps: 0.5 },
  'Packed dirt': { press: 0.008, max: 0.1, bite: 0.8, steep: 0.95, tint: 0, lumps: 0.3 },
  Sand: { press: 0.036, max: 0.15, bite: 1.4, steep: 0.62, tint: 2, lumps: 0.02 },
  Gravel: { press: 0.012, max: 0.08, bite: 0.8, steep: 0.72, tint: 3, lumps: 0.3 },
  Mud: { press: 0.02, max: 0.24, bite: 1.5, steep: 1.5, tint: 1, lumps: 0.55 },
  'Soft dirt': { press: 0.02, max: 0.2, bite: 1.3, steep: 0.85, tint: 0, lumps: 0.3 },
};
const CLODS = PHONE ? 130 : 420, CRUMBS = PHONE ? 450 : 2400, PUFFS = PHONE ? 60 : 150, DROPS = FLUID.max;
const FLYING = 1, LYING = 2;

/** Pieces of soil, each a real lump of geometry that's lit and shaded like everything else. */
class Lumps {
  readonly mesh: THREE.InstancedMesh; private look: THREE.InstancedBufferAttribute;
  /** x y z, velocity, size, age, how long it lies, spin. */
  p: Float32Array; v: Float32Array; size: Float32Array; age: Float32Array; state: Uint8Array; spin: Float32Array; sticky: Uint8Array; next = 0; private check = 0; live = 0;
  constructor(private n: number, detail: number, rough: number, private rest: number, private crumbs: boolean) {
    const g = lump(detail, rough); this.look = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); g.setAttribute('look', this.look);
    this.mesh = new THREE.InstancedMesh(g, soilMaterial(), n); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.castShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); (this.mesh.instanceMatrix.array as Float32Array).fill(0);
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.size = new Float32Array(n); this.age = new Float32Array(n); this.state = new Uint8Array(n); this.spin = new Float32Array(n * 3); this.sticky = new Uint8Array(n);
  }
  /** `soil`: colour of the earth here, below 0 if it follows the land. */
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, tint: number, soil: number, wet: number, sticky: boolean) {
    const i = this.next, o = i * 3; this.next = (i + 1) % this.n;
    this.p[o] = x; this.p[o + 1] = y; this.p[o + 2] = z; this.v[o] = vx; this.v[o + 1] = vy; this.v[o + 2] = vz; this.size[i] = size; this.age[i] = 0; this.state[i] = FLYING; this.sticky[i] = +sticky;
    for (let k = 0; k < 3; k++) this.spin[o + k] = Math.random() * 6.28;
    this.look.setXYZW(i, soil, tint, wet, Math.random()); this.look.needsUpdate = true;
  }
  update(dt: number, dig: Dig, wheels: readonly Wheel[]) {
    const M = this.mesh.instanceMatrix.array as Float32Array; let any = 0; this.check = (this.check + 1) % 8;
    for (let i = 0; i < this.n; i++) {
      if (!this.state[i]) continue;
      const o = i * 3, s = this.size[i], age = (this.age[i] += dt); any++;
      if (this.state[i] === FLYING) {
        // Small pieces are slowed more by the air.
        const v = Math.hypot(this.v[o], this.v[o + 1], this.v[o + 2]), k = Math.exp((-dt * 0.0011 * v) / s);
        this.v[o] *= k; this.v[o + 2] *= k; this.v[o + 1] = this.v[o + 1] * k - 9.81 * dt;
        for (let a = 0; a < 3; a++) { this.p[o + a] += this.v[o + a] * dt; this.spin[o + a] += dt * v * (2.2 + a); }
        const y = dig.ground(this.p[o], this.p[o + 2]) + s * 0.25;
        if (this.p[o + 1] < y) {
          this.p[o + 1] = y; const down = -this.v[o + 1];
          if (down > 0.9 && !this.sticky[i] && age < 4) { this.v[o + 1] = down * (0.12 + Math.random() * 0.22); const f = 0.35 + Math.random() * 0.3; this.v[o] = this.v[o] * f + (Math.random() - 0.5) * down * 0.3; this.v[o + 2] = this.v[o + 2] * f + (Math.random() - 0.5) * down * 0.3; }
          else {
            dig.drop(this.p[o], this.p[o + 2], s * (this.crumbs ? 0.75 : 0.45)); this.age[i] = 0; this.state[i] = LYING;
            if (this.crumbs && Math.random() < 0.55) { this.state[i] = 0; M.fill(0, i * 16, i * 16 + 16); continue; } // lost in the soil
          }
        } else if (age > 7) { this.state[i] = 0; M.fill(0, i * 16, i * 16 + 16); continue; }
      } else {
        if (age > this.rest * (0.6 + 0.8 * ((i * 0.618) % 1))) { this.size[i] = s - dt * s * 0.9; if (this.size[i] < 0.0015) { this.state[i] = 0; M.fill(0, i * 16, i * 16 + 16); continue; } }
        else if ((i & 7) !== this.check) continue;
        for (const w of wheels) if (w.load > 60 && Math.abs(w.vx) + Math.abs(w.omega) > 0.4 && Math.hypot(w.contact.x - this.p[o], w.contact.z - this.p[o + 2]) < 0.07) { this.state[i] = 0; } // squashed flat
        if (!this.state[i]) { M.fill(0, i * 16, i * 16 + 16); continue; }
        this.p[o + 1] = dig.ground(this.p[o], this.p[o + 2]) + s * 0.25;
      }
      _q.setFromEuler(_e.set(this.spin[o], this.spin[o + 1], this.spin[o + 2])); const z = this.size[i]; _s.set(z, z * (this.state[i] === LYING && this.sticky[i] ? 0.6 : 1), z);
      if (this.state[i] === FLYING && this.crumbs) { // a grain in flight blurs along its path
        _v.set(this.v[o], this.v[o + 1], this.v[o + 2]); const sp = _v.length(); if (sp > 2) { _q.setFromUnitVectors(_x, _v.multiplyScalar(1 / sp)); _s.x = z * Math.min(1.5, 1 + sp * 0.03); }
      }
      _m.compose(_p.set(this.p[o], this.p[o + 1], this.p[o + 2]), _q, _s).toArray(M, i * 16);
    }
    if (any || this.live) this.mesh.instanceMatrix.needsUpdate = true; this.live = any; this.mesh.visible = any > 0;
  }
  clear() { this.state.fill(0); (this.mesh.instanceMatrix.array as Float32Array).fill(0); this.mesh.instanceMatrix.needsUpdate = true; }
}
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _x = new THREE.Vector3(1, 0, 0), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();

/** A sphere knocked about until it looks like a bit of earth. */
function lump(detail: number, rough: number) {
  const g = new THREE.IcosahedronGeometry(1, detail), P = g.attributes.position, V = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { V.fromBufferAttribute(P, i); const a = Math.sin(V.x * 3.1 + 1.3) * Math.sin(V.y * 2.7 + 0.4) * Math.sin(V.z * 3.7 + 2.2) + 0.45 * Math.sin(V.x * 7.3) * Math.sin(V.y * 8.1 + 1) * Math.sin(V.z * 6.7 + 2); V.multiplyScalar(1 + a * rough); V.y *= 0.82; P.setXYZ(i, V.x, V.y, V.z); }
  g.deleteAttribute('uv'); g.computeVertexNormals(); return g;
}
/** Coloured like the ground it came from: earth, mud, sand or stones. */
function soilMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }); m.userData.key = 'soil';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 look; varying vec4 vLook; varying vec3 vOwn; varying vec2 vSpot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLook = look; vOwn = position; vSpot = instanceMatrix[3].xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vLook; varying vec3 vOwn; varying vec2 vSpot; float gWetSoil = 0.;').replace('#include <color_fragment>', `#include <color_fragment>
      { float n = texture2D(gNoise, vOwn.xy*.21 + vOwn.z*.13 + vLook.w).r*.6 + texture2D(gNoise, vOwn.zy*.55 + vLook.w*3.).g*.4, land = texture2D(gNoise, vSpot*.0011+.3).g, soil = vLook.x < 0. ? clamp(.05 + land*.7, 0., 1.) : clamp(vLook.x + (land-.5)*.35, 0., 1.);
        vec3 c = mix(gSoil(soil,false), gSoil(soil,true), .18 + .30*smoothstep(.4,.6,n))*vec3(1.06,.83,.66)*.72;
        if (vLook.y > 2.5) c = mix(gSoil(mix(soil,1.,.6),true), vec3(.30,.27,.235), .5)*(.65 + .5*vLook.w); else if (vLook.y > 1.5) c = vec3(.50,.40,.26); else if (vLook.y > .5) c = vec3(.112,.072,.042);
        diffuseColor.rgb = c*(.45 + 1.05*smoothstep(.28,.72,n))*(.82 + .36*vLook.w)*(1. - .42*vLook.z); gWetSoil = vLook.z; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .34, gWetSoil);');
  };
  return enhance(m, 'plain');
}

/** Everything thrown up by the tyres in Graphics V2 and later, and the marks they leave. */
export class Spray {
  readonly group = new THREE.Group(); readonly dig: Dig;
  private clods = new Lumps(CLODS, 2, 0.42, 22, false); private crumbs = new Lumps(CRUMBS, 1, 0.3, 9, true);
  private dust: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>; private dustAt = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4); private dustLook = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4); private dustV = new Float32Array(PUFFS * 5); private dustNext = 0;
  /** x y z, velocity, radius, age, muddy. */
  private drops = new Float32Array(DROPS * 9); private dropNext = 0; private rung = 0;
  private was = [new THREE.Vector3(), new THREE.Vector3()]; private on = [false, false]; private gone = [0, 0]; private rolled = [0, 0]; private clock = 0; private land = [0, 0, 0, 0];

  constructor(private t: Terrain) {
    this.dig = new Dig(t);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('at', this.dustAt); g.setAttribute('look', this.dustLook); g.instanceCount = PUFFS;
    // Each puff is a ball of dust with ragged edges, brighter on the side the sun is on, and thin where it meets the ground.
    this.dust = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: G,
      vertexShader: `attribute vec4 at, look; varying vec4 k; varying vec2 q; varying vec3 w; varying float r;
        void main(){ vec4 c = viewMatrix*vec4(at.xyz,1.); q = position.xy; k = look; r = at.w; c.xy += q*at.w; w = at.xyz + (transpose(mat3(viewMatrix))*vec3(q*at.w,0.)); gl_Position = at.w <= 0. || c.z > -.2 ? vec4(0.,0.,2.,1.) : projectionMatrix*c; }`,
      fragmentShader: `varying vec4 k; varying vec2 q; varying vec3 w; varying float r; ${AIR} ${SOILS}
        void main(){ float d = dot(q,q); if (d >= 1.) discard; vec2 u = q*.16 + k.w; float n = texture2D(gPuffs, u).r*.6 + texture2D(gPuffs, u*2.6 + .3).r*.4, a = smoothstep(0., .75, (1.-d) + (n-.55)*.9)*k.y;
          if (a < .004) discard; vec3 v = w - cameraPosition; vec3 N = normalize(vec3(q, sqrt(1.-d)) + vec3(0.,0.,.4)); N = transpose(mat3(viewMatrix))*N;
          float land = texture2D(gNoise, w.xz*.0011+.3).g, soil = k.x < 0. ? clamp(.05 + land*.7, 0., 1.) : clamp(k.x + (land-.5)*.35, 0., 1.), lit = max(dot(N, gSun)*.6 + .4, 0.)*(.55 + .75*n);
          vec3 c = k.z > 4.5 ? vec3(.50,.40,.30) : k.z > 3.5 ? vec3(.62,.72,.76) : mix(gSoil(soil,true), k.z > 2.5 ? vec3(.42,.40,.37) : k.z > 1.5 ? vec3(.60,.50,.35) : gSoil(soil,true), .8)*vec3(1.04,.87,.70); if (k.z > 3.5) lit = lit*.7 + .25; float through = pow(max(dot(normalize(v), gSun), 0.), 5.);
          c *= gGloam()*(vec3(1.18,1.10,.95)*lit*gShade(w.xz) + vec3(.42,.42,.44) + vec3(1.,.8,.5)*through*.5*gShade(w.xz));
          gl_FragColor = vec4(gHaze(c, v, 4000.), a*smoothstep(.2,1.1,length(v)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    this.dust.frustumCulled = false; this.dust.renderOrder = 5;
    this.group.add(this.dig.group, this.clods.mesh, this.crumbs.mesh, this.dust, FLUID.plain);
  }

  /** Soil's colour here, and -1 if it follows the land. */
  private earth(x: number, z: number) { return this.t.lane?.(x, z, this.land) ? this.land[3] : -1; }

  update(b: Motorcycle, dt: number) {
    const mire = this.t.mire, wet = mire.wet, r = Math.random; this.clock += dt;
    FLUID.plain.visible = !level.post();
    b.wheels.forEach((w: Wheel, i) => this.wheel(b, w, i as 0 | 1, dt, wet, r));
    this.clods.update(dt, this.dig, b.wheels); this.crumbs.update(dt, this.dig, b.wheels); this.fly(dt); this.float(dt);
  }

  private wheel(b: Motorcycle, w: Wheel, i: 0 | 1, dt: number, wet: number, r: () => number) {
    const P = w.contact, R = w.spec.radius, half = (w.spec.tube ?? (i ? 0.058 : 0.043)) * 1.02, soil = SOIL[w.surface.name], spin = w.omega * R - w.vx, slide = Math.hypot(spin, w.vy), spd = Math.hypot(w.vx, w.vy), was = this.was[i], down = w.load > 40 && !b.crashed;
    this.rolled[i] += w.omega * R * dt;
    const up = _u.copy(w.normal), f = _f.copy(b.heading); f.addScaledVector(up, -f.dot(up)).normalize(); const side = _r.crossVectors(f, up);
    const pool = w.water > 0.03, stream = w.surface.name === 'Stream' || w.surface.name === 'Water', hit = clamp(w.load / 1300, 0, 1.6), soaked = clamp(wet * 1.2 + (w.water > 0 ? 0.6 : 0), 0, 1);
    // ---- the ground gives way
    if (down && soil && dt > 0) {
      const hop = Math.hypot(P.x - was.x, P.z - was.z), go = this.on[i] && hop < 2.5 && hop < spd * dt * 3 + 0.4; // otherwise it has just landed, or been put back
      const soft = !!w.surface.soft, stay = Math.min(dt, 0.13 / Math.max(spd, 0.01)), over = clamp(this.dig.drawn(P.x, P.z) - this.t.heightAt(P.x, P.z), 0, soft ? 0.05 : 0.02);
      const press = (soil.press * (0.5 + 0.5 * hit) + w.sink + (soft ? 0 : 0.014 * soaked) + over), max = Math.max(soil.max * (1 + 0.3 * soaked), press), eat = slide > 0.7 ? soil.bite * 0.12 * slide * stay * hit : 0;
      const x0 = go ? was.x : P.x, z0 = go ? was.z : P.z, slip = slide / (spd + 0.7);
      const thrown = this.dig.carve({ x0, z0, x1: P.x, z1: P.z, half, press: Math.min(press, max), eat, max, heap: 0.75 - 0.35 * smoothstep(1, 8, spin), steep: soil.steep + 0.5 * soaked, fresh: clamp(0.32 + slip * 0.9 + (soft ? 0.4 : 0), 0, 1), tread: slip < 0.22 ? this.rolled[i] : undefined, wheel: i });
      this.gone[i] = this.gone[i] * 0.8 + thrown * 0.2; was.copy(P); this.on[i] = true;
    } else this.on[i] = false;
    if (w.load <= 0 || dt <= 0) return;

    // ---- water
    if (pool || stream) this.splash(b, w, i, dt, pool, f, side, spd, spin, half);
    if (!soil || (pool && !w.surface.soft)) return;

    // ---- soil thrown off the tread
    const sticky = soil.tint === 1 || (soaked > 0.35 && soil.tint < 2), tint = sticky && w.surface.soft ? 1 : soil.tint, earth = this.earth(P.x, P.z), beat = 0.35 + 1.3 * Math.abs(Math.sin(this.rolled[i] * 9.5)) * r();
    const throwing = spin > 0.8 ? spin * 120 * w.surface.loose * hit * (w.surface.soft ? 1.5 : 1) : 0, carried = sticky ? Math.min(spd, 24) * 5 * (w.surface.soft ? 1.4 : 0.35) : Math.min(spd, 24) * 0.7 * w.surface.loose;
    for (let q = Math.min(throwing * beat + carried, PHONE ? 300 : 1500) * dt; q > r(); q--) {
      // Dirt leaves the back of the tyre along its tread, soon after it lets go of the ground. Mud hangs on for longer.
      const rough = r() < throwing / (throwing + carried + 0.01), th = rough ? 0.1 + 0.85 * r() ** 1.8 : 0.15 + (sticky ? 1.35 : 0.5) * r(), e = rough ? 0.32 + 0.62 * r() : 0.35 + 0.5 * r(), s = Math.max(w.omega * R, 0) * e, out = (r() + r() - 1) * (0.5 + s * 0.13), wide = (r() - 0.5) * 2 * half;
      const back = R * Math.sin(th), high = R * (1 - Math.cos(th)) + 0.015 - w.sink * 0.3, a = -s * Math.cos(th), u = s * Math.sin(th) + 0.25 + r() * 0.5, k = e * (rough ? 1 : 0.9);
      this.toss(P.x - f.x * back + side.x * wide + up.x * high, P.y + up.y * high - f.y * back, P.z - f.z * back + side.z * wide + up.z * high, b.vel.x * k + f.x * a + side.x * out + up.x * u, b.vel.y * k + f.y * a + up.y * u, b.vel.z * k + f.z * a + side.z * out + up.z * u, soil, tint, earth, soaked, sticky, r);
    }
    // ---- soil shoved aside or ahead by a sliding or locked tyre
    const shove = Math.max(0, Math.abs(w.vy) - 0.5) + Math.max(0, -spin - 0.8) * 0.8;
    for (let q = Math.min(shove * 80 * w.surface.loose * hit, 600) * dt; q > r(); q--) {
      const k = 0.35 + 0.55 * r(), l = Math.max(spd, 0.1), j = (r() - 0.5) * 1.4;
      this.toss(P.x + side.x * half * Math.sign(w.vy), P.y + 0.015, P.z + side.z * half * Math.sign(w.vy), (f.x * w.vx + side.x * w.vy) * k + side.x * j, 0.5 + (0.1 + 0.28 * r()) * l * r(), (f.z * w.vx + side.z * w.vy) * k + side.z * j, soil, tint, earth, soaked, sticky, r);
    }
    // A hard landing knocks a ring of it loose.
    if (w.load > 4200 && w.xd > 0.8) for (let q = 60 * dt * 60 * 0.12; q > r(); q--) { const a = r() * 6.28, v = 0.6 + r() * 2.2; this.toss(P.x, P.y + 0.02, P.z, b.vel.x * 0.35 + Math.cos(a) * v, 0.6 + r() * 1.6, b.vel.z * 0.35 + Math.sin(a) * v, soil, tint, earth, soaked, sticky, r); }

    // ---- dust, when it's dry
    const dry = clamp(1 - soaked * 2.2, 0, 1) * (tint === 1 ? 0 : soil === SOIL.Grass ? 0.25 : 1);
    if (dry > 0) for (let q = (Math.min(spd, 25) * 0.42 * (i ? 1.3 : 0.5) + Math.min(slide, 14) * 1.7 + (w.load > 4200 && w.xd > 0.8 ? 60 : 0)) * w.surface.loose * dry * dt; q > r(); q--) this.puff(P.x + (r() - 0.5) * 0.15 - f.x * 0.15, P.y + 0.06, P.z + (r() - 0.5) * 0.15 - f.z * 0.15, b.vel.x * 0.22 - f.x * Math.max(spin, 0) * 0.25 + (r() - 0.5) * 0.9, 0.3 + r() * 0.6 + Math.min(slide, 10) * 0.05, b.vel.z * 0.22 - f.z * Math.max(spin, 0) * 0.25 + (r() - 0.5) * 0.9, 0.1 + r() * 0.12, 0.08 + Math.min(slide * 0.014, 0.13) + r() * 0.04, 1.3 + r() * 1.6, earth, soil.tint);
  }

  private toss(x: number, y: number, z: number, vx: number, vy: number, vz: number, s: Soil, tint: number, earth: number, wet: number, sticky: boolean, r: () => number) {
    const big = r() < s.lumps * 0.42, size = big ? 0.0075 + 0.019 * r() ** 2.6 : 0.0022 + 0.0068 * r() ** 2;
    (big ? this.clods : this.crumbs).add(x, y, z, vx * (big ? 0.88 : 1), vy, vz * (big ? 0.88 : 1), size, tint, earth, tint === 1 ? 0.45 + 0.55 * wet : wet, sticky);
  }

  /** Sheets thrown to the sides, a tail off the back of the tyre, and droplets everywhere. */
  private splash(b: Motorcycle, w: Wheel, i: number, dt: number, pool: boolean, f: THREE.Vector3, side: THREE.Vector3, spd: number, spin: number, half: number) {
    const r = Math.random, P = w.contact, deep = pool ? clamp(w.water / 0.12, 0.35, 2.4) : 1, top = P.y + (pool ? w.water : 0.12), fast = Math.min(spd + Math.max(spin, 0) * 0.35, 26), mud = pool ? 0.86 : 0.06, t = this.clock, few = PHONE ? 0.35 : 1;
    const v = b.vel;
    for (let q = Math.min(fast * 260 * deep, 3400) * few * dt; q > r(); q--) {
      // Neighbouring drops leave in nearly the same direction, so they hang together as a sheet that tears into strings.
      // The front tyre pushes its sheet along ahead of it, where you can see it from the saddle.
      const s = r() < 0.5 ? -1 : 1, wave = Math.sin(t * 31 + s * 2 + i) * 0.5 + Math.sin(t * 73 + s * 5) * 0.3, lift = 0.35 + 0.55 * r(), k = Math.min(fast, 14) * (0.34 + 0.16 * wave) * (0.75 + 0.4 * lift), along = i ? 0.25 + 0.35 * r() : 0.6 + 0.8 * r(), late = r() * dt;
      this.drop(P.x + side.x * s * half * 1.3 - v.x * late, top + 0.01, P.z + side.z * s * half * 1.3 - v.z * late, v.x * along * 0.8 + side.x * s * k * (1.25 - lift * 0.5), k * lift * 1.8 + 0.35, v.z * along * 0.8 + side.z * s * k * (1.25 - lift * 0.5), r() < 0.1 ? 0.009 + 0.014 * r() : 0.0028 + 0.0065 * r() ** 1.6, mud);
    }
    // The finest of it hangs as mist.
    for (let q = Math.max(0, fast - 3) * 3.2 * deep * dt; q > r(); q--) { const s = r() < 0.5 ? -1 : 1, k = Math.min(fast, 14) * (0.08 + 0.2 * r()); this.puff(P.x + side.x * s * half, top + 0.05, P.z + side.z * s * half, v.x * 0.4 + side.x * s * k, 0.4 + k * (0.5 + 0.7 * r()), v.z * 0.4 + side.z * s * k, 0.10 + 0.1 * r(), 0.10 + 0.012 * fast, 0.45 + 0.4 * r(), -1, pool ? 5 : 4); }
    const s0 = Math.max(w.omega * w.spec.radius, 0);
    for (let q = Math.min(s0 * 80 * deep, 1000) * few * dt; q > r(); q--) { // off the tread
      const th = 0.15 + 1.25 * r() ** 1.5, e = 0.45 + 0.4 * r(), s = s0 * e, R = w.spec.radius, back = R * Math.sin(th), wide = (r() - 0.5) * 2 * half;
      this.drop(P.x - f.x * back + side.x * wide, Math.max(top, P.y + R * (1 - Math.cos(th))) + 0.01, P.z - f.z * back + side.z * wide, v.x * e - f.x * s * Math.cos(th) + side.x * (r() - 0.5) * 0.9, s * Math.sin(th) + 0.3, v.z * e - f.z * s * Math.cos(th) + side.z * (r() - 0.5) * 0.9, 0.003 + 0.009 * r() ** 2, mud);
    }
  }
  private drop(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, mud: number) { this.drops.set([x, y, z, vx, vy, vz, size, 0.0001, mud], this.dropNext * 9); this.dropNext = (this.dropNext + 1) % DROPS; }
  private fly(dt: number) {
    const D = this.drops, out = FLUID.data, mire = this.t.mire; let n = 0;
    for (let i = 0; i < DROPS; i++) {
      const o = i * 9; if (!D[o + 7]) continue;
      D[o + 7] += dt; const v = Math.hypot(D[o + 3], D[o + 4], D[o + 5]), k = Math.exp((-dt * 0.0009 * v) / D[o + 6]);
      D[o + 3] *= k; D[o + 5] *= k; D[o + 4] = D[o + 4] * k - 9.81 * dt; D[o] += D[o + 3] * dt; D[o + 1] += D[o + 4] * dt; D[o + 2] += D[o + 5] * dt;
      if (D[o + 4] < 0) {
        const low = this.dig.drawn(D[o], D[o + 2]), top = mire.waterAt(D[o], D[o + 2]);
        if (D[o + 1] < Math.max(low, top) || D[o + 7] > 4) { if (top > low && D[o + 6] > 0.008 && this.clock - this.rung > 0.05) { this.rung = this.clock; RINGS.add(D[o], D[o + 2], 0.35); } D[o + 7] = 0; continue; }
      }
      const e = n++ * 8; out[e] = D[o]; out[e + 1] = D[o + 1]; out[e + 2] = D[o + 2]; out[e + 3] = D[o + 6]; out[e + 4] = D[o + 3]; out[e + 5] = D[o + 4]; out[e + 6] = D[o + 5]; out[e + 7] = D[o + 8];
    }
    FLUID.count = n; FLUID.send();
  }
  private puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, thick: number, life: number, earth: number, tint: number) {
    const i = this.dustNext; this.dustNext = (i + 1) % PUFFS; this.dustAt.setXYZW(i, x, y, z, size); this.dustLook.setXYZW(i, earth, 0, tint, Math.random()); this.dustV.set([vx, vy, vz, life, thick], i * 5);
  }
  private float(dt: number) {
    const A = this.dustAt.array, V = this.dustV, K = this.dustLook.array, blow = 0.3 + 3 * G.gWind.value, wx = G.gBreeze.value.x * blow, wz = G.gBreeze.value.y * blow; let any = false;
    for (let i = 0; i < PUFFS; i++) {
      const o = i * 4, v = i * 5; if (A[o + 3] <= 0) continue; any = true;
      const left = (V[v + 3] -= dt); if (left <= 0) { A[o + 3] = 0; continue; }
      const k = Math.exp(-dt * 1.9); V[v] = wx + (V[v] - wx) * k; V[v + 1] = V[v + 1] * k + 0.05 * dt; V[v + 2] = wz + (V[v + 2] - wz) * k; for (let a = 0; a < 3; a++) A[o + a] += V[v + a] * dt;
      A[o + 3] += dt * (0.35 + 0.5 / (1 + A[o + 3])); V[v + 4] *= Math.exp(-dt * 0.75); K[o + 1] = Math.min(K[o + 1] + dt * 3, V[v + 4]) * Math.min(1, left * 1.6);
    }
    this.dust.visible = any; this.dustAt.needsUpdate = this.dustLook.needsUpdate = true;
  }
  /** Bring the ground near the eye into shape. */
  look(eye: THREE.Vector3) { this.dig.update(eye); }
  /** Smooth everything over. */
  clear() { this.dig.clear(); this.clods.clear(); this.crumbs.clear(); this.drops.fill(0); FLUID.count = 0; FLUID.send(); this.dustAt.array.fill(0); this.dustAt.needsUpdate = true; this.on = [false, false]; }
}
