import * as THREE from 'three';
import { bags, dirtFace, hug, lights, upright, type Site } from './bike2';
import { caliper, chain, heat, METAL as M, muffler, plateHolder } from './bikeParts';
import { face, fin, SKIN, through, type Finish, type Kit, type P3 } from './kit';
import { flat, skin, word, type Line, type Surface } from './lettering';

/**
 * The CRF300L, modelled on one particular Rally: a tall clear screen fixed to the frame over two round lamps, hooked
 * red shrouds, gold forks behind red guards, a deep belly pan and a black-shrouded can. As in drz.ts, numbers are in
 * the bike frame of specs.ts (origin on the ground under the rear axle, x forward, y up, z right) unless it says so.
 */
const SIDES = [-1, 1] as const;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const BLACK = fin(0x141517, 0.5, 0.05), PLASTIC = fin(0x232427, 0.72, 0, SKIN.grain), PAN = fin(0x4c4d4f, 0.7, 0.15, SKIN.cast), CASES = fin(0x4b4d51, 0.48, 0.8, SKIN.cast), COVER = fin(0x9a9da2, 0.36, 0.9, SKIN.cast), GOLD = fin(0xb08a4c, 0.28, 0.92), AMBER = fin(0xf07a12, 0.2), WHITE = fin(0xf4f4f2, 0.3);

export function crf(s: Site) {
  chassis(s); engine(s); exhaust(s); bodywork(s); tail(s); swingarm(s); cowl(s); front(s); cockpit(s);
}
const hex = (k: Kit, at: P3, r: number, f: Finish = M.bolt) => k.geo(new THREE.CylinderGeometry(r, r, 0.01, 6).rotateX(Math.PI / 2), f, at);
/** Domed screw on a panel. */
const screw = (k: Kit, S: Surface, u: number, v: number, z: number) => { const c = S(u, v); k.rod([c.x, c.y, c.z - 0.003 * z], [c.x, c.y, c.z + 0.004 * z], 0.008, BLACK, 0.007, 12); k.rod([c.x, c.y, c.z], [c.x, c.y, c.z + 0.0046 * z], 0.004, M.steel, 0.004, 6); };

// ------------------------------------------------------------------ frame, pegs, controls
function chassis(s: Site) {
  const { frame: k, p, out } = s, a = out(0, 0.79);
  k.rod(out(0, 0.69), out(0, 0.875), 0.03, p.frame);
  for (const z of SIDES) {
    k.pipe([[a[0], a[1], 0.024 * z], [0.9, 0.87, 0.075 * z], [0.68, 0.75, 0.102 * z], [0.6, 0.6, 0.108 * z], [0.585, 0.4, 0.102 * z]], [0.018, 0.02, 0.019], p.frame, { seg: 26, ring: 12 });
    k.pipe([[a[0] + 0.01, a[1] - 0.07, 0.012 * z], [0.97, 0.64, 0.035 * z], [0.94, 0.42, 0.06 * z], [0.86, 0.305, 0.08 * z], [0.7, 0.29, 0.09 * z], [0.585, 0.36, 0.102 * z]], 0.014, p.frame, { seg: 28 });
    k.pipe([[0.66, 0.765, 0.098 * z], [0.3, 0.79, 0.082 * z], [-0.28, 0.865, 0.06 * z]], 0.0105, p.frame, { seg: 12 }); k.pipe([[0.6, 0.53, 0.106 * z], [0.34, 0.67, 0.096 * z], [0.04, 0.82, 0.076 * z]], 0.0105, p.frame, { seg: 12 });
    k.plate([[0.545, 0.315], [0.645, 0.315], [0.66, 0.43], [0.64, 0.585], [0.585, 0.585], [0.555, 0.45]], 0.111 * z, 0.012, p.frame, [[0.6, 0.41, 0.016]], 0.003); k.turned([[0.001, 0.126 * z], [0.018, 0.126 * z], [0.02, 0.115 * z]], [0.6, 0.41, 0], M.bolt, 14); hex(k, [0.6, 0.41, 0.131 * z], 0.012);
    // Alloy bracket behind the peg, for the passenger's
    k.plate([[0.42, 0.5], [0.545, 0.42], [0.56, 0.5], [0.45, 0.6]], 0.122 * z, 0.006, M.alloy, [[0.5, 0.505, 0.015], [0.455, 0.555, 0.009]], 0.002);
    k.box([0.6, 0.346, 0.132 * z], [0.042, 0.046, 0.03], M.dark, 0.006); k.box([0.6, 0.357, 0.21 * z], [0.048, 0.01, 0.11], M.dark, 0.004);
    for (const e of [-0.022, 0.022]) { k.box([0.6 + e, 0.363, 0.21 * z], [0.004, 0.018, 0.11], M.steel, 0); if (s.q > 0.7) for (let i = 0; i < 6; i++) k.box([0.6 + e, 0.3745, (0.165 + i * 0.018) * z], [0.004, 0.008, 0.008], M.steel, 0); }
  }
  k.pipe([[0.585, 0.33, 0.128], [0.67, 0.318, 0.158], [0.755, 0.346, 0.168]], [0.008, 0.0065], M.dark, { seg: 10, flat: 1.4 }); k.box([0.767, 0.353, 0.17], [0.036, 0.011, 0.042], M.steel, 0.003);
  k.pipe([[0.665, 0.385, -0.125], [0.73, 0.378, -0.15], [0.775, 0.392, -0.155]], 0.006, M.steel, { seg: 8 }); k.rod([0.778, 0.393, -0.15], [0.778, 0.393, -0.195], 0.0085, M.rubber);
  k.pipe([[0.56, 0.315, -0.12], [0.45, 0.303, -0.15], [0.27, 0.32, -0.156]], 0.0105, BLACK, { seg: 8 }); k.box([0.257, 0.322, -0.158], [0.05, 0.012, 0.04], BLACK, 0.004); // side stand
  k.rod([0.5, 0.81, 0], [0.492, 0.69, 0], 0.022, M.dark, 0.022, 16); k.rod([0.49, 0.68, 0], [0.465, 0.45, 0], 0.0095, M.chrome); k.spring([0.496, 0.74, 0], [0.468, 0.49, 0], 0.037, 0.0062, 8, p.main); k.box([0.465, 0.445, 0], [0.05, 0.04, 0.05], M.alloy, 0.01);
}

