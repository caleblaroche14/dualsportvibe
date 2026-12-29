import { Vector3 } from 'three';
import { approach, clamp, smoothstep } from '../physics/math';
import { Motorcycle, type CrashReason } from '../physics/motorcycle';
import { HELP, neutralInput, NO_HELP, RiderBrain, type Assists, type Help, type RiderInput, type RiderOutput } from '../physics/rider';
import type { BikeSpec } from '../physics/specs';
import type { World } from '../physics/world';

const G = 9.81;
const _fwd = new Vector3(), _up = new Vector3(), _right = new Vector3(), _across = new Vector3(), _twist = new Vector3(), _spin = new Vector3();

/** How V3 rides. Everything worth tuning by feel is here. */
export const BLEND = {
  /** Furthest the steer keys lean it (rad), and the share of the ground's grip they use. */
  maxLean: 0.87, grip: 0.84,
  /** Extra turn from throwing your own weight in, as a share of a full key. Both together ask for more than the tyres have. */
  weight: 0.34,
  /** How fast a held key builds the turn, lets go of it, and swaps sides (1/s). */
  press: 2.6, release: 4.5, swap: 6,
  /** Roll into a lean: eagerness (1/s) and the quickest roll slow and flat out (rad/s). */
  roll: 7.5, flick: 2.3, flickFast: 1.35,
  /** Tightest slow turn (rad of bar) and fastest it will spin round (rad/s). */
  bar: 0.55, turn: 1.45,
  /** Quickest the rider's hands swing the bars (rad/s), and how long they stay put when the front skips off a bump (s). */
  hands: 3.6, skip: 0.12,
  /** The rider's hold on the bike's lean: stiffness (1/s), and the most they can push (N m). */
  hold: 11, strength: 1500,
  /** How far each tyre can slide sideways before that hold starts to go, and is gone (rad). */
  rear: [0.3, 0.66], front: [0.16, 0.36],
  /** Extra slide the rider rides out on loose ground (rad), where sliding is normal. */
  loose: 0.34,
  /**
   * Backflips: gas on and weight right back in the air. `spin` is the fastest it is thrown round (rad/s), `push` and
   * `stop` how hard the rider can start and check it (N m), `air` the least time left in the air to begin one (s).
   */
  flip: { spin: 5.8, push: 400, stop: 460, hold: 420, air: 1.2, early: 0.12 },
  /** How firmly the tail is kept in line while it grips (N m per rad/s). */
  settle: 260,
};

/** The rider's hands, hips and feet for V3. The body, throttle and clutch are V1's; the steering is V2's idea of it. */
class BlendRider extends RiderBrain {
  // Of V1's sliders only torque control applies here.
  protected override help: Readonly<Help> = { ...NO_HELP, get torque() { return HELP.torque; } };
  /** Turn asked for, after key smoothing, -1..1. */
  private ask = 0;
  private plan = 0; private planRate = 0;
  private bars = 0;
  private skid = 0;
  /** Seconds the front wheel has been off the ground, and its share of the last moments spent there (0..1). */
  private skip = 0;
  private up = 0;
  /** The lean's acceleration as the bars follow it, without the jitter. */
  private rollIn = 0;
  private wait = 0; private backing = false;
  private loads: [number, number] = [900, 1100];
  private raw = neutralInput();
  /** 1 = the rider has the bike, 0 = the slide has it. */
  grip = 1;

  override reset() {
    super.reset();
    this.ask = this.plan = this.planRate = this.bars = this.skid = this.skip = this.up = this.rollIn = this.wait = 0; this.backing = false; this.grip = 1; this.flipping = false;
    this.out.yawTorque = this.out.paddle = 0;
  }

