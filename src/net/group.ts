import type { Motorcycle } from '../physics/motorcycle';
import { PARTS } from '../physics/ragdoll';
import { BIKES } from '../physics/specs';
import { Pose } from '../render/pose';
import { decode, encode } from '../world/hillDesign';
import type { PlaceRequest } from '../roads/place';
import { Frame } from '../roads/geo';
import { apart, readSpot, SIGHT, type Spot } from './rooms';
import { readBike, readRider, type BikeSetup, type RiderSetup } from '../garage/setup';

/** What someone's bike and gear look like. */
export interface Dress { bike: BikeSetup; rider: RiderSetup }
const readDress = (o: any): Dress => ({ bike: readBike(o?.bike), rider: readRider(o?.rider) });

/** Somewhere to ride, in a form that can be sent. */
export interface Where { kind: 'demo' | 'mountain' | 'endless' | 'place' | 'hill'; req?: PlaceRequest; /** Which random hill. */ seed?: number; /** Or a hill someone built, as a hill code. */ code?: string }
export const sameWhere = (a?: Where, b?: Where) => !!a && !!b && a.kind === b.kind && a.seed === b.seed && a.code === b.code && (a.kind !== 'place' || (a.req!.lat === b.req!.lat && a.req!.lon === b.req!.lon));
/** What came down the line, only if it makes sense. */
export function readWhere(w: unknown): Where | undefined {
  const o = w as Where | null, q = o?.req;
  if (!o || typeof o !== 'object') return undefined;
  if (o.kind === 'demo' || o.kind === 'mountain' || o.kind === 'endless') return { kind: o.kind };
  if (o.kind === 'hill' && o.code !== undefined) { const d = decode(o.code); return d && { kind: 'hill', code: encode(d) }; }
  if (o.kind === 'hill') return Number.isInteger(o.seed) && o.seed! >= 0 && o.seed! < 1e9 ? { kind: 'hill', seed: o.seed } : undefined;
  if (o.kind !== 'place' || !q || ![q.lat, q.lon, q.size].every(Number.isFinite) || Math.abs(q.lat) > 85 || Math.abs(q.lon) > 180 || q.size < 1024 || q.size > 32768) return undefined;
  return { kind: 'place', req: { lat: q.lat, lon: q.lon, size: q.size, name: String(q.name).slice(0, 60), ...(Number.isFinite(q.heading) ? { heading: q.heading } : {}) } };
}

/** A ride link: http://somewhere:8080/#ride=code, with &host=key for the host. */
export interface Link { address: string; code: string; key?: string }
export function readLink(s: string, base?: string): Link | undefined {
  try {
    const u = new URL(/^https?:/i.test(s.trim()) ? s.trim() : base ? s.trim() : `http://${s.trim()}`, base), q = new URLSearchParams(u.hash.slice(1)), code = q.get('ride');
    return code && /^https?:$/.test(u.protocol) ? { address: u.origin, code, key: q.get('host') ?? undefined } : undefined;
  } catch { return undefined; }
}

