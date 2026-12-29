import * as THREE from 'three';
import { enhance } from '../graphics/materials';

export type P3 = [number, number, number];
/** Surface detail drawn by the shader, so it costs no triangles. */
export const SKIN = { plain: 0, grain: 1, cloth: 2, leather: 3, carbon: 4, cast: 5, rubber: 6, denim: 7, mesh: 8 } as const;
/** Colour, roughness, metalness and surface detail. */
export interface Finish { c: number; r: number; m: number; s?: number }
/** One finish, or one for each patch: u runs along the part, v around it. */
export type Paint = Finish | ((u: number, v: number, p: THREE.Vector3) => Finish);
export const fin = (c: number, r: number, m = 0, s: number = SKIN.plain): Finish => ({ c, r, m, s });

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), of = (p: P3) => V(...p);
export const mix = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
/** A smooth line through points. */
export const through = (pts: P3[], tight = 0.5) => { const c = new THREE.CatmullRomCurve3(pts.map(of), false, 'catmullrom', tight); return (u: number) => c.getPoint(Math.min(1, Math.max(0, u))); };

/** A slice across a lofted part: its middle, half width, half height above and below, and how square it is (2 round, 4 boxy). */
export interface Slice { at: P3; w: number; h: number; dn?: number; n?: number }

export type Face = ((u: number, v: number) => THREE.Vector3) & { side: number };
/** The surface between two lines: u along them, v from the bottom one to the top one. */
export function face(top: P3[], bottom: P3[], bulge: number, tight?: number): Face {
  const a = through(top, tight), b = through(bottom, tight), side = Math.sign(top.reduce((q, p) => q + p[2], 0)) || 1;
  return Object.assign((u: number, v: number) => { const p = b(u).lerp(a(u), v); p.z += side * bulge * 4 * v * (1 - v) * Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, u * 0.94 + 0.03))))); return p; }, { side });
}

/** Collects shapes and bakes them into one mesh with one material. */
export class Kit {
  private pos: number[] = []; private nor: number[] = []; private col: number[] = []; private fin: number[] = []; private idx: number[] = []; private si: number[] = []; private sw: number[] = [];
  private m = new THREE.Matrix4(); private c = new THREE.Color(); private v = V(); private n = V();
  /** Which two bones move a point, and how much the second one does. Only for skinned meshes. */
  bones?: (p: THREE.Vector3) => [number, number, number];
  /** How much dirt a point has picked up, 0 to 1. */
  dirt: (p: THREE.Vector3) => number = () => 0;
  /** `q`: how finely curves are cut, 1 for the player's own bike. */
  constructor(readonly q = 1) {}
  /** Whole number of pieces for this quality. */
  k(n: number, least = 4) { return Math.max(least, Math.round(n * this.q)); }

