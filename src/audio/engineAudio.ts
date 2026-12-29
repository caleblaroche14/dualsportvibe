import type { Motorcycle } from '../physics/motorcycle';
import type { BikeSpec } from '../physics/specs';
import { clamp } from '../physics/math';
import type { Car } from '../traffic/traffic';
import { TrafficAudio } from './trafficAudio';
import { engineVoice, type EngineVoice } from './engineNode';
import { RiderAudio } from './riderAudio';
import { BodyAudio } from './bodyAudio';
import type { InjuryLog } from '../physics/injuries';
import type { Peer } from '../net/group';
import { Vector3 } from 'three';
import type { Pose } from '../render/pose';
import { Ears, Spot, type Listening } from './space';
import { NatureAudio, type Ambience } from './nature';

/** Engine synth (AudioWorklet) plus wind, tyre and impact noise. Call start() from a user gesture. */
export class BikeAudio {
  private ctx?: AudioContext;
  private engine?: EngineVoice;
  private master?: GainNode;
  /** The listener's head. The game keeps it at the camera. */
  readonly ears = new Ears();
  /** The parts of your own bike that make noise: its engine and exhaust, and each tyre. */
  private own?: { engine: Spot; front: Spot; rear: Spot; level: GainNode };
  private bikeAt = new Vector3();
  /** Wind past the left ear and the right. */
  private wind?: [GainNode, GainNode];
  private windF?: [BiquadFilterNode, BiquadFilterNode];
  private dirt?: [GainNode, GainNode];
  private dirtF?: [BiquadFilterNode, BiquadFilterNode];
  private rain?: GainNode[]; private patter?: GainNode[];
  private noise?: AudioBuffer;
  private nature?: NatureAudio;
  private traffic?: TrafficAudio;
  private riders?: RiderAudio;
  private body?: BodyAudio;
  private lastThud = 0;
  private spec?: BikeSpec;
  muted = false;
  ready = false;

