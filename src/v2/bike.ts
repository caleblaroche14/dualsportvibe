import { Quaternion, Vector3 } from 'three';
import { approach, clamp, curve, smoothstep } from '../physics/math';
import { Motorcycle, SUBSTEPS_PER_SECOND } from '../physics/motorcycle';
import type { RiderInput } from '../physics/rider';
import type { BikeSpec } from '../physics/specs';
import { stepTyre, type TyreResult } from '../physics/tyre';
import type { World } from '../physics/world';

const G = 9.81, AIR = 1.2;

/** How V2 rides. Everything worth tuning by feel is here. */
export const FEEL = {
  /** Furthest it leans (rad), and the share of the ground's grip a full lean uses. */
  maxLean: 0.87, grip: 0.86,
  /** How fast a held key builds the turn, lets go of it, and swaps sides (1/s). */
  press: 2.6, release: 4.5, swap: 6,
  /** Roll into a lean: eagerness (1/s), smoothness (1 = no overshoot), and the quickest roll slow and flat out (rad/s). */
  roll: 7.5, damping: 0.95, flick: 2.3, flickFast: 1.35,
  /** Tightest slow turn (rad of bar) and fastest it will spin round (rad/s). */
  bar: 0.55, turn: 1.45,
  /** How firmly the tail is kept in line (1/s). Less = looser, more sideways. */
  settle: 9,
  /** How far the tail may hang out before the rider gathers it up (rad). */
  slide: 0.5,
  /** Front wheel height held when sitting back on the gas (rad). */
  wheelie: 0.5,
  /** Upward kick of a full crouch and release (m/s). */
  pop: 2.1,
  /** Straight-down landing speed that throws you off (m/s). */
  hard: 14,
};

/**
 * V2: the same engine, tyres, brakes, suspension and ground as the raw bike, but lean is
 * something the rider simply does. Steering asks for a lean; the bike rolls to it, and the
 * bars, yaw, slides, weight transfer and jumps follow from tyre forces. It can slide, spin
 * its tyre, bottom out and be thrown off a jump, but it never just topples over.
 *
 * Once the rider is off, the raw physics takes over for the tumble.
 */
export class EasyBike extends Motorcycle {
  readonly easy = true;
  private yaw = 0; private yawRate = 0;
  private tilt = 0; private tiltRate = 0; // nose up
  private bank = 0; private bankRate = 0; // + right
  /** Turn asked for, after key smoothing, -1..1. */
  private ask = 0;
  private want = 0;
  private bars = 0;
  /** Turning rate that suits the lean, + = right. */
  private spin = 0;
  private c = new Vector3(); private vc = new Vector3();
  private gas = 1; private skid = 0;
  private loads: [number, number] = [900, 1100];
  private wait = 0; private backing = false;
  private crouched = 0;
  private flying = 0; private fall = 0;
  private jolt = 0;
  /** Fades from 1 after a landing, while the rider soaks it up. */
  private soak = 0;
  private ty: TyreResult = { fx: 0, fy: 0, rho: 0, slipX: 0 };

  constructor(spec: BikeSpec, world: World) { super(spec, world); }

  override place(x: number, z: number, yaw: number) {
    super.place(x, z, yaw);
    this.yaw = yaw; this.tilt = Math.asin(clamp(_v.set(1, 0, 0).applyQuaternion(this.quat).y, -1, 1));
    this.yawRate = this.tiltRate = this.bank = this.bankRate = this.ask = this.want = this.bars = 0;
    this.gas = 1; this.skid = this.wait = this.crouched = this.flying = this.fall = this.jolt = this.soak = 0; this.backing = false;
  }

  override step(dt: number, input: RiderInput) {
    const n = Math.max(1, Math.round(dt * SUBSTEPS_PER_SECOND));
    for (let i = 0; i < n; i++) {
      if (this.crashed) super.step(dt / n, input); else this.ride(dt / n, input);
    }
  }

