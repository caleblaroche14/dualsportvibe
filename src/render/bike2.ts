import * as THREE from 'three';
import { bikeColours, bikeParts, type BikeParts, type BikeSetup } from '../garage/setup';
import type { BikeSpec } from '../physics/specs';
import { caliper, chain, dirtWheel, heat, METAL as M, mirror, muffler, paintOf, plateHolder, roadWheel, signal, type Paints } from './bikeParts';
import { face, fin, glass, Kit, lamp, SKIN, through, type P3, type Slice } from './kit';
import type { Pose } from './pose';

/** Where bodywork goes: a kit for each thing that moves, and one for each kind of light. */
interface Site { spec: BikeSpec; p: Paints; parts: BikeParts; frame: Kit; steer: Kit; lower: Kit; swing: Kit; frameLamp: Kit; steerLamp: Kit; brake: Kit; frameGlass: Kit; steerGlass: Kit; off: number; head: number; L: number; grips: P3[]; /** From the steering's own space to the frame's. */ out: (x: number, y: number, z?: number) => P3; q: number }

/** The realistic bikes. Everything that moves together is one mesh, so there can be far more on them for about the cost of the V1 models. */
export class BikeModel2 {
  readonly root = new THREE.Group();
  readonly grips = [new THREE.Vector3(), new THREE.Vector3()];
  private steer = new THREE.Group(); private lower = new THREE.Group(); private swing = new THREE.Group(); private front = new THREE.Group(); private rear = new THREE.Group();
  private gripNodes = [new THREE.Object3D(), new THREE.Object3D()];
  private pivot: THREE.Vector2;
  private brake = lamp(0x6a0808, 0xff1a10, 0.25);
  private own: THREE.Material[] = [this.brake];

  constructor(private spec: BikeSpec, setup: BikeSetup, q = 1) {
    const c = bikeColours(spec, setup), parts = bikeParts(setup), p = paintOf(c), road = spec.style === 'road', f = new THREE.Group(), tilt = new THREE.Group(), sr = Math.sin(spec.rake), cr = Math.cos(spec.rake), off = spec.front.radius * sr - spec.trail * cr;
    this.pivot = new THREE.Vector2(0.6, 0.41); f.position.set(-spec.com[0], -spec.com[1], 0); this.root.add(f);
    tilt.position.set(spec.wheelbase - cr * off, spec.front.radius - sr * off, 0); tilt.rotation.z = spec.rake; f.add(tilt); tilt.add(this.steer); this.steer.add(this.lower); f.add(this.swing, this.rear); this.swing.position.set(this.pivot.x, this.pivot.y, 0);
    // Mud: most of it low down and behind the wheels.
    const much = [0, 0.42, 0.95][parts.dirt], kit = (low: number, span: number) => { const k = new Kit(q); if (much) k.dirt = (v) => much * (1 - THREE.MathUtils.smoothstep(v.y, low, low + span) * 0.9); return k; };
    const L = Math.hypot(this.pivot.x, this.pivot.y - spec.rear.radius), grips: P3[] = [[0, 0, 0], [0, 0, 0]], out = (x: number, y: number, z = 0): P3 => [tilt.position.x + cr * x - sr * y, tilt.position.y + sr * x + cr * y, z];
    const s: Site = { spec, p, parts, frame: kit(0.25, 0.75), steer: kit(0.35, 0.6), lower: kit(-0.2, 0.7), swing: kit(-0.3, 0.6), frameLamp: new Kit(q), steerLamp: new Kit(q), brake: new Kit(q), frameGlass: new Kit(q), steerGlass: new Kit(q), off, head: road ? 0.52 : 0.7, L, grips, out, q };
    if (road) roadBike(s); else dirtBike(s);
    grips.forEach((g, i) => { this.gripNodes[i].position.set(...g); this.steer.add(this.gripNodes[i]); });
    const white = lamp(0xffffff, spec.style === 'road' ? 0xe4eeff : 0xfff0cf, 1.6), shield = glass(road ? 0x10151c : 0x39424c, road ? 0.55 : 0.32); this.own.push(white, shield);
    const add = (g: THREE.Group, k: Kit, m?: THREE.Material) => { const x = k.mesh(); if (!x.geometry.index!.count) { x.geometry.dispose(); return; } if (m) x.material = m as THREE.MeshStandardMaterial; if (m === shield) x.castShadow = false; g.add(x); };
    add(f, s.frame); add(this.steer, s.steer); add(this.lower, s.lower); add(this.swing, s.swing); add(f, s.frameLamp, white); add(this.steer, s.steerLamp, white); add(f, s.brake, this.brake); add(f, s.frameGlass, shield); add(this.steer, s.steerGlass, shield);
    const wheel = (g: THREE.Group, isFront: boolean) => { const k = new Kit(q); if (much) k.dirt = () => much * 0.85; (road ? roadWheel : dirtWheel)(k, isFront ? spec.front : spec.rear, p, isFront, parts.tyres); add(g, k); };
    wheel(this.front, true); wheel(this.rear, false); this.front.position.set(off, 0, 0); this.lower.add(this.front);
  }
  update(p: Pose, braking: boolean) {
    const s = this.spec; this.root.position.copy(p.pos); this.root.quaternion.copy(p.quat);
    this.steer.rotation.y = -p.steer; this.lower.position.y = p.frontX - s.front.sag; this.front.rotation.z = -p.frontSpin;
    const y = s.rear.radius + p.rearX - s.rear.sag; this.rear.position.set(0, y, 0); this.rear.rotation.z = -p.rearSpin; this.swing.rotation.z = Math.atan2(this.pivot.y - y, this.pivot.x);
    this.brake.emissiveIntensity = braking ? 3.4 : 0.3;
    this.root.updateMatrixWorld(true); this.gripNodes.forEach((n, i) => this.root.worldToLocal(n.getWorldPosition(this.grips[i])));
  }
  dispose() { this.root.removeFromParent(); this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); for (const m of this.own) m.dispose(); }
}

