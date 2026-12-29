import * as THREE from 'three';
import { bags, dirtFace, hug, lights, upright, type Site } from './bike2';
import { caliper, chain, heat, METAL as M, muffler, plateHolder, signal } from './bikeParts';
import { face, fin, mix, SKIN, through, type Finish, type P3 } from './kit';
import { flat, ribbon, word, type Line, type Surface } from './lettering';

/**
 * The DR-Z400S, modelled on one particular bike: blue with white panels, a clear screen, fork gaiters, handguards,
 * a big slash-cut can and hoops for soft luggage. Unless it says otherwise, every number here is in the bike frame of
 * specs.ts (origin on the ground under the rear axle, x forward, y up, z right), so a side view reads straight off.
 */
const SIDES = [-1, 1] as const;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const INK = fin(0x191b20, 0.34), WHITE = fin(0xf3f4f2, 0.3), SILVER = fin(0xb4b9c0, 0.3, 0.3), ANODISED = fin(0x1b55c4, 0.26, 0.85), LOWER = fin(0xa39c8f, 0.42, 0.8, SKIN.cast), GAITER = fin(0x3b3d42, 0.82, 0, SKIN.rubber), BLACK = fin(0x121316, 0.45, 0.1), RUST = fin(0x6a4a38, 0.62, 0.6, SKIN.cast), PEWTER = fin(0x94979c, 0.4, 0.88, SKIN.cast);

export function drz(s: Site) {
  chassis(s); engine(s); pipework(s); bodywork(s); tail(s); swingarm(s); front(s); cockpit(s);
}

/** The angular S. */
const BADGE: Line = [[0, 0.66], [0.5, 1], [0.93, 0.68], [0.72, 0.52], [0.5, 0.68], [0.4, 0.61], [1, 0.34], [0.5, 0], [0.07, 0.32], [0.28, 0.48], [0.5, 0.32], [0.6, 0.39]];

// ------------------------------------------------------------------ frame, pegs, controls
function chassis(s: Site) {
  const { frame: k, p, out } = s, a = out(0, 0.79);
  k.rod(out(0, 0.69), out(0, 0.875), 0.031, p.frame);
  for (const z of SIDES) {
    k.pipe([[a[0], a[1], 0.024 * z], [0.92, 0.89, 0.075 * z], [0.7, 0.775, 0.102 * z], [0.605, 0.62, 0.11 * z], [0.585, 0.4, 0.103 * z]], [0.018, 0.02, 0.019], p.frame, { seg: 30, ring: 12 });
    k.pipe([[a[0] + 0.015, a[1] - 0.07, 0.012 * z], [1.0, 0.66, 0.03 * z], [0.965, 0.42, 0.055 * z], [0.88, 0.302, 0.08 * z], [0.7, 0.288, 0.092 * z], [0.585, 0.36, 0.103 * z]], 0.0145, p.frame, { seg: 32 });
    k.plate([[0.545, 0.315], [0.645, 0.315], [0.655, 0.43], [0.635, 0.6], [0.59, 0.6], [0.56, 0.45]], 0.112 * z, 0.012, p.frame, [[0.6, 0.41, 0.016]], 0.003);
    k.turned([[0.001, 0.128 * z], [0.019, 0.128 * z], [0.021, 0.116 * z]], [0.6, 0.41, 0], M.bolt, 14); k.geo(new THREE.CylinderGeometry(0.0125, 0.0125, 0.012, 6).rotateX(Math.PI / 2), M.bolt, [0.6, 0.41, 0.132 * z]);
    // bolt-on subframe, bare metal
    k.pipe([[0.64, 0.79, 0.092 * z], [0.3, 0.832, 0.08 * z], [-0.3, 0.892, 0.06 * z]], 0.0105, PEWTER, { seg: 14 }); k.pipe([[0.6, 0.55, 0.108 * z], [0.34, 0.7, 0.098 * z], [0.04, 0.862, 0.08 * z]], 0.0105, PEWTER, { seg: 14 }); k.geo(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 6).rotateX(Math.PI / 2), M.bolt, [0.6, 0.55, 0.124 * z]);
    // folding pegs with teeth all round
    k.box([0.6, 0.346, 0.132 * z], [0.042, 0.048, 0.03], M.dark, 0.006); k.rod([0.6, 0.325, 0.146 * z], [0.6, 0.372, 0.146 * z], 0.005, M.bolt); k.box([0.6, 0.358, 0.212 * z], [0.05, 0.01, 0.112], M.dark, 0.004);
    for (const e of [-0.024, 0.024]) { k.box([0.6 + e, 0.364, 0.212 * z], [0.004, 0.02, 0.112], M.steel, 0); if (s.q > 0.7) for (let i = 0; i < 7; i++) k.box([0.6 + e, 0.3765, (0.163 + i * 0.0163) * z], [0.004, 0.008, 0.008], M.steel, 0); }
  }
  // Guard over the rear brake cylinder, drilled, on the right; a small heel plate on the left
  k.plate([[0.47, 0.44], [0.555, 0.405], [0.575, 0.52], [0.53, 0.565], [0.475, 0.545]], 0.142, 0.004, M.alloy, [[0.505, 0.522, 0.0105], [0.541, 0.51, 0.0105], [0.5, 0.476, 0.0105], [0.537, 0.462, 0.0105]], 0.001); k.rod([0.52, 0.47, 0.115], [0.52, 0.41, 0.115], 0.012, M.dark); k.pipe([[0.52, 0.5, 0.12], [0.5, 0.6, 0.11], [0.46, 0.7, 0.1]], 0.004, M.hose, { seg: 10, ring: 6 });
  k.plate([[0.485, 0.42], [0.55, 0.4], [0.565, 0.5], [0.5, 0.52]], -0.128, 0.004, M.alloy, [[0.525, 0.46, 0.012]], 0.001);
  // Brake pedal, shifter, side stand
  k.pipe([[0.585, 0.33, 0.128], [0.67, 0.318, 0.158], [0.755, 0.348, 0.168]], [0.0085, 0.007], M.alloy, { seg: 12, flat: 1.5 }); k.box([0.768, 0.355, 0.17], [0.038, 0.011, 0.046], M.alloy, 0.003); for (let i = 0; i < 4; i++) k.box([0.755 + i * 0.009, 0.3625, 0.17], [0.003, 0.005, 0.044], M.steel, 0);
  k.pipe([[0.665, 0.385, -0.125], [0.73, 0.38, -0.15], [0.775, 0.394, -0.155]], 0.0062, M.steel, { seg: 10 }); k.rod([0.778, 0.395, -0.15], [0.778, 0.395, -0.197], 0.0088, M.rubber);
  k.pipe([[0.565, 0.318, -0.122], [0.45, 0.306, -0.152], [0.255, 0.328, -0.158]], 0.0105, BLACK, { seg: 10 }); k.box([0.243, 0.331, -0.16], [0.05, 0.012, 0.045], BLACK, 0.004); k.rod([0.555, 0.335, -0.14], [0.42, 0.322, -0.166], 0.0055, M.steel, 0.0055, 8);
  // Shock, with its bottle
  k.rod([0.5, 0.84, 0], [0.492, 0.71, 0], 0.022, M.alloy, 0.022, 16); k.rod([0.49, 0.69, 0], [0.465, 0.45, 0], 0.0095, M.chrome); k.spring([0.496, 0.765, 0], [0.468, 0.49, 0], 0.038, 0.0064, 8, fin(0xe9e8e2, 0.32)); k.rod([0.545, 0.79, -0.03], [0.545, 0.7, -0.03], 0.023, M.alloy, 0.023, 18); k.box([0.465, 0.445, 0], [0.05, 0.04, 0.05], M.alloy, 0.01);
  // Skid plate: a dished floor and slotted wings that turn up the sides
  const under = through([[1.0, 0.41, 0], [0.965, 0.325, 0], [0.89, 0.266, 0], [0.74, 0.256, 0], [0.57, 0.288, 0]]);
  k.sheet((u, v) => { const c = under(u), w = 2 * v - 1; return V(c.x - Math.abs(w) ** 3 * 0.014 * (1 - u), c.y + Math.abs(w) ** 6 * 0.022, w * (0.076 + 0.04 * Math.sin(Math.PI * Math.min(1, u + 0.15)))); }, 24, 12, 0.004, M.alloy);
  for (const z of SIDES) { const W = face([[0.95, 0.405, 0.098 * z], [0.87, 0.352, 0.124 * z], [0.76, 0.325, 0.126 * z]], [[0.958, 0.335, 0.092 * z], [0.88, 0.282, 0.114 * z], [0.75, 0.275, 0.116 * z]], 0.002); k.sheet(W, 14, 5, z * -0.004, M.alloy); for (let i = 0; i < 7; i++) k.sticker(W, [[0.1 + i * 0.12, 0.22], [0.14 + i * 0.12, 0.22], [0.2 + i * 0.12, 0.8], [0.16 + i * 0.12, 0.8]], fin(0x08090a, 0.9), [0, 0, z], 0.0016); }
}