  /** Add things in a frame of their own: moved to `at` and turned by `rot` (radians, x then y then z). */
  in(at: P3, rot: P3, f: () => void) { const was = this.m.clone(); this.m.multiply(new THREE.Matrix4().compose(of(at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(1, 1, 1))); f(); this.m.copy(was); return this; }

  private put(p: THREE.Vector3, n: THREE.Vector3, f: Finish) {
    const q = this.v.copy(p).applyMatrix4(this.m); this.pos.push(q.x, q.y, q.z);
    const o = this.n.copy(n).transformDirection(this.m); this.nor.push(o.x, o.y, o.z);
    this.c.setHex(f.c); this.col.push(this.c.r, this.c.g, this.c.b); this.fin.push(f.r, f.m, f.s ?? 0, this.dirt(q));
    if (this.bones) { const [a, b, t] = this.bones(q); this.si.push(a, b, 0, 0); this.sw.push(1 - t, t, 0, 0); }
    return this.pos.length / 3 - 1;
  }
  /** Any three.js shape. */
  geo(g: THREE.BufferGeometry, f: Paint, at: P3 = [0, 0, 0], rot: P3 = [0, 0, 0], scale: P3 = [1, 1, 1]) {
    if (scale.some((s) => s !== 1)) g.scale(...scale);
    return this.in(at, rot, () => {
      const p = g.attributes.position, n = g.attributes.normal, a = V(), b = V(), from = this.pos.length / 3;
      for (let i = 0; i < p.count; i++) { a.fromBufferAttribute(p, i); this.put(a, b.fromBufferAttribute(n, i), typeof f === 'function' ? f(0, 0, a) : f); }
      if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(from + g.index.getX(i)); else for (let i = 0; i < p.count; i++) this.idx.push(from + i);
      g.dispose();
    });
  }
  /** A net of points, smooth all over, `wrap` closing it into a tube. Patches may each have their own finish, with crisp edges between. */
  private net(P: THREE.Vector3[][], N: THREE.Vector3[][], paint: Paint, wrap: boolean, flip = false) {
    const nu = P.length - 1, nv = wrap ? P[0].length : P[0].length - 1, seen = new Map<number, Map<Finish, number>>(), mid = V();
    const vert = (i: number, j: number, f: Finish) => {
      j = wrap ? j % P[0].length : j; const key = i * 4096 + j; let m = seen.get(key); if (!m) seen.set(key, (m = new Map()));
      let k = m.get(f); if (k === undefined) m.set(f, (k = this.put(P[i][j], flip ? this.n.copy(N[i][j]).negate().clone() : N[i][j], f))); return k;
    };
    const known: Finish[] = [], same = (f: Finish) => { const o = known.find((q) => q.c === f.c && q.r === f.r && q.m === f.m && q.s === f.s); if (o) return o; known.push(f); return f; };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const f = typeof paint === 'function' ? same(paint((i + 0.5) / nu, (j + 0.5) / nv, mid.copy(P[i][j]).add(P[i + 1][(j + 1) % P[0].length]).multiplyScalar(0.5))) : paint;
      const a = vert(i, j, f), b = vert(i + 1, j, f), c = vert(i + 1, j + 1, f), d = vert(i, j + 1, f);
      if (flip) this.idx.push(a, c, b, a, d, c); else this.idx.push(a, b, c, a, c, d);
    }
  }
  private normals(P: THREE.Vector3[][], wrap: boolean) {
    const nu = P.length, nv = P[0].length, N = P.map((r) => r.map(() => V())), e = V(), g = V(), c = V();
    for (let i = 0; i + 1 < nu; i++) for (let j = 0; j < (wrap ? nv : nv - 1); j++) {
      const k = (j + 1) % nv; e.subVectors(P[i + 1][k], P[i][j]); g.subVectors(P[i][k], P[i + 1][j]); c.crossVectors(e, g);
      for (const n of [N[i][j], N[i + 1][j], N[i + 1][k], N[i][k]]) n.add(c);
    }
    for (const r of N) for (const n of r) n.normalize();
    return N;
  }
  private cap(ring: THREE.Vector3[], n: THREE.Vector3, f: Finish) {
    const c = V(); for (const p of ring) c.add(p); c.divideScalar(ring.length);
    const o = this.put(c, n, f), at = ring.map((p) => this.put(p, n, f)), turn = V().crossVectors(V().subVectors(ring[0], c), V().subVectors(ring[1], c)).dot(n) > 0;
    ring.forEach((_, i) => { const a = at[i], b = at[(i + 1) % ring.length]; if (turn) this.idx.push(o, a, b); else this.idx.push(o, b, a); });
  }
  /** Rings joined into a closed shape. */
  rings(R: THREE.Vector3[][], paint: Paint, caps = true) {
    const N = this.normals(R, true), mid = (r: THREE.Vector3[]) => r.reduce((s, p) => s.add(p), V()).divideScalar(r.length);
    let out = 0; R.forEach((r, i) => { const c = mid(r); r.forEach((p, j) => (out += V().subVectors(p, c).dot(N[i][j]))); });
    if (caps) { const a = mid(R[0]), b = mid(R[R.length - 1]), pick = (u: number) => (typeof paint === 'function' ? paint(u, 0, u ? b : a) : paint), d0 = V().subVectors(a, mid(R[1])).normalize(), d1 = V().subVectors(b, mid(R[R.length - 2])).normalize(); this.cap(R[0], d0, pick(0)); this.cap(R[R.length - 1], d1, pick(1)); }
    this.net(R, N, paint, true, out < 0);
    return this;
  }
  /** A body skinned over slices. Slices stand across the line through their middles; width is along z. */
  loft(s: Slice[], paint: Paint, o: { sub?: number; ring?: number; caps?: boolean } = {}) {
    const n = (s.length - 1) * this.k(o.sub ?? 6, 2), m = this.k(o.ring ?? 26, 8), line = through(s.map((q) => q.at)), R: THREE.Vector3[][] = [];
    const val = (f: (q: Slice) => number, u: number) => { const x = u * (s.length - 1), i = Math.min(s.length - 2, Math.floor(x)), t = x - i, g = (k: number) => f(s[Math.min(s.length - 1, Math.max(0, k))]), [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)]; return Math.min(Math.max(b, c), Math.max(Math.min(b, c), 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))); };
    for (let i = 0; i <= n; i++) {
      const u = i / n, c = line(u), t = line(Math.min(1, u + 0.01)).sub(line(Math.max(0, u - 0.01))).normalize(), side = V(0, 0, 1).addScaledVector(t, -t.z).normalize(), up = V().crossVectors(side, t), w = val((q) => q.w, u), h = val((q) => q.h, u), dn = val((q) => q.dn ?? q.h, u), e = 2 / val((q) => q.n ?? 2.4, u);
      R.push(Array.from({ length: m }, (_, j) => { const a = (j / m) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a); return c.clone().addScaledVector(side, Math.sign(x) * Math.abs(x) ** e * w).addScaledVector(up, Math.sign(y) * Math.abs(y) ** e * (y > 0 ? h : dn)); }));
    }
    return this.rings(R, paint, o.caps ?? true);
  }
  /** A pipe along a smooth line, its radius free to change on the way. */
  pipe(pts: P3[], r: number | number[], paint: Paint, o: { seg?: number; ring?: number; flat?: number } = {}) {
    const line = through(pts), n = this.k(o.seg ?? pts.length * 6, 2), m = this.k(o.ring ?? 10, 5), R: THREE.Vector3[][] = [], side = V(0, 0, 1), t0 = line(0.02).sub(line(0)).normalize(); if (Math.abs(t0.z) > 0.9) side.set(1, 0, 0);
    for (let i = 0; i <= n; i++) {
      const u = i / n, c = line(u), t = line(Math.min(1, u + 0.01)).sub(line(Math.max(0, u - 0.01))).normalize(); side.addScaledVector(t, -t.dot(side)).normalize();
      const up = V().crossVectors(side, t), x = u * ((typeof r === 'number' ? [r] : r).length - 1), j = Math.floor(x), rr = typeof r === 'number' ? r : THREE.MathUtils.lerp(r[j], r[Math.min(r.length - 1, j + 1)], x - j);
      R.push(Array.from({ length: m }, (_, k) => { const a = (k / m) * Math.PI * 2; return c.clone().addScaledVector(side, Math.cos(a) * rr).addScaledVector(up, Math.sin(a) * rr * (o.flat ?? 1)); }));
    }
    return this.rings(R, paint);
  }
  /** Straight rod, or a cone with two radii. */
  rod(a: P3, b: P3, r: number, f: Finish, r2 = r, ring = 12) {
    const A = of(a), d = of(b).sub(A), g = new THREE.CylinderGeometry(r2, r, d.length(), this.k(ring, 5));
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize())); A.addScaledVector(d, 0.5);
    return this.geo(g, f, [A.x, A.y, A.z]);
  }
  /** A curved sheet of thickness `t`, from a formula. */
  sheet(f: (u: number, v: number) => THREE.Vector3, nu: number, nv: number, t: number, paint: Paint) {
    if (t < 0) { const g = f; f = (u, v) => g(1 - u, v); t = -t; if (typeof paint === 'function') { const q = paint; paint = (u, v, p) => q(1 - u, v, p); } } // seen from the other side
    nu = this.k(nu, 2); nv = this.k(nv, 2);
    const P = Array.from({ length: nu + 1 }, (_, i) => Array.from({ length: nv + 1 }, (_, j) => f(i / nu, j / nv))), N = this.normals(P, false), B = P.map((r, i) => r.map((p, j) => p.clone().addScaledVector(N[i][j], -t)));
    this.net(P, N, paint, false); this.net(B, N.map((r) => r.map((n) => n.clone().negate())), paint, false, false); // back face: same net, turned over below
    const back = this.idx.splice(this.idx.length - nu * nv * 6); for (let i = 0; i < back.length; i += 3) this.idx.push(back[i], back[i + 2], back[i + 1]);
    const rim = (i: number, j: number, i2: number, j2: number, u: number, v: number) => {
      const a = P[i][j], b = P[i2][j2], c = B[i2][j2], d = B[i][j], n = V().crossVectors(V().subVectors(b, a), V().subVectors(d, a)).normalize(), fi = typeof paint === 'function' ? paint(u, v, a) : paint, q = [a, b, c, d].map((p) => this.put(p, n, fi));
      this.idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    };
    for (let i = 0; i < nu; i++) { rim(i + 1, 0, i, 0, i / nu, 0); rim(i, nv, i + 1, nv, i / nu, 1); }
    for (let j = 0; j < nv; j++) { rim(0, j, 0, j + 1, 0, j / nv); rim(nu, j + 1, nu, j, 1, j / nv); }
    return this;
  }
  /** Bodywork stretched between two lines, bulging sideways in the middle. */
  panel(top: P3[], bottom: P3[], bulge: number, paint: Paint, o: { t?: number; nu?: number; nv?: number; tight?: number } = {}) { const S = face(top, bottom, bulge, o.tight); return this.sheet(S, o.nu ?? 22, o.nv ?? 8, S.side * (o.t ?? 0.004), paint); }
  /** A sticker on a panel: `cut` says which part of the panel (0 to 1 both ways) it covers. */
  decal(S: Face, cut: (u: number, v: number) => [number, number], paint: Paint, lift = 0.0016, nu = 16, nv = 5) { return this.sheet((u, v) => { const p = S(...cut(u, v)); p.z += S.side * lift; return p; }, nu, nv, S.side * 0.001, paint); }
  /** Flat artwork laid on a surface: any outline in the surface's own u and v, seen from the `out` side. Cut fine enough to follow the curve. */
  sticker(S: (u: number, v: number) => THREE.Vector3, outline: [number, number][], f: Finish, out: P3, lift = 0.0016, max = 0.09) {
    const pts = outline.map(([u, v]) => new THREE.Vector2(u, v)), seen = new Map<string, number>(), o = of(out), a = V(), b = V(), e = 0.004, limit = max / Math.max(0.5, this.q);
    const put = (p: THREE.Vector2) => { const key = `${p.x.toFixed(5)},${p.y.toFixed(5)}`; let i = seen.get(key); if (i === undefined) { a.subVectors(S(p.x + e, p.y), S(p.x - e, p.y)); b.subVectors(S(p.x, p.y + e), S(p.x, p.y - e)); const n = a.clone().cross(b).normalize(); if (n.dot(o) < 0) n.negate(); seen.set(key, (i = this.put(S(p.x, p.y).addScaledVector(n, lift), n, f))); } return i; };
    const at = (i: number) => V(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]), nor = (i: number) => V(this.nor[i * 3], this.nor[i * 3 + 1], this.nor[i * 3 + 2]);
    const cut = (p: THREE.Vector2, q: THREE.Vector2, r: THREE.Vector2, deep: number) => {
      const l = [p.distanceTo(q), q.distanceTo(r), r.distanceTo(p)], m = Math.max(...l);
      if (m > limit && deep < 10) { const i = l.indexOf(m), [x, y, z] = [[p, q, r], [q, r, p], [r, p, q]][i], h = x.clone().add(y).multiplyScalar(0.5); cut(x, h, z, deep + 1); cut(h, y, z, deep + 1); return; }
      const [i, j, k] = [put(p), put(q), put(r)], A = at(i); if (at(j).sub(A).cross(at(k).sub(A)).dot(nor(i)) > 0) this.idx.push(i, j, k); else this.idx.push(i, k, j);
    };
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(pts, [])) cut(pts[i], pts[j], pts[k], 0);
    return this;
  }
  /** Rounded block. */
  box(at: P3, size: P3, f: Finish, bevel = 0.008, rot: P3 = [0, 0, 0]) {
    const [w, h, d] = size, b = Math.min(bevel, w / 2.2, h / 2.2, d / 2.2), s = new THREE.Shape(); if (b < 0.0015) return this.geo(new THREE.BoxGeometry(w, h, d), f, at, rot);
    s.moveTo(-w / 2 + b, -h / 2 + b); s.lineTo(w / 2 - b, -h / 2 + b); s.lineTo(w / 2 - b, h / 2 - b); s.lineTo(-w / 2 + b, h / 2 - b); s.closePath();
    return this.geo(new THREE.ExtrudeGeometry(s, { depth: d - b * 2, bevelSize: b, bevelThickness: b, bevelSegments: this.q > 0.7 ? 3 : 1 }).translate(0, 0, -d / 2 + b), f, at, rot);
  }
  /** Flat plate with an outline in x and y, holes cut through, standing at z. */
  plate(outline: [number, number][], z: number, thick: number, f: Finish, holes: [number, number, number][] = [], bevel = 0.002) {
    const s = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))); for (const [x, y, r] of holes) s.holes.push(new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true));
    return this.geo(new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: this.k(8, 4) }).translate(0, 0, z - thick / 2), f);
  }
  /** Turned on a lathe about an axis along z: [radius, z] pairs. */
  turned(profile: [number, number][], at: P3, f: Finish, seg = 32) {
    const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), this.k(seg, 10)); g.rotateX(Math.PI / 2);
    return this.geo(sound(g), f, at);
  }
  ball(at: P3, r: number, f: Paint, scale: P3 = [1, 1, 1], seg = 18) { return this.geo(new THREE.SphereGeometry(r, this.k(seg, 8), this.k(seg * 0.7, 6)), f, at, [0, 0, 0], scale); }
  /** Bolt heads in a circle facing along z. */
  bolts(x: number, y: number, z: number, r: number, n: number, f: Finish, size = 0.006, from = 0) { for (let i = 0; i < n; i++) { const a = from + (i / n) * Math.PI * 2; this.geo(new THREE.CylinderGeometry(size, size, 0.008, 6).rotateX(Math.PI / 2), f, [x + Math.cos(a) * r, y + Math.sin(a) * r, z]); } return this; }
  /** Coil spring. */
  spring(a: P3, b: P3, r: number, wire: number, turns: number, f: Finish) {
    const A = of(a), d = of(b).sub(A), q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()), n = this.k(turns * 14, 20), m = this.k(7, 4), R: THREE.Vector3[][] = [];
    for (let i = 0; i <= n; i++) { const t = i / n, w = t * turns * Math.PI * 2, out = V(Math.cos(w), 0, Math.sin(w)); R.push(Array.from({ length: m }, (_, j) => { const s = (j / m) * Math.PI * 2; return out.clone().multiplyScalar(r + Math.cos(s) * wire).add(V(0, t * d.length() + Math.sin(s) * wire, 0)).applyQuaternion(q).add(A); })); }
    return this.rings(R, f);
  }
  geometry() {
    const g = new THREE.BufferGeometry(), set = (k: string, a: number[], n: number) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    set('position', this.pos, 3); set('normal', this.nor, 3); set('color', this.col, 3); set('fin', this.fin, 4);
    if (this.bones) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4)); set('skinWeight', this.sw, 4); }
    g.setIndex(this.idx); return g;
  }
  mesh() { const m = new THREE.Mesh(this.geometry(), kitMaterial()); m.castShadow = m.receiveShadow = true; return m; }
}
/** Turn a lathed shape the right way out if its profile was drawn from the far end. */
function sound(g: THREE.BufferGeometry) {
  const p = g.attributes.position, n = g.attributes.normal, i = g.index!, a = V(), b = V(), c = V(); let vol = 0;
  for (let k = 0; k < i.count; k += 3) { a.fromBufferAttribute(p, i.getX(k)); b.fromBufferAttribute(p, i.getX(k + 1)); c.fromBufferAttribute(p, i.getX(k + 2)); vol += a.dot(b.cross(c)); }
  if (vol < 0) { for (let k = 0; k < i.count; k += 3) { const x = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, x); } for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k)); }
  return g;
}

