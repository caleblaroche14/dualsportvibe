import type { Vector3 } from 'three';
import { clamp } from '../physics/math';
import type { Breaking, InjuryLog, Knock } from '../physics/injuries';
import { type Ears, Spot } from './space';

/** The sounds of a body coming off a bike, made from scratch: each is a short recording worked out once, in a few versions so no two hits match. */
export type Hurt = 'slam' | 'smack' | 'helmet' | 'wood' | 'metal' | 'snap' | 'crunch' | 'pop';
type Rand = () => number;
const TAU = Math.PI * 2;

/** Something struck: tones that ring and die away. Each is [Hz, loudness, seconds to die to a third]. */
function ring(o: Float32Array, rate: number, tones: number[][], at = 0) {
  for (const [hz, vol, die] of tones) for (let i = Math.floor(at * rate), t = 0; i < o.length && t < die * 7; i++, t += 1 / rate) o[i] += vol * Math.sin(TAU * hz * t) * Math.exp(-t / die) * Math.min(1, t / 0.0004);
}
/** A burst of noise round one pitch. `wide`: 0.1 nearly a whistle, 1 a rush. */
function burst(o: Float32Array, rate: number, r: Rand, at: number, hz: number, wide: number, vol: number, die: number) {
  const f = 2 * Math.sin((Math.PI * Math.min(hz, rate / 7)) / rate); let low = 0, band = 0;
  for (let i = Math.floor(at * rate), t = 0; i < o.length && t < die * 7; i++, t += 1 / rate) {
    const high = r() * 2 - 1 - low - wide * band; band += f * high; low += f * band;
    o[i] += vol * band * Math.exp(-t / die) * Math.min(1, t / 0.0006);
  }
}
/** A dull weight landing: a low note that drops as it dies. */
function drop(o: Float32Array, rate: number, from: number, to: number, vol: number, die: number) {
  for (let i = 0, a = 0, t = 0; i < o.length; i++, t += 1 / rate) { a += (TAU * (to + (from - to) * Math.exp(-t / 0.035))) / rate; o[i] += vol * Math.sin(a) * Math.exp(-t / die) * Math.min(1, t / 0.0015); }
}