// ------------------------------------------------------------------ engine, cooling, belly pan
function engine(s: Site) {
  const { frame: k } = s, fine = s.q > 0.7;
  k.loft([{ at: [0.58, 0.42, 0], w: 0.07, h: 0.075, n: 4 }, { at: [0.64, 0.42, 0], w: 0.09, h: 0.1, n: 4 }, { at: [0.76, 0.415, 0], w: 0.092, h: 0.098, n: 4 }, { at: [0.88, 0.41, 0], w: 0.082, h: 0.09, n: 4 }, { at: [0.94, 0.4, 0], w: 0.06, h: 0.06, n: 3 }], CASES, { sub: 4 });
  // Right: clutch cover, bright, with a smaller round cap; left: flywheel cover and the sprocket's
  k.loft([{ at: [0.6, 0.41, 0.09], w: 0.018, h: 0.05, n: 4 }, { at: [0.65, 0.42, 0.096], w: 0.026, h: 0.094, n: 3.2 }, { at: [0.77, 0.42, 0.096], w: 0.028, h: 0.1, n: 3.2 }, { at: [0.87, 0.4, 0.092], w: 0.02, h: 0.06, n: 3 }], CASES, { sub: 5, ring: 24 });
  k.turned([[0.09, 0.105], [0.09, 0.128], [0.084, 0.137], [0.066, 0.141], [0.062, 0.136], [0.04, 0.136], [0.036, 0.141], [0.001, 0.142]], [0.7, 0.44, 0], COVER, 42); k.bolts(0.7, 0.44, 0.134, 0.081, 8, M.bolt, 0.005, 0.2); k.turned([[0.036, 0.1], [0.036, 0.128], [0.03, 0.133], [0.001, 0.134]], [0.845, 0.4, 0], CASES, 22); k.bolts(0.845, 0.4, 0.131, 0.028, 3, M.bolt, 0.0045);
  k.turned([[0.092, -0.075], [0.091, -0.106], [0.08, -0.119], [0.06, -0.122], [0.057, -0.118], [0.001, -0.119]], [0.83, 0.42, 0], CASES, 38); k.bolts(0.83, 0.42, -0.114, 0.08, 8, M.bolt, 0.005); k.turned([[0.02, -0.117], [0.019, -0.127], [0.001, -0.128]], [0.83, 0.42, 0], M.dark, 16);
  k.panel([[0.555, 0.485, -0.106], [0.66, 0.5, -0.111], [0.735, 0.47, -0.109]], [[0.555, 0.345, -0.106], [0.65, 0.342, -0.111], [0.73, 0.367, -0.109]], 0.012, BLACK, { t: 0.01, nu: 8, nv: 5 }); k.rod([0.71, 0.535, -0.08], [0.71, 0.535, 0.03], 0.025, M.dark, 0.025, 16);
  k.in([0.85, 0.5, 0], [0, 0, -0.2], () => {
    k.box([0, 0.07, 0], [0.128, 0.16, 0.128], CASES, 0.014); for (const y of [0.0, 0.055, 0.12]) k.box([0, y, 0], [0.142, 0.007, 0.14], M.dark, 0.002);
    k.box([0, 0.175, 0], [0.15, 0.09, 0.142], CASES, 0.016); k.box([0, 0.243, 0], [0.156, 0.044, 0.148], COVER, 0.016); for (const x of [-0.06, 0.06]) for (const z of SIDES) k.geo(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 6), M.bolt, [x, 0.267, 0.06 * z]);
    k.turned([[0.028, 0.068], [0.028, 0.08], [0.022, 0.084], [0.001, 0.084]], [0, 0.18, 0], COVER, 18); k.pipe([[0, 0.25, 0.05], [0.01, 0.28, 0.095], [-0.05, 0.3, 0.1], [-0.13, 0.31, 0.05]], 0.0055, M.hose, { seg: 12, ring: 7 });
  });
  k.pipe([[0.8, 0.68, 0], [0.71, 0.69, 0], [0.6, 0.69, 0]], [0.026, 0.031, 0.038], M.rubber, { seg: 10, ring: 14 }); k.box([0.735, 0.69, 0], [0.055, 0.07, 0.085], M.alloy, 0.012); k.box([0.39, 0.7, 0], [0.26, 0.17, 0.14], BLACK, 0.03); k.box([0.6, 0.6, -0.04], [0.09, 0.09, 0.07], BLACK, 0.012);
  // Radiators, with tall moulded guards: three columns, three rows, fine vanes behind
  for (const z of SIDES) {
    k.box([0.945, 0.76, 0.118 * z], [0.032, 0.28, 0.115], M.dark, 0.005); for (const y of [0.612, 0.908]) k.box([0.945, y, 0.118 * z], [0.038, 0.022, 0.118], M.alloy, 0.006);
    k.in([0.977, 0.76, 0.12 * z], [0, -0.14 * z, 0], () => { for (const e of [-0.06, -0.021, 0.021, 0.06]) k.box([0, 0, e], [0.026, 0.31, 0.007], BLACK, 0.002); for (const y of [-0.152, -0.055, 0.05, 0.152]) k.box([0, y, 0], [0.024, 0.009, 0.126], BLACK, 0.002); if (fine) for (let i = 0; i < 14; i++) k.box([-0.006, -0.135 + i * 0.0208, 0], [0.008, 0.003, 0.118], PLASTIC, 0, [0, 0, -0.5]); });
    k.pipe([[0.945, 0.605, 0.1 * z], [0.92, 0.55, 0.1 * z], [0.88, 0.49, 0.1 * z]], 0.012, M.hose, { seg: 10, ring: 9 });
  }
  // The pan wraps the whole front and underside, like a bucket
  const pan = (at: P3[]) => through(at), c = pan([[0.575, 0.285, 0], [0.7, 0.25, 0], [0.81, 0.246, 0], [0.93, 0.285, 0], [1.012, 0.4, 0]]), d = pan([[0, 0.05, 0.124], [0, 0.085, 0.148], [0, 0.295, 0.184], [0, 0.27, 0.17], [0, 0.155, 0.1]]);
  const S: Surface = (u, v) => { const q = c(u), w = d(u), t = (2 * v - 1) * Math.PI * 0.5, a = Math.abs(Math.sin(t)), b = Math.cos(t); return V(q.x - a ** 4 * 0.05 * u ** 2, q.y + w.y * (1 - Math.max(0, b) ** 0.6), Math.sign(Math.sin(t)) * a ** 0.62 * w.z); };
  k.sheet(S, 24, 24, S(0.5, 0.52).sub(S(0.5, 0.48)).z > 0 ? 0.005 : -0.005, PAN);
  for (const z of SIDES) { const at = (u: number, h: number) => S(u, z > 0 ? h : 1 - h); for (const [u, h] of [[0.56, 0.95], [0.82, 0.9]]) { const q = at(u, h); k.rod([q.x, q.y, q.z - 0.004 * z], [q.x, q.y, q.z + 0.004 * z], 0.009, M.steel, 0.008, 12); } const side: Surface = (u, v) => at(u, 0.72 + v * 0.26); for (const u of [0.56, 0.62, 0.68]) k.sticker(side, [[u, 0.25], [u + 0.035, 0.25], [u + 0.06, 0.6], [u + 0.025, 0.6]], fin(0x0a0a0b, 0.9), [0, 0, z], 0.002); }
}

