import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp } from './math';
import { InjuryLog, type Region, type Struck } from './injuries';
import { boxHit, type World } from './world';

/**
 * The rider once thrown: 13 rigid bodies joined by 12 joints with human ranges of motion.
 * Joints are solved by position (XPBD) in the same 960 Hz substeps as the bike. Contacts are
 * springs and dampers with the stiffness of padded flesh, bone and helmet liner, so the forces
 * are real newtons, and the injury log reads them directly.
 *
 * Every body's local frame lines up with the world when standing: x forward, y up, z right.
 */
export interface Body {
  x: Vector3; q: Quaternion; v: Vector3; w: Vector3; m: number;
  inv: Vector3; // inverse principal inertia
  px: Vector3; pq: Quaternion; f: Vector3; t: Vector3;
}
export const PARTS = ['pelvis', 'chest', 'head', 'upperL', 'upperR', 'foreL', 'foreR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'] as const;
export type Part = (typeof PARTS)[number];
const P = Object.fromEntries(PARTS.map((n, i) => [n, i])) as Record<Part, number>;

/** Mass share, then half-extents-ish [length, radius] for inertia. */
const SHAPE: Record<string, [number, number, number]> = {
  pelvis: [0.15, 0.2, 0.14], chest: [0.33, 0.42, 0.15], head: [0.085, 0.2, 0.12], upper: [0.028, 0.31, 0.05], fore: [0.0225, 0.34, 0.042],
  thigh: [0.107, 0.45, 0.08], shin: [0.045, 0.45, 0.055], foot: [0.015, 0.2, 0.05],
};
export const LIMB = { upper: 0.31, fore: 0.29, thigh: 0.45, shin: 0.45 };

interface Joint {
  a: number; b: number; ra: Vector3; rb: Vector3;
  /** Middle of the comfortable range, child relative to parent. */
  mid: Quaternion;
  hinge?: [number, number]; cone: number; twist: number;
  /** Muscle: spring toward `rest` while conscious (N m/rad). */
  muscle: number; rest: Quaternion;
  region: Region;
  force: number; moment: number; pull: Vector3; /** Torque on the child from the end of the range, world (N m). */ turn: Vector3;
  /** Stiffness at the end of the range (N m/rad). */
  stop: number;
  /** Extra range so a riding pose never starts past a limit; fades away. [swing or hinge, twist] */
  slack: [number, number];
}
interface Ball { body: number; at: Vector3; r: number; region: Region; k: number; mEff: number; c: number; clear: boolean }

/** What the ragdoll needs of the bike, to hit it and shove it. */
export interface Hull {
  pos: Vector3; quat: Quaternion;
  capsules: readonly { a: Vector3; b: Vector3; r: number; soft?: boolean }[];
  pointVel(p: Vector3, out: Vector3): Vector3;
  addForce(f: Vector3, at: Vector3): void;
}
/** Joint positions in world space to start from. */
export interface StartPose { hip: Vector3; chest: Vector3; right: Vector3; hands: [Vector3, Vector3]; feet: [Vector3, Vector3] }

/** How far armour, muscle and helmet liner squash before they're working fully (m). */
const PAD = 0.022;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const G = 9.81;
const rotZ = (a: number) => new Quaternion().setFromAxisAngle(V(0, 0, 1), a);

export class Ragdoll {
  bodies: Body[] = [];
  joints: Joint[] = [];
  readonly log: InjuryLog;
  time = 0;
  /** 1 = braced, 0 = limp. */
  tone = 1;
  resting = false;
  private still = 0;
  /** 0..1, how much the rider is reaching out to break the fall. */
  private brace = 0;
  private balls: Ball[] = [];
  private pairs: [Ball, Ball][] = [];

