import * as THREE from 'three';
import { enhance } from '../graphics/materials';
import { SURFACES } from '../physics/world';
import type { Terrain } from '../world/terrain';
import { detailShader } from '../world/terrainMesh';
import type { Road } from './build';
import { PLAIN_ROAD } from './character';

const BLOCK = 128; // samples per mesh, about 250 m of road

export function roadMaterial(yellow: boolean) {
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(...SURFACES[4].color).multiplyScalar(0.8), roughness: 0.93, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    mat.onBeforeCompile = (s) => {
      detailShader(s);
      // Lift with distance, so coarse far terrain never pokes through.
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 road, style; varying vec4 vRoad, vStyle;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = road; vStyle = style; transformed.y += 0.0024 * max(0., distance(cameraPosition, (modelMatrix * vec4(position, 1.)).xyz) - 8.);');
      // road = metres across, metres along, half width, paint (0 none, 1 centre, 2 centre + edges, 3 edges)
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vRoad, vStyle;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        #ifndef FULL_ROADS
        {
          float a = abs(vRoad.x), aa = fwidth(vRoad.x) + .004, kind = vRoad.w;
          float centre = (kind > .5 && kind < 2.5) ? (1. - smoothstep(.06, .06 + aa, a)) * step(.62, fract(vRoad.y / 9.)) : 0.;
          float edge = kind > 1.5 ? 1. - smoothstep(.05, .05 + aa, abs(a - vRoad.z + .28)) : 0.;
          float wear = .72 + .28 * vn(vWp.xz * 3.);
          diffuseColor.rgb = mix(diffuseColor.rgb, ${yellow ? 'vec3(.72,.46,.06)' : 'vec3(.72)'}, centre * wear);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72), edge * wear);
          diffuseColor.rgb *= 1. - .16 * (1. - smoothstep(.0, .5, abs(a - vRoad.z * .5)));
        }
        #endif`);
    };
  mat.userData.key = yellow; mat.defines = { ...mat.defines, YELLOW: +yellow };
  return enhance(mat, 'road');
}

/** Crisp pavement and paint, draped on the terrain. Dirt and gravel are painted into the ground instead. */
export class RoadMesh {
  readonly group = new THREE.Group();
  private mat: THREE.MeshStandardMaterial;
  private own: boolean;

  /** `clip`: only this part of the roads (x0, z0, x1, z1). `ready`: strips built elsewhere. `mat`: a material to share. */
  constructor(private roads: Road[], private t: Terrain, yellow: boolean, private clip: Clip = [t.cx - t.size / 2, t.cz - t.size / 2, t.cx + t.size / 2, t.cz + t.size / 2], ready?: Strip[], mat?: THREE.MeshStandardMaterial) {
    this.own = !mat; this.mat = mat ?? roadMaterial(yellow);
    if (ready) this.show(ready); else this.build();
  }

  /** Rebuild on the current ground (after an edit). */
  build() { this.show(roadStrips(this.roads, this.t, this.clip)); }
  private show(strips: Strip[]) {
    this.clear();
    for (const s of strips) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(s.nor, 3));
      g.setAttribute('road', new THREE.BufferAttribute(s.road, 4));
      const y = s.style ?? PLAIN_ROAD, k = s.pos.length / 3, st = new Float32Array(k * 4); for (let i = 0; i < k; i++) { st[i * 4] = y.tone; st[i * 4 + 1] = y.wear; st[i * 4 + 2] = y.line; st[i * 4 + 3] = y.soil; }
      g.setAttribute('style', new THREE.BufferAttribute(st, 4));
      g.setIndex(new THREE.BufferAttribute(s.idx, 1));
      const m = new THREE.Mesh(g, this.mat);
      m.receiveShadow = true;
      this.group.add(m);
    }
  }
  private clear() { for (const m of this.group.children) (m as THREE.Mesh).geometry.dispose(); this.group.clear(); }
  dispose() { this.clear(); if (this.own) this.mat.dispose(); this.group.removeFromParent(); }
}

/** One stretch of pavement, ready to draw. */
export interface Strip { pos: Float32Array; nor: Float32Array; road: Float32Array; idx: Uint32Array; style?: Road['style'] }
/** Drape the paved roads on the ground. Only what lies inside `clip` (x0, z0, x1, z1) is kept. */
export function roadStrips(roads: Road[], t: Terrain, clip: Clip): Strip[] {
  const out: Strip[] = [];
  // Small roads first and a hair lower, so main roads win at junctions.
  for (const r of [...roads].sort((a, b) => a.rank - b.rank)) {
    if (r.surface !== 4) continue;
    const n = r.junction.length;
    let along = r.from ?? 0;
    for (let i = 0; i < n - 1; i += BLOCK) { const to = Math.min(n - 1, i + BLOCK), s = strip(r, i, to, t, clip, along); if (s) out.push(s); for (let q = i + 1; q <= to; q++) along += Math.hypot(r.line[q * 2] - r.line[q * 2 - 2], r.line[q * 2 + 1] - r.line[q * 2 - 1]); }
  }
  return out;
}
type Clip = [number, number, number, number];
const up = new THREE.Vector3();
function strip(r: Road, from: number, to: number, t: Terrain, clip: Clip, along: number): Strip | undefined {
  const L = r.line, n = r.junction.length, rows = to - from + 1, cols = Math.max(3, Math.ceil(r.half * 2) + 1), wide = r.half + 1;
  const has = (i: number) => L[i * 2] > clip[0] - wide && L[i * 2] < clip[2] + wide && L[i * 2 + 1] > clip[1] - wide && L[i * 2 + 1] < clip[3] + wide;
  let any = false; for (let i = from; i <= to && !any; i++) any = has(i);
  if (!any) return;
  const pos = new Float32Array(rows * cols * 3), nor = new Float32Array(rows * cols * 3), road = new Float32Array(rows * cols * 4), idx: number[] = [];
  const paint = r.rank >= 6 ? (r.oneway ? 3 : 2) : r.rank >= 5 && !r.oneway ? 1 : 0, lift = 0.012 + r.rank * 0.004;
  for (let q = 0; q < rows; q++) {
    const i = from + q, a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const tx = L[b * 2] - L[a * 2], tz = L[b * 2 + 1] - L[a * 2 + 1], l = Math.hypot(tx, tz) || 1, x = L[i * 2], z = L[i * 2 + 1];
    if (q) along += Math.hypot(x - L[i * 2 - 2], z - L[i * 2 - 1]);
    for (let c = 0; c < cols; c++) {
      const s = ((c / (cols - 1)) * 2 - 1) * r.half, px = x - (tz / l) * s, pz = z + (tx / l) * s, k = q * cols + c;
      pos.set([px, t.heightAt(px, pz) + lift, pz], k * 3);
      t.normalAt(px, pz, up).toArray(nor, k * 3);
      road.set([s, along, r.half, r.junction[i] ? 0 : paint], k * 4);
      if (!q || !c) continue;
      // Each square belongs to whichever page holds its middle, so pages join without overlap.
      const e = k - 1, f = k - cols, g = f - 1, mx = (pos[k * 3] + pos[g * 3]) / 2, mz = (pos[k * 3 + 2] + pos[g * 3 + 2]) / 2;
      if (mx >= clip[0] && mx < clip[2] && mz >= clip[1] && mz < clip[3]) idx.push(g, f, e, f, k, e);
    }
  }
  if (idx.length) return { pos, nor, road, idx: Uint32Array.from(idx), style: r.style };
}
