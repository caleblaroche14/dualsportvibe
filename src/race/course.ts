import { clamp, lerp, smoothstep } from '../physics/math';
import { makeNoise } from '../world/demoTrack';
import type { Terrain } from '../world/terrain';

export interface CourseSample { x: number; z: number; tx: number; tz: number; h: number; bank: number; half: number }
/** A line across the course that has to be crossed. */
export interface Gate { x: number; z: number; tx: number; tz: number; half: number; at: number }
export interface Jump { at: number; name: string; from: number; to: number }
export interface Course {
  id: string; name: string;
  /** One point a metre, top to bottom. */
  line: CourseSample[];
  /** The first starts the clock, the last stops it, and the rest keep everyone honest. */
  gates: Gate[]; jumps: Jump[];
  start: { x: number; z: number; yaw: number };
  /** Cut it into the ground. Safe to do again on ground that already has it. */
  carve(t: Terrain): void;
  /** Is this within `room` metres of the dirt? */
  near(x: number, z: number, room: number): boolean;
}

/** Down the empty north face, from beside the summit. Above z = -440 it has to stay between two legs of the trail. x east, z south (so further down is more minus). */
const WAY: [number, number][] = [
  [0, -188], [0, -205], [0, -236], [28, -270], [66, -304], [58, -344], [8, -366], [-48, -388], [-70, -430], [-84, -482], [-150, -518], [-226, -548], [-238, -596], [-160, -622], [0, -630],
  [150, -642], [226, -684], [190, -734], [60, -752], [-80, -776], [-158, -820], [-120, -872], [-10, -900], [66, -940], [64, -1000], [44, -1070], [24, -1140], [4, -1210], [-16, -1280], [-25, -1311],
];
const HALF = 3.4, REACH = 40, STEEP = 0.3;

/** Heights along a feature, metres above the plain course, `s` from its foot. */
type Shape = { name: string; long: number; run: number; /** Straight needed after it: flights are long when the hill falls away. */ fly: number; f: (s: number) => number };
const ease = (u: number) => u * u * (3 - 2 * u), rise = (u: number) => u ** 1.7;
/** Kicker, flat top, long landing. */
const table = (name: string, h: number, up: number, deck: number, down: number): Shape => ({ name, long: up + deck + down, run: 20, fly: 6 + h * 9, f: (s) => (s < up ? h * rise(s / up) : s < up + deck ? h : h * (1 - ease((s - up - deck) / down))) });
/** Two humps with a hole between. Fast enough and you clear it; too slow and you roll down and up again. */
const gap = (name: string, h: number, up: number, hole: number, down: number): Shape => ({ name, long: up + hole + down, run: 24, fly: 6 + h * 6, f: (s) => (s < up ? h * rise(s / up) : s < up + hole ? h * (0.7 + 0.3 * Math.cos(((s - up) / hole) * Math.PI * 2)) : h * (1 - ease((s - up - hole) / down))) });
/** The ground creeps up, then falls away. */
const drop = (name: string, h: number): Shape => ({ name, long: 40, run: 12, fly: 22, f: (s) => (s < 30 ? h * ease(s / 30) : h * (1 - ease((s - 30) / 10))) });
const whoops = (name: string, h: number, n: number, each: number): Shape => ({ name, long: n * each, run: 6, fly: 0, f: (s) => (h / 2) * (1 - Math.cos((s / each) * Math.PI * 2)) });

/** In order down the hill. Each goes on the first straight long enough, at or after the one before. */
const FEATURES: Shape[] = [
  table('Warm-up', 1.1, 8, 4, 12), drop('The ledge', 2), whoops('Washboard', 0.38, 7, 7), table('Long table', 1.8, 10, 9, 20), gap('First gap', 1.4, 9, 10, 18),
  table('Step', 1.4, 8, 3, 14), table('Step', 1.6, 9, 3, 15), drop('Cliff edge', 3), gap('The ditch', 1.8, 11, 13, 22), whoops('Teeth', 0.55, 6, 8.5), table('Sky ramp', 2.6, 12, 12, 28), gap('Last leap', 2.4, 13, 17, 28),
];