  private ride(dt: number, inp: RiderInput) {
    const { spec, wheels, world, quat, pos, vel, c, vc, brain: { out } } = this;
    const R = this['R'], fwd = this['fwd'], up = this['up'], right = this['right'], F = this['F'], T = this['T'], acc = this['acc'], alpha = this['alpha'];
    const M = spec.mass + spec.rider.mass, share = spec.rider.mass / M, [front, rear] = wheels;

    // ---- attitude, from yaw, pitch and lean
    quat.setFromAxisAngle(_Y, this.yaw).multiply(_q.setFromAxisAngle(_Z, this.tilt)).multiply(_q.setFromAxisAngle(_X, this.bank));
    R.makeRotationFromQuaternion(quat); R.extractBasis(fwd, up, right);
    const head = _head.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), side = _side.set(-head.z, 0, head.x);
    // The bike and rider move as one body about their shared centre of mass.
    const arm = this.toLocal(spec.rider.pos[0] + out.offset[0], spec.rider.pos[1] + out.offset[1], 0, _arm).multiplyScalar(share).applyMatrix4(R);
    // Leaning is left out of the spin, so rolling into a turn doesn't scrub the tyres sideways.
    this.omega.set(0, this.yawRate, 0).addScaledVector(side, this.tiltRate);
    c.copy(pos).add(arm);
    vc.copy(vel).add(_t.copy(this.omega).cross(arm));

    this['measure']();
    this.lean = this.roll = this.bank; this.leanRate = this.bankRate;
    const grounded = front.load > 0 || rear.load > 0, v = this.forwardSpeed, speed = Math.abs(v);
    const high = Math.max(0.3, c.y - (rear.load > 0 ? rear.contact.y : front.load > 0 ? front.contact.y : c.y - 0.8));
    const mu = grounded ? Math.min(0.5 * (front.mu + rear.mu), this.gripAhead(0.25)) : 0.9;

    // ---- what the rider wants
    const key = inp.steer, rate = key * this.ask < 0 ? FEEL.swap : Math.abs(key) > Math.abs(this.ask) ? FEEL.press : FEEL.release;
    this.ask = approach(this.ask, key, rate * dt);
    const most = Math.min(FEEL.maxLean, Math.atan(mu * FEEL.grip));
    const tight = Math.min(Math.tan(FEEL.bar) / spec.wheelbase, FEEL.turn / Math.max(speed, 0.5), (G * Math.tan(most)) / Math.max(speed * speed, 1));
    const bend = this.ask * tight;
    let want = grounded ? Math.atan((v * speed * bend) / G) : this.ask * 0.45;
    if (rear.load <= 0 && front.load > 0) want *= 0.4;
    this.want = want;
    const quick = grounded ? FEEL.roll : 5, flick = FEEL.flick + (FEEL.flickFast - FEEL.flick) * smoothstep(12, 55, speed);
    const bankAcc = clamp(quick * quick * (want - this.bank) - 2 * FEEL.damping * quick * this.bankRate, -22, 22);
    const before = this.bank;
    this.bankRate = clamp(this.bankRate + bankAcc * dt, -flick, flick);
    this.bank += this.bankRate * dt;

    this.handsAndFeet(dt, inp, grounded, v, mu, high);
    this.body(dt, inp, grounded);
    this.steerBars(dt, grounded, v, bend, bankAcc, high);

