import type { Motorcycle, Wheel } from './motorcycle';
import { approach, clamp, curve, smoothstep } from './math';

/** What the player is asking for. All smoothing of keys/sticks happens before this. */
export interface RiderInput {
  throttle: number;
  frontBrake: number;
  rearBrake: number;
  clutch: number;
  /** -1 left .. +1 right */
  steer: number;
  /** Body weight: +1 right */
  leanX: number;
  /** Body weight: +1 forward */
  leanY: number;
  /** Squash down; let go to spring up. */
  crouch: boolean;
  standing: boolean;
}

export const neutralInput = (): RiderInput => ({
  throttle: 0, frontBrake: 0, rearBrake: 0, clutch: 0, steer: 0, leanX: 0, leanY: 0, crouch: false, standing: false,
});

/** Optional rider skills. The game uses SPORT; the tuning panel can flip these live. */
export interface Assists {
  /** Rider countersteers for you: the steer key asks for a lean angle. Off = the key turns the bars. */
  balance: boolean;
  /** Rider eases off the brakes near lock-up / stoppie. */
  brakes: boolean;
  /** Rider rolls out of the throttle before looping, and softens wheelspin. */
  throttle: boolean;
  autoClutch: boolean;
  autoShift: boolean;
  /** 0..1 body-english torque available off the ground / on one wheel. */
  air: number;
}

/** How the game rides: bars, throttle and brakes are all the player's. The clutch is worked for them. */
export const SPORT: Readonly<Assists> = {
  balance: false, brakes: false, throttle: false, autoClutch: true, autoShift: false, air: 0.6,
};

/** What the rider's body does to the bike this step. */
export interface RiderOutput {
  steerTorque: number;
  /** About the heading, + = right. Feet on the ground, or body english in the air. */
  rollTorque: number;
  /** About the lateral axis, + = nose up. */
  pitchTorque: number;
  /** About straight up, + = left. Only V3 uses it. */
  yawTorque: number;
  /** A push about any direction, in the world [x, y, z] (N m). Only V3's flips use it. */
  twist: [number, number, number];
  /** Feet pushing the bike along, + = forward (N). Only V3 uses it. */
  paddle: number;
  throttle: number;
  frontBrake: number;
  rearBrake: number;
  clutch: number;
  /** Sideways lean in use, keys plus balance help. */
  leanX: number;
  /** Balance help's push behind the lean (N m, + = right). */
  push: number;
  /** Rider mass offset from neutral, bike frame [fwd, up, right]. */
  offset: [number, number, number];
  offsetVel: [number, number, number];
  /** 0..1 feet-down amount, for animation. */
  feet: number;
}

/**
 * Manual steering: the player's hands on the bars, the same at every speed. A key
 * swings the bars toward `reach` with a limited push. How far they really turn, and
 * what the bike does about it, is up to the tyre, trail and spinning wheels.
 */
export const BARS = {
  /** Push of a full key press on centred bars (N m). */
  force: 30,
  /** Bar angle where the arms run out of push (rad). */
  reach: 0.4,
  /** Drag of the hands resting on the bars (N m s/rad). */
  hands: 6,
};
/** Optional help, set by the player's sliders. */
export interface Help {
  /** 0..1: the rider keeps the bike up. It leans their body, like the lean keys, and puts a foot down when slow. It never touches the bars, gas or brakes. */
  balance: number;
  /** 0..1: how much gas is held back to stop wheelies and wheelspin. At 0 the player's throttle goes straight to the engine. */
  torque: number;
  /** Scales the push on the bars. */
  sensitivity: number;
  /** 0..1: how much harder the push gets with speed. */
  speed: number;
}
export const NO_HELP: Readonly<Help> = { balance: 0, torque: 0, sensitivity: 1, speed: 0 };
export const HELP: Help = { ...NO_HELP };
/** The slider is front-loaded: a little already does a lot, and full is full. */
const helpShare = (h: Help) => 1 - (1 - clamp(h.balance, 0, 1)) ** 3;
/** How far (m) and how fast (m/s) the rider throws their weight sideways, the same for the lean keys and balance help. `hang` is with help at full. */
export const BODY = { reach: 0.26, speed: 1.5, hang: { reach: 0.4, speed: 2.5 } };
/**
 * Balance help: the rider feels the bike tipping and leans by the amount that answers it. It only ever moves the body,
 * never the bars. `power` is the most push behind the lean (N m), far more than a real body has, because the slider is meant
 * to be generous. `most` is the furthest it lets the bike lean (rad), `grip` the share of the tyres' grip it will use, `ask` the
 * share of that a full key asks for (the rider's own weight adds the rest), `ease` how fast that builds (rad/s), and `limit` the
 * extra push (N m/rad) once the bike is over further than the ground will hold.
 * `feel` is how much push answers each radian of lean error, rad/s of tipping, radian of bar angle and rad/s of bar
 * movement, by speed (m/s). Found by search for a bike that stays up AND leaves the free bars still: it must work with the
 * bike's own self-steering, which changes character with speed. Push too stiffly and the front wheel starts to flap.
 */