// ------------------------------------------------------------------ engine and cooling
function engine(s: Site) {
  const { frame: k } = s, C = PEWTER;
  k.loft([{ at: [0.575, 0.42, 0], w: 0.07, h: 0.08, n: 4 }, { at: [0.64, 0.42, 0], w: 0.09, h: 0.104, n: 4 }, { at: [0.76, 0.415, 0], w: 0.092, h: 0.1, n: 4 }, { at: [0.88, 0.405, 0], w: 0.084, h: 0.09, n: 4 }, { at: [0.945, 0.395, 0], w: 0.06, h: 0.06, n: 3 }], C, { sub: 4 });
  k.box([0.76, 0.42, 0], [0.31, 0.17, 0.004], M.dark, 0); // where the case halves meet
  // Right: outer cover, then the round clutch cover with a raised ring and mark
  k.loft([{ at: [0.595, 0.4, 0.092], w: 0.018, h: 0.05, n: 4 }, { at: [0.64, 0.415, 0.096], w: 0.026, h: 0.095, n: 3.4 }, { at: [0.76, 0.42, 0.096], w: 0.028, h: 0.106, n: 3.4 }, { at: [0.86, 0.395, 0.094], w: 0.026, h: 0.082, n: 3.4 }, { at: [0.915, 0.385, 0.09], w: 0.018, h: 0.045, n: 3 }], C, { sub: 5, ring: 28 });
  k.turned([[0.093, 0.105], [0.093, 0.13], [0.088, 0.138], [0.076, 0.141], [0.073, 0.137], [0.056, 0.137], [0.053, 0.142], [0.001, 0.143]], [0.705, 0.435, 0], C, 48); k.bolts(0.705, 0.435, 0.136, 0.0855, 7, M.bolt, 0.0055, 0.3);
  k.box([0.705, 0.449, 0.1435], [0.05, 0.009, 0.004], M.dark, 0); k.box([0.705, 0.43, 0.1435], [0.01, 0.036, 0.004], M.dark, 0);
  k.turned([[0.036, 0.1], [0.036, 0.128], [0.031, 0.133], [0.001, 0.134]], [0.862, 0.352, 0], C, 24); k.bolts(0.862, 0.352, 0.131, 0.029, 3, M.bolt, 0.0045, 0.5); // oil filter
  k.turned([[0.04, 0.1], [0.04, 0.124], [0.034, 0.131], [0.018, 0.134], [0.001, 0.134]], [0.868, 0.442, 0], C, 26); k.bolts(0.868, 0.442, 0.129, 0.034, 4, M.bolt, 0.0045); // water pump
  // Left: flywheel cover, sprocket cover, starter behind the barrel
  k.turned([[0.096, -0.075], [0.095, -0.108], [0.086, -0.12], [0.07, -0.124], [0.067, -0.121], [0.001, -0.122]], [0.845, 0.41, 0], C, 44); k.bolts(0.845, 0.41, -0.118, 0.083, 8, M.bolt, 0.0055); k.turned([[0.021, -0.119], [0.02, -0.129], [0.001, -0.13]], [0.845, 0.41, 0], M.dark, 18); k.turned([[0.013, -0.119], [0.012, -0.128], [0.001, -0.128]], [0.868, 0.465, 0], M.dark, 12);
  k.panel([[0.555, 0.49, -0.107], [0.66, 0.505, -0.112], [0.74, 0.475, -0.11]], [[0.555, 0.345, -0.107], [0.65, 0.34, -0.112], [0.735, 0.365, -0.11]], 0.013, BLACK, { t: 0.01, nu: 10, nv: 6 }); k.rod([0.7, 0.535, -0.085], [0.7, 0.535, 0.03], 0.026, M.dark, 0.026, 18);
  // Barrel and head: water-cooled, so smooth, with the joints and fasteners on show
  k.in([0.845, 0.5, 0], [0, 0, -0.13], () => {
    k.box([0, 0.06, 0], [0.13, 0.14, 0.13], C, 0.016); for (const y of [0.0, 0.126]) k.box([0, y, 0], [0.142, 0.007, 0.142], M.dark, 0.002); k.box([0, 0.093, 0], [0.142, 0.055, 0.138], C, 0.012);
    k.box([0, 0.172, 0], [0.156, 0.085, 0.146], C, 0.016); k.box([0, 0.217, 0], [0.166, 0.007, 0.156], M.dark, 0.002); k.box([0, 0.243, 0], [0.16, 0.046, 0.15], PEWTER, 0.018); k.box([0.01, 0.268, 0], [0.09, 0.012, 0.07], PEWTER, 0.005);
    for (const x of [-0.066, 0.066]) for (const z of SIDES) k.geo(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 6), M.bolt, [x, 0.267, 0.062 * z]);
    for (const x of [-0.05, 0.05]) for (const z of SIDES) k.geo(new THREE.CylinderGeometry(0.0065, 0.0065, 0.01, 6).rotateX(Math.PI / 2), M.bolt, [x, 0.17, 0.076 * z]);
    k.turned([[0.03, 0.07], [0.03, 0.082], [0.024, 0.086], [0.001, 0.086]], [0, 0.18, 0], C, 20); k.turned([[0.022, -0.07], [0.022, -0.084], [0.001, -0.085]], [0.01, 0.18, 0], C, 18);
    k.pipe([[0.0, 0.26, 0.05], [0.01, 0.285, 0.095], [-0.05, 0.3, 0.1], [-0.13, 0.31, 0.05]], 0.0055, M.hose, { seg: 14, ring: 7 }); k.pipe([[0.05, 0.2, 0.078], [0.068, 0.11, 0.09], [0.03, 0.0, 0.1]], 0.0045, M.steel, { seg: 12, ring: 7 });
  });
  // Carburettor, boots and air box
  k.pipe([[0.8, 0.692, 0], [0.75, 0.697, 0]], 0.03, M.rubber, { seg: 4, ring: 16 }); k.pipe([[0.68, 0.7, 0], [0.6, 0.71, 0], [0.52, 0.73, 0]], [0.03, 0.034, 0.045], M.rubber, { seg: 10, ring: 16 }); k.box([0.715, 0.698, 0], [0.066, 0.07, 0.08], M.alloy, 0.012); k.rod([0.715, 0.73, 0], [0.715, 0.775, 0], 0.033, BLACK, 0.031, 20); k.box([0.715, 0.645, 0], [0.058, 0.045, 0.062], M.alloy, 0.01); k.turned([[0.016, -0.04], [0.018, -0.052], [0.001, -0.053]], [0.715, 0.7, 0], M.dark, 14);
  k.box([0.38, 0.775, 0], [0.26, 0.17, 0.15], BLACK, 0.03); k.box([0.6, 0.62, -0.05], [0.09, 0.09, 0.07], BLACK, 0.012); k.pipe([[0.76, 0.8, -0.05], [0.77, 0.74, -0.075], [0.72, 0.69, -0.055]], 0.005, M.hose, { seg: 10, ring: 7 });
  // Radiators behind louvred guards
  const fine = s.q > 0.7;
  for (const z of SIDES) {
    k.box([0.995, 0.8, 0.113 * z], [0.03, 0.25, 0.1], M.dark, 0.005); for (const y of [0.668, 0.932]) k.box([0.995, y, 0.113 * z], [0.036, 0.022, 0.104], M.alloy, 0.006);
    k.in([1.022, 0.8, 0.114 * z], [0, -0.16 * z, 0], () => { for (const e of [-0.052, -0.018, 0.018, 0.052]) k.box([0, 0, e], [0.012, 0.272, 0.006], BLACK, 0); for (const e of [-0.136, 0.136]) k.box([0, e, 0], [0.014, 0.012, 0.11], BLACK, 0.003); for (let i = 0; i < (fine ? 15 : 7); i++) k.box([0.002, -0.12 + (i * 0.24) / (fine ? 14 : 6), 0], [0.011, 0.0045, 0.104], BLACK, 0, [0, 0, -0.5]); });
    k.pipe([[0.985, 0.662, 0.095 * z], [0.955, 0.6, 0.1 * z], [0.905, 0.53, 0.104 * z]], 0.0125, M.hose, { seg: 12, ring: 10 });
  }
  k.pipe([[0.905, 0.53, 0.104], [0.892, 0.49, 0.112], [0.874, 0.446, 0.118]], 0.0155, ANODISED, { seg: 8, ring: 14 }); for (const [x, y, z] of [[0.905, 0.532, 0.104], [0.884, 0.468, 0.116]] as P3[]) k.rod([x - 0.002, y - 0.004, z], [x + 0.003, y + 0.005, z], 0.0175, M.steel, 0.0175, 14); // the blue joiner
  k.pipe([[0.905, 0.53, -0.104], [0.9, 0.6, -0.06], [0.91, 0.655, -0.03]], 0.0125, M.hose, { seg: 10, ring: 9 }); k.pipe([[0.9, 0.74, 0.05], [0.94, 0.82, 0.07], [0.985, 0.9, 0.09]], 0.012, M.hose, { seg: 10, ring: 9 });
}

