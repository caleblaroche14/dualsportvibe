import * as THREE from 'three';
import type { WheelSpec } from '../physics/specs';
import type { BikeColours } from '../garage/setup';
import { fin, Kit, mix, SKIN, type Finish, type P3 } from './kit';

/** Finishes shared by every bike. */
export const METAL = {
  alloy: fin(0xa9abaf, 0.36, 0.92, SKIN.cast), cases: fin(0x6e7176, 0.5, 0.85, SKIN.cast), dark: fin(0x2c2e33, 0.5, 0.75, SKIN.cast), steel: fin(0xc4c6ca, 0.2, 1), chrome: fin(0xe3e5e8, 0.08, 1),
  titanium: fin(0x9d978f, 0.3, 1), gold: fin(0xb8892f, 0.3, 0.95), bolt: fin(0x8a8d92, 0.3, 1), black: fin(0x131416, 0.55, 0.05, SKIN.grain), gloss: fin(0x0b0c0e, 0.18, 0.1),
  rubber: fin(0x17171a, 0.92, 0, SKIN.rubber), hose: fin(0x101114, 0.6), carbon: fin(0x24262a, 0.28, 0.25, SKIN.carbon), brass: fin(0xb98a3c, 0.35, 0.95),
};
export const paintOf = (c: BikeColours) => ({
  main: fin(c.main, 0.24), accent: fin(c.accent, 0.3), trim: fin(c.trim, 0.34), frame: fin(c.frame, 0.36, 0.25), seat: fin(c.seat, 0.86, 0, SKIN.leather), plastic: fin(c.main, 0.36), rim: fin(c.rim, 0.28, 0.82),
});
export type Paints = ReturnType<typeof paintOf>;