// ------------------------------------------------------------------ exhaust
function exhaust(s: Site) {
  const { frame: k, parts } = s, steel = heat(M.steel), a: P3 = [0.25, 0.685, 0.126], b: P3 = [-0.33, 0.862, 0.152];
  k.pipe([[0.945, 0.66, 0.02], [0.985, 0.62, 0.04], [0.985, 0.52, 0.08], [0.93, 0.46, 0.118], [0.82, 0.5, 0.142], [0.68, 0.545, 0.148], [0.54, 0.57, 0.146], [0.4, 0.625, 0.128], [0.25, 0.685, 0.126]], [0.019, 0.019, 0.02, 0.021, 0.024], steel, { seg: 40, ring: 12 });
  if (parts.exhaust) { muffler(k, a, [-0.2, 0.822, 0.147], parts.exhaust === 3 ? 0.057 : 0.055, parts.exhaust, false); if (parts.exhaust === 4) { k.pipe([[0.68, 0.545, 0.14], [0.58, 0.58, 0.03], [0.44, 0.63, -0.1], [0.25, 0.685, -0.126]], 0.021, steel, { seg: 20, ring: 12 }); muffler(k, [a[0], a[1], -a[2]], [-0.2, 0.822, -0.147], 0.055, 4, false); } return; }
  // A deep black can with a slab-sided cover, and a stub of pipe out of the back
  const at = (t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], ring = (t: number, w: number, h: number, n = 3) => ({ at: at(t), w, h, n }), satin = fin(0x1b1c1f, 0.42, 0.35);
  k.loft([ring(0, 0.028, 0.03, 2), ring(0.1, 0.044, 0.052), ring(0.16, 0.05, 0.062)], M.steel, { sub: 4, ring: 26 }); k.loft([ring(0.15, 0.05, 0.063), ring(0.34, 0.055, 0.072), ring(0.75, 0.056, 0.074), ring(0.93, 0.052, 0.068), ring(1, 0.04, 0.052)], satin, { sub: 5, ring: 32 });
  k.pipe([at(0.97), at(1.0), at(1.04)], 0.021, M.steel, { seg: 3, ring: 16 }); k.rod(at(1.035), at(1.0415), 0.018, fin(0x030303, 1), 0.018, 14);
  const C = face([[...at(0.26)].map((q, i) => q + [0, 0.055, 0.042][i]) as P3, [...at(0.6)].map((q, i) => q + [0, 0.062, 0.045][i]) as P3, [...at(0.92)].map((q, i) => q + [0, 0.05, 0.042][i]) as P3], [[...at(0.18)].map((q, i) => q + [0, -0.045, 0.042][i]) as P3, [...at(0.55)].map((q, i) => q + [0, -0.058, 0.045][i]) as P3, [...at(0.95)].map((q, i) => q + [0, -0.03, 0.042][i]) as P3], 0.013); skin(k, C, 18, 8, [0, 0, 1], PLASTIC, 0.006);
  for (const [u, v] of [[0.08, 0.6], [0.92, 0.5], [0.5, 0.86]]) screw(k, C, u, v, 1); for (let i = 0; i < 3; i++) k.sticker(C, [[0.2 + i * 0.07, 0.3], [0.23 + i * 0.07, 0.3], [0.27 + i * 0.07, 0.62], [0.24 + i * 0.07, 0.62]], fin(0x070708, 0.9), [0, 0, 1], 0.0018);
}

