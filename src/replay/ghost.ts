import { Quaternion, Vector3 } from 'three';
import { readBike, readRider, type BikeSetup, type RiderSetup } from '../garage/setup';
import { BIKES } from '../physics/specs';
import type { Moment } from '../net/group';
import { Pose } from '../render/pose';
import type { Tape } from './tape';

/** A finished run, small enough to keep or send: `data` is packed text. */
export interface Ghost { v: 1; course: string; name: string; time: number; bike: number; look: { bike: BikeSetup; rider: RiderSetup }; data: string }

const HZ = 15, FIELDS = 15;
/** Steps per unit for each field: place, turn, rider's place from the bike, bars, fork, shock, feet, flags. */
const FINE = [200, 200, 200, 8000, 8000, 8000, 8000, 100, 100, 100, 800, 500, 500, 20, 1];
/** Longest run worth keeping (s), and the most text that can come to. */
export const TOO_LONG = 600, MOST = 240000;
const _q = new Quaternion(), _v = new Vector3();

/** Whole numbers, stored as how much each one's change has changed: riding is smooth, so most fit in one byte. */
function squeeze(rows: Int32Array[]): string {
  const out: number[] = [], a = new Int32Array(FIELDS), b = new Int32Array(FIELDS);
  for (const r of rows) for (let k = 0; k < FIELDS; k++) {
    const step = r[k] - a[k], d = step - b[k]; a[k] = r[k]; b[k] = step;
    let z = ((d << 1) ^ (d >> 31)) >>> 0; while (z > 127) { out.push((z & 127) | 128); z >>>= 7; } out.push(z);
  }
  let s = ''; for (let i = 0; i < out.length; i += 8192) s += String.fromCharCode(...out.slice(i, i + 8192));
  return btoa(s);
}
function unsqueeze(data: string): Int32Array[] {
  const s = atob(data), rows: Int32Array[] = [], a = new Int32Array(FIELDS), b = new Int32Array(FIELDS); let i = 0;
  while (i < s.length) {
    const r = new Int32Array(FIELDS);
    for (let k = 0; k < FIELDS; k++) { let z = 0, by = 0, c; do { if (i >= s.length || by > 28) throw new Error('cut short'); c = s.charCodeAt(i++); z |= (c & 127) << by; by += 7; } while (c & 128); const d = (z >>> 1) ^ -(z & 1); b[k] += d; a[k] += b[k]; r[k] = a[k]; }
    rows.push(r); if (rows.length > TOO_LONG * HZ + 2) throw new Error('too long');
  }
  return rows;
}

/** Turn part of a tape into a ghost's data. */
export function press(tape: Tape, from: number, to: number): string | undefined {
  if (to - from > TOO_LONG || from < tape.start - 0.05) return undefined;
  const rows: Int32Array[] = []; let was: Quaternion | undefined;
  for (let i = 0; i <= Math.ceil((to - from) * HZ); i++) {
    const s = tape.at(Math.min(to, from + i / HZ)); if (!s) return undefined;
    const { pose: p, now } = s, q = _q.copy(p.quat), o = _v.copy(p.rider).sub(p.pos); if (was && was.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); was = q.clone();
    rows.push(Int32Array.from([p.pos.x, p.pos.y, p.pos.z, q.x, q.y, q.z, q.w, o.x, o.y, o.z, p.steer, p.frontX, p.rearX, now.feet, now.braking ? 1 : 0].map((v, k) => Math.round(v * FINE[k]))));
  }
  return squeeze(rows);
}

/** Rides a ghost back. `pose` and `now` are kept up to date by `play`, like another rider's. */
export class GhostRun {
  readonly pose = new Pose();
  now: Moment;
  private poses: Pose[]; private rows: Int32Array[];
  constructor(readonly ghost: Ghost) {
    const rows = (this.rows = unsqueeze(ghost.data)), spec = BIKES[ghost.bike]; if (rows.length < 2) throw new Error('empty');
    let f = 0, r = 0;
    this.poses = rows.map((w, i) => {
      const p = new Pose(), at = (k: number) => w[k] / FINE[k];
      p.pos.set(at(0), at(1), at(2)); p.quat.set(at(3), at(4), at(5), at(6)).normalize(); p.rider.set(at(7), at(8), at(9)).add(p.pos); p.steer = at(10); p.frontX = at(11); p.rearX = at(12);
      if (i) { const b = rows[i - 1], d = Math.hypot(w[0] - b[0], w[1] - b[1], w[2] - b[2]) / FINE[0]; f += d / spec.front.radius; r += d / spec.rear.radius; }
      p.frontSpin = f; p.rearSpin = r; return p;
    });
    this.now = { t: 0, attached: true, braking: false, paused: false, bike: ghost.bike, pose: this.pose, feet: 0, push: 0, rpm: 0, load: 0, vel: { x: 0, y: 0, z: 0 }, speed: 0, ground: 0 };
    this.play(0);
  }
  get long() { return (this.poses.length - 1) / HZ; }
  /** Put it where it was `t` seconds into its run. */
  play(t: number) {
    const x = Math.max(0, Math.min(this.poses.length - 1.0001, t * HZ)), i = Math.floor(x), a = this.poses[i], b = this.poses[i + 1];
    this.pose.lerp(a, b, x - i); _v.copy(this.pose.rider).sub(this.pose.pos); curve(this.poses, i, x - i, this.pose.pos); this.pose.rider.copy(this.pose.pos).add(_v);
    this.now.feet = this.rows[i][13] / FINE[13]; this.now.braking = !!this.rows[i][14]; this.now.speed = a.pos.distanceTo(b.pos) * HZ;
  }
}
/** A smooth line through the places either side, so fifteen a second never looks like it. */
function curve(p: Pose[], i: number, u: number, out: Vector3) {
  const a = p[Math.max(0, i - 1)].pos, b = p[i].pos, c = p[i + 1].pos, d = p[Math.min(p.length - 1, i + 2)].pos, f = (k: 'x' | 'y' | 'z') => b[k] + 0.5 * u * (c[k] - a[k] + u * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k] + u * (3 * (b[k] - c[k]) + d[k] - a[k])));
  out.set(f('x'), f('y'), f('z'));
}

/** A ghost that could be real, or nothing. Whoever sent it is trusted no further than that. */
export function readGhost(o: any): Ghost | undefined {
  if (!o || typeof o.course !== 'string' || typeof o.data !== 'string' || o.data.length > MOST || !Number.isFinite(o.time) || o.time <= 0 || o.time > TOO_LONG || !BIKES[o.bike]) return undefined;
  const g: Ghost = { v: 1, course: o.course.slice(0, 60), name: String(o.name ?? 'Rider').slice(0, 16), time: o.time, bike: o.bike, look: { bike: readBike(o.look?.bike), rider: readRider(o.look?.rider) }, data: o.data };
  try { const r = new GhostRun(g); return Math.abs(r.long - g.time) < 1 ? g : undefined; } catch { return undefined; }
}
