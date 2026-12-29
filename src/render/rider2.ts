import { sitBack } from './riderModel';
import * as THREE from 'three';
import { riderColours, riderParts, type RiderSetup } from '../garage/setup';
import { PARTS, type Part } from '../physics/ragdoll';
import { seat } from '../physics/seat';
import type { BikeSpec } from '../physics/specs';
import { METAL as M } from './bikeParts';
import { fin, Kit, kitMaterial, mix, SKIN, type Finish, type P3, type Slice } from './kit';
import type { Pose } from './pose';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), step = THREE.MathUtils.smoothstep;
/** Bones, and where each one's joint is on a rider standing with arms by their sides (hips at 0). x forward, y up, z right. */
const NAMES = ['pelvis', 'chest', 'head', 'upperL', 'upperR', 'foreL', 'foreR', 'handL', 'handR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'] as const;
type Bone = (typeof NAMES)[number];
const B = Object.fromEntries(NAMES.map((n, i) => [n, i])) as Record<Bone, number>;
const UPPER = 0.31, FORE = 0.25, HAND = 0.085, LEG = 0.45, SHOULDER: P3 = [0, 0.47, 0.185], HIP: P3 = [0, -0.04, 0.1];
const JOINT: P3[] = NAMES.map((n) => { const z = n.endsWith('L') ? -1 : 1, k = n.replace(/[LR]$/, ''); return ({ pelvis: [0, 0, 0], chest: [0, 0.27, 0], head: [0.07, 0.67, 0], upper: [0, SHOULDER[1], SHOULDER[2] * z], fore: [0, SHOULDER[1] - UPPER, SHOULDER[2] * z], hand: [0, SHOULDER[1] - UPPER - FORE, SHOULDER[2] * z], thigh: [0, HIP[1], HIP[2] * z], shin: [0, HIP[1] - LEG, HIP[2] * z], foot: [0, HIP[1] - LEG * 2, HIP[2] * z] } as Record<string, P3>)[k]; });
const ELBOW = SHOULDER[1] - UPPER, WRIST = ELBOW - FORE, KNEE = HIP[1] - LEG, ANKLE = KNEE - LEG;