    // ---- wheels: same tyres, springs, brakes and drivetrain as the raw bike
    F.set(0, 0, 0); T.set(0, 0, 0);
    const eDown = _eDown.copy(this.steerAxis).applyMatrix4(R).negate();
    for (let i = 0; i < 2; i++) {
      const w = wheels[i], s = w.spec, isFront = i === 0, axle = _axle.copy(right).negate(), axis = _axis, hub = w.hub;
      if (isFront) {
        axis.copy(eDown).negate(); axle.applyAxisAngle(eDown, this.steer);
        const pivot = _u.copy(this['steerPivot']).applyMatrix4(R).add(pos).addScaledVector(axis, w.x);
        hub.copy(this['steerForward']).applyMatrix4(R).applyAxisAngle(eDown, this.steer).multiplyScalar(this['forkOffset']).add(pivot);
      } else { axis.copy(up); hub.copy(this['rearHub']).applyMatrix4(R).add(pos).addScaledVector(axis, w.x); }

      const pen = this['findContact'](w, axle), P = w.contact, N = w.normal, force = _f.set(0, 0, 0);
      let load = 0;
      if (pen > 0) {
        const patch = this.pointVel(P, _v).addScaledVector(axis, w.xd), closing = -patch.dot(N);
        if (w.load <= 0 && this.flying > 0.25) this.fall = Math.max(this.fall, closing);
        load = clamp(s.tyreK * pen * (1 + pen * 6) + s.tyreC * closing, 0, 45000);
        const fd = _fd.copy(axle).cross(N).normalize(), sd = _sd.copy(fd).cross(N), camber = Math.asin(clamp(axle.dot(N), -1, 1));
        const roll = s.radius - s.tube + s.tube * Math.cos(camber) - pen * 0.4, surf = world.surfaceAt(P.x, P.z), g = spec.grip;
        w.surface = surf; w.peakSlipX = surf.peakSlipX;
        w.mu = surf.mu * this.gripScale * (g ? g.hard + (g.loose - g.hard) * Math.min(1, surf.loose * 2) : 1);
        w.vx = patch.dot(fd); w.vy = patch.dot(sd);
        const o = stepTyre(w.tyre, dt, surf, w.mu, load, w.vx, w.vy, w.omega * roll, camber, this.ty);
        w.rho = o.rho; w.slipX = o.slipX; w.fx = o.fx; w.fy = o.fy;
        force.copy(N).multiplyScalar(load).addScaledVector(fd, o.fx).addScaledVector(sd, o.fy);
      } else {
        stepTyre(w.tyre, dt, w.surface, 1, 0, 0, 0, 0, 0, this.ty);
        w.rho = w.slipX = w.fx = w.fy = w.vx = w.vy = 0;
      }
      w.load = load;

      const spun = w.omega;
      let spin = spun + (load > 0 ? (axle.dot(_u.copy(P).sub(hub).cross(force)) * dt) / s.inertia : 0);
      if (load > 0) spin = approach(spin, 0, (w.surface.rolling * load * s.radius * dt) / s.inertia);
      if (!isFront) {
        _drive.throttle = out.throttle; _drive.clutch = out.clutch;
        spin = this.drive.step(dt, spin, s.inertia, _drive);
      }
      w.omega = approach(spin, 0, (((isFront ? out.frontBrake : out.rearBrake) * s.maxBrake + 0.6) * dt) / s.inertia);
      w.angle += w.omega * dt;
      T.addScaledVector(right, (s.inertia * (w.omega - spun)) / dt);

      const x = w.x;
      let spring = s.preload + s.springK * x * (1 + 0.5 * (x / s.travel) ** 3) + (w.xd > 0 ? s.compC : s.rebC) * knee(w.xd);
      if (x < 0.02) spring -= (0.02 - x) * 26000;
      const bump = x - (s.travel - 0.045);
      if (bump > 0) {
        const k = 45000 * bump * (1 + bump * 60) + clamp(w.xd, -1, 6) * 1800;
        spring += Math.max(k, 0);
        if (k > this.impact) this.impact = k;
      }
      if (!isFront) spring += spec.antiSquat * w.fx;
      // The rider's legs soak up what the springs can't.
      const legs = w.xd > 1 ? (w.xd - 1) * 500 : 0;
      const axial = force.dot(axis), reach = _u.copy(hub).sub(c), hubAcc = _a.copy(alpha).cross(reach).add(acc);
      const apparent = -G * axis.y - hubAcc.dot(axis);
      w.xd = clamp(w.xd + ((axial - spring - legs) / s.unsprung + apparent) * dt, -14, 14);
      w.x += w.xd * dt;
      if (w.x > s.travel) { w.x = s.travel; w.xd = Math.min(w.xd, 0); }
      if (w.x < -0.01) { w.x = -0.01; w.xd = Math.max(w.xd, 0); }
      if (load > 0) this.addForce(force, P);
      this.addForce(_f2.copy(axis).multiplyScalar(-(axial - spring - legs + s.unsprung * apparent)), hub);
    }
    T.addScaledVector(right, spec.engine.inertia * this.drive.crankAccel);
    if (this.backing && grounded) F.addScaledVector(head, clamp((-1.4 - v) * 500, -420, 420)); // paddling back with the feet

    this['bodyContacts']();
    const sp = vel.length();
    if (sp > 0.5) this.addForce(_f.copy(vel).multiplyScalar(-0.5 * AIR * spec.cda * sp), _u.copy(pos).addScaledVector(up, 0.3));