/** Disc with a wavy edge and holes. */
function disc(k: Kit, r: number, z: number, waves: number) {
  const n = waves * 6, edge: [number, number][] = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, w = r - 0.0035 + 0.0035 * Math.cos(a * waves); return [Math.cos(a) * w, Math.sin(a) * w]; }), holes: [number, number, number][] = [[0, 0, r * 0.68]];
  if (k.q > 0.7) for (let i = 0; i < waves * 2; i++) { const a = ((i + 0.5) / (waves * 2)) * Math.PI * 2, q = r * (i % 2 ? 0.76 : 0.88); holes.push([Math.cos(a) * q, Math.sin(a) * q, 0.0045]); }
  k.plate(edge, z, 0.0035, METAL.steel, holes, 0);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; k.rod([Math.cos(a) * 0.035, Math.sin(a) * 0.035, z], [Math.cos(a + 0.35) * r * 0.72, Math.sin(a + 0.35) * r * 0.72, z], 0.0045, METAL.dark); }
}
function sprocket(k: Kit, r: number, z: number, f: Finish) {
  const teeth = 44, n = teeth * 4, edge: [number, number][] = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, w = r + (i % 4 < 2 ? 0.004 : -0.003); return [Math.cos(a) * w, Math.sin(a) * w]; }), holes: [number, number, number][] = [[0, 0, r * 0.44]];
  if (k.q > 0.7) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; holes.push([Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7, r * 0.14]); }
  k.plate(edge, z, 0.006, f, holes, 0); k.bolts(0, 0, z - 0.005, r * 0.54, 6, METAL.bolt, 0.005, 0.5);
}
/** Section across a tyre: a flattened crown between two shoulders. */
function tyre(k: Kit, s: WheelSpec, bead: number, wall: Finish, tread: Finish) {
  const T = s.tube, deep = s.radius - bead, n = k.k(18, 8), R: THREE.Vector3[][] = [], m = k.k(64, 22);
  for (let i = 0; i < m; i++) { const a = (i / m) * Math.PI * 2; R.push(Array.from({ length: n + 1 }, (_, j) => { const q = (j / n) * Math.PI, w = Math.cos(q) * T * (0.8 + 0.2 * Math.sin(q)), r = bead + deep * Math.sin(q) ** 0.72; return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, w); })); }
  k.sheet((u, v) => { const x = (u * m) % m, y = v * n, i = Math.floor(x) % m, j = Math.min(n - 1, Math.floor(y)), a = R[i][j].clone().lerp(R[i][j + 1], y - j), b = R[(i + 1) % m][j].clone().lerp(R[(i + 1) % m][j + 1], y - j); return a.lerp(b, x - Math.floor(x)); }, m / k.q, n / k.q, -0.004, (_, v) => (Math.abs(v - 0.5) < 0.34 ? tread : wall));
}
/** Tapered tread block. */
function knob(k: Kit, a: number, row: number, r: number, long: number, wide: number, tall: number, f: Finish) {
  const g = new THREE.BoxGeometry(tall, long, wide), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getX(i) > 0) { p.setY(i, p.getY(i) * 0.8); p.setZ(i, p.getZ(i) * 0.82); }
  g.translate(r, 0, 0).rotateY(0); g.computeVertexNormals(); k.geo(g.applyMatrix4(new THREE.Matrix4().makeRotationZ(a)), f, [0, 0, 0]); void row;
}
export function dirtWheel(k: Kit, s: WheelSpec, p: Paints, front: boolean, tyres: number, middle: Finish = METAL.dark) {
  const T = s.tube, bead = s.radius - T * 1.75, rim = bead - 0.004, dusty = fin(0x1c1b1b, 0.95, 0, SKIN.rubber);
  tyre(k, tyres === 2 ? s : { ...s, radius: s.radius - 0.011 }, bead, METAL.rubber, dusty);
  if (tyres === 2) treadLines(k, s, dusty); else {
    // Knobs in rows across the crown: staggered pairs in the middle, big square ones on the shoulders.
    const big = tyres === 1 ? 1.25 : 1, count = Math.round((front ? 40 : 36) / (tyres === 1 ? 1.22 : 1)), rows = front ? [[0, 0.5, 0.95], [0.52, 0, 0.8], [-0.52, 0, 0.8], [1.02, 0.5, 0.7], [-1.02, 0.5, 0.7]] : [[0.2, 0, 0.8], [-0.2, 0.5, 0.8], [0.66, 0.5, 0.85], [-0.66, 0, 0.85], [1.08, 0.2, 0.7], [-1.08, 0.7, 0.7]];
    for (const [tilt, off, w] of rows) for (let i = 0; i < count; i++) {
      const g = new THREE.BoxGeometry(0.015 * big, (front ? 0.024 : 0.027) * big, (front ? 0.024 : 0.029) * w * big), q = g.attributes.position; for (let j = 0; j < q.count; j++) if (q.getX(j) > 0) { q.setY(j, q.getY(j) * 0.8); q.setZ(j, q.getZ(j) * 0.84); }
      const e = 0.86, crown = s.radius - 0.011 - bead - 0.0, x = bead + crown * Math.cos(tilt) ** 0.72 * 0.995, z = Math.sin(tilt) * T * e;
      g.rotateY(-tilt * 0.85); g.translate(x + 0.003, 0, z); g.rotateZ(((i + off) / count) * Math.PI * 2); g.computeVertexNormals(); k.geo(g, dusty);
    }
  }
  // Rim: two lips, a deep well between, and the spokes
  k.turned([[rim + 0.007, -T * 0.62], [rim - 0.002, -T * 0.66], [rim - 0.007, -T * 0.55], [rim - 0.012, -T * 0.3], [rim - 0.017, 0], [rim - 0.012, T * 0.3], [rim - 0.007, T * 0.55], [rim - 0.002, T * 0.66], [rim + 0.007, T * 0.62], [rim + 0.002, T * 0.3], [rim - 0.004, 0], [rim + 0.002, -T * 0.3], [rim + 0.007, -T * 0.62]], [0, 0, 0], p.rim, 64);
  const hub = front ? 0.026 : 0.034; k.turned([[0.009, -0.075], [hub, -0.07], [hub, -0.052], [0.05, -0.05], [0.05, -0.043], [hub * 0.85, -0.036], [hub * 0.8, 0], [hub * 0.85, 0.036], [0.05, 0.043], [0.05, 0.05], [hub, 0.052], [hub, 0.07], [0.009, 0.075]], [0, 0, 0], middle, 28);
  for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2, side = i % 2 ? 1 : -1, lean = (i % 4 < 2 ? 1 : -1) * 0.36, R = rim - 0.014; k.rod([Math.cos(a + lean) * 0.048, Math.sin(a + lean) * 0.048, side * 0.046], [Math.cos(a) * R, Math.sin(a) * R, side * 0.004], 0.0019, METAL.steel, 0.0019, 5); if (k.q > 0.7) k.rod([Math.cos(a) * (R - 0.014), Math.sin(a) * (R - 0.014), side * 0.005], [Math.cos(a) * R, Math.sin(a) * R, side * 0.004], 0.0035, METAL.brass, 0.0035, 6); }
  disc(k, front ? 0.128 : 0.112, front ? -0.066 : 0.07, front ? 10 : 9);
  if (!front) sprocket(k, 0.106, -0.075, METAL.alloy);
  k.rod([0, 0, -0.105], [0, 0, 0.105], 0.009, METAL.bolt);
}
/** Grooves of a road tyre, laid as thin dark strips. */
function treadLines(k: Kit, s: WheelSpec, f: Finish) {
  const T = s.tube, dark = { ...f, c: 0x050506 }; for (let i = 0; i < 22; i++) for (const d of [-1, 1]) {
    const a = ((i + (d > 0 ? 0.5 : 0)) / 22) * Math.PI * 2, pts: P3[] = [0.1, 0.35, 0.62, 0.86].map((q, j) => { const r = s.radius - T * 1.75 + T * 1.75 * Math.cos(q) ** 0.72 + 0.0002, b = a + j * 0.055; return [Math.cos(b) * r, Math.sin(b) * r, Math.sin(q) * T * 0.93 * d]; });
    k.pipe(pts, [0.0008, 0.0026, 0.0026, 0.0008], dark, { seg: 7, ring: 5 });
  }
}
export function roadWheel(k: Kit, s: WheelSpec, p: Paints, front: boolean, tyres: number, _middle?: Finish) {
  const T = s.tube, bead = 0.216, w = T * 0.86, rub = fin(0x161617, 0.78, 0, SKIN.rubber); tyre(k, s, bead + 0.006, METAL.rubber, rub); if (tyres !== 1) treadLines(k, { ...s, tube: T }, rub); else for (let i = 0; i < 34; i++) for (const q of [-0.9, -0.45, 0, 0.45, 0.9]) knob(k, ((i + (Math.abs(q) === 0.45 ? 0.5 : 0)) / 34) * Math.PI * 2, 0, s.radius - 0.004 - (1 - Math.cos(q)) * T * 0.9, 0.03, 0.02, 0.008, rub);
  k.turned([[bead + 0.012, -w], [bead + 0.004, -w - 0.003], [bead - 0.006, -w * 0.9], [bead - 0.02, -w * 0.55], [bead - 0.024, 0], [bead - 0.02, w * 0.55], [bead - 0.006, w * 0.9], [bead + 0.004, w + 0.003], [bead + 0.012, w], [bead + 0.002, w * 0.6], [bead - 0.01, 0], [bead + 0.002, -w * 0.6], [bead + 0.012, -w]], [0, 0, 0], p.rim, 72);
  // Five pairs of cast spokes that split toward the rim
  for (let i = 0; i < 5; i++) for (const d of [-0.17, 0.17]) { const a = (i / 5) * Math.PI * 2, c = Math.cos, q = Math.sin; k.loft([{ at: [c(a) * 0.03, q(a) * 0.03, 0], w: 0.026, h: 0.014 }, { at: [c(a + d * 0.45) * 0.1, q(a + d * 0.45) * 0.1, 0], w: 0.019, h: 0.009 }, { at: [c(a + d) * (bead - 0.016), q(a + d) * (bead - 0.016), 0], w: 0.024, h: 0.012 }], p.rim, { sub: 5, ring: 10 }); }
  k.turned([[0.012, -0.07], [0.038, -0.062], [0.045, -0.03], [0.045, 0.03], [0.038, 0.062], [0.012, 0.07]], [0, 0, 0], p.rim, 30);
  if (front) for (const z of [-0.076, 0.076]) disc(k, 0.16, z, 12); else { disc(k, 0.11, 0.09, 9); sprocket(k, 0.1, -0.098, METAL.dark); }
  k.rod([0, 0, -0.115], [0, 0, 0.115], 0.012, METAL.bolt);
}

