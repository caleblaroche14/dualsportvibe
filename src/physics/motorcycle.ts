import { Matrix4, Quaternion, Vector3 } from 'three';
import type { BikeSpec, WheelSpec } from './specs';
import type { Surface, World } from './world';
import { boxHit, SURFACES } from './world';
import { press, slick } from './mud';
import { Ragdoll } from './ragdoll';
import { seat } from './seat';
import { Drivetrain } from './drivetrain';
import { stepTyre, type TyreResult, type TyreState } from './tyre';
import { SPORT, RiderBrain, type Assists, type RiderInput } from './rider';
import { approach, clamp, smoothstep } from './math';
import { Damage } from './damage';

const G = 9.81;
const AIR = 1.2;
export const SUBSTEPS_PER_SECOND = 960;

export class Wheel {
  /** Suspension compression from full extension, m. */
  x: number;
  xd = 0;
  /** Spin, + = rolling forward, rad/s. */
  omega = 0;
  /** Accumulated spin angle for rendering. */
  angle = 0;
  tyre: TyreState = { zx: 0, zy: 0 };
  /** Normal load, N. 0 = in the air. */
  load = 0;
  /** Patch velocity over the ground: forward, right. */
  vx = 0;
  vy = 0;
  rho = 0;
  slipX = 0;
  fx = 0;
  fy = 0;
  mu = 0.9;
  peakSlipX = 0.17;
  /** 0..1, soil heaped up in front of a dragged tyre. */
  heap = 0;
  surface: Surface = SURFACES[0];
  /** How far it has sunk into soft ground, and how deep the water is there (m). */
  sink = 0; water = 0;
  /** Push from mud and water: along and across, N. */
  tugX = 0; tugY = 0;
  contact = new Vector3();
  normal = new Vector3(0, 1, 0);
  hub = new Vector3();
  constructor(public spec: WheelSpec) { this.x = spec.sag; }
}

interface BodyPoint { p: Vector3; r: number; crash: boolean }

export type CrashReason = '' | 'Lowside' | 'Highside' | 'Went over the bars' | 'Looped out' | 'Hit the ground' | 'Hit a tree' | 'Hit a wall' | 'Hit a fence' | 'Hit a rock' | 'Hit another rider' | 'Hit by another rider' | 'Hit a car' | 'Hit a truck' | 'Hit by a car' | 'Hit by a truck' | 'Landed too hard';

/**
 * Motorcycle dynamics.
 *
 * Degrees of freedom: 6 chassis + steering + 2 suspension + 2 wheel spins +
 * crank + 3 rider point mass. Nothing holds the bike up: it stays upright the
 * way a real one does, by steering its contact patches under its mass.
 *
 * Wheels, steering and crank are "internal" motions, so whatever momentum they
 * gain is taken from the chassis. Gyroscopic precession, throttle-up / brake-
 * down pitch control in the air, and torque reaction all come from that.
 */
export class Motorcycle {
  // chassis (position = bike's centre of mass, rider excluded)
  pos = new Vector3();
  quat = new Quaternion();
  vel = new Vector3();
  omega = new Vector3();
  steer = 0; // + = right
  steerRate = 0;
  /** What the front wheel is pushing back through the bars, Nm (smoothed). */
  barLoad = 0;
  wheels: [Wheel, Wheel];
  drive: Drivetrain;
  rider = { pos: new Vector3(), vel: new Vector3(), attached: true };
  brain = new RiderBrain();
  assists: Assists = { ...SPORT };
  /** What crashes have bent. Being set down doesn't fix it. */
  readonly damage = new Damage();
  private bent?: RiderInput;

  // derived each step, read by the rider, HUD, audio
  forwardSpeed = 0;
  /** Lean of the combined centre of mass over the contact patches, + right. */
  lean = 0;
  leanRate = 0;
  /** Lean of the bike itself. */
  roll = 0;
  pitch = 0;
  pitchToGround = 0;
  pitchRate = 0;
  pendulumLength = 0.95;
  /** Unit horizontal forward. */
  heading = new Vector3(1, 0, 0);
  airTime = 0;
  /** Biggest body/suspension hit since last read, N. Consumers reset it. */
  impact = 0;
  /** Smoothed forward acceleration, m/s². */
  surge = 0;
  crashed: CrashReason = '';
  gripScale = 1;

  // geometry in the chassis frame (relative to the bike's CoM)
  readonly steerAxis = new Vector3();
  private steerForward = new Vector3();
  /** Point on the steering axis that slides with the fork. */
  private steerPivot = new Vector3();
  private rearHub = new Vector3();
  private forkOffset: number;
  private bodyPoints: BodyPoint[];
  /** Solid parts a thrown rider can hit, chassis frame. */
  readonly capsules: { a: Vector3; b: Vector3; r: number; soft?: boolean }[];
  /** The rider's body once they have left the bike. */
  ragdoll?: Ragdoll;

