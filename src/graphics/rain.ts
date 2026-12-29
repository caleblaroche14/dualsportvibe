import * as THREE from 'three';
import { PHONE } from '../phone';
import { G } from './materials';
import { GFX } from './settings';
import { AIR } from './glsl';
import type { Weather } from './weather';

const BOX = 16, DROPS = PHONE ? 2200 : 8000, SPOTS = 420, LIFE = 0.16;
const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 1, 3, 2]); return g; };

/** Falling rain, splashes where it lands, and bolts of lightning. */
export class Rain {
  readonly group = new THREE.Group();
  private u = { ...G, move: { value: new THREE.Vector3() }, streak: { value: new THREE.Vector3() }, px: { value: 0.001 }, clock: { value: 0 } };
  private drops: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private spots: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private bolt: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private at = new THREE.InstancedBufferAttribute(new Float32Array(SPOTS * 4).fill(-99), 4);
  private next = 0; private owed = 0;
  private was = new THREE.Vector3(); private vel = new THREE.Vector3(); private v = new THREE.Vector3(); private size = new THREE.Vector2();

  constructor() {
    const end = `#include <tonemapping_fragment>\n#include <colorspace_fragment>`, make = (g: THREE.InstancedBufferGeometry, vertexShader: string, fragmentShader: string) => {
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader, fragmentShader }));
      m.frustumCulled = false; m.renderOrder = 5; this.group.add(m); return m;
    };
    const g = quad(), seed = new Float32Array(DROPS * 3); for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 3));
    // Each drop falls through a box that travels with the eye, drawn as the line it covers while the shutter is open.
    this.drops = make(g, `attribute vec3 seed; uniform vec3 move, streak; uniform float px; varying float a; varying vec2 q;
      void main(){ q = position.xy; vec3 p = mod(seed*${BOX}. + move*(.85+.3*seed.x) - cameraPosition, ${BOX}.) - ${BOX / 2}.; float d = length(p), w = max(.0016, d*px*.6);
        vec3 side = normalize(cross(streak, p)); a = min(1., .0030/w)*smoothstep(${BOX / 2}., 7., d)*smoothstep(.5, 1.6, d);
        gl_Position = projectionMatrix*viewMatrix*vec4(cameraPosition + p + side*position.x*w + streak*position.y, 1.); }`,
    `varying float a; varying vec2 q; ${AIR} void main(){ gl_FragColor = vec4(gAir(vec3(0.,.1,1.))*1.35 + gFlash, a*.6*(1.-q.x*q.x)*smoothstep(0.,.3,q.y)*smoothstep(1.,.7,q.y)); ${'\n'}${end}\n}`);
    const s = quad(); this.at.setUsage(THREE.DynamicDrawUsage); s.setAttribute('at', this.at); s.instanceCount = SPOTS;
    this.spots = make(s, `attribute vec4 at; uniform float clock; varying float k; varying vec2 q;
      void main(){ k = (clock - at.w)/${LIFE}; q = position.xy; float r = .007 + .020*k; vec3 side = normalize(vec3(viewMatrix[0][0], 0., viewMatrix[2][0]));
        gl_Position = k > 1. || k < 0. ? vec4(0.,0.,2.,1.) : projectionMatrix*viewMatrix*vec4(at.xyz + side*position.x*r + vec3(0., position.y*r*1.3, 0.), 1.); }`,
    `varying float k; varying vec2 q; ${AIR} void main(){ float x = abs(q.x), arc = abs(q.y - (.15 + .85*x*x)*(1.-.3*k)); gl_FragColor = vec4(gAir(vec3(0.,.1,1.))*1.3, (1.-smoothstep(.05,.30,arc))*(1.-k)*.34*smoothstep(1.,.8,x)); ${'\n'}${end}\n}`);
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 10, 14), fog: false, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    this.bolt.frustumCulled = false; this.bolt.visible = false; this.group.add(this.bolt);
  }
  /** A jagged fork from the clouds down to the horizon, somewhere ahead. Returns its bearing. */
  strike(cam: THREE.PerspectiveCamera) {
    const f = cam.getWorldDirection(this.v), q = Math.atan2(f.z, f.x) + (Math.random() - 0.5) * 2.2, pos: number[] = [], L = 700, sx = -Math.sin(q), sz = Math.cos(q);
    const fork = (x: number, y: number, w: number, n: number, drift: number) => {
      for (let i = 0; i < n; i++) {
        const x2 = x + (Math.random() - 0.5) * 34 + drift, y2 = y - 15 - Math.random() * 16, w2 = w * 0.95;
        pos.push(x - w, y, 0, x + w, y, 0, x2 - w2, y2, 0, x + w, y, 0, x2 + w2, y2, 0, x2 - w2, y2, 0);
        if (w > 1 && Math.random() < 0.28) fork(x2, y2, w * 0.45, 3 + Math.floor(Math.random() * 5), (Math.random() - 0.5) * 30);
        x = x2; y = y2; w = w2;
      }
    };
    fork(0, 400, 1.7, 20, 0);
    for (let i = 0; i < pos.length; i += 3) { const s = pos[i]; pos[i] = Math.cos(q) * L + sx * s; pos[i + 2] = Math.sin(q) * L + sz * s; }
    this.bolt.geometry.dispose(); this.bolt.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.bolt.position.copy(cam.position); return q;
  }
  update(w: Weather, cam: THREE.PerspectiveCamera, dt: number, gl: THREE.WebGLRenderer, ground?: (x: number, z: number) => number) {
    const rain = w.now.rain, u = this.u, step = Math.max(dt, 1e-3);
    // How the eye moves, smoothed, without jumps when the camera cuts to somewhere else.
    this.v.copy(cam.position).sub(this.was); this.was.copy(cam.position);
    if (this.v.length() > 6) this.v.set(0, 0, 0);
    this.vel.lerp(this.v.divideScalar(step), 1 - Math.exp(-step * 10));
    const fall = this.v.set(w.wx * (0.8 + 7 * w.now.wind), -9.5, w.wz * (0.8 + 7 * w.now.wind));
    // The box is BOX wide, but each drop's own speed breaks up the repeat, so the total can simply grow.
    u.move.value.addScaledVector(fall, dt); u.clock.value += dt;
    u.streak.value.copy(fall).sub(this.vel).multiplyScalar(-0.026);
    u.px.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / gl.getDrawingBufferSize(this.size).y;
    this.drops.visible = this.spots.visible = rain > 0.01;
    this.drops.geometry.instanceCount = Math.round(DROPS * rain * (0.35 + 0.65 * GFX.dials.plants));
    if (rain > 0.01 && ground) {
      const f = cam.getWorldDirection(this.v), y = Math.atan2(f.z, f.x); let changed = false;
      for (this.owed = Math.min(40, this.owed + (dt * rain * SPOTS) / LIFE); this.owed >= 1; this.owed--) {
        const q = y + (Math.random() - 0.5) * 2.2, d = 1.2 + 11 * Math.random() ** 0.8, x = cam.position.x + Math.cos(q) * d, z = cam.position.z + Math.sin(q) * d;
        this.at.setXYZW(this.next, x, ground(x, z) + 0.004, z, u.clock.value); this.next = (this.next + 1) % SPOTS; changed = true;
      }
      if (changed) this.at.needsUpdate = true;
    }
    this.bolt.visible = w.flash > 0.12; this.bolt.material.opacity = w.flash;
  }
}