const smooth = (v: number[], r: number) => v.map((_, i) => { let s = 0, w = 0; for (let k = -r; k <= r; k++) { const a = 1 - Math.abs(k) / (r + 1); s += a * v[clamp(i + k, 0, v.length - 1)]; w += a; } return s / w; });

/** Work out the course on the untouched mountain. */
export function planCourse(t: Terrain): Course {
  // ---- where it goes: a smooth curve through WAY, a point a metre
  const px: number[] = [], pz: number[] = [];
  for (let i = 1; i + 2 < WAY.length; i++) for (let k = 0; k < 40; k++) {
    const [a, b, c, d] = [WAY[i - 1], WAY[i], WAY[i + 1], WAY[i + 2]], u = k / 40, f = (e: 0 | 1) => 0.5 * (2 * b[e] + (c[e] - a[e]) * u + (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * u * u + (3 * b[e] - a[e] - 3 * c[e] + d[e]) * u ** 3);
    px.push(f(0)); pz.push(f(1));
  }
  const line: CourseSample[] = [];
  for (let i = 1, s = 0, want = 0; i < px.length; i++) { const l = Math.hypot(px[i] - px[i - 1], pz[i] - pz[i - 1]); while (want <= s + l) { const u = (want - s) / l; line.push({ x: lerp(px[i - 1], px[i], u), z: lerp(pz[i - 1], pz[i], u), tx: 0, tz: 0, h: 0, bank: 0, half: HALF }); want++; } s += l; }
  const n = line.length;
  line.forEach((p, i) => { const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z); p.tx = (b.x - a.x) / l; p.tz = (b.z - a.z) / l; });
  const turn = smooth(line.map((p, i) => { const q = line[Math.min(n - 1, i + 1)]; return Math.asin(clamp(p.tx * q.tz - p.tz * q.tx, -1, 1)); }), 10);

  // ---- how it falls: with the hill, never uphill for long and never steeper than STEEP
  let h = smooth(smooth(line.map((p) => t.heightAt(p.x, p.z)), 28), 18);
  const low = h.slice(), high = h.slice();
  for (let i = 1; i < n; i++) { low[i] = Math.min(low[i], low[i - 1] - 0.02); high[i] = Math.max(high[i], high[i - 1] - STEEP); }
  for (let i = n - 2; i >= 0; i--) { low[i] = Math.max(low[i], Math.min(h[i], low[i + 1] + 0.02)); high[i] = Math.min(high[i], high[i + 1] + STEEP); }
  h = smooth(h.map((_, i) => (low[i] + high[i]) / 2), 14);

  // ---- jumps, on the straights
  const jumps: Jump[] = [], bent = turn.map((k) => Math.abs(k) > 0.014);
  let from = 170; // let them find their feet on the steep top first
  for (const [i, f] of FEATURES.entries()) {
    from = Math.max(from, 170 + Math.round(((n - 400) * i) / FEATURES.length)); // spread them down the hill
    const need = Math.round(f.run + f.long + 10 + f.fly);
    let at = from; for (; at + need < n - 105; at++) { let ok = true; for (let k = 0; k < need; k++) if (bent[at + k]) { at += k; ok = false; break; } if (ok) break; }
    if (at + need >= n - 105) break;
    const foot = at + f.run; for (let s = 0; s <= f.long; s++) h[foot + s] += f.f(s);
    jumps.push({ at: foot, name: f.name, from: foot, to: foot + Math.round(f.long) }); from = foot + Math.round(f.long) + 8;
  }
  line.forEach((p, i) => { p.h = h[i]; p.bank = clamp(turn[i] * 11, -0.42, 0.42) * smoothstep(12, 40, Math.min(i, n - 1 - i)); p.half = HALF + 1.3 * smoothstep(0.012, 0.03, Math.abs(turn[i])); });

  // ---- which bit of course is nearest, for a strip either side
  const x0 = Math.floor(Math.min(...line.map((p) => p.x))) - REACH, x1 = Math.ceil(Math.max(...line.map((p) => p.x))) + REACH, z0 = Math.floor(Math.min(...line.map((p) => p.z))) - REACH, z1 = Math.ceil(Math.max(...line.map((p) => p.z))) + REACH;
  const W = x1 - x0 + 1, own = new Int16Array(W * (z1 - z0 + 1)).fill(-1), away = new Float32Array(own.length).fill(REACH);
  line.forEach((p, q) => { for (let z = Math.ceil(p.z - REACH); z <= p.z + REACH; z++) for (let x = Math.ceil(p.x - REACH); x <= p.x + REACH; x++) { const k = (z - z0) * W + x - x0, d = Math.hypot(x - p.x, z - p.z); if (d < away[k]) { away[k] = d; own[k] = q; } } });
  const distance = (x: number, z: number) => { const i = Math.round(x) - x0, j = Math.round(z) - z0; return i < 0 || j < 0 || i >= W || z > z1 ? REACH : (away[j * W + i] ?? REACH); };

  const noise = makeNoise(77);
  const carve = (g: Terrain) => {
    const there = line.filter((p) => Math.abs(g.heightAt(p.x, p.z) - p.h) < 0.12).length > n * 0.7;
    for (let k = 0; k < own.length; k++) {
      if (own[k] < 0) continue;
      const x = (k % W) + x0, z = Math.floor(k / W) + z0, p = line[own[k]], q = line[Math.min(n - 1, own[k] + 1)], dx = x - p.x, dz = z - p.z, side = dz * p.tx - dx * p.tz, d = away[k], H = p.half;
      if (there && d > H + 0.6) continue;
      const i = Math.round(g.toGrid(x)), j = Math.round(g.toGrid(z)); if (i < 0 || j < 0 || i >= g.n || j >= g.n) continue;
      const m = g.index(i, j), was = g.heights[m], along = clamp(dx * p.tx + dz * p.tz, -1, 1), outer = side * p.bank < 0 ? Math.max(0, Math.abs(side) - H * 0.4) : 0;
      // The outside of a bend curls up into a berm.
      const road = p.h + (q.h - p.h) * along - p.bank * clamp(side, -H - 0.8, H + 0.8) + Math.abs(p.bank) * outer * outer * 0.09 + noise(x / 4, z / 4, 2) * 0.035;
      g.heights[m] = there ? road : lerp(road, was, smoothstep(H + 0.6, Math.min(REACH - 2, H + 3 + Math.abs(was - road) * 1.6), d));
      if (d < H + 0.25 * noise(x / 3, z / 3 + 9, 2)) g.surfaces[m] = 1;
    }
  };
  // Never on or just before a jump: this is also where you're put back after a crash.
  const calm = (i: number) => { for (let k = 0; k < 90; k++) for (const j of [i + k, i - k]) if (!jumps.some((q) => j > q.from - 22 && j < q.to + 6)) return j; return i; };
  const gate = (i: number, half = 10): Gate => { const p = line[i]; return { x: p.x, z: p.z, tx: p.tx, tz: p.tz, half, at: i }; }, first = 14, last = n - 95, legs = 9;
  const gates = [gate(first), ...Array.from({ length: legs - 1 }, (_, i) => gate(calm(Math.round(first + ((last - first) * (i + 1)) / legs)))), gate(last)];
  return { id: 'summit-drop-1', name: 'Summit Drop', line, gates, jumps, start: { x: line[3].x, z: line[3].z, yaw: Math.atan2(-line[3].tz, line[3].tx) }, carve, near: (x, z, room) => distance(x, z) < HALF + room };
}

/** The same course the other way: from the last gate back to the first, with its own times. `lead` is how far before the start line to set off (m). */
export function reversed(c: Course, lead = 18): Course {
  const last = c.line.length - 1, turn = <T extends { tx: number; tz: number }>(q: T): T => ({ ...q, tx: -q.tx, tz: -q.tz });
  const line = [...c.line].reverse().map(turn), gates = [...c.gates].reverse().map((g) => ({ ...turn(g), at: last - g.at })), s = line[Math.max(0, gates[0].at - lead)];
  return { ...c, id: `${c.id}-down`, line, gates, jumps: [], start: { x: s.x, z: s.z, yaw: Math.atan2(-s.tz, s.tx) } };
}