  override update(dt: number, b: Motorcycle, inp: RiderInput, a: Assists): RiderOutput {
    Object.assign(this.raw, inp).steer = 0;
    const o = super.update(dt, b, this.raw, a);
    const { spec, wheels: [front, rear] } = b, F = BLEND, v = b.forwardSpeed, speed = Math.abs(v), grounded = !b.airborne, high = Math.max(0.5, b.pendulumLength);
    const mass = spec.mass + spec.rider.mass, inertia = spec.inertia[0] + mass * high * high;
    const mu = grounded ? Math.min(0.5 * (front.mu + rear.mu), b.gripAhead(0.25)) : 0.9;

    // ---- the turn being asked for
    const key = inp.steer, rate = key * this.ask < 0 ? F.swap : Math.abs(key) > Math.abs(this.ask) ? F.press : F.release;
    this.ask = approach(this.ask, key, rate * dt);
    const most = Math.min(F.maxLean, Math.atan(mu * F.grip));
    const tight = Math.min(Math.tan(F.bar) / spec.wheelbase, F.turn / Math.max(speed, 0.5), (G * Math.tan(most)) / Math.max(speed * speed, 1));
    const turn = this.ask + F.weight * inp.leanX, bend = turn * tight;
    let want = grounded ? Math.atan((v * speed * bend) / G) : clamp(turn, -1, 1) * 0.4;
    // Little turning to be had on the back wheel alone. Built up over time, or every skip off a bump would jerk the bars.
    this.skip = front.load > 0 ? 0 : this.skip + dt;
    this.up += ((front.load > 0 ? 0 : 1) - this.up) * (1 - Math.exp(-dt / 0.2));
    if (grounded) want *= 1 - 0.6 * this.up;

    // ---- how well the tyres still hold: past this it is up to the physics
    const slipR = rear.load > 0 && speed > 4 ? Math.atan2(rear.vy, Math.max(speed, 1)) : 0, slipF = front.load > 0 && speed > 4 ? Math.atan2(front.vy, Math.max(Math.abs(front.vx), 1)) : 0;
    const more = F.loose * Math.min(1, rear.surface.loose * 2);
    const left = (1 - smoothstep(F.rear[0] + more, F.rear[1] + more, Math.abs(slipR))) * (1 - smoothstep(F.front[0], F.front[1], Math.abs(slipF))) * (1 - smoothstep(0.95, 1.2, Math.abs(b.roll)));
    this.grip = left < this.grip ? left : approach(this.grip, left, dt * 2.5);

    // ---- lean: a smooth path to the wanted lean, and a push of limited strength to keep the bike on it
    const flick = F.flick + (F.flickFast - F.flick) * smoothstep(12, 55, speed), q = grounded ? F.roll : 5;
    const acc = clamp(q * q * (want - this.plan) - 1.9 * q * this.planRate, -22, 22);
    this.planRate = clamp(this.planRate + acc * dt, -flick, flick);
    this.plan += this.planRate * dt;
    // Never let the plan run away from a bike that has gone its own way.
    this.plan += (b.lean - this.plan) * Math.min(1, dt * 10 * (1 - this.grip));
    this.leanTarget = want;
    const k = F.hold, over = this.plan - b.lean, swing = this.planRate - b.leanRate;
    o.rollTorque = grounded
      ? this.grip * clamp(inertia * (k * k * over + 1.8 * k * swing) * 0.6, -F.strength, F.strength)
      : clamp(420 * over + 110 * swing, -220, 220);

    this.steerBars(dt, b, v, bend, acc, high, slipR, slipF);
    o.yawTorque = grounded
      ? -F.settle * this.grip * (1 - 0.9 * this.skid) * smoothstep(2, 6, speed) * clamp(this.spin + b.omega.y, -1.5, 1.5)
      : this.lineUp(b);
    // Off the ground the rider brings the bike round to match its flight, unless told otherwise.
    if (!grounded && Math.abs(inp.leanY) < 0.1) {
      const path = Math.atan2(b.vel.y, Math.max(Math.hypot(b.vel.x, b.vel.z), 3));
      o.pitchTorque = clamp(260 * (clamp(path * 0.75, -0.6, 0.5) - b.pitch) - 60 * b.pitchRate, -150, 150);
    }
    this.flip(b, inp, grounded, o);
    this.brakes(dt, b, inp, grounded, v, mass, o);
    return o;
  }

