/** Weather for Graphics V2: what the sky is doing, how it drifts from one thing to the next, and how wet that leaves the ground. */
export const SKIES = { clear: 'Clear', cloudy: 'Cloudy', fog: 'Fog', rain: 'Rain', storm: 'Storm' } as const;
export type Sky = keyof typeof SKIES;
export type Choice = Sky | 'auto';

/** All 0 to 1. */
export interface Air { cloud: number; dark: number; fog: number; rain: number; wind: number }
const LOOK: Record<Sky, Air> = {
  clear: { cloud: 0, dark: 0, fog: 0, rain: 0, wind: 0.14 },
  cloudy: { cloud: 0.5, dark: 0.15, fog: 0.04, rain: 0, wind: 0.3 },
  fog: { cloud: 0.8, dark: 0.1, fog: 1, rain: 0, wind: 0.03 },
  rain: { cloud: 0.95, dark: 0.45, fog: 0.3, rain: 0.55, wind: 0.4 },
  storm: { cloud: 1, dark: 0.68, fog: 0.36, rain: 1, wind: 1 },
};
/** What tends to follow what. Storms only build out of rain, and rain only out of cloud. */
const NEXT: Record<Sky, [Sky, number][]> = {
  clear: [['cloudy', 0.75], ['fog', 0.25]],
  cloudy: [['rain', 0.5], ['clear', 0.4], ['fog', 0.1]],
  fog: [['clear', 0.55], ['cloudy', 0.45]],
  rain: [['storm', 0.4], ['cloudy', 0.6]],
  storm: [['rain', 0.7], ['cloudy', 0.3]],
};
/** How hard it blows: with the weather, or held at one strength. */
export const WINDS = { calm: ['Calm', 0], breeze: ['Breeze', 0.22], windy: ['Windy', 0.55], gale: ['Gale', 1] } as const;
export type Blow = keyof typeof WINDS | 'auto';
const KEY = 'weather', WIND_KEY = 'wind', KEYS = Object.keys(LOOK.clear) as (keyof Air)[];

export class Weather {
  choice: Choice = 'auto';
  /** What it's becoming, or already is. */
  sky: Sky = 'clear';
  now: Air = { ...LOOK.clear };
  /** How wet the ground is. It lags behind the rain, and dries slowly. */
  wet = 0;
  /** How full the puddles are. They swell over a few minutes of rain, and take longer to drain. */
  pools = 0;
  /** The wind. `way`: where it blows toward (radians, 0 = east, + = south). `speed`: m/s right now, gusts and all. */
  way = 0.5; speed = 2; blow: Blow = 'auto';
  /** The unit direction of `way`. */
  get wx() { return Math.cos(this.way); }
  get wz() { return Math.sin(this.way); }
  /** Lightning, 0 to 1. */
  flash = 0;
  /** Lightning struck: how far off, in metres. */
  onStrike?: (away: number) => void;
  private held = 0; private from: Air = { ...LOOK.clear }; private t = 1; private over = 1;
  private left = 100; private bolt = 6; private lit = 9; private clock = 0; private veer = 0; private hold = 60;

  constructor(private rnd: () => number = Math.random) { this.way = this.veer = rnd() * 6.283; }

  pick(c: Choice) { this.choice = c; if (c === 'auto') this.left = 40 + this.rnd() * 60; else this.turn(c, 7); }
  private turn(to: Sky, seconds: number) { if (to === this.sky && this.t >= 1) return; this.sky = to; this.from = { ...this.now }; this.t = 0; this.over = seconds; }

  update(dt: number) {
    this.clock += dt;
    if (this.choice === 'auto' && (this.left -= dt) < 0) {
      let q = this.rnd(); const list = NEXT[this.sky];
      this.turn((list.find(([, p]) => (q -= p) < 0) ?? list[0])[0], 45);
      this.left = 45 + 100 + this.rnd() * 160;
    }
    this.t = Math.min(1, this.t + dt / this.over);
    const k = this.t * this.t * (3 - 2 * this.t), to = LOOK[this.sky];
    for (const n of KEYS) this.now[n] = this.from[n] + (to[n] - this.from[n]) * k;
    // The wind backs and veers a little all the time, and swings right round now and then, faster when it's rough.
    if (this.blow !== 'auto') { const to = WINDS[this.blow][1], step = dt * 0.25; this.now.wind = this.held = this.held + Math.max(-step, Math.min(step, to - this.held)); } else this.held = this.now.wind;
    if ((this.hold -= dt) < 0) { this.hold = 60 + this.rnd() * 150; this.veer += (this.rnd() - 0.5) * 2.4; }
    this.way += (this.veer + 0.22 * Math.sin(this.clock * 0.07) + 0.1 * Math.sin(this.clock * 0.19) - this.way) * (1 - Math.exp(-dt / 25));
    const c = this.clock, gust = 0.5 + 0.3 * Math.sin(c * 0.31 + 2 * Math.sin(c * 0.09)) + 0.2 * Math.sin(c * 0.83 + 1);
    this.speed = (1 + 15 * this.now.wind) * (0.7 + 0.6 * gust);
    this.now.rain *= 0.84 + 0.16 * Math.sin(this.clock * 0.21) * Math.sin(this.clock * 0.077 + 1); // it comes in waves
    this.wet += this.now.rain > this.wet ? (Math.min(1, this.now.rain * 1.5) - this.wet) * (1 - Math.exp(-dt / 14)) : -Math.min(this.wet, dt / 150);
    this.pools += this.now.rain > 0.05 ? (Math.min(1, this.now.rain * 1.7) - this.pools) * (this.now.rain * 1.7 > this.pools ? 1 - Math.exp(-dt / 70) : 0) : -Math.min(this.pools, dt / 420);
    // Lightning: two quick pulses, then quiet for a while.
    this.lit += dt;
    if (this.now.dark > 0.6 && this.now.rain > 0.5 && (this.bolt -= dt) < 0) { this.bolt = 7 + this.rnd() * 16; this.lit = 0; this.onStrike?.(500 + this.rnd() * 2600); }
    const l = this.lit; this.flash = l > 1 ? 0 : Math.max(Math.exp(-l * 9) * 0.7, l > 0.16 ? Math.exp(-(l - 0.16) * 6) : 0);
  }
}
export const WEATHER = new Weather();
export function loadWeather() { const b = typeof localStorage === 'undefined' ? null : localStorage.getItem(WIND_KEY); if (b && b in WINDS) WEATHER.blow = b as Blow; const s = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY); if (s && s !== 'auto' && s in SKIES) { WEATHER.pick(s as Sky); for (let i = 0; i < 400; i++) WEATHER.update(0.5); } } // already under way when the game opens
export function pickWeather(c: Choice) { WEATHER.pick(c); localStorage.setItem(KEY, c); }
export function pickWind(b: Blow) { WEATHER.blow = b; localStorage.setItem(WIND_KEY, b); }
const POINTS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
/** Like a forecast: winds are named for where they come from. */
export const windSays = (metric: boolean, w = WEATHER) => `${Math.round(w.speed * (metric ? 3.6 : 2.237))} ${metric ? 'km/h' : 'mph'} from the ${POINTS[(((Math.round((w.way + Math.PI) / (Math.PI / 4)) % 8) + 8) % 8)]}`;