// ------------------------------------------------------------------ tank, seat, plastics
function bodywork(s: Site) {
  const { frame: k, p } = s;
  // Tank under black covers; red only on the plastics either side
  k.loft([{ at: [0.52, 0.84, 0], w: 0.06, h: 0.03, dn: 0.05 }, { at: [0.62, 0.865, 0], w: 0.094, h: 0.055, dn: 0.1 }, { at: [0.74, 0.89, 0], w: 0.126, h: 0.09, dn: 0.13 }, { at: [0.86, 0.91, 0], w: 0.142, h: 0.11, dn: 0.15 }, { at: [0.95, 0.915, 0], w: 0.13, h: 0.098, dn: 0.12 }, { at: [1.02, 0.905, 0], w: 0.07, h: 0.05, dn: 0.05 }], BLACK, { sub: 6, ring: 34 });
  k.rod([0.862, 1.012, 0], [0.864, 1.026, 0], 0.036, M.dark, 0.034, 22); k.rod([0.864, 1.026, 0], [0.8645, 1.029, 0], 0.024, M.steel, 0.023, 20); k.box([0.855, 1.03, 0], [0.018, 0.004, 0.007], M.dark, 0.001);
  // The back half of the seat is red, the front black
  const bench: { at: P3; w: number; h: number; dn: number }[] = [{ at: [-0.17, 0.898, 0], w: 0.066, h: 0.014, dn: 0.02 }, { at: [-0.08, 0.888, 0], w: 0.094, h: 0.03, dn: 0.034 }, { at: [0.1, 0.872, 0], w: 0.108, h: 0.034, dn: 0.044 }, { at: [0.26, 0.857, 0], w: 0.107, h: 0.033, dn: 0.048 }, { at: [0.42, 0.856, 0], w: 0.095, h: 0.034, dn: 0.046 }, { at: [0.56, 0.883, 0], w: 0.08, h: 0.034, dn: 0.044 }, { at: [0.68, 0.94, 0], w: 0.062, h: 0.028, dn: 0.034 }, { at: [0.745, 0.977, 0], w: 0.032, h: 0.012, dn: 0.02 }], red: Finish = { ...p.main, r: 0.72, s: SKIN.leather };
  k.loft(bench.map((q) => ({ ...q, n: 3.2 })), (u) => (u < 0.5 ? red : p.seat), { sub: 6, ring: 26 }); k.pipe([[0.262, 0.866, -0.105], [0.27, 0.8905, -0.06], [0.272, 0.892, 0], [0.27, 0.8905, 0.06], [0.262, 0.866, 0.105]], 0.0022, p.seat, { seg: 14, ring: 5 });
  for (const z of SIDES) { k.pipe(bench.slice(1, -1).map((q): P3 => [q.at[0], q.at[1] + q.h * 0.66, q.w * 0.915 * z]), 0.0024, { ...p.seat, r: 0.7 }, { seg: 26, ring: 5 }); shroud(s, z); panels(s, z); }
}
function shroud(s: Site, z: number) {
  const { frame: k, p } = s, out: P3 = [0, 0, z];
  // A hook: from a point beside the fork, back over the tank, then a narrowing leg down to the pan. u runs along it, v from its front edge to its back.
  const outer = through([[1.175, 0.95, 0.118 * z], [1.05, 0.992, 0.156 * z], [0.9, 1.0, 0.172 * z], [0.79, 0.955, 0.172 * z], [0.79, 0.86, 0.188 * z], [0.812, 0.75, 0.204 * z], [0.808, 0.64, 0.212 * z], [0.785, 0.535, 0.2 * z]]), inner = through([[1.18, 0.925, 0.118 * z], [1.1, 0.915, 0.15 * z], [1.02, 0.9, 0.178 * z], [0.965, 0.865, 0.19 * z], [0.93, 0.8, 0.2 * z], [0.905, 0.72, 0.21 * z], [0.888, 0.62, 0.214 * z], [0.875, 0.515, 0.2 * z]]);
  const S: Surface = (u, v) => { const q = inner(u).lerp(outer(u), v); q.z += z * 0.014 * 4 * v * (1 - v) * Math.min(1, u * 5); return q; };
  skin(k, S, 34, 8, out, p.plastic); const lip: Surface = (u, v) => { const q = S(0.1 + u * 0.88, 0.02); q.z -= z * v * 0.045; q.x -= v * 0.012; return q; }; skin(k, lip, 20, 2, [1, 0, 0], p.plastic, 0.003);
  // White band down the back edge, flowing out of the letters
  k.sticker(S, [[0.36, 0.9], [0.43, 0.945], [0.55, 0.95], [0.7, 0.94], [0.85, 0.93], [0.985, 0.93], [0.985, 0.66], [0.85, 0.62], [0.7, 0.57], [0.56, 0.56], [0.47, 0.62], [0.4, 0.74]], p.trim, out, 0.0016, 0.06);
  const at = flat(S, 0.262, 0.5, V(z, -0.02, 0), V(0, 1, 0)); word(k, S, at, 'CRF', 0.062, WHITE, out, { slant: 0.5, weight: 0.1, wide: 0.92, lift: 0.0026 });
  k.sticker(S, [[0.1, 0.62], [0.215, 0.72], [0.215, 0.62], [0.1, 0.55]], p.trim, out, 0.0018, 0.05);
  for (const [u, v] of [[0.06, 0.5], [0.955, 0.35]]) screw(k, S, u, v, z);
}
function panels(s: Site, z: number) {
  const { frame: k, p } = s, out: P3 = [0, 0, z], up = V(0, 1, 0);
  // Black side of the tank, with a small striped panel where the knee goes
  const T = face([[0.53, 0.83, 0.108 * z], [0.65, 0.875, 0.128 * z], [0.8, 0.94, 0.16 * z]], [[0.55, 0.68, 0.118 * z], [0.67, 0.64, 0.136 * z], [0.83, 0.66, 0.182 * z]], 0.006); skin(k, T, 16, 10, out, PLASTIC);
  const K = face([[0.545, 0.822, 0.117 * z], [0.66, 0.868, 0.138 * z], [0.785, 0.925, 0.166 * z]], [[0.545, 0.768, 0.12 * z], [0.65, 0.762, 0.142 * z], [0.765, 0.775, 0.17 * z]], 0.006); skin(k, K, 16, 8, out, p.plastic);
  k.sticker(K, [[0.02, 0.04], [0.02, 0.4], [0.97, 0.56], [0.97, 0.3], [0.6, 0.04]], p.accent, out, 0.0015); k.sticker(K, [[0.02, 0.4], [0.02, 0.54], [0.97, 0.7], [0.97, 0.56]], p.trim, out, 0.0017);
  // Tail panel: red above a white and blue sash that runs down toward the peg, black below
  const P = face([[-0.36, 0.905, 0.066 * z], [-0.1, 0.872, 0.1 * z], [0.16, 0.838, 0.122 * z], [0.38, 0.825, 0.126 * z], [0.5, 0.825, 0.12 * z]], [[-0.36, 0.882, 0.07 * z], [-0.1, 0.8, 0.106 * z], [0.14, 0.712, 0.128 * z], [0.35, 0.622, 0.132 * z], [0.47, 0.585, 0.126 * z]], 0.01); skin(k, P, 28, 10, out, p.plastic);
  k.sticker(P, [[0.02, 0.05], [0.02, 0.5], [0.3, 0.38], [0.66, 0.42], [0.97, 0.5], [0.97, 0.03], [0.5, 0.03]], p.trim, out, 0.0014, 0.06); k.sticker(P, [[0.2, 0.05], [0.42, 0.25], [0.68, 0.31], [0.97, 0.37], [0.97, 0.03], [0.5, 0.03]], p.accent, out, 0.0024, 0.06);
  word(k, P, flat(P, 0.64, 0.74, V(z, -0.06, 0), up), 'HONDA', 0.019, WHITE, out, { weight: 0.12, wide: 0.95, lift: 0.003 }); screw(k, P, 0.9, 0.7, z);
  const Q = face([[-0.02, 0.778, 0.098 * z], [0.2, 0.69, 0.116 * z], [0.44, 0.6, 0.118 * z]], [[0.1, 0.7, 0.1 * z], [0.28, 0.6, 0.112 * z], [0.44, 0.535, 0.114 * z]], 0.004); skin(k, Q, 14, 6, out, PLASTIC);
}