/** The realistic rider: a single mesh that bends at the joints, dressed from the garage. */
export class RiderModel2 {
  readonly root = new THREE.Group();
  private bones = NAMES.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; });
  private mesh: THREE.SkinnedMesh;
  private look = 0; private effort = 0;
  headVisible = true;
  /** Where the rider's eyes are, in the world. Set by `update` while they're on the bike. */
  readonly eyes = new THREE.Vector3();

  constructor(private spec: BikeSpec, setup: RiderSetup, q = 1, dirt = 0) {
    const k = new Kit(q); if (dirt) k.dirt = (p) => [0, 0.4, 0.9][dirt] * (1 - step(p.y, -1.0, 0.1) * 0.85);
    dress(k, spec, setup);
    this.mesh = new THREE.SkinnedMesh(k.geometry(), kitMaterial()); this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.boundingSphere = new THREE.Sphere(V(), 1.9); this.mesh.bindMode = THREE.DetachedBindMode; // bones are kept in the rider's own space, so far from the origin nothing shivers
    this.mesh.bind(new THREE.Skeleton(this.bones, JOINT.map((j) => new THREE.Matrix4().makeTranslation(-j[0], -j[1], -j[2]))), new THREE.Matrix4());
    this.root.add(this.mesh);
  }
  dispose() { this.root.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.skeleton.dispose(); }

  update(p: Pose, bike: { grips: THREE.Vector3[] }, o: { attached: boolean; feet: number; push: number; steer: number; dt: number }) {
    if (!o.attached) { this.doll(p.doll); return; }
    const [cx, cy] = this.spec.com;
    this.root.position.copy(p.pos); this.root.quaternion.copy(p.quat);
    const m = _a.copy(p.rider).sub(p.pos).applyQuaternion(_q.copy(p.quat).conjugate()); if (!this.headVisible) sitBack(this.spec, m);
    this.effort += (THREE.MathUtils.clamp(o.push / 700, -1, 1) * 0.24 - this.effort) * Math.min(1, o.dt * 9); m.z = THREE.MathUtils.clamp(m.z + this.effort, -0.42, 0.42);
    const hip = _hip, chest = _chest; seat(this.spec, m, hip, chest);
    // The back curves: hips tip less than the chest does.
    const spine = _b.copy(chest).sub(hip).normalize(), up = _c.set(0, 1, 0).lerp(spine, 0.45).normalize(), over = _d.copy(spine).multiplyScalar(1.22).addScaledVector(up, -0.22).normalize();
    this.frame(B.pelvis, hip, up, _z.set(0, 0, 1)); const cq = this.frame(B.chest, _e.lerpVectors(hip, chest, 0.675), over, _z);
    const heart = _heart.copy(_e), chestQ = _cq.copy(cq);
    this.look += (o.steer * 0.55 - this.look) * Math.min(1, o.dt * 5);
    const head = _f.copy(chest).add(_g.set(0.1, 0.25, 0)); this.eyes.copy(head).add(_g.set(0.11, 0.05, 0)).applyQuaternion(p.quat).add(p.pos); this.set(B.head, head, _q.setFromEuler(_eu.set(0, -this.look, -0.1)), this.headVisible ? 1 : 0.0001, true);
    for (const [s, n, i] of [[-1, 'L', 0], [1, 'R', 1]] as const) {
      // Arms: the palm sits on the grip, and the elbow finds its own way.
      const sh = _sh.set(0.012, 0.2, SHOULDER[2] * s).applyQuaternion(chestQ).add(heart), other = bike.grips[1 - i], grip = bike.grips[i], bar = _z.copy(grip).sub(other).multiplyScalar(s).normalize();
      const dir = _g.copy(grip).sub(sh); dir.y -= dir.length() * 0.1; dir.addScaledVector(bar, -dir.dot(bar) * 0.8).normalize();
      const back = _h.copy(bar).cross(dir).normalize(); // the way the back of the hand faces
      const wrist = _w.copy(grip).addScaledVector(back, 0.031).addScaledVector(dir, -HAND);
      this.limb(`upper${n}`, `fore${n}`, sh, wrist, UPPER, FORE, _pole.set(-0.5, -0.22, 0.85 * s), 1);
      this.frame(B[`hand${n}`], wrist, dir.negate(), bar);
      const [px, py] = this.spec.pegs ?? [0.6, 0.36], foot = _g.set(px - cx, py + 0.06 - cy, 0.19 * s); if (s < 0) foot.lerp(_h.set(0.62 - cx, 0.07 - cy, -0.42), o.feet);
      const ankle = _w.copy(foot).add(_h.set(-0.055, 0.055, 0)), hj = _sh.set(0.01, HIP[1], HIP[2] * s).applyQuaternion(this.q[B.pelvis]).add(hip);
      this.limb(`thigh${n}`, `shin${n}`, hj, ankle, LEG, LEG, _pole.set(1, 0.35, 0.24 * s), -1);
      this.set(B[`foot${n}`], ankle, _q.setFromEuler(_eu.set(0, -0.09 * s, this.spec.style === 'road' ? -0.42 * (s < 0 ? 1 - o.feet : 1) : -0.04)));
    }
  }
  /** Each part straight from its ragdoll body. */
  private doll(d: Pose['doll']) {
    if (!d.length) return;
    const origin = this.root.position.copy(d[1].x); this.root.quaternion.identity();
    const at = (part: Part, x: number, y: number, z: number, out: THREE.Vector3) => { const b = d[PARTS.indexOf(part)]; return out.set(x, y, z).applyQuaternion(b.q).add(b.x).sub(origin); }, turn = (part: Part) => d[PARTS.indexOf(part)].q;
    this.set(B.pelvis, at('pelvis', 0, 0, 0, _a), turn('pelvis')); this.set(B.chest, at('chest', 0, 0, 0, _a), turn('chest')); this.set(B.head, at('head', 0, 0, 0, _a), turn('head'), this.headVisible ? 1 : 0.0001, true);
    for (const n of ['L', 'R'] as const) {
      this.set(B[`upper${n}`], at(`upper${n}`, 0, UPPER / 2, 0, _a), turn(`upper${n}`)); this.set(B[`fore${n}`], at(`fore${n}`, 0, 0.145, 0, _a), turn(`fore${n}`)); this.set(B[`hand${n}`], at(`fore${n}`, 0, 0.145 - FORE, 0, _a), turn(`fore${n}`));
      this.set(B[`thigh${n}`], at(`thigh${n}`, 0, LEG / 2, 0, _a), turn(`thigh${n}`)); this.set(B[`shin${n}`], at(`shin${n}`, 0, LEG / 2, 0, _a), turn(`shin${n}`)); this.set(B[`foot${n}`], at(`foot${n}`, -0.05, 0.055, 0, _a), turn(`foot${n}`));
    }
  }
  private q = NAMES.map(() => new THREE.Quaternion());
  private set(i: number, at: THREE.Vector3, q: THREE.Quaternion, long = 1, all = false) { this.q[i].copy(q); this.bones[i].matrixWorld.compose(at, q, _k.set(all ? long : 1, long, all ? long : 1)); return this.q[i]; }
  /** Stand a bone along `y`, its right side as near `z` as it can be. */
  private frame(i: number, at: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, long = 1) { const x = _x.crossVectors(y, z).normalize(), zz = _y.crossVectors(x, y); return this.set(i, at, _q.setFromRotationMatrix(_m.makeBasis(x, y, zz)), long); }
  /** Two bones reaching from `a` to `b`, bending toward `pole`. `way` 1 folds forward like an elbow, -1 back like a knee. */
  private limb(first: Bone, second: Bone, a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, way: number) {
    const d = _d.copy(b).sub(a), far = d.length(), most = (l1 + l2) * 0.996, k = Math.max(1, far / most); l1 *= k; l2 *= k; d.divideScalar(far);
    const x = (l1 * l1 - l2 * l2 + far * far) / (2 * far), h = Math.sqrt(Math.max(1e-6, l1 * l1 - x * x)); pole.addScaledVector(d, -pole.dot(d)).normalize();
    const mid = _e.copy(a).addScaledVector(d, x).addScaledVector(pole, h), side = _b.crossVectors(d, pole).multiplyScalar(-way).normalize().negate(); // the hinge
    this.frame(B[first], a, _c.copy(a).sub(mid).normalize(), side, k); this.frame(B[second], mid, _c.copy(mid).sub(b).normalize(), side, k);
  }
}
const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _f = V(), _g = V(), _h = V(), _w = V(), _sh = V(), _x = V(), _y = V(), _z = V(), _k = V(), _pole = V(), _hip = V(), _chest = V(), _heart = V(), _q = new THREE.Quaternion(), _cq = new THREE.Quaternion(), _m = new THREE.Matrix4(), _eu = new THREE.Euler();

