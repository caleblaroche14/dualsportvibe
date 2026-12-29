import { Vector3 } from 'three';
import type { Motorcycle, Wheel } from '../physics/motorcycle';
import { SURFACES, type Surface } from '../physics/world';
import { pack, unpack, type Moment } from '../net/group';
import { Pose } from '../render/pose';
import type { Car } from '../traffic/traffic';

/** Pictures kept per second, and the longest ride remembered (s). */
export const RATE = 60, LONGEST = 480;
const EACH = 11;
interface Cell { a: Float32Array; w: Float32Array; on: [Surface, Surface] }
/** Where a car was, ten times a second. */
export interface CarShot { car: Car; x: number; z: number; tx: number; tz: number; vx: number; vz: number; rolled: number; steer: number; braking: number }
export const CARS = 10;
/** Something worth slowing down for. */
export interface Mark { t: number; kind: 'crash' | 'air'; /** How long it went on (s). */ long: number }

/** What the bike was doing at one moment, enough to draw it, hear it and throw dirt from its wheels. */
export interface Shot { now: Moment; pose: Pose; wheels: Wheel[]; heading: Vector3; vel: Vector3; crashed: boolean }

/** Remembers the last few minutes of riding, so any of it can be watched again. */
export class Tape {
  marks: Mark[] = [];
  private cells: Cell[] = [];
  private road: { t: number; list: CarShot[] }[] = [];
  /** When the oldest cell was made. */
  private from = 0;
  private ticks = 0; private jumped = true;
  private read: { i: number; a: Moment; b: Moment }  | undefined;
  private shot?: Shot;
  /** Seconds on the tape: its start, and now. */
  get start() { return this.from; }
  get end() { return this.from + Math.max(0, this.cells.length - 1) / RATE; }
  get empty() { return this.cells.length < 2; }

  clear() { this.cells = []; this.marks = []; this.road = []; this.from = 0; this.ticks = 0; this.jumped = true; this.read = undefined; }
  /** The bike was picked up and put somewhere else: don't slide it there. */
  cut() { this.jumped = true; }
  mark(kind: Mark['kind'], long = 0) { this.marks.push({ t: this.end, kind, long }); }

  /** Call every physics tick (1/120 s). */
  step(b: Motorcycle, bike: number, braking: boolean, cars?: readonly Car[]) {
    if (cars && this.ticks % (120 / CARS) === 0) { const { x, z } = b.pos; this.road.push({ t: this.end, list: cars.filter((c) => c.live && Math.hypot(c.mover.x - x, c.mover.z - z) < 260).map((car) => { const m = car.mover; return { car, x: m.x, z: m.z, tx: m.tx, tz: m.tz, vx: m.vx, vz: m.vz, rolled: car.rolled, steer: car.steer, braking: car.braking }; }) }); }
    if (this.ticks++ % 2) return;
    const w = new Float32Array(EACH * 2);
    b.wheels.forEach((q, i) => w.set([q.contact.x, q.contact.y, q.contact.z, q.load, q.vx, q.vy, q.omega, q.water, q.sink, q.xd, q.normal.y], i * EACH));
    this.cells.push({ a: pack(this.from + this.cells.length / RATE, b, bike, braking, this.jumped), w, on: [b.wheels[0].surface, b.wheels[1].surface] });
    this.jumped = false;
    if (this.cells.length > (LONGEST + 10) * RATE) { this.cells.splice(0, 10 * RATE); this.from += 10; this.read = undefined; this.marks = this.marks.filter((m) => m.t > this.from); this.road = this.road.filter((r) => r.t > this.from - 0.2); }
  }
  /** When the bike was last set down somewhere, before `t`. */
  setDown(t: number) { for (let i = Math.min(this.cells.length - 1, Math.floor((t - this.from) * RATE)); i > 0; i--) if (this.cells[i].a[1] & 4) return this.from + i / RATE; return this.from; }

  /** The cars nearby at `t`, and how long before it they were seen (s). */
  cars(t: number) { const L = this.road; let a = 0, b = L.length - 1; if (b < 0) return undefined; while (a < b) { const m = (a + b + 1) >> 1; if (L[m].t <= t) a = m; else b = m - 1; } return { list: L[a].list, late: Math.max(0, Math.min(0.2, t - L[a].t)) }; }

  /** Everything at time `t`. The same object is filled in every time. */
  at(t: number): Shot | undefined {
    if (this.empty) return undefined;
    const x = Math.max(0, Math.min(this.cells.length - 1.001, (t - this.from) * RATE)), i = Math.floor(x), next = this.cells[i + 1], cell = this.cells[i];
    if (this.read?.i !== i) { const a = unpack(cell.a), b = unpack(next.a); if (!a || !b) return undefined; this.read = { i, a, b }; }
    const { a, b } = this.read!, u = b.paused || a.pose.doll.length !== b.pose.doll.length ? 0 : x - i;
    const s = (this.shot ??= { now: a, pose: new Pose(), wheels: [{}, {}].map(() => ({ contact: new Vector3(), normal: new Vector3(0, 1, 0), spec: { radius: 0.33 } })) as unknown as Wheel[], heading: new Vector3(), vel: new Vector3(), crashed: false });
    s.now = u > 0.5 ? b : a; s.pose.lerp(a.pose, b.pose, u); s.crashed = !s.now.attached;
    s.vel.set(a.vel.x + (b.vel.x - a.vel.x) * u, a.vel.y + (b.vel.y - a.vel.y) * u, a.vel.z + (b.vel.z - a.vel.z) * u);
    s.heading.set(1, 0, 0).applyQuaternion(s.pose.quat).setY(0).normalize();
    s.wheels.forEach((q, k) => { const o = k * EACH, w = cell.w; q.contact.set(w[o], w[o + 1], w[o + 2]); [q.load, q.vx, q.vy, q.omega, q.water, q.sink, q.xd] = w.subarray(o + 3, o + 10); q.surface = cell.on[k] ?? SURFACES[0]; });
    return s;
  }
}