const SIDES = [-1, 1] as const;
const squarer = (n: number, s: Slice[]) => s.map((q) => ({ ...q, n }));
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ dual sport
function dirtBike(s: Site) {
  const { spec, p, parts, frame: k, swing, brake, out } = s, y = spec.seatHeight - 0.9, crf = spec.id === 'crf300l', top = spec.seatHeight;
  const neck = out(0, 0.78), a: P3 = [neck[0], neck[1], 0];
  // ---- frame
  k.rod(out(0, 0.7), out(0, 0.87), 0.03, p.frame);
  for (const z of SIDES) {
    k.pipe([[a[0], a[1], 0.022 * z], [0.9, 0.86 + y * 0.6, 0.075 * z], [0.68, 0.75 + y * 0.4, 0.102 * z], [0.6, 0.6, 0.108 * z], [0.585, 0.4, 0.1 * z]], [0.017, 0.019, 0.018], p.frame, { seg: 26 });
    k.pipe([[a[0] + 0.02, a[1] - 0.07, 0.015 * z], [1.03, 0.66, 0.045 * z], [0.98, 0.42, 0.07 * z], [0.88, 0.3, 0.082 * z], [0.7, 0.285, 0.09 * z], [0.585, 0.36, 0.1 * z]], 0.0145, p.frame, { seg: 30 });
    k.pipe([[0.66, 0.75 + y * 0.4, 0.1 * z], [0.3, top - 0.09, 0.09 * z], [-0.2, top - 0.055, 0.07 * z]], 0.011, p.frame, { seg: 12 });
    k.pipe([[0.6, 0.52, 0.106 * z], [0.36, 0.64 + y * 0.6, 0.1 * z], [0.06, top - 0.09, 0.082 * z]], 0.0105, p.frame, { seg: 12 });
    k.plate([[0.54, 0.31], [0.64, 0.31], [0.655, 0.44], [0.62, 0.53], [0.565, 0.53], [0.55, 0.43]], 0.103 * z, 0.012, p.frame, [[0.6, 0.41, 0.016]], 0.003); // swingarm pivot
    k.turned([[0.001, 0.119 * z], [0.017, 0.119 * z], [0.019, 0.108 * z]], [0.6, 0.41, 0], M.bolt, 14);
    // foot pegs with teeth, on a folding bracket
    k.box([0.6, 0.348, 0.13 * z], [0.04, 0.045, 0.03], M.dark, 0.006); k.box([0.6, 0.362, 0.21 * z], [0.052, 0.014, 0.115], M.steel, 0.004);
    if (s.q > 0.7) for (let i = 0; i < 6; i++) for (const e of [-0.021, 0.021]) k.box([0.6 + e, 0.373, (0.165 + i * 0.018) * z], [0.007, 0.012, 0.007], M.steel, 0);
  }
  k.pipe([[0.6, 0.335, 0.125], [0.68, 0.33, 0.155], [0.75, 0.352, 0.165]], 0.0065, M.steel, { seg: 10 }); k.box([0.762, 0.357, 0.168], [0.036, 0.011, 0.04], M.steel, 0.003); // brake pedal
  k.pipe([[0.66, 0.385, -0.125], [0.73, 0.378, -0.15], [0.775, 0.392, -0.155]], 0.006, M.steel, { seg: 10 }); k.rod([0.778, 0.393, -0.15], [0.778, 0.393, -0.195], 0.0085, M.rubber); // shifter
  k.pipe([[0.56, 0.31, -0.12], [0.46, 0.3, -0.15], [0.29, 0.315, -0.155]], 0.0095, M.dark, { seg: 8 }); k.box([0.275, 0.317, -0.156], [0.05, 0.012, 0.035], M.dark, 0.004); // side stand
  // ---- engine
  k.loft([{ at: [0.58, 0.42, 0], w: 0.07, h: 0.075, n: 4 }, { at: [0.64, 0.42, 0], w: 0.088, h: 0.1, n: 4 }, { at: [0.76, 0.415, 0], w: 0.09, h: 0.098, n: 4 }, { at: [0.88, 0.41, 0], w: 0.082, h: 0.09, n: 4 }, { at: [0.95, 0.4, 0], w: 0.06, h: 0.06, n: 3 }], M.cases, { sub: 4 });
  k.turned([[0.112, 0.07], [0.112, 0.1], [0.104, 0.118], [0.085, 0.126], [0.001, 0.128]], [0.7, 0.435, 0], M.cases, 40); k.turned([[0.076, 0.122], [0.074, 0.137], [0.066, 0.142], [0.001, 0.143]], [0.7, 0.435, 0], M.dark, 36); k.bolts(0.7, 0.435, 0.12, 0.1, 9, M.bolt); k.bolts(0.7, 0.435, 0.143, 0.06, 5, M.bolt, 0.005);
  k.turned([[0.06, 0.07], [0.058, 0.112], [0.05, 0.118], [0.001, 0.119]], [0.865, 0.39, 0], M.cases, 26); // water pump
  k.turned([[0.092, -0.07], [0.09, -0.108], [0.076, -0.122], [0.001, -0.124]], [0.85, 0.415, 0], M.cases, 36); k.bolts(0.85, 0.415, -0.114, 0.082, 7, M.bolt); k.turned([[0.022, -0.12], [0.02, -0.13], [0.001, -0.13]], [0.85, 0.415, 0], M.dark, 16);
  k.panel([[0.56, 0.485, -0.105], [0.66, 0.5, -0.11], [0.735, 0.47, -0.108]], [[0.56, 0.345, -0.105], [0.65, 0.345, -0.11], [0.73, 0.37, -0.108]], 0.012, M.black, { t: 0.01, nu: 8, nv: 5 }); // front sprocket cover
  k.in([0.86, 0.5, 0], [0, 0, -0.16], () => {
    k.box([0, 0.075, 0], [0.128, 0.16, 0.128], M.cases, 0.014); for (let i = 0; i < 6; i++) k.box([0, 0.03 + i * 0.021, 0], [0.152, 0.0065, 0.15], M.cases, 0.003);
    k.box([0, 0.185, 0], [0.15, 0.075, 0.142], M.alloy, 0.016); k.loft([{ at: [-0.076, 0.25, 0], w: 0.05, h: 0.022, n: 4 }, { at: [-0.045, 0.252, 0], w: 0.068, h: 0.034, n: 4 }, { at: [0.045, 0.252, 0], w: 0.068, h: 0.034, n: 4 }, { at: [0.076, 0.25, 0], w: 0.05, h: 0.022, n: 4 }], crf ? fin(0x8a1015, 0.4, 0.4) : M.dark, { sub: 3, ring: 22 });
    for (const x of [-0.05, 0.05]) for (const z of SIDES) k.geo(new THREE.CylinderGeometry(0.0065, 0.0065, 0.012, 6), M.bolt, [x, 0.284, 0.05 * z]);
    k.pipe([[0, 0.25, 0.07], [0.02, 0.26, 0.105], [-0.04, 0.31, 0.1], [-0.12, 0.33, 0.05]], 0.0055, M.hose, { seg: 14, ring: 7 }); // plug lead
    k.pipe([[0.06, 0.19, -0.074], [0.075, 0.1, -0.088], [0.03, 0.0, -0.1]], 0.0045, M.steel, { seg: 10, ring: 7 }); // oil line
  });
  // ---- breathing: throttle body, boot, air box, tidy hoses
  k.pipe([[0.8, 0.7 + y * 0.3, 0], [0.71, 0.705 + y * 0.3, 0], [0.6, 0.7 + y * 0.3, 0]], [0.026, 0.031, 0.038], M.rubber, { seg: 10, ring: 14 }); k.box([0.74, 0.705 + y * 0.3, 0], [0.055, 0.075, 0.085], M.alloy, 0.012); k.box([0.4, 0.72 + y, 0], [0.26, 0.2, 0.15], M.black, 0.03); k.box([0.6, 0.6, -0.05], [0.09, 0.09, 0.07], M.black, 0.012);
  for (const z of SIDES) k.pipe([[0.985, 0.64 + y, 0.09 * z], [0.95, 0.57, 0.1 * z], [0.88, 0.5, 0.098 * z]], 0.0125, M.hose, { seg: 12, ring: 9 });
  k.pipe([[0.86, 0.75, 0.05], [0.93, 0.8, 0.075], [0.985, 0.84 + y, 0.09]], 0.012, M.hose, { seg: 10, ring: 9 });
  // ---- radiators
  for (const z of SIDES) { k.box([1.0, 0.75 + y, 0.108 * z], [0.032, 0.235, 0.098], M.dark, 0.005); for (let i = 0; i < (s.q > 0.7 ? 15 : 5); i++) k.box([1.018, 0.75 + y - 0.1 + (i * 0.2) / (s.q > 0.7 ? 14 : 4), 0.108 * z], [0.003, 0.004, 0.09], M.alloy, 0); k.box([1.0, 0.872 + y, 0.108 * z], [0.038, 0.02, 0.1], M.alloy, 0.005); k.box([1.0, 0.63 + y, 0.108 * z], [0.038, 0.02, 0.1], M.alloy, 0.005); }
  // ---- exhaust
  k.pipe([[0.95, 0.715, 0.02], [1.02, 0.7, 0.045], [1.045, 0.6, 0.075], [1.0, 0.5, 0.108], [0.88, 0.49, 0.148], [0.72, 0.58, 0.15], [0.56, 0.66, 0.142], [0.38, 0.715, 0.146]], [0.019, 0.019, 0.02, 0.021, 0.024], heat(M.steel), { seg: 52, ring: 14 });
  k.panel([[0.86, 0.555, 0.17], [0.7, 0.635, 0.174], [0.52, 0.71, 0.168]], [[0.86, 0.485, 0.17], [0.7, 0.56, 0.174], [0.52, 0.64, 0.168]], 0.008, parts.exhaust === 2 ? M.carbon : M.black, { t: 0.003, nu: 12, nv: 5 }); // heat shield
  const can: [P3, P3] = [[0.38, 0.715, 0.15], [-0.13, 0.84 + y * 0.8, 0.166]]; muffler(k, ...can, parts.exhaust === 3 ? 0.056 : 0.053, parts.exhaust, false);
  if (parts.exhaust === 4) { k.pipe([[0.72, 0.56, 0.14], [0.6, 0.6, 0.03], [0.5, 0.67, -0.11], [0.38, 0.715, -0.146]], 0.021, heat(M.steel), { seg: 20, ring: 12 }); muffler(k, [can[0][0], can[0][1], -can[0][2]], [can[1][0], can[1][1], -can[1][2]], 0.053, 4, false); }
  // ---- rear shock
  k.rod([0.5, 0.82 + y * 0.4, 0], [0.492, 0.7, 0], 0.022, M.gold, 0.022, 16); k.rod([0.49, 0.68, 0], [0.465, 0.45, 0], 0.0095, M.chrome); k.spring([0.496, 0.755, 0], [0.468, 0.49, 0], 0.037, 0.0062, 8, crf ? p.main : fin(0xe4e1d8, 0.35)); k.turned([[0.001, -0.03], [0.024, -0.03], [0.026, 0], [0.024, 0.03], [0.001, 0.03]], [0.545, 0.73, 0.02], M.gold, 18); k.box([0.465, 0.445, 0], [0.05, 0.04, 0.05], M.alloy, 0.01);
  // ---- skid plate
  const under = through([[1.035, 0.47, 0], [0.99, 0.35, 0], [0.9, 0.268, 0], [0.75, 0.258, 0], [0.57, 0.292, 0]]); k.sheet((u, v) => { const c = under(u), w = 2 * v - 1; return V(c.x - Math.abs(w) ** 3 * 0.02 * (1 - u), c.y + Math.abs(w) ** 4 * 0.05, w * (0.075 + 0.045 * Math.sin(Math.PI * Math.min(1, u + 0.2)))); }, 22, 10, 0.004, M.alloy);
  // ---- tank and seat
  k.loft([{ at: [0.5, 0.855 + y, 0], w: 0.06, h: 0.03 }, { at: [0.6, 0.885 + y, 0], w: 0.092, h: 0.055, dn: 0.05 }, { at: [0.74, 0.92 + y, 0], w: 0.126, h: 0.086, dn: 0.08 }, { at: [0.88, 0.945 + y, 0], w: 0.142, h: 0.096, dn: 0.11 }, { at: [0.98, 0.94 + y, 0], w: 0.122, h: 0.088, dn: 0.09 }, { at: [1.05, 0.915 + y, 0], w: 0.06, h: 0.055 }], p.main, { sub: 7, ring: 32 });
  k.geo(new THREE.CylinderGeometry(0.031, 0.034, 0.024, 18), M.black, [0.87, 1.043 + y, 0], [0, 0, -0.06]); k.geo(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12), M.steel, [0.87, 1.057 + y, 0], [0, 0, -0.06]); k.pipe([[0.87, 1.06 + y, 0], [0.92, 1.1 + y, 0.01], [0.99, 1.09 + y, 0.005], [1.02, 1.03 + y, 0]], 0.0035, M.hose, { seg: 12, ring: 6 });
  k.loft(squarer(3, [{ at: [-0.2, 0.912 + y, 0], w: 0.055, h: 0.014, dn: 0.02 }, { at: [-0.1, 0.898 + y, 0], w: 0.088, h: 0.026, dn: 0.03 }, { at: [0.15, 0.882 + y, 0], w: 0.104, h: 0.034, dn: 0.034 }, { at: [0.4, 0.878 + y, 0], w: 0.092, h: 0.034, dn: 0.036 }, { at: [0.58, 0.905 + y, 0], w: 0.075, h: 0.036, dn: 0.034 }, { at: [0.72, 0.96 + y, 0], w: 0.055, h: 0.03, dn: 0.02 }, { at: [0.765, 0.985 + y, 0], w: 0.028, h: 0.012 }]), p.seat, { sub: 6, ring: 26 });
  if (s.q > 0.7) for (let i = 0; i < 7; i++) { const x = 0.02 + i * 0.075, yy = 0.9155 + y + (i > 4 ? (i - 4) * 0.004 : 0); k.pipe([[x, yy - 0.004, -0.07], [x + 0.012, yy + 0.0015, 0], [x, yy - 0.004, 0.07]], 0.0024, p.seat, { seg: 6, ring: 5 }); }
  k.box([0.07, 0.914 + y, 0], [0.022, 0.012, 0.215], M.black, 0.004); // strap
  // ---- shrouds and side panels, with graphics
  for (const z of SIDES) {
    const S = face([[0.7, 0.95 + y, 0.128 * z], [0.88, 1.0 + y, 0.156 * z], [1.05, 0.985 + y, 0.182 * z], [1.18, 0.9 + y, 0.196 * z]], [[0.72, 0.84 + y, 0.126 * z], [0.84, 0.72 + y, 0.146 * z], [0.965, 0.6 + y, 0.158 * z], [1.115, 0.72 + y, 0.186 * z]], 0.02);
    k.sheet(S, 30, 14, z * 0.0035, p.plastic); k.decal(S, (u, v) => [0.18 + u * 0.8, 0.52 + 0.3 * u + v * (0.3 - 0.16 * u)], p.accent); k.decal(S, (u, v) => [0.3 + u * 0.62, 0.2 + 0.42 * u + v * (0.14 - 0.04 * u)], p.trim); for (let i = 0; i < 3; i++) k.decal(S, (u, v) => [0.34 + i * 0.1 + u * 0.05 + v * 0.03, 0.08 + i * 0.05 + v * 0.1], M.black);
    const P = face([[0.0, 0.875 + y, 0.1 * z], [0.3, 0.852 + y, 0.12 * z], [0.53, 0.86 + y, 0.112 * z]], [[0.1, 0.775 + y, 0.108 * z], [0.36, 0.605 + y, 0.128 * z], [0.53, 0.63 + y, 0.118 * z]], 0.014);
    k.sheet(P, 20, 10, z * 0.0035, p.trim); k.decal(P, (u, v) => [0.2 + u * 0.7, 0.5 - 0.3 * u + v * (0.3 + 0.32 * u)], p.accent); k.decal(P, (u, v) => [0.28 + u * 0.6, 0.38 - 0.28 * u + v * 0.07], p.main);
    k.rod([0.33, 0.79 + y, 0.13 * z], [0.33, 0.79 + y, 0.139 * z], 0.008, M.bolt); k.rod([0.96, 0.9 + y, 0.18 * z], [0.96, 0.9 + y, 0.19 * z], 0.008, M.bolt);
  }
  // ---- tail
  const back = through([[0.14, 0.848 + y, 0], [-0.12, 0.876 + y, 0], [-0.36, 0.905 + y, 0], [-0.6, 0.955 + y, 0]]); k.sheet((u, v) => { const c = back(u), w = 2 * v - 1, half = 0.095 - 0.05 * u ** 2.2; return V(c.x, c.y - (0.062 - 0.03 * u) * Math.abs(w) ** 2.6 + 0.005 * Math.max(0, 1 - Math.abs(w) * 3.5), w * half); }, 20, 12, 0.004, p.plastic);
  k.loft([{ at: [-0.52, 0.915 + y, 0], w: 0.036, h: 0.012, dn: 0.026 }, { at: [-0.42, 0.898 + y, 0], w: 0.05, h: 0.012, dn: 0.03 }, { at: [-0.3, 0.88 + y, 0], w: 0.05, h: 0.012, dn: 0.02 }], M.black, { sub: 3 }); brake.box([-0.527, 0.907 + y, 0], [0.018, 0.034, 0.075], fin(0xffffff, 0.3), 0.006);
  if (!parts.street) { plateHolder(k, [-0.44, 0.88 + y, 0], [-0.6, 0.7 + y, 0]); for (const z of SIDES) signal(k, [-0.43, 0.875 + y, 0.045 * z], [-0.45, 0.865 + y, 0.13 * z], -1); }
  luggage(s, y);
  // ---- swingarm
  for (const z of SIDES) { swing.loft([{ at: [-s.L - 0.045, 0, 0.112 * z], w: 0.013, h: 0.026, n: 5 }, { at: [-s.L + 0.06, 0, 0.112 * z], w: 0.0135, h: 0.027, n: 5 }, { at: [-0.22, 0, 0.104 * z], w: 0.014, h: 0.033, n: 5 }, { at: [0.02, 0, 0.086 * z], w: 0.017, h: 0.036, n: 5 }], M.alloy, { sub: 5, ring: 18 }); swing.box([-s.L, 0, 0.128 * z], [0.05, 0.034, 0.008], M.dark, 0.003); swing.geo(new THREE.CylinderGeometry(0.016, 0.016, 0.014, 6).rotateX(Math.PI / 2), M.bolt, [-s.L, 0, 0.136 * z]); swing.rod([-s.L - 0.08, 0, 0.112 * z], [-s.L - 0.04, 0, 0.112 * z], 0.0045, M.bolt); }
  swing.loft([{ at: [-0.215, 0, 0], w: 0.095, h: 0.026, n: 4 }, { at: [-0.13, 0, 0], w: 0.095, h: 0.034, n: 4 }], M.alloy, { sub: 2 }); chain(swing, s.L, -0.075, 0.034, 0.104);
  swing.box([-0.06, 0.039, -0.078], [0.14, 0.009, 0.034], M.black, 0.003); swing.panel([[-s.L + 0.19, -0.05, -0.095], [-s.L + 0.09, -0.06, -0.095]], [[-s.L + 0.19, -0.125, -0.095], [-s.L + 0.09, -0.125, -0.095]], 0, M.black, { t: -0.04, nu: 4, nv: 3 });
  swing.sheet((u, v) => V(-0.12 - u * 0.36, 0.062 + 0.02 * u - Math.abs(2 * v - 1) ** 3 * 0.02, -0.075 + (2 * v - 1) * 0.02), 10, 5, 0.003, M.black); caliper(swing, [-s.L + 0.105, 0.045, 0.072], 0.3, M.dark); swing.pipe([[-s.L + 0.13, 0.07, 0.085], [-s.L + 0.3, 0.045, 0.118], [-0.06, 0.05, 0.11]], 0.0035, M.hose, { seg: 12, ring: 6 });
  dirtFront(s, crf);
}