const LONG: Record<Hurt, number> = { slam: 0.5, smack: 0.3, helmet: 0.3, wood: 0.4, metal: 0.8, snap: 0.22, crunch: 0.4, pop: 0.22 };
const MAKE: Record<Hurt, (o: Float32Array, rate: number, r: Rand) => void> = {
  /** Body into dirt: weight, then cloth and loose soil. */
  slam: (o, rate, r) => { drop(o, rate, 125 + r() * 25, 44 + r() * 8, 1, 0.09); burst(o, rate, r, 0, 260, 1, 0.9, 0.045); burst(o, rate, r, 0.004, 1100 + r() * 500, 1, 0.3, 0.03); burst(o, rate, r, 0.05, 2600, 1, 0.07, 0.07); },
  /** Body onto something hard: a flat slap on top. */
  smack: (o, rate, r) => { drop(o, rate, 170, 62, 0.7, 0.05); burst(o, rate, r, 0, 750 + r() * 300, 1, 1, 0.018); burst(o, rate, r, 0, 2700 + r() * 900, 1, 0.55, 0.009); },
  /** Hollow shell, heard as a crack with a knock behind it. */
  helmet: (o, rate, r) => { const k = 0.92 + r() * 0.16; ring(o, rate, [[390 * k, 0.8, 0.03], [810 * k, 0.55, 0.022], [1430 * k, 0.4, 0.014], [2350 * k, 0.25, 0.009]]); burst(o, rate, r, 0, 3200, 1, 0.6, 0.005); drop(o, rate, 150, 80, 0.4, 0.04); },
  wood: (o, rate, r) => { const k = 0.85 + r() * 0.3; ring(o, rate, [[140 * k, 1, 0.06], [330 * k, 0.6, 0.04], [610 * k, 0.35, 0.025], [1150 * k, 0.15, 0.012]]); burst(o, rate, r, 0, 1800, 1, 0.4, 0.008); burst(o, rate, r, 0.05, 4200, 1, 0.06, 0.08); },
  metal: (o, rate, r) => { const k = 0.85 + r() * 0.3; ring(o, rate, [[310, 0.5, 0.09], [733, 0.4, 0.13], [1267, 0.28, 0.11], [2089, 0.2, 0.09], [3391, 0.12, 0.06]].map(([h, v, d]) => [h * k * (0.98 + r() * 0.04), v, d])); burst(o, rate, r, 0, 1500, 1, 0.7, 0.012); drop(o, rate, 130, 70, 0.5, 0.04); },
  /** One clean break: a dry crack, splinters just after it. */
  snap: (o, rate, r) => { burst(o, rate, r, 0, 1900 + r() * 700, 0.5, 1, 0.006); ring(o, rate, [[420 + r() * 120, 0.7, 0.014], [980 + r() * 250, 0.5, 0.008]]); for (let n = 0, at = 0.012; n < 4; n++, at += 0.006 + r() * 0.02) burst(o, rate, r, at, 1500 + r() * 2500, 0.4, 0.5 - n * 0.09, 0.003); },
  /** Many small breaks run together, with something wet under them. */
  crunch: (o, rate, r) => {
    const n = 16 + Math.floor(r() * 9); for (let i = 0; i < n; i++) { const u = (i + r()) / n; burst(o, rate, r, u * u * 0.2, 700 + r() * 2600, 0.35 + r() * 0.4, (1 - u * 0.75) * (0.4 + r() * 0.6), 0.003 + r() * 0.007); }
    burst(o, rate, r, 0, 420, 0.8, 0.8, 0.07); ring(o, rate, [[240 + r() * 60, 0.6, 0.02]]);
  },
  /** A joint leaving its socket, or a ligament letting go. */
  pop: (o, rate, r) => { drop(o, rate, 330 + r() * 90, 105, 1, 0.022); burst(o, rate, r, 0, 900, 0.7, 0.5, 0.006); burst(o, rate, r, 0.02, 520 + r() * 200, 0.45, 0.35, 0.035); },
};
/** One version of a sound, as loud as it can be without clipping. */
export function make(kind: Hurt, rate: number, r: Rand = Math.random) {
  const o = new Float32Array(Math.ceil(LONG[kind] * rate)); MAKE[kind](o, rate, r);
  let top = 1e-6; for (const v of o) top = Math.max(top, Math.abs(v));
  const fade = 0.03 * rate; for (let i = 0; i < o.length; i++) o[i] *= (0.95 / top) * Math.min(1, (o.length - i) / fade);
  return o;
}

/** What to play: which sound, how loud (0..1) and how high (1 as made). */
export type Cue = [kind: Hurt, vol: number, pitch: number];
/** Small parts sound higher and lighter than big ones. */
const small = (r: string) => (/^(wrist|foot|ankle|jaw)/.test(r) ? 1.5 : /^(elbow|forearm|arm|shin|knee)/.test(r) ? 1.25 : /^(head|neck|shoulder)/.test(r) ? 1.1 : 0.92);
/** A hit, by how hard, which part and what it landed on. */
export function knock(k: Knock): Cue[] {
  const a = clamp((k.force - 500) / 8500, 0, 1) ** 0.75, p = small(k.region), light = p > 1.2 ? 0.7 : 1, out: Cue[] = [];
  if (a < 0.07) return out;
  const head = k.region === 'head' || k.region === 'jaw';
  if (head) out.push(['helmet', a, 1]);
  if (k.on === 'dirt') out.push(['slam', a * light * (head ? 0.6 : 1), p]);
  else out.push([k.on === 'road' ? 'smack' : k.on, a * light * (head ? 0.5 : 0.85), p], ['slam', a * light * 0.6, p]);
  return out;
}
/** A break: worse ones crunch as well as snap. */
export function breaking(b: Breaking): Cue[] {
  const p = small(b.region) ** 0.8, v = clamp(0.5 + b.level * 0.13, 0, 1);
  return b.kind === 'pop' ? [['pop', v, p]] : b.level >= 3 || b.region.startsWith('ribs') ? [['crunch', v, p], ['snap', v * 0.8, p * 0.9]] : [['snap', v, p]];
}

