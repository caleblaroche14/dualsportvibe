import * as THREE from 'three';
import { twoLooks } from '../graphics/materials';
import { waterV2 } from '../graphics/water';
import { HAZE } from '../graphics/settings';
import type { Wheel } from '../physics/motorcycle';
import { POOL, poolLevel, type Mire } from './mire';

/** Swap one piece of shader for another, and say so if it isn't there any more. */
const swap = (s: string, a: string, b: string) => { if (!s.includes(a)) throw new Error(`Puddles: water shader changed near "${a.slice(0, 40)}"`); return s.replace(a, () => b); };
const VERTEX = `attribute vec4 flow; uniform float fill; varying vec4 f; varying vec3 w; varying float far;
  void main(){ f = flow; vec4 p = modelMatrix*vec4(position,1.); p.y += flow.x + flow.y*fill; w = p.xyz; p = viewMatrix*p; far = -p.z; gl_Position = projectionMatrix*p; }`;
/** Where drops have just landed: x, z, when, how hard. Puddles spread a ring from each. */
export const RINGS = { clock: 0, next: 0, at: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -9, 0)), add(x: number, z: number, hard: number) { RINGS.at[RINGS.next].set(x, z, RINGS.clock, hard); RINGS.next = (RINGS.next + 1) % 8; } };
/** Rings and a wake spreading from each wheel. */
const WAKE = `uniform vec4 wheel[2], ring[8]; uniform float clock;
  vec2 wake(vec2 p){ vec2 g = vec2(0.); for (int i = 0; i < 2; i++) { vec2 o = p - wheel[i].xy; float l = length(o) + .001; g += o/l*sin(l*13. - clock*11.)*exp(-l*1.15)*wheel[i].z; }
    for (int i = 0; i < 8; i++) { float age = clock - ring[i].z; if (age < 1.1) { vec2 o = p - ring[i].xy; float l = length(o) + .001, d = l - age*.75; g += o/l*sin(d*55.)*exp(-d*d*130.)*(1. - age/1.1)*ring[i].w; } } return g; }`;

/** The puddles V2 water shader: the lake's, but brown, thick with mud, nearly still, and rippled by the wheels. */
export function puddleV2() {
  const v = waterV2(); let s = v.fragmentShader;
  s = swap(s, 'void main(){\n      bool stream', `uniform float gWind; ${WAKE}\n    void main(){\n      if (far > 170.) discard;\n      bool stream`);
  s = swap(s, 'g *= mix(.32, .55, calm)*(stream ? .8 : .42);', 'g *= .10 + .22*gWind; g += wake(w.xz)*.5;');
  s = swap(s, 'vec3(.018,.070,.078)', 'vec3(.105,.066,.036)');
  s = swap(s, '(stream ? 1.5 : gArt > .5 ? 1.5 : .95)', '11.');
  // V3's teal water and rings of foam are for lakes, not mud.
  s = swap(s, 'if (gArt > .5) { body', 'if (false) { body'); s = swap(s, 'if (!stream) { float ring', 'if (false) { float ring');
  s = swap(s, 'float foam = stream', 'float foam = false');
  s = swap(s, 'if (known) { float lap', 'if (false) { float lap');
  // The ground grid is coarse, so the bare waterline would be a row of straight cuts: thin it out raggedly instead.
  s = swap(s, 'cover = max(cover, foam);', `
      #if LEVEL > 0
        if (known) cover *= smoothstep(0., .22, bed + (texture2D(gNoise, w.xz*.31).r - .5)*.30 + (texture2D(gNoise, w.xz*1.3).g - .5)*.14);
      #endif`);
  return { ...v, vertexShader: VERTEX, fragmentShader: s };
}
function material(fog: THREE.Fog) {
  return twoLooks(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { fill: { value: 0 }, clock: { value: 0 }, ring: { value: RINGS.at }, wheel: { value: [new THREE.Vector4(), new THREE.Vector4()] }, fogColor: { value: fog.color }, fogRange: { value: HAZE } },
    vertexShader: VERTEX,
    fragmentShader: `varying vec4 f; varying vec3 w; varying float far; uniform float gNight; uniform vec3 fogColor; uniform vec2 fogRange; ${WAKE}
      void main(){ if (far > 170.) discard;
        vec2 g = wake(w.xz)*.5; vec3 n = normalize(vec3(-g.x,1.,-g.y)), v = normalize(cameraPosition - w); float fres = .04 + .96*pow(1. - max(dot(n,v),0.),5.); vec3 r = reflect(-v, n);
        vec3 c = mix(vec3(.13,.085,.05), mix(vec3(.55,.64,.68), vec3(.10,.25,.48), smoothstep(0.,.7,r.y)), fres);
        c *= 1. - .95*smoothstep(0.,.8,gNight);
        gl_FragColor = vec4(mix(c, fogColor, smoothstep(fogRange.x, fogRange.y, far)), .9);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }), puddleV2);
}

/** Draws the water in every hollow. It's a flat sheet a little wider than the hollow, so the ground itself makes the shore, and the shore creeps out as it fills. */
export class Puddles {
  private mat: THREE.ShaderMaterial;
  constructor(private mire: Mire, fog: THREE.Fog) { this.mat = material(fog); }
  mesh(p: Float32Array): THREE.Mesh | undefined {
    if (!p.length) return undefined;
    const N = 26, RINGS = [0.5, 1.04], pos: number[] = [], flow: number[] = [], idx: number[] = [];
    for (let o = 0; o < p.length; o += POOL) {
      const [x, z, dx, dz, hl, wide, lip, depth] = p.subarray(o, o + POOL), base = pos.length / 3, low = poolLevel(0, depth, 0), rise = poolLevel(0, depth, 1) - low;
      const put = (a: number, b: number) => { pos.push(x + a * dx - b * dz, lip, z + a * dz + b * dx); flow.push(low, rise, 0, 0); };
      put(0, 0);
      for (const r of RINGS) for (let q = 0; q < N; q++) put(Math.cos((q / N) * 2 * Math.PI) * hl * r, Math.sin((q / N) * 2 * Math.PI) * wide * r);
      for (let q = 0; q < N; q++) { const a = base + 1 + q, b = base + 1 + ((q + 1) % N); idx.push(base, b, a, a, b, a + N, b, b + N, a + N); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 4)); g.setIndex(idx);
    const m = new THREE.Mesh(g, this.mat); m.renderOrder = 3; // after the tracks, which end up under water
    return m;
  }
  update(dt: number, wheels?: Wheel[]) {
    const u = this.mat.uniforms; u.fill.value = this.mire.fill; u.clock.value = RINGS.clock += dt;
    wheels?.forEach((w, i) => { const q = u.wheel.value[i] as THREE.Vector4, on = w.water > 0.01 ? Math.min(1, 0.15 + Math.abs(w.vx) * 0.12 + Math.abs(w.omega * w.spec.radius - w.vx) * 0.1) : 0; if (on) { q.x = w.contact.x; q.y = w.contact.z; } q.z += (on - q.z) * Math.min(1, dt * (on ? 9 : 1.1)); });
  }
  dispose() { this.mat.dispose(); }
}