// ------------------------------------------------------------------ tail, rack and bag
function tail(s: Site) {
  const { frame: k, parts, brake, p } = s, back = through([[0.16, 0.838, 0], [-0.08, 0.862, 0], [-0.3, 0.892, 0], [-0.42, 0.908, 0]]);
  k.sheet((u, v) => { const c = back(u), w = 2 * v - 1, a = Math.abs(w); return V(c.x + a ** 4 * 0.03 * u ** 4, c.y - 0.034 * Math.max(0, (a - 0.6) / 0.4) ** 1.5, w * (0.098 - 0.034 * u ** 1.6)); }, 14, 14, 0.004, p.plastic);
  k.loft([{ at: [-0.56, 0.79, 0], w: 0.062, h: 0.006, dn: 0.008 }, { at: [-0.47, 0.852, 0], w: 0.066, h: 0.012, dn: 0.02 }, { at: [-0.36, 0.875, 0], w: 0.066, h: 0.014, dn: 0.034 }, { at: [-0.1, 0.835, 0], w: 0.074, h: 0.016, dn: 0.026 }], PLASTIC, { sub: 5 });
  brake.box([-0.432, 0.89, 0], [0.022, 0.032, 0.082], fin(0xffffff, 0.3), 0.007); k.box([-0.42, 0.891, 0], [0.018, 0.044, 0.096], BLACK, 0.006);
  if (!parts.street) { plateHolder(k, [-0.49, 0.835, 0], [-0.585, 0.7, 0]); for (const z of SIDES) blinker(k, [-0.44, 0.852, 0.05 * z], [-0.45, 0.848, 0.14 * z], z, -1); }
  if (!parts.luggage) return;
  const Y = 0.948; for (const z of SIDES) { k.pipe([[-0.06, 0.9, 0.09 * z], [-0.11, Y, 0.088 * z], [-0.36, Y + 0.006, 0.084 * z], [-0.4, Y + 0.006, 0.06 * z], [-0.408, Y + 0.006, 0]], 0.0075, BLACK, { seg: 22, ring: 8 }); for (const x of [-0.17, -0.33]) k.rod([x, 0.885, 0.072 * z], [x, Y, 0.085 * z], 0.006, BLACK); } for (const x of [-0.14, -0.21, -0.28, -0.35]) k.rod([x, Y + 0.002, -0.086], [x, Y + 0.002, 0.086], 0.0056, BLACK);
  if (parts.luggage === 3) bags(s, -0.02);
  if (parts.luggage === 2) { // low zipped bag
    const cloth = fin(0x1d1e21, 0.85, 0, SKIN.cloth), q = (x: number, y: number, w: number, h: number, dn: number) => ({ at: [x, y, 0] as P3, w, h, dn, n: 3.6 });
    k.loft([q(-0.395, Y + 0.04, 0.085, 0.024, 0.032), q(-0.36, Y + 0.046, 0.108, 0.042, 0.04), q(-0.24, Y + 0.048, 0.118, 0.052, 0.042), q(-0.12, Y + 0.046, 0.108, 0.04, 0.04), q(-0.085, Y + 0.04, 0.082, 0.02, 0.032)], cloth, { sub: 4, ring: 28 }); k.loft([q(-0.4, Y + 0.052, 0.088, 0.003, 0.003), q(-0.36, Y + 0.056, 0.111, 0.003, 0.003), q(-0.24, Y + 0.058, 0.1205, 0.003, 0.003), q(-0.12, Y + 0.056, 0.111, 0.003, 0.003), q(-0.08, Y + 0.052, 0.085, 0.003, 0.003)], fin(0x0b0b0c, 0.5), { sub: 3, ring: 24 }); k.pipe([[-0.29, Y + 0.098, 0], [-0.26, Y + 0.118, 0], [-0.22, Y + 0.118, 0], [-0.19, Y + 0.098, 0]], 0.007, cloth, { seg: 10, ring: 7, flat: 0.6 });
  }
}
/** Big pointed turn signal on a rubber stalk. */
function blinker(k: Kit, a: P3, b: P3, z: number, way: 1 | -1) { k.rod(a, b, 0.0085, M.rubber, 0.011, 10); const at = (t: number, w: number): { at: P3; w: number; h: number; n: number } => ({ at: [b[0], b[1] + t * 0.012, b[2] + t * 0.062 * z], w, h: w * 1.15, n: 2.4 }); const L = [at(0, 0.013), at(0.35, 0.021), at(0.7, 0.019), at(1, 0.005)]; k.pipe(L.map((q) => q.at), L.map((q) => q.w), BLACK, { seg: 10, ring: 12 }); k.pipe(L.map((q): P3 => [q.at[0] + way * 0.007, q.at[1], q.at[2]]), L.map((q) => q.w * 0.97), AMBER, { seg: 10, ring: 12 }); }

// ------------------------------------------------------------------ swingarm, in its own frame (origin at the pivot)
function swingarm(s: Site) {
  const { swing: k, L } = s;
  for (const z of SIDES) {
    k.loft([{ at: [-L - 0.05, 0, 0.11 * z], w: 0.0125, h: 0.026, n: 5 }, { at: [-L + 0.06, 0, 0.11 * z], w: 0.0135, h: 0.029, n: 5 }, { at: [-0.26, 0.006, 0.106 * z], w: 0.015, h: 0.036, n: 5 }, { at: [-0.1, 0.004, 0.096 * z], w: 0.017, h: 0.042, n: 5 }, { at: [0.022, 0, 0.087 * z], w: 0.017, h: 0.034, n: 4 }], M.alloy, { sub: 5, ring: 22 });
    k.box([-L, 0, 0.126 * z], [0.06, 0.036, 0.008], M.dark, 0.003); hex(k, [-L, 0, 0.135 * z], 0.016); k.rod([-L - 0.085, 0, 0.11 * z], [-L - 0.045, 0, 0.11 * z], 0.0045, M.bolt);
  }
  k.loft([{ at: [-0.215, 0, 0], w: 0.095, h: 0.026, n: 4 }, { at: [-0.13, 0, 0], w: 0.095, h: 0.036, n: 4 }], M.alloy, { sub: 2 }); chain(k, L, -0.075, 0.034, 0.104);
  k.box([-0.06, 0.042, -0.078], [0.14, 0.009, 0.034], BLACK, 0.003); k.panel([[-L + 0.19, -0.05, -0.095], [-L + 0.09, -0.06, -0.095]], [[-L + 0.19, -0.125, -0.095], [-L + 0.09, -0.125, -0.095]], 0, BLACK, { t: -0.04, nu: 4, nv: 3 }); k.sheet((u, v) => V(-0.1 - u * 0.4, 0.072 + 0.028 * u - Math.abs(2 * v - 1) ** 3 * 0.022, -0.078 + (2 * v - 1) * 0.022), 12, 6, 0.003, BLACK);
  caliper(k, [-L + 0.105, 0.045, 0.072], 0.3, M.dark); k.pipe([[-L + 0.13, 0.07, 0.085], [-L + 0.26, 0.05, 0.11], [-0.06, 0.05, 0.11]], 0.0035, M.hose, { seg: 12, ring: 6 });
}