  constructor(mass: number, start: StartPose, vel: Vector3, spin: Vector3, about: Vector3) {
    this.log = new InjuryLog(vel.length());
    for (const n of PARTS) {
      const [share, len, r] = SHAPE[n.replace(/[LR]$/, '')], m = share * mass;
      const long = m * ((len * len) / 12 + (r * r) / 4) * 1.15, round = m * r * r * 0.6;
      const I = n.startsWith('foot') ? V(round, long, long) : V(long, round, long);
      this.bodies.push({ x: V(), q: new Quaternion(), v: V(), w: V(), m, inv: V(1 / I.x, 1 / I.y, 1 / I.z), px: V(), pq: new Quaternion(), f: V(), t: V() });
    }
    const joint = (a: Part, b: Part, ra: Vector3, rb: Vector3, region: Region, o: { mid?: number; hinge?: [number, number]; cone?: number; twist?: number; muscle: number; rest?: number }) =>
      this.joints.push({ a: P[a], b: P[b], ra, rb, mid: rotZ(o.mid ?? 0), hinge: o.hinge, cone: o.cone ?? 0, twist: o.twist ?? 0, muscle: o.muscle, rest: rotZ(o.rest ?? o.mid ?? 0), region, force: 0, moment: 0, pull: V(), turn: V(), stop: region === 'neck' ? 150 : 700, slack: [-1, -1] });
    joint('pelvis', 'chest', V(0, 0.1, 0), V(0, -0.17, 0), 'spine', { mid: -0.25, cone: 0.6, twist: 0.5, muscle: 90 });
    joint('chest', 'head', V(0.03, 0.25, 0), V(-0.04, -0.15, 0), 'neck', { mid: -0.3, cone: 1.0, twist: 1.1, muscle: 22, rest: 0 });
    for (const [s, z] of [['L', -1], ['R', 1]] as const) {
      const u = LIMB.upper / 2, f = LIMB.fore / 2, t = LIMB.thigh / 2, k = LIMB.shin / 2;
      joint('chest', `upper${s}`, V(0, 0.2, 0.185 * z), V(0, u, 0), `shoulder${s}`, { mid: 0.9, cone: 1.75, twist: 1.7, muscle: 22, rest: 0.8 });
      joint(`upper${s}`, `fore${s}`, V(0, -u, 0), V(0, f, 0), `elbow${s}`, { hinge: [0.05, 2.5], muscle: 14, rest: 1.2 });
      joint('pelvis', `thigh${s}`, V(0, -0.04, 0.1 * z), V(0, t, 0), `hip${s}`, { mid: 0.75, cone: 1.25, twist: 0.7, muscle: 55, rest: 0.8 });
      joint(`thigh${s}`, `shin${s}`, V(0, -t, 0), V(0, k, 0), `knee${s}`, { hinge: [-2.4, -0.03], muscle: 32, rest: -1.0 });
      joint(`shin${s}`, `foot${s}`, V(0, -k, 0), V(-0.05, 0.055, 0), `ankle${s}`, { cone: 0.55, twist: 0.4, muscle: 10 });
    }
    this.shape(start);
    for (const b of this.bodies) { b.v.copy(_a.copy(b.x).sub(about)).cross(spin).negate().add(vel); b.w.copy(spin); }

    const ball = (body: Part, at: Vector3, r: number, region: Region, k: number) => {
      const b = this.bodies[P[body]], mEff = 1 / (1 / b.m + at.lengthSq() * Math.max(b.inv.x, b.inv.z) * 0.8);
      const o: Ball = { body: P[body], at, r, region, k, mEff, c: Math.min(1.5 * Math.sqrt(k * b.m), (0.75 * mEff) * 960), clear: false };
      this.balls.push(o); return o;
    };
    const head = ball('head', V(), 0.145, 'head', 170000);
    ball('head', V(0.07, -0.07, 0), 0.085, 'jaw', 120000);
    const torso = [ball('chest', V(0.03, 0.02, -0.07), 0.12, 'ribsL', 32000), ball('chest', V(0.03, 0.02, 0.07), 0.12, 'ribsR', 32000), ball('chest', V(0.02, -0.15, 0), 0.115, 'belly', 25000)];
    ball('chest', V(-0.03, 0.08, 0), 0.12, 'back', 50000); ball('chest', V(-0.035, -0.12, 0), 0.11, 'spine', 50000);
    ball('pelvis', V(0, -0.02, -0.07), 0.125, 'hipL', 80000); ball('pelvis', V(0, -0.02, 0.07), 0.125, 'hipR', 80000); ball('pelvis', V(-0.065, -0.075, 0), 0.085, 'tail', 60000);
    const knees: Ball[] = [];
    for (const [s, z] of [['L', -1], ['R', 1]] as const) {
      ball('chest', V(0, 0.18, 0.165 * z), 0.072, `shoulder${s}`, 40000);
      ball(`upper${s}`, V(0, -LIMB.upper / 2, 0), 0.046, `elbow${s}`, 60000);
      ball(`upper${s}`, V(0, 0, 0), 0.044, `arm${s}`, 40000); ball(`fore${s}`, V(0, -0.02, 0), 0.04, `forearm${s}`, 40000);
      const hand = ball(`fore${s}`, V(0, -0.19, 0), 0.045, `wrist${s}`, 38000);
      ball(`thigh${s}`, V(0, 0, 0), 0.085, `thigh${s}`, 60000);
      const knee = ball(`thigh${s}`, V(0, -LIMB.thigh / 2, 0), 0.066, `knee${s}`, 70000);
      ball(`shin${s}`, V(0, -0.02, 0), 0.055, `shin${s}`, 65000);
      const toe = ball(`foot${s}`, V(0.1, -0.025, 0), 0.035, `foot${s}`, 40000);
      ball(`foot${s}`, V(-0.08, -0.02, 0), 0.042, `ankle${s}`, 45000);
      for (const t of [...torso, head]) { this.pairs.push([hand, t], [knee, t], [toe, t]); }
      knees.push(knee);
    }
    this.pairs.push([knees[0], knees[1]]);
  }

