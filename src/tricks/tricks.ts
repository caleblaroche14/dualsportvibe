import type { Motorcycle } from '../physics/motorcycle';

/** What each trick pays. Points a second for the held ones, points each for the rest. */
export const PAY = { wheelie: 90, stoppie: 220, slide: 70, air: 130, backflip: 1200, frontflip: 1600, whip: 350 };
/** Seconds a combo waits for the next trick before it's banked. */
export const HOLD = 2.6;

export interface Entry { name: string; points: number; /** Still going on. */ live?: boolean }
export type Said = { kind: 'banked'; points: number; best: boolean; count: number } | { kind: 'lost'; points: number };
type Held = 'wheelie' | 'stoppie' | 'slide';
const NAMES: Record<Held, string> = { wheelie: 'Wheelie', stoppie: 'Stoppie', slide: 'Slide' }, LEAST: Record<Held, number> = { wheelie: 0.7, stoppie: 0.45, slide: 0.6 };
/** How long a held trick may lapse, like a front wheel brushing the ground, and still count as one (s). */
const LAPSE = 0.18, TURN = 2 * Math.PI;

/**
 * Watches the bike and scores what it does. Tricks close together make a combo: their points add up, and every different
 * kind raises the multiplier. It pays out once you've ridden on for a moment. Crash first and it's gone.
 */
export class Tricks {
  /** Banked since the last reset, and the best single combo ever. */
  score = 0; best = 0;
  chain: Entry[] = [];
  /** Seconds left to add to the combo, of HOLD. */
  left = 0;
  private held: Partial<Record<Held, { time: number; off: number; points: number; share: number }>> = {};
  private air = 0; private round = 0; private tip = 0; private peak = 0; private from = [0, 0]; private far = 0; private smooth = 0;
  private counts = new Map<string, number>();

  /** Every different kind of trick in the combo adds one. */
  get times() { return Math.max(1, new Set(this.chain.map((c) => c.name.replace(/^(Double|Triple|Big|Huge) /, '').toLowerCase())).size); }
  get points() { return Math.round(this.chain.reduce((s, c) => s + c.points, 0)); }
  /** Forget the combo, as after being set down somewhere. The score stays. */
  drop() { this.chain = []; this.left = 0; this.held = {}; this.air = this.round = this.tip = this.peak = this.far = 0; this.counts.clear(); }
  reset() { this.drop(); this.score = 0; }

  /** Call every physics tick. Returns something when a combo pays out or is lost. */
  step(b: Motorcycle, dt: number): Said | undefined {
    if (b.crashed) { const p = this.points; this.drop(); return p >= 50 ? { kind: 'lost', points: p } : undefined; }
    const [f, r] = b.wheels, speed = b.speed, up = f.load <= 0 && r.load <= 0;
    this.smooth += (Math.abs(r.vy) - this.smooth) * (1 - Math.exp(-dt / 0.08));
    this.hold('wheelie', !up && f.load <= 0 && r.load > 0 && b.pitchToGround > 0.16 && speed > 2.5, 1 + Math.min(1.2, b.pitchToGround), dt);
    this.hold('stoppie', !up && r.load <= 0 && f.load > 0 && b.pitchToGround < -0.12 && speed > 1.5, 1 + Math.min(1.2, -b.pitchToGround), dt);
    this.hold('slide', !up && r.load > 0 && this.smooth > 2.2 && speed > 6, Math.min(2.2, 0.6 + this.smooth / 5), dt);
    if (up) {
      if (!this.air) { this.from = [b.pos.x, b.pos.z]; this.round = this.tip = this.peak = 0; }
      this.air += dt; this.round += b.pitchRate * dt; this.tip = b.roll; this.peak = Math.max(this.peak, Math.abs(b.roll)); this.far = Math.hypot(b.pos.x - this.from[0], b.pos.z - this.from[1]);
    } else if (this.air) this.land();
    const busy = up && this.air > 0.35 || this.chain.some((c) => c.live);
    if (busy) this.left = HOLD; else if (this.chain.length && (this.left -= dt) <= 0) return this.bank();
    return undefined;
  }

  private bank(): Said { const points = this.points * this.times, count = this.chain.length, best = points > this.best; this.score += points; if (best) this.best = points; this.drop(); return { kind: 'banked', points, best, count }; }
  /** The same trick again in one combo is worth less each time. */
  private worth(kind: string) { const n = this.counts.get(kind) ?? 0; this.counts.set(kind, n + 1); return 0.65 ** n; }
  private add(name: string, points: number, kind = name) { this.chain.push({ name, points: points * this.worth(kind) }); this.left = HOLD; }

  private hold(k: Held, on: boolean, rate: number, dt: number) {
    const h = this.held[k]; if (!h && !on) return;
    const q = h ?? (this.held[k] = { time: 0, off: 0, points: 0, share: 1 });
    if (on) { q.time += dt; q.off = 0; q.points += PAY[k] * rate * dt; } else if ((q.off += dt) > LAPSE) { delete this.held[k]; const c = this.chain.find((e) => e.live && e.name === NAMES[k]); if (c) c.live = false; return; }
    if (q.time < LEAST[k]) return;
    let c = this.chain.find((e) => e.live && e.name === NAMES[k]); if (!c) { this.chain.push((c = { name: NAMES[k], points: 0, live: true })); q.share = this.worth(k); }
    c.points = q.points * q.share;
  }
  private land() {
    const t = this.air, turns = Math.floor((Math.abs(this.round) + 1.1) / TURN); this.air = 0;
    if (t < 0.45) return;
    if (turns) this.add(`${['One ', 'Double ', 'Triple '][Math.min(2, turns - 1)]}${this.round > 0 ? 'backflip' : 'frontflip'}`.replace(/^One (.)/, (_, c: string) => c.toUpperCase()), (this.round > 0 ? PAY.backflip : PAY.frontflip) * turns ** 1.5, 'flip');
    else if (this.peak > 0.6 && Math.abs(this.tip) < this.peak - 0.25) this.add('Whip', PAY.whip * this.peak, 'whip');
    this.add(t > 2 ? 'Huge air' : t > 1.1 ? 'Big air' : 'Air', PAY.air * t ** 1.5 + this.far * 1.5, 'air');
  }
}