const HEAD = 27, EACH = 7;
/** One moment of one rider, as numbers. `t` is the sender's own clock (s), `ground` how high it is where they are. */
export function pack(t: number, b: Motorcycle, bike: number, braking: boolean, paused: boolean, ground = 0): Float32Array<ArrayBuffer> {
  const d = b.ragdoll?.bodies ?? [], a = new Float32Array(HEAD + d.length * EACH), { pos: p, quat: q, rider: { pos: r }, vel: v, wheels: [f, w], brain: { out } } = b;
  a.set([t, (b.rider.attached ? 1 : 0) | (braking ? 2 : 0) | (paused ? 4 : 0), bike, p.x, p.y, p.z, q.x, q.y, q.z, q.w, r.x, r.y, r.z, b.steer + b.damage.bend, f.x, w.x, f.angle, w.angle, out.feet, out.push, paused ? 0 : b.drive.rpm, b.drive.load, v.x, v.y, v.z, b.speed, ground]);
  d.forEach((o, i) => a.set([o.x.x, o.x.y, o.x.z, o.q.x, o.q.y, o.q.z, o.q.w], HEAD + i * EACH));
  return a;
}
export interface Moment { t: number; attached: boolean; braking: boolean; paused: boolean; bike: number; pose: Pose; feet: number; push: number; rpm: number; load: number; vel: { x: number; y: number; z: number }; speed: number; ground: number }
export function unpack(a: Float32Array): Moment | undefined {
  const parts = (a.length - HEAD) / EACH;
  if ((parts !== 0 && parts !== PARTS.length) || !a.every((n) => Number.isFinite(n) && Math.abs(n) < 1e7) || !BIKES[a[2]]) return undefined;
  const pose = new Pose(), attached = !!(a[1] & 1);
  if (!attached && !parts) return undefined;
  pose.pos.set(a[3], a[4], a[5]); pose.quat.set(a[6], a[7], a[8], a[9]).normalize(); pose.rider.set(a[10], a[11], a[12]);
  [pose.steer, pose.frontX, pose.rearX, pose.frontSpin, pose.rearSpin] = a.subarray(13, 18);
  pose.setDoll(parts, (i, x, q) => { const o = HEAD + i * EACH; x.set(a[o], a[o + 1], a[o + 2]); q.set(a[o + 3], a[o + 4], a[o + 5], a[o + 6]).normalize(); });
  return { t: a[0], attached, braking: !!(a[1] & 2), paused: !!(a[1] & 4), bike: a[2], pose, feet: a[18], push: a[19], rpm: a[20], load: a[21], vel: { x: a[22], y: a[23], z: a[24] }, speed: a[25], ground: a[26] };
}
/** Two people on the same real road can have started from different places, and measure from there. Moves a moment from their map onto ours. */
export function onto(m: Moment, theirs: PlaceRequest, ours: PlaceRequest, floor?: (x: number, z: number) => number | undefined) {
  const a = new Frame(theirs), b = new Frame(ours), { pos, rider, doll } = m.pose, x = b.x(a.lon(pos.x)) - pos.x, z = b.z(a.lat(pos.z)) - pos.z, h = floor?.(pos.x + x, pos.z + z), y = h === undefined ? 0 : h - m.ground;
  for (const p of [pos, rider, ...doll.map((d) => d.x)]) { p.x += x; p.y += y; p.z += z; }
  return m;
}

/** Another rider, played back a moment late so the gaps between messages never show. */
export class Peer {
  where?: Where;
  /** Replaced whenever they change something. */
  dress: Dress = readDress(null);
  readonly pose = new Pose();
  now?: Moment;
  /** On real roads: where in the world they are. */
  spot?: Spot;
  /** When we last heard where they are (s). */
  heard = -1e9;
  private past: Moment[] = [];
  private offset = Infinity; private jitter = 0.03;
  constructor(readonly id: number, public name: string, public host: boolean) {}
  /** Forget where they were: they, or we, went somewhere else. */
  lose() { this.past.length = 0; this.now = undefined; this.offset = Infinity; this.heard = -1e9; }
  hear(m: Moment, at: number) {
    this.heard = at;
    if (this.past.length && m.t <= this.past[this.past.length - 1].t) { if (m.t > this.past[this.past.length - 1].t - 2) return; this.past.length = 0; this.offset = Infinity; } // they reloaded
    // The quickest message shows the true gap between our clocks; the rest were held up on the way.
    this.offset = Math.min(this.offset + 0.0002, at - m.t);
    this.jitter = Math.max(at - m.t - this.offset, this.jitter * 0.98);
    this.past.push(m); if (this.past.length > 40) this.past.shift();
  }
  /** Work out where they are at our time `at` (s). False until something has arrived. */
  play(at: number) {
    const l = this.past, t = at - this.offset - Math.min(0.35, 0.07 + this.jitter);
    if (!l.length) return false;
    while (l.length > 2 && l[1].t <= t) l.shift();
    const a = l[0], b = l[1];
    if (b && t < b.t) {
      const jump = a.pose.pos.distanceTo(b.pose.pos) > 4 + (a.speed + b.speed) * (b.t - a.t), u = jump ? 0 : Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
      this.pose.lerp(a.pose, a.pose.doll.length === b.pose.doll.length ? b.pose : a.pose, u); this.now = u > 0.5 ? b : a;
    } else {
      // Nothing newer yet: carry on in a straight line for a moment.
      const m = b ?? a, late = m.paused ? 0 : Math.max(0, Math.min(0.25, t - m.t));
      this.pose.copy(m.pose); this.now = m;
      for (const p of [this.pose.pos, this.pose.rider]) { p.x += m.vel.x * late; p.y += m.vel.y * late * 0.5; p.z += m.vel.z * late; }
    }
    return true;
  }
}

