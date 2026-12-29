import type { EngineSpec } from './specs';
import { approach, clamp, curve, RPM, smoothstep } from './math';

/** Mean pressure lost to squeezing air that never burns (bar). */
const SQUEEZE = 0.55;

export interface DriveInput {
  throttle: number;
  /** 0 = lever out, 1 = pulled in. */
  clutch: number;
  /** Rider's left hand is handled for you: launches, no stalls, rev-matched downshifts. */
  autoClutch: boolean;
  /** Whoever works the clutch also blips the gas on the way down the gears, so the next one goes in without a jerk. */
  blip?: boolean;
}

/**
 * Everything between the piston and the rear tyre, in the order power goes through it:
 * crank -> wet clutch -> gearbox -> chain and rubber cush drive -> wheel.
 *
 * Shut the gas and the same path runs backwards: the tyre has to turn an engine that is dragging air past a closed
 * throttle and rubbing on itself. That drag is multiplied by the gearing, so a low gear holds the bike back hardest.
 */
export class Drivetrain {
  omega: number;
  gear = 1;
  running = true;
  /** 0..1 clutch bite actually applied. */
  engagement = 0;
  limiting = false;
  /** Crank angular acceleration of the last step, for the chassis reaction torque. */
  crankAccel = 0;
  /** 0..1, how hard the engine is working. For audio. */
  load = 0;

  private shiftTimer = 0;
  private nextGear = 1;
  private reengage = 1;
  private locked = false;
  /** Gearbox input shaft, turning at crank speed when the clutch is home. */
  private shaft = 0;
  /** How far the chain and cush rubber are wound up, rad at the wheel. + is driving. */
  private wind = 0;
  /** The gear the shaft is meshed in. */
  private meshed = -1;
  private letOut = 0.09;
  private hand = 0;

  constructor(public spec: EngineSpec) {
    this.omega = spec.idle / RPM;
  }

  get rpm() { return this.omega * RPM; }
  get shifting() { return this.shiftTimer > 0; }

  /** Engine turns per wheel turn. 0 in neutral. */
  ratio(gear = this.gear) {
    return gear > 0 ? this.spec.primary * this.spec.final * this.spec.gears[gear - 1] : 0;
  }

  reset() {
    this.omega = this.spec.idle / RPM;
    this.gear = this.nextGear = 1;
    this.running = true;
    this.shiftTimer = 0;
    this.engagement = 0;
    this.locked = false;
    this.shaft = this.wind = 0; this.meshed = -1;
  }

  /** Share of full pull (0..1) that pushes the tyre with `force` (N), allowing for `drag` (Nm) if given. */
  fill(force: number, radius: number, drag = 0) {
    const G = this.ratio(), low = drag, e = this.spec.efficiency;
    return G ? clamp(((force * radius) / (G * e) + low) / Math.max(curve(this.spec.torque, this.rpm) + low, 1), 0, 1) : 0;
  }
  /**
   * Torque it takes to turn the engine over with the gas shut (Nm). Heywood's fit for rubbing and breathing, plus `suck` for
   * pulling against a closed throttle, plus SQUEEZE for what each compression loses to the cold walls and past the rings.
   */
  drag(rpm = this.rpm) { const k = Math.max(rpm, 0) / 1000; return ((0.97 + SQUEEZE + this.spec.suck + 0.15 * k + 0.05 * k * k) * 1e5 * this.spec.cc * 1e-6) / (4 * Math.PI); }

  /** dir +1 / -1. Returns false when the box refuses (end of range, or it would over-rev). */
  shift(dir: number, wheelOmega: number): boolean {
    if (this.shiftTimer > 0) return false;
    const g = this.gear + dir;
    // Neutral has its own control, so a stray downshift can't leave you revving on the spot.
    if (g < 1 || g > this.spec.gears.length) return false;
    if (dir < 0 && g > 0 && wheelOmega * this.ratio(g) * RPM > this.spec.limiter * 1.08) return false;
    this.nextGear = g;
    this.shiftTimer = dir > 0 ? 0.11 : 0.15;
    return true;
  }

  /** Toggle neutral from a standstill or crawl. */
  toggleNeutral(wheelOmega: number) {
    if (this.shiftTimer > 0 || (this.gear > 1 && wheelOmega > 12)) return;
    this.nextGear = this.gear === 0 ? 1 : 0;
    this.shiftTimer = 0.12;
  }

  start() { if (!this.running) { this.running = true; this.omega = this.spec.idle / RPM; } }