// ------------------------------------------------------------------ exhaust
function pipework(s: Site) {
  const { frame: k, parts } = s, clean = heat(M.steel), line: P3[] = [[0.935, 0.69, -0.01], [0.99, 0.665, -0.035], [1.012, 0.575, -0.05], [1.012, 0.485, -0.02], [1.0, 0.45, 0.045], [0.985, 0.49, 0.112], [0.93, 0.558, 0.146], [0.84, 0.582, 0.155], [0.7, 0.585, 0.156], [0.58, 0.605, 0.15], [0.46, 0.665, 0.13], [0.35, 0.728, 0.108], [0.165, 0.769, 0.112]];
  // Rusted where it runs hot at the front, bare steel under the seat
  const age = (u: number): Finish => (u < 0.55 ? RUST : u < 0.75 ? { ...RUST, c: mix(RUST.c, 0x8d857c, Math.round((u - 0.55) * 40) / 8), r: 0.5 } : { ...M.steel, c: 0x9b958d, r: 0.34 });
  k.pipe(line, [0.0205, 0.0205, 0.021, 0.022, 0.024], parts.exhaust ? clean : age, { seg: 64, ring: 14 }); k.in([0.945, 0.688, -0.014], [0, 0.35, -0.25], () => k.box([0, 0, 0], [0.01, 0.062, 0.062], M.steel, 0.004));
  // Heat shield wrapped round the outside, cut with slanting slots
  const run = through([[0.95, 0.545, 0.142], [0.85, 0.581, 0.155], [0.74, 0.584, 0.156], [0.63, 0.594, 0.153]]), W: Surface = (u, v) => { const c = run(u), a = (v - 0.5) * 2.7 + 0.12; return V(c.x, c.y + Math.sin(a) * 0.033, c.z + Math.cos(a) * 0.033); };
  k.sheet(W, 18, 8, -0.003, parts.exhaust === 2 ? M.carbon : fin(0xc3c5c8, 0.24, 0.95)); for (let i = 0; i < 8; i++) { const u = 0.06 + i * 0.108; k.sticker(W, [[u, 0.8], [u + 0.035, 0.84], [u + 0.1, 0.24], [u + 0.065, 0.2]], fin(0x2a211c, 0.8), [0, 0, 1], 0.0016); } for (const u of [0.03, 0.97]) k.ball(W(u, 0.5).toArray() as P3, 0.0055, M.bolt, [1, 1, 0.7], 8);
  const a: P3 = [0.165, 0.769, 0.112], b: P3 = [-0.3, 0.872, 0.146];
  if (parts.exhaust) { muffler(k, a, [-0.18, 0.846, 0.147], parts.exhaust === 3 ? 0.058 : 0.056, parts.exhaust, false); if (parts.exhaust === 4) { k.pipe([[0.7, 0.585, 0.15], [0.6, 0.62, 0.03], [0.48, 0.68, -0.1], [0.165, 0.769, -0.112]], 0.021, clean, { seg: 20, ring: 12 }); muffler(k, [a[0], a[1], -a[2]], [-0.18, 0.846, -0.147], 0.056, 4, false); } return; }
  // The can: brushed, oval, with a riveted cone on the end and three black slashes
  const at = (t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], ring = (t: number, q: number, n = 2.3) => ({ at: at(t), w: 0.058 * q, h: 0.064 * q, n }), brushed = fin(0xb9b7b2, 0.3, 0.95), cap = fin(0x8f8a80, 0.36, 0.92, SKIN.cast);
  k.loft([ring(0, 0.42, 2), ring(0.09, 0.9), ring(0.13, 1)], cap, { sub: 5, ring: 32 }); k.loft([ring(0.13, 1), ring(0.4, 1), ring(0.86, 1)], brushed, { sub: 2, ring: 32 }); k.loft([ring(0.845, 1.035), ring(0.89, 1.035)], cap, { sub: 2, ring: 36 }); k.loft([ring(0.89, 1.02), ring(0.955, 0.86), ring(1, 0.62)], cap, { sub: 5, ring: 32 }); k.loft([ring(0.125, 1.03), ring(0.155, 1.03)], cap, { sub: 2, ring: 36 });
  k.pipe([at(0.97), at(1.0), at(1.035)], 0.029, M.steel, { seg: 3, ring: 20 }); k.rod(at(1.03), at(1.0365), 0.025, fin(0x030303, 1), 0.025, 18);
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), side = V(0, 0, 1).addScaledVector(d, -d.z).normalize(), up = V(0, 0, 0).crossVectors(d, side).normalize(); if (up.y < 0) up.negate();
  const skin: Surface = (u, v) => { const c = V(...at(u)), t = v * Math.PI * 2, x = Math.cos(t), y = Math.sin(t), e = 2 / 2.3; return c.addScaledVector(side, Math.sign(x) * Math.abs(x) ** e * 0.058).addScaledVector(up, Math.sign(y) * Math.abs(y) ** e * 0.064); };
  for (let i = 0; i < 3; i++) { const u = 0.26 + i * 0.06; k.sticker(skin, [[u, 0.17], [u + 0.026, 0.17], [u - 0.026, -0.13], [u - 0.052, -0.13]], INK, [0, 0, 1], 0.0012, 0.035); }
  if (s.q > 0.7) for (let i = 0; i < 10; i++) { const c = skin(0.868, (i + 0.5) / 10), m = V(...at(0.868)); k.ball(c.lerp(m, -0.045).toArray() as P3, 0.0036, M.bolt, [1, 1, 1], 8); }
  k.box([0.02, 0.86, 0.105], [0.03, 0.07, 0.014], BLACK, 0.004);
}