export const AUTO = {
  power: 4000, most: 0.65, grip: 0.76, ask: 0.7, ease: 0.9, limit: 6000,
  feel: {
    lean: [[5, 2500], [9, 2500], [15, 1650], [26, 1250]],
    rate: [[5, 170], [9, 500], [15, 400], [26, 30]],
    bars: [[2, 0], [5, 3300], [9, -500], [15, -1400], [26, -2200]],
    barRate: [[5, 200], [9, 70], [15, 100], [26, -100]],
  } satisfies Record<string, [number, number][]>,
};
/** Steering feel with the `balance` help on, where the rider countersteers for you. The game leaves it off. */
export const STEER = {
  /** Share of the ground's grip the rider will lean to. */
  lean: 0.84,
  /** How eagerly the bike follows the keys (1/s), and the hardest it is flicked (rad/s^2). */
  wf: 9, snap: 11,
  /** How tightly the bars hold the bike to the wanted lean (1/s). */
  wn: 8,
  /** Body english: stiffness (N m/rad), limit (N m), roll inertia it works against, and its share of the job at speed. */
  hip: 2600, hmax: 700, inertia: 130, share: 0.3,
};

/**
 * The human: turns intent into bar torque and body position. It has no
 * privileged access to the physics - it can only push on the bars, move its
 * mass, dab a foot and work the controls, each with limited strength.
 */
export class RiderBrain {
  /** The help this rider listens to. */
  protected help: Readonly<Help> = HELP;
  leanTarget = 0;
  steerTarget = 0;
  readonly out: RiderOutput = {
    steerTorque: 0, rollTorque: 0, pitchTorque: 0, twist: [0, 0, 0], yawTorque: 0, paddle: 0, throttle: 0, frontBrake: 0, rearBrake: 0, clutch: 0, leanX: 0, push: 0,
    offset: [0, 0, 0], offsetVel: [0, 0, 0], feet: 1,
  };
  private leanTargetRate = 0;
  private leanTargetAcc = 0;
  private leanTrim = 0;
  private frontFeel = 900;
  /** Bike lean the lean keys are asking balance help for. */
  private asked = 0;
  private frontMod = 1;
  private rearMod = 1;
  private throttleMod = 1;
  private brakeLoadF = 900;
  private brakeLoadR = 1100;

  reset() {
    this.hill = 0;
    this.asked = this.out.leanX = this.out.push = 0;
    this.leanTarget = this.steerTarget = this.leanTrim = this.leanTargetRate = 0;
    this.frontMod = this.rearMod = this.throttleMod = 1;
    this.out.offset.fill(0);
    this.out.offsetVel.fill(0);
    this.out.feet = 1;
  }