let shared: THREE.MeshStandardMaterial | undefined;
/** The one material every baked mesh uses. Never dispose of it. */
export function kitMaterial() {
  if (shared) return shared;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 fin; varying vec4 vFin; varying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFin = fin; vObj = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vFin; varying vec3 vObj;
      float kHash(vec3 p){ p = fract(p*.3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float kNoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
        return mix(mix(mix(kHash(i),kHash(i+vec3(1,0,0)),f.x),mix(kHash(i+vec3(0,1,0)),kHash(i+vec3(1,1,0)),f.x),f.y),mix(mix(kHash(i+vec3(0,0,1)),kHash(i+vec3(1,0,1)),f.x),mix(kHash(i+vec3(0,1,1)),kHash(i+vec3(1,1,1)),f.x),f.y),f.z); }
      float kRough = 1., kMetal = 1., kBump = 0.;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { float near = 1. - smoothstep(3., 9., length(vViewPosition)); int k = int(vFin.z + .5); vec3 p = vObj;
        kRough = vFin.x; kMetal = vFin.y;
        if (near > 0.) {
          if (k == 1) { kBump = kNoise(p*900.)*.00022; }
          else if (k == 2) { float w = (sin(p.x*2400.)*sin(p.y*2400.) + sin(p.z*2400.)*sin(p.y*2400.))*(1. - smoothstep(.0003,.0009,fwidth(p.y) + fwidth(p.z))); kBump = (kNoise(p*vec3(26.,17.,26.))*.0052 + kNoise(p*vec3(60.,38.,60.))*.0016) + w*.00005; }
          else if (k == 3) { float n = kNoise(p*420.); kBump = n*.0005 + kNoise(p*34.)*.0014; }
          else if (k == 4) { vec2 q = vec2(p.x + p.z*.7, p.y + p.z*.7)*210.; float c = step(.5, fract((floor(q.x) + floor(q.y))*.5)); float t = c > .5 ? fract(q.x) : fract(q.y); diffuseColor.rgb *= .55 + .9*sin(t*3.14159)*(.5 + .5*c); kRough *= .8 + .4*c; }
          else if (k == 5) { kBump = kNoise(p*700.)*.00007; kRough *= .9 + .25*kNoise(p*60.); diffuseColor.rgb *= .93 + .12*kNoise(p*45.); }
          else if (k == 6) { kBump = kNoise(p*500.)*.0003; diffuseColor.rgb *= .8 + .45*kNoise(p*38.); }
          else if (k == 7) { float w = sin((p.x + p.y + p.z)*1500.)*(1. - smoothstep(.0004,.0014,fwidth(p.x + p.y + p.z))); kBump = kNoise(p*vec3(22.,13.,22.))*.006 + w*.00008; diffuseColor.rgb *= (.80 + .35*kNoise(p*vec3(9.,7.,9.)))*(1. + .10*w); }
          else if (k == 8) { vec2 q = vec2(p.x + p.z, p.y)*380.; float h = length(fract(q + vec2(step(.5, fract(q.y*.5))*.5, 0.)) - .5), wide = max(fwidth(q.y), fwidth(q.x)); diffuseColor.rgb *= mix(.45 + .55*smoothstep(.2,.36,h), .90, smoothstep(.12,.42,wide)); kBump = kNoise(p*vec3(24.,15.,24.))*.004; }
          kBump *= near;
        }
        // Dust and mud settle low down and in patches.
        float d = vFin.w; if (d > 0.) { float n = kNoise(p*11.)*.55 + kNoise(p*37.)*.3 + kNoise(p*130.)*.15, a = smoothstep(1. - d, 1.25 - d, n + d*.12);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.17,.105,.058)*(.75 + .5*n), a*.92); kRough = mix(kRough, .95, a); kMetal *= 1. - a; kBump += a*n*.0025*near; } }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= kRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= kMetal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1);
        vec3 g = sign(det)*(dFdx(kBump)*r1 + dFdy(kBump)*r2); normal = normalize(abs(det)*normal - g); }`)
      // Without a sky to mirror (graphics V1), a simple one stands in, or bare metal would look black.
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #ifndef USE_ENVMAP
      { vec3 r = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); float h = smoothstep(-.25 - .5*material.roughness, .25 + .5*material.roughness, r.y), f = pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 5.);
        reflectedLight.indirectSpecular += mix(vec3(.20,.17,.13), mix(vec3(.85,.90,.95), vec3(.42,.58,.82), smoothstep(.1,.8,r.y)), h)*(material.specularColor + (1. - material.roughness)*f*.6)*(1. - .55*material.roughness); }
      #endif`);
  };
  return (shared = enhance(m, 'plain'));
}
/** Lamps and glass, which need materials of their own. */
export const lamp = (c: number, glow: number, strength: number) => enhance(new THREE.MeshStandardMaterial({ color: c, emissive: glow, emissiveIntensity: strength, roughness: 0.25 }), 'plain');
export const glass = (c: number, opacity: number) => enhance(new THREE.MeshStandardMaterial({ color: c, roughness: 0.05, metalness: 0.25, transparent: true, opacity, side: THREE.DoubleSide }), 'plain');