  // scratch
  private R = new Matrix4();
  private fwd = new Vector3();
  private up = new Vector3();
  private right = new Vector3();
  private F = new Vector3();
  private T = new Vector3();
  private acc = new Vector3();
  private alpha = new Vector3();
  private tyreOut: TyreResult = { fx: 0, fy: 0, rho: 0, slipX: 0 };
  private riderOver = 0;

  constructor(public spec: BikeSpec, public world: World) {
    this.wheels = [new Wheel(spec.front), new Wheel(spec.rear)];
    this.drive = new Drivetrain(spec.engine);
    const [cx, cy] = spec.com;
    const s = Math.sin(spec.rake), c = Math.cos(spec.rake);
    this.steerAxis.set(-s, c, 0);
    this.steerForward.set(c, s, 0);
    // Fork offset that yields the published trail.
    this.forkOffset = spec.front.radius * s - spec.trail * c;
    this.steerPivot.set(spec.wheelbase - cx, spec.front.radius - cy, 0)
      .addScaledVector(this.steerForward, -this.forkOffset)
      .addScaledVector(this.steerAxis, -spec.front.sag);
    this.rearHub.set(-cx, spec.rear.radius - cy - spec.rear.sag, 0);
    const [px, py] = spec.pegs ?? [0.6, 0.36];
    const pt = (x: number, y: number, z: number, r: number, crash = false): BodyPoint =>
      ({ p: new Vector3(x - cx, y - cy, z), r, crash });
    const bar = (a: [number, number, number], b: [number, number, number], r: number) => ({ a: this.toLocal(...a), b: this.toLocal(...b), r });
    const R1 = spec.front.radius, R2 = spec.rear.radius, wb = spec.wheelbase, sh = spec.seatHeight;
    this.capsules = [
      bar([0.5, 0.45, 0], [1.0, 0.5, 0], 0.17), bar([0.55, sh - 0.12, 0], [1.0, sh + 0.02, 0], 0.13), { ...bar([-0.35, sh - 0.02, 0], [0.45, sh - 0.12, 0], 0.09), soft: true },
      bar([wb - 0.38, 1.0, 0], [wb, R1, 0], 0.09), bar([0.95, 1.1, -0.38], [0.95, 1.1, 0.38], 0.03),
      bar([wb - R1 + 0.07, R1, 0], [wb + R1 - 0.07, R1, 0], 0.06), bar([wb, 0.08, 0], [wb, 2 * R1 - 0.08, 0], 0.06),
      bar([-R2 + 0.07, R2, 0], [R2 - 0.07, R2, 0], 0.07), bar([0, 0.08, 0], [0, 2 * R2 - 0.08, 0], 0.07),
    ];
    this.bodyPoints = [
      pt(0.93, 1.13, 0.41, 0.03, true), pt(0.93, 1.13, -0.41, 0.03, true),
      pt(px, py, 0.25, 0.02), pt(px, py, -0.25, 0.02),
      pt(0.74, 0.33, 0, 0.05), pt(0.95, 0.42, 0, 0.05),
      pt(1.0, 0.82, 0.2, 0.04, true), pt(1.0, 0.82, -0.2, 0.04, true),
      pt(-0.25, 0.86, 0, 0.05, true), pt(1.28, 1.0, 0, 0.05, true),
      pt(0.0, 0.34, 0.14, 0.03), pt(0.0, 0.34, -0.14, 0.03),
      pt(1.45, 0.36, 0.1, 0.03), pt(1.45, 0.36, -0.1, 0.03),
    ];
  }

  /** Tyre grip on the ground the bike is on, or about to reach within `seconds` round its present curve, whichever is worst. */
  gripAhead(seconds: number) {
    const g = this.spec.grip;
    let worst = Infinity;
    for (let i = 0; i <= 4; i++) {
      const t = (seconds * i) / 4, a = -this.omega.y * t / 2, c = Math.cos(a), n = Math.sin(a), { x, z } = this.vel;
      const s = this.world.surfaceAt(this.pos.x + (x * c - z * n) * t, this.pos.z + (x * n + z * c) * t);
      worst = Math.min(worst, s.mu * slick(this.world, s) * this.gripScale * (g ? g.hard + (g.loose - g.hard) * Math.min(1, s.loose * 2) : 1));
    }
    return worst;
  }

  get speed() { return this.vel.length(); }
  get airborne() { return this.wheels[0].load <= 0 && this.wheels[1].load <= 0; }
  get weightTransfer() {
    const [f, r] = this.wheels;
    return f.load + r.load > 1 ? f.load / (f.load + r.load) : 0.5;
  }

