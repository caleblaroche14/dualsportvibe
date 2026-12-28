import { clamp } from '../physics/math';

/**
 * Sideways weight from two keys. A tap moves one step and stays there. A hold leans further and further
 * that way, right across if need be, and letting go of it sits the rider back up.
 */
export class Notches {
  static readonly STEPS = 5;
  /** Seconds before a press counts as a hold, and between steps after that. */
  static readonly DELAY = 0.18;
  static readonly REPEAT = 0.05;
  private at = 0;
  private dir = 0;
  private wait = 0;
  private holding = false;
  /** Both keys were pressed: wait for them to be let go. */
  private stopped = false;

  /** -1..1 */
  get value() { return this.at / Notches.STEPS; }

  update(dt: number, left: boolean, right: boolean) {
    if (left && right) { this.at = this.dir = 0; this.holding = false; this.stopped = true; return; }
    const dir = +right - +left;
    if (!dir) {
      if (this.holding) this.at = 0;
      this.dir = 0; this.holding = this.stopped = false;
      return;
    }
    if (this.stopped) return;
    if (dir !== this.dir) { this.dir = dir; this.wait = Notches.DELAY; this.holding = false; this.move(dir); return; }
    for (this.wait -= dt; this.wait <= 0; this.wait += Notches.REPEAT) { this.holding = true; this.move(dir); }
  }
  private move(dir: number) { this.at = clamp(this.at + dir, -Notches.STEPS, Notches.STEPS); }
  reset() { this.at = this.dir = 0; this.holding = false; this.stopped = true; }
}