// ------------------------------------------------------------------ tank, seat, plastics
function bodywork(s: Site) {
  const { frame: k, p } = s;
  k.loft([{ at: [0.54, 0.9, 0], w: 0.07, h: 0.03, dn: 0.06 }, { at: [0.63, 0.92, 0], w: 0.108, h: 0.055, dn: 0.13 }, { at: [0.73, 0.935, 0], w: 0.13, h: 0.092, dn: 0.18 }, { at: [0.84, 0.945, 0], w: 0.144, h: 0.133, dn: 0.215 }, { at: [0.92, 0.95, 0], w: 0.145, h: 0.142, dn: 0.2 }, { at: [0.99, 0.95, 0], w: 0.126, h: 0.12, dn: 0.13 }, { at: [1.045, 0.945, 0], w: 0.066, h: 0.05, dn: 0.05 }], p.main, { sub: 7, ring: 38 });
  k.rod([0.905, 1.088, 0], [0.907, 1.1, 0], 0.041, p.main, 0.039, 26); k.rod([0.907, 1.1, 0], [0.909, 1.122, 0], 0.035, ANODISED, 0.034, 26); if (s.q > 0.7) for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; k.box([0.908 + Math.cos(a) * 0.0345, 1.111, Math.sin(a) * 0.0345], [0.005, 0.019, 0.005], ANODISED, 0, [0, -a, 0]); } k.rod([0.909, 1.122, 0], [0.909, 1.129, 0], 0.01, ANODISED, 0.008); k.pipe([[0.909, 1.127, 0], [0.945, 1.165, 0.012], [1.0, 1.15, 0.01], [1.03, 1.1, 0]], 0.0035, M.hose, { seg: 14, ring: 6 });
  // One long flat bench that climbs the back of the tank, with a seam along each side
  const bench = [{ at: [-0.16, 0.936, 0], w: 0.066, h: 0.012, dn: 0.02 }, { at: [-0.08, 0.928, 0], w: 0.092, h: 0.026, dn: 0.034 }, { at: [0.14, 0.917, 0], w: 0.106, h: 0.035, dn: 0.044 }, { at: [0.38, 0.912, 0], w: 0.1, h: 0.036, dn: 0.05 }, { at: [0.54, 0.932, 0], w: 0.089, h: 0.038, dn: 0.05 }, { at: [0.65, 0.978, 0], w: 0.079, h: 0.036, dn: 0.05 }, { at: [0.75, 1.034, 0], w: 0.062, h: 0.028, dn: 0.034 }, { at: [0.805, 1.067, 0], w: 0.032, h: 0.012, dn: 0.02 }] as { at: P3; w: number; h: number; dn: number }[];
  k.loft(bench.map((q) => ({ ...q, n: 3.2 })), p.seat, { sub: 6, ring: 26 }); for (const z of SIDES) k.pipe(bench.slice(1, -1).map((q): P3 => [q.at[0], q.at[1] + q.h * 0.66, q.w * 0.915 * z]), 0.0026, { ...p.seat, r: 0.7 }, { seg: 28, ring: 5 });
  k.box([0.03, 0.9535, 0], [0.024, 0.006, 0.17], BLACK, 0.002);
  for (const z of SIDES) { shroud(s, z); sidePanel(s, z); }
}
function shroud(s: Site, z: number) {
  const { frame: k, p } = s, out: P3 = [0, 0, z];
  const S = face([[0.8, 0.985, 0.143 * z], [0.93, 1.0, 0.168 * z], [1.07, 0.965, 0.192 * z], [1.165, 0.895, 0.2 * z]], [[0.785, 0.855, 0.146 * z], [0.87, 0.76, 0.16 * z], [0.985, 0.672, 0.174 * z], [1.095, 0.69, 0.188 * z]], 0.014);
  k.sheet(S, 26, 12, z * 0.0035, p.plastic); k.sheet((u, v) => { const q = S(0.35 + u * 0.65, 0.04 + v * 0.9); q.z -= z * (0.006 + 0.03 * Math.sin(Math.PI * v)); return q; }, 10, 5, z * 0.003, BLACK);
  // White slash with a dark one inside it, silver splinters above and below, then the badge and the name
  const cut = (l: Line, f: Finish, lift: number) => k.sticker(S, l, f, out, lift);
  cut([[0.03, 0.5], [0.3, 0.74], [0.6, 0.86], [0.5, 0.75], [0.985, 0.67], [0.985, 0.3], [0.8, 0.1], [0.62, 0.08], [0.7, 0.24], [0.42, 0.24], [0.5, 0.33], [0.24, 0.37]], p.trim, 0.0014);
  cut([[0.1, 0.51], [0.32, 0.69], [0.49, 0.77], [0.42, 0.69], [0.985, 0.62], [0.985, 0.34], [0.78, 0.15], [0.7, 0.14], [0.76, 0.29], [0.52, 0.29], [0.57, 0.38], [0.26, 0.42]], INK, 0.0022);
  cut([[0.56, 0.93], [0.985, 0.84], [0.985, 0.79], [0.64, 0.84]], SILVER, 0.0016); cut([[0.56, 0.17], [0.5, 0.05], [0.53, 0.05], [0.62, 0.19]], SILVER, 0.0016);
  const right = V(z, 0, 0), up = V(0, 1, 0), badge = flat(S, 0.8, 0.45, right, up), size = 0.082; k.sticker(S, BADGE.map(([x, y]) => badge((x - 0.5) * size * 1.06 + (y - 0.5) * size * 0.12, (y - 0.5) * size)), p.accent, out, 0.0032);
  word(k, S, flat(S, 0.42, 0.545, V(z, -0.1, 0), up), 'DR-Z', 0.03, WHITE, out, { slant: 0.32, weight: 0.095, wide: 0.78 });
  for (const [u, v] of [[0.1, 0.84], [0.9, 0.8], [0.86, 0.12]]) { const c = S(u, v); k.rod([c.x, c.y, c.z - 0.004 * z], [c.x, c.y, c.z + 0.004 * z], 0.0095, M.steel, 0.0085, 16); k.rod([c.x, c.y, c.z], [c.x, c.y, c.z + 0.0046 * z], 0.005, M.dark, 0.005, 6); }
}
function sidePanel(s: Site, z: number) {
  const { frame: k, p } = s, out: P3 = [0, 0, z], low = z > 0 ? 0.194 : 0.142; // it clears the can on the right
  const S = face([[-0.02, 0.898, 0.1 * z], [0.18, 0.884, 0.112 * z], [0.41, 0.876, 0.116 * z], [0.57, 0.862, 0.122 * z], [0.672, 0.8, 0.14 * z]], [[0.07, 0.8, (low + 0.002) * z], [0.17, 0.69, low * z], [0.345, 0.636, low * z], [0.52, 0.682, 0.152 * z], [0.668, 0.782, 0.142 * z]], z > 0 ? 0.02 : 0.01);
  k.sheet(S, 26, 10, z * 0.0035, p.trim); const right = V(z, 0, 0), up = V(0, 1, 0);
  // Vent at the front: a hooded slot, dark inside
  const vent = flat(S, 0.8, 0.52, V(1, 0, 0), up); k.sticker(S, ([[-0.05, 0.017], [-0.012, 0.024], [0.04, 0.01], [0.052, -0.004], [0.01, -0.018], [-0.034, -0.014]] as Line).map(([x, y]) => vent(x, y)), fin(0xd2d3cf, 0.4), out, 0.0016); k.sticker(S, ([[-0.042, 0.012], [-0.01, 0.018], [0.034, 0.006], [0.042, -0.003], [0.008, -0.013], [-0.028, -0.009]] as Line).map(([x, y]) => vent(x, y)), fin(0x0b0c0d, 0.9), out, 0.0028);
  word(k, S, flat(S, 0.31, 0.83, V(z, -0.03 * z, 0), up), '400S', 0.034, INK, out, { slant: 0.3, weight: 0.12, wide: 0.7 }); k.sticker(S, ribbon([[-0.062, -0.026], [0.055, -0.03]], 0.0022).map(([x, y]) => flat(S, 0.31, 0.83, right, up)(x, y)), INK, out, 0.003);
  for (const [u, v] of [[0.09, 0.55], [0.6, 0.2], [0.93, 0.5]]) { const c = S(u, v); k.rod([c.x, c.y, c.z - 0.003 * z], [c.x, c.y, c.z + 0.004 * z], 0.0085, M.steel, 0.0075, 14); k.rod([c.x, c.y, c.z], [c.x, c.y, c.z + 0.0046 * z], 0.0042, M.dark, 0.0042, 6); }
}