// ------------------------------------------------------------------ screen and lamps, fixed to the frame
function cowl(s: Site) {
  const { frame: k, frameLamp, frameGlass, parts, p } = s;
  if (!parts.street) for (const z of SIDES) blinker(k, [1.17, 0.978, 0.1 * z], [1.2, 0.98, 0.182 * z], z, 1);
  k.box([1.15, 0.985, 0], [0.03, 0.022, 0.2], BLACK, 0.006); for (const z of SIDES) k.pipe([[1.05, 0.95, 0.03 * z], [1.12, 0.965, 0.09 * z], [1.24, 1.0, 0.07 * z]], 0.0075, BLACK, { seg: 12, ring: 8 });
  if (parts.light) { dirtFace(s, s.head); if (parts.screen !== 2) upright(s, s.steerGlass, () => s.steerGlass.sheet((u, v) => { const w = 2 * v - 1; return V(1.2 - u * 0.13 - w * w * 0.07, 1.19 + (parts.light === 3 ? 0.16 : 0) + u * (parts.screen ? 0.32 : 0.2), w * (0.1 - 0.03 * u * u)); }, 12, 12, -0.003, WHITE)); return; }
  // Lamps: a goggle-shaped housing leaning back, one lamp lit and one a dark reflector
  k.in([1.268, 1.05, 0], [0, 0, 0.16], () => {
    k.loft([{ at: [-0.06, 0.0, 0], w: 0.085, h: 0.05, n: 3 }, { at: [-0.02, 0, 0], w: 0.128, h: 0.068, n: 2.8 }, { at: [0.03, 0, 0], w: 0.134, h: 0.07, n: 2.8 }, { at: [0.042, 0, 0], w: 0.128, h: 0.064, n: 2.8 }], BLACK, { sub: 4, ring: 36 });
    for (const z of SIDES) { k.in([0.042, 0.002, 0.064 * z], [0, 0, 0], () => { k.geo(new THREE.TorusGeometry(0.056, 0.0075, k.k(9, 5), k.k(36, 14)).rotateY(Math.PI / 2), M.gloss, [0.006, 0, 0]); k.geo(new THREE.TorusGeometry(0.0475, 0.003, k.k(6, 4), k.k(32, 14)).rotateY(Math.PI / 2), M.chrome, [0.007, 0, 0]); k.ball([0, 0, 0], 0.047, z > 0 ? fin(0x3a3f45, 0.12, 0.9) : M.chrome, [0.12, 1, 1], 24); if (z > 0) { k.box([0.007, 0, 0], [0.004, 0.006, 0.09], M.chrome, 0.001); k.ball([0.004, 0.018, 0], 0.013, M.chrome, [0.5, 1, 1], 12); k.ball([0.004, -0.018, 0], 0.013, M.chrome, [0.5, 1, 1], 12); } }); }
    k.box([0.035, -0.062, 0], [0.018, 0.03, 0.05], BLACK, 0.006); k.box([0.036, 0.05, 0], [0.016, 0.03, 0.03], BLACK, 0.006);
  });
  frameLamp.in([1.268, 1.05, 0], [0, 0, 0.16], () => frameLamp.ball([0.046, 0.002, -0.064], 0.044, WHITE, [0.16, 1, 1], 24));
  for (const z of SIDES) k.panel([[1.27, 1.115, 0.118 * z], [1.24, 1.105, 0.13 * z], [1.205, 1.085, 0.134 * z]], [[1.25, 0.985, 0.1 * z], [1.23, 0.98, 0.116 * z], [1.21, 0.985, 0.122 * z]], 0.004, PLASTIC, { t: 0.0035, nu: 10, nv: 6 });
  // Tower behind the screen, holding the dash
  for (const z of SIDES) k.pipe([[1.235, 1.1, 0.06 * z], [1.19, 1.22, 0.062 * z], [1.145, 1.375, 0.056 * z]], 0.006, BLACK, { seg: 12, ring: 8 }); k.box([1.146, 1.37, 0], [0.012, 0.016, 0.12], BLACK, 0.004); k.panel([[1.185, 1.235, 0.066], [1.185, 1.235, -0.066]], [[1.24, 1.115, 0.08], [1.24, 1.115, -0.08]], 0, PLASTIC, { t: 0.004, nu: 6, nv: 4 });
  k.in([1.135, 1.262, 0], [0, 0, 0.32], () => { k.box([0, 0, 0], [0.03, 0.105, 0.108], BLACK, 0.012); k.box([-0.0145, 0.008, 0], [0.004, 0.074, 0.086], fin(0x26343a, 0.1), 0); if (s.q > 0.7) { for (let i = 0; i < 9; i++) k.box([-0.0168, 0.038, -0.034 + i * 0.0085], [0.001, 0.006 + i * 0.0006, 0.005], fin(0xcfe0e2, 0.4), 0); for (const [y, z, h, w] of [[0.012, 0.006, 0.026, 0.004], [0.012, 0.022, 0.026, 0.004], [0.0, 0.014, 0.003, 0.014], [0.024, 0.014, 0.003, 0.014], [0.012, 0.014, 0.003, 0.014], [-0.016, -0.016, 0.004, 0.03], [-0.016, 0.022, 0.004, 0.018]]) k.box([-0.0168, y, z], [0.001, h, w], fin(0xcfe0e2, 0.4), 0); } for (const z of SIDES) k.box([-0.015, -0.041, 0.028 * z], [0.005, 0.008, 0.018], M.dark, 0.001); });
  if (parts.screen === 2) return;
  // One clear piece from below the lamps to above the dash: wide round the lamps, waisted, then square at the top
  const tall = parts.screen === 1 ? 0.09 : 0, c = through([[1.322, 0.945, 0], [1.343, 1.03, 0], [1.318, 1.13, 0], [1.248, 1.255, 0], [1.19, 1.365, 0], [1.156 - tall * 0.4, 1.46 + tall, 0]]), w = through([[0, 0.085, 0], [0, 0.175, 0], [0, 0.198, 0], [0, 0.156, 0], [0, 0.138, 0], [0, 0.13, 0]]);
  const S: Surface = (u, v) => { const q = c(u), t = 2 * v - 1; return V(q.x - t * t * (0.1 - 0.045 * u), q.y - Math.abs(t) ** 6 * 0.018 * u + Math.abs(t) ** 2 * 0.02 * (1 - u) ** 3, t * w(u).y); };
  frameGlass.sheet(S, 26, 16, -0.003, WHITE); const rim = (f: (t: number) => THREE.Vector3) => k.pipe(Array.from({ length: 11 }, (_, i) => f(i / 10).toArray() as P3), 0.0017, fin(0x5d666b, 0.2, 0.3), { seg: 24, ring: 5 }); rim((t) => S(t, 0)); rim((t) => S(t, 1)); rim((t) => S(1, t)); rim((t) => S(0, t));
  for (const v of [0.29, 0.71]) { const q = S(0.79, v); k.rod([q.x - 0.03, q.y - 0.006, q.z * 0.95], [q.x + 0.004, q.y, q.z], 0.006, BLACK, 0.006, 10); k.rod([q.x + 0.001, q.y, q.z], [q.x + 0.006, q.y + 0.002, q.z], 0.0095, M.steel, 0.009, 12); }
  word(k, S, flat(S, 0.5, 0.5, V(0, 0, -1), V(-0.45, 0.89, 0)), 'HONDA', 0.013, p.main, [1, 0.4, 0], { weight: 0.12, wide: 1.05, lift: 0.003 });
}