  /** Turning rate that suits the lean, + = right. */
  private spin = 0;
  /** The bars find the angle that turns the bike as hard as it is leaned, countersteer and opposite lock included. */
  private steerBars(dt: number, b: Motorcycle, v: number, bend: number, acc: number, high: number, slipR: number, slipF: number) {
    const { spec, wheels: [front] } = b, L = spec.wheelbase, speed = Math.abs(v), flow = smoothstep(3, 8, speed), grounded = !b.airborne;
    let target: number;
    this.rollIn += (acc - this.rollIn) * (1 - Math.exp(-dt / 0.03));
    if (this.skip > 0 && this.skip < BLEND.skip && speed > 4) target = this.bars;
    else if (grounded) {
      const pull = G * Math.tan(clamp(b.lean, -1, 1)) - 0.35 * high * this.rollIn, v2 = Math.max(v * v, 4);
      this.spin = flow * (pull / Math.max(speed, 2)) + (1 - flow) * bend * v;
      target = (1 - flow) * Math.atan(L * bend) + flow * Math.atan((L * pull) / v2)
        + clamp(0.12 * (this.spin + b.omega.y), -0.25, 0.25) * smoothstep(1.5, 5, speed)
        + 0.7 * Math.sign(slipR) * Math.max(0, Math.abs(slipR) - 0.08);
      // Never wind the front further past its grip than the slide has already taken it.
      if (front.load > 0 && speed > 4) target = clamp(target, b.steer + slipF - 0.2, b.steer + slipF + 0.2);
    } else target = clamp(Math.atan2(-b.vel.x * b.heading.z + b.vel.z * b.heading.x, Math.max(v, 3)), -0.4, 0.4) + this.ask * 0.1;
    target = clamp(target, -spec.maxSteer * 0.92, spec.maxSteer * 0.92);
    const was = this.bars;
    const reach = BLEND.hands * dt;
    this.bars += clamp((target - was) * (1 - Math.exp(-dt * 50)), -reach, reach);
    this.steerTarget = this.bars;
    // Strong but not endless arms.
    this.out.steerTorque = clamp(1500 * (this.bars - b.steer) + 48 * ((this.bars - was) / dt - b.steerRate) - b.barLoad, -200, 200);
  }

  /** Going over backward, or bringing it back round to land. */
  flipping = false;
  /**
   * Held back with the gas on, the rider throws the bike round. Let go of either and they spot the ground: carry on
   * round at whatever rate gets the wheels under it in time, then stop it there. Too little air left and it won't make it.
   */
  private flip(b: Motorcycle, inp: RiderInput, grounded: boolean, o: RiderOutput) {
    const F = BLEND.flip, ask = !grounded && inp.throttle > 0.5 ? clamp((-inp.leanY - 0.4) / 0.5, 0, 1) : 0;
    o.twist.fill(0);
    if (grounded) { this.flipping = false; return; }
    if (!this.flipping && !ask) return;
    const land = this.landing(b);
    if (!this.flipping) { if (b.airTime < 0.1 || land.time < F.air) return; this.flipping = true; }
    const fwd = _fwd.set(1, 0, 0).applyQuaternion(b.quat), up = _up.set(0, 1, 0).applyQuaternion(b.quat), right = _right.set(0, 0, 1).applyQuaternion(b.quat);
    let want: number;
    if (ask) want = F.spin * ask;
    else {
      // How far round there still is to go, always onward while it is spinning.
      let left = land.slope + 0.06 - Math.atan2(fwd.y, up.y);
      left = Math.atan2(Math.sin(left), Math.cos(left));
      // Past level already: round again only if there is air for it, else haul it back.
      if (left < 0 && b.pitchRate > 0.8 && (left + 2 * Math.PI) / F.spin < land.time - 0.1) left += 2 * Math.PI;
      want = clamp(left / Math.max(Math.min(land.time - F.early, 0.9), 0.2), -F.spin, F.spin * 1.15);
      if (Math.abs(left) < 0.12 && Math.abs(b.pitchRate) < 0.5) this.flipping = false;
    }
    const pitch = clamp(520 * (want - b.pitchRate), -F.stop, want > b.pitchRate && ask ? F.push : F.stop);
    // Round one level axis, square to the way it is flying: that is what keeps a flip from turning into a tumble.
    const across = _across.set(-b.vel.z, 0, b.vel.x); if (across.lengthSq() < 1) across.copy(right).setY(0); across.normalize();
    const t = _twist.copy(right).cross(across).multiplyScalar(700).addScaledVector(_spin.copy(b.omega).addScaledVector(right, -b.pitchRate), -160);
    if (t.length() > F.hold) t.setLength(F.hold);
    t.addScaledVector(right, pitch);
    o.rollTorque = o.yawTorque = o.pitchTorque = 0; o.twist[0] = t.x; o.twist[1] = t.y; o.twist[2] = t.z;
    this.plan = this.planRate = 0;
  }
  /** Seconds until the ground comes up, and its slope along the way the bike is going (rad). */
  private landing(b: Motorcycle) {
    const { pos: p, vel: v } = b, clear = 0.55, on = Math.max(Math.hypot(v.x, v.z), 1);
    let time = 0;
    while (time < 4) { time += 0.08; if (p.y - clear + v.y * time - G / 2 * time * time < b.world.heightAt(p.x + v.x * time, p.z + v.z * time)) break; }
    const x = p.x + v.x * time, z = p.z + v.z * time, d = 0.8 / on;
    return { time, slope: Math.atan2(b.world.heightAt(x + v.x * d, z + v.z * d) - b.world.heightAt(x - v.x * d, z - v.z * d), 1.6) };
  }