  update(dt: number, b: Motorcycle, inp: RiderInput, a: Assists): RiderOutput {
    const o = this.out;
    const [front, rear] = b.wheels;
    const grounded = front.load > 0 || rear.load > 0;
    const v = b.forwardSpeed;
    const speed = Math.abs(v);
    const L = b.spec.wheelbase;
    const help = helpShare(this.help), calmGas = clamp(this.help.torque, 0, 1);

    // Balance help presses the lean keys for you. It has the same body, reach and speed as the player, and never touches the bars.
    const push = help > 0 ? help * this.autoLean(dt, b, inp) : 0, leanX = clamp(inp.leanX + push / AUTO.power, -1, 1); // throwing real weight about any faster upsets the bike
    this.out.leanX = leanX; this.out.push = push;
    this.moveBody(dt, inp, leanX, help, grounded, b.surge, b.pitch);

    // --- steering ---
    const moving = smoothstep(1.2, 4, v);
    // Slow bikes are steered: turn the bars, tip the bike under you. Fast bikes are countersteered.
    const flowing = smoothstep(3.5, 9, v);
    // How much of a direction change the body does; the bars do the rest.
    const body = 1 - (1 - STEER.share) * flowing;
    if (a.balance) {
      // Lean the player wants, capped by what the ground can hold.
      const mu = grounded ? 0.5 * (front.mu + rear.mu) : 0.9;
      const tyreLimit = Math.atan(mu * STEER.lean);
      const lockLimit = Math.atan((v * v * Math.tan(b.spec.maxSteer * 0.85)) / (L * 9.81));
      // No front wheel on the ground, no steering to catch a lean with.
      this.frontFeel += (front.load - this.frontFeel) * Math.min(1, dt * 7);
      const maxLean = Math.min(tyreLimit, lockLimit) * (0.25 + 0.75 * smoothstep(60, 450, this.frontFeel));
      const want = clamp(inp.steer + 0.35 * inp.leanX, -1, 1) * maxLean;
      // Smooth, trackable roll-in: a critically damped path to the wanted lean.
      const wf = STEER.wf;
      const snap = 5 + (STEER.snap - 5) * smoothstep(3, 8, v);
      const leanAcc = clamp(wf * wf * (want - this.leanTarget) - 2 * wf * this.leanTargetRate, -snap, snap);
      this.leanTargetAcc = leanAcc;
      this.leanTargetRate += leanAcc * dt;
      this.leanTarget += this.leanTargetRate * dt;
      if (!grounded) { // pick the plan back up from wherever the bike lands
        this.leanTarget += (b.lean - this.leanTarget) * Math.min(1, dt * 12);
        this.leanTargetRate = 0;
      }

      // Lateral acceleration that keeps lean on that path (inverted pendulum),
      // then the bar angle that produces it. Countersteer falls out of this: to
      // lean further right the wheels must first be steered out to the left.
      const wn = STEER.wn, zeta = 0.9, h = b.pendulumLength;
      const err = b.lean - this.leanTarget;
      const errRate = b.leanRate - this.leanTargetRate;
      const alat = 9.81 * Math.tan(clamp(b.lean, -1.1, 1.1)) + h * (wn * wn * err + 2 * zeta * wn * errRate - leanAcc * (1 - body));
      const v2 = Math.max(v * v, 6);
      // Trim out whatever the geometry misses (tyre slip, camber, cambered ground).
      // Only learn it in a settled corner, so transitions don't wind it up.
      const settled = grounded && speed > 3 && Math.abs(this.leanTargetRate) < 0.35;
      this.leanTrim = settled ? clamp(this.leanTrim + err * 14 * dt, -2.5, 2.5) : this.leanTrim * (1 - 5 * dt);
      const kin = Math.atan((L * (alat + this.leanTrim) * Math.cos(b.lean)) / (v2 * Math.cos(b.spec.rake)));
      // Rear stepped out past a normal slip angle: point the front where the bike is really going.
      const slide = rear.load > 0 ? Math.atan2(rear.vy, Math.max(speed, 3)) : 0;
      const drift = Math.sign(slide) * Math.max(0, Math.abs(slide) - 0.1);
      // On skipping, half-loaded wheels keep the bars calm: never ask for more than ~1.5 g of turn.
      const calm = Math.atan((L * 15) / v2) + 0.03;
      const riding = clamp(kin, -calm, calm) + 0.9 * drift;
      // Slowly, never swing the bars away from the turn being asked for.
      const away = 0.02 + 0.5 * flowing;
      const steered = this.leanTarget > 0.03 ? Math.max(riding, -away) : this.leanTarget < -0.03 ? Math.min(riding, away) : riding;
      const walking = inp.steer * b.spec.maxSteer * 0.8;
      const want2 = grounded ? walking + (steered - walking) * moving : this.airSteer(b, inp, a);
      let target = clamp(want2, -b.spec.maxSteer * 0.92, b.spec.maxSteer * 0.92);
      if (front.load > 0 && speed > 3) {
        // Don't push the front past its grip peak: more bar would only wash it out.
        const travel = b.steer + Math.atan2(front.vy, Math.max(Math.abs(front.vx), 1));
        target = clamp(target, travel - 0.17, travel + 0.17);
      }
      const prev = this.steerTarget;
      this.steerTarget += (target - prev) * (1 - Math.exp(-dt * 45));
      const rate = (this.steerTarget - prev) / dt;
      // Strong but finite arms, holding against whatever the bars push back with.
      o.steerTorque = clamp(1500 * (this.steerTarget - b.steer) + 48 * (rate - b.steerRate) - b.barLoad, -140, 140);
    } else {
      // The player's hands. With HELP at its defaults nothing here knows the speed or the lean,
      // and with no key pressed the bars are free: what the bike does next is its own physics.
      const key = inp.steer, held = Math.abs(key);
      const push = BARS.force * this.help.sensitivity * (1 + this.help.speed * Math.min(4.2, (speed / 30) ** 2));
      o.steerTorque = push * (key - held * (b.steer / BARS.reach)) - BARS.hands * b.steerRate;
      this.steerTarget = b.steer;
      this.leanTarget = b.lean;
      this.leanTargetRate = 0;
    }

    // --- roll help: feet at walking pace, hips when the front is up or airborne ---
    let hipRoll = 0;
    // With balance help the feet stay ready a little longer, where the body can't yet hold a slow bike.
    const dab = grounded ? 1 - smoothstep(1.2, 4 + 2.5 * help, speed) : 0;
    o.feet += ((grounded ? 1 - smoothstep(0.8, 2.6 + 2 * help, speed) : 0) - o.feet) * (1 - Math.exp(-dt * 8));
    // Hips and knees tipping a light bike into the turn: most of the job when slow, a nudge when fast.
    if (a.balance && grounded && Math.abs(b.lean) < 0.9) {
      const hips = moving * body;
      hipRoll = hips * clamp(STEER.hip * (this.leanTarget - b.lean) + STEER.hip * 0.17 * (this.leanTargetRate - b.leanRate) + STEER.inertia * this.leanTargetAcc, -STEER.hmax, STEER.hmax);
    }
    // The foot lets a slow bike lean into its turn; with balance help it props it up straight instead.
    const carveLean = Math.atan((v * v * Math.tan(b.steer)) / (L * 9.81)) * (1 - help);
    let roll = hipRoll;
    if (dab > 0 && Math.abs(b.lean) < 0.75) {
      roll += dab * clamp(-(1500 + 2500 * help) * (b.lean - carveLean) - (260 + 300 * help) * b.leanRate, -(420 + 1100 * help), 420 + 1100 * help);
    }
    const airborne = !grounded;
    const unsteerable = front.load <= 0;
    if (unsteerable && a.air > 0) {
      const twist = a.balance ? inp.steer : 0; // manual: the keys only turn the bars
      const target = airborne ? 0.35 * (twist + leanX) : 0.2 * (twist + leanX);
      const max = (airborne ? 150 : 190) * a.air;
      const asked = a.balance ? 1 : Math.abs(leanX); // manual: the body only does what the keys say
      roll += asked * clamp(-320 * (b.lean - target) - 75 * b.leanRate, -max, max);
    }
    // The push behind balance help's lean, through the pegs, so it acts before the body has finished moving.
    if (grounded) roll += push;
    o.rollTorque = roll;
    // In the air the legs and arms push the bike around under the body.
    o.pitchTorque = airborne ? a.air * (-60 * inp.leanY - 24 * b.pitchRate * (a.balance ? 1 : Math.abs(inp.leanY)) + this.levelOut(b, inp, a)) : 0;

    // --- right hand & feet ---
    o.clutch = inp.clutch;
    o.throttle = inp.throttle;
    o.frontBrake = inp.frontBrake;
    o.rearBrake = inp.rearBrake;
    const leaned = smoothstep(0.12, 0.45, Math.abs(b.lean));
    if (calmGas > 0) o.throttle += (Math.min(o.throttle, this.plantedGas(b, inp, calmGas)) - o.throttle) * calmGas;
    // Torque control also rolls off before the bike loops or spins up.
    const easeGas = a.throttle ? 1 : calmGas, easeBrakes = a.brakes ? 1 : 0;
    if (easeGas > 0) {
      let want = 1;
      if (front.load <= 0 && rear.load > 0) {
        // Sit back to ask for a wheelie; otherwise the front is only allowed to skim.
        const allow = 0.1 - 0.16 * leaned + 0.42 * clamp(-inp.leanY, 0, 1) * (1 - calmGas);
        want = clamp(1 - (b.pitchToGround + 0.35 * b.pitchRate - allow) / 0.3, 0, 1);
        if (b.pitchToGround > 0.75 && easeGas > 0.5) o.rearBrake = Math.max(o.rearBrake, 0.35); // cover the rear brake
      }
      if (rear.load > 0 && rear.slipX > 0.01) {
        // Upright, wheelspin is fun; leaned over it is a lowside.
        const start = Math.min(3 - 2.45 * leaned, 3 - 2 * calmGas);
        want = Math.min(want, clamp(1 - (rear.rho - start) * 1.5, (0.4 - 0.36 * leaned) * (1 - 0.9 * calmGas), 1));
      }
      this.throttleMod = approach(this.throttleMod, want, dt * (want < this.throttleMod ? 14 : 4));
      o.throttle *= 1 + (this.throttleMod - 1) * easeGas;
      // Crack the throttle to stop engine braking from dragging the rear around mid-corner.
      if (rear.load > 0 && rear.slipX < -0.02 && leaned > 0.2 && inp.clutch < 0.5 && a.throttle) o.throttle = Math.max(o.throttle, 0.22 * leaned);
    }
    if (easeBrakes > 0) {
      const ease = (mod: number, w: Wheel, allow: number, extra: number) => {
        const use = Math.abs(w.slipX) / (w.peakSlipX * allow) * (1 - leaned) + w.rho * leaned;
        const want = Math.min(clamp(1.9 - use - 0.45 * leaned, 0.06, 1), extra);
        return approach(mod, want, dt * (want < mod ? 25 : 6));
      };
      const rearLight = speed > 1.5 && front.load > 0 ? clamp((rear.load - 40) / 220 - b.pitchRate * -0.5, 0.25, 1) : 1;
      this.frontMod = speed > 1 ? ease(this.frontMod, front, 1, rearLight) : 1;
      this.rearMod = speed > 1 && rear.load > 0 ? ease(this.rearMod, rear, 1, 1) : 1;
      // Threshold braking: squeeze only as hard as the weight on each tyre can hold.
      const k = 1 - Math.exp(-dt * 14);
      this.brakeLoadF += (front.load - this.brakeLoadF) * k;
      this.brakeLoadR += (rear.load - this.brakeLoadR) * k;
      const spare = Math.sqrt(1 - (0.85 * leaned) ** 2); // the rest is busy cornering
      const cap = (w: Wheel, load: number, share: number) => (share * spare * w.mu * load * w.spec.radius) / w.spec.maxBrake;
      if (speed > 1 && grounded) { // in the air the brakes are a pitch control, so no limit
        o.frontBrake += (Math.min(o.frontBrake * this.frontMod, cap(front, this.brakeLoadF, 0.88)) - o.frontBrake) * easeBrakes;
        o.rearBrake += (Math.min(o.rearBrake * this.rearMod, cap(rear, this.brakeLoadR, 0.62)) - o.rearBrake) * easeBrakes;
        // Dip the clutch if engine braking on top of the pedal starts dragging the rear.
        if (rear.slipX < -0.6 * rear.peakSlipX && inp.throttle < 0.05) o.clutch = Math.max(o.clutch, 0.8 * easeBrakes);
      }
    }
    return o;
  }