function dirtFront(s: Site, crf: boolean) {
  const { p, parts, steer: k, lower, steerLamp: white, steerGlass, off, head, spec } = s, bh = head + 0.29, tube = crf ? M.gold : fin(0xb9bbbf, 0.24, 0.95);
  for (const z of SIDES) {
    const Z = 0.1 * z;
    k.rod([off, 0.3, Z], [off, head + 0.2, Z], 0.0225, tube, 0.0225, 20); k.rod([off, head + 0.2, Z], [off, head + 0.212, Z], 0.02, M.dark); k.rod([off, 0.3, Z], [off, 0.33, Z], 0.027, M.dark, 0.027, 18);
    lower.rod([off, 0.02, Z], [off, 0.32, Z], 0.0275, crf ? M.dark : M.dark, 0.0275, 20); lower.rod([off, 0.31, Z], [off, 0.345, Z], 0.03, M.black, 0.028, 18); lower.loft([{ at: [off - 0.034, 0, Z], w: 0.018, h: 0.03, n: 3 }, { at: [off, 0.002, Z], w: 0.02, h: 0.042, n: 3 }, { at: [off + 0.03, 0, Z], w: 0.018, h: 0.028, n: 3 }], M.alloy, { sub: 4, ring: 16 }); lower.bolts(off, 0, 0.122 * z, 0.0, 1, M.bolt, 0.011);
    lower.sheet((u, v) => { const a = (v - 0.5) * 3.4, r = 0.037; return V(off + 0.004 + Math.cos(a) * r, 0.045 + u * 0.265, Z + Math.sin(a) * r); }, 6, 12, 0.003, p.trim); // fork guard
    for (const y of [head, head + 0.17]) { k.turned([[0.022, -0.017], [0.034, -0.017], [0.034, 0.017], [0.022, 0.017]], [0, 0, 0], M.dark, 4); k.geo(new THREE.CylinderGeometry(0.034, 0.034, 0.036, s.q > 0.7 ? 22 : 12), M.alloy, [off, y, Z]); k.rod([off - 0.036, y, Z - 0.012], [off - 0.036, y, Z + 0.012], 0.005, M.bolt); }
  }
  for (const y of [head, head + 0.17]) { k.loft([{ at: [-0.03, y, 0], w: 0.05, h: 0.016, n: 4 }, { at: [0.02, y, 0], w: 0.085, h: 0.017, n: 4 }, { at: [off + 0.02, y, 0], w: 0.08, h: 0.016, n: 4 }], M.alloy, { sub: 3, ring: 18 }); } k.geo(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 6), M.bolt, [0, head + 0.195, 0]);
  // ---- bars
  k.pipe([[-0.062, bh + 0.045, -0.41], [-0.03, bh + 0.05, -0.26], [0.0, bh + 0.035, -0.18], [0.028, bh - 0.045, -0.085], [0.03, bh - 0.055, 0], [0.028, bh - 0.045, 0.085], [0.0, bh + 0.035, 0.18], [-0.03, bh + 0.05, 0.26], [-0.062, bh + 0.045, 0.41]], 0.0115, crf ? M.dark : M.black, { seg: 56, ring: 12 });
  k.rod([0.0, bh + 0.032, -0.17], [0.0, bh + 0.032, 0.17], 0.0065, M.dark); k.loft([{ at: [-0.024, bh + 0.036, 0], w: 0.085, h: 0.018, n: 4 }, { at: [0.0, bh + 0.036, 0], w: 0.09, h: 0.024, n: 4 }, { at: [0.024, bh + 0.036, 0], w: 0.085, h: 0.018, n: 4 }], p.accent, { sub: 3, ring: 20 });
  for (const z of SIDES) k.box([0.03, bh - 0.066, 0.05 * z], [0.042, 0.05, 0.034], M.alloy, 0.008);
  SIDES.forEach((z, i) => {
    s.grips[i] = [-0.05, bh + 0.05, 0.35 * z];
    k.rod([-0.041, bh + 0.049, 0.292 * z], [-0.063, bh + 0.045, 0.415 * z], 0.0165, M.rubber, 0.0165, 16); k.rod([-0.04, bh + 0.049, 0.286 * z], [-0.042, bh + 0.049, 0.293 * z], 0.026, M.rubber, 0.026, 18); if (s.q > 0.7) for (let r = 0; r < 9; r++) { const t = 0.12 + r * 0.095, c: P3 = [-0.041 - 0.022 * t, bh + 0.049 - 0.004 * t, (0.292 + 0.123 * t) * z]; k.rod([c[0], c[1], c[2] - 0.0025], [c[0], c[1], c[2] + 0.0025], 0.0182, M.rubber, 0.0182, 14); }
    k.box([-0.02, bh + 0.049, 0.262 * z], [0.03, 0.034, 0.03], M.black, 0.007); k.pipe([[0.0, bh + 0.046, 0.262 * z], [0.022, bh + 0.036, 0.3 * z], [0.014, bh + 0.03, 0.36 * z], [0.0, bh + 0.027, 0.415 * z]], [0.0065, 0.006, 0.005], M.alloy, { seg: 16, ring: 8, flat: 0.7 }); k.ball([0.0, bh + 0.027, 0.417 * z], 0.0075, M.alloy, [1, 1, 1], 8);
    k.box([-0.036, bh + 0.052, 0.232 * z], [0.04, 0.038, 0.032], M.black, 0.009); k.rod([-0.058, bh + 0.055, 0.232 * z], [-0.062, bh + 0.055, 0.232 * z], 0.006, z > 0 ? fin(0xc62a1c, 0.4) : fin(0xd9b21a, 0.4)); // switches
    k.pipe([[0.012, bh + 0.045, 0.25 * z], [0.075, bh + 0.02, 0.16 * z], [0.085, head + 0.12, 0.09 * z], [0.04, head - 0.05, 0.1 * z]], 0.0042, M.hose, { seg: 20, ring: 6 });
    if (parts.guards < 2) {
      const wrap = parts.guards === 1;
      k.panel([[0.062, bh + 0.05, 0.225 * z], [0.056, bh + 0.094, 0.265 * z], [0.066, bh + 0.108, 0.335 * z], [0.044, bh + 0.09, 0.405 * z], [0.022, bh + 0.045, 0.442 * z]], [[0.064, bh + 0.035, 0.225 * z], [0.078, bh - 0.008, 0.265 * z], [0.092, bh - 0.03, 0.335 * z], [0.06, bh - 0.004, 0.405 * z], [0.024, bh + 0.035, 0.442 * z]], 0, wrap ? p.main : p.trim, { t: -0.0045, nu: 24, nv: 10 });
      k.panel([[0.052, bh + 0.06, 0.262 * z], [0.079, bh + 0.055, 0.33 * z], [0.046, bh + 0.055, 0.405 * z]], [[0.06, bh + 0.02, 0.262 * z], [0.088, bh + 0.01, 0.33 * z], [0.05, bh + 0.02, 0.405 * z]], 0, p.accent, { t: -0.004, nu: 10, nv: 3 });
      if (wrap) k.pipe([[0.022, bh + 0.0, 0.14 * z], [0.075, bh + 0.02, 0.24 * z], [0.074, bh + 0.022, 0.38 * z], [0.01, bh + 0.035, 0.452 * z], [-0.06, bh + 0.045, 0.428 * z]], 0.0085, M.alloy, { seg: 26, ring: 9, flat: 0.6 }); else k.rod([0.0, bh + 0.045, 0.245 * z], [0.06, bh + 0.045, 0.255 * z], 0.006, M.black);
    }
    if (!parts.street) { mirror(k, [-0.02, bh + 0.065, 0.25 * z], [-0.02, bh + 0.235, 0.36 * z], z); signal(k, [off + 0.03, head + 0.1, 0.1 * z], [off + 0.04, head + 0.1, 0.2 * z], 1); }
  });
  k.rod([0.005, bh + 0.08, 0.2], [-0.012, bh + 0.045, 0.21], 0.015, M.black, 0.015); // brake fluid
  k.box([0.055, head + 0.235, 0], [0.03, 0.07, 0.115], M.black, 0.01, [0, 0, 0.35]); k.box([0.038, head + 0.242, 0], [0.004, 0.05, 0.09], fin(0x5e7466, 0.15), 0, [0, 0, 0.35]); // instruments
  // ---- face
  const y = head;
  if (parts.light === 2) {
    k.in([off + 0.075, y + 0.09, 0], [0, 0, -spec.rake + 0.05], () => { k.geo(new THREE.SphereGeometry(0.083, k.k(26, 12), k.k(16, 8), 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(Math.PI / 2).scale(1.05, 1, 1), M.gloss, [0, 0, 0]); k.geo(new THREE.TorusGeometry(0.083, 0.0065, k.k(8, 5), k.k(32, 14)).rotateY(Math.PI / 2), M.chrome); });
    white.in([off + 0.078, y + 0.09, 0], [0, 0, -spec.rake + 0.05], () => white.ball([0, 0, 0], 0.078, fin(0xffffff, 0.2), [0.28, 1, 1], 24)); for (const z of SIDES) k.pipe([[off, y + 0.06, 0.075 * z], [off + 0.05, y + 0.085, 0.092 * z], [off + 0.07, y + 0.09, 0.084 * z]], 0.006, M.dark, { seg: 6, ring: 7 });
  } else {
    // A number-plate mask, or a tall rally one with the lamps stacked.
    const tall = parts.light === 3 ? 0.17 : 0, line = through([[off + 0.05, y - 0.075, 0], [off + 0.135, y - 0.02, 0], [off + 0.15, y + 0.09, 0], [off + 0.105 - tall * 0.12, y + 0.21 + tall, 0], [off + 0.05 - tall * 0.35, y + 0.285 + tall, 0]]);
    k.sheet((u, v) => { const c = line(u), w = 2 * v - 1, half = 0.05 + 0.062 * Math.sin(Math.PI * Math.min(1, 0.22 + u * 0.7)); return V(c.x - Math.abs(w) ** 2.2 * 0.055, c.y, w * half); }, 24, 14, -0.004, (u) => (u > 0.62 ? p.accent : p.trim));
    const spot = (cy: number, r: number, wide = 1.25) => { k.in([off + 0.158 - Math.abs(cy - (y + 0.08)) * 0.1, cy, 0], [0, 0, -spec.rake + 0.12], () => { k.geo(new THREE.TorusGeometry(r, 0.006, k.k(8, 5), k.k(30, 14)).rotateY(Math.PI / 2).scale(1, 1, wide), M.black, [0.01, 0, 0]); k.ball([0, 0, 0], r, M.gloss, [0.25, 1, wide]); }); white.in([off + 0.158 - Math.abs(cy - (y + 0.08)) * 0.1, cy, 0], [0, 0, -spec.rake + 0.12], () => white.ball([0.006, 0, 0], r * 0.9, fin(0xffffff, 0.2), [0.24, 1, wide], 22)); };
    if (parts.light === 0) spot(y + 0.055, 0.046); if (parts.light === 3) { spot(y + 0.03, 0.044, 1.1); spot(y + 0.145, 0.044, 1.1); }
    if (parts.light === 1) { k.box([off + 0.15, y + 0.05, 0], [0.024, 0.085, 0.135], M.gloss, 0.008, [0, 0, 0.05]); for (const [dy, h, w] of [[0.022, 0.012, 0.11], [-0.022, 0.012, 0.11]]) white.box([off + 0.163, y + 0.05 + dy, 0], [0.006, h, w], fin(0xffffff, 0.2), 0.002, [0, 0, 0.05]); for (const z of SIDES) white.box([off + 0.161, y + 0.05, 0.062 * z], [0.006, 0.05, 0.006], fin(0xffffff, 0.2), 0, [0, 0, 0.05]); }
  }
  const pane = parts.screen === 1 ? 0.3 : 0.0, lift = parts.light === 3 ? 0.17 : 0; if (pane || parts.light === 3) { if (parts.screen !== 2) steerGlass.sheet((u, v) => { const w = 2 * v - 1; return V(off + 0.07 - lift * 0.3 - u * 0.09 - Math.abs(w) ** 2 * 0.07, y + 0.27 + lift + u * (pane || 0.13), w * (0.095 - 0.03 * u * u)); }, 12, 12, -0.003, fin(0xffffff, 0.05)); }
  // ---- fender, level with the ground however steep the forks are
  if (parts.fender === 0) k.in([off, 0.6, 0], [0, 0, -spec.rake], () => { const c = through([[-0.27, 0.0, 0], [-0.08, 0.052, 0], [0.12, 0.048, 0], [0.32, -0.005, 0], [0.5, -0.085, 0]]); k.sheet((u, v) => { const q = c(u), w = 2 * v - 1, half = 0.05 + 0.022 * Math.sin(Math.PI * Math.min(1, 0.15 + u * 0.72)) - 0.026 * u ** 5; return V(q.x, q.y - 0.046 * Math.abs(w) ** 2.4 * (1 - 0.35 * u) + 0.007 * Math.max(0, 1 - Math.abs(w) * 3.5), w * half); }, 26, 14, 0.0035, p.plastic); k.box([-0.02, 0.035, 0], [0.12, 0.012, 0.09], M.black, 0.003); });
  if (parts.fender === 1) hug(lower, spec, off, p.plastic, 0.3, 2.35, 0.055);
  lower.pipe([[off + 0.02, 0.34, -0.1], [off - 0.045, 0.25, -0.118], [off - 0.09, 0.12, -0.09]], 0.0038, M.hose, { seg: 12, ring: 6 }); k.pipe([[0.03, bh + 0.03, 0.2], [0.1, head + 0.14, 0.05], [0.09, head - 0.1, -0.1], [off + 0.03, 0.33, -0.115]], 0.0038, M.hose, { seg: 22, ring: 6 });
  caliper(lower, [off - 0.112, 0.045, -0.066], 0.35, M.dark); lower.box([off - 0.055, 0.03, -0.092], [0.09, 0.03, 0.01], M.alloy, 0.004); lower.sheet((u, v) => { const a = 1.9 + u * 2.2, r = 0.085 + v * 0.055; return V(off + Math.cos(a) * r, Math.sin(a) * r, -0.094); }, 14, 4, 0.003, M.black);
  lights(s, k, [off + 0.05, head - 0.04]);
}
/** Mudguard close round the tyre, moving with it. */
function hug(k: Kit, spec: BikeSpec, off: number, f: ReturnType<typeof fin>, from: number, to: number, half: number) { const R = spec.front.radius + 0.022; k.sheet((u, v) => { const a = from + u * (to - from), w = 2 * v - 1, r = R - Math.abs(w) ** 2.6 * 0.03; return V(off + Math.cos(a) * r, Math.sin(a) * r, w * half * (1 - 0.25 * Math.abs(2 * u - 1) ** 4)); }, 26, 12, -0.003, f); for (const z of SIDES) k.pipe([[off, 0.1, 0.1 * z], [off + 0.01, 0.24, 0.088 * z], [off + 0.03, R - 0.03, 0.05 * z]], 0.006, M.dark, { seg: 8, ring: 7 }); }
/** Extra lamps at the front. */
function lights(s: Site, k: Kit, [x, y]: [number, number]) {
  const w = fin(0xffffff, 0.2);
  if (s.parts.spots === 1) for (const z of SIDES) { k.rod([x - 0.04, y, 0.1 * z], [x + 0.02, y, 0.155 * z], 0.006, M.black); k.rod([x - 0.005, y, 0.165 * z], [x + 0.05, y - 0.006, 0.165 * z], 0.03, M.black, 0.036, 20); s.steerLamp.rod([x + 0.045, y - 0.006, 0.165 * z], [x + 0.054, y - 0.007, 0.165 * z], 0.031, w, 0.031, 20); }
  if (s.parts.spots === 2) { k.box([x + 0.085, y + 0.005, 0], [0.045, 0.045, 0.3], M.black, 0.006); for (let i = 0; i < 8; i++) s.steerLamp.box([x + 0.109, y + 0.005, -0.126 + i * 0.036], [0.006, 0.03, 0.028], w, 0.002); for (const z of SIDES) k.rod([x - 0.03, y, 0.1 * z], [x + 0.075, y, 0.1 * z], 0.007, M.black); }
}
function luggage(s: Site, y: number) {
  const { frame: k, parts } = s, road = s.spec.style === 'road', base = road ? 0.985 : 0.925 + y, cloth = fin(0x25272b, 0.9, 0, SKIN.cloth), strap = fin(0x3c3e43, 0.8, 0, SKIN.cloth); if (!parts.luggage) return;
  if (!road || parts.luggage === 1) for (const z of SIDES) k.pipe([[0.06, base - 0.03, 0.09 * z], [-0.12, base + 0.02, 0.095 * z], [-0.4, base + 0.025, 0.09 * z], [-0.44, base + 0.025, 0.0]], 0.0085, M.black, { seg: 20, ring: 8 }); if (!road || parts.luggage === 1) for (const x of [-0.16, -0.24, -0.32]) k.rod([x, base + 0.024, -0.09], [x, base + 0.024, 0.09], 0.006, M.black);
  if (parts.luggage === 2) { k.loft([{ at: [-0.42, base + 0.09, 0], w: 0.1, h: 0.055, n: 4 }, { at: [-0.36, base + 0.105, 0], w: 0.135, h: 0.078, n: 4 }, { at: [-0.16, base + 0.105, 0], w: 0.135, h: 0.078, n: 4 }, { at: [-0.1, base + 0.09, 0], w: 0.1, h: 0.055, n: 4 }], cloth, { sub: 5 }); for (const x of [-0.33, -0.19]) k.loft([{ at: [x - 0.012, base + 0.105, 0], w: 0.139, h: 0.082, n: 4 }, { at: [x + 0.012, base + 0.105, 0], w: 0.139, h: 0.082, n: 4 }], strap, { sub: 1 }); }
  if (parts.luggage === 3) for (const z of SIDES) { const Y = road ? 0.72 : 0.72 + y; k.loft([{ at: [-0.36, Y, 0.235 * z], w: 0.055, h: 0.11, n: 4 }, { at: [-0.3, Y, 0.245 * z], w: 0.075, h: 0.14, n: 4 }, { at: [-0.06, Y, 0.25 * z], w: 0.078, h: 0.145, n: 4 }, { at: [0.0, Y, 0.24 * z], w: 0.055, h: 0.11, n: 4 }], cloth, { sub: 5 }); for (const x of [-0.27, -0.09]) k.loft([{ at: [x - 0.012, Y, 0.248 * z], w: 0.082, h: 0.149, n: 4 }, { at: [x + 0.012, Y, 0.248 * z], w: 0.082, h: 0.149, n: 4 }], strap, { sub: 1 }); }
}

