import { Quaternion, Vector3 } from 'three';
import { PHONE } from '../phone';

/** Headphones get the full effect: in front, behind, above and below. Speakers can only do left and right, plus duller behind. */
export type Listening = 'headphones' | 'speakers';
export const HEAR: { on: Listening } = { on: PHONE ? 'speakers' : 'headphones' };
try { const s = globalThis.localStorage?.getItem('listening'); if (s === 'headphones' || s === 'speakers') HEAR.on = s; } catch { /* private window */ }

/** Where the listener's head is and which way it faces: the camera's, so it works from every view. */
export class Ears {
  readonly at = new Vector3();
  readonly vel = new Vector3();
  private turn = new Quaternion();
  /** Everything placed and still sounding, so a change of setting reaches it. */
  readonly spots = new Set<Spot>();
  set(at: Vector3, facing: Quaternion) { this.at.copy(at); this.turn.copy(facing).invert(); }
  /** A place in the world as the head hears it: +x right, +y up, -z ahead. */
  local(x: number, y: number, z: number, out: Vector3) { return out.set(x, y, z).sub(this.at).applyQuaternion(this.turn); }
  far(x: number, y: number, z: number) { return Math.hypot(x - this.at.x, y - this.at.y, z - this.at.z); }
  /** How much higher (above 1) or lower something sounds as it comes or goes. */
  shift(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    const dx = x - this.at.x, dy = y - this.at.y, dz = z - this.at.z, d = Math.max(1, Math.hypot(dx, dy, dz));
    const closing = -((vx - this.vel.x) * dx + (vy - this.vel.y) * dy + (vz - this.vel.z) * dz) / d;
    return 343 / (343 - Math.max(-90, Math.min(90, closing)));
  }
  setMode(on: Listening) { HEAR.on = on; try { localStorage.setItem('listening', on); } catch { /* private window */ } for (const s of this.spots) s.mode(); }
}

/** The highest pitch that gets through (Hz): distance dulls a sound, and so does having it behind you. `back`: 0 ahead or beside, 1 right behind. */
export const clear = (far: number, back: number, on: Listening) => Math.max(500, (20000 / (1 + far / 110)) * (1 - back * (on === 'speakers' ? 0.72 : 0.3)));

/** A sound with a place in the world. Connect to `input`; it sounds as loud as it would unplaced, so how loudness falls with distance is up to its owner. */
export class Spot {
  readonly input: GainNode;
  private air: BiquadFilterNode;
  private pan: PannerNode;
  private placed = false;
  constructor(private ctx: BaseAudioContext, private ears: Ears, to: AudioNode) {
    this.input = ctx.createGain(); this.input.channelCount = 1; this.input.channelCountMode = 'explicit';
    this.air = ctx.createBiquadFilter(); this.air.type = 'lowpass'; this.air.Q.value = -3; this.air.frequency.value = 18000;
    this.pan = ctx.createPanner(); this.pan.rolloffFactor = 0; this.pan.positionZ.value = -1;
    this.input.connect(this.air).connect(this.pan).connect(to);
    ears.spots.add(this); this.mode();
  }
  mode() { this.pan.panningModel = HEAR.on === 'speakers' ? 'equalpower' : 'HRTF'; this.input.gain.value = HEAR.on === 'speakers' ? Math.SQRT2 : 1; }
  /** Returns how far off it is (m). */
  move(x: number, y: number, z: number) {
    const v = this.ears.local(x, y, z, _v), d = Math.max(v.length(), 0.01), t = this.ctx.currentTime, { pan, air } = this; v.divideScalar(d);
    // Right at your ear there is no direction worth hearing, and it would flip about: ease it to straight below.
    if (d < 0.5) v.lerp(_down, 1 - d / 0.5).normalize();
    const top = Math.min(clear(d, Math.max(0, v.z), HEAR.on), this.ctx.sampleRate * 0.45);
    // The first time it goes straight there, rather than sweeping round from dead ahead.
    const set = (p: AudioParam, to: number) => (this.placed ? p.setTargetAtTime(to, t, 0.03) : (p.value = to));
    set(pan.positionX, v.x); set(pan.positionY, v.y); set(pan.positionZ, v.z); set(air.frequency, top);
    this.placed = true; return d;
  }
  /** Somewhere else entirely from now on: go straight there. */
  jump() { this.placed = false; for (const p of [this.pan.positionX, this.pan.positionY, this.pan.positionZ, this.air.frequency]) p.cancelScheduledValues(0); }
  drop() { this.ears.spots.delete(this); this.input.disconnect(); this.air.disconnect(); this.pan.disconnect(); }
}
const _v = new Vector3(), _down = new Vector3(0, -1, 0);