// ------------------------------------------------------------------ clothes
const SIDES = [[-1, 'L'], [1, 'R']] as const;
type Dye = ReturnType<typeof riderColours>;
function dress(k: Kit, spec: BikeSpec, setup: RiderSetup) {
  const c = riderColours(spec, setup), w = riderParts(spec, setup);
  helmet(k, w.helmet, c); top(k, w.top, c); pants(k, w.pants, w.boots, c); boots(k, w.boots, c); hands(k, w.gloves, c);
  if (w.armour & 1) guard(k, c); if (w.armour & 2) pack(k, c);
}
const rigid = (k: Kit, b: Bone) => { k.bones = () => [B[b], B[b], 0]; };
/** Follow bone `a` above height `y` and `b` below it, turning over within `soft`. */
const joint = (k: Kit, a: Bone, b: Bone, y: number, soft: number) => { k.bones = (p) => [B[a], B[b], 1 - step(p.y, y - soft, y + soft)]; };
const waist = (k: Kit) => { k.bones = (p) => [B.pelvis, B.chest, step(p.y, 0.0, 0.3)]; };

function top(k: Kit, kind: number, c: Dye) {
  const skin = [SKIN.mesh, SKIN.cloth, SKIN.leather, SKIN.cloth][kind], rough = [0.8, 0.82, 0.42, 0.95][kind], big = [0.004, 0.016, -0.002, 0.012][kind];
  const A = fin(c.topA, rough, 0, skin), D = fin(c.topB, rough, 0, skin), dark = fin(0x17181c, 0.8, 0, SKIN.cloth);
  const s = (y: number, w: number, front: number, back: number, x = 0): Slice => ({ at: [x, y, 0], w: w + big, h: front + big, dn: back + big, n: 2.5 });
  waist(k);
  k.loft([s(0.55, 0.052, 0.05, 0.055, 0.02), s(0.515, 0.09, 0.062, 0.072, 0.01), s(0.485, 0.15, 0.08, 0.09), s(0.44, 0.176, 0.105, 0.108), s(0.36, 0.178, 0.122, 0.113), s(0.26, 0.166, 0.12, 0.108), s(0.15, 0.15, 0.108, 0.096), s(0.06, 0.155, 0.108, 0.104), s(0.0, 0.17, 0.116, 0.124), s(-0.05, 0.186, 0.122, 0.144)], (u, v) => {
    const side = Math.abs(Math.cos(v * Math.PI * 2)), front = Math.sin(v * Math.PI * 2) > 0, fr = Math.abs(((v * 26) % 26) - 6.5);
    if (kind === 0) return side > 0.86 && u > 0.36 ? D : u > 0.4 && u < 0.475 ? D : u > 0.93 ? D : A;
    if (kind === 1) return u < 0.3 ? D : u > 0.54 && u < 0.585 ? fin(0xc9ccc8, 0.35, 0.2) : front && fr < 0.6 ? dark : A;
    if (kind === 2) return side > 0.8 ? D : u > 0.44 && u < 0.56 && front ? D : front && fr < 0.6 ? dark : A;
    return u > 0.92 ? D : A;
  }, { sub: 5, ring: 30 });
  // Collar
  k.bones = (p) => [B.chest, B.head, step(p.y, 0.545, 0.64)]; k.loft([{ at: [0.024, 0.575, 0], w: 0.063 + big * 0.4, h: 0.058, n: 2 }, { at: [0.014, 0.53, 0], w: 0.076 + big * 0.5, h: 0.066, n: 2 }], kind === 0 ? D : kind === 3 ? A : dark, { sub: 3 });
  k.loft([{ at: [0.055, 0.64, 0], w: 0.056, h: 0.056 }, { at: [0.03, 0.58, 0], w: 0.056, h: 0.054 }, { at: [0.015, 0.51, 0], w: 0.062, h: 0.06 }], dark, { sub: 4 });
  rigid(k, 'chest');
  if (kind === 1) { for (const z of [-1, 1]) { k.box([0.13, 0.32, 0.085 * z], [0.018, 0.075, 0.085], A, 0.007); k.box([0.136, 0.352, 0.085 * z], [0.02, 0.018, 0.09], dark, 0.005); k.box([0.118, 0.16, 0.082 * z], [0.022, 0.085, 0.095], A, 0.008); } }
  if (kind === 2) { k.loft([{ at: [-0.09, 0.53, 0], w: 0.03, h: 0.02 }, { at: [-0.115, 0.48, 0], w: 0.055, h: 0.03, dn: 0.045 }, { at: [-0.12, 0.38, 0], w: 0.05, h: 0.03, dn: 0.05 }, { at: [-0.108, 0.29, 0], w: 0.02, h: 0.015 }], D, { sub: 5 }); } // aero hump
  if (kind === 3) { k.loft([{ at: [-0.03, 0.555, 0], w: 0.075, h: 0.03, dn: 0.03 }, { at: [-0.095, 0.52, 0], w: 0.105, h: 0.04, dn: 0.045 }, { at: [-0.12, 0.44, 0], w: 0.085, h: 0.03, dn: 0.04 }, { at: [-0.118, 0.37, 0], w: 0.025, h: 0.02 }], A, { sub: 6 }); for (const z of [-1, 1]) k.pipe([[0.085, 0.5, 0.032 * z], [0.128, 0.43, 0.04 * z], [0.136, 0.34, 0.036 * z]], 0.0035, D, { seg: 10, ring: 6 }); }
  for (const [z, n] of SIDES) {
    const X = SHOULDER[2] * z, a = (y: number, r: number, x = 0): Slice => ({ at: [x, y, X], w: r + big * 0.7, h: r + big * 0.7 });
    joint(k, `upper${n}`, `fore${n}`, ELBOW, 0.08);
    k.loft([a(0.528, 0.018), a(0.515, 0.042), a(0.47, 0.062), a(0.38, 0.056), a(0.25, 0.049), a(0.165, 0.047, -0.004), a(0.09, 0.046), a(-0.02, 0.038), a(-0.085, 0.032 + (kind === 2 ? 0 : 0.003))], (u, v) => {
      const out = Math.cos(v * Math.PI * 2) * z;
      if (kind === 0) return (u > 0.42 && out > 0.1) || u > 0.95 ? D : u < 0.24 && out > -0.4 ? D : A; if (kind === 1) return u < 0.3 ? D : u > 0.36 && u < 0.4 ? fin(0xc9ccc8, 0.35, 0.2) : u > 0.94 ? dark : A; if (kind === 2) return out > 0.45 ? D : A; return u > 0.94 ? D : A;
    }, { sub: 5, ring: 20 });
    if (kind === 1 || kind === 2) { rigid(k, `fore${n}`); k.loft([{ at: [-0.036, ELBOW + 0.045, X + 0.008 * z], w: 0.022, h: 0.012, dn: 0.018 }, { at: [-0.04, ELBOW - 0.005, X + 0.01 * z], w: 0.034, h: 0.012, dn: 0.026 }, { at: [-0.034, ELBOW - 0.075, X + 0.008 * z], w: 0.022, h: 0.012, dn: 0.018 }], kind === 2 ? fin(0xb9bcc0, 0.25, 0.9) : dark, { sub: 4, ring: 14 }); rigid(k, `upper${n}`); k.loft([{ at: [0, 0.505, X + 0.03 * z], w: 0.03, h: 0.035 }, { at: [0, 0.46, X + 0.045 * z], w: 0.034, h: 0.052 }, { at: [0, 0.4, X + 0.036 * z], w: 0.026, h: 0.04 }], kind === 2 ? D : A, { sub: 4, ring: 16 }); }
  }
}
function pants(k: Kit, kind: number, boot: number, c: Dye) {
  const skin = [SKIN.cloth, SKIN.denim, SKIN.cloth, SKIN.leather][kind], blue = kind === 1, A = fin(blue && c.pantsA === 0x1b1d23 ? 0x2e4668 : c.pantsA, kind === 3 ? 0.42 : 0.88, 0, skin), D = fin(blue ? mix(A.c, 0xffffff, 0.12) : c.pantsB, kind === 3 ? 0.42 : 0.8, 0, skin), pad = fin(0x15161a, 0.7, 0, SKIN.leather), big = [0.006, 0.0, 0.012, -0.004][kind];
  rigid(k, 'pelvis'); const s = (y: number, w: number, f: number, b: number, x = 0): Slice => ({ at: [x, y, 0], w, h: f, dn: b, n: 2.6 });
  k.loft([s(0.06, 0.128, 0.084, 0.084), s(0.02, 0.146, 0.096, 0.1), s(-0.04, 0.172 + big, 0.108, 0.13), s(-0.1, 0.168 + big, 0.095, 0.13), s(-0.145, 0.12, 0.06, 0.09, -0.01)], (u) => (u < 0.18 ? pad : A), { sub: 5, ring: 28 });
  
  // Over the boots for jeans with low boots, tucked in for tall ones.
  const over = blue && boot === 2, end = over ? ANKLE + 0.045 : KNEE - 0.23;
  for (const [z, n] of SIDES) {
    const X = HIP[2] * z, a = (y: number, w: number, f = w, b = w, x = 0): Slice => ({ at: [x, y, X], w: w + big, h: f + big, dn: b + big });
    joint(k, `thigh${n}`, `shin${n}`, KNEE, 0.075);
    k.loft([a(0.04, 0.03), a(0.015, 0.065), a(-0.05, 0.088, 0.095, 0.098), a(-0.18, 0.084, 0.092, 0.088), a(-0.33, 0.071, 0.079, 0.074), a(KNEE + 0.02, 0.062, 0.07, 0.062), a(KNEE - 0.06, 0.059, 0.066, 0.066), a(KNEE - 0.15, 0.055, 0.055, 0.068), a(end, over ? 0.062 : 0.05, over ? 0.066 : 0.05, over ? 0.066 : 0.056)], (u, v) => {
      const q = v * Math.PI * 2, out = Math.cos(q) * z, front = Math.sin(q);
      if (kind === 0) return u > 0.52 && u < 0.8 && front > 0.25 ? pad : u > 0.18 && out > 0.72 ? D : A; if (kind === 1) return Math.abs(out) > 0.985 ? D : A; if (kind === 2) return u > 0.55 && u < 0.76 && front > 0.2 ? pad : u > 0.84 && u < 0.88 ? fin(0xc9ccc8, 0.35, 0.2) : A; return out > 0.62 ? D : A;
    }, { sub: 5, ring: 24 });
    if (kind !== 1) { rigid(k, `shin${n}`); k.loft([{ at: [0.058, KNEE + 0.06, X], w: 0.03, h: 0.012 }, { at: [0.066, KNEE + 0.01, X], w: 0.045, h: 0.022, dn: 0.03 }, { at: [0.06, KNEE - 0.08, X], w: 0.034, h: 0.017, dn: 0.03 }], kind === 3 ? D : pad, { sub: 5, ring: 16 }); }
    if (kind === 2) { rigid(k, `thigh${n}`); k.box([0.0, -0.24, X + 0.095 * z], [0.11, 0.13, 0.022], A, 0.008); k.box([0.0, -0.185, X + 0.103 * z], [0.115, 0.03, 0.02], pad, 0.005); }
  }
}
function boots(k: Kit, kind: number, c: Dye) {
  const A = fin(c.boot, kind === 2 ? 0.75 : 0.42, 0, kind === 2 ? SKIN.leather : SKIN.plain), dark = fin(0x16171a, 0.6, 0, SKIN.leather), sole = fin(0x0e0e10, 0.92, 0, SKIN.rubber), trim = fin(mix(c.boot, c.boot > 0x808080 ? 0x000000 : 0xffffff, 0.35), 0.4), tall = [KNEE - 0.1, KNEE - 0.19, ANKLE + 0.09][kind];
  for (const [z, n] of SIDES) {
    const X = HIP[2] * z, a = (y: number, w: number, f = w, b = w, x = 0): Slice => ({ at: [x, y, X], w, h: f, dn: b, n: 2.6 });
    joint(k, `shin${n}`, `foot${n}`, ANKLE + 0.01, 0.05);
    k.loft([a(tall, 0.066, 0.062, 0.078), a(THREE.MathUtils.lerp(tall, ANKLE, 0.35), 0.061, 0.06, 0.07), a(THREE.MathUtils.lerp(tall, ANKLE, 0.7), 0.051, 0.055, 0.054), a(ANKLE, 0.047, 0.06, 0.056), a(ANKLE - 0.06, 0.043, 0.085, 0.066)], (u, v) => { const q = v * Math.PI * 2; if (kind === 0) return u < 0.06 ? dark : Math.sin(q) > 0.45 || Math.cos(q) * z > 0.75 ? A : u > 0.74 ? dark : Math.sin(q) < -0.5 ? trim : A; return u < 0.08 ? dark : A; }, { sub: 6, ring: 24 });
    rigid(k, `foot${n}`); const y = ANKLE;
    k.loft([{ at: [-0.094, y - 0.055, X], w: 0.02, h: 0.03 }, { at: [-0.075, y - 0.045, X], w: 0.038, h: 0.045, dn: 0.045 }, { at: [-0.01, y - 0.04, X], w: 0.043, h: 0.05, dn: 0.05 }, { at: [0.07, y - 0.055, X], w: 0.047, h: 0.036, dn: 0.036 }, { at: [0.14, y - 0.066, X], w: 0.047, h: 0.027, dn: 0.026 }, { at: [0.19, y - 0.072, X], w: 0.032, h: 0.016, dn: 0.018 }].map((q) => ({ ...q, n: 2.8 })) as Slice[], (u, v) => (kind === 0 && (u > 0.7 || (u > 0.42 && u < 0.56 && Math.sin(v * Math.PI * 2) > -0.2)) ? dark : A), { sub: 5, ring: 22 });
    k.loft([{ at: [-0.1, y - 0.096, X], w: 0.034, h: 0.017 }, { at: [-0.04, y - 0.096, X], w: 0.048, h: 0.018 }, { at: [0.1, y - 0.095, X], w: 0.054, h: 0.017 }, { at: [0.205, y - 0.086, X], w: 0.034, h: 0.015 }].map((q) => ({ ...q, n: 4 })) as Slice[], sole, { sub: 4, ring: 16 }); k.box([-0.07, y - 0.106, X], [0.055, 0.02, 0.078], sole, 0.005);
    if (kind === 0) for (let i = 0; i < 4; i++) { const h = ANKLE + 0.03 + i * 0.075, r = 0.05 + i * 0.0045; rigid(k, i ? `shin${n}` : `foot${n}`); k.loft([a(h + 0.011, r + 0.004, r + 0.006, r + 0.006), a(h - 0.011, r + 0.004, r + 0.006, r + 0.006)], dark, { sub: 1, ring: 20 }); k.box([0.014, h, X + (r + 0.007) * z], [0.045, 0.026, 0.01], M.steel, 0.003); k.box([0.045, h, X + (r + 0.004) * z], [0.02, 0.014, 0.01], trim, 0.002); }
    if (kind === 1) { rigid(k, `shin${n}`); k.box([0, ANKLE + 0.16, X + 0.056 * z], [0.02, 0.2, 0.008], dark, 0.003); k.loft([{ at: [0.052, ANKLE + 0.21, X], w: 0.03, h: 0.012 }, { at: [0.054, ANKLE + 0.12, X], w: 0.032, h: 0.014 }, { at: [0.056, ANKLE + 0.05, X], w: 0.026, h: 0.01 }], dark, { sub: 4, ring: 14 }); }
    if (kind === 2) { rigid(k, `foot${n}`); for (let i = 0; i < 5; i++) { const x = 0.105 - i * 0.02, h = y - 0.028 + i * 0.017; for (const s of [-1, 1]) k.rod([x, h, X - 0.018 * s], [x - 0.008, h + 0.012, X + 0.018 * s], 0.0024, fin(0xc9b98c, 0.8), 0.0024, 5); } }
  }
}
/** Gloves already closed round a grip. */
function hands(k: Kit, kind: number, c: Dye) {
  const A = fin(c.glove, 0.62, 0, SKIN.leather), D = fin(kind ? 0x26282d : c.topA, 0.6, 0, SKIN.cloth), cup = fin(0x101114, 0.3, 0.1);
  for (const [z, n] of SIDES) {
    const X = SHOULDER[2] * z; rigid(k, `hand${n}`);
    k.in([0, WRIST, X], [0, 0, 0], () => {
      k.loft([{ at: [0, kind ? 0.085 : 0.03, 0], w: kind ? 0.05 : 0.036, h: kind ? 0.048 : 0.034 }, { at: [0, 0.0, 0], w: 0.032, h: 0.026 }, { at: [0, -0.03, 0], w: 0.037, h: 0.019, dn: 0.022 }, { at: [0, -0.075, 0], w: 0.043, h: 0.015, dn: 0.02 }, { at: [-0.004, -0.1, 0], w: 0.041, h: 0.011, dn: 0.014 }].map((q) => ({ ...q, n: 2.8 })) as Slice[], (u, v) => (u < 0.18 ? D : Math.sin(v * Math.PI * 2) > 0.5 && u > 0.4 ? D : A), { sub: 5, ring: 20 });
      for (let i = 0; i < 4; i++) { const f = (i - 1.5) * 0.0205, l = i === 0 || i === 3 ? 0.92 : 1; k.pipe([[0.0, -0.088, f], [-0.006, -0.112 * l - 0.004, f], [-0.027, -0.122 * l, f], [-0.052, -0.11 * l, f], [-0.058, -0.088, f], [-0.047, -0.073, f]], [0.0105, 0.0108, 0.0102, 0.0095, 0.008], A, { seg: 18, ring: 9 }); k.ball([0.007, -0.094, f], 0.0095, cup, [0.7, 1, 1], 9); }
      k.pipe([[-0.008, -0.03, -0.03 * z], [-0.03, -0.055, -0.05 * z], [-0.054, -0.075, -0.043 * z], [-0.057, -0.1, -0.028 * z]], [0.015, 0.0125, 0.0105, 0.009], A, { seg: 14, ring: 9 });
      if (kind) k.loft([{ at: [0.026, 0.0, 0], w: 0.02, h: 0.007 }, { at: [0.022, -0.04, 0], w: 0.028, h: 0.007 }, { at: [0.018, -0.078, 0], w: 0.032, h: 0.007 }], cup, { sub: 3, ring: 12 }); else k.loft([{ at: [0, 0.018, 0], w: 0.0385, h: 0.0365 }, { at: [0, 0.0, 0], w: 0.0345, h: 0.0295 }], cup, { sub: 2, ring: 18 });
    });
  }
}
/** Point on the torso, slightly off it: angle from the right side round to the front, and height. */
const body = (a: number, y: number, off: number) => { const t = step(y, 0.05, 0.4), w = 0.156 + 0.022 * t - 0.03 * step(y, 0.46, 0.56) + off, c = Math.cos(a), s = Math.sin(a), e = 0.8; return V(Math.sign(s) * Math.abs(s) ** e * ((s > 0 ? 0.108 + 0.016 * t : 0.1 + 0.014 * t) - 0.03 * step(y, 0.46, 0.56) + off), y, Math.sign(c) * Math.abs(c) ** e * w); };
function guard(k: Kit, c: Dye) {
  const A = fin(0x1a1c21, 0.35, 0, SKIN.grain), D = fin(c.topB === 0x1a1c21 ? c.topA : c.helmetA, 0.32); waist(k);
  const plate = (a0: number, a1: number, y0: number, y1: number, off: number, f: Finish) => k.sheet((u, v) => { const y = y0 + (y1 - y0) * v, m = 1 - 0.28 * Math.abs(2 * v - 1) ** 3; return body((a0 + a1) / 2 + (u - 0.5) * (a1 - a0) * m, y, off + 0.006 * Math.sin(Math.PI * u)); }, 20, 14, Math.sign(a1 - a0) * 0.006, f);
  plate(2.72, 0.42, 0.15, 0.5, 0.024, A); plate(2.35, 0.79, 0.3, 0.47, 0.032, D); plate(2.1, 1.04, 0.18, 0.27, 0.032, D); plate(-0.42, -2.72, 0.14, 0.51, 0.022, A); plate(-0.85, -2.29, 0.22, 0.47, 0.03, D);
  for (const [z, n] of SIDES) { rigid(k, `upper${n}`); k.sheet((u, v) => { const a = (u - 0.5) * 2.6, r = 0.076; return V(Math.sin(a) * r, 0.47 + 0.05 - v * 0.15 + 0.0, SHOULDER[2] * z + z * (Math.cos(a) * r * (0.55 + 0.6 * Math.sin(Math.PI * Math.min(1, v * 0.6 + 0.28))))); }, 14, 8, -0.005 * z, D); waist(k); k.sheet((u, v) => { const p = body(z > 0 ? 0.4 - 0.8 * u : Math.PI - 0.4 + 0.8 * u, 0.2 + 0.04 * v, 0.022); return p; }, 8, 3, z * 0.004, fin(0x101114, 0.8)); }
}
function pack(k: Kit, c: Dye) {
  const A = fin(0x23262b, 0.85, 0, SKIN.cloth), D = fin(c.topA, 0.8, 0, SKIN.cloth); rigid(k, 'chest');
  k.loft([{ at: [-0.15, 0.49, 0], w: 0.07, h: 0.025, dn: 0.03 }, { at: [-0.16, 0.45, 0], w: 0.105, h: 0.035, dn: 0.05 }, { at: [-0.165, 0.3, 0], w: 0.115, h: 0.04, dn: 0.065 }, { at: [-0.155, 0.16, 0], w: 0.1, h: 0.035, dn: 0.06 }, { at: [-0.145, 0.11, 0], w: 0.06, h: 0.02, dn: 0.03 }].map((q) => ({ ...q, n: 3.2 })) as Slice[], (_, v) => (Math.abs(v - 0.75) < 0.07 ? D : A), { sub: 6, ring: 26 }); k.box([-0.232, 0.24, 0], [0.02, 0.1, 0.12], A, 0.008);
  for (const z of [-1, 1]) k.pipe([[-0.13, 0.47, 0.075 * z], [-0.03, 0.515, 0.095 * z], [0.07, 0.48, 0.095 * z], [0.128, 0.38, 0.09 * z], [0.128, 0.26, 0.105 * z], [0.04, 0.17, 0.165 * z], [-0.1, 0.17, 0.12 * z]], 0.02, A, { seg: 34, ring: 8, flat: 0.32 }); k.pipe([[0.136, 0.35, -0.09], [0.143, 0.35, 0], [0.136, 0.35, 0.09]], 0.006, A, { seg: 6, ring: 6 }); k.pipe([[-0.1, 0.49, 0.07], [0.0, 0.525, 0.085], [0.09, 0.46, 0.08], [0.11, 0.4, 0.075]], 0.005, fin(0x2a6fb0, 0.4), { seg: 14, ring: 6 });
}