// ------------------------------------------------------------------ tail, racks and bag
function tail(s: Site) {
  const { frame: k, p, parts, brake } = s, back = through([[0.2, 0.882, 0], [0.0, 0.9, 0], [-0.2, 0.921, 0], [-0.36, 0.938, 0], [-0.5, 0.952, 0]]);
  k.sheet((u, v) => { const c = back(u), w = 2 * v - 1, half = 0.106 - 0.034 * u ** 1.6, a = Math.abs(w); return V(c.x + a ** 5 * 0.035 * u ** 4, c.y - (0.056 - 0.026 * u) * Math.max(0, (a - 0.62) / 0.38) ** 1.5 + 0.004 * Math.max(0, 1 - a * 3), w * half + Math.sign(w) * Math.max(0, a - 0.7) * 0.02); }, 16, 16, 0.004, p.plastic);
  k.loft([{ at: [-0.485, 0.93, 0], w: 0.04, h: 0.01, dn: 0.034 }, { at: [-0.4, 0.918, 0], w: 0.056, h: 0.012, dn: 0.034 }, { at: [-0.2, 0.89, 0], w: 0.064, h: 0.014, dn: 0.026 }, { at: [0.05, 0.862, 0], w: 0.07, h: 0.016, dn: 0.02 }], BLACK, { sub: 4 });
  brake.box([-0.492, 0.914, 0], [0.02, 0.036, 0.088], fin(0xffffff, 0.3), 0.007); k.box([-0.482, 0.914, 0], [0.014, 0.046, 0.1], BLACK, 0.006);
  if (!parts.street) { plateHolder(k, [-0.43, 0.89, 0], [-0.54, 0.735, 0]); for (const z of SIDES) { signal(k, [-0.4, 0.895, 0.05 * z], [-0.42, 0.885, 0.135 * z], -1); k.rod([-0.51, 0.808, 0.06 * z], [-0.514, 0.808, 0.06 * z], 0.0045, M.bolt); } }
  if (!parts.luggage) return;
  // Tail rack
  const Y = 0.982; for (const z of SIDES) { k.pipe([[-0.06, 0.945, 0.095 * z], [-0.12, Y, 0.1 * z], [-0.38, Y + 0.004, 0.1 * z], [-0.44, Y + 0.004, 0.075 * z], [-0.452, Y + 0.004, 0]], 0.0078, BLACK, { seg: 26, ring: 9 }); for (const x of [-0.17, -0.36]) k.rod([x, 0.925, 0.082 * z], [x, Y, 0.096 * z], 0.006, BLACK); } for (const x of [-0.14, -0.22, -0.3, -0.38]) k.rod([x, Y + 0.002, -0.1], [x, Y + 0.002, 0.1], 0.0058, BLACK);
  // Side hoops
  for (const z of SIDES) {
    const Z = 0.236 * z, hoop: P3[] = [[0.02, 0.822, Z], [0.15, 0.822, Z], [0.183, 0.814, Z], [0.192, 0.78, Z], [0.192, 0.63, Z], [0.183, 0.594, Z], [0.15, 0.586, Z], [-0.16, 0.586, Z], [-0.193, 0.594, Z], [-0.203, 0.63, Z], [-0.203, 0.78, Z], [-0.193, 0.814, Z], [-0.16, 0.822, Z], [0.02, 0.822, Z]];
    k.pipe(hoop, 0.0082, BLACK, { seg: 56, ring: 7 }); k.pipe([[-0.24, 0.908, 0.08 * z], [-0.215, 0.905, 0.19 * z], [-0.165, 0.85, 0.232 * z], [-0.16, 0.825, Z]], 0.0068, BLACK, { seg: 16, ring: 8 }); k.pipe([[0.03, 0.9, 0.1 * z], [0.05, 0.895, 0.2 * z], [0.085, 0.85, 0.232 * z], [0.09, 0.825, Z]], 0.0068, BLACK, { seg: 16, ring: 8 });
    k.pipe([[0.19, 0.63, Z], [0.3, 0.585, 0.2 * z], [0.44, 0.565, 0.165 * z], [0.56, 0.56, 0.125 * z]], 0.0068, BLACK, { seg: 16, ring: 8 });
  }
  if (parts.luggage === 3) bags(s, 0.035);
  if (parts.luggage === 2) {
    const cloth = fin(0x2c5a82, 0.92, 0, SKIN.cloth), dark = fin(0x191b1f, 0.9, 0, SKIN.cloth), sq = 3.2, base = Y - 0.014;
    k.loft([{ at: [-0.47, base + 0.055, 0], w: 0.09, h: 0.035, dn: 0.045 }, { at: [-0.43, base + 0.065, 0], w: 0.135, h: 0.062, dn: 0.062 }, { at: [-0.28, base + 0.075, 0], w: 0.152, h: 0.085, dn: 0.074 }, { at: [-0.12, base + 0.066, 0], w: 0.146, h: 0.074, dn: 0.066 }, { at: [-0.05, base + 0.05, 0], w: 0.105, h: 0.04, dn: 0.045 }].map((q) => ({ ...q, at: q.at as P3, n: sq })), (u, v) => (u < 0.12 || u > 0.8 || (v > 0.55 && v < 0.95) ? dark : cloth), { sub: 8, ring: 40 });
    for (const x of [-0.37, -0.18]) k.loft([-0.013, 0.013].map((e) => ({ at: [x + e, base + 0.074, 0] as P3, w: 0.156, h: 0.087, dn: 0.077, n: sq })), fin(0x0e0f11, 0.8, 0, SKIN.cloth), { sub: 1, ring: 36 }); k.pipe([[-0.33, base + 0.155, 0], [-0.29, base + 0.186, 0], [-0.25, base + 0.186, 0], [-0.21, base + 0.152, 0]], 0.008, dark, { seg: 12, ring: 8, flat: 0.6 });
  }
}

