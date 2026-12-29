/** Keeps the frame rate up by drawing fewer pixels when the machine can't keep up, and more again when it can. */
export class Steady {
  /** Share of full sharpness being drawn, each way. */
  scale = 1;
  private time = 0; private frames = 0; private wait = 0; private patience = 6; private calm = 0; private raised = false;
  private before = 0; private stuck = 0; private from = 1; private rest = 20;
  /** `goal`: slowest acceptable frame (ms). */
  constructor(private goal = 1000 / 57, private least = 0.55) {}
  reset() { this.scale = 1; this.time = this.frames = this.calm = this.before = this.stuck = 0; this.wait = 1.5; this.patience = 6; this.from = 1; this.rest = 20; this.raised = false; }
  /** Call every frame with how long the last one took (s). True when `scale` changed. */
  frame(dt: number): boolean {
    if (dt <= 0) return false;
    if (dt > 0.09) { this.wait = Math.max(this.wait, 0.8); this.time = this.frames = 0; return false; } // a load or a hidden tab, not slow drawing
    if (this.wait > 0) { this.wait -= dt; return false; }
    this.time += dt; this.frames++; if (this.time < 0.6) return false;
    const ms = (this.time / this.frames) * 1000, was = this.scale; this.time = this.frames = 0;
    if (ms > this.goal * 1.04) {
      this.calm = 0; if (this.raised) { this.patience = Math.min(90, this.patience * 2.5); this.raised = false; }
      // Fewer pixels made no difference: something else is slow, so sharpness may as well come back.
      if (this.before && ms > this.before * 0.95) { if (++this.stuck > 1) { this.scale = this.from; this.stuck = 0; this.before = 0; this.wait = this.rest; this.rest = Math.min(120, this.rest * 2); return this.scale !== was; } } else { this.stuck = 0; this.from = was; }
      this.before = ms; this.scale = Math.max(this.least, this.scale * Math.max(0.8, Math.min(0.93, Math.sqrt(this.goal / ms))));
    } else { this.calm += 0.6; this.before = 0; if (this.raised && this.calm > 3) this.raised = false; if (this.scale < 1 && this.calm >= this.patience) { this.scale = Math.min(1, this.scale * 1.12); this.raised = true; this.calm = 0; } }
    if (Math.abs(this.scale - was) < 0.005) return false;
    this.wait = 0.25; return true;
  }
}
