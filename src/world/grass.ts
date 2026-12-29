import { PHONE } from '../phone';
import * as THREE from 'three';
import { enhance } from '../graphics/materials';
import { GFX, level } from '../graphics/settings';
import type { Cover } from './mountain';
import { LANDS } from './rough';
import { tuft } from './scenery';
import type { Terrain } from './terrain';

/** Spacing of the clumps, and how many each way. */
const GAP = 0.78;
/** V2 draws full clumps this close, and lighter ones beyond, so it can reach further for the same work (m). */
const CLOSE = 13;

/** Undergrowth that follows the viewer: each spot in the world always grows the same thing, but only those nearby exist. */
export class Grass {
  readonly group = new THREE.Group();
  private kinds: { mesh: THREE.InstancedMesh }[];
  private mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial = GFX.next ? new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  private u = { time: { value: 0 }, eye: { value: new THREE.Vector3() } };
  private N = GFX.on ? level.grass() : PHONE ? 68 : 112;
  private mod(v: number) { return ((v % this.N) + this.N) % this.N; }
  // One slot per clump: which cell it holds, what grows there (-1 nothing) and where.
  private cx = new Int32Array(this.N ** 2).fill(1e9); private cz = new Int32Array(this.N ** 2).fill(1e9);
  private kind = new Int8Array(this.N ** 2); private at = new Float32Array(this.N ** 2 * 5); private hue = new Float32Array(this.N ** 2 * 3);
  private ox = 1e9; private oz = 1e9; private way = 1e9;
  private c = { grass: 0, tall: 0, fern: 0, flower: 0, crop: 0, r: -1, g: -1, b: -1 };