// ------------------------------------------------------------------ swingarm, in its own frame (origin at the pivot)
function swingarm(s: Site) {
  const { swing: k, L } = s;
  for (const z of SIDES) {
    k.loft([{ at: [-L - 0.05, 0, 0.112 * z], w: 0.0125, h: 0.026, n: 6 }, { at: [-L + 0.05, 0, 0.112 * z], w: 0.0135, h: 0.029, n: 6 }, { at: [-0.3, 0.002, 0.108 * z], w: 0.015, h: 0.037, n: 6 }, { at: [-0.12, 0.002, 0.098 * z], w: 0.017, h: 0.043, n: 6 }, { at: [0.022, 0, 0.088 * z], w: 0.017, h: 0.034, n: 4 }], M.alloy, { sub: 6, ring: 24 });
    // Axle block, adjuster and nut
    k.box([-L + 0.005, 0, 0.1275 * z], [0.075, 0.042, 0.008], M.alloy, 0.003); k.geo(new THREE.CylinderGeometry(0.0165, 0.0165, 0.016, 6).rotateX(Math.PI / 2), M.bolt, [-L, 0, 0.138 * z]); k.rod([-L, 0, 0.138 * z], [-L, 0, 0.152 * z], 0.0085, M.steel); k.rod([-L - 0.088, 0, 0.112 * z], [-L - 0.045, 0, 0.112 * z], 0.0045, M.bolt); k.geo(new THREE.CylinderGeometry(0.008, 0.008, 0.008, 6).rotateZ(Math.PI / 2), M.bolt, [-L - 0.066, 0, 0.112 * z]);
    if (s.q > 0.7) for (let i = 0; i < 5; i++) k.box([-L - 0.02 + i * 0.012, 0.016, 0.1322 * z], [0.0015, 0.008, 0.001], M.dark, 0);
  }
  k.loft([{ at: [-0.215, 0, 0], w: 0.097, h: 0.026, n: 4 }, { at: [-0.13, 0, 0], w: 0.097, h: 0.036, n: 4 }], M.alloy, { sub: 2 }); chain(k, L, -0.075, 0.034, 0.104);
  k.box([-0.06, 0.042, -0.078], [0.14, 0.009, 0.034], BLACK, 0.003); k.panel([[-L + 0.2, -0.045, -0.096], [-L + 0.09, -0.06, -0.096]], [[-L + 0.19, -0.128, -0.096], [-L + 0.09, -0.128, -0.096]], 0, BLACK, { t: -0.04, nu: 4, nv: 3 });
  k.sheet((u, v) => V(-0.1 - u * 0.42, 0.074 + 0.03 * u - Math.abs(2 * v - 1) ** 3 * 0.024, -0.08 + (2 * v - 1) * 0.024), 14, 7, 0.003, BLACK); // chain guard
  k.plate([[-L - 0.015, -0.03], [-L + 0.095, -0.032], [-L + 0.06, -0.08], [-L + 0.012, -0.118], [-L - 0.004, -0.085]], 0.098, 0.005, M.alloy, [], 0.001); // fin that keeps rocks off the disc
  caliper(k, [-L + 0.068, 0.088, 0.072], 0.75, PEWTER); k.box([-L + 0.05, 0.045, 0.09], [0.085, 0.05, 0.009], M.alloy, 0.004, [0, 0, 0.75]); k.pipe([[-L + 0.1, 0.12, 0.085], [-L + 0.21, 0.06, 0.112], [-0.2, 0.048, 0.112], [-0.06, 0.05, 0.11]], 0.0036, M.hose, { seg: 18, ring: 6 }); for (const x of [-0.36, -0.22]) k.box([x, 0.044, 0.112], [0.012, 0.012, 0.016], BLACK, 0.002);
}