const VERSIONS = 4, MOST = 14;
/** Plays what a crash's log says happened. */
export class BodyAudio {
  private made = new Map<Hurt, AudioBuffer[]>();
  private playing = 0;
  private slide: { spot: Spot; gain: GainNode; tone: BiquadFilterNode };
  private to: AudioNode;
  constructor(private ctx: AudioContext, private ears: Ears, out: AudioNode, noise: AudioBuffer) {
    // Many blows can land together, so the loudest moments are rounded off instead of clipping: nothing gets past 0.9.
    const soft = ctx.createWaveShaper(), curve = new Float32Array(1025); for (let i = 0; i < 1025; i++) curve[i] = 0.9 * Math.tanh(((i / 512 - 1) * 4) / 0.9);
    const into = ctx.createGain(); into.gain.value = 0.25; soft.curve = curve; into.connect(soft).connect(out); const to = (this.to = into);
    for (const k of Object.keys(LONG) as Hurt[]) this.made.set(k, Array.from({ length: VERSIONS }, () => { const d = make(k, ctx.sampleRate), b = ctx.createBuffer(1, d.length, ctx.sampleRate); b.getChannelData(0).set(d); return b; }));
    // Gear dragging along the ground.
    const src = ctx.createBufferSource(), tone = ctx.createBiquadFilter(), gain = ctx.createGain(), spot = new Spot(ctx, ears, to);
    src.buffer = noise; src.loop = true; src.playbackRate.value = 0.8; tone.type = 'bandpass'; tone.Q.value = 0.6; gain.gain.value = 0; src.connect(tone).connect(gain).connect(spot.input); src.start(0, Math.random());
    this.slide = { spot, gain, tone };
  }
  /** `at`: the rider, for anything without a place of its own. */
  update(log: InjuryLog | undefined, at: Vector3, dt: number, paused: boolean) {
    const t = this.ctx.currentTime, { spot, gain, tone } = this.slide;
    if (!log || paused) { gain.gain.setTargetAtTime(0, t, 0.05); return; }
    for (const k of log.takeKnocks().sort((a, b) => b.force - a.force).slice(0, 4)) for (const c of knock(k)) this.play(c, k, 0);
    // A break is heard just after the blow that did it, one after another when several go at once.
    log.takeBreaks().slice(0, 5).forEach((b, i) => { for (const c of breaking(b)) this.play(c, b.at ?? at, 0.015 + i * 0.045 + Math.random() * 0.02); });
    const rub = log.takeRub() / Math.max(dt, 0.004), far = spot.move(at.x, at.y, at.z);
    gain.gain.setTargetAtTime((Math.min(0.5, Math.sqrt(rub / 9000) * 0.5)) / (1 + (far / 14) ** 1.4), t, rub ? 0.03 : 0.08);
    tone.frequency.setTargetAtTime(log.hard ? 2300 : 1000, t, 0.05);
  }
  private play([kind, vol, pitch]: Cue, at: { x: number; y: number; z: number }, wait: number) {
    if (this.playing >= MOST) return;
    const { ctx } = this, list = this.made.get(kind)!, s = ctx.createBufferSource(), g = ctx.createGain(), spot = new Spot(ctx, this.ears, this.to), far = spot.move(at.x, at.y, at.z);
    s.buffer = list[Math.floor(Math.random() * list.length)]; s.playbackRate.value = pitch * (0.94 + Math.random() * 0.12); g.gain.value = vol / (1 + (far / 14) ** 1.4);
    this.playing++; s.onended = () => { this.playing--; spot.drop(); };
    s.connect(g).connect(spot.input); s.start(ctx.currentTime + wait);
  }
}
