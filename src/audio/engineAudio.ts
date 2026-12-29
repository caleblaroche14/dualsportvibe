import type { Motorcycle } from '../physics/motorcycle';
import type { BikeSpec } from '../physics/specs';
import { clamp } from '../physics/math';
import type { Car } from '../traffic/traffic';
import { TrafficAudio } from './trafficAudio';
import { engineVoice, type EngineVoice } from './engineNode';
import { RiderAudio } from './riderAudio';
import type { Peer } from '../net/group';
import { NatureAudio, type Ambience } from './nature';

/** Engine synth (AudioWorklet) plus wind, tyre and impact noise. Call start() from a user gesture. */
export class BikeAudio {
  private ctx?: AudioContext;
  private engine?: EngineVoice;
  private master?: GainNode;
  private wind?: GainNode;
  private windF?: BiquadFilterNode;
  private dirt?: GainNode;
  private dirtF?: BiquadFilterNode;
  private rain?: GainNode; private patter?: GainNode;
  private noise?: AudioBuffer;
  private nature?: NatureAudio;
  private traffic?: TrafficAudio;
  private riders?: RiderAudio;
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
    [this.rain] = loop('lowpass', 1500, 0.2); [this.patter] = loop('highpass', 4200, 0.3);
    this.nature = new NatureAudio(ctx, this.master, this.noise); this.traffic = new TrafficAudio(ctx, this.master, this.noise); this.riders = new RiderAudio(ctx, this.master);

    try {
      this.engine = await engineVoice(ctx, spec.sound);
      this.engine.node.connect(this.master);
      this.engine.tune(this.spec.sound);
      this.ready = true;
    } catch (e) { console.warn('Engine audio unavailable', e); }
  }

  setBike(spec: BikeSpec) { this.spec = spec; this.engine?.tune(spec.sound); }
  toggleMute() { this.muted = !this.muted; this.master?.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx!.currentTime, 0.03); return this.muted; }

  update(b: Motorcycle, paused: boolean, around?: Ambience, rain = 0, gale = 0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime, set = (p: AudioParam | undefined, v: number, tc = 0.03) => p?.setTargetAtTime(v, t, tc);
    this.engine?.set(b.drive.rpm, clamp(b.drive.load, 0, 1), paused ? 0 : b.drive.rpm > 200 ? 1 : 0);
    const v = b.speed;
    set(this.rain?.gain, paused ? 0 : rain * 0.13, 0.4); set(this.patter?.gain, paused ? 0 : rain * rain * 0.05, 0.4);
    this.quiet = paused;
    this.nature?.update(around && rain > 0.05 ? { ...around, woods: around.woods * Math.max(0, 1 - rain * 3) } : around, paused, v, b.wheels.some((w) => w.load > 0 && (w.surface.name === 'Stream' || w.water > 0.05)));
    set(this.wind?.gain, paused ? 0 : Math.min(0.32, (v / 34) ** 2 * 0.3 + gale * (0.045 + 0.03 * Math.sin(t * 0.7) * Math.sin(t * 0.31 + 1))), 0.1);
    set(this.windF?.frequency, 280 + v * 26, 0.1);
    let slide = 0, roll = 0;
    for (const w of b.wheels) if (w.load > 0) {
      slide += Math.hypot(w.omega * w.spec.radius - w.vx, w.vy) * Math.min(1, w.load / 900);
      roll += Math.abs(w.vx) * (0.3 + w.surface.loose);
    }
    set(this.dirt?.gain, paused ? 0 : Math.min(0.4, Math.max(0, slide - 0.4) * 0.035 + roll * 0.0022), 0.04);
    set(this.dirtF?.frequency, 500 + Math.min(slide, 12) * 90 + v * 14, 0.05);
  }

  private quiet = true;
  /** Cars going by, heard from the eye, whose right side points at rx, rz. */
  cars(list: Car[] | undefined, paused: boolean, x: number, z: number, rx: number, rz: number, vx: number, vz: number, wet: number) { this.traffic?.update(list, paused, x, z, rx, rz, vx, vz, wet); }
  /** Other riders' engines, heard the same way. */
  others(peers: Iterable<Peer>, paused: boolean, x: number, z: number, rx: number, rz: number) { this.riders?.update(peers, paused, x, z, rx, rz); }
  /** Metal and glass. */
  crunch(k: number) {
    const { ctx } = this; if (!ctx || !this.noise) return;
    const t = ctx.currentTime;
    for (const [f, long, vol, wait] of [[700, 0.35, 0.8, 0], [5200, 0.5, 0.35, 0.05], [2600, 0.7, 0.18, 0.16]]) {
      const n = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = this.noise; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 0.9;
      g.gain.setValueAtTime(0, t + wait); g.gain.linearRampToValueAtTime(vol * k, t + wait + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t + wait + long);
      n.connect(b).connect(g).connect(this.master!); n.start(t + wait, Math.random()); n.stop(t + wait + long + 0.02);
    }
  }
  /** Rolls in after the flash, later, softer and duller the further off it was (m). */
  thunder(away: number) {
    const ctx = this.ctx;
    if (!ctx || !this.noise || this.quiet) return;
    const t = ctx.currentTime + away / 343, near = Math.max(0.15, 1 - away / 3600), long = 3 + away / 700;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.35; f.type = 'lowpass'; f.frequency.setValueAtTime(260 + 1300 * near * near, t); f.frequency.exponentialRampToValueAtTime(90, t + long);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.9 * near, t + 0.05 + (1 - near) * 0.5);
    for (let i = 1; i <= 7; i++) g.gain.linearRampToValueAtTime(0.9 * near * (1 - i / 7.5) * (0.45 + Math.random() * 0.75), t + (long * i) / 8);
    g.gain.linearRampToValueAtTime(0, t + long);
    s.connect(f).connect(g).connect(this.master!); s.start(t, Math.random()); s.stop(t + long + 0.05);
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