  private lineUp(b: Motorcycle) {
    const h = b.heading, along = b.vel.x * h.x + b.vel.z * h.z, side = -b.vel.x * h.z + b.vel.z * h.x;
    return along > 2 ? clamp(-220 * Math.atan2(side, along) - 90 * b.omega.y, -120, 120) : 0;
  }

  /** S works both brakes, close to skidding while the bike is upright; it doesn't allow for lean. Space alone locks the rear. */
  private brakes(dt: number, b: Motorcycle, inp: RiderInput, grounded: boolean, v: number, mass: number, o: RiderOutput) {
    const [front, rear] = b.wheels, speed = Math.abs(v), ask = inp.frontBrake;
    this.loads[0] += (front.load - this.loads[0]) * Math.min(1, dt * 14); this.loads[1] += (rear.load - this.loads[1]) * Math.min(1, dt * 14);
    const stopped = speed < 0.6 && inp.throttle < 0.05;
    this.wait = stopped && ask > 0.5 ? this.wait + dt : speed < 2 && ask > 0.5 && this.backing ? 1 : 0;
    this.backing = this.wait > 0.35 && inp.throttle < 0.05;
    const cap = (w: typeof front, load: number, use: number) => clamp((use * w.mu * load * w.spec.radius) / w.spec.maxBrake, 0, 1) * clamp(1.9 - Math.abs(w.slipX) / w.peakSlipX, 0.1, 1);
    const light = clamp(this.loads[1] / (0.1 * mass * G), 0.15, 1);
    o.frontBrake = !grounded || this.backing ? 0 : stopped ? 0.3 : speed < 1.5 ? ask * 0.4 : Math.min(ask, cap(front, this.loads[0], 0.92)) * light;
    const both = !grounded || this.backing ? 0 : Math.min(ask, cap(rear, this.loads[1], 0.7));
    o.rearBrake = Math.max(stopped && !this.backing ? 0.3 : both, inp.rearBrake);
    o.paddle = this.backing && grounded ? clamp((-1.4 - v) * 500, -420, 420) : 0;
    this.skid += ((inp.rearBrake > 0.3 && speed > 3 ? 1 : 0) - this.skid) * Math.min(1, dt * 6);
  }
}

/**
 * V3: V1's bike, all of it, ridden by someone who can steer like V2. The engine, tyres, weight, wheelies and
 * crashes are the raw physics. Steering asks for a lean, and the rider's push to hold it is limited and fades
 * once a tyre lets go, so a slide can still drop the bike or spit you over the top.
 */
export class BlendBike extends Motorcycle {
  override brain: BlendRider = new BlendRider();
  /** Lean the bike was carrying in the last second or so. */
  private carried = 0;
  constructor(spec: BikeSpec, world: World) { super(spec, world); }

  override place(x: number, z: number, yaw: number) { super.place(x, z, yaw); this.carried = 0; }
  override step(dt: number, input: RiderInput) {
    if (!this.airborne && Math.abs(this.lean) > 0.25 && this.brain.grip > 0.5) this.carried = this.lean;
    else this.carried *= Math.exp(-dt / 1.2);
    super.step(dt, input);
  }
  override crash(reason: CrashReason) {
    // Thrown off the side it was leaning away from: that's a highside.
    super.crash((reason === 'Lowside' || reason === 'Hit the ground') && this.carried * this.roll < 0 && Math.abs(this.carried) > 0.1 ? 'Highside' : reason);
  }
}