export interface Hooks { /** How high our ground is at a spot, if it's loaded. */ floor?: (x: number, z: number) => number | undefined; changed: () => void; follow: (w: Where) => void; joined: (host: boolean, lead?: Where) => void; said: (s: string) => void; other?: (m: Record<string, unknown>) => void }
/** The people being ridden with. */
export class Group {
  readonly peers = new Map<number, Peer>();
  /** From joining until leaving, dropped lines included. */
  on = false; connected = false; host = false; id = 0; links: string[] = [];
  private ws?: WebSocket; private link?: Link; private name = ''; private where?: Where; private wear?: Dress; private last = -1; private told = false; private retry = 0; private tries = 0;
  /** On an always-on server, where nobody leads: whether bikes there can hit each other, and which build of the game it hands out. */
  open = false; collide = false; version = '';
  /** On real roads: where in the world we are. */
  spot?: Spot; private spotted = -1e9;
  /** So a server can tell we're back, not someone new. */
  private readonly token = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  constructor(private hooks: Hooks) {}
  /** Being led round by a host, on ground everyone shares. */
  get led() { return this.on && !this.open; }

  /** Go online on an always-on server. */
  play(address: string, name: string) { this.leave(); this.on = this.open = true; this.link = { address, code: '' }; this.name = name; this.tries = 0; this.dial(); }
  join(link: Link, name: string) { this.leave(); this.on = true; this.link = link; this.name = name; this.tries = 0; this.dial(); }
  leave() { this.on = this.open = this.connected = this.host = this.told = false; this.spot = undefined; clearTimeout(this.retry); const w = this.ws; this.ws = undefined; w?.close(); this.peers.clear(); this.links = []; this.hooks.changed(); }
  tell(m: object) { if (this.connected) this.ws!.send(JSON.stringify(m)); }
  /** We are now riding here. The host takes everyone along. */
  here(w?: Where) {
    if (!w && !this.open) return;
    if (this.open && this.told && (w ? sameWhere(w, this.where) : !this.where)) return;
    this.where = w; this.told = this.connected; this.spot = undefined; this.spotted = -1e9; for (const p of this.peers.values()) p.lose(); this.tell({ t: 'world', world: w ?? null });
  }
  /** On real roads, now and then: where that is on Earth. */
  at(now: number, spot: () => Spot) { if (!this.connected || this.where?.kind !== 'place' || now - this.spotted < 3) return; const first = !this.spot; this.spotted = now; this.spot = spot(); this.tell({ t: 'spot', ...this.spot }); if (first) this.hooks.changed(); }
  /** This is what we look like now. */
  dress(d: Dress) { this.wear = d; this.tell({ t: 'look', look: d }); }
  /** Call every frame; sends about 20 times a second. */
  send(now: number, make: () => Float32Array<ArrayBuffer>) { if (!this.connected || now - this.last < 0.047 || this.ws!.bufferedAmount > 20000) return; this.last = now; this.ws!.send(make()); }
  /** Is this rider somewhere we could see them? */
  beside(p: Peer) { return sameWhere(p.where, this.where) && !this.open ? true : p.where?.kind === 'place' && this.where?.kind === 'place' ? !!p.spot && !!this.spot && apart(p.spot, this.spot) < SIGHT : sameWhere(p.where, this.where); }
  /** Riders in the same place as us. On an open server, only those still sending. */
  *nearby(now = performance.now() / 1000) { for (const p of this.peers.values()) if (this.beside(p) && (!this.open || now - p.heard < 4)) yield p; }

