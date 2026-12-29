import { PHONE } from '../phone';
import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { AIR } from '../graphics/glsl';
import { enhance, twoLooks } from '../graphics/materials';
import { GFX, HAZE, level } from '../graphics/settings';
import { hazeTint, sunLeft, sunTint, TIME } from '../graphics/time';
import { Birds } from './birds';
import type { Terrain } from './terrain';
import type { Plant } from './demoTrack';
import { mulberry } from './demoTrack';

const BLOCK = 128;
/** Sky, light and vegetation. */
export class Scenery {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight(0xffe6c0, 3.1);
  private sets: { mesh: THREE.InstancedMesh; plants: Plant[]; sink: number; x: number; z: number; see: number }[] = [];

  private time = { value: 0 };
  private fill = new THREE.HemisphereLight(0xc6d8ea, 0x75664a, 1.45);
  /** V2's sun: two shadow maps fitted to the view, sharp close by and reaching far out. */
  private sun2 = new SunLight(0xffdcab, 6.2);

  constructor(private scene: THREE.Scene, private terrain: Terrain, plants: Plant[], view = 420, clear = 0.26) {
    const horizon = this.horizon;
    scene.fog = new THREE.Fog(horizon, view * clear, view); HAZE.set(view * clear, view);
    this.group.add(this.fill, this.sun2);
    this.sun2.position.copy(SUN).multiplyScalar(100);
    this.sun2.shadow.bias = -0.0003; this.sun2.shadow.normalBias = 0.05; this.sun2.shadow.radius = 1.6;
    this.sun2.shadow.getCamera(0).userData.close = true; // lets the forest draw only what this one needs

    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.setScalar(PHONE ? 1024 : 2048);
    const c = s.shadow.camera;
    c.left = c.bottom = -26; c.right = c.top = 26; c.near = 1; c.far = 160;
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.03;
    this.group.add(s, s.target);

    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sunDir: { value: SUN }, horizon: { value: new THREE.Color(0xc9d6dc) }, haze: { value: horizon }, time: this.time },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `varying vec3 d; uniform vec3 sunDir, horizon, haze; uniform float time, gNight;
        float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.7; a*=.5; } return s; }
        // Heaped cloud: big shapes with smaller billows cut into them.
        float heap(vec2 p){ return smoothstep(.535,.65, fbm(p) + .3*(n(p*.35+9.)-.5)); }
        void main(){ vec3 v = normalize(d), L = normalize(sunDir); float y = max(v.y, 0.);
          vec3 c = mix(horizon, vec3(.10,.30,.68), pow(smoothstep(0.,.6,y), .55));
          float s = max(dot(v, L), 0.);
          c += vec3(1.,.8,.5)*(pow(s,10.)*.2 + pow(s,90.)*.35);
          vec3 disc = vec3(1.,.93,.78)*(smoothstep(.99955,.9998,s)*9. + pow(s,1400.)*2.5);
          // High thin streaks, then heaped clouds lit from the sun's side.
          vec2 hi = v.xz/(y+.2), lo = v.xz/(y+.1)*1.15 + time*vec2(.006,.0025);
          float thin = smoothstep(.45,.85, fbm(hi*vec2(1.1,3.2)+time*.003)) * smoothstep(.05,.3,y) * .22;
          c = mix(c, vec3(1.), thin);
          float a = heap(lo), up = smoothstep(.015,.16,y);
          float thick = a - heap(lo + L.xz*.16);
          vec3 lit = mix(vec3(.60,.66,.75), vec3(1.5,1.45,1.38), clamp(.6 + thick*.8 - smoothstep(.6,.85,fbm(lo))*.5, 0., 1.));
          lit += vec3(1.,.8,.55)*pow(s,14.)*(1.-a)*1.2; // bright edges near the sun
          lit = mix(horizon, lit, smoothstep(0.,.22,y));
          c = mix(c + disc*(1.-thin), lit, a*up*.96);
          c = mix(c, haze*(.35 + .65*exp(-y*3.5)) + c*.022, smoothstep(0.,.6,gNight));
          gl_FragColor = vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    twoLooks(sky.material, () => ({ vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position.z = gl_Position.w; }', fragmentShader: `varying vec3 d; ${AIR}
      void main(){ vec3 v = normalize(d); vec3 c = gSky(v); float s = dot(v, gSun);
        vec2 lo = v.xz/(max(v.y,0.)+.12)*1.15 + gDrift(); float open = 1. - gHeap(lo)*smoothstep(.01,.14,v.y);
        c += vec3(1.,.90,.72)*(smoothstep(.99955,.9998,s)*30. + pow(max(s,0.),1800.)*4.)*open*(1.-smoothstep(0.,.3,gNight));
        if (gNight > .5) { float dark = smoothstep(.55,1.,gNight)*open*(1.-gOver())*(1.-gSkies.z);
          // The moon, with its darker seas, then the stars.
          vec3 side = normalize(cross(gSun, vec3(0.,1.,0.))); vec2 m = vec2(dot(v,side), dot(v,cross(side,gSun)))/.021; float r = length(m), disc = smoothstep(1.,.94,r)*step(0.,s);
          c = mix(c, vec3(.92,.95,1.02)*(.62 + .55*smoothstep(.35,.62, texture2D(gNoise, m*.045 + .31).r))*(1.-.25*r*r), disc*dark);
          vec3 q = v*190., cell = floor(q), h = fract(sin(vec3(dot(cell,vec3(127.1,311.7,74.7)), dot(cell,vec3(269.5,183.3,246.1)), dot(cell,vec3(113.5,271.9,124.6))))*43758.5453);
          float star = smoothstep(.20,.0, length(fract(q) - .5 - (h-.5)*.55))*step(.965, h.x)*(.25 + 2.2*pow(h.y,6.))*(.8 + .2*sin(gTime*(2.+5.*h.z) + h.x*90.));
          c += mix(vec3(.75,.85,1.1), vec3(1.1,.95,.75), h.z)*star*dark*(1.-disc)*smoothstep(.02,.25,v.y)*.75; }
        gl_FragColor = vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
    sky.frustumCulled = false;
    sky.renderOrder = -1; // first, so hills beyond the dome still draw over it
    this.group.add(sky);
    this.sky = sky;

    const mat = enhance(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }), 'plain');
    const add = (kind: Plant['kind'], geo: THREE.BufferGeometry, sink: number, see = 260) => {
      // Split into blocks so only what is in view (and in the shadow window) gets drawn.
      const blocks = new Map<string, Plant[]>();
      for (const p of plants) if (p.kind === kind) {
        const k = `${Math.floor(p.x / BLOCK)},${Math.floor(p.z / BLOCK)}`, list = blocks.get(k);
        if (list) list.push(p); else blocks.set(k, [p]);
      }
      const col = new THREE.Color();
      for (const [k, list] of blocks) {
        const mesh = new THREE.InstancedMesh(geo, mat, list.length), [bx, bz] = k.split(',').map(Number);
        mesh.castShadow = true;
        list.forEach((p, i) => mesh.setColorAt(i, col.setScalar(0.78 + ((p.rot * 7.13) % 1) * 0.45)));
        this.sets.push({ mesh, plants: list, sink, x: (bx + 0.5) * BLOCK, z: (bz + 0.5) * BLOCK, see });
        this.group.add(mesh);
      }
    };
    add('pine', pine(), 0.15, view * 0.8);
    add('bush', blob(0x55622c, 0.55, 3), 0.1);
    add('rock', blob(0xa39d92, 0.5, 9), 0.3);
    this.settle(); this.look();
    this.group.add(this.birds.mesh);
    scene.add(this.group);
  }
  private sky: THREE.Mesh;
  /** Switch the lights over to the chosen look. */
  look() {
    this.sky.renderOrder = GFX.on ? 1 : -1; // V2 on: last, as far away as can be, so only the sky that shows is worked out
    const v2 = GFX.on, size = level.shadowSize(), s = this.sun2.shadow;
    this.sun.visible = this.fill.visible = !v2; this.sun2.visible = v2; this.sun2.castShadow = size > 0;
    s.camera.far = level.shadowFar();
    if (size && s.mapSize.x !== size) { s.mapSize.setScalar(size); s.map?.dispose(); s.map = null; }
    if (!v2) { s.map?.dispose(); s.map = null; }
  }
  private birds = new Birds();

  /** Re-seat everything on the ground (after an edit). */
  settle() {
    const d = new THREE.Object3D();
    for (const { mesh, plants, sink } of this.sets) {
      plants.forEach((p, i) => {
        d.position.set(p.x, this.terrain.heightAt(p.x, p.z) - sink * p.scale, p.z);
        d.rotation.set(0, p.rot, 0);
        d.scale.setScalar(p.scale);
        d.updateMatrix();
        mesh.setMatrixAt(i, d.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  /** Nothing grown properly stands in for these plants, so show them in every look. */
  keep = false;
  private shifted = 0;
  /** Slide all the plants along x, for the endless road. */
  slide(x: number) {
    for (const s of this.sets) { s.mesh.position.x = x; s.x += x - this.shifted; }
    this.shifted = x;
  }

  private horizon = new THREE.Color(0xc9d6dc);
  /** Sun, dusk or moon. The haze is one colour everywhere, so changing it changes the lot. */
  private hour() {
    const n = TIME.now, k = sunLeft(n), [r, g, b] = sunTint(n);
    this.sun2.color.setRGB(r, g, b); this.sun2.intensity = 6.2 * k; this.sun.color.setRGB(r, g, b); this.sun.intensity = 3.1 * k; this.fill.intensity = 1.45 * (0.04 + 0.96 * Math.pow(1 - n, 1.6));
    if (n) this.horizon.setRGB(...hazeTint(n)); else { this.horizon.setHex(0xc9d6dc); this.sun.color.setHex(0xffe6c0); this.sun2.color.setHex(0xffdcab); } this.birds.mesh.visible = n < 0.6;
  }

  /** Keep the shadow window and sky around the viewer. */
  follow(focus: THREE.Vector3, camera: THREE.Vector3, dt: number) {
    this.hour(); this.time.value += dt; this.birds.update(camera, dt);
    // Snap to shadow texels so edges don't crawl.
    const step = 52 / 2048 * 8;
    const f = this.sun.target.position.set(Math.round(focus.x / step) * step, focus.y, Math.round(focus.z / step) * step);
    this.sun.position.copy(f).addScaledVector(SUN, 80);
    this.sky.position.copy(camera);
    for (const s of this.sets) s.mesh.visible = (this.keep || !GFX.on) && Math.hypot(s.x - camera.x, s.z - camera.z) < s.see + BLOCK * 0.7;
  }
  dispose() {
    this.scene.remove(this.group);
    this.sun.shadow.dispose(); this.sun2.shadow.dispose(); this.birds.dispose();
    for (const { mesh } of this.sets) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); mesh.dispose(); }
  }
}

export const SUN = new THREE.Vector3(0.5, 0.62, 0.42).normalize();

function paint(g: THREE.BufferGeometry, color: number, jitter: number, seed: number) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3), c = new THREE.Color(), r = mulberry(seed);
  for (let i = 0; i < n; i += 3) {
    c.set(color).multiplyScalar(1 - jitter / 2 + r() * jitter);
    for (let k = 0; k < 3; k++) c.toArray(a, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function merge(list: THREE.BufferGeometry[]) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arrays = list.map((g) => g.attributes[name].array as Float32Array);
    const a = new Float32Array(arrays.reduce((s, x) => s + x.length, 0));
    let o = 0;
    for (const x of arrays) { a.set(x, o); o += x.length; }
    out.setAttribute(name, new THREE.BufferAttribute(a, 3));
  }
  return out;
}
function pine() {
  const parts = [paint(new THREE.CylinderGeometry(0.09, 0.17, 1.6, 6).translate(0, 0.8, 0).toNonIndexed(), 0x4a3524, 0.2, 1)];
  for (let i = 0; i < 4; i++) {
    const r = 1.35 - i * 0.29;
    parts.push(paint(new THREE.ConeGeometry(r, 1.75, 8).rotateY(i).translate(0, 1.85 + i * 0.95, 0).toNonIndexed(), 0x2c4526, 0.35, i + 2));
  }
  return merge(parts);
}
/** Blades fanning out of a patch, with optional flower heads on top. */
export function tuft(blades: number, tall: number, wide: number, lean: number, spread: number, greens: number[], heads: number[] = [], head = 0.05, joints = 0) {
  const r = mulberry(blades * 7), pos: number[] = [], col: number[] = [], c = new THREE.Color();
  const tri = (p: number[], hex: number, dark: number[]) => { pos.push(...p); for (const d of dark) { c.set(hex).multiplyScalar(d); col.push(c.r, c.g, c.b); } };
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * 6.28 + r(), d = spread * Math.sqrt(r()), x = Math.cos(a * 3.7) * d, z = Math.sin(a * 3.7) * d;
    const h = tall * (0.6 + r() * 0.6), out = lean * (0.5 + r()) * tall, cx = Math.cos(a), cz = Math.sin(a), sx = -cz * wide / 2, sz = cx * wide / 2, hex = greens[i % greens.length];
    if (joints) { // a blade that bows over in a smooth curve, narrowing to its tip; `joints` pieces long
      const at = (t: number) => { const o = out * t * t, up = h * (t - (lean > 0.6 ? 0.34 : 0.12) * t * t), w = (1 - t ** 2.2) * (0.75 + t); return [x + cx * o, up, z + cz * o, w]; }, lit = (t: number) => 0.42 + 0.78 * t;
      for (let k = 0; k < joints; k++) {
        const t0 = k / joints, t1 = (k + 1) / joints, [ax, ay, az, aw] = at(t0), [bx, by, bz, bw] = at(t1), A = [ax - sx * aw, ay, az - sz * aw], B = [ax + sx * aw, ay, az + sz * aw];
        if (k === joints - 1) tri([...A, ...B, bx, by, bz], hex, [lit(t0), lit(t0), lit(t1)]);
        else { const C = [bx + sx * bw, by, bz + sz * bw], D = [bx - sx * bw, by, bz - sz * bw]; tri([...A, ...B, ...C], hex, [lit(t0), lit(t0), lit(t1)]); tri([...A, ...C, ...D], hex, [lit(t0), lit(t1), lit(t1)]); }
      }
      if (heads.length) { const q = head, f = heads[i % heads.length], [tx, ty, tz] = at(1); tri([tx - q, ty, tz - q, tx + q, ty, tz - q, tx, ty + 0.02, tz + q], f, [1, 1, 1]); tri([tx - q, ty + q, tz, tx + q, ty + q, tz, tx, ty - q, tz], f, [0.9, 0.9, 0.7]); }
      continue;
    }
    const mx = x + cx * out * 0.45, mz = z + cz * out * 0.45, my = h * 0.75, tx = x + cx * out, tz = z + cz * out, ty = lean > 0.6 ? h * 0.6 : h;
    tri([x - sx * 0.6, 0, z - sz * 0.6, x + sx * 0.6, 0, z + sz * 0.6, mx + sx, my, mz + sz], hex, [0.55, 0.55, 0.95]);
    tri([x - sx * 0.6, 0, z - sz * 0.6, mx + sx, my, mz + sz, mx - sx, my, mz - sz], hex, [0.55, 0.95, 0.95]);
    tri([mx - sx, my, mz - sz, mx + sx, my, mz + sz, tx, ty, tz], hex, [0.95, 0.95, 1.15]);
    if (heads.length) { const q = head, f = heads[i % heads.length]; tri([tx - q, ty, tz - q, tx + q, ty, tz - q, tx, ty + 0.02, tz + q], f, [1, 1, 1]); tri([tx - q, ty + q, tz, tx + q, ty + q, tz, tx, ty - q, tz], f, [0.9, 0.9, 0.7]); }
  }
  const g = new THREE.BufferGeometry(), up = new Float32Array(pos.length);
  for (let i = 1; i < up.length; i += 3) up[i] = 1; // lit like the ground it grows from
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(up, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
function blob(color: number, r: number, seed: number) {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.8 + 0.4 * Math.abs(Math.sin(x * 7 + seed) * Math.cos(z * 6 - seed) + Math.sin(y * 9) * 0.3);
    p.setXYZ(i, x * k * 1.15, Math.max(y * k * 0.85, -0.1) + 0.1, z * k);
  }
  g.computeVertexNormals();
  return paint(g, color, 0.3, seed);
}
