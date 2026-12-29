import type { Car } from '../traffic/traffic';

interface Voice { car?: Car; low: OscillatorNode; tyres: BiquadFilterNode; engine: GainNode; hiss: GainNode; horn: GainNode; tones: OscillatorNode[]; pan: StereoPannerNode; out: GainNode }
/** Sound of the few nearest cars: engine, tyres and horn, rising as they come and falling as they go. */
export class TrafficAudio {
  private voices: Voice[];
  constructor(private ctx: AudioContext, to: AudioNode, noise: AudioBuffer) {
    this.voices = [0, 1, 2].map(() => {
      const out = ctx.createGain(), pan = ctx.createStereoPanner(), gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
      out.gain.value = 0; out.connect(pan).connect(to);
      const low = ctx.createOscillator(), soft = ctx.createBiquadFilter(), engine = gain(); low.type = 'sawtooth'; soft.type = 'lowpass'; soft.frequency.value = 260; low.connect(soft).connect(engine).connect(out); low.start();
      const n = ctx.createBufferSource(), tyres = ctx.createBiquadFilter(), hiss = gain(); n.buffer = noise; n.loop = true; tyres.type = 'bandpass'; tyres.Q.value = 0.5; n.connect(tyres).connect(hiss).connect(out); n.start(0, Math.random());
      const horn = gain(), dull = ctx.createBiquadFilter(); dull.type = 'lowpass'; dull.frequency.value = 2200; horn.connect(dull).connect(out);
      const tones = [0, 1].map(() => { const o = ctx.createOscillator(); o.type = 'square'; o.connect(horn); o.start(); return o; });
      return { low, tyres, engine, hiss, horn, tones, pan, out };
    });
  }
  /** Ear at x, z with its right side toward rx, rz, moving at vx, vz. `wet` adds spray. */
  update(cars: Car[] | undefined, quiet: boolean, x: number, z: number, rx: number, rz: number, vx: number, vz: number, wet: number) {
    const t = this.ctx.currentTime, set = (p: AudioParam, v: number, tc = 0.06) => p.setTargetAtTime(v, t, tc), far = (c: Car) => Math.hypot(c.mover.x - x, c.mover.z - z) - (c.horn > 0 ? 40 : 0);
    const near = quiet || !cars ? [] : cars.filter((c) => c.live && far(c) < 170).sort((a, b) => far(a) - far(b)).slice(0, 3);
    for (const v of this.voices) if (v.car && !near.includes(v.car)) v.car = undefined;
    for (const c of near) if (!this.voices.some((v) => v.car === c)) { const v = this.voices.find((q) => !q.car); if (v) v.car = c; }
    for (const v of this.voices) {
      const c = v.car; if (!c) { set(v.out.gain, 0, 0.12); continue; }
      const m = c.mover, dx = m.x - x, dz = m.z - z, d = Math.hypot(dx, dz) || 1, closing = -((m.vx - vx) * dx + (m.vz - vz) * dz) / d, shift = 343 / (343 - Math.max(-90, Math.min(90, closing))), big = c.kind.truck ? 1 : 0;
      set(v.out.gain, 1 / (1 + (d / 9) ** 1.6)); set(v.pan.pan, ((dx * rx + dz * rz) / (d + 3)) * 0.9);
      const rev = (big ? 34 : 48) + ((c.v * (big ? 2.2 : 3.1)) % (big ? 26 : 42)); // drops back as each gear changes
      set(v.low.frequency, rev * shift); set(v.engine.gain, (0.16 + 0.22 * big) * (0.5 + 0.5 * Math.min(1, c.v / 12)));
      set(v.tyres.frequency, (520 + c.v * 22) * shift); set(v.hiss.gain, Math.min(1, c.v / 26) ** 1.5 * (0.85 + 0.6 * wet + 0.4 * big));
      set(v.horn.gain, c.horn > 0 ? 0.3 : 0, 0.012); const base = big ? 220 : 390 + (c.paint % 50); set(v.tones[0].frequency, base * shift, 0.02); set(v.tones[1].frequency, base * 1.26 * shift, 0.02);
    }
  }
}