// ------------------------------------------------------------------ front end
function front(s: Site) {
  const { p, parts, steer: k, lower, steerLamp, off, head, spec } = s;
  // Forks: these are along the steering axis, y up the legs from the front axle.
  s.boot.from = 0.27; s.boot.to = 0.672;
  for (const z of SIDES) {
    const Z = 0.1 * z, len = s.boot.to - s.boot.from, ribs = 22;
    k.rod([off, 0.29, Z], [off, head + 0.203, Z], 0.0245, M.steel, 0.0245, 22); k.rod([off, head + 0.2, Z], [off, head + 0.216, Z], 0.022, M.dark, 0.02, 18); k.geo(new THREE.CylinderGeometry(0.009, 0.009, 0.008, 6), M.bolt, [off, head + 0.219, Z]);
    lower.rod([off, 0.02, Z], [off, 0.275, Z], 0.0285, LOWER, 0.0295, 24); lower.rod([off, 0.235, Z], [off, 0.275, Z], 0.0325, LOWER, 0.0325, 24); lower.loft([{ at: [off - 0.034, 0, Z], w: 0.02, h: 0.03, n: 3 }, { at: [off, 0.004, Z], w: 0.023, h: 0.046, n: 3 }, { at: [off + 0.032, 0, Z], w: 0.02, h: 0.03, n: 3 }], LOWER, { sub: 5, ring: 20 }); for (const y of [-0.022, 0.022]) lower.rod([off + 0.03, y, Z - 0.016 * z], [off + 0.03, y, Z + 0.024 * z], 0.0045, M.bolt); lower.geo(new THREE.CylinderGeometry(0.013, 0.013, 0.012, 6).rotateX(Math.PI / 2), M.bolt, [off, 0, 0.126 * z]);
    // Gaiters are drawn at rest length; the model squashes them as the forks move.
    const rib = Array.from({ length: ribs * 2 + 1 }, (_, i): [number, number] => [i % 2 ? 0.0425 : 0.0345, (i / (ribs * 2)) * len]), g = new THREE.LatheGeometry([[0.03, 0], ...rib, [0.026, len]].map(([r, y]) => new THREE.Vector2(r, y)), s.boot.kit.k(18, 10)); s.boot.kit.geo(g, GAITER, [off, 0, Z]);
    k.rod([off, 0.655, Z], [off, 0.676, Z], 0.038, BLACK, 0.038, 22); lower.rod([off, 0.262, Z], [off, 0.278, Z], 0.0355, BLACK, 0.0355, 22);
    for (const y of [head, head + 0.17]) { k.geo(new THREE.CylinderGeometry(0.036, 0.036, y === head ? 0.044 : 0.032, s.q > 0.7 ? 24 : 12), PEWTER, [off, y, Z]); k.box([off - 0.036, y, Z], [0.02, y === head ? 0.036 : 0.026, 0.026], PEWTER, 0.005); for (const e of y === head ? [-0.01, 0.01] : [0]) k.rod([off - 0.04, y + e, Z - 0.017], [off - 0.04, y + e, Z + 0.017], 0.0045, M.bolt); }
  }
  for (const y of [head, head + 0.17]) k.loft([{ at: [-0.03, y, 0], w: 0.05, h: 0.016, n: 4 }, { at: [0.02, y, 0], w: 0.085, h: 0.017, n: 4 }, { at: [off + 0.02, y, 0], w: 0.08, h: 0.016, n: 4 }], PEWTER, { sub: 3, ring: 18 }); k.geo(new THREE.CylinderGeometry(0.0165, 0.0165, 0.018, 6), M.bolt, [0, head + 0.194, 0]);
  // Brake on the left, speedo drive on the right
  caliper(lower, [off - 0.112, 0.05, -0.066], 0.35, PEWTER); lower.box([off - 0.055, 0.03, -0.092], [0.09, 0.034, 0.01], LOWER, 0.004); lower.pipe([[off - 0.09, 0.12, -0.09], [off - 0.045, 0.2, -0.125], [off - 0.008, 0.28, -0.142]], 0.0038, M.hose, { seg: 12, ring: 6 }); k.pipe([[off - 0.008, 0.5, -0.146], [off + 0.02, 0.66, -0.142], [off + 0.06, head + 0.08, -0.08], [0.09, head + 0.2, 0.05], [0.03, 1.02, 0.2]], 0.0038, M.hose, { seg: 28, ring: 6 }); lower.rod([off, 0, 0.055], [off, 0, 0.074], 0.036, M.dark, 0.034, 20); lower.pipe([[off + 0.01, 0.034, 0.066], [off + 0.012, 0.15, 0.066], [off + 0.01, 0.27, 0.07]], 0.0032, M.hose, { seg: 10, ring: 6 });
  // Headlight shell
  if (parts.light) dirtFace(s, head); else upright(s, k, () => {
    const mid = through([[1.225, 0.915, 0], [1.275, 0.945, 0], [1.297, 0.995, 0], [1.293, 1.068, 0], [1.244, 1.142, 0], [1.168, 1.218, 0]]), half = (u: number) => 0.076 + 0.04 * Math.sin(Math.min(1, u * 1.25) * Math.PI * 0.5) - 0.008 * u ** 4, S: Surface = (u, v) => { const c = mid(u), w = 2 * v - 1; return V(c.x - Math.abs(w) ** 2.4 * (0.09 - 0.03 * u), c.y - Math.abs(w) ** 3 * 0.012 * u, w * half(u)); };
    k.sheet(S, 25, 22, 0.004, (u, v) => (u > 0.64 && Math.abs(v - 0.5) < 0.455 ? p.trim : p.plastic));
    for (const z of SIDES) k.panel([[1.225, 1.085, 0.108 * z], [1.17, 1.12, 0.124 * z], [1.105, 1.13, 0.13 * z]], [[1.2, 0.935, 0.082 * z], [1.165, 0.965, 0.116 * z], [1.13, 1.0, 0.13 * z]], 0.004, p.plastic, { t: 0.0035, nu: 10, nv: 8 });
    word(k, S, flat(S, 0.745, 0.5, V(0, 0, -1), V(-0.55, 0.84, 0)), 'SUZUKI', 0.021, INK, [0.8, 0.6, 0], { weight: 0.12, wide: 0.95, lift: 0.0045 });
    for (const w of [0.13, 0.87]) { const c = S(0.7, w); k.ball([c.x, c.y, c.z], 0.0075, M.steel, [1, 1, 1], 10); }
    // Lamp: a black surround, a bright bowl behind ribbed glass
    k.box([1.279, 1.018, 0], [0.056, 0.106, 0.186], M.gloss, 0.014, [0, 0, 0.04]); k.box([1.303, 1.019, 0], [0.012, 0.084, 0.162], M.chrome, 0.004, [0, 0, 0.04]); upright(s, steerLamp, () => steerLamp.box([1.308, 1.019, 0], [0.01, 0.074, 0.15], fin(0xffffff, 0.2), 0.004, [0, 0, 0.04])); if (s.q > 0.7) for (const z of [-0.05, -0.025, 0.025, 0.05]) k.box([1.3135, 1.019, z], [0.0015, 0.07, 0.0012], SILVER, 0, [0, 0, 0.04]);
    k.box([1.262, 0.94, 0], [0.02, 0.022, 0.09], BLACK, 0.005, [0, 0, -0.6]);
  });
  if (parts.screen === 0 || parts.screen === 2) k.pipe([[0.03, 1.02, 0.18], [0.12, 1.07, 0.1], [0.15, 1.08, 0], [0.12, 1.06, -0.08], [0.03, 1.0, -0.14]], 0.0036, M.hose, { seg: 24, ring: 6 }); // the brake line loops up where the screen would hide it
  if (parts.screen === 1 || parts.light === 3) upright(s, s.steerGlass, () => s.steerGlass.sheet((u, v) => { const w = 2 * v - 1, e = 0.104 + 0.03 * Math.sin(u * Math.PI) - 0.055 * u ** 3; return V(1.264 - u * 0.2 - 0.03 * u * u - w * w * 0.08, 1.148 + u * 0.3 - Math.abs(w) ** 3 * 0.035 * u - w * w * 0.01 * (1 - u), w * e); }, 16, 14, -0.003, fin(0xffffff, 0.05)));
  if (parts.screen === 1 && !parts.light) upright(s, k, () => { for (const z of SIDES) { k.rod([1.196, 1.16, 0.072 * z], [1.228, 1.181, 0.072 * z], 0.0065, BLACK, 0.0065, 12); k.rod([1.219, 1.175, 0.072 * z], [1.224, 1.179, 0.072 * z], 0.0105, BLACK, 0.0105, 14); } });
  // Fender: a long beak, narrow where it passes between the legs, with a flap down behind
  if (parts.fender === 0) upright(s, k, () => {
    const c = through([[1.03, 0.765, 0], [1.075, 0.862, 0], [1.17, 0.906, 0], [1.3, 0.926, 0], [1.44, 0.919, 0], [1.58, 0.884, 0], [1.705, 0.826, 0]]), half = through([[0, 0.05, 0], [0.18, 0.054, 0], [0.34, 0.055, 0], [0.5, 0.078, 0], [0.68, 0.087, 0], [0.86, 0.074, 0], [0.96, 0.052, 0], [1, 0.03, 0]]);
    k.sheet((u, v) => { const q = c(u), w = 2 * v - 1, a = Math.abs(w); return V(q.x - a ** 2.4 * 0.02 * u ** 6, q.y - (0.05 - 0.036 * u) * a ** 2.6 * Math.min(1, 0.25 + u * 2) + 0.006 * Math.max(0, 1 - a * 3) + 0.004 * Math.max(0, 1 - Math.abs(a - 0.55) * 8) * Math.sin(Math.PI * u), w * half(u).y); }, 30, 16, 0.0035, p.plastic);
    k.box([1.19, 0.892, 0], [0.13, 0.014, 0.09], BLACK, 0.003, [0, 0, 0.12]); for (const x of [1.15, 1.225]) for (const z of SIDES) k.rod([x, 0.9 + (x - 1.15) * 0.16, 0.028 * z], [x, 0.913 + (x - 1.15) * 0.16, 0.028 * z], 0.0065, M.bolt);
  });
  if (parts.fender === 1) hug(lower, spec, off, p.plastic, 0.3, 2.35, 0.055);
  lights(s, k, [off + 0.05, head - 0.04]);
}

