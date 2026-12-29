import { clamp } from './math';

/** Whether crashes hurt the bike. */
export const DAMAGE = { on: true };
export const loadDamage = () => { DAMAGE.on = globalThis.localStorage?.getItem('damage') !== '0'; };

type Part = 'bars' | 'front' | 'rear' | 'engine' | 'wheel' | 'lamp';
/** Knocks softer than this bend nothing (N), and the push past it that wrecks a part outright (N s). */
const TOUGH = 3500, WRECK: Record<Part, number> = { bars: 750, front: 800, rear: 260, engine: 380, wheel: 650, lamp: 420 };
/** What each solid spot on the bike belongs to, in the order the bike lists them, then its two wheels. Shares of the blow. */
const SPOTS: Partial<Record<Part, number>>[] = [
  { bars: 1, front: 1 }, { bars: 1 }, { rear: 1 }, {}, { engine: 1 }, { engine: 1 }, { engine: 0.5, lamp: 0.3 }, { engine: 0.5, lamp: 0.3 },
  {}, { lamp: 1, bars: 0.3 }, {}, {}, { wheel: 1 }, { wheel: 1 }, { wheel: 0.8, bars: 0.35, lamp: 0.2 }, {},
];
/** What the worst of it does: bars crooked by this much (rad), and shares of braking and power lost. */
export const WORST = { bend: 0.15, pull: 0.2, front: 0.7, rear: 0.7, engine: 0.35, hop: 0.006 };

/** What crashing has done to the bike. It stays that way until the bike is fixed. */
export class Damage {
  /** 0 as new to 1 wrecked. */
  readonly parts: Record<Part, number> = { bars: 0, front: 0, rear: 0, engine: 0, wheel: 0, lamp: 0 };
  /** Which way the bars went, 1 right. */
  private side = 1;
  any = false;
  /** Knocks from the last moment, which only count if they turn out to be part of a crash. */
  private due: [i: number, push: number][] = []; private age = 0;

  /** A knock of `force` newtons for `dt` seconds on spot `i`. */
  hit(i: number, force: number, dt: number) {
    if (force < TOUGH || !DAMAGE.on || !SPOTS[i]) return;
    const d = this.due.find((q) => q[0] === i); if (d) d[1] += (force - TOUGH) * dt; else this.due.push([i, (force - TOUGH) * dt]);
  }
  /** Once a step. Riding over something rough, and staying on, does no harm. */
  settle(crashed: boolean, dt: number) {
    if (!this.due.length) return;
    if (crashed) { for (const [i, push] of this.due) this.bang(i, push); this.due.length = 0; this.age = 0; } else if ((this.age += dt) > 0.4) { this.due.length = 0; this.age = 0; }
  }
  private bang(i: number, push: number) {
    for (const [k, share] of Object.entries(SPOTS[i] ?? {}) as [Part, number][]) {
      if (k === 'bars' && this.parts.bars < 0.02) this.side = i === 0 ? -1 : i === 1 ? 1 : this.side; // knocked back on the end that hit
      this.parts[k] = Math.min(1, this.parts[k] + (push * share) / WRECK[k]); this.any = true;
    }
  }
  fix() { for (const k of Object.keys(this.parts) as Part[]) this.parts[k] = 0; this.any = false; this.due.length = 0; }

  /** Small knocks don't show: what's left past a fifth, 0 to 1. */
  private bad(k: Part) { return DAMAGE.on ? clamp((this.parts[k] - 0.2) / 0.8, 0, 1) : 0; }
  /** How crooked the bars sit (rad), + right. */
  get bend() { return this.any ? this.side * WORST.bend * this.bad('bars') : 0; }
  /** The same as a steady push on the steering. */
  get pull() { return this.any ? this.side * WORST.pull * this.bad('bars') : 0; }
  /** Share of each brake and of the engine that still works. */
  get frontBrake() { return 1 - WORST.front * this.bad('front'); }
  get rearBrake() { return 1 - WORST.rear * this.bad('rear'); }
  get power() { return 1 - WORST.engine * this.bad('engine'); }
  /** How far out of round the front wheel is (m). */
  get hop() { return WORST.hop * this.bad('wheel'); }
  /** The headlight: 1 fine, 0 smashed. */
  get lamp() { const b = this.bad('lamp'); return b > 0.45 ? 0 : 1 - b; }
  /** What's wrong, in words. */
  list(): string[] {
    if (!this.any) return []; const b = (k: Part) => this.bad(k), out: string[] = [];
    if (b('bars')) out.push(b('bars') > 0.55 ? 'Badly bent bars' : 'Bent bars');
    if (b('front')) out.push(b('front') > 0.55 ? 'Snapped brake lever' : 'Bent brake lever');
    if (b('rear')) out.push('Bent rear brake pedal');
    if (b('wheel')) out.push('Bent front wheel');
    if (b('engine')) out.push(b('engine') > 0.55 ? 'Engine barely running' : 'Engine down on power');
    if (b('lamp')) out.push(this.lamp ? 'Cracked headlight' : 'Smashed headlight');
    return out;
  }
}
