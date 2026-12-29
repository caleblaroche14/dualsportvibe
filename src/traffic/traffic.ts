import type { Mover } from '../physics/world';
import { KINDS, type Kind } from './kinds';
import type { Fix, Route, Spot } from './route';

/** Something in the road that isn't traffic: the bike, or the rider lying in it. */
export interface Target { x: number; z: number; vx: number; vz: number; r: number }
interface Seen extends Fix { v: number; drift: number; r: number; still: boolean }

export class Car {
  s = 0; v = 0;
  /** Metres right of the lane's middle, and how fast that's changing. */
  off = 0; slide = 0;
  /** 1 steady to 0 not braking, for the lights. */
  braking = 0;
  /** Seconds left standing after being hit, sounding the horn, and held up behind something slow. */
  shaken = 0; horn = 0; held = 0;
  private honked = 0;
  passing = false; live = false;
  /** Distance the wheels have rolled, and how far they're turned (rad). */
  rolled = 0; steer = 0;
  readonly mover: Mover;
  constructor(readonly kind: Kind, readonly route: Route, readonly paint: number, public eager: number) {
    this.mover = { x: 0, y: 0, z: 0, tx: 1, tz: 0, vx: 0, vz: 0, half: kind.wide / 2, parts: kind.parts, mass: kind.mass, truck: !!kind.truck, px: 0, pz: 0 };
  }
  toot(long: number) { if (this.honked <= 0) { this.horn = long; this.honked = 5; } }
  rest(dt: number) { this.horn = Math.max(0, this.horn - dt); this.honked -= dt; this.shaken = Math.max(0, this.shaken - dt); }
}

export const PAINT = [0xf1f1ee, 0xd9dbdd, 0x9aa0a6, 0x55595f, 0x1a1b1e, 0x1d1f24, 0x8c1c1c, 0x21406e, 0x2f5a86, 0x3c4a3c, 0x7a5f3e, 0xb8431f];
/** Cars this far from the rider are out of sight on the endless road, so they can be moved. */
const FAR = 870;
/** Stopping this much further back from trouble leaves room to steer round it. */
const BACK = 5;
const wrap = (d: number, L: number) => (L === Infinity ? d : ((((d + L / 2) % L) + L) % L) - L / 2);

/**
 * Drivers who keep to their lane, slow for bends, leave a gap, brake for you, pass you when the way is clear, and
 * sound the horn when it isn't. Each moves along a `Route`; the bike's physics sees them as solid boxes (`movers`).
 */
export class Traffic {
  cars: Car[] = [];
  /** The ones on the road, as the physics sees them. */
  movers: Mover[] = [];
  private near: Target[] = [];
  /** `cruise`: usual speed (m/s). `most`: cars on each route at full traffic. */
  constructor(private routes: Route[], private cruise: number, private most: number, private ground: (x: number, z: number) => number, private rnd: () => number = Math.random) {}

  /** 0 none to 1 busy. */
  fill(level: number, x: number, z: number) {
    for (const r of this.routes) {
      const want = Math.round(this.most * level), have = this.cars.filter((c) => c.route === r);
      for (const c of have.slice(want)) this.cars.splice(this.cars.indexOf(c), 1);
      for (let i = have.length; i < want; i++) {
        const c = this.make(r); this.cars.push(c);
        const me = r.find(x, z)[0]?.s ?? 0;
        for (let k = 0; k < 12 && !c.live; k++) { const d = r.length === Infinity ? (this.rnd() * 2 - 1) * FAR : this.rnd() * r.length; if (r.length !== Infinity || Math.abs(d) > 70) this.put(c, r.length === Infinity ? me + d : d, x, z, 70); }
      }
    }
    this.list();
  }
  private make(r: Route) {
    let q = this.rnd(); const kind = KINDS.find((k) => (q -= k.share) < 0) ?? KINDS[0];
    return new Car(kind, r, kind.name === 'van' && this.rnd() < 0.6 ? 0xf1f1ee : PAINT[Math.floor(this.rnd() * PAINT.length)], 0.9 + this.rnd() * 0.22);
  }
  /** Set a car down, if there's room and it isn't too close to x, z. */
  private put(c: Car, s: number, x: number, z: number, clear: number) {
    const r = c.route; r.at(s, _s);
    if (Math.hypot(_s.x - x, _s.z - z) < clear) return false;
    for (const o of this.cars) if (o !== c && o.live && o.route === r && Math.abs(wrap(o.s - s, r.length)) < 16 + (o.kind.long + c.kind.long) / 2) return false;
    c.s = s; c.live = true; c.off = c.slide = c.shaken = c.held = c.horn = 0; c.passing = false;
    c.v = Math.min(this.cruise * c.kind.pace * c.eager, r.limit(s)) * 0.95;
    this.pose(c, 0);
    return true;
  }
  private list() { this.movers = this.cars.filter((c) => c.live).map((c) => c.mover); }