  async start(spec: BikeSpec) {
    this.spec = spec;
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    void ctx.resume();
    // Started from a controller, the browser may hold sound back until a click or a key.
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { if (ctx.state === 'suspended') void ctx.resume(); });
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, freq: number, q: number, to: AudioNode = this.master!, rate = 1): [GainNode, BiquadFilterNode] => {
      const src = ctx.createBufferSource(); src.buffer = this.noise!; src.loop = true; src.playbackRate.value = rate;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(to); src.start(0, Math.random());
      return [g, f];
    };
    // Weather is all around, so each ear gets its own version of it and it never sits in the middle of your head.
    const ear = (pan: number) => { const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(this.master!); return p; }, [left, right] = [ear(-0.8), ear(0.8)];
    const wl = loop('bandpass', 400, 0.5, left), wr = loop('bandpass', 400, 0.5, right, 0.93);
    this.wind = [wl[0], wr[0]]; this.windF = [wl[1], wr[1]];
    this.rain = [loop('lowpass', 1500, 0.2, left)[0], loop('lowpass', 1500, 0.2, right, 0.95)[0]]; this.patter = [loop('highpass', 4200, 0.3, left)[0], loop('highpass', 4200, 0.3, right, 0.95)[0]];
    const level = ctx.createGain(); level.connect(this.master);
    this.own = { level, engine: new Spot(ctx, this.ears, level), front: new Spot(ctx, this.ears, level), rear: new Spot(ctx, this.ears, level) };
    const df = loop('bandpass', 900, 0.7, this.own.front.input, 0.96), dr = loop('bandpass', 900, 0.7, this.own.rear.input);
    this.dirt = [df[0], dr[0]]; this.dirtF = [df[1], dr[1]];
    const trees = ctx.createChannelMerger(2), late = ctx.createDelay(0.1); late.delayTime.value = 0.037; const woods = ctx.createGain(); woods.connect(trees, 0, 0); woods.connect(late).connect(trees, 0, 1); trees.connect(this.master);
    this.nature = new NatureAudio(ctx, this.ears, this.master, this.noise, woods); this.nature.own = this.own.rear.input; this.traffic = new TrafficAudio(ctx, this.ears, this.master, this.noise); this.riders = new RiderAudio(ctx, this.ears, this.master); this.body = new BodyAudio(ctx, this.ears, this.master, this.noise);

    try {
      this.engine = await engineVoice(ctx, spec.sound);
      this.engine.node.connect(this.own.engine.input);
      this.engine.tune(this.spec.sound);
      this.ready = true;
    } catch (e) { console.warn('Engine audio unavailable', e); }
  }

  setBike(spec: BikeSpec) { this.spec = spec; this.engine?.tune(spec.sound); }
  toggleMute() { this.muted = !this.muted; this.master?.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx!.currentTime, 0.03); return this.muted; }

  /** Headphones or speakers. */
  listenOn(on: Listening) { this.ears.setMode(on); }

  /** `p`: where the bike is being drawn. */
  update(b: Motorcycle, paused: boolean, p?: Pose, around?: Ambience, rain = 0, gale = 0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime, set = (p: AudioParam | undefined, v: number, tc = 0.03) => p?.setTargetAtTime(v, t, tc);
    this.engine?.set(b.drive.rpm, clamp(b.drive.load, 0, 1), paused ? 0 : b.drive.rpm > 200 ? 1 : 0);
    if (p && this.own) {
      const { spec } = b, [cx, cy] = spec.com, { engine, front, rear, level } = this.own, at = (s: Spot, x: number, y: number) => { _p.set(x - cx, y - cy, 0).applyQuaternion(p.quat).add(p.pos); return s.move(_p.x, _p.y, _p.z); };
      this.bikeAt.copy(p.pos);
      at(front, spec.wheelbase, 0.1); at(rear, 0, 0.1);
      set(level.gain, 1 / (1 + (at(engine, 0.35, 0.5) / 15) ** 1.5), 0.05); // quieter the further off the camera is, or the bike after a crash
    }
    const v = this.ears.vel.length() || b.speed;
    for (const g of this.rain ?? []) set(g.gain, paused ? 0 : rain * 0.14, 0.4); for (const g of this.patter ?? []) set(g.gain, paused ? 0 : rain * rain * 0.055, 0.4);
    this.quiet = paused;
    this.nature?.update(around && rain > 0.05 ? { ...around, woods: around.woods * Math.max(0, 1 - rain * 3) } : around, paused, v, b.wheels.some((w) => w.load > 0 && (w.surface.name === 'Stream' || w.water > 0.05)));
    // Turn your head and the ear that meets the wind gets more of it.
    const e = this.ears.at, side = v > 1 ? this.ears.local(e.x + this.ears.vel.x, e.y + this.ears.vel.y, e.z + this.ears.vel.z, _p).x / v : 0;
    const blow = paused ? 0 : Math.min(0.32, (v / 34) ** 2 * 0.3 + gale * (0.045 + 0.03 * Math.sin(t * 0.7) * Math.sin(t * 0.31 + 1)));
    for (const i of [0, 1]) { set(this.wind?.[i].gain, blow * 1.05 * (1 + (i ? 0.5 : -0.5) * side), 0.1); set(this.windF?.[i].frequency, 280 + v * 26, 0.1); }
    b.wheels.forEach((w, i) => {
      let slide = 0, roll = 0;
      if (w.load > 0) {
        slide = Math.hypot(w.omega * w.spec.radius - w.vx, w.vy) * Math.min(1, w.load / 900);
        roll = Math.abs(w.vx) * (0.3 + w.surface.loose);
      }
      set(this.dirt?.[i].gain, paused ? 0 : Math.min(0.36, Math.max(0, slide - 0.25) * 0.038 + roll * 0.003), 0.04);
      set(this.dirtF?.[i].frequency, 500 + Math.min(slide, 12) * 90 + b.speed * 14, 0.05);
    });
  }

  private quiet = true;
  /** Cars going by. */
  cars(list: Car[] | undefined, paused: boolean, wet: number) { this.traffic?.update(list, paused, wet); }
  /** Other riders' engines. */
  others(peers: Iterable<Peer>, paused: boolean) { this.riders?.update(peers, paused); }
  /** Your own body hitting things, sliding and breaking. */
  fall(log: InjuryLog | undefined, at: Vector3, dt: number, paused: boolean) { this.body?.update(log, at, dt, paused); }
  /** A place for one short sound, gone `long` seconds later. */
  private once(at: Vector3, long: number) { const s = new Spot(this.ctx!, this.ears, this.master!); s.move(at.x, at.y, at.z); setTimeout(() => s.drop(), long * 1000 + 300); return s.input; }
  /** Metal and glass. */
  crunch(k: number) {
    const { ctx } = this; if (!ctx || !this.noise) return;
    const t = ctx.currentTime, to = this.once(this.bikeAt, 1);
    for (const [f, long, vol, wait] of [[700, 0.35, 0.8, 0], [5200, 0.5, 0.35, 0.05], [2600, 0.7, 0.18, 0.16]]) {
      const n = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = this.noise; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 0.9;
      g.gain.setValueAtTime(0, t + wait); g.gain.linearRampToValueAtTime(vol * k, t + wait + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t + wait + long);
      n.connect(b).connect(g).connect(to); n.start(t + wait, Math.random()); n.stop(t + wait + long + 0.02);
    }
  }
  /** Rolls in after the flash, later, softer and duller the further off it was (m), from the way the flash was: `way` is its bearing, from +x toward +z. */
  thunder(away: number, way: number) {
    const ctx = this.ctx;
    if (!ctx || !this.noise || this.quiet) return;
    const t = ctx.currentTime + away / 343, near = Math.max(0.15, 1 - away / 3600), long = 3 + away / 700;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.35; f.type = 'lowpass'; f.frequency.setValueAtTime(260 + 1300 * near * near, t); f.frequency.exponentialRampToValueAtTime(90, t + long);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.9 * near, t + 0.05 + (1 - near) * 0.5);
    for (let i = 1; i <= 7; i++) g.gain.linearRampToValueAtTime(0.9 * near * (1 - i / 7.5) * (0.45 + Math.random() * 0.75), t + (long * i) / 8);
    g.gain.linearRampToValueAtTime(0, t + long);
    // Half from the strike, half rolling round the whole sky. Placed close by: the filter above has already dulled it.
    const e = this.ears.at, half = ctx.createGain(); half.gain.value = 0.5; s.connect(f).connect(g).connect(half).connect(this.master!); half.connect(this.once(_p.set(e.x + Math.cos(way) * 8, e.y + 4, e.z + Math.sin(way) * 8), away / 343 + long)); s.start(t, Math.random()); s.stop(t + long + 0.05);
  }

  /** Suspension or bodywork hit, on the bike unless told where. */
  thud(force: number, at: Vector3 = this.bikeAt) {
    const ctx = this.ctx;
    if (!ctx || !this.noise || ctx.currentTime - this.lastThud < 0.12) return;
    this.lastThud = ctx.currentTime;
    const t = ctx.currentTime, a = clamp(force / 14000, 0.05, 1), to = this.once(at, 0.3);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(105, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    g.gain.setValueAtTime(a * 0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g).connect(to); o.start(t); o.stop(t + 0.25);
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), ng = ctx.createGain();
    n.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = 900 + a * 1500;
    ng.gain.setValueAtTime(a * 0.45, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    n.connect(f).connect(ng).connect(to); n.start(t, Math.random()); n.stop(t + 0.12);
  }
}
const _p = new Vector3();
