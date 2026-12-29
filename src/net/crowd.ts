import { Vector3 } from 'three';
import { BIKES } from '../physics/specs';
import type { Mover } from '../physics/world';
import type { Peer } from './group';

const _f = new Vector3(), _u = new Vector3();
/** Up on its wheels: the bike, and the rider on it. Then lying on its side. Along the bike, from, to and height. */
const UP: Mover['parts'] = [[-1, 1, 0.9], [-0.45, 0.35, 1.5]], DOWN: Mover['parts'] = [[-0.95, 0.95, 0.5]];
/** Nobody turns solid until they've been this far apart, so you can't be set down inside someone. */
const ROOM = 3;

/** Other riders as things to run into, where that's allowed. Each player's own game works out what a knock does to them. */
export class Crowd {
  movers: Mover[] = [];
  private known = new Map<Peer, { m: Mover; solid: boolean; x: number; z: number }>();
  /** We were set down somewhere, maybe on top of someone. */
  clear() { this.known.clear(); this.movers = []; }
  /** Once a frame, after everyone has been moved. */
  update(peers: Iterable<Peer>, me: Vector3) {
    const here = new Set<Peer>(); this.movers = [];
    for (const p of peers) {
      const n = p.now; if (!n) continue; here.add(p);
      const { pos } = p.pose; let k = this.known.get(p);
      if (!k) this.known.set(p, (k = { m: { x: 0, y: 0, z: 0, tx: 1, tz: 0, vx: 0, vz: 0, half: 0.3, parts: UP, mass: 200, truck: false, rider: true, px: 0, pz: 0 }, solid: false, x: pos.x, z: pos.z }));
      const gap = Math.hypot(pos.x - me.x, pos.z - me.z); if (Math.hypot(pos.x - k.x, pos.z - k.z) > 6 || n.paused) k.solid = false; else if (gap > ROOM) k.solid = true; k.x = pos.x; k.z = pos.z;
      if (!k.solid || gap > 40) continue;
      const { m } = k, f = _f.set(1, 0, 0).applyQuaternion(p.pose.quat), l = Math.hypot(f.x, f.z), up = _u.set(0, 1, 0).applyQuaternion(p.pose.quat).y > 0.5;
      if (l > 0.2) { m.tx = f.x / l; m.tz = f.z / l; }
      m.x = pos.x; m.z = pos.z; m.vx = n.vel.x; m.vz = n.vel.z; m.parts = up ? UP : DOWN; m.half = up ? 0.3 : 0.45; m.y = pos.y - (up ? BIKES[n.bike].com[1] : 0.3); this.movers.push(m);
    }
    for (const p of [...this.known.keys()]) if (!here.has(p)) this.known.delete(p);
  }
  advance(h: number) { for (const m of this.movers) { m.x += m.vx * h; m.z += m.vz * h; } }
}