  /**
   * Advance one step. `wheelOmega` already includes tyre torque.
   * Returns the new wheel speed after the chain's pull.
   */
  step(dt: number, wheelOmega: number, wheelInertia: number, inp: DriveInput): number {
    const s = this.spec;
    const before = this.omega;
    let throttle = clamp(inp.throttle, 0, 1);
    const rpm = this.rpm;

    // --- gearbox ---
    if (this.shiftTimer > 0) {
      this.shiftTimer -= dt;
      const down = this.nextGear < this.gear;
      const target = wheelOmega * this.ratio(this.nextGear);
      // Going up, the spark is cut. Going down, the revs only rise if someone blips the gas.
      if (!down) throttle = 0; else if (inp.blip && this.nextGear > 0) throttle = clamp((target - this.omega) * 0.02, 0, 1);
      if (this.shiftTimer <= 0) { this.gear = this.nextGear; this.reengage = 0; this.letOut = down && !inp.blip ? 0.26 : 0.09; }
    }
    this.reengage = approach(this.reengage, 1, dt / this.letOut);

    // --- combustion ---
    if (rpm > s.limiter) this.limiting = true;
    else if (rpm < s.limiter - 250) this.limiting = false;
    let torque = 0;
    const drag = this.drag(rpm);
    if (this.running) {
      const fill = 1 - Math.pow(1 - throttle, 1.5); // butterfly flow is front-loaded
      const fire = this.limiting ? 0 : fill;
      torque = curve(s.torque, rpm) * fire - drag * (1 - fire) * smoothstep(s.idle * 0.95, s.idle * 1.3, rpm); // the idle jet feeds it just enough to keep turning
      if (rpm < s.idle) torque += (s.idle - rpm) * 0.05;
      if (rpm < 550 && !inp.autoClutch) this.running = false;
      this.load = fire;
    } else {
      torque = -clamp(this.omega * 2, -drag * 3, drag * 3);
      this.load = 0;
    }
    let we = this.omega + (torque * dt) / s.inertia;
    let ww = wheelOmega;

    // --- clutch: how hard the plates are pressed together ---
    const G = this.ratio();
    if (this.gear !== this.meshed) { this.meshed = this.gear; this.shaft = G ? ww * G : we; this.wind = 0; } // dogs drop into the new gear
    let bite = (1 - smoothstep(0.15, 0.85, inp.clutch)) * this.reengage;
    if (this.shiftTimer > 0) bite = 0;
    if (inp.autoClutch && G > 0) {
      const slip = we - ww * G, rolling = ww * G * RPM;
      if (this.locked && rolling < s.idle * 0.92) this.locked = false;
      if (!this.locked && Math.abs(slip) < 12 && rpm > s.idle * 1.05) this.locked = true;
      if (this.locked) this.hand = 0;
      else {
        const lo = s.idle * 1.08 + throttle * 900;
        // Pulling away it feeds in with the revs. Already rolling, it lets the lever out smoothly.
        this.hand = Math.min(approach(this.hand, 1, dt / 0.3), smoothstep(s.idle * 1.1, s.idle * 1.7, rolling));
        bite *= Math.max(smoothstep(lo, lo + 2100, rpm), this.hand);
      }
    }
    this.engagement = G > 0 ? bite : 0;
    const Js = s.shaft;
    if (G > 0) {
      // Friction plates hold up to a limit. A slipper clutch lets go sooner when the wheel drives the engine.
      const J = clamp((we - this.shaft) / (1 / s.inertia + 1 / Js), -(s.backNm ?? s.clutchNm) * bite * dt, s.clutchNm * bite * dt);
      we -= J / s.inertia; this.shaft += J / Js;

      // --- chain: a little slack, then rubber. It can pull along the top or, on a shut throttle, along the bottom ---
      const speed = this.shaft / G - ww;
      this.wind += speed * dt;
      const tight = Math.abs(this.wind) - s.slack;
      let pull = 0;
      if (tight > 0) { const d = Math.sign(this.wind); pull = d * Math.max(0, s.cush * tight + s.cushC * speed * d); }
      // Gears and chain rub whichever way power flows, so the overrun costs the wheel more than the engine takes.
      ww += (pull * dt) / wheelInertia;
      this.shaft -= ((pull > 0 ? pull / s.efficiency : pull * s.efficiency) * dt) / (G * Js);
    } else { this.shaft = we; this.wind = 0; }

    this.omega = Math.max(we, 0);
    this.crankAccel = (this.omega - before) / dt;
    return ww;
  }
}