  constructor(private t: Terrain, private cover: Cover) {
    const N = this.N, REACH = (N / 2 - 3) * GAP;
    this.mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float time; uniform vec3 eye;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec2 o = instanceMatrix[3].xz;
            transformed *= 1. - smoothstep(${(REACH * 0.68).toFixed(1)}, ${REACH.toFixed(1)}, distance(o, eye.xz));
            ${GFX.on ? `// Blades bow downwind as each gust rolls over them, and quiver on the way back up.
            vec2 w_ = (modelMatrix*vec4(instanceMatrix[3].xyz, 1.)).xz; float g_ = gGust(w_), h_ = max(transformed.y, 0.), own_ = fract(o.x*1.73 + o.y*3.17)*6.283, hard_ = gBreeze.z;
            float bow_ = hard_*(.18 + 1.05*g_) + (.07 + .30*hard_)*(.3 + .7*g_)*sin(gBreeze.w*(3.1 + own_*.18) + own_ + position.x*5.); vec2 off_ = gBreeze.xy*bow_ + vec2(-gBreeze.y, gBreeze.x)*(.04 + .16*hard_)*g_*sin(gBreeze.w*4.7 + own_*2.);
            off_ *= h_*(.35 + 1.5*h_)/(1. + .35*dot(off_, off_)); vec3 b_ = vec3(off_.x, -min(dot(off_, off_)/max(h_, .05)*.5, h_*.7), off_.y); transformed += transpose(mat3(instanceMatrix))*b_/dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz);` : `
            float gust = sin(time*1.7 + o.x*.21 + o.y*.13) * .6 + sin(time*3.9 + o.x*.7) * .4;
            transformed.xz += position.y * position.y * gust * .16;`} }`);
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    };
    const shapes = [
      tuft(24, 0.26, 0.035, 0.55, 0.5, [0x6f8440, 0x86954c, 0x5d7436]),
      tuft(24, 0.58, 0.032, 0.42, 0.5, [0x8d9a4f, 0xb0a862, 0x74883f]),
      tuft(16, 0.46, 0.085, 1.15, 0.12, [0x55833a, 0x6a9644, 0x4a7534]),
      tuft(9, 0.36, 0.03, 0.3, 0.42, [0x74883f, 0x6d8440], [0xe8c93a, 0xf2f0e6, 0x9a6fc4]),
      tuft(20, 0.95, 0.05, 0.4, 0.14, [0x6d9440, 0x86a54a, 0x9aa551]), // crops, standing in rows
    ];
    if (GFX.on) shapes.splice(0, 5, // fine blades up close
      tuft(120, 0.25, 0.011, 0.7, 0.78, [0x6f8440, 0x7c8c48, 0x5d7436, 0x8d9250]),
      tuft(96, 0.56, 0.011, 0.5, 0.74, [0x8d9a4f, 0xb0a862, 0x74883f, 0x9c9456]),
      tuft(34, 0.46, 0.034, 1.15, 0.14, [0x55833a, 0x6a9644, 0x4a7534]),
      tuft(20, 0.34, 0.012, 0.3, 0.45, [0x74883f, 0x6d8440], [0xe8c93a, 0xf2f0e6, 0x9a6fc4], 0.02),
      tuft(34, 0.95, 0.03, 0.4, 0.16, [0x6d9440, 0x86a54a, 0x9aa551]),
      // and the same five with fewer, wider ones further out
      tuft(16, 0.28, 0.045, 0.65, 0.76, [0x6f8440, 0x86954c, 0x5d7436]),
      tuft(15, 0.58, 0.042, 0.5, 0.74, [0x8d9a4f, 0xb0a862, 0x74883f]),
      tuft(7, 0.46, 0.15, 1.15, 0.12, [0x55833a, 0x6a9644, 0x4a7534]),
      tuft(6, 0.36, 0.04, 0.3, 0.42, [0x74883f, 0x6d8440], [0xe8c93a, 0xf2f0e6, 0x9a6fc4], 0.034),
      tuft(9, 0.95, 0.09, 0.4, 0.14, [0x6d9440, 0x86a54a, 0x9aa551]));
    if (GFX.art) shapes.splice(0, 10, // broad, clean blades in full clumps
      tuft(46, 0.27, 0.034, 0.62, 0.74, [0x6f8440, 0x74893f, 0x68803c]),
      tuft(38, 0.56, 0.036, 0.52, 0.66, [0x8a994c, 0x9aa355, 0x7d9044]),
      tuft(18, 0.48, 0.10, 1.15, 0.14, [0x55833a, 0x5f8f40, 0x4a7534]),
      tuft(13, 0.36, 0.034, 0.3, 0.42, [0x74883f, 0x6d8440], [0xf6cf3a, 0xfdf6ea, 0xb476e0, 0xf08a7a], 0.05),
      tuft(24, 0.95, 0.07, 0.42, 0.16, [0x6d9440, 0x7a9c46, 0x86a54a]),
      tuft(13, 0.29, 0.07, 0.62, 0.72, [0x6f8440, 0x74893f, 0x68803c]),
      tuft(12, 0.58, 0.07, 0.5, 0.66, [0x8a994c, 0x9aa355, 0x7d9044]),
      tuft(7, 0.48, 0.19, 1.15, 0.14, [0x55833a, 0x5f8f40, 0x4a7534]),
      tuft(6, 0.38, 0.05, 0.3, 0.42, [0x74883f, 0x6d8440], [0xf6cf3a, 0xfdf6ea, 0xb476e0, 0xf08a7a], 0.07),
      tuft(9, 0.95, 0.12, 0.42, 0.16, [0x6d9440, 0x7a9c46, 0x86a54a]));
    if (GFX.next) shapes.splice(0, shapes.length, // slim, bowed blades; each step out has a third as many, and wider
      ...([[80, 0.016, 0.024, 1, 4], [28, 0.034, 0.036, 1.04, 2], [10, 0.075, 0.06, 1.12, 1]] as const).flatMap(([n, w, head, up, j]) => [
        tuft(n, 0.27 * up, w, 0.75, 0.9, [0x6f8440, 0x7c8c48, 0x5d7436, 0x8d9250], [], 0, j),
        tuft(Math.round(n * 0.8), 0.5 * up, w, 0.6, 0.86, [0x8d9a4f, 0xb0a862, 0x74883f, 0x9c9456], [], 0, j),
        tuft(Math.max(6, Math.round(n * 0.4)), 0.46, w * 2.4, 1.15, 0.14, [0x55833a, 0x6a9644, 0x4a7534], [], 0, j),
        tuft(Math.max(5, Math.round(n * 0.26)), 0.36, w, 0.3, 0.42, [0x74883f, 0x6d8440], [0xf0cb38, 0xf6f2e8, 0xa873cf, 0xe8897a], head, j),
        tuft(Math.max(7, Math.round(n * 0.45)), 0.95, w * 1.9, 0.42, 0.16, [0x6d9440, 0x86a54a, 0x9aa551], [], 0, j),
      ]));
    enhance(this.mat, 'grass'); this.mat.userData.key = N;
    this.kinds = shapes.map((g) => {
      const mesh = new THREE.InstancedMesh(g, this.mat, N * N);
      mesh.count = 0; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * N * 3).fill(1), 3);
      this.group.add(mesh);
      return { mesh };
    });
  }
  /** Look at the ground again, after an edit. */
  reset() { this.cx.fill(1e9); this.ox = 1e9; }

  /** `cam`: whose view it's for, so nothing is drawn behind it. */
  update(eye: THREE.Vector3, dt: number, cam?: THREE.Camera) {
    const { N } = this;
    this.u.time.value += dt; this.u.eye.value.copy(eye);
    const ox = Math.floor(eye.x / GAP), oz = Math.floor(eye.z / GAP);
    // The slice of ground in view, a bit over on each side so it needn't be worked out again every frame. Looking steeply down or up, keep it all.
    const e = cam?.matrixWorld.elements, flat = e ? Math.hypot(e[8], e[10]) : 0, lens = cam as THREE.PerspectiveCamera, half = flat > 0.55 ? Math.atan(Math.tan((lens.fov * Math.PI) / 360) * Math.max(1, lens.aspect)) / flat + 0.42 : 9, all = half > 2.6, way = all ? 7 : Math.atan2(-e![10], -e![8]);
    const moved = Math.abs(ox - this.ox) + Math.abs(oz - this.oz) >= 3; if (!moved && (all ? this.way === 7 : this.way !== 7 && Math.abs(Math.atan2(Math.sin(way - this.way), Math.cos(way - this.way))) < 0.22)) return;
    this.way = way; if (moved) { this.ox = ox; this.oz = oz; }
    const fx = Math.cos(way), fz = Math.sin(way), edge = Math.cos(half);
    if (moved) for (let j = oz - N / 2; j < oz + N / 2; j++) for (let i = ox - N / 2; i < ox + N / 2; i++) {
      const k = this.mod(j) * N + this.mod(i);
      if (this.cx[k] !== i || this.cz[k] !== j) { this.cx[k] = i; this.cz[k] = j; this.grow(k, i, j); }
    }
    const count = this.kinds.map(() => 0), far = this.kinds.length > 5, three = this.kinds.length > 10, out = this.kinds.map((q) => q.mesh.instanceMatrix.array as Float32Array), tints = this.kinds.map((q) => q.mesh.instanceColor!.array as Float32Array), a = this.at;
    for (let k = 0; k < N * N; k++) {
      let q = this.kind[k];
      if (q < 0) continue;
      const p = k * 5;
      const gx = a[p] - eye.x, gz = a[p + 2] - eye.z, away = Math.sqrt(gx * gx + gz * gz); if (!all && away > 5 && gx * fx + gz * fz < edge * away) continue;
      if (three) { if (away > 8) q += away > 24 ? 10 : 5; } else if (far && away > CLOSE) q += 5;
      const tc = tints[q], tq = count[q] * 3; tc[tq] = this.hue[k * 3]; tc[tq + 1] = this.hue[k * 3 + 1]; tc[tq + 2] = this.hue[k * 3 + 2];
      const m = out[q], o = count[q]++ * 16, s = a[p + 3], c = Math.cos(a[p + 4]) * s, d = Math.sin(a[p + 4]) * s;
      m[o] = c; m[o + 1] = 0; m[o + 2] = -d; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0; m[o + 8] = d; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0;
      m[o + 12] = a[p]; m[o + 13] = a[p + 1]; m[o + 14] = a[p + 2]; m[o + 15] = 1;
    }
    this.kinds.forEach(({ mesh }, q) => { mesh.count = count[q]; mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, count[q] * 16); mesh.instanceMatrix.needsUpdate = true; const t = mesh.instanceColor!; t.clearUpdateRanges(); t.addUpdateRange(0, count[q] * 3); t.needsUpdate = true; });
  }
  private grow(k: number, i: number, j: number) {
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
    const rnd = () => { h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
    rnd();
    let x = (i + rnd()) * GAP;
    const z = (j + rnd()) * GAP, t = this.t, c = this.c, p = k * 5;
    this.kind[k] = -1;
    if (t.inside(x, z) < 2) return;
    // On the wild land grass doesn't stop at a line: it gets short and thin toward bare ground, with a few tufts out on it.
    let thin = 1;
    if (LANDS.version > 1) {
      let near = 0; for (let q = 0; q < 8; q++) { const w = q < 4 ? 1.1 : 1.6, a = q * 1.5708 + (q < 4 ? 0 : 0.785); if (t.surfaceIndexAt(x + Math.cos(a) * w, z + Math.sin(a) * w) === 0) near++; }
      const s = t.surfaceIndexAt(x, z); if (s === 0) thin = 0.45 + 0.55 * (near / 8); else if (s > 3 && s !== 8 || near < 3 || rnd() > near * 0.05) return; else thin = 0.42;
      if (s === 0 && near < 8 && rnd() > 0.35 + near * 0.08) return;
    } else if (t.surfaceAt(x, z).name !== 'Grass') return;
    const y = t.heightAt(x, z);
    c.crop = 0; c.r = -1; this.cover(x, z, y, c);
    if (c.crop > 0.2) x = (i + 0.5) * GAP;
    const a = rnd(), b = rnd();
    const q = c.crop > 0.2 ? (a < 0.94 ? 4 : -1) : a < c.flower * 0.16 ? 3 : a < c.flower * 0.16 + c.fern * 0.3 ? 2 : b < c.tall ? 1 : b < c.tall + c.grass ? 0 : -1;
    if (q < 0) return;
    this.kind[k] = q; this.at[p] = x; this.at[p + 1] = y - 0.03; this.at[p + 2] = z; this.at[p + 3] = q === 4 ? (0.35 + c.crop * 1.75) * (0.88 + rnd() * 0.24) : (0.7 + rnd() * 0.75) * thin;
    // Take the colour of the land it grows on, so dry hills have dry grass.
    const tone = c.r >= 0 && GFX.on ? (v: number, usual: number) => Math.min(2.4, Math.max(0.4, 1 + ((v / 255) ** 2.2 / usual - 1) * 0.8)) : () => 1, w = GFX.on ? 0.86 + rnd() * 0.28 : 1;
    this.hue[k * 3] = tone(c.r, 0.196) * w; this.hue[k * 3 + 1] = tone(c.g, 0.257) * w; this.hue[k * 3 + 2] = tone(c.b, 0.082) * w;
    this.at[p + 4] = rnd() * 6.283;
  }
  /** The same planting, grown afresh for the look that's on. */
  again() { const g = new Grass(this.t, this.cover), to = this.group.parent; this.dispose(); to?.add(g.group); return g; }
  dispose() { for (const { mesh } of this.kinds) { mesh.geometry.dispose(); mesh.dispose(); } this.mat.dispose(); this.group.removeFromParent(); }
}
