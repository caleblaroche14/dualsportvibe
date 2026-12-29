import type { Course, Gate } from './course';

/** One go at the race: starts itself at the first gate, and stops at the last if every gate between was ridden through. */
export class RaceRun {
  state: 'ready' | 'running' | 'done' = 'ready';
  /** Seconds since the start gate. */
  time = 0;
  /** Time at each gate between start and finish. */
  splits: number[] = [];
  private x = NaN; private z = NaN;
  private next = 1;
  constructor(readonly course: Course) {}
  get done() { return this.state === 'done'; }
  /** The gate gone through most recently. */
  get last(): Gate | undefined { return this.state === 'running' ? this.course.gates[this.next - 1] : undefined; }
  get ahead(): Gate { return this.course.gates[this.state === 'running' ? this.next : 0]; }
  reset() { this.state = 'ready'; this.time = 0; this.splits = []; this.next = 1; this.x = NaN; }
  /** Set down somewhere else: that doesn't count as riding through anything. */
  moved(x: number, z: number) { this.x = x; this.z = z; }
  /** Call every physics tick. Returns what just happened. */
  step(x: number, z: number, dt: number): 'start' | 'split' | 'finish' | undefined {
    const px = this.x, pz = this.z; this.x = x; this.z = z;
    if (Number.isNaN(px)) return undefined;
    // Back over the start line, going down: a fresh go.
    const g0 = this.course.gates[0], over = cross(g0, px, pz, x, z);
    if (over >= 0) { this.state = 'running'; this.time = (1 - over) * dt; this.splits = []; this.next = 1; return 'start'; }
    if (this.state !== 'running') return undefined;
    const u = cross(this.course.gates[this.next], px, pz, x, z);
    if (u < 0) { this.time += dt; return undefined; }
    const at = this.time + u * dt; this.time += dt;
    if (this.next === this.course.gates.length - 1) { this.time = at; this.state = 'done'; return 'finish'; }
    this.splits.push(at); this.next++;
    return 'split';
  }
}
/** How far through this step (0..1) the gate was crossed, going the right way, or -1. */
function cross(g: Gate, ax: number, az: number, bx: number, bz: number) {
  const a = (ax - g.x) * g.tx + (az - g.z) * g.tz, b = (bx - g.x) * g.tx + (bz - g.z) * g.tz;
  if (a >= 0 || b < 0 || b - a > 5) return -1;
  const u = -a / (b - a), x = ax + (bx - ax) * u - g.x, z = az + (bz - az) * u - g.z;
  return Math.abs(z * g.tx - x * g.tz) <= g.half ? u : -1;
}