  /** Make room where the bike is being set down. */
  clear(x: number, z: number, room: number) {
    for (const c of this.cars) if (c.live && Math.hypot(c.mover.x - x, c.mover.z - z) < room) {
      c.live = false;
      for (let k = 0; k < 20 && !c.live; k++) this.put(c, c.route.length === Infinity ? c.s + (this.rnd() < 0.5 ? -1 : 1) * (FAR - 60) : this.rnd() * c.route.length, x, z, Math.max(150, room));
    }
    this.list();
  }

  /** Decide, then set off toward where each car will be in `dt`. `advance` does the moving, in the physics' own small steps. */
  step(dt: number, targets: Target[]) {
    this.near = targets;
    const seen = new Map<Route, Seen[]>(), me = targets[0]; let moved = false;
    const look = (r: Route, t: Target, onlyOncoming = false) => r.find(t.x, t.z).map((f) => ({ ...f, v: t.vx * f.tx + t.vz * f.tz, drift: t.vz * f.tx - t.vx * f.tz, r: t.r, still: Math.hypot(t.vx, t.vz) < 1.5 })).filter((f) => !onlyOncoming || f.v < 0);
    for (const r of this.routes) {
      const list: Seen[] = targets.flatMap((t) => look(r, t));
      // A car out passing is in the way of whoever is coming.
      for (const c of this.cars) if (c.live && c.off < -1) { const m = c.mover; list.push(...look(r, { x: m.x, z: m.z, vx: m.vx, vz: m.vz, r: m.half }, true)); }
      seen.set(r, list);
    }
    for (const c of this.cars) {
      if (c.route.length === Infinity && me) {
        const at = c.route.find(me.x, 0)[0].s, d = c.s - at;
        if (!c.live || Math.abs(d) > FAR) { c.live = this.put(c, at + (c.live ? -Math.sign(d) : this.rnd() < 0.5 ? -1 : 1) * (FAR - 2), 1e9, 0, 0); moved = true; }
      } else if (!c.live) { if (me && this.put(c, this.rnd() * c.route.length, me.x, me.z, 300)) moved = true; }
      if (c.live) this.drive(c, dt, seen.get(c.route)!);
    }
    if (moved) this.list();
  }

