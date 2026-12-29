import type { Stream } from '../world/mountain';
import { type Ears, Spot } from './space';

/** What can be heard from where the rider is, each 0..1, and where the nearest running water and lake shore are. */
export interface Ambience { stream: number; streamAt: [number, number, number]; lake: number; lakeAt: [number, number, number]; woods: number; high: number }

/** Works out what is within earshot. `shore` is how far down z the lake begins. */
export function listen(streams: Stream[], shore: number, summit: number, x: number, y: number, z: number): Ambience {
  let best = 1e9, bx = 0, by = 0, bz = 0, fall = 0;
  for (const s of streams) for (let i = 0; i < s.x.length; i++) {
    // Along each stretch, not just at its ends, so the sound glides down the stream beside you.
    const n = Math.min(i + 1, s.x.length - 1), ex = s.x[n] - s.x[i], ez = s.z[n] - s.z[i], t = Math.max(0, Math.min(1, ((x - s.x[i]) * ex + (z - s.z[i]) * ez) / (ex * ex + ez * ez || 1)));
    const px = s.x[i] + ex * t, pz = s.z[i] + ez * t, d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < best) { best = d; bx = px; bz = pz; by = s.bed[i] + (s.bed[n] - s.bed[i]) * t; const j = Math.min(i + 1, s.x.length - 1), k = Math.max(0, j - 4); fall = (s.bed[k] - s.bed[j]) / (3 * Math.max(1, j - k)); }
  }
  const d = Math.sqrt(best);
  const near = Math.max(0, 1 - d / 75), off = Math.max(0, shore - z), high = Math.min(1, Math.max(0, (y - summit * 0.72) / (summit * 0.2)));
  return { stream: near * near * (0.6 + 0.4 * Math.min(1, fall * 5)), streamAt: [bx, by, bz], lake: Math.max(0, 1 - off / 190) ** 2, lakeAt: [x, 0, Math.max(z, shore)], woods: 1 - high, high };
}

/** Running water, lapping waves, wind in the trees and birdsong, all made from noise and sine waves. */
export class NatureAudio {
  private g: Record<'stream' | 'hiss' | 'lake' | 'trees', GainNode>;
  private spot: Record<'stream' | 'lake', Spot>;
  private out: GainNode;
  /** Where the bike's own splashes go. */
  own!: AudioNode;
  private plop = 0; private song = 0; private clock = 0;
  private wasWet = false;

  constructor(private ctx: AudioContext, private ears: Ears, to: AudioNode, private noise: AudioBuffer, wide: AudioNode) {
    this.out = ctx.createGain(); this.out.connect(to);
    this.spot = { stream: new Spot(ctx, ears, this.out), lake: new Spot(ctx, ears, this.out) };
    const loop = (type: BiquadFilterType, f: number, q: number, rate: number, dest: AudioNode) => {
      const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noise; s.loop = true; s.playbackRate.value = rate; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0;
      s.connect(b).connect(g).connect(dest); s.start(0, Math.random()); return g;
    };
    this.g = { stream: loop('bandpass', 620, 0.6, 0.7, this.spot.stream.input), hiss: loop('bandpass', 2600, 0.5, 1, this.spot.stream.input), lake: loop('lowpass', 520, 0.3, 0.6, this.spot.lake.input), trees: loop('bandpass', 900, 0.4, 0.5, wide) };
  }
  /** `speed` hides the quiet things behind wind noise; `wet` = a wheel is in water. */
  update(a: Ambience | undefined, paused: boolean, speed: number, wet: boolean) {
    const now = this.ctx.currentTime, dt = Math.min(0.1, Math.max(0, now - this.clock)), quiet = 1 / (1 + (speed / 14) ** 2), set = (p: AudioParam, v: number, tc = 0.15) => p.setTargetAtTime(v, now, tc);
    this.clock = now;
    set(this.out.gain, paused || !a ? 0 : 0.75, 0.1);
    if (paused || !a) { set(this.g.trees.gain, 0); return; }
    const swell = 0.55 + 0.45 * Math.sin(now * 0.9) * Math.sin(now * 0.37 + 1), gust = 0.6 + 0.4 * Math.sin(now * 0.31) * Math.sin(now * 0.83 + 2);
    set(this.g.stream.gain, a.stream * (0.5 + 0.08 * Math.sin(now * 5.1) * Math.sin(now * 3.3))); set(this.g.hiss.gain, a.stream ** 1.6 * 0.17);
    set(this.g.lake.gain, a.lake * swell * 0.5); set(this.g.trees.gain, (0.035 * a.woods + 0.075 * a.high) * gust);
    this.spot.stream.move(...a.streamAt); this.spot.lake.move(...a.lakeAt);
    // Bubbles: short notes that rise as they pop.
    if ((this.plop -= dt * a.stream * 16) < 0) { this.plop = -Math.log(1 - Math.random() * 0.98); if (a.stream > 0.05) { const f = 380 + Math.random() * 900; this.note(f, f * 1.7, 0.05 + Math.random() * 0.05, 0.05 * a.stream, this.spot.stream.input, 0); } }
    if ((this.song -= dt) < 0) { this.song = 1.5 + Math.random() * 6; const v = a.woods * quiet; if (v > 0.1) this.sing(v); }
    if (wet && !this.wasWet && speed > 1.5) this.splash(Math.min(1, speed / 12));
    this.wasWet = wet;
  }
  private note(from: number, to: number, long: number, vol: number, into: AudioNode, wait: number) {
    const { ctx } = this, t = ctx.currentTime + wait, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + long);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + long * 0.25); g.gain.linearRampToValueAtTime(0, t + long);
    o.connect(g).connect(into); o.start(t); o.stop(t + long + 0.02); return o;
  }
  /** One bird, one phrase, from one spot off in the trees, which it keeps as you ride by. */
  private sing(vol: number) {
    const q = Math.random() * Math.PI * 2, off = 10 + Math.random() * 35, e = this.ears.at, spot = new Spot(this.ctx, this.ears, this.out), pan = spot.input; spot.move(e.x + Math.cos(q) * off, e.y + 3 + Math.random() * 9, e.z + Math.sin(q) * off);
    let last: OscillatorNode | undefined;
    const v = vol * (0.012 + Math.random() * 0.028), base = 2400 + Math.random() * 2200, style = Math.floor(Math.random() * 3);
    if (style === 0) for (let i = 0, n = 3 + Math.random() * 5; i < n; i++) last = this.note(base, base * 1.35, 0.07, v, pan, i * 0.13);
    else if (style === 1) { this.note(base * 1.2, base * 1.15, 0.32, v, pan, 0); last = this.note(base * 0.95, base * 0.92, 0.45, v, pan, 0.42); }
    else for (let i = 0; i < 9; i++) last = this.note(base * (1 + 0.12 * (i % 2)), base * 0.9, 0.045, v, pan, i * 0.06);
    if (last) last.onended = () => spot.drop(); else spot.drop();
  }
  private splash(k: number) {
    const { ctx } = this, t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; f.type = 'bandpass'; f.Q.value = 0.4; f.frequency.setValueAtTime(2200, t); f.frequency.exponentialRampToValueAtTime(500, t + 0.6);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.7 * k, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    s.connect(f).connect(g).connect(this.own); s.start(t, Math.random()); s.stop(t + 0.75);
  }
}