  /** The most gas that keeps the front tyre pressed down enough to steer, and the rear from spinning up. */
  private plantedGas(b: Motorcycle, inp: RiderInput, strength: number) {
    const s = b.spec, m = s.mass + s.rider.mass, L = s.wheelbase;
    if (!b.drive.gear || b.airborne) return 1;
    const front = (s.mass * s.com[0] + s.rider.mass * s.rider.pos[0]) / (m * L);
    const high = (s.mass * s.com[1] + s.rider.mass * (s.rider.pos[1] + 0.05)) / m;
    const turning = Math.max(Math.abs(inp.steer), smoothstep(0.03, 0.2, Math.abs(b.lean)));
    const keep = 0.08 + 0.1 * strength + 0.06 * turning;
    const lift = ((front - keep) * m * 9.81 * L) / high;
    const rear = b.wheels[1], using = Math.min(1, Math.tan(Math.min(1.2, Math.abs(b.lean))) / Math.max(rear.mu, 0.1));
    const spin = (0.9 - 0.25 * strength) * rear.mu * m * 9.81 * (1 - keep) * Math.sqrt(Math.max(0.03, 1 - using * using));
    const fill = b.drive.fill(Math.min(lift, spin), s.rear.radius);
    return 1 - (1 - fill) ** (2 / 3); // undo the throttle butterfly's curve
  }

