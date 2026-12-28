import { PHONE } from '../phone';
import * as THREE from 'three';
import type { Cover } from './mountain';
import { tuft } from './scenery';
import type { Terrain } from './terrain';

/** Spacing of the clumps, and how many each way. */
const GAP = 0.78, N = PHONE ? 68 : 112, REACH = (N / 2 - 3) * GAP;
const mod = (v: number) => ((v % N) + N) % N;

/** Undergrowth that follows the viewer: each spot in the world always grows the same thing, but only those nearby exist. */
export class Grass {
  readonly group = new THREE.Group();
  private kinds: { mesh: THREE.InstancedMesh }[];
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  private u = { time: { value: 0 }, eye: { value: new THREE.Vector3() } };
  // One slot per clump: which cell it holds, what grows there (-1 nothing) and where.
  private cx = new Int32Array(N * N).fill(1e9); private cz = new Int32Array(N * N).fill(1e9);
  private kind = new Int8Array(N * N); private at = new Float32Array(N * N * 5);
  private ox = 1e9; private oz = 1e9;
  private c = { grass: 0, tall: 0, fern: 0, flower: 0, crop: 0 };

  constructor(private t: Terrain, private cover: Cover) {
    this.mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float time; uniform vec3 eye;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec2 o = instanceMatrix[3].xz;
            transformed *= 1. - smoothstep(${(REACH * 0.68).toFixed(1)}, ${REACH.toFixed(1)}, distance(o, eye.xz));
            float gust = sin(time*1.7 + o.x*.21 + o.y*.13) * .6 + sin(time*3.9 + o.x*.7) * .4;
            transformed.xz += position.y * position.y * gust * .16; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    };
    const shapes = [
      tuft(24, 0.26, 0.035, 0.55, 0.5, [0x6f8440, 0x86954c, 0x5d7436]),
      tuft(24, 0.58, 0.032, 0.42, 0.5, [0x8d9a4f, 0xb0a862, 0x74883f]),
      tuft(16, 0.46, 0.085, 1.15, 0.12, [0x55833a, 0x6a9644, 0x4a7534]),
      tuft(9, 0.36, 0.03, 0.3, 0.42, [0x74883f, 0x6d8440], [0xe8c93a, 0xf2f0e6, 0x9a6fc4]),
      tuft(20, 0.95, 0.05, 0.4, 0.14, [0x6d9440, 0x86a54a, 0x9aa551]), // crops, standing in rows
    ];
    this.kinds = shapes.map((g) => {
      const mesh = new THREE.InstancedMesh(g, this.mat, N * N);
      mesh.count = 0; mesh.frustumCulled = false; mesh.receiveShadow = true;
      this.group.add(mesh);
      return { mesh };
    });
  }
  /** Look at the ground again, after an edit. */
  reset() { this.cx.fill(1e9); this.ox = 1e9; }

  update(eye: THREE.Vector3, dt: number) {
    this.u.time.value += dt; this.u.eye.value.copy(eye);
    const ox = Math.floor(eye.x / GAP), oz = Math.floor(eye.z / GAP);
    if (Math.abs(ox - this.ox) + Math.abs(oz - this.oz) < 3) return;
    this.ox = ox; this.oz = oz;
    for (let j = oz - N / 2; j < oz + N / 2; j++) for (let i = ox - N / 2; i < ox + N / 2; i++) {
      const k = mod(j) * N + mod(i);
      if (this.cx[k] !== i || this.cz[k] !== j) { this.cx[k] = i; this.cz[k] = j; this.grow(k, i, j); }
    }
    const count = [0, 0, 0, 0, 0], out = this.kinds.map((q) => q.mesh.instanceMatrix.array as Float32Array), a = this.at;
    for (let k = 0; k < N * N; k++) {
      const q = this.kind[k];
      if (q < 0) continue;
      const m = out[q], o = count[q]++ * 16, p = k * 5, s = a[p + 3], c = Math.cos(a[p + 4]) * s, d = Math.sin(a[p + 4]) * s;
      m[o] = c; m[o + 1] = 0; m[o + 2] = -d; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0; m[o + 8] = d; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0;
      m[o + 12] = a[p]; m[o + 13] = a[p + 1]; m[o + 14] = a[p + 2]; m[o + 15] = 1;
    }
    this.kinds.forEach(({ mesh }, q) => { mesh.count = count[q]; mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, count[q] * 16); mesh.instanceMatrix.needsUpdate = true; });
  }
  private grow(k: number, i: number, j: number) {
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
    const rnd = () => { h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
    rnd();
    let x = (i + rnd()) * GAP;
    const z = (j + rnd()) * GAP, t = this.t, c = this.c, p = k * 5;
    this.kind[k] = -1;
    if (t.inside(x, z) < 2 || t.surfaceAt(x, z).name !== 'Grass') return;
    const y = t.heightAt(x, z);
    c.crop = 0; this.cover(x, z, y, c);
    if (c.crop > 0.5) x = (i + 0.5) * GAP;
    const a = rnd(), b = rnd();
    const q = c.crop > 0.5 ? (a < c.crop ? 4 : -1) : a < c.flower * 0.16 ? 3 : a < c.flower * 0.16 + c.fern * 0.3 ? 2 : b < c.tall ? 1 : b < c.tall + c.grass ? 0 : -1;
    if (q < 0) return;
    this.kind[k] = q; this.at[p] = x; this.at[p + 1] = y - 0.03; this.at[p + 2] = z; this.at[p + 3] = 0.7 + rnd() * 0.75; this.at[p + 4] = rnd() * 6.283;
  }
  dispose() { for (const { mesh } of this.kinds) { mesh.geometry.dispose(); mesh.dispose(); } this.mat.dispose(); this.group.removeFromParent(); }
}