  private dial() {
    const { address, code, key } = this.link!;
    const ws = this.ws = new WebSocket(`${address.replace(/^http/, 'ws')}/ws`);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', code, key, name: this.name, token: this.token }));
    ws.onmessage = (e) => { if (ws !== this.ws) return; if (typeof e.data === 'string') { let m; try { m = JSON.parse(e.data); } catch { return; } this.hear(m); } else this.moment(e.data as ArrayBuffer); };
    ws.onclose = () => {
      if (ws !== this.ws || !this.on) return;
      const was = this.connected; this.connected = this.told = false; this.peers.clear();
      if (!was && !this.tries && !this.open) { this.leave(); this.hooks.said('Could not reach that ride. Check the link, and that the host is running it.'); return; }
      if (was) this.hooks.said(this.open ? 'Lost the server, trying to get back' : 'Lost the ride, trying to get back');
      this.tries++; this.retry = window.setTimeout(() => this.dial(), Math.min(10000, 1000 * this.tries)); this.hooks.changed();
    };
  }
  private moment(d: ArrayBuffer) {
    if (d.byteLength < 4 + HEAD * 4 || d.byteLength % 4) return;
    const p = this.peers.get(new DataView(d).getUint32(0, true)), m = p && unpack(new Float32Array(d, 4));
    if (!m) return;
    const a = p!.where, b = this.where; if (a?.kind === 'place' && b?.kind === 'place' && !sameWhere(a, b)) onto(m, a.req!, b.req!, this.hooks.floor);
    p!.hear(m, performance.now() / 1000);
  }
  private meet(o: { id: number; name: string; host: boolean; world: unknown; look?: unknown; spot?: unknown }) { const p = new Peer(o.id, String(o.name).slice(0, 16), !!o.host); p.where = readWhere(o.world); p.dress = readDress(o.look); p.spot = readSpot(o.spot); this.peers.set(o.id, p); return p; }
  private hear(m: any) {
    const again = this.tries > 0;
    if (m.t === 'no') { this.leave(); this.hooks.said(String(m.why)); return; }
    if (m.t === 'hi') {
      this.open = m.open === true; this.connected = true; this.tries = 0; this.id = m.id; this.host = !!m.host; this.links = (m.links ?? []).map(String);
      for (const o of m.people) this.meet(o);
      if (this.open) this.collide = !!m.collide;
      if (this.wear) this.dress(this.wear);
      this.hooks.other?.(m);
      if (again && this.where && !this.open) this.here(this.where); else this.hooks.joined(this.host, readWhere(m.lead));
    } else if (m.t === 'in') { const p = this.meet(m.who); if (!this.open) this.hooks.said(`${p.name} joined`); }
    else if (m.t === 'out') { const p = this.peers.get(m.id); if (p) { this.peers.delete(m.id); if (!this.open) this.hooks.said(`${p.name} left`); } }
    else if (m.t === 'world') { const p = this.peers.get(m.id), w = readWhere(m.world); if (p) { p.where = w; p.spot = undefined; if (this.open) p.lose(); } if (m.lead && w && !this.host && !sameWhere(w, this.where)) this.hooks.follow(w); }
    else if (m.t === 'spot') { const p = this.peers.get(m.id); if (p) p.spot = readSpot(m); }
    else if (m.t === 'rules') this.collide = !!m.collide;
    else if (m.t === 'look') { const p = this.peers.get(m.id); if (p) p.dress = readDress(m.look); }
    else { this.hooks.other?.(m); return; }
    this.hooks.changed();
  }
}
