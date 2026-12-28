import type { Motorcycle } from '../physics/motorcycle';
import type { BikeSpec } from '../physics/specs';
import { clamp } from '../physics/math';
import { NatureAudio, type Ambience } from './nature';

/** Engine synth (AudioWorklet) plus wind, tyre and impact noise. Call start() from a user gesture. */
export class BikeAudio {
  private ctx?: AudioContext;
  private engine?: AudioWorkletNode;
  private master?: GainNode;
  private wind?: GainNode;
  private windF?: BiquadFilterNode;
  private dirt?: GainNode;
  private dirtF?: BiquadFilterNode;
  private noise?: AudioBuffer;
  private nature?: NatureAudio;
  private lastThud = 0;
  private spec?: BikeSpec;
  muted = false;
  ready = false;

  async start(spec: BikeSpec) {
    this.spec = spec;
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    void ctx.resume();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, freq: number, q: number): [GainNode, BiquadFilterNode] => {
      const src = ctx.createBufferSource(); src.buffer = this.noise!; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master!); src.start(0, Math.random());
      return [g, f];
    };
    [this.wind, this.windF] = loop('bandpass', 400, 0.5);
    [this.dirt, this.dirtF] = loop('bandpass', 900, 0.7);
    this.nature = new NatureAudio(ctx, this.master, this.noise);

    try {
      await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}engine-worklet.js`);
      this.engine = new AudioWorkletNode(ctx, 'engine', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { sound: this.spec.sound } });
      this.engine.connect(this.master);
      this.engine.port.postMessage(this.spec.sound);
      this.ready = true;
    } catch (e) { console.warn('Engine audio unavailable', e); }
  }

  setBike(spec: BikeSpec) { this.spec = spec; this.engine?.port.postMessage(spec.sound); }
  toggleMute() { this.muted = !this.muted; this.master?.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx!.currentTime, 0.03); return this.muted; }

  update(b: Motorcycle, paused: boolean, around?: Ambience) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime, set = (p: AudioParam | undefined, v: number, tc = 0.03) => p?.setTargetAtTime(v, t, tc);
    if (this.engine) {
      const P = this.engine.parameters;
      P.get('rpm')!.value = b.drive.rpm;
      P.get('load')!.value = clamp(b.drive.load, 0, 1);
      P.get('on')!.value = paused ? 0 : b.drive.rpm > 200 ? 1 : 0;
    }
    const v = b.speed;
    this.nature?.update(around, paused, v, b.wheels.some((w) => w.load > 0 && w.surface.name === 'Stream'));
    set(this.wind?.gain, paused ? 0 : Math.min(0.32, (v / 34) ** 2 * 0.3), 0.1);
    set(this.windF?.frequency, 280 + v * 26, 0.1);
    let slide = 0, roll = 0;
    for (const w of b.wheels) if (w.load > 0) {
      slide += Math.hypot(w.omega * w.spec.radius - w.vx, w.vy) * Math.min(1, w.load / 900);
      roll += Math.abs(w.vx) * (0.3 + w.surface.loose);
    }
    set(this.dirt?.gain, paused ? 0 : Math.min(0.4, Math.max(0, slide - 0.4) * 0.035 + roll * 0.0022), 0.04);
    set(this.dirtF?.frequency, 500 + Math.min(slide, 12) * 90 + v * 14, 0.05);
  }

  /** Suspension or bodywork hit. */
  thud(force: number) {
    const ctx = this.ctx;
    if (!ctx || !this.noise || ctx.currentTime - this.lastThud < 0.12) return;
    this.lastThud = ctx.currentTime;
    const t = ctx.currentTime, a = clamp(force / 14000, 0.05, 1);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(105, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    g.gain.setValueAtTime(a * 0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g).connect(this.master!); o.start(t); o.stop(t + 0.25);
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), ng = ctx.createGain();
    n.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = 900 + a * 1500;
    ng.gain.setValueAtTime(a * 0.45, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    n.connect(f).connect(ng).connect(this.master!); n.start(t, Math.random()); n.stop(t + 0.12);
  }
}
