import * as THREE from 'three';
import { PHONE } from '../../phone';
import type { Obstacle } from '../../physics/world';
import { WIND } from '../../graphics/glsl';
import { enhance } from '../../graphics/materials';
import { GFX, SIGHT } from '../../graphics/settings';
import type { Cover } from '../mountain';
import type { Terrain } from '../terrain';
import type { Stock } from './load';

/** What a world tells its wildlife and undergrowth about itself. */
export interface Setting {
  terrain: Terrain; cover: Cover;
  /** Is the ground there loaded, and how many trees stand in the 8 m round it? */
  has(x: number, z: number): boolean; trees(x: number, z: number): number;
}
/** One thing growing or lying somewhere. */
export interface Growth { x: number; y: number; z: number; turn: number; size: number; kind: string; shape: number; shade: number }

/** One spot every this many metres, each with at most one thing on it. */
const GAP = 4.2, reach = () => (PHONE ? 32 : 44 + 34 * GFX.dials.plants) * Math.min(1.3, SIGHT.detail), close = () => (PHONE ? 9 : 14 + 12 * GFX.dials.plants);
const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** How much open grass each needs round it. Logs also stay well off anything you'd ride along. */
const ROOM: Record<string, number> = { fern: 1.1, leafy: 1.1, mushroom: 0.7, flower: 0.9, stump: 2.2, log: 5.5 };
const c = { grass: 0, tall: 0, fern: 0, flower: 0, crop: 0, r: -1, g: -1, b: -1 };

/** Decides what grows where. The same spot always gives the same answer, so nothing has to be stored or sent. */
export class Planting {
  private spots = new Map<number, Growth | null>(); private near = new Map<number, Obstacle[]>();
  constructor(private s: Setting, private stock: Pick<Stock, 'logs'>, private shapes: (kind: string) => number) {}
  /** Forget it all, after the ground changes. */
  reset() { this.spots.clear(); this.near.clear(); }
  at(i: number, j: number): Growth | null {
    const key = (j + 1e6) * 4194304 + i + 1e6, old = this.spots.get(key); if (old !== undefined) return old;
    if (!this.s.has((i + 0.5) * GAP, (j + 0.5) * GAP)) return null; // not there yet, so ask again later
    if (this.spots.size > 9000) this.spots.clear(); const g = this.grow(i, j); this.spots.set(key, g); return g;
  }
  private clear(x: number, z: number, r: number) {
    const t = this.s.terrain; if (t.inside(x, z) < r + 1 || t.surfaceIndexAt(x, z)) return false;
    for (let k = r; k > 0; k -= 1.8) for (let a = 0; a < 8; a++) if (t.surfaceIndexAt(x + Math.cos(a * 0.7854) * k, z + Math.sin(a * 0.7854) * k)) return false; return true;
  }
  private grow(i: number, j: number): Growth | null {
    let h = Math.imul(i, 668265263) + Math.imul(j, 374761393) + 77; const rnd = () => { h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }; rnd();
    const x = (i + rnd()) * GAP, z = (j + rnd()) * GAP, pick = rnd(), turn = rnd() * 6.283, own = rnd(), shade = rnd(), t = this.s.terrain;
    if (t.inside(x, z) < 2 || t.surfaceIndexAt(x, z)) return null;
    const y = t.heightAt(x, z); c.crop = 0; c.r = -1; this.s.cover(x, z, y, c); if (c.crop > 0.12) return null;
    let wood = this.s.trees(x, z) * 0.3; for (const [a, b] of [[8, 0], [-8, 0], [0, 8], [0, -8]]) wood += this.s.trees(x + a, z + b) * 0.1; wood = clamp(wood);
    // Everything comes in drifts: thick here, bare there.
    const drift = clamp(0.5 + 0.55 * Math.sin(x * 0.061 + 2 * Math.sin(z * 0.037)) * Math.cos(z * 0.071 + Math.sin(x * 0.029))), lush = clamp((c.grass + c.tall) * 0.7 + c.fern * 1.5);
    const odds: [string, number][] = [['fern', wood * lush * (0.12 + 0.6 * drift)], ['leafy', wood * lush * 0.3 * (1 - 0.7 * drift)], ['log', wood > 0.35 ? 0.055 : 0], ['stump', wood * 0.035], ['mushroom', wood * lush * 0.12], ['flower', clamp(c.flower * 1.3) * (1 - 0.75 * wood) * (0.15 + drift)]];
    let from = 0, kind = ''; for (const [k, p] of odds) if (pick < (from += p)) { kind = k; break; } if (!kind || !this.clear(x, z, ROOM[kind])) return null;
    const size = kind === 'log' ? 0.8 + own * 0.35 : 0.72 + own * 0.6, steep = Math.hypot(t.heightAt(x + 1, z) - t.heightAt(x - 1, z), t.heightAt(x, z + 1) - t.heightAt(x, z - 1)) / 2; if (steep > (kind === 'log' ? 0.5 : 1.1)) return null;
    return { x, y, z, turn, size, kind, shape: Math.floor(((own * 97.3 + shade * 31.7) % 1) * this.shapes(kind)), shade };
  }
  /** Every growth within `r` of a place. */
  around(x: number, z: number, r: number, f: (g: Growth, away: number) => void) {
    for (let j = Math.floor((z - r) / GAP); j <= (z + r) / GAP; j++) for (let i = Math.floor((x - r) / GAP); i <= (x + r) / GAP; i++) { const g = this.at(i, j); if (!g) continue; const away = Math.hypot(g.x - x, g.z - z); if (away < r) f(g, away); }
  }
  /** Fallen logs to run into, as a row of short posts. Worked out once for each 8 m square. */
  solid(x: number, z: number): Obstacle[] {
    const i = Math.floor(x / 8), j = Math.floor(z / 8), key = (j + 1e6) * 4194304 + i + 1e6; let list = this.near.get(key); if (list) return list;
    const mx = (i + 0.5) * 8, mz = (j + 0.5) * 8; list = []; if (this.near.size > 2000) this.near.clear();
    this.around(mx, mz, 11, (g) => { if (g.kind !== 'log') return; const [half, thick] = this.stock.logs[g.shape], L = half * 0.88 * g.size, r = Math.max(0.12, thick * 0.4 * g.size), n = Math.ceil(L / r / 0.75); for (let k = -n; k <= n; k++) list!.push({ x: g.x + (Math.cos(g.turn) * L * k) / n, z: g.z - (Math.sin(g.turn) * L * k) / n, r, h: thick * 0.85 * g.size }); });
    if (this.s.has(mx, mz)) this.near.set(key, list); return list;
  }
}