// ------------------------------------------------------------------ sport bike
function roadBike(s: Site) {
  const { p, parts, frame: k, swing, brake, frameLamp: white, frameGlass, spec } = s, [px, py] = spec.pegs ?? [0.42, 0.42];
  k.rod(s.out(0, 0.5), s.out(0, 0.68), 0.036, p.frame);
  for (const z of SIDES) {
    k.loft([{ at: [0.54, 0.38, 0.105 * z], w: 0.02, h: 0.045, n: 4 }, { at: [0.57, 0.54, 0.128 * z], w: 0.02, h: 0.06, n: 4 }, { at: [0.72, 0.68, 0.142 * z], w: 0.018, h: 0.056, n: 4 }, { at: [0.92, 0.79, 0.108 * z], w: 0.018, h: 0.052, n: 4 }, { at: [1.06, 0.85, 0.045 * z], w: 0.02, h: 0.05, n: 4 }], p.frame, { sub: 6, ring: 18 });
    k.pipe([[0.58, 0.64, 0.115 * z], [0.2, 0.76, 0.085 * z], [-0.16, 0.87, 0.05 * z]], 0.013, p.frame, { seg: 12 });
    k.plate([[px - 0.05, py - 0.04], [px + 0.09, py - 0.02], [px + 0.13, py + 0.09], [px + 0.03, py + 0.13], [px - 0.03, py + 0.06]], 0.135 * z, 0.008, M.alloy, [[px + 0.05, py + 0.05, 0.022]], 0.002); k.rod([px, py, 0.13 * z], [px - 0.004, py + 0.004, 0.255 * z], 0.0115, M.alloy, 0.009); k.panel([[px - 0.055, py + 0.1, 0.143 * z], [px + 0.0, py + 0.13, 0.143 * z]], [[px - 0.05, py + 0.03, 0.143 * z], [px, py + 0.03, 0.143 * z]], 0, M.carbon, { t: 0.003, nu: 4, nv: 3 });
    k.pipe([[px + 0.05, py - 0.01, 0.15 * z], [px + 0.14, py - 0.03, 0.165 * z], [px + 0.17, py - 0.028, 0.17 * z]], 0.0055, M.alloy, { seg: 8 }); k.rod([px + 0.17, py - 0.028, 0.16 * z], [px + 0.17, py - 0.028, 0.2 * z], 0.0075, M.alloy);
  }
  // ---- engine
  k.loft([{ at: [0.54, 0.44, 0], w: 0.12, h: 0.09, n: 5 }, { at: [0.62, 0.43, 0], w: 0.165, h: 0.125, n: 5 }, { at: [0.82, 0.41, 0], w: 0.17, h: 0.115, n: 5 }, { at: [0.95, 0.4, 0], w: 0.14, h: 0.08, n: 4 }], M.cases, { sub: 4 }); k.turned([[0.1, 0.15], [0.1, 0.182], [0.09, 0.196], [0.001, 0.2]], [0.66, 0.42, 0], M.dark, 36); k.bolts(0.66, 0.42, 0.19, 0.088, 9, M.bolt); k.turned([[0.078, -0.15], [0.076, -0.186], [0.064, -0.198], [0.001, -0.2]], [0.86, 0.4, 0], M.dark, 32); k.bolts(0.86, 0.4, -0.19, 0.068, 7, M.bolt);
  k.in([0.88, 0.5, 0], [0, 0, -0.42], () => { k.box([0, 0.08, 0], [0.15, 0.17, 0.34], M.cases, 0.02); k.box([0, 0.2, 0], [0.17, 0.08, 0.36], M.alloy, 0.018); k.box([0, 0.262, 0], [0.16, 0.05, 0.35], M.dark, 0.02); });
  k.box([1.08, 0.6, 0], [0.034, 0.27, 0.33], M.dark, 0.006, [0, 0, 0.12]); if (s.q > 0.7) for (let i = 0; i < 18; i++) k.box([1.1 - i * 0.0016 + 0.012, 0.48 + i * 0.0145, 0], [0.003, 0.004, 0.31], M.alloy, 0);
  for (const z of [-0.12, -0.04, 0.04, 0.12]) k.pipe([[0.99, 0.63, z], [1.07, 0.55, z], [1.05, 0.38, z * 0.95], [0.94, 0.24, z * 0.7], [0.74, 0.2, z * 0.35]], 0.0185, heat(M.steel), { seg: 26, ring: 12 }); k.pipe([[0.78, 0.2, 0], [0.62, 0.195, 0.02], [0.5, 0.235, 0.09], [0.36, 0.33, 0.15], [0.28, 0.385, 0.172]], [0.036, 0.034, 0.03], heat(M.steel), { seg: 26, ring: 14 });
  const can: [P3, P3] = [[0.28, 0.385, 0.175], [-0.1, 0.575, 0.205]]; muffler(k, ...can, 0.057, parts.exhaust, true); if (parts.exhaust === 4) { k.pipe([[0.62, 0.195, -0.02], [0.5, 0.235, -0.09], [0.36, 0.33, -0.15], [0.28, 0.385, -0.172]], 0.03, heat(M.steel), { seg: 18, ring: 12 }); muffler(k, [can[0][0], can[0][1], -can[0][2]], [can[1][0], can[1][1], -can[1][2]], 0.057, 4, true); }
  k.rod([0.48, 0.74, 0], [0.47, 0.42, 0], 0.011, M.chrome); k.spring([0.48, 0.72, 0], [0.472, 0.47, 0], 0.037, 0.0068, 7, fin(0xd9b21a, 0.35)); k.rod([0.48, 0.76, 0], [0.478, 0.66, 0], 0.024, M.gold);
  // ---- tank, seat, tail
  k.loft([{ at: [0.46, 0.8, 0], w: 0.07, h: 0.03, dn: 0.04 }, { at: [0.54, 0.83, 0], w: 0.095, h: 0.07, dn: 0.07 }, { at: [0.66, 0.86, 0], w: 0.142, h: 0.115, dn: 0.1 }, { at: [0.82, 0.88, 0], w: 0.162, h: 0.128, dn: 0.1 }, { at: [0.98, 0.875, 0], w: 0.142, h: 0.112, dn: 0.09 }, { at: [1.09, 0.85, 0], w: 0.09, h: 0.07 }], p.main, { sub: 8, ring: 34 }); k.geo(new THREE.CylinderGeometry(0.036, 0.036, 0.01, 26), M.dark, [0.84, 1.009, 0], [0, 0, -0.02]);
  k.loft(squarer(3, [{ at: [0.06, 0.835, 0], w: 0.09, h: 0.02 }, { at: [0.12, 0.805, 0], w: 0.108, h: 0.022, dn: 0.03 }, { at: [0.3, 0.79, 0], w: 0.112, h: 0.028, dn: 0.03 }, { at: [0.46, 0.8, 0], w: 0.082, h: 0.028, dn: 0.03 }, { at: [0.53, 0.82, 0], w: 0.05, h: 0.02 }]), p.seat, { sub: 5 });
  k.loft(squarer(2.8, [{ at: [-0.4, 0.955, 0], w: 0.026, h: 0.01, dn: 0.012 }, { at: [-0.32, 0.942, 0], w: 0.058, h: 0.026, dn: 0.032 }, { at: [-0.14, 0.905, 0], w: 0.096, h: 0.046, dn: 0.055 }, { at: [0.04, 0.84, 0], w: 0.115, h: 0.045, dn: 0.07 }, { at: [0.24, 0.755, 0], w: 0.118, h: 0.02, dn: 0.05 }, { at: [0.44, 0.735, 0], w: 0.1, h: 0.02, dn: 0.04 }]), p.main, { sub: 6, ring: 30 });
  k.loft([{ at: [-0.27, 0.965, 0], w: 0.045, h: 0.008 }, { at: [-0.16, 0.952, 0], w: 0.076, h: 0.016 }, { at: [-0.02, 0.905, 0], w: 0.086, h: 0.016 }], p.seat, { sub: 4 }); brake.box([-0.385, 0.944, 0], [0.02, 0.014, 0.085], fin(0xffffff, 0.3), 0.004); for (const z of SIDES) brake.box([-0.355, 0.94, 0.045 * z], [0.05, 0.012, 0.012], fin(0xffffff, 0.3), 0.004, [0, 0.5 * z, 0]);
  if (!parts.street) { plateHolder(k, [-0.28, 0.9, 0], [-0.45, 0.68, 0]); for (const z of SIDES) signal(k, [-0.33, 0.86, 0.04 * z], [-0.35, 0.85, 0.12 * z], -1); }
  luggage(s, 0);
  // ---- fairing: an upper and a lower panel each side with a vent between, a belly, and a pointed nose
  for (const z of SIDES) {
    const U = face([[0.8, 0.735, 0.214 * z], [0.98, 0.765, 0.232 * z], [1.14, 0.8, 0.216 * z], [1.28, 0.925, 0.158 * z], [1.42, 0.885, 0.085 * z]], [[0.8, 0.69, 0.224 * z], [0.96, 0.655, 0.244 * z], [1.1, 0.665, 0.232 * z], [1.25, 0.72, 0.176 * z], [1.41, 0.79, 0.078 * z]], 0.026);
    k.sheet(U, 30, 14, z * 0.004, p.main); k.decal(U, (u, v) => [0.12 + u * 0.72, 0.16 + 0.12 * u + v * (0.34 - 0.12 * u)], p.trim); k.decal(U, (u, v) => [0.3 + u * 0.5, 0.52 + 0.06 * u + v * 0.08], p.accent);
    const W = face([[0.7, 0.62, 0.226 * z], [0.88, 0.625, 0.25 * z], [1.06, 0.6, 0.232 * z], [1.17, 0.645, 0.2 * z]], [[0.46, 0.225, 0.13 * z], [0.7, 0.165, 0.14 * z], [0.92, 0.19, 0.135 * z], [1.09, 0.38, 0.12 * z]], 0.036);
    k.sheet(W, 30, 16, z * 0.004, p.main); k.decal(W, (u, v) => [0.02 + u * 0.86, 0.08 + 0.42 * u + v * (0.3 - 0.12 * u)], p.trim); k.decal(W, (u, v) => [0.1 + u * 0.7, 0.46 + 0.32 * u + v * 0.07], p.accent);
    k.panel([[0.8, 0.72, 0.2 * z], [0.98, 0.68, 0.215 * z], [1.16, 0.7, 0.19 * z]], [[0.74, 0.6, 0.2 * z], [0.92, 0.6, 0.212 * z], [1.12, 0.6, 0.19 * z]], 0, M.black, { t: 0.004, nu: 12, nv: 4 });
    // Slanted lamps set into the nose, and an air scoop
    k.loft([{ at: [1.3, 0.905, 0.132 * z], w: 0.03, h: 0.021 }, { at: [1.38, 0.872, 0.1 * z], w: 0.03, h: 0.023 }, { at: [1.46, 0.835, 0.05 * z], w: 0.024, h: 0.014 }], M.gloss, { sub: 5 }); white.pipe([[1.33, 0.886, 0.156 * z], [1.4, 0.858, 0.117 * z], [1.465, 0.832, 0.066 * z]], [0.004, 0.0095, 0.005], fin(0xffffff, 0.2), { seg: 12, ring: 8 });
    if (!parts.street) mirror(k, [1.27, 0.955, 0.115 * z], [1.19, 1.08, 0.29 * z], z);
  }
  k.sheet((u, v) => { const w = 2 * v - 1; return V(0.47 + u * 0.56, 0.205 - 0.045 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1)) + 0.03 * Math.abs(w) ** 3 + u ** 5 * 0.09, w * 0.137); }, 20, 12, 0.004, p.accent);
  k.loft([{ at: [1.235, 0.93, 0], w: 0.15, h: 0.03, dn: 0.05 }, { at: [1.28, 0.925, 0], w: 0.148, h: 0.046, dn: 0.09 }, { at: [1.36, 0.892, 0], w: 0.115, h: 0.052, dn: 0.085 }, { at: [1.46, 0.835, 0], w: 0.055, h: 0.03, dn: 0.048 }, { at: [1.51, 0.8, 0], w: 0.018, h: 0.01, dn: 0.014 }], p.main, { sub: 7, ring: 32 }); k.loft([{ at: [1.44, 0.79, 0], w: 0.045, h: 0.014 }, { at: [1.485, 0.788, 0], w: 0.036, h: 0.012 }], M.black, { sub: 2 });
  k.box([1.15, 0.985, 0], [0.03, 0.07, 0.15], M.black, 0.01, [0, 0, 0.5]); k.box([1.135, 0.995, 0], [0.004, 0.05, 0.12], fin(0x16324a, 0.1), 0, [0, 0, 0.5]);
  if (parts.screen < 2) { const tall = parts.screen * 0.075; frameGlass.sheet((u, v) => { const w = 2 * v - 1; return V(1.36 - u * 0.27 - Math.abs(w) ** 2 * 0.1, 0.945 + (0.19 + tall) * Math.sin((u * Math.PI) / 2.1) - Math.abs(w) ** 3 * 0.05 * (1 - u), w * (0.085 + 0.055 * u)); }, 16, 16, -0.003, fin(0xffffff, 0.05)); }
  // ---- swingarm: a big cast piece, braced on the left
  for (const z of SIDES) { swing.loft([{ at: [-s.L - 0.055, 0, 0.142 * z], w: 0.014, h: 0.028, n: 4 }, { at: [-s.L + 0.05, 0.0, 0.142 * z], w: 0.016, h: 0.034, n: 4 }, { at: [-0.26, 0.015, 0.135 * z], w: 0.018, h: 0.05, n: 4 }, { at: [0.02, 0, 0.09 * z], w: 0.022, h: 0.044, n: 4 }], M.alloy, { sub: 6, ring: 18 }); swing.geo(new THREE.CylinderGeometry(0.021, 0.021, 0.016, 6).rotateX(Math.PI / 2), M.bolt, [-s.L, 0, 0.162 * z]); }
  swing.loft([{ at: [-0.24, 0.02, 0], w: 0.12, h: 0.045, n: 4 }, { at: [-0.1, 0.01, 0], w: 0.1, h: 0.05, n: 4 }], M.alloy, { sub: 3 }); chain(swing, s.L, -0.098, 0.036, 0.098); swing.sheet((u, v) => { const a = 0.35 + u * 1.1, r = spec.rear.radius + 0.018, w = 2 * v - 1; return V(-s.L + Math.cos(a) * r, Math.sin(a) * r - Math.abs(w) ** 3 * 0.025, w * 0.1); }, 14, 10, -0.003, M.carbon); caliper(swing, [-s.L + 0.1, -0.035, 0.09], -0.3, M.gold);
  // ---- front end
  const { steer: t, lower, off, head } = s;
  for (const z of SIDES) { const Z = 0.105 * z; t.rod([off, 0.24, Z], [off, head + 0.19, Z], 0.026, M.gold, 0.026, 22); t.rod([off, head + 0.19, Z], [off, head + 0.2, Z], 0.02, fin(0x2454b8, 0.3, 0.9)); lower.rod([off, 0.0, Z], [off, 0.3, Z], 0.0195, M.chrome, 0.0195, 20); lower.loft([{ at: [off - 0.055, 0.03, Z], w: 0.016, h: 0.05, n: 4 }, { at: [off, 0.01, Z], w: 0.021, h: 0.055, n: 4 }, { at: [off + 0.032, 0, Z], w: 0.018, h: 0.03, n: 4 }], M.dark, { sub: 4, ring: 16 }); caliper(lower, [off - 0.128, 0.07, 0.076 * z], 0.45, M.gold); lower.pipe([[off - 0.12, 0.13, 0.085 * z], [off - 0.06, 0.2, 0.095 * z], [off - 0.01, 0.26, 0.085 * z]], 0.0036, M.hose, { seg: 10, ring: 6 }); }
  for (const y of [head, head + 0.15]) t.loft([{ at: [-0.03, y, 0], w: 0.05, h: 0.014, n: 4 }, { at: [0.02, y, 0], w: 0.125, h: 0.015, n: 4 }, { at: [off + 0.04, y, 0], w: 0.13, h: 0.014, n: 4 }], M.dark, { sub: 3, ring: 20 }); t.geo(new THREE.CylinderGeometry(0.018, 0.018, 0.016, 6), M.bolt, [0, head + 0.172, 0]);
  const y = head + 0.15;
  SIDES.forEach((z, i) => {
    t.geo(new THREE.CylinderGeometry(0.036, 0.036, 0.028, 20), M.dark, [off, y - 0.028, 0.105 * z]); t.rod([off * 0.6, y - 0.018, 0.115 * z], [-0.072, y - 0.018, 0.375 * z], 0.0115, M.dark); t.rod([-0.03, y - 0.018, 0.252 * z], [-0.071, y - 0.018, 0.372 * z], 0.0175, M.rubber, 0.0175, 16); t.rod([-0.071, y - 0.018, 0.372 * z], [-0.077, y - 0.018, 0.388 * z], 0.018, M.alloy);
    t.box([-0.005, y - 0.012, 0.225 * z], [0.04, 0.036, 0.034], M.black, 0.009); t.pipe([[0.018, y - 0.014, 0.225 * z], [0.036, y - 0.022, 0.27 * z], [0.022, y - 0.03, 0.33 * z], [0.002, y - 0.034, 0.385 * z]], [0.0065, 0.0055, 0.005], M.dark, { seg: 14, ring: 8, flat: 0.7 }); t.ball([0.002, y - 0.034, 0.387 * z], 0.0075, M.dark, [1, 1, 1], 8);
    t.pipe([[0.01, y - 0.02, 0.22 * z], [0.07, y - 0.05, 0.16 * z], [0.06, y - 0.2, 0.1 * z]], 0.0038, M.hose, { seg: 12, ring: 6 }); s.grips[i] = [-0.055, y - 0.012, 0.312 * z];
  }); t.rod([0.02, y + 0.012, 0.19], [0.01, y + 0.045, 0.195], 0.015, M.black);
  if (parts.fender < 2) hug(lower, spec, off, parts.fender ? M.carbon : p.main, 0.35, 2.3, 0.072);
  if (parts.spots) lights(s, t, [off + 0.02, 0.36]);
}