    // ---- move
    const about = _t.copy(T).sub(_u.copy(arm).cross(F)); // torque about the shared centre of mass
    const d2 = _u.copy(this.toLocal(spec.rider.pos[0], spec.rider.pos[1], 0, _a)).lengthSq() * share * spec.mass;
    let yawAcc = about.y / (spec.inertia[1] + d2 * 0.25), tiltAcc = about.dot(side) / (spec.inertia[2] + d2);
    if (!grounded) {
      // In the air the rider brings the bike round to match its flight, ready to land.
      const flat = Math.hypot(vel.x, vel.z), path = Math.atan2(vel.y, Math.max(flat, 3)), off = flat > 2 ? Math.atan2(vel.dot(side), vel.dot(head)) : 0;
      tiltAcc += clamp(26 * (clamp(path * 0.75, -0.6, 0.6) - inp.leanY * 0.5 - this.tilt) - 8 * this.tiltRate, -9, 9);
      yawAcc += clamp(-9 * (off + this.ask * 0.35) - 5 * this.yawRate, -7, 7);
    } else {
      // After a landing the rider's arms and legs stop the bike pitching about.
      if (this.soak > 0) tiltAcc += this.soak * clamp(-60 * this.pitchToGround - 14 * this.tiltRate, -40, 40);
      // Gather up a slide before it becomes a spin.
      const drift = speed > 4 ? Math.atan2(vel.dot(side), Math.max(v, 1)) : 0, past = Math.sign(drift) * Math.max(0, Math.abs(drift) - FEEL.slide);
      // Weight on the pegs and knees keeps the tail settled, unless it has been kicked out on purpose.
      yawAcc += clamp(-FEEL.settle * (1 - 0.85 * this.skid) * smoothstep(2, 6, speed) * (this.spin + this.yawRate), -14, 14);
      yawAcc += clamp(-60 * past - (past ? 7 * this.yawRate : 0), -30, 30);
      // Sitting back and hauling on the bars helps the front up.
      if (inp.leanY < 0 && rear.load > 0 && v > 2) tiltAcc += -inp.leanY * inp.throttle * clamp((FEEL.wheelie - this.pitchToGround) * 22 - 5 * this.tiltRate, 0, 7);
      if (rear.load <= 0 && this.pitchToGround < -0.15) tiltAcc += clamp(-(this.pitchToGround + 0.15) * 60 - 6 * this.tiltRate, 0, 25);
    }
    acc.copy(F).divideScalar(M); acc.y -= G;
    alpha.set(0, yawAcc, 0).addScaledVector(side, tiltAcc);
    vc.addScaledVector(acc, dt);
    this.yawRate = clamp(this.yawRate + yawAcc * dt, -6, 6); this.tiltRate = clamp(this.tiltRate + tiltAcc * dt, -9, 9);
    this.yaw += this.yawRate * dt; this.tilt += this.tiltRate * dt;
    c.addScaledVector(vc, dt);
    // On the ground the bike tips about its tyres, not about its middle.
    if (grounded) { const l = high / Math.max(0.5, Math.cos(before)); c.addScaledVector(side, l * (Math.sin(this.bank) - Math.sin(before))); c.y += l * (Math.cos(this.bank) - Math.cos(before)); }