// ------------------------------------------------------------------ forks and fender
function front(s: Site) {
  const { p, parts, steer: k, lower, off, head, spec } = s;
  // Along the steering axis: y up the legs from the front axle. Upside-down forks, gold above, red guards over the sliders.
  for (const z of SIDES) {
    const Z = 0.1 * z;
    k.rod([off, 0.33, Z], [off, head + 0.2, Z], 0.0265, GOLD, 0.0265, 24); k.rod([off, 0.325, Z], [off, 0.35, Z], 0.0285, M.dark, 0.0285, 20); k.rod([off, head + 0.2, Z], [off, head + 0.212, Z], 0.022, M.dark, 0.02, 16); if (!parts.street) k.ball([off + 0.024, 0.585, Z + 0.012 * z], 0.021, AMBER, [0.4, 1, 0.75], 14);
    lower.rod([off, 0.02, Z], [off, 0.34, Z], 0.0205, M.chrome, 0.0205, 18); lower.loft([{ at: [off - 0.036, 0, Z], w: 0.02, h: 0.03, n: 3.5 }, { at: [off, 0.004, Z], w: 0.024, h: 0.046, n: 3.5 }, { at: [off + 0.034, 0, Z], w: 0.02, h: 0.03, n: 3.5 }], CASES, { sub: 4, ring: 18 }); hex(lower, [off, 0, 0.127 * z], 0.0125);
    const G: Surface = (u, v) => { const a = (v - 0.5) * 4.7 + 0.42 * z, r = 0.0385 + 0.003 * Math.sin(u * Math.PI) + 0.003 * (1 - u); return V(off + Math.cos(a) * r, 0.036 + u * (0.335 - 0.05 * (1 - Math.cos(a)) * 0.5), Z + Math.sin(a) * r); }; lower.sheet(G, 9, 18, G(0.5, 0.52).sub(G(0.5, 0.48)).z > 0 ? -0.0035 : 0.0035, p.plastic); for (const e of [-0.013, 0.013]) lower.rod([off + 0.03, 0.055, Z + e], [off + 0.045, 0.055, Z + e], 0.005, M.bolt, 0.005, 8);
    for (const y of [head, head + 0.17]) { k.geo(new THREE.CylinderGeometry(0.0355, 0.0355, y === head ? 0.042 : 0.032, s.q > 0.7 ? 22 : 12), y === head ? M.dark : M.alloy, [off, y, Z]); k.rod([off - 0.036, y, Z - 0.014], [off - 0.036, y, Z + 0.014], 0.005, M.bolt); }
  }
  for (const y of [head, head + 0.17]) k.loft([{ at: [-0.03, y, 0], w: 0.05, h: 0.016, n: 4 }, { at: [0.02, y, 0], w: 0.085, h: 0.017, n: 4 }, { at: [off + 0.02, y, 0], w: 0.08, h: 0.016, n: 4 }], y === head ? M.dark : M.alloy, { sub: 3, ring: 18 }); k.geo(new THREE.CylinderGeometry(0.016, 0.016, 0.018, 6), M.bolt, [0, head + 0.194, 0]);
  caliper(lower, [off - 0.112, 0.045, -0.066], 0.35, M.dark); lower.box([off - 0.055, 0.03, -0.092], [0.09, 0.03, 0.01], M.alloy, 0.004); lower.pipe([[off - 0.09, 0.12, -0.09], [off - 0.055, 0.22, -0.13], [off - 0.02, 0.35, -0.145]], 0.0038, M.hose, { seg: 12, ring: 6 }); k.pipe([[off - 0.02, 0.5, -0.135], [off + 0.01, 0.64, -0.142], [off + 0.03, head + 0.1, -0.1], [0.07, head + 0.2, 0.05], [0.03, 1.02, 0.2]], 0.0038, M.hose, { seg: 24, ring: 6 });
  // Fender: a pointed beak with a blue tip, and a red skirt down behind the wheel
  if (parts.fender === 0) upright(s, k, () => {
    const c = through([[1.045, 0.665, 0], [1.05, 0.775, 0], [1.105, 0.868, 0], [1.2, 0.908, 0], [1.33, 0.918, 0], [1.47, 0.895, 0], [1.6, 0.846, 0], [1.69, 0.79, 0]]), half = through([[0, 0.058, 0], [0, 0.06, 0], [0, 0.058, 0], [0, 0.066, 0], [0, 0.086, 0], [0, 0.088, 0], [0, 0.068, 0], [0, 0.026, 0]]);
    const F: Surface = (u, v) => { const q = c(u), w = 2 * v - 1, a = Math.abs(w); return V(q.x - a ** 2.4 * 0.012 * u ** 6, q.y - (0.052 - 0.045 * u) * a ** 2.2 * Math.min(1, 0.15 + u * 2) + 0.012 * Math.max(0, 1 - a * 2.2) * Math.sin(Math.PI * u), w * half(u).y); };
    skin(k, F, 30, 16, [0.2, 1, 0], p.plastic); const up: P3 = [0.2, 1, 0], mirrored = (l: Line, f: Finish, lift: number) => { for (const z of SIDES) k.sticker(F, l.map(([u, v]) => [u, 0.5 + (v - 0.5) * z]), f, up, lift, 0.05); };
    mirrored([[0.56, 0.86], [0.7, 0.93], [0.86, 0.95], [0.985, 0.93], [0.985, 0.5], [0.94, 0.5], [0.87, 0.66], [0.78, 0.72], [0.7, 0.82]], p.trim, 0.0016); mirrored([[0.72, 0.89], [0.86, 0.915], [0.98, 0.88], [0.98, 0.5], [0.945, 0.5], [0.885, 0.7], [0.79, 0.77]], p.accent, 0.0026);
    k.box([1.15, 0.89, 0], [0.12, 0.014, 0.09], BLACK, 0.003, [0, 0, 0.15]);
  });
  if (parts.fender === 1) hug(lower, spec, off, p.plastic, 0.3, 2.35, 0.055);
  lights(s, k, [off + 0.05, head - 0.04]);
}