  /** Pose the bodies from joint positions, elbows and knees by two-bone reach. */
  private shape(s: StartPose) {
    const up = V().copy(s.chest).sub(s.hip).normalize(), basis = (y: Vector3, zHint: Vector3) => {
      const x = V().copy(y).cross(zHint).normalize(), z = V().copy(x).cross(y);
      return new Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, z));
    };
    const torsoQ = basis(up, s.right), set = (n: Part, x: Vector3, q: Quaternion) => { this.bodies[P[n]].x.copy(x); this.bodies[P[n]].q.copy(q); };
    const local = (n: Part, x: number, y: number, z: number) => V(x, y, z).applyQuaternion(this.bodies[P[n]].q).add(this.bodies[P[n]].x);
    set('pelvis', s.hip, torsoQ);
    set('chest', local('pelvis', 0, 0.27, 0), torsoQ);
    const fwd = V().copy(V(0, 1, 0)).cross(s.right).normalize(), level = basis(V(0, 1, 0).addScaledVector(fwd, 0.2).normalize(), s.right);
    set('head', local('chest', 0.03, 0.25, 0).sub(V(-0.04, -0.15, 0).applyQuaternion(level)), level);
    ([['L', -1], ['R', 1]] as const).forEach(([k, z], i) => {
      const chain = (upper: Part, lower: Part, from: Vector3, to: Vector3, l1: number, l2: number, pole: Vector3, bend: number) => {
        const d = V().copy(to).sub(from), len = clamp(d.length(), 0.1, (l1 + l2) * 0.995); d.normalize();
        const along = (l1 * l1 - l2 * l2 + len * len) / (2 * len), off = Math.sqrt(Math.max(1e-6, l1 * l1 - along * along));
        pole.addScaledVector(d, -pole.dot(d)).normalize();
        const mid = V().copy(from).addScaledVector(d, along).addScaledVector(pole, off), end = V().copy(from).addScaledVector(d, len);
        const y1 = V().copy(from).sub(mid).normalize(), y2 = V().copy(mid).sub(end).normalize();
        // Hinge axis: the lower limb folds toward +x (elbow) or -x (knee) about it.
        const x = V().copy(y2).negate().addScaledVector(y1, y2.dot(y1)).multiplyScalar(bend).normalize(), hinge = x.clone().cross(y1).normalize();
        set(upper, V().copy(from).add(mid).multiplyScalar(0.5), basis(y1, hinge));
        set(lower, V().copy(mid).add(end).multiplyScalar(0.5), basis(y2, hinge));
        return end;
      };
      const out = V().copy(s.right).multiplyScalar(z);
      chain(`upper${k}`, `fore${k}`, local('chest', 0, 0.2, 0.185 * z), s.hands[i], LIMB.upper, LIMB.fore, V().copy(out).addScaledVector(fwd, -0.45), 1);
      const ankle = chain(`thigh${k}`, `shin${k}`, local('pelvis', 0, -0.04, 0.1 * z), s.feet[i], LIMB.thigh, LIMB.shin, V().copy(fwd).addScaledVector(out, 0.28), -1);
      const q = this.bodies[P[`shin${k}`]].q;
      set(`foot${k}`, ankle.sub(V(-0.05, 0.055, 0).applyQuaternion(q)), q);
    });
  }

  step(h: number, world: World, hull?: Hull) {
    if (this.resting) {
      const at = this.bodies[P.chest].x;
      if (!world.traffic?.movers.some((m) => Math.hypot(m.x - at.x, m.z - at.z) < 5 && Math.hypot(m.vx, m.vz) > 0.5)) return;
      this.resting = false; this.still = 0;
    }
    this.time += h;
    const bs = this.bodies;
    for (const b of bs) { b.f.set(0, -G * b.m, 0); b.t.set(0, 0, 0); }
    this.contacts(h, world, hull);
    this.muscles();
    const head = bs[P.head], hv = _hv.copy(head.v);
    for (const b of bs) {
      b.v.addScaledVector(b.f, h / b.m);
      const s = b.v.lengthSq(); if (s > 1) b.v.multiplyScalar(1 - 0.0022 * Math.sqrt(s) * h); // air
      b.w.addScaledVector(this.invI(b, b.t, _a), h);
      const w = b.w.length(); if (w > 45) b.w.multiplyScalar(45 / w);
      b.px.copy(b.x); b.pq.copy(b.q);
      b.x.addScaledVector(b.v, h);
      turn(b.q, b.w, h);
    }
    for (const j of this.joints) { j.moment = 0; j.pull.set(0, 0, 0); j.turn.set(0, 0, 0); }
    for (let n = 0; n < 3; n++) for (const j of this.joints) this.pin(j, h);
    for (const j of this.joints) { j.force = j.pull.length(); this.limit(j, h); }
    for (const b of bs) {
      b.v.copy(b.x).sub(b.px).divideScalar(h);
      _q.copy(b.pq).conjugate().premultiply(b.q);
      b.w.set(_q.x, _q.y, _q.z).multiplyScalar((_q.w < 0 ? -2 : 2) / h);
    }
    // Flesh, tendons and clenched muscle soak up joint motion.
    const drag = 1 - Math.exp(-h * (14 + 16 * this.tone));
    for (const j of this.joints) {
      const a = bs[j.a], b = bs[j.b], rel = _a.copy(b.w).sub(a.w), s = rel.length();
      if (s < 1e-5) continue;
      const n = _n.copy(rel).divideScalar(s), wa = this.spinMass(a, n), wb = this.spinMass(b, n), p = (s * drag) / (wa + wb);
      a.w.add(this.invI(a, _b.copy(n).multiplyScalar(p), _c)); b.w.sub(this.invI(b, _b.copy(n).multiplyScalar(p), _c));
      if (j.region !== 'neck') this.log.joint(j.region, j.moment, h);
    }
    // What the neck feels, along it and in each way it can bend.
    const nk = this.joints[1], cq = _qi.copy(bs[nk.a].q).conjugate(), pl = _a.copy(nk.pull).applyQuaternion(cq), tn = _b.copy(nk.turn).applyQuaternion(cq);
    this.log.neck(pl.y, -tn.z, tn.x, tn.y, h);
    // Knocked-out riders go limp; everyone relaxes once the tumble is over.
    this.log.head(_a.copy(head.v).sub(hv).divideScalar(h).addScaledVector(UP, G).length() / G, h);
    const floor = this.log.out ? 0 : clamp(1.4 - this.time * 0.35, 0.25, 1);
    this.tone += (floor - this.tone) * Math.min(1, h * 6);
    let fast = 0; for (const b of bs) fast = Math.max(fast, b.v.lengthSq(), b.w.lengthSq() * 0.02);
    this.still = fast < 0.012 ? this.still + h : 0;
    if (this.still > 0.6) { this.resting = true; for (const b of bs) { b.v.set(0, 0, 0); b.w.set(0, 0, 0); } }
    this.log.track(this.time, bs[P.chest], this.resting);
  }

  /** Inverse world inertia times v. */
  private invI(b: Body, v: Vector3, out: Vector3) {
    return out.copy(v).applyQuaternion(_qi.copy(b.q).conjugate()).multiply(b.inv).applyQuaternion(b.q);
  }
  private spinMass(b: Body, n: Vector3) {
    _s.copy(n).applyQuaternion(_qi.copy(b.q).conjugate());
    return _s.x * _s.x * b.inv.x + _s.y * _s.y * b.inv.y + _s.z * _s.z * b.inv.z;
  }

  /** Keep the two halves of a joint together. */
  private pin(j: Joint, h: number) {
    const a = this.bodies[j.a], b = this.bodies[j.b];
    const ra = _ra.copy(j.ra).applyQuaternion(a.q), rb = _rb.copy(j.rb).applyQuaternion(b.q);
    const gap = _d.copy(b.x).add(rb).sub(a.x).sub(ra), c = gap.length();
    if (c < 1e-8) return;
    const n = gap.divideScalar(c), na = _u.copy(ra).cross(n), nb = _w.copy(rb).cross(n);
    const wa = 1 / a.m + this.spinMass(a, na), wb = 1 / b.m + this.spinMass(b, nb), p = c / (wa + wb);
    a.x.addScaledVector(n, p / a.m); b.x.addScaledVector(n, -p / b.m);
    turn(a.q, this.invI(a, na, _c), p); turn(b.q, this.invI(b, nb, _c), -p);
    j.pull.addScaledVector(n, p / (h * h));
  }

  /** Rotate the pair by `angle` about the world axis n, shared by inertia. Soft: `k` N m/rad. */
  private twistBack(a: Body, b: Body, n: Vector3, angle: number, k: number, h: number, felt?: Vector3) {
    k *= 1 + (angle / 0.25) ** 2; // ligaments tighten the further they stretch
    const p = angle / (this.spinMass(a, n) + this.spinMass(b, n) + 1 / (k * h * h));
    turn(a.q, this.invI(a, n, _c), p); turn(b.q, this.invI(b, n, _c), -p);
    felt?.addScaledVector(n, -p / (h * h));
    return Math.abs(p) / (h * h);
  }

  /** How far past the limit, less the slack the starting pose needed. */
  private past(j: Joint, i: 0 | 1, over: number, h: number) {
    j.slack[i] = j.slack[i] < 0 ? Math.abs(over) : Math.max(0, j.slack[i] - 1.5 * h);
    return Math.sign(over) * Math.max(0, Math.abs(over) - j.slack[i]);
  }

  private limit(j: Joint, h: number) {
    const a = this.bodies[j.a], b = this.bodies[j.b];
    if (j.hinge) {
      const za = _u.set(0, 0, 1).applyQuaternion(a.q), zb = _w.set(0, 0, 1).applyQuaternion(b.q);
      const off = _n.copy(za).cross(zb), s = off.length();
      if (s > 1e-5) j.moment += this.twistBack(a, b, off.divideScalar(s), Math.asin(Math.min(1, s)), 2500, h);
      const r = _q.copy(a.q).conjugate().multiply(b.q);
      let ang = 2 * Math.atan2(r.z, r.w); if (ang > Math.PI) ang -= 2 * Math.PI; if (ang < -Math.PI) ang += 2 * Math.PI;
      const over = this.past(j, 0, ang < j.hinge[0] ? ang - j.hinge[0] : ang > j.hinge[1] ? ang - j.hinge[1] : 0, h);
      if (over) j.moment += this.twistBack(a, b, _n.set(0, 0, 1).applyQuaternion(a.q), over, j.stop, h);
      return;
    }
    // Swing away from the middle of the range, and twist about the limb.
    const frame = _q2.copy(a.q).multiply(j.mid), r = _q.copy(frame).conjugate().multiply(b.q);
    if (r.w < 0) r.set(-r.x, -r.y, -r.z, -r.w);
    const tw = _q3.set(0, r.y, 0, r.w), tl = Math.hypot(r.y, r.w) || 1; tw.set(0, r.y / tl, 0, r.w / tl);
    const twist = 2 * Math.atan2(tw.y, tw.w), sw = r.multiply(tw.conjugate()), sl = Math.hypot(sw.x, sw.y, sw.z), swing = 2 * Math.atan2(sl, Math.abs(sw.w));
    const wide = this.past(j, 0, Math.max(0, swing - j.cone), h), turned = this.past(j, 1, Math.sign(twist) * Math.max(0, Math.abs(twist) - j.twist), h);
    if (wide && sl > 1e-6) j.moment += this.twistBack(a, b, _n.set(sw.x, sw.y, sw.z).multiplyScalar((sw.w < 0 ? -1 : 1) / sl).applyQuaternion(frame), wide, j.stop, h, j.turn);
    if (turned) j.moment += this.twistBack(a, b, _n.set(0, 1, 0).applyQuaternion(b.q), turned, j.stop * 0.6, h, j.turn);
  }

  /** A braced rider curls up: weak springs toward a tucked pose. */
  private muscles() {
    if (this.tone < 0.02) return;
    // Going down face or head first, arms go out in front of the helmet and the chin tucks in.
    const c = this.bodies[P.chest], up = _u.set(0, 1, 0).applyQuaternion(c.q), nose = _w.set(1, 0, 0).applyQuaternion(c.q);
    const want = this.log.out ? 0 : clamp(0.75 - up.y - Math.max(0, nose.y) * 1.2, 0, 1) * clamp((this.time - 0.12) * 6, 0, 1) * clamp(c.v.length() / 2, 0, 1); this.brace += (want - this.brace) * 0.02;
    for (const j of this.joints) {
      const a = this.bodies[j.a], b = this.bodies[j.b];
      const arm = j.region.startsWith('shoulder') ? 1 : j.region.startsWith('elbow') ? 2 : j.region === 'neck' ? 3 : 0, by = arm ? this.brace : 0;
      const e = _q.copy(a.q).multiply(by > 0.01 ? _q3.copy(j.rest).slerp(CATCH[arm], by) : j.rest).multiply(_q2.copy(b.q).conjugate()); // from where it is to where it wants to be
      const t = _a.set(e.x, e.y, e.z).multiplyScalar((e.w < 0 ? -2 : 2) * j.muscle * (1 + by * 3) * this.tone);
      b.t.add(t); a.t.sub(t);
    }
  }

  private contacts(h: number, world: World, hull?: Hull) {
    const c0 = this.bodies[P.chest].x, trees = world.obstaclesNear?.(c0.x, c0.z), cars = world.traffic?.movers;
    if (hull) _hq.copy(hull.quat).conjugate();
    for (const o of this.balls) {
      const b = this.bodies[o.body], r = _r.copy(o.at).applyQuaternion(b.q), p = _p.copy(b.x).add(r);
      const y = world.heightAt(p.x, p.z);
      if (p.y - y < o.r) {
        const n = world.normalAt(p.x, p.z, _n), s = world.surfaceAt(p.x, p.z), depth = Math.min(0.12, (o.r - (p.y - y)) * n.y);
        // Loose ground gives, tarmac doesn't.
        const give = s.loose < 0.1 ? 1 : 1 / (1 + (o.k * (0.5 + s.loose)) / 220000);
        const v = _v.copy(r).cross(b.w).negate().add(b.v);
        const slid = this.push(o, b, r, n, v, depth, give, 0.32 + 0.3 * s.mu, h, s.loose < 0.1 ? 'road' : 'dirt');
        this.log.scrape(o.region, slid, s.loose < 0.1 ? 1 : s.name === 'Gravel' ? 0.8 : s.name === 'Grass' ? 0.12 : 0.35);
      }
      if (trees) for (const t of trees) {
        const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz);
        if (d >= t.r + o.r || d < 1e-4 || p.y > world.heightAt(t.x, t.z) + t.h) continue;
        this.push(o, b, r, _n.set(dx / d, 0, dz / d), _v.copy(r).cross(b.w).negate().add(b.v), Math.min(0.12, t.r + o.r - d), 1, 0.5, h, 'wood');
      }
      if (cars) for (const m of cars) if (boxHit(m, p.x, p.y, p.z, o.r, _hit)) {
        const v = _v.copy(r).cross(b.w).negate().add(b.v); v.x -= m.vx; v.z -= m.vz;
        this.push(o, b, r, _n.set(_hit[0], _hit[1], _hit[2]), v, Math.min(0.12, _hit[3]), 0.5, 0.4, h, 'metal'); // panels give a little
      }
      if (hull) this.hitBike(o, b, r, p, hull, h);
    }
    for (const [i, k] of this.pairs) {
      const a = this.bodies[i.body], b = this.bodies[k.body], ra = _ra.copy(i.at).applyQuaternion(a.q), rb = _rb.copy(k.at).applyQuaternion(b.q);
      const n = _n.copy(a.x).add(ra).sub(b.x).sub(rb), d = n.length(), deep = i.r + k.r - d;
      if (deep <= 0 || d < 1e-5) continue;
      n.divideScalar(d);
      const vn = _v.copy(ra).cross(a.w).negate().add(a.v).sub(_u.copy(rb).cross(b.w).negate().add(b.v)).dot(n);
      const f = _f.copy(n).multiplyScalar(clamp(14000 * Math.min(deep, 0.08) - 0.4 * Math.min(i.mEff, k.mEff) * 960 * 0.4 * vn, 0, 1500));
      a.f.add(f); a.t.add(_c.copy(ra).cross(f)); b.f.sub(f); b.t.sub(_c.copy(rb).cross(f));
    }
  }

  /** Spring, damper and friction at one contact. Returns the energy scrubbed off (J). */
  private push(o: Ball, b: Body, r: Vector3, n: Vector3, v: Vector3, depth: number, give: number, mu: number, h: number, on: Struck, hull?: Hull) {
    const vn = v.dot(n), fn = Math.max(0, o.k * give * depth - o.c * Math.sqrt(give) * Math.min(1, depth / PAD) * vn); // padding and flesh only push back once they're squashed
    if (!fn) return 0;
    const vt = v.addScaledVector(n, -vn), s = vt.length(), ft = Math.min(mu * fn, (0.45 * o.mEff * s) / h);
    const f = _f.copy(n).multiplyScalar(fn); if (s > 1e-4) f.addScaledVector(vt, -ft / s);
    b.f.add(f); b.t.add(_c.copy(r).cross(f));
    this.log.hit(o.region, fn, on, b.x.x + r.x, b.x.y + r.y, b.x.z + r.z);
    if (hull) hull.addForce(_a.copy(f).negate(), _b.copy(b.x).add(r));
    return ft * s * h;
  }

  private hitBike(o: Ball, b: Body, r: Vector3, p: Vector3, hull: Hull, h: number) {
    const l = _u.copy(p).sub(hull.pos);
    if (l.lengthSq() > 4) { o.clear = true; return; }
    l.applyQuaternion(_hq);
    let touching = false;
    for (const c of hull.capsules) {
      const ab = _w.copy(c.b).sub(c.a), t = clamp(_d.copy(l).sub(c.a).dot(ab) / ab.lengthSq(), 0, 1), n = _d.copy(l).sub(c.a).addScaledVector(ab, -t), d = n.length();
      if (d >= c.r + o.r || d < 1e-5) continue;
      touching = true;
      n.divideScalar(d).applyQuaternion(hull.quat);
      if (!o.clear) { // still in the saddle: ease apart before it counts as a hit
        const f = _f.copy(n).multiplyScalar(Math.min(260, 6000 * (c.r + o.r - d)));
        b.f.add(f); b.t.add(_c.copy(r).cross(f)); hull.addForce(_a.copy(f).negate(), p);
        continue;
      }
      const v = _v.copy(r).cross(b.w).negate().add(b.v).sub(hull.pointVel(p, _hp));
      this.push(o, b, r, n, v, Math.min(0.12, c.r + o.r - d), c.soft ? 0.12 : 0.7, 0.35, h, c.soft ? 'dirt' : 'metal', hull);
    }
    if (!touching) o.clear = true;
  }
}

/** Rotate q by the small world rotation v * s. */
function turn(q: Quaternion, v: Vector3, s: number) {
  const x = v.x * s * 0.5, y = v.y * s * 0.5, z = v.z * s * 0.5, { x: a, y: b, z: c, w: d } = q;
  q.set(a + x * d + y * c - z * b, b + y * d + z * a - x * c, c + z * d + x * b - y * a, d - x * a - y * b - z * c).normalize();
}

/** Where shoulder, elbow and neck go to break a fall. */
const CATCH = [rotZ(0), rotZ(2.35), rotZ(0.75), rotZ(-0.6)];
const _hit = [0, 0, 0, 0];
const UP = V(0, 1, 0), _m = new Matrix4();
const _a = V(), _b = V(), _c = V(), _d = V(), _f = V(), _n = V(), _p = V(), _r = V(), _s = V(), _u = V(), _v = V(), _w = V(), _ra = V(), _rb = V(), _hv = V(), _hp = V();
const _q = new Quaternion(), _q2 = new Quaternion(), _q3 = new Quaternion(), _qi = new Quaternion(), _hq = new Quaternion();