function helmet(k: Kit, kind: number, c: Dye) {
  rigid(k, 'head'); const mx = kind === 0, adv = kind === 1, full = kind === 2, open = kind === 3, A = fin(c.helmetA, 0.16), D = fin(c.helmetB, 0.2), dark = fin(0x0e0f12, 0.7), lens = fin(c.lens, 0.06, 0.65), jut = mx ? 0.06 : adv ? 0.042 : 0.024;
  /** Where the shell is in a given direction. */
  const S = (d: THREE.Vector3, off = 0) => { const l = d.length(), x = d.x / l, y = d.y / l, z = d.z / l, chin = open ? 0 : step(x, 0.25, 0.92) * step(-y, 0.1, 0.42), p = V(x * 0.153 - 0.012 + chin * jut, y * (y > 0 ? 0.145 : 0.152) + 0.012, z * 0.126 * (1 - 0.1 * step(-y, 0.2, 0.8))); if (!mx && !open && x < 0) p.x -= 0.012 * step(y, -0.1, 0.3) * step(-x, 0.4, 0.9); return p.addScaledVector(d, off / l); };
  const dir = (az: number, el: number) => V(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)), P = (az: number, el: number, off = 0) => S(dir(az, el), off);
  const E = 1.08, low = open ? -0.5 : -0.98, brow = (a: number) => (Math.abs(a) < E ? 0.34 - 0.12 * (a / E) ** 4 : 0.22), lip = (a: number) => -0.3 + 0.12 * (a / E) ** 4, tau = Math.PI * 2;
  k.in([0.07, 0.67, 0], [0, 0, 0], () => {
    k.sheet((u, v) => { const a = (u - 0.5) * tau; return P(a, brow(a) + (Math.PI / 2 - 0.001 - brow(a)) * v); }, 48, 14, -0.007, A);
    k.sheet((u, v) => P(E + u * (tau - 2 * E), low + (0.22 - low) * v), 34, 14, -0.007, A);
    if (!open) k.sheet((u, v) => { const a = (u - 0.5) * 2 * E; return P(a, low + (lip(a) - low) * v); }, 26, 10, -0.007, A);
    // Stripe over the top and a swoosh on each side
    k.sheet((u, v) => { const t = 0.42 + u * 2.35; return S(V(Math.cos(t), Math.sin(t), (v - 0.5) * 0.42), 0.0022); }, 28, 5, 0.002, D);
    for (const z of [-1, 1]) { k.sheet((u, v) => P(z * (1.2 + u * 1.25), -0.52 + 0.62 * u + (v - 0.5) * (0.46 - 0.3 * u), 0.0022), 18, 6, -z * 0.002, D); k.sheet((u, v) => P(z * (1.25 + u * 1.0), -0.78 + 0.45 * u + (v - 0.5) * (0.13 - 0.06 * u), 0.0022), 14, 4, -z * 0.002, fin(0x17181c, 0.25)); }
    k.ball([-0.004, 0.0, 0], 0.112, open ? fin(0x9a6f50, 0.6) : dark, [1.02, 1.05, 0.92], 22); // what's inside
    const ring: P3[] = []; for (let i = 0; i <= 40; i++) { const t = (i / 40) * tau, s = Math.sin(t), cc = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.55 * E; const p = P(cc, s >= 0 ? -0.02 + (brow(cc) + 0.02) * Math.abs(s) ** 0.55 : -0.02 + (lip(cc) + 0.02) * Math.abs(s) ** 0.55, 0.0005); ring.push([p.x, p.y, p.z]); }
    if (!open) k.pipe(ring, 0.0042, dark, { seg: 80, ring: 6 }); else k.sheet((u, v) => { const a = (u - 0.5) * 2 * E; return P(a, brow(a) - 0.02 + v * 0.05, 0.002); }, 26, 2, -0.004, dark);
    if (mx || open) {
      // Goggles: frame, foam, a curved lens and the strap round the back
      const g = (az: number, el: number, off: number) => { const p = P(az, el, off); p.x -= 0.018; return p; };
      k.sheet((u, v) => { const a = (u - 0.5) * 2 * 1.0, e = 0.235 - 0.05 * a ** 4, f = -0.245 + 0.05 * a ** 4 + 0.13 * Math.exp(-((a / 0.16) ** 2)); return g(a, f + (e - f) * v, 0.0); }, 30, 10, -0.012, fin(c.helmetB, 0.4));
      k.sheet((u, v) => { const a = (u - 0.5) * 2 * 0.88, e = 0.185 - 0.05 * a ** 4, f = -0.185 + 0.05 * a ** 4 + 0.11 * Math.exp(-((a / 0.16) ** 2)); return g(a, f + (e - f) * v, 0.005); }, 30, 10, -0.003, lens);
      k.sheet((u, v) => P(1.0 + u * (tau - 2.0), -0.02 + (v - 0.5) * 0.3, 0.004), 34, 4, -0.003, (_, v) => (Math.abs(v - 0.5) < 0.22 ? D : dark));
      if (open) k.loft([{ at: [0.03, -0.04, 0], w: 0.092, h: 0.1, dn: 0.09 }, { at: [0.02, -0.09, 0], w: 0.09, h: 0.098, dn: 0.08 }, { at: [0.0, -0.15, 0], w: 0.07, h: 0.07 }], fin(c.topA, 0.9, 0, SKIN.cloth), { sub: 4, ring: 24 }); // neck warmer pulled up
    } else {
      k.sheet((u, v) => { const a = (u - 0.5) * 2 * (E + 0.06); return P(a, lip(a) - 0.03 + (brow(a) - lip(a) + 0.06) * v, 0.0035); }, 32, 12, -0.003, lens); for (const z of [-1, 1]) { const p = P(z * (E + 0.1), 0.02, 0.002); k.ball([p.x, p.y, p.z], 0.016, dark, [1, 1, 0.5], 12); }
    }
    if (!open) { k.sheet((u, v) => P((u - 0.5) * 0.62, -0.72 + 0.24 * v, 0.002), 12, 4, -0.003, dark); if (k.q > 0.7) for (let i = 0; i < 5; i++) { const a = P(-0.27, -0.7 + i * 0.05, 0.0045), b = P(0, -0.7 + i * 0.05, 0.0045), d = P(0.27, -0.7 + i * 0.05, 0.0045); k.pipe([[a.x, a.y, a.z], [b.x, b.y, b.z], [d.x, d.y, d.z]], 0.0015, A, { seg: 8, ring: 5 }); } for (const z of [-1, 1]) k.sheet((u, v) => P(z * (0.5 + u * 0.4), -0.66 + 0.16 * v + 0.05 * u, 0.002), 8, 3, -z * 0.003, dark); }
    if (mx || adv) { // peak, with a raised rib and side bolts
      const long = mx ? 0.135 : 0.105;
      k.sheet((u, v) => { const s = 2 * u - 1, p = P(s * 1.0, 0.72 - 0.26 * s * s, 0.006), out = v * long * (1 - 0.32 * s * s); p.x += out; p.y += out * (mx ? 0.2 : 0.06) + 0.008 * v - 0.02 * v * s * s + 0.006 * Math.max(0, 1 - Math.abs(s) * 5) * Math.sin(Math.PI * Math.min(1, v + 0.15)); p.z *= 1 - 0.16 * v; return p; }, 26, 10, 0.004, (u) => (Math.abs(u - 0.5) < 0.13 ? A : D));
      for (const z of [-1, 1]) { const p = P(z * 1.02, 0.45, 0.006); k.ball([p.x, p.y, p.z], 0.012, dark, [1, 1, 0.6], 10); }
    }
    if (full) k.loft([{ at: [-0.1, 0.108, 0], w: 0.03, h: 0.004 }, { at: [-0.145, 0.082, 0], w: 0.062, h: 0.012 }, { at: [-0.185, 0.045, 0], w: 0.056, h: 0.008 }], D, { sub: 5, ring: 18 });
  });
}