/** Bars, levers, guards and mirrors, in the steering's own frame. */
function cockpit(s: Site) {
  const { parts, steer: k, head } = s, bh = head + 0.29;
  k.pipe([[-0.062, bh + 0.045, -0.41], [-0.03, bh + 0.05, -0.26], [0.0, bh + 0.035, -0.18], [0.028, bh - 0.045, -0.085], [0.03, bh - 0.055, 0], [0.028, bh - 0.045, 0.085], [0.0, bh + 0.035, 0.18], [-0.03, bh + 0.05, 0.26], [-0.062, bh + 0.045, 0.41]], 0.0112, BLACK, { seg: 50, ring: 12 });
  for (const z of SIDES) { k.box([0.03, bh - 0.071, 0.05 * z], [0.044, 0.05, 0.034], M.alloy, 0.008); k.box([0.03, bh - 0.044, 0.05 * z], [0.046, 0.018, 0.036], M.dark, 0.006); }
  SIDES.forEach((z, i) => {
    s.grips[i] = [-0.05, bh + 0.05, 0.35 * z];
    k.rod([-0.041, bh + 0.049, 0.292 * z], [-0.063, bh + 0.045, 0.415 * z], 0.0165, M.rubber, 0.0165, 16); k.rod([-0.04, bh + 0.049, 0.286 * z], [-0.042, bh + 0.049, 0.293 * z], 0.025, M.rubber, 0.025, 18); if (s.q > 0.7) for (let r = 0; r < 8; r++) { const t = 0.12 + r * 0.105, c: P3 = [-0.041 - 0.022 * t, bh + 0.049 - 0.004 * t, (0.292 + 0.123 * t) * z]; k.rod([c[0], c[1], c[2] - 0.0025], [c[0], c[1], c[2] + 0.0025], 0.018, M.rubber, 0.018, 12); }
    k.box([-0.02, bh + 0.049, 0.262 * z], [0.03, 0.034, 0.03], BLACK, 0.007); k.pipe([[0.0, bh + 0.046, 0.262 * z], [0.024, bh + 0.036, 0.3 * z], [0.016, bh + 0.03, 0.36 * z], [0.004, bh + 0.027, 0.415 * z]], [0.0072, 0.0065, 0.0055], M.alloy, { seg: 16, ring: 8, flat: 0.7 }); k.ball([0.004, bh + 0.027, 0.417 * z], 0.008, M.alloy, [1, 1, 1], 9);
    k.box([-0.036, bh + 0.052, 0.232 * z], [0.044, 0.042, 0.038], BLACK, 0.009); k.rod([-0.058, bh + 0.058, 0.232 * z], [-0.063, bh + 0.058, 0.232 * z], 0.006, z > 0 ? fin(0xc62a1c, 0.4) : fin(0xd9b21a, 0.4)); k.pipe([[0.012, bh + 0.045, 0.25 * z], [0.07, bh + 0.02, 0.16 * z], [0.075, head + 0.12, 0.09 * z], [0.03, head - 0.02, 0.06 * z]], 0.0042, M.hose, { seg: 18, ring: 6 });
    if (parts.guards < 2) {
      // Black, long and angular, a crease along the middle
      const G = face([[0.044, bh + 0.05, 0.198 * z], [0.066, bh + 0.068, 0.25 * z], [0.08, bh + 0.074, 0.33 * z], [0.058, bh + 0.064, 0.415 * z], [0.014, bh + 0.036, 0.468 * z]], [[0.05, bh + 0.022, 0.198 * z], [0.08, bh - 0.006, 0.25 * z], [0.094, bh - 0.028, 0.33 * z], [0.066, bh - 0.022, 0.415 * z], [0.018, bh + 0.014, 0.468 * z]], 0), shell: Surface = (u, v) => { const q = G(u, v); q.x += (0.5 - Math.abs(v - 0.55)) * 0.044 * Math.sin(Math.PI * u) ** 0.7; return q; };
      skin(k, shell, 18, 10, [1, 0, 0], PLASTIC, 0.004); const c = shell(0.2, 0.5); k.rod([-0.002, bh + 0.045, 0.232 * z], [c.x - 0.008, c.y, c.z], 0.0075, BLACK, 0.0075, 10); for (const u of [0.16, 0.3]) { const q = shell(u, 0.5); k.rod([q.x - 0.002, q.y, q.z], [q.x + 0.004, q.y, q.z], 0.006, M.bolt, 0.0055, 8); }
      if (parts.guards === 1) k.pipe([[0.022, bh, 0.14 * z], [0.075, bh + 0.02, 0.24 * z], [0.09, bh + 0.022, 0.37 * z], [0.012, bh + 0.03, 0.475 * z], [-0.06, bh + 0.045, 0.428 * z]], 0.0085, M.alloy, { seg: 24, ring: 9, flat: 0.6 });
    }
    if (parts.street) return;
    // Long tapered mirrors
    k.rod([-0.03, bh + 0.055, 0.248 * z], [-0.03, bh + 0.084, 0.248 * z], 0.009, BLACK, 0.007); k.in([-0.03, bh + 0.08, 0.248 * z], [0, 0, -s.spec.rake], () => {
      k.pipe([[0, 0, 0], [0.012, 0.045, 0.006 * z], [0.022, 0.09, 0.04 * z], [0.014, 0.125, 0.075 * z]], 0.006, BLACK, { seg: 16, ring: 8 });
      k.in([0.0, 0.148, 0.118 * z], [0.16 * z, 0.1 * z, 0.05], () => { const q = (x: number, w: number, h: number) => ({ at: [x, 0, 0] as P3, w, h, n: 2.9 }); k.loft([q(-0.012, 0.075, 0.04), q(-0.004, 0.078, 0.043), q(0.014, 0.068, 0.036), q(0.032, 0.036, 0.018)], PLASTIC, { sub: 4, ring: 30 }); k.loft([q(-0.0145, 0.07, 0.036), q(-0.0115, 0.07, 0.036)], M.chrome, { sub: 1, ring: 30 }); });
    });
  });
  k.box([0.0, bh + 0.082, 0.205], [0.04, 0.034, 0.045], BLACK, 0.007, [0, 0, -0.4]); // brake fluid
}
