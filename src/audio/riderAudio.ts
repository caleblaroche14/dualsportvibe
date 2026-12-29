import { BIKES } from '../physics/specs';
import type { Peer } from '../net/group';
import { type Ears, Spot } from './space';
import { engineVoice, type EngineVoice } from './engineNode';

interface Voice { engine: EngineVoice; out: GainNode; spot: Spot; peer?: Peer; bike: number }
/** The engines of the two nearest riders. */
export class RiderAudio {
  private voices: Voice[] = [];
  private asked = 0;
  constructor(private ctx: AudioContext, private ears: Ears, private to: AudioNode) {}
  update(peers: Iterable<Peer>, quiet: boolean) {
    const t = this.ctx.currentTime, far = (p: Peer) => this.ears.far(p.pose.pos.x, p.pose.pos.y, p.pose.pos.z);
    const near = quiet ? [] : [...peers].filter((p) => p.now && !p.now.paused && far(p) < 350).sort((a, b) => far(a) - far(b)).slice(0, 2);
    if (this.asked < near.length) { this.asked++; void this.add(); }
    for (const v of this.voices) if (v.peer && !near.includes(v.peer)) v.peer = undefined;
    for (const p of near) if (!this.voices.some((v) => v.peer === p)) { const v = this.voices.find((q) => !q.peer); if (v) { v.peer = p; v.spot.jump(); } }
    for (const v of this.voices) {
      const p = v.peer, m = p?.now;
      if (!p || !m) { v.out.gain.setTargetAtTime(0, t, 0.1); continue; }
      if (v.bike !== m.bike) { v.bike = m.bike; v.engine.tune(BIKES[m.bike].sound); }
      const at = p.pose.pos, d = v.spot.move(at.x, at.y, at.z);
      // Everything about an engine's note follows its speed, so that is where the pitch of passing goes.
      v.engine.set(m.rpm * this.ears.shift(at.x, at.y, at.z, m.vel.x, m.vel.y, m.vel.z), Math.max(0, Math.min(1, m.load)), m.rpm > 200 ? 1 : 0);
      v.out.gain.setTargetAtTime(0.8 / (1 + (d / 12) ** 1.4), t, 0.06);
    }
  }
  private async add() {
    try {
      const engine = await engineVoice(this.ctx, BIKES[0].sound), out = this.ctx.createGain(), spot = new Spot(this.ctx, this.ears, this.to);
      out.gain.value = 0; engine.node.connect(out).connect(spot.input); this.voices.push({ engine, out, spot, bike: 0 });
    } catch { /* silence is fine */ }
  }
}