  /** Bike-frame point (see specs.ts) to chassis-local. */
  toLocal(x: number, y: number, z: number, out = new Vector3()) {
    return out.set(x - this.spec.com[0], y - this.spec.com[1], z);
  }

  /** Stand the bike up at a spot, facing `yaw` (0 = +x, + = left). */
  place(x: number, z: number, yaw: number) {
    const L = this.spec.wheelbase;
    const dx = Math.cos(yaw), dz = -Math.sin(yaw);
    const y0 = this.world.heightAt(x, z);
    const y1 = this.world.heightAt(x + dx * L, z + dz * L);
    const pitch = Math.atan2(y1 - y0, L);
    this.quat.setFromAxisAngle(new Vector3(0, 1, 0), yaw)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), pitch));
    this.pos.set(this.spec.com[0], this.spec.com[1] + 0.02, 0).applyQuaternion(this.quat);
    this.pos.x += x; this.pos.y += y0; this.pos.z += z;
    this.vel.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.acc.set(0, 0, 0);
    this.alpha.set(0, 0, 0);
    this.steer = this.steerRate = this.barLoad = 0;
    for (const w of this.wheels) {
      w.x = w.spec.sag; w.xd = w.omega = 0;
      w.tyre.zx = w.tyre.zy = 0; w.load = 0;
    }
    this.drive.reset();
    this.brain.reset();
    this.rider.attached = true;
    this.ragdoll = undefined;
    this.toLocal(this.spec.rider.pos[0], this.spec.rider.pos[1], 0, this.rider.pos).applyQuaternion(this.quat).add(this.pos);
    this.rider.vel.set(0, 0, 0);
    this.crashed = '';
    this.riderOver = this.airTime = this.impact = 0;
    this.lean = this.leanRate = this.surge = 0;
  }

  /** Remount where the bike lies, keeping its heading. */
  remount() {
    const f = new Vector3(1, 0, 0).applyQuaternion(this.quat);
    this.place(this.pos.x, this.pos.z, Math.atan2(-f.z, f.x));
  }

  crash(reason: CrashReason) {
    if (this.crashed) return;
    this.crashed = reason;
    this.rider.attached = false;
    this.throwRider();
  }

  /** Hand the rider over to the ragdoll, in the seat and moving with the bike. */
  private throwRider() {
    const { rider, spec, quat, pos } = this, R = _q.copy(quat), hip = new Vector3(), chest = new Vector3();
    seat(spec, new Vector3().copy(rider.pos).sub(pos).applyQuaternion(R.clone().conjugate()), hip, chest);
    const out = (x: number, y: number, z: number) => this.toLocal(x, y, z).applyQuaternion(quat).add(pos), road = spec.style === 'road';
    const [px, py] = spec.pegs ?? [0.6, 0.36], side = <T>(f: (z: number) => T): [T, T] => [f(-1), f(1)];
    this.ragdoll = new Ragdoll(spec.rider.mass, {
      hip: hip.applyQuaternion(quat).add(pos), chest: chest.applyQuaternion(quat).add(pos), right: new Vector3(0, 0, 1).applyQuaternion(quat),
      hands: side((z) => (road ? out(1.05, 0.9, 0.3 * z) : out(0.93, 1.13, 0.35 * z))), feet: side((z) => out(px - 0.06, py + 0.13, 0.2 * z)),
    }, rider.vel, this.omega, rider.pos);
  }

  step(dt: number, input: RiderInput) {
    this.damage.settle(!!this.crashed, dt);
    const n = Math.max(1, Math.round(dt * SUBSTEPS_PER_SECOND)), pull = this.damage.pull;
    if (pull) input = Object.assign((this.bent ??= { ...input }), input, { steer: clamp(input.steer + pull * smoothstep(1, 4, Math.abs(this.forwardSpeed)), -1, 1) }); // hands straight, wheel not
    for (let i = 0; i < n; i++) this.substep(dt / n, input);
  }

  pointVel(p: Vector3, out: Vector3) {
    return out.copy(p).sub(this.pos).cross(this.omega).negate().add(this.vel);
  }
  addForce(f: Vector3, at: Vector3) {
    this.F.add(f);
    this.T.add(_t.copy(at).sub(this.pos).cross(f));
  }

  private substep(dt: number, input: RiderInput) {
    const { spec, R, fwd, up, right, F, T, wheels, world } = this;
    R.makeRotationFromQuaternion(this.quat);
    R.extractBasis(fwd, up, right);

    this.measure();
    const act = this.rider.attached ? this.brain.update(dt, this, input, this.assists) : IDLE, hurt = this.damage.any ? this.damage : undefined;

    F.set(0, -spec.mass * G, 0);
    T.set(0, 0, 0);

    // ---------------------------------------------------------------- wheels
    const eDown = _eDown.copy(this.steerAxis).applyMatrix4(R).negate(); // + steer turns right about this
    let steerTorque = act.steerTorque - spec.steerDamping * this.steerRate;

    for (let i = 0; i < 2; i++) {
      const w = wheels[i], s = w.spec;
      const isFront = i === 0;
      const axis = _axis, axleL = _axle.copy(right).negate(), hub = w.hub, pivot = _pivot;
      if (isFront) {
        axis.copy(eDown).negate();
        axleL.applyAxisAngle(eDown, this.steer);
        pivot.copy(this.steerPivot).applyMatrix4(R).add(this.pos).addScaledVector(axis, w.x);
        hub.copy(this.steerForward).applyMatrix4(R).applyAxisAngle(eDown, this.steer).multiplyScalar(this.forkOffset).add(pivot);
      } else {
        axis.copy(up);
        hub.copy(this.rearHub).applyMatrix4(R).add(this.pos).addScaledVector(axis, w.x);
        pivot.copy(hub);
      }

      const pen = this.findContact(w, axleL) + (hurt && isFront ? hurt.hop * Math.sin(w.angle) : 0);
      const P = w.contact, N = w.normal;
      const force = _f.set(0, 0, 0);
      let load = 0;
      if (pen > 0) {
        const vc = this.pointVel(P, _v).addScaledVector(axis, w.xd);
        if (isFront) vc.add(_u.copy(P).sub(pivot).cross(eDown).multiplyScalar(-this.steerRate));
        const closing = -vc.dot(N);
        load = Math.max(0, s.tyreK * pen * (1 + pen * 6) + s.tyreC * closing);
        const fdir = _fd.copy(axleL).cross(N).normalize();
        const sdir = _sd.copy(fdir).cross(N);
        const camber = Math.asin(clamp(axleL.dot(N), -1, 1));
        const rEff = (s.radius - s.tube) + s.tube * Math.cos(camber) - pen * 0.4;
        const surf = world.surfaceAt(P.x, P.z);
        w.surface = surf;
        const g = spec.grip;
        w.mu = surf.mu * this.gripScale * (g ? g.hard + (g.loose - g.hard) * Math.min(1, surf.loose * 2) : 1);
        w.peakSlipX = surf.peakSlipX;
        w.vx = vc.dot(fdir);
        w.vy = vc.dot(sdir);
        press(w, world, surf, load, w.omega * rEff, dt);
        const o = stepTyre(w.tyre, dt, surf, w.mu, load, w.vx, w.vy, w.omega * rEff, camber, this.tyreOut);
        o.fx -= dig(w, surf, load, w.omega * rEff, dt);
        w.rho = o.rho; w.slipX = o.slipX; w.fx = o.fx; w.fy = o.fy;
        force.copy(N).multiplyScalar(load).addScaledVector(fdir, o.fx).addScaledVector(sdir, o.fy);
      } else {
        stepTyre(w.tyre, dt, w.surface, 1, 0, 0, 0, 0, 0, this.tyreOut); w.heap = 0; w.sink = approach(w.sink, 0, dt * 0.8); w.water = 0;
        w.rho = w.slipX = w.fx = w.fy = w.vx = w.vy = 0;
      }
      w.load = load;

      // --- spin ---
      const before = w.omega;
      let spin = w.omega + (axleL.dot(_u.copy(P).sub(hub).cross(force)) * dt) / s.inertia * (load > 0 ? 1 : 0);
      if (load > 0) spin = approach(spin, 0, (w.surface.rolling * load * s.radius * dt) / s.inertia);
      if (!isFront) {
        _drive.throttle = act.throttle * (hurt ? hurt.power : 1); _drive.clutch = act.clutch; _drive.autoClutch = this.assists.autoClutch; _drive.blip = this.assists.autoShift; // the gearbox robot rev-matches, you have to do it yourself
        spin = this.drive.step(dt, spin, s.inertia, _drive);
      }
      const brake = (isFront ? act.frontBrake : act.rearBrake) * (hurt ? (isFront ? hurt.frontBrake : hurt.rearBrake) : 1) * s.maxBrake + 0.6;
      spin = approach(spin, 0, (brake * dt) / s.inertia);
      w.omega = spin;
      w.angle += spin * dt;
      const spinAcc = (spin - before) / dt;
      if (load > 0 && (w.tugX || w.tugY)) force.addScaledVector(_fd, w.tugX).addScaledVector(_sd, w.tugY); // pushes the bike, not the wheel's spin

      // --- suspension ---
      const x = w.x;
      let spring = s.preload + s.springK * x * (1 + 0.5 * (x / s.travel) ** 3) + (w.xd > 0 ? s.compC : s.rebC) * softKnee(w.xd);
      if (x < 0.02) spring -= (0.02 - x) * 26000;                 // top-out
      const bump = x - (s.travel - 0.045);
      if (bump > 0) {                                              // bump rubber
        const k = 45000 * bump * (1 + bump * 60) + clamp(w.xd, -1, 6) * 1800; // lossy: soaks up, doesn't fling back
        spring += Math.max(k, 0);
        if (k > this.impact) this.impact = k;
      }
      if (!isFront) spring += spec.antiSquat * w.fx;
      const axial = force.dot(axis);
      const arm = _u.copy(hub).sub(this.pos);
      const accHub = _a.copy(arm).cross(this.alpha).negate().add(this.acc)
        .add(_t.copy(arm).cross(this.omega).negate().cross(this.omega).negate());
      const apparent = -G * axis.y - accHub.dot(axis);
      const xdd = (axial - spring) / s.unsprung + apparent;
      w.xd = clamp(w.xd + xdd * dt, -14, 14);
      w.x += w.xd * dt;
      if (w.x > s.travel) { w.x = s.travel; w.xd = Math.min(w.xd, 0); }
      if (w.x < -0.01) { w.x = -0.01; w.xd = Math.max(w.xd, 0); }

      // --- reactions on the chassis ---
      if (load > 0) this.addForce(force, P);
      // Axial load reaches the chassis through the spring, not directly.
      this.addForce(_f2.copy(axis).multiplyScalar(-(axial - spring + s.unsprung * apparent)), hub);
      const wheelRate = _r.copy(this.omega);
      if (isFront) wheelRate.addScaledVector(eDown, this.steerRate);
      const gyro = wheelRate.cross(axleL).multiplyScalar(s.inertia * w.omega);
      T.addScaledVector(axleL, -s.inertia * spinAcc).sub(gyro);
      if (isFront) {
        steerTorque -= gyro.dot(eDown);
        if (load > 0) steerTorque += eDown.dot(_t.copy(P).sub(pivot).cross(force));
      }
    }
    T.addScaledVector(right, (spec.engine.inertia + spec.engine.shaft) * this.drive.crankAccel);

    // -------------------------------------------------------------- steering
    const prevRate = this.steerRate;
    this.barLoad += (steerTorque - act.steerTorque - this.barLoad) * Math.min(1, dt * 60);
    this.steerRate = clamp(this.steerRate + (steerTorque / spec.steerInertia) * dt, -25, 25);
    this.steer += this.steerRate * dt;
    if (Math.abs(this.steer) > spec.maxSteer) {
      this.steer = Math.sign(this.steer) * spec.maxSteer;
      if (this.steerRate * this.steer > 0) this.steerRate *= -0.15;
    }
    T.addScaledVector(eDown, -spec.steerInertia * (this.steerRate - prevRate) / dt);

    // ----------------------------------------------------------------- rider
    this.stepRider(dt, act);
    if (act.rollTorque || act.pitchTorque) {
      const flat = _u.set(fwd.x, 0, fwd.z).normalize();
      T.addScaledVector(flat, act.rollTorque).addScaledVector(right, act.pitchTorque);
    }
    T.y += act.yawTorque;
    T.x += act.twist[0]; T.y += act.twist[1]; T.z += act.twist[2];
    if (act.paddle) F.addScaledVector(this.heading, act.paddle);

    // --------------------------------------------------- bodywork vs. ground
    this.bodyContacts();

    // ------------------------------------------------------------------ aero
    const sp = this.vel.length();
    if (sp > 0.5) {
      _f.copy(this.vel).multiplyScalar(-0.5 * AIR * spec.cda * sp);
      this.addForce(_f, _u.copy(this.pos).addScaledVector(up, 0.3));
    }

    // ------------------------------------------------------------- integrate
    this.acc.copy(F).divideScalar(spec.mass);
    this.vel.addScaledVector(this.acc, dt);
    this.pos.addScaledVector(this.vel, dt);

    const [Ix, Iy, Iz] = spec.inertia;
    const q = this.quat, qi = _q.copy(q).conjugate();
    const wl = _u.copy(this.omega).applyQuaternion(qi);
    const tl = _t.copy(T).applyQuaternion(qi);
    const al = _a.set(
      (tl.x - (Iz - Iy) * wl.y * wl.z) / Ix,
      (tl.y - (Ix - Iz) * wl.z * wl.x) / Iy,
      (tl.z - (Iy - Ix) * wl.x * wl.y) / Iz,
    );
    this.alpha.copy(al).applyQuaternion(q);
    this.omega.addScaledVector(this.alpha, dt);
    const rate = this.omega.length();
    if (rate > 1e-9) {
      if (rate > 30) this.omega.multiplyScalar(30 / rate);
      q.premultiply(_q.setFromAxisAngle(_u.copy(this.omega).normalize(), Math.min(rate, 30) * dt)).normalize();
    }

    this.surge += (this.acc.dot(fwd) - this.surge) * Math.min(1, dt * 8);
    this.airTime = this.airborne ? this.airTime + dt : 0;
    this.checkCrash();
  }

  /** Refresh the quantities a rider would feel. */
  private measure() {
    const { fwd, right, omega, pos, vel, rider, spec } = this;
    const rear = this.wheels[1];
    this.forwardSpeed = vel.dot(fwd);
    this.pitch = Math.asin(clamp(fwd.y, -1, 1));
    // Well defined even with the nose straight up.
    this.roll = Math.atan2(-right.y, (this.up.y < 0 ? -1 : 1) * Math.sqrt(Math.max(0, 1 - right.y * right.y)));
    this.pitchRate = omega.dot(right);

    const n = this.world.normalAt(pos.x, pos.z, _n);
    this.pitchToGround = Math.asin(clamp(fwd.dot(n), -1, 1));

    // Horizontal right of heading: which way the combined mass is falling.
    const flat = _u.set(fwd.x, 0, fwd.z);
    if (flat.lengthSq() < 1e-6) return;
    flat.normalize();
    this.heading.copy(flat);
    const side = _v.set(-flat.z, 0, flat.x);
    const mr = rider.attached ? spec.rider.mass : 0;
    const com = _t.copy(pos).multiplyScalar(spec.mass).addScaledVector(rider.pos, mr).divideScalar(spec.mass + mr);
    const onGround = rear.load > 0 || this.wheels[0].load > 0;
    if (onGround) {
      const base = _a.copy(rear.load > 0 ? rear.contact : this.wheels[0].contact);
      const d = com.sub(base);
      this.lean = Math.atan2(d.dot(side), Math.max(d.y, 0.05));
    } else this.lean = this.roll;
    this.leanRate = omega.dot(flat);
  }

  /**
   * Deepest point of the tyre (a torus) in the terrain. Fans round the wheel so
   * kicker faces, whoops and ledges are met by the front of the tyre, not the
   * bottom. Fills w.contact / w.normal, returns penetration depth.
   */
  private findContact(w: Wheel, axle: Vector3): number {
    const C = w.hub, { sink } = w, { radius, tube } = w.spec, ring = radius - tube;
    const ground = this.world.heightAt(C.x, C.z) - sink;
    if (C.y - ground > radius + 1.2) { w.contact.copy(C).y -= radius; return 0; }
    const down = _d.set(0, -1, 0).addScaledVector(axle, axle.y).normalize();
    const ahead = _h.copy(down).cross(axle);
    let best = Infinity, bestI = 0;
    const N = 11, step = 0.24;
    for (let i = 0; i < N; i++) {
      const a = (i - (N - 1) / 2) * step;
      const c = Math.cos(a) * ring, s = Math.sin(a) * ring;
      const x = C.x + down.x * c + ahead.x * s, z = C.z + down.z * c + ahead.z * s;
      const y = C.y + down.y * c + ahead.y * s;
      const d = y - this.world.heightAt(x, z) + sink;
      if (d < best) { best = d; bestI = i; }
    }
    if (best > tube + 0.25) { w.contact.copy(C).addScaledVector(down, radius); return 0; }
    // Refine: walk to where the ground normal points straight back at the hub.
    const a = (bestI - (N - 1) / 2) * step;
    const P = w.contact.copy(C).addScaledVector(down, Math.cos(a) * ring).addScaledVector(ahead, Math.sin(a) * ring);
    let dist = 0;
    for (let k = 0; k < 3; k++) {
      this.world.normalAt(P.x, P.z, w.normal);
      dist = (P.y - this.world.heightAt(P.x, P.z) + sink) * w.normal.y;
      if (k === 2) break;
      const dir = _c.copy(w.normal).negate();
      dir.addScaledVector(axle, -dir.dot(axle));
      if (dir.lengthSq() < 0.02) break;
      P.copy(C).addScaledVector(dir.normalize(), ring);
    }
    P.addScaledVector(w.normal, -Math.min(tube, Math.max(dist, 0)));
    return tube - dist;
  }

  private stepRider(dt: number, act: typeof IDLE) {
    const { rider, spec, R } = this;
    const m = spec.rider.mass;
    if (rider.attached) {
      const [ox, oy, oz] = act.offset;
      const target = this.toLocal(spec.rider.pos[0] + ox, spec.rider.pos[1] + 0.05 + oy, oz, _u).applyMatrix4(R).add(this.pos);
      const tv = _a.fromArray(act.offsetVel).applyMatrix4(R);
      const vel = this.pointVel(rider.pos, _v).add(tv).sub(rider.vel).applyQuaternion(_q.copy(this.quat).conjugate());
      const e = target.sub(rider.pos).applyQuaternion(_q);
      this.riderOver = e.length();
      // Arms and thighs are stiff; legs are the long soft spring.
      const f = _f.set(
        14000 * e.x + 1300 * vel.x,
        13000 * e.y * (1 + 3 * Math.max(0, e.y)) + 1250 * vel.y,
        14000 * e.z + 1300 * vel.z,
      ).applyMatrix4(R);
      rider.vel.addScaledVector(f, dt / m);
      this.addForce(f.negate(), rider.pos);
    } else {
      const doll = this.ragdoll;
      if (!doll) return; // riderless bike
      doll.step(dt, this.world, this);
      rider.pos.copy(doll.bodies[1].x); rider.vel.copy(doll.bodies[1].v);
      return;
    }
    rider.vel.y -= G * dt;
    rider.pos.addScaledVector(rider.vel, dt);
  }

  private bodyContacts() {
    const { world, R } = this;
    const obstacles = world.obstaclesNear?.(this.pos.x, this.pos.z), cars = !!world.traffic?.movers.length;
    if (cars) world.traffic!.advance(1 / SUBSTEPS_PER_SECOND);
    for (const [i, bp] of this.bodyPoints.entries()) {
      this.spot = i;
      const p = _u.copy(bp.p).applyMatrix4(R).add(this.pos);
      const gap = p.y - world.heightAt(p.x, p.z) - bp.r;
      if (gap < 0) {
        const n = world.normalAt(p.x, p.z, _n);
        this.penalty(p, n, -gap * n.y, 45000, 900, 0.55);
        if (bp.crash && this.rider.attached) {
          if (this.pitch > 1) this.crash('Looped out');
          else if (Math.abs(this.right.y) > 0.78) this.crash('Lowside');
        }
      }
      if (obstacles) this.hitObstacles(obstacles, p, bp.r, 0);
      if (cars) this.hitCars(_u.copy(bp.p).applyMatrix4(R).add(this.pos), bp.r);
    }
    if (cars) {
      for (const w of this.wheels) { this.spot = w === this.wheels[0] ? 14 : 15; this.hitCars(_u.copy(w.hub), w.spec.radius * 0.9); }
      this.spot = -1;
      if (this.rider.attached) this.hitCars(_u.copy(this.rider.pos), 0.25);
    }
    if (obstacles?.length) {
      for (const w of this.wheels) { this.spot = w === this.wheels[0] ? 14 : 15; this.hitObstacles(obstacles, _u.copy(w.hub), w.spec.radius * 0.8, 3); }
      this.spot = -1;
      if (this.rider.attached) this.hitObstacles(obstacles, _u.copy(this.rider.pos), 0.25, 3);
    }
  }

  /** Which part of the bike is being tested against the world, for what a knock there breaks. */
  private spot = -1;
  private hitObstacles(list: NonNullable<ReturnType<NonNullable<World['obstaclesNear']>>>, p: Vector3, r: number, minSpeed: number) {
    for (const o of list) {
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz);
      if (d >= o.r + r || d < 1e-4 || p.y > this.world.heightAt(o.x, o.z) + o.h) continue;
      const n = _n.set(dx / d, 0, dz / d);
      const closing = -this.pointVel(p, _v).dot(n);
      this.penalty(p, n, o.r + r - d, 50000, 1200, 0.4);
      if (closing > Math.max(5, minSpeed)) this.crash(o.rock ? 'Hit a rock' : o.fence ? 'Hit a fence' : o.wall ? 'Hit a wall' : 'Hit a tree');
    }
  }

  private hitCars(p: Vector3, r: number) {
    for (const m of this.world.traffic!.movers) {
      if (!boxHit(m, p.x, p.y, p.z, r, _hit)) continue;
      const n = _n.set(_hit[0], _hit[1], _hit[2]), v = this.pointVel(p, _v), own = -v.dot(n);
      v.x -= m.vx; v.z -= m.vz;
      const closing = -v.dot(n), fn = (m.rider ? 0.4 : 1) * Math.min(90000, Math.max(0, 110000 * Math.min(_hit[3], 0.6) + 1500 * closing));
      if (fn > this.impact) this.impact = fn;
      if (this.spot >= 0) this.damage.hit(this.spot, fn, 1 / SUBSTEPS_PER_SECOND);
      const vt = v.addScaledVector(n, closing), s = vt.length(), f = _f.copy(n).multiplyScalar(fn);
      if (s > 1e-4) f.addScaledVector(vt, -(0.4 * fn * Math.min(1, s / 0.25)) / s);
      this.addForce(f, p);
      m.px -= f.x / SUBSTEPS_PER_SECOND; m.pz -= f.z / SUBSTEPS_PER_SECOND;
      if (closing > 5 && _hit[1] === 0) this.crash(m.rider ? (closing - own > Math.max(own, 0) ? 'Hit by another rider' : 'Hit another rider') : closing - own > Math.max(own, 0) ? (m.truck ? 'Hit by a truck' : 'Hit by a car') : m.truck ? 'Hit a truck' : 'Hit a car');
    }
  }

  private penalty(p: Vector3, n: Vector3, depth: number, k: number, c: number, mu: number) {
    const v = this.pointVel(p, _v);
    const vn = v.dot(n);
    const fn = Math.max(0, k * depth - c * vn);
    if (fn > this.impact) this.impact = fn;
    if (this.spot >= 0) this.damage.hit(this.spot, fn, 1 / SUBSTEPS_PER_SECOND);
    const vt = v.addScaledVector(n, -vn);
    const s = vt.length();
    const f = _f.copy(n).multiplyScalar(fn);
    if (s > 1e-4) f.addScaledVector(vt, -(mu * fn * Math.min(1, s / 0.25)) / s);
    this.addForce(f, p);
  }

  private checkCrash() {
    if (this.crashed || !this.rider.attached) return;
    const { rider, world } = this;
    if (this.riderOver > 0.48) return this.crash('Landed too hard');
    // Helmet touching down.
    const head = _u.copy(rider.pos).addScaledVector(this.up, 0.42);
    if (head.y - world.heightAt(head.x, head.z) < 0.12) {
      return this.crash(this.pitch > 0.9 ? 'Looped out' : this.pitch < -0.7 ? 'Went over the bars' : 'Hit the ground');
    }
  }
}

