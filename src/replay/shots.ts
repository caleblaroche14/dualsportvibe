import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import type { Obstacle } from '../physics/world';
import type { Pose } from '../render/pose';
import type { Shot, Tape } from './tape';

/** What a camera needs to know about the land. */
export interface Land { heightAt(x: number, z: number): number; obstaclesNear?(x: number, z: number): readonly Obstacle[] }
/** Ways to watch, in the order the button goes through them. `rig` ones are the riding views. */
export const CAMERAS = ['Director', 'Trackside', 'Drone', 'Low chase', 'Chase', 'First person'] as const;
export type Watch = (typeof CAMERAS)[number];
/** What the director cuts between. */
const CUTS: Watch[] = ['Trackside', 'Low chase', 'Trackside', 'Drone'];

const _a = new Vector3(), _b = new Vector3(), _look = new Vector3();
/** Whichever has the rider in it: the bike, or the body once they've parted. */
export const subject = (p: Pose, out: Vector3) => (p.doll.length ? out.copy(p.rider).lerp(p.pos, 0.25) : out.copy(p.pos).lerp(p.rider, 0.5));

/** The cameras of a replay. They know where the bike is about to go, so they can be waiting for it. */
export class Crew {
  /** Turned and tipped by dragging. */
  yaw = 0; pitch = 0;
  private spot = new Vector3(); private since = -1; private was = -1; private kind: Watch = 'Trackside'; private n = 0;
  private aim = new Vector3(); private dir = new Vector3(1, 0, 0); private fresh = true;
  constructor(private cam: PerspectiveCamera, private tape: Tape, private land: Land) {}
  /** Start again: the time jumped, or another camera was picked. */
  cut() { this.since = -1; this.fresh = true; }

  shoot(watch: Watch, t: number, s: Shot, dt: number) {
    if (Math.abs(t - this.was) > 0.6) this.cut(); this.was = t;
    const at = subject(s.pose, _a);
    if (watch === 'Director') {
      const gone = t - this.since, far = this.spot.distanceTo(at), done = this.kind === 'Trackside' ? gone > 7 || (gone > 0.8 && (far > 34 || !this.clear(this.spot, at))) : gone > 5;
      if (this.since < 0 || done) { const next = CUTS[this.n++ % CUTS.length]; this.begin(next, t, s); }
      watch = this.kind;
    } else if (this.since < 0 || (watch === 'Trackside' && t - this.since > 0.8 && (this.spot.distanceTo(at) > 42 || !this.clear(this.spot, at)))) this.begin(watch, t, s);
    if (this.fresh) { this.aim.copy(at); this.dir.copy(s.heading); }
    this.aim.lerp(at, this.fresh ? 1 : 1 - Math.exp(-dt * 14));
    const c = this.cam; c.up.set(0, 1, 0); let fov = 50;
    if (watch === 'Trackside') {
      c.position.copy(this.spot); const d = Math.max(2, this.spot.distanceTo(at)); fov = MathUtils.clamp((2 * Math.atan(2.3 / d) * 180) / Math.PI, 13, 62);
    } else {
      const go = _b.set(s.vel.x, 0, s.vel.z); if (go.length() > 1.5) this.dir.lerp(go.normalize(), this.fresh ? 1 : 1 - Math.exp(-dt * 3)).normalize();
      const low = watch === 'Low chase', yaw = this.yaw + (low ? 0.38 : (t - this.since) * 0.22 + 0.8), d = low ? 3.1 : 6.2, up = low ? 0.35 : 2.6;
      c.position.copy(this.dir).applyAxisAngle(UP, yaw).multiplyScalar(-d * Math.cos(this.pitch)).add(this.aim); c.position.y += up + Math.sin(this.pitch) * d; fov = low ? 62 : 46;
      c.position.y = Math.max(c.position.y, this.land.heightAt(c.position.x, c.position.z) + (low ? 0.28 : 0.9));
    }
    c.lookAt(_look.copy(this.aim)); c.fov += (fov - c.fov) * (this.fresh ? 1 : 1 - Math.exp(-dt * 5)); c.updateProjectionMatrix(); this.fresh = false;
  }

  private begin(kind: Watch, t: number, s: Shot) {
    this.kind = kind; this.since = t; this.fresh = true; if (kind !== 'Trackside') return;
    // Stand beside where the bike will be in a second or two, wherever has the clearest view of it coming and going.
    const now = subject(s.pose, new Vector3()), soon = this.tape.at(Math.min(this.tape.end, t + 1.7))!, p = subject(soon.pose, new Vector3()), way = new Vector3(soon.vel.x, 0, soon.vel.z), speed = way.length();
    if (speed < 1) way.copy(soon.heading); way.normalize(); this.tape.at(t);
    let best = -Infinity;
    for (let i = 0; i < 14; i++) {
      const side = (i % 2 ? 1 : -1) * ((this.n % 2) * 2 - 1), out = 3.5 + (i % 7) * 1.1 + speed * 0.12, on = ((i * 5) % 7) - 2, x = p.x - way.z * side * out + way.x * on, z = p.z + way.x * side * out + way.z * on, g = this.land.heightAt(x, z);
      const y = Math.max(g + 0.7 + (i % 3) * 0.7, Math.min(p.y - 0.6, g + 4)), here = _look.set(x, y, z), inside = this.land.obstaclesNear?.(x, z).some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 0.8);
      const score = (this.clear(here, p) ? 4 : 0) + (this.clear(here, now) ? 2.5 : 0) - i * 0.12 - (inside ? 10 : 0) - Math.max(0, g - p.y - 3);
      if (score > best) { best = score; this.spot.copy(here); }
    }
  }
  /** Nothing in the way between two places: no ground, no trunks. */
  private clear(a: Vector3, b: Vector3) {
    for (let i = 1; i < 9; i++) {
      const u = i / 9, x = a.x + (b.x - a.x) * u, y = a.y + (b.y - a.y) * u, z = a.z + (b.z - a.z) * u;
      if (this.land.heightAt(x, z) > y - 0.05) return false;
      if (this.land.obstaclesNear?.(x, z).some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 0.15 && y < this.land.heightAt(o.x, o.z) + o.h)) return false;
    }
    return true;
  }
}
const UP = new Vector3(0, 1, 0);