/** Bars, levers, guards, mirrors and dash, in the steering's own frame. */
function cockpit(s: Site) {
  const { p, parts, steer: k, off, head } = s, bh = head + 0.29;
  k.pipe([[-0.062, bh + 0.045, -0.41], [-0.03, bh + 0.05, -0.26], [0.0, bh + 0.035, -0.18], [0.028, bh - 0.045, -0.085], [0.03, bh - 0.055, 0], [0.028, bh - 0.045, 0.085], [0.0, bh + 0.035, 0.18], [-0.03, bh + 0.05, 0.26], [-0.062, bh + 0.045, 0.41]], 0.0115, BLACK, { seg: 56, ring: 14 });
  for (const z of SIDES) { k.box([0.03, bh - 0.071, 0.05 * z], [0.044, 0.05, 0.034], ANODISED, 0.008); k.box([0.03, bh - 0.044, 0.05 * z], [0.046, 0.018, 0.036], ANODISED, 0.006); for (const x of [0.013, 0.047]) k.geo(new THREE.CylinderGeometry(0.0045, 0.0045, 0.008, 6), M.bolt, [x, bh - 0.033, 0.05 * z]); }
  SIDES.forEach((z, i) => {
    s.grips[i] = [-0.05, bh + 0.05, 0.35 * z];
    k.rod([-0.041, bh + 0.049, 0.292 * z], [-0.063, bh + 0.045, 0.415 * z], 0.0165, M.rubber, 0.0165, 18); k.rod([-0.04, bh + 0.049, 0.286 * z], [-0.042, bh + 0.049, 0.293 * z], 0.026, M.rubber, 0.026, 20); if (s.q > 0.7) for (let r = 0; r < 9; r++) { const t = 0.12 + r * 0.095, c: P3 = [-0.041 - 0.022 * t, bh + 0.049 - 0.004 * t, (0.292 + 0.123 * t) * z]; k.rod([c[0], c[1], c[2] - 0.0025], [c[0], c[1], c[2] + 0.0025], 0.018, M.rubber, 0.018, 12); }
    // Lever, perch, switches
    k.box([-0.02, bh + 0.049, 0.262 * z], [0.03, 0.034, 0.03], BLACK, 0.007); k.pipe([[0.0, bh + 0.046, 0.262 * z], [0.024, bh + 0.036, 0.3 * z], [0.016, bh + 0.03, 0.36 * z], [0.004, bh + 0.027, 0.415 * z]], [0.0075, 0.0068, 0.0055], BLACK, { seg: 18, ring: 9, flat: 0.7 }); k.ball([0.004, bh + 0.027, 0.417 * z], 0.0082, BLACK, [1, 1, 1], 10);
    k.box([-0.036, bh + 0.052, 0.232 * z], [0.042, 0.04, 0.036], BLACK, 0.009); k.rod([-0.058, bh + 0.058, 0.232 * z], [-0.063, bh + 0.058, 0.232 * z], 0.006, z > 0 ? fin(0xc62a1c, 0.4) : fin(0xd9b21a, 0.4)); if (z < 0) { k.box([-0.06, bh + 0.045, 0.228 * z], [0.006, 0.007, 0.014], fin(0x9a9ca0, 0.5), 0.001); k.rod([0.012, bh + 0.046, 0.262 * z], [0.03, bh + 0.045, 0.24 * z], 0.0065, ANODISED); }
    k.pipe([[0.012, bh + 0.045, 0.25 * z], [0.075, bh + 0.02, 0.16 * z], [0.085, head + 0.12, 0.09 * z], [0.03, head - 0.02, 0.06 * z]], 0.0042, M.hose, { seg: 20, ring: 6 });
    if (parts.guards < 2) {
      // White shells that flare out past the levers, on a stem from the bar
      const G = face([[0.05, bh + 0.052, 0.212 * z], [0.062, bh + 0.088, 0.25 * z], [0.072, bh + 0.106, 0.325 * z], [0.052, bh + 0.092, 0.402 * z], [0.022, bh + 0.05, 0.446 * z]], [[0.054, bh + 0.03, 0.212 * z], [0.08, bh - 0.004, 0.25 * z], [0.096, bh - 0.03, 0.325 * z], [0.066, bh - 0.014, 0.402 * z], [0.025, bh + 0.036, 0.446 * z]], 0);
      const shell: Surface = (u, v) => { const q = G(u, v); q.x += 0.016 * 4 * v * (1 - v) * Math.sin(Math.PI * u); return q; }; k.sheet(shell, 18, 10, -0.004 * z, p.trim);
      const c = shell(0.28, 0.5); k.rod([-0.002, bh + 0.045, 0.238 * z], [c.x - 0.009, c.y, c.z], 0.0075, BLACK, 0.0075, 10); for (const u of [0.2, 0.36]) { const q = shell(u, 0.5); k.rod([q.x - 0.002, q.y, q.z], [q.x + 0.005, q.y, q.z], 0.006, M.dark, 0.0055, 10); }
      if (parts.guards === 1) k.pipe([[0.022, bh + 0.0, 0.14 * z], [0.075, bh + 0.02, 0.24 * z], [0.082, bh + 0.022, 0.36 * z], [0.016, bh + 0.035, 0.455 * z], [-0.06, bh + 0.045, 0.428 * z]], 0.0085, M.alloy, { seg: 26, ring: 9, flat: 0.6 });
    }
    if (parts.street) return;
    signal(k, [off + 0.02, head + 0.085, 0.12 * z], [off + 0.032, head + 0.085, 0.178 * z], 1);
    // Big square mirrors on cranked stalks
    k.rod([-0.03, bh + 0.055, 0.252 * z], [-0.03, bh + 0.084, 0.252 * z], 0.009, BLACK, 0.007); k.in([-0.03, bh + 0.08, 0.252 * z], [0, 0, -s.spec.rake], () => {
      k.pipe([[0, 0, 0], [0.012, 0.05, 0.012 * z], [0.022, 0.085, 0.06 * z], [0.012, 0.135, 0.098 * z]], 0.0062, BLACK, { seg: 18, ring: 9 }); k.ball([0.012, 0.137, 0.099 * z], 0.012, BLACK, [1, 1, 1], 12);
      k.in([0.0, 0.175, 0.112 * z], [0, 0.12 * z, 0.06], () => { const q = (x: number, w: number, h: number) => ({ at: [x, 0, 0] as P3, w, h, n: 5 }); k.loft([q(-0.011, 0.058, 0.048), q(-0.004, 0.061, 0.051), q(0.012, 0.057, 0.047), q(0.024, 0.038, 0.03)], BLACK, { sub: 4, ring: 32 }); k.loft([q(-0.0135, 0.054, 0.044), q(-0.0105, 0.054, 0.044)], M.chrome, { sub: 1, ring: 32 }); });
    });
  });
  k.rod([0.004, bh + 0.052, 0.2], [-0.014, bh + 0.086, 0.206], 0.017, BLACK, 0.018, 18); k.rod([-0.014, bh + 0.086, 0.206], [-0.017, bh + 0.092, 0.207], 0.0195, BLACK, 0.0195, 18); // brake fluid
  // Digital dash on its bracket
  k.in([0.075, head + 0.245, 0], [0, 0, 0.35], () => { k.box([0, 0, 0], [0.034, 0.066, 0.125], BLACK, 0.012); k.box([-0.0165, 0.006, 0], [0.004, 0.04, 0.092], fin(0x6f8474, 0.12), 0); for (const z of SIDES) k.box([-0.018, -0.022, 0.028 * z], [0.004, 0.008, 0.018], M.dark, 0.001); for (const [z, c] of [[-0.052, 0x2f9e4a], [0.052, 0x2a62c8]]) k.box([-0.018, 0.012, z], [0.003, 0.007, 0.007], fin(c, 0.3), 0); if (s.q > 0.7) for (const [z, w] of [[-0.02, 0.012], [0.0, 0.012], [0.022, 0.012]]) for (const y of [-0.004, 0.006, 0.016]) k.box([-0.019, y, z], [0.001, 0.0022, w], fin(0x16201a, 0.3), 0); });
  k.rod([0.03, head + 0.18, 0.03], [0.075, head + 0.225, 0.03], 0.005, BLACK); k.rod([0.03, head + 0.18, -0.03], [0.075, head + 0.225, -0.03], 0.005, BLACK); k.rod([0.055, head + 0.187, 0.0], [0.046, head + 0.206, 0.0], 0.014, M.dark, 0.014, 14);
}