/**
 * Soil a dragged knobby shoves along: a wedge that holds like extra grip (share of load), and the weight of earth thrown
 * forward (kg per m of travel). It takes `pile` m of dragging to heap up, so a tyre skipping over bumps never feels it.
 */
export const DIG = { wedge: 0.3, earth: 6, pile: 0.8 };
/**
 * A wheel turning slower than the ground goes by doesn't skate on dirt, it digs. That is why a locked wheel stops shorter
 * than one on ABS on gravel, and why first gear holds a bike back on a hill too steep for plain friction. Nothing on tarmac.
 */
function dig(w: Wheel, surf: Surface, load: number, wheel: number, dt: number) {
  const v = w.vx, speed = Math.abs(v), soft = surf.loose < 0.1 ? 0 : Math.min(1, 0.5 + surf.loose);
  const skid = speed < 0.5 || !soft ? 0 : smoothstep(0.08, 0.35, 1 - (wheel * Math.sign(v)) / speed) * clamp(1 - (wheel * Math.sign(v)) / speed, 0, 1);
  w.heap = approach(w.heap, skid > 0 ? 1 : 0, (dt * Math.max(speed, 1) * (skid > 0 ? Math.min(1, skid * 3) : 2)) / DIG.pile);
  if (!skid) return 0;
  const drag = smoothstep(0.08, 0.35, 1 - (wheel * Math.sign(v)) / speed) * DIG.wedge * load + DIG.earth * speed * speed * skid * Math.min(1, load / 700);
  return Math.sign(v) * Math.min(1.1 * load, soft * w.heap * drag);
}
/** Digressive damping: firm at chassis speeds, blows off on sharp hits. */
const softKnee = (v: number) => {
  const a = Math.abs(v), knee = 1.2;
  return a < knee ? v : Math.sign(v) * (knee + (a - knee) * 0.55);
};

const IDLE = {
  steerTorque: 0, rollTorque: 0, pitchTorque: 0, yawTorque: 0, twist: [0, 0, 0] as [number, number, number], paddle: 0, throttle: 0, frontBrake: 0, rearBrake: 0, clutch: 1, leanX: 0, push: 0,
  offset: [0, 0, 0] as [number, number, number], offsetVel: [0, 0, 0] as [number, number, number], feet: 0,
};
const _drive = { throttle: 0, clutch: 0, autoClutch: true, blip: false };
const _hit = [0, 0, 0, 0];
const v3 = () => new Vector3();
const _t = v3(), _u = v3(), _v = v3(), _a = v3(), _f = v3(), _f2 = v3(), _r = v3(), _c = v3(), _d = v3(), _h = v3();
const _fd = v3(), _sd = v3(), _n = v3(), _axis = v3(), _axle = v3(), _pivot = v3(), _eDown = v3();
const _q = new Quaternion();
