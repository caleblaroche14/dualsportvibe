import type { EngineSpec } from './specs';
import { approach, clamp, curve, RPM, smoothstep } from './math';

export interface DriveInput {
  throttle: number;
  /** 0 = lever out, 1 = pulled in. */
  clutch: number;
  /** Rider's left hand is handled for you: launches, no stalls, rev-matched downshifts. */
  autoClutch: boolean;
}

/** Engine, slipping wet clutch and sequential gearbox. */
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
  }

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
   * Returns the new wheel speed after the clutch impulse.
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
      if (down && inp.autoClutch && this.nextGear > 0) throttle = clamp((target - this.omega) * 0.02, 0, 1);
      else throttle = 0;
      if (this.shiftTimer <= 0) { this.gear = this.nextGear; this.reengage = 0; }
    }
    this.reengage = approach(this.reengage, 1, dt / 0.09);

    // --- combustion ---
    if (rpm > s.limiter) this.limiting = true;
    else if (rpm < s.limiter - 250) this.limiting = false;
    let torque = 0;
    const drag = s.brake0 + (s.brake1 * Math.max(rpm, 0)) / 1000;
    if (this.running) {
      const fill = 1 - Math.pow(1 - throttle, 1.5); // butterfly flow is front-loaded
      const fire = this.limiting ? 0 : fill;
      torque = curve(s.torque, rpm) * fire - drag * (1 - fire);
      if (rpm < s.idle) torque += (s.idle - rpm) * 0.05;
      if (rpm < 550 && !inp.autoClutch) this.running = false;
      this.load = fire;
    } else {
      torque = -clamp(this.omega * 2, -drag * 3, drag * 3);
      this.load = 0;
    }
    let we = this.omega + (torque * dt) / s.inertia;
    let ww = wheelOmega;

    // --- clutch: solve for the impulse that syncs both sides, limited by plate friction ---
    const G = this.ratio();
    let bite = (1 - smoothstep(0.15, 0.85, inp.clutch)) * this.reengage;
    if (this.shiftTimer > 0) bite = 0;
    if (inp.autoClutch && G > 0) {
      const slip = we - ww * G;
      if (this.locked && ww * G * RPM < s.idle * 0.92) this.locked = false;
      if (!this.locked && Math.abs(slip) < 12 && rpm > s.idle * 1.05) this.locked = true;
      if (!this.locked) {
        const lo = s.idle * 1.08 + throttle * 900;
        bite *= smoothstep(lo, lo + 2100, rpm);
      }
    }
    this.engagement = G > 0 ? bite : 0;
    if (G > 0 && bite > 0) {
      const cap = s.clutchNm * bite * dt;
      const J = clamp((we - ww * G) / (1 / s.inertia + (G * G) / wheelInertia), -cap, cap);
      we -= J / s.inertia;
      ww += (J * G * (J > 0 ? s.efficiency : 1)) / wheelInertia;
    }

    this.omega = Math.max(we, 0);
    this.crankAccel = (this.omega - before) / dt;
    return ww;
  }
}