  /** Airborne: keep the front wheel pointed where the bike is travelling, ready to land. */
  private airSteer(b: Motorcycle, inp: RiderInput, a: Assists) {
    if (a.air < 1) return inp.steer * 0.35;
    const f = b.heading, hx = f.x, hz = f.z;
    const side = -b.vel.x * hz + b.vel.z * hx, along = b.vel.x * hx + b.vel.z * hz;
    return clamp(Math.atan2(side, Math.max(along, 3)), -0.5, 0.5) + inp.steer * 0.06;
  }

  /** With full assists and no input, the rider brings the bike in line with the flight path. */
  private levelOut(b: Motorcycle, inp: RiderInput, a: Assists) {
    if (a.air < 1 || Math.abs(inp.leanY) > 0.1) return 0;
    const path = Math.atan2(b.vel.y, Math.max(Math.hypot(b.vel.x, b.vel.z), 3));
    return clamp((clamp(path * 0.7, -0.45, 0.5) - b.pitch) * 220, -150, 150);
  }

  /** Push behind the body's lean (N m, + = right) that brings the bike to the lean being asked for. */
  private autoLean(dt: number, b: Motorcycle, inp: RiderInput) {
    const v = b.speed, k = AUTO;
    // Slow bikes fall into a lean, and slippery ground can't hold one. Braking needs grip too.
    const busy = Math.max(inp.frontBrake, 0.6 * inp.rearBrake);
    const most = Math.min(k.most * smoothstep(1, 14, v), Math.atan(b.gripAhead(1) * (k.grip - 0.5 * busy)));
    // Go with the bars: turned at walking pace the bike leans in, pushed at speed it tips the other way.
    const bars = inp.steer * (1 - 2 * smoothstep(3, 7, v));
    // Once the player leans, that is the direction they want: bars pushed the other way don't argue with it.
    const lean = k.ask * inp.leanX, turn = 0.8 * bars, both = lean * turn < 0 ? lean : clamp(lean + turn, -1, 1);
    this.asked = approach(this.asked, both * most, k.ease * dt);
    const { lean: stiff, rate, bars: angle, barRate } = k.feel;
    const push = curve(stiff, v) * (this.asked - b.lean) - curve(rate, v) * b.leanRate + curve(angle, v) * b.steer + curve(barRate, v) * b.steerRate;
    const over = Math.sign(b.lean) * Math.max(0, Math.abs(b.lean) - most);
    return clamp(push - k.limit * over, -k.power, k.power);
  }