/** Gripping block over a disc. */
export function caliper(k: Kit, at: P3, turn: number, f: Finish) {
  k.in(at, [0, 0, turn], () => { k.box([0, 0, 0.014], [0.042, 0.1, 0.03], f, 0.01).box([0, 0, -0.014], [0.036, 0.09, 0.018], f, 0.007); for (const y of [-0.024, 0.024]) k.turned([[0.001, 0.005], [0.012, 0.005], [0.014, 0]], [0, y, 0.028], METAL.bolt, 14); k.rod([0.012, 0.045, 0], [0.012, 0.062, 0], 0.005, METAL.brass); });
}
/** Chain from the engine to the back wheel, link by link. */
export function chain(k: Kit, L: number, z: number, ra: number, rb: number) {
  const n = k.q > 0.7 ? 44 : 0, link = fin(0x6f6a5e, 0.45, 0.9), pin = fin(0x3a3935, 0.5, 0.9);
  for (const s of [-1, 1]) { const y0 = ra * s, y1 = rb * s; if (!n) { k.box([-L / 2, (y0 + y1) / 2, z], [L, 0.012, 0.014], pin, 0, [0, 0, Math.atan2(y0 - y1, L)]); continue; } for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; k.box([-L * t, y0 + (y1 - y0) * t, z], [(L / n) * 1.12, 0.0125, i % 2 ? 0.013 : 0.0085], i % 2 ? link : pin, 0, [0, 0, Math.atan2(y0 - y1, L)]); } }
}
/** Small turn signal on a stalk. */
export function signal(k: Kit, a: P3, b: P3, face: 1 | -1) { k.rod(a, b, 0.006, METAL.black, 0.008); k.box(b, [0.03, 0.026, 0.05], METAL.black, 0.009); k.ball([b[0] + face * 0.012, b[1], b[2]], 0.021, fin(0xe8760f, 0.2), [0.5, 0.55, 1.05], 12); }
export function mirror(k: Kit, foot: P3, head: P3, s: number) { k.pipe([foot, [foot[0] + 0.01, (foot[1] + head[1]) / 2 + 0.02, (foot[2] + head[2]) / 2], head], 0.005, METAL.black, { seg: 10, ring: 7 }); k.loft([{ at: [head[0] - 0.014, head[1] + 0.028, head[2] + 0.012 * s], w: 0.052, h: 0.036, n: 3 }, { at: [head[0] + 0.004, head[1] + 0.028, head[2] + 0.012 * s], w: 0.057, h: 0.041, n: 3 }, { at: [head[0] + 0.026, head[1] + 0.028, head[2] + 0.012 * s], w: 0.026, h: 0.018 }], (u) => (u < 0.02 ? METAL.chrome : METAL.black), { sub: 4 }); }
export function plateHolder(k: Kit, top: P3, foot: P3) {
  k.panel([[top[0], top[1], 0.05], [foot[0] + 0.02, foot[1] + 0.08, 0.05]], [[top[0], top[1], -0.05], [foot[0] + 0.02, foot[1] + 0.08, -0.05]], 0, METAL.black, { t: 0.005, nu: 4, nv: 3 });
  k.box(foot, [0.004, 0.135, 0.18], fin(0xe6e7e2, 0.5), 0.0015, [0, 0, -0.18]); k.box([foot[0] - 0.004, foot[1] + 0.004, foot[2]], [0.003, 0.05, 0.13], fin(0x24407c, 0.5), 0, [0, 0, -0.18]);
}
/** Muffler from `a` back to `b`. */
export function muffler(k: Kit, a: P3, b: P3, r: number, kind: number, road: boolean) {
  const body = [METAL.alloy, METAL.titanium, METAL.carbon, METAL.dark, METAL.titanium][kind], end = kind === 1 ? METAL.carbon : kind === 0 ? METAL.black : METAL.steel, d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), at = (t: number): P3 => [a[0] + d.x * t, a[1] + d.y * t, a[2] + d.z * t], to = kind === 3 ? 0.62 : 1, sq = kind === 1 ? 4.5 : kind === 2 ? 2 : 2.6;
  const ring = (t: number, q: number, n = sq) => ({ at: at(t * to), w: r * q, h: r * q * (kind === 1 ? 1.12 : 1.05), n });
  k.loft([ring(0, 0.45, 2), ring(0.1, 0.92), ring(0.14, 1)], METAL.steel, { sub: 4 });
  k.loft([ring(0.13, 1.0), ring(0.3, 1.02), ring(0.85, 1.02), ring(0.88, 1)], body, { sub: 4 });
  k.loft([ring(0.87, 1.05), ring(0.93, 1.05), ring(0.99, kind === 3 ? 0.9 : 0.72), ring(1.0, 0.6)], end, { sub: 4 });
  k.loft([ring(0.14, 1.03), ring(0.165, 1.03)], METAL.steel, { sub: 2 }); // band
  const out = at(to * 1.0), o2 = at(to * 1.055); k.pipe([at(to * 0.95), out, o2], [r * 0.5, r * 0.5, r * 0.52], METAL.steel, { seg: 4, ring: 16 }); k.rod(o2, at(to * 1.057), r * 0.42, fin(0x020202, 1), r * 0.42, 16);
  if (!road) k.rod(at(0.35), [at(0.35)[0] + 0.02, at(0.35)[1] + 0.06, at(0.35)[2] - 0.05], 0.007, METAL.bolt);
}
/** Header colour: blue and straw near the head, plain steel after. */
export const heat = (base: Finish) => (u: number): Finish => (u < 0.12 ? { ...base, c: mix(0x4a4f86, 0x8a6a8a, u / 0.12), r: 0.24 } : u < 0.32 ? { ...base, c: mix(0xa07a4e, base.c, (u - 0.12) / 0.2), r: 0.24 } : base);