const eye = { value: new THREE.Vector3() }, far = { value: 60 };
/** Leaves let the sun through and bend with the gusts; wood does neither. */
function material(leafy: boolean) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: leafy ? 0.8 : 1, side: leafy ? THREE.DoubleSide : THREE.FrontSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { lEye: eye, lFar: far });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute float give; uniform vec3 lEye; uniform float lFar;${WIND}`).replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 o_ = instanceMatrix[3].xyz; float own_ = fract(o_.x*1.73 + o_.z*3.17)*6.283, hard_ = gBreeze.z, g_ = gGust((modelMatrix*vec4(o_, 1.)).xz);
        float bow_ = hard_*(.12 + .8*g_) + (.05 + .25*hard_)*(.3 + .7*g_)*sin(gBreeze.w*(2.3 + own_*.12) + own_ + position.x*3. + position.z*2.); vec3 b_ = vec3(gBreeze.x*bow_, -.35*abs(bow_), gBreeze.y*bow_)*give*.22;
        transformed += transpose(mat3(instanceMatrix))*b_/dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz); transformed *= 1. - smoothstep(lFar*.8, lFar, distance(o_.xz, lEye.xz)); }`);
    if (leafy) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_SUN_LIGHTS > 0
        reflectedLight.directDiffuse += diffuseColor.rgb*vec3(1.1,1.05,.5)*directLight.color*RECIPROCAL_PI*(.16 + .6*pow(max(dot(-geometryViewDir, directLight.direction), 0.), 3.));
      #endif`);
  };
  return enhance(m, 'plain');
}
const LEAFY = new Set(['fern', 'leafy', 'flower']), SHADY = new Set(['fern', 'leafy', 'stump', 'log']);

/** Draws the undergrowth near the viewer. */
export class Undergrowth {
  readonly group = new THREE.Group();
  private sets = new Map<string, [THREE.InstancedMesh, THREE.InstancedMesh][]>(); private leaf = material(true); private wood = material(false);
  private x = 1e9; private z = 1e9; private wait = 0;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private c = new THREE.Color();
  constructor(stock: Stock, readonly planting: Planting, private ground: Terrain) {
    for (const [kind, shapes] of Object.entries(stock.things)) if (kind in ROOM) this.sets.set(kind, shapes.map((g) => [g.near, g.far].map((geo, k) => {
      const mesh = new THREE.InstancedMesh(geo, LEAFY.has(kind) ? this.leaf : this.wood, k ? 260 : 90); mesh.setColorAt(0, this.c.set(1, 1, 1)); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = !k && SHADY.has(kind); this.group.add(mesh); return mesh;
    }) as THREE.Mesh[] as [THREE.InstancedMesh, THREE.InstancedMesh]));
  }
  reset() { this.x = 1e9; }
  update(at: THREE.Vector3, dt: number) {
    const R = reach(); eye.value.copy(at); far.value = R; this.wait -= dt;
    if (Math.hypot(at.x - this.x, at.z - this.z) < 3 && this.wait > 0) return; this.x = at.x; this.z = at.z; this.wait = 1.5; // look again now and then, as more of a real place arrives
    const near = close(); for (const [a, b] of [...this.sets.values()].flat()) a.count = b.count = 0;
    this.planting.around(at.x, at.z, R + 3, (g, away) => {
      const mesh = this.sets.get(g.kind)![g.shape][away < near ? 0 : 1]; if (mesh.count >= mesh.instanceMatrix.count) return; const n = mesh.count++, long = g.kind === 'log' ? 1.1 : 0;
      this.e.set(0, g.turn, 0, 'YXZ'); let y = g.y - 0.02;
      if (long) { const cx = Math.cos(g.turn) * long, cz = -Math.sin(g.turn) * long, a = this.ground.heightAt(g.x + cx, g.z + cz), b = this.ground.heightAt(g.x - cx, g.z - cz); this.e.z = Math.atan2(a - b, long * 2); y = (a + b) / 2 - 0.05; } // lies along the slope
      mesh.setMatrixAt(n, this.m.compose(this.p.set(g.x, y, g.z), this.q.setFromEuler(this.e), this.s.setScalar(g.size))); const k = 0.8 + g.shade * 0.4; mesh.setColorAt(n, this.c.setRGB(k * (0.92 + 0.2 * ((g.shade * 7.1) % 1)), k, k * 0.95));
    });
    for (const m of [...this.sets.values()].flat(2)) { m.visible = m.count > 0; if (m.visible) for (const [a, w] of [[m.instanceMatrix, 16], [m.instanceColor!, 3]] as const) { a.clearUpdateRanges(); a.addUpdateRange(0, m.count * w); a.needsUpdate = true; } }
  }
  dispose() { for (const m of [...this.sets.values()].flat(2)) m.dispose(); this.leaf.dispose(); this.wood.dispose(); this.group.removeFromParent(); }
}