  /** Slope the rider has got used to (rad, + is up). */
  private hill = 0;
  /** Move the rider's mass with limited speed, so a quick shift really shoves the bike. */
  private moveBody(dt: number, inp: RiderInput, leanX: number, help: number, grounded: boolean, surge: number, pitch: number) {
    const o = this.out;
    const up = inp.crouch ? -0.24 : inp.standing || !grounded ? 0.12 : 0;
    // Riders brace against acceleration without thinking about it; asking to sit back overrides that.
    const brace = grounded ? clamp(surge * 0.03, -0.1, 0.16) * clamp(1 + inp.leanY * 2, 0, 1) : 0;
    // Nose down a steep hill, hips go back over the seat to stay above the pegs. Leaning forward overrides that.
    this.hill += (pitch - this.hill) * Math.min(1, dt * 0.8); // the hill, not each bump on it
    const back = grounded ? clamp((this.hill + 0.2) * 0.8, -0.24, 0) * clamp(1 - inp.leanY * 2, 0, 1) : 0;
    const fwd = clamp((inp.leanY > 0 ? inp.leanY * 0.24 : inp.leanY * 0.36) + brace + back, -0.36, 0.28);
    const reach = BODY.reach + (BODY.hang.reach - BODY.reach) * help, side = BODY.speed + (BODY.hang.speed - BODY.speed) * help;
    const want = [fwd, up - 0.05 * Math.abs(inp.leanY), leanX * reach];
    const popping = up >= 0 && o.offset[1] < -0.02;
    const maxV = [1.7, popping ? 3.2 : 1.6, side];
    for (let i = 0; i < 3; i++) {
      const v = clamp((want[i] - o.offset[i]) * 14, -maxV[i], maxV[i]);
      const k = 1 - Math.exp(-dt * 30);
      o.offsetVel[i] += (v - o.offsetVel[i]) * k;
      o.offset[i] += o.offsetVel[i] * dt;
    }
  }
}