    quat.setFromAxisAngle(_Y, this.yaw).multiply(_q.setFromAxisAngle(_Z, this.tilt)).multiply(_q.setFromAxisAngle(_X, this.bank));
    arm.copy(this.toLocal(spec.rider.pos[0] + out.offset[0], spec.rider.pos[1] + out.offset[1], 0, _arm)).multiplyScalar(share).applyQuaternion(quat);
    this.omega.set(0, this.yawRate, 0).addScaledVector(side, this.tiltRate);
    pos.copy(c).sub(arm);
    vel.copy(vc).sub(_t.copy(this.omega).cross(arm));
    if (!this.crashed) {
      this.toLocal(spec.rider.pos[0] + out.offset[0], spec.rider.pos[1] + 0.05 + out.offset[1], out.offset[2], this.rider.pos).applyQuaternion(quat).add(pos);
      this.pointVel(this.rider.pos, this.rider.vel);
    }
    this.surge += (acc.dot(fwd) - this.surge) * Math.min(1, dt * 8);
    this.airTime = this.airborne ? this.airTime + dt : 0;
    this.spills(dt, acc.length());
    if (this.crashed) this.omega.addScaledVector(fwd, this.bankRate);
  }

  /** What does throw you off: big impacts, landing badly, looping it. */
  private spills(dt: number, a: number) {
    this.jolt += (a - this.jolt) * Math.min(1, dt / 0.035);
    if (this.airborne) { this.flying += dt; return; }
    // Nose angle to whatever the wheels are on.
    const w = this.wheels[this.wheels[1].load > 0 ? 1 : 0], nose = Math.asin(clamp(this['fwd'].dot(w.normal), -1, 1));
    if (this.flying > 0.25) {
      const drift = this.vel.length() > 5 ? Math.abs(Math.atan2(this.vel.dot(_side), this.vel.dot(_head))) : 0;
      if (this.fall > FEEL.hard) this.crash('Landed too hard');
      else if (nose < -1 && this.tilt < -0.7) this.crash('Went over the bars');
      else if (nose > 1.1 && this.tilt > 0.8) this.crash('Looped out');
      else if (drift > 1.2) this.crash('Lowside');
    }
    if (this.flying > 0.25) this.soak = 1;
    this.soak = Math.max(0, this.soak - dt / 0.8);
    this.flying = this.fall = 0;
    if (this.jolt > 26 * G) this.crash('Hit the ground');
    else if (this.tilt > 1.35) this.crash('Looped out');
  }

  /** Throttle, brakes and clutch, worked by someone who knows how. */
  private handsAndFeet(dt: number, inp: RiderInput, grounded: boolean, v: number, mu: number, high: number) {
    const { spec, brain: { out }, wheels: [front, rear], drive } = this, speed = Math.abs(v), M = spec.mass + spec.rider.mass;
    const lean = Math.min(1, Math.tan(Math.abs(this.bank)) / Math.max(mu, 0.2)), spare = Math.sqrt(Math.max(0.12, 1 - lean * lean));
    // Smoothed weight on each tyre
    this.loads[0] += (front.load - this.loads[0]) * Math.min(1, dt * 14); this.loads[1] += (rear.load - this.loads[1]) * Math.min(1, dt * 14);

    // --- gas: full key gives all the bike can put down
    const gear = drive.ratio(), full = gear ? (curve(spec.engine.torque, drive.rpm) * gear * spec.engine.efficiency) / spec.rear.radius : 0;
    const behind = Math.max(0.2, _u.copy(this.c).sub(rear.contact).dot(_head)), loose = rear.surface.loose, back = clamp(-inp.leanY, 0, 1);
    let limit = 1;
    if (grounded && full > 0) {
      const lift = ((M * G * behind) / high) * (back > 0.2 ? 1.5 : 0.93) + (front.load <= 0 ? 0 : 60);
      const push = mu * Math.max(this.loads[1], M * G * 0.45) * spare * (loose > 0.2 ? 1.25 : 1);
      const fill = clamp((Math.min(lift, push) + 0.5 * AIR * spec.cda * v * v) / full, 0, 1);
      limit = 1 - (1 - fill) ** (2 / 3);
      // A little wheelspin on dirt is the fun part. Less when leaned, none on tarmac.
      const over = rear.slipX / rear.peakSlipX - (loose > 0.2 ? 2.4 - 1.1 * lean : 1.05);
      limit = Math.min(limit, clamp(1 - over * 1.1, 0.12, 1));
      if (front.load <= 0) limit = Math.min(limit, clamp((FEEL.wheelie * back + 0.05 - this.pitchToGround - 0.3 * this.tiltRate) / 0.18, 0, 1));
    } else if (!grounded) limit = 0.3;
    this.gas = approach(this.gas, limit, dt * (limit < this.gas ? 18 : 6));
    out.throttle = Math.min(inp.throttle, this.gas);
    out.clutch = inp.clutch;

    // --- brakes: one key works both, right up to the point of skidding
    const ask = inp.frontBrake, stopped = speed < 0.6 && inp.throttle < 0.05;
    this.wait = stopped && ask > 0.5 ? this.wait + dt : speed < 2 && ask > 0.5 && this.backing ? 1 : 0;
    this.backing = this.wait > 0.35 && inp.throttle < 0.05;
    const cap = (w: typeof front, load: number, use: number) => clamp((use * spare * w.mu * load * w.spec.radius) / w.spec.maxBrake, 0, 1) * clamp(1.9 - Math.abs(w.slipX) / w.peakSlipX, 0.1, 1);
    const settle = clamp(this.loads[1] / (0.1 * M * G), 0.15, 1); // ease off as the rear goes light
    out.frontBrake = !grounded || this.backing ? 0 : stopped ? 0.3 : speed < 1.5 ? ask * 0.4 : Math.min(ask, cap(front, this.loads[0], 0.92)) * settle;
    const both = !grounded || this.backing ? 0 : Math.min(ask, cap(rear, this.loads[1], 0.7));
    out.rearBrake = Math.max(stopped && !this.backing ? 0.3 : both, inp.rearBrake); // the rear key alone locks the wheel, for skids
    this.skid += ((inp.rearBrake > 0.3 && speed > 3 ? 1 : 0) - this.skid) * Math.min(1, dt * 6);
  }

  /** Rider's body: hangs off a road bike, stays on top of a dirt bike, absorbs, crouches and springs. */
  private body(dt: number, inp: RiderInput, grounded: boolean) {
    const o = this.brain.out, road = this.spec.style === 'road', turn = this.bank / FEEL.maxLean;
    if (inp.crouch) this.crouched = Math.min(1, this.crouched + dt * 3);
    else if (this.crouched > 0) {
      if (grounded) this.vel.y += FEEL.pop * this.crouched, this.vc.y += FEEL.pop * this.crouched;
      this.crouched = 0;
    }
    const want = [
      clamp(inp.leanY * 0.26 + (grounded ? clamp(this.surge * 0.03, -0.1, 0.14) : 0), -0.34, 0.26),
      inp.crouch ? -0.24 : !grounded ? 0.14 : inp.standing ? 0.12 : 0, turn * (road ? 0.2 : -0.1),
    ];
    for (let i = 0; i < 3; i++) {
      const a = 190 * (want[i] - o.offset[i]) - 26 * o.offsetVel[i];
      o.offsetVel[i] += a * dt; o.offset[i] += o.offsetVel[i] * dt;
    }
    o.leanX = this.ask; o.push = road ? this.ask * 700 * smoothstep(8, 20, this.speed) : 0;
    o.feet += ((grounded ? 1 - smoothstep(0.8, 2.6, Math.abs(this.forwardSpeed)) : 0) - o.feet) * (1 - Math.exp(-dt * 8));
    this.brain.leanTarget = this.want;
  }

  /** The bars find the angle that makes the bike turn as hard as it is leaned, countersteer and opposite lock included. */
  private steerBars(dt: number, grounded: boolean, v: number, bend: number, bankAcc: number, high: number) {
    const { spec, wheels: [front, rear] } = this, L = spec.wheelbase, speed = Math.abs(v), flow = smoothstep(3, 8, speed);
    let target = 0;
    if (grounded) {
      // Rolling in one way first needs a nudge of bar the other way, as on a real bike.
      const pull = G * Math.tan(this.bank) - 0.35 * high * bankAcc, v2 = Math.max(v * v, 4);
      const rate = flow * (pull / Math.max(speed, 2)) + (1 - flow) * bend * v;
      this.spin = rate;
      const base = (1 - flow) * Math.atan(L * bend) + flow * Math.atan((L * pull) / v2);
      const catchUp = clamp(0.12 * (rate + this.yawRate), -0.25, 0.25) * smoothstep(1.5, 5, speed);
      const slide = rear.load > 0 && speed > 3 ? Math.atan2(rear.vy, Math.max(speed, 3)) : 0;
      target = base + catchUp + (0.6 + 0.3 * this.skid) * Math.sign(slide) * Math.max(0, Math.abs(slide) - 0.08);
      if (front.load > 0 && speed > 4) { const way = this.steer + Math.atan2(front.vy, Math.max(Math.abs(front.vx), 1)); target = clamp(target, way - 0.2, way + 0.2); }
    } else target = clamp(Math.atan2(this.vel.dot(_side), Math.max(v, 3)), -0.4, 0.4) + this.ask * 0.1;
    target = clamp(target, -spec.maxSteer * 0.92, spec.maxSteer * 0.92);
    this.bars += (target - this.bars) * (1 - Math.exp(-dt * 60));
    const was = this.steer;
    this.steer = approach(this.steer, this.bars, 12 * dt);
    this.steerRate = (this.steer - was) / dt; this.barLoad = 0;
  }
}

const knee = (v: number) => { const a = Math.abs(v); return a < 1.2 ? v : Math.sign(v) * (1.2 + (a - 1.2) * 0.55); };
const _drive = { throttle: 0, clutch: 0, autoClutch: true };
const v3 = () => new Vector3();
const _X = new Vector3(1, 0, 0), _Y = new Vector3(0, 1, 0), _Z = new Vector3(0, 0, 1), _q = new Quaternion();
const _head = v3(), _side = v3(), _arm = v3(), _eDown = v3(), _axle = v3(), _axis = v3(), _fd = v3(), _sd = v3(), _f = v3(), _f2 = v3(), _t = v3(), _u = v3(), _v = v3(), _a = v3();