  private drive(c: Car, dt: number, seen: Seen[]) {
    const { route: r, kind: k, mover: m } = c, L = r.length, hl = k.long / 2;
    // Whatever the bike did to it since last time.
    const knock = Math.hypot(m.px, m.pz) / k.mass;
    if (knock > 0.02) { c.v = Math.max(0, c.v + (m.px * m.tx + m.pz * m.tz) / k.mass); if (knock > 0.12) c.shaken = 14; }
    m.px = m.pz = 0;
    c.rest(dt);

    const cruise = this.cruise * k.pace * c.eager, v0 = Math.max(1.5, Math.min(cruise * (c.passing ? 1.2 : 1), r.limit(c.s + c.v * 0.3)));
    let a = c.v <= v0 ? k.pep * (1 - (c.v / v0) ** 4) : -Math.min(3.2, (c.v - v0) * 1.6), want = 0;
    let slow: { gap: number; v: number } | undefined, beside = false;
    const follow = (gap: number, lv: number) => {
      const s = 2.6 + Math.max(0, c.v * 1.25 + (c.v * (c.v - lv)) / 4.4);
      a = Math.min(a, k.pep * (1 - (s / Math.max(gap, 0.25)) ** 2));
      if (gap < 45 && lv < cruise - 3.5 && (!slow || gap < slow.gap)) slow = { gap, v: lv };
    };
    for (const o of this.cars) if (o !== c && o.live && o.route === r) {
      const d = wrap(o.s - c.s, L), gap = d - hl - o.kind.long / 2;
      if (d > 0 && d < 160 && Math.abs(o.off - c.off) < 1.9) follow(gap - (o.shaken && !c.passing ? BACK : 0), o.v);
      if (c.passing && Math.abs(o.off) < 1.2 && gap < (o.v < c.v - 2 || c.v < 8 ? 40 : 9) && d > -(hl + o.kind.long / 2 + 7)) beside = true;
    }
    for (const t of seen) {
      const d = wrap(t.s - c.s, L), gap = d - hl - 1, room = k.wide / 2 + t.r + 0.35, side = t.lat - c.off;
      if (d > 0 && d < 170 && (Math.abs(side) < room || (Math.abs(side + t.drift * 0.7) < room && Math.abs(side) < 3.5))) {
        follow(gap - (t.still && !c.passing ? BACK : 0), t.v);
        const meet = gap / Math.max(0.1, c.v - t.v);
        if (meet < 2.4 && c.v - t.v > 6) { c.toot(1.1); want = side > 0.5 && c.passing ? -0.9 : 0.9; } // swerve for the shoulder
      }
      if (c.passing && Math.abs(t.lat) < 1.9 && t.v > -1 && gap < 40 && d > -(hl + 8)) beside = true;
    }
    // Stuck behind something slow: sound the horn, and go round when nothing is coming.
    const stuck = slow as { gap: number; v: number } | undefined;
    c.held = stuck && !c.shaken ? c.held + dt : 0;
    if (stuck && stuck.v < 1.5 && c.held > 3.5) c.toot(0.45);
    if (stuck && !c.passing && c.held > 1.6 && this.open(c, stuck)) c.passing = true;
    if (c.passing) { want -= r.across; if (!beside && !(stuck && stuck.gap < 25)) c.passing = false; if (stuck && stuck.v < 1.5 && c.v > 7) a = Math.min(a, -2); }
    if (c.shaken) { a = -5; want = c.off; }
    a = Math.max(-8, a);
    c.v = Math.max(0, c.v + a * dt); if (c.v < 0.05 && a <= 0) c.v = 0;
    c.braking += ((a < -0.7 || c.v < 0.1 ? 1 : 0) - c.braking) * Math.min(1, dt * 12);
    const most = Math.min(2.2, c.v * (c.v < 6 ? 0.5 : 0.28)), slide = Math.max(-most, Math.min(most, (want - c.off) * 1.3));
    c.slide += (slide - c.slide) * Math.min(1, dt * 4); if (Math.abs(c.slide) > most) c.slide = Math.sign(c.slide) * most;
    c.s += c.v * dt; c.off += c.slide * dt; c.rolled += c.v * dt;
    if (L !== Infinity && c.s >= L) c.s -= L;
    this.pose(c, dt);
  }
  /** Is there time to get past before anything arrives the other way? */
  private open(c: Car, slow: { gap: number; v: number }) {
    const m = c.mover, fast = Math.max(6, Math.min(this.cruise * 1.1, c.v + 7)), gain = slow.gap + BACK + c.kind.long + 12, dv = Math.max(0, c.v - Math.max(0, slow.v)), pull = c.kind.pep * 0.7;
    const time = (Math.sqrt(dv * dv + 2 * pull * gain) - dv) / pull, far = Math.min(fast * time, c.v * time + 0.5 * pull * time * time);
    for (let d = 0; d < far + 30; d += 10) if (c.route.limit(c.s + d) < Math.min(11, this.cruise * 0.7)) return false; // not into a bend
    const comes = (x: number, z: number, vx: number, vz: number) => { const dx = x - m.x, dz = z - m.z, ahead = dx * m.tx + dz * m.tz, v = -(vx * m.tx + vz * m.tz); return v > 1 && ahead > -5 && ahead < far + v * time + 30 && Math.abs(dz * m.tx - dx * m.tz) < 45; };
    if (this.near.some((t) => comes(t.x, t.z, t.vx, t.vz))) return false;
    return !this.cars.some((o) => o !== c && o.live && (comes(o.mover.x, o.mover.z, o.mover.vx, o.mover.vz) || (o.passing && o.route === c.route && Math.abs(wrap(o.s - c.s, c.route.length)) < 60)));
  }

  /** Put both axles on the line, and the body between them. */
  private pose(c: Car, dt: number) {
    const m = c.mover, h = c.kind.base / 2, f = c.route.at(c.s + h, _f), b = c.route.at(c.s - h, _b), lead = c.v > 0.5 ? (c.slide / c.v) * c.kind.base : 0;
    const fx = f.x - f.tz * (c.off + lead), fz = f.z + f.tx * (c.off + lead), bx = b.x - b.tz * c.off, bz = b.z + b.tx * c.off, l = Math.hypot(fx - bx, fz - bz) || 1;
    const tx = (fx - bx) / l, tz = (fz - bz) / l, x = (fx + bx) / 2, z = (fz + bz) / 2;
    c.steer = Math.atan2(tx * f.tz - tz * f.tx, tx * f.tx + tz * f.tz) + (c.v > 0.5 ? c.slide / Math.max(4, c.v) * 0.3 : 0);
    if (dt > 0) { m.vx = (x - m.x) / dt; m.vz = (z - m.z) / dt; } else { m.x = x; m.z = z; m.vx = tx * c.v; m.vz = tz * c.v; }
    m.tx = tx; m.tz = tz; m.y = this.ground(x, z);
  }
  /** Move on by a slice of the step. */
  advance(h: number) { for (const m of this.movers) { m.x += m.vx * h; m.z += m.vz * h; } }
}
const _s: Spot = { x: 0, z: 0, tx: 1, tz: 0 }, _f = { ..._s }, _b = { ..._s };
