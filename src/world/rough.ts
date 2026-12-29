import { clamp, smoothstep } from '../physics/math';
import { seeded } from '../roads/character';
import { makeNoise } from './demoTrack';

/** Which land generator is on. 1 is the original; 2 ("Wild") adds rough trails, more streams and puddles, varied woods and softer borders. */
export const LANDS = { version: 2 };
const KEY = 'land';
export const loadLand = () => { if (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1') LANDS.version = 1; };
export const pickLand = (v: number) => { LANDS.version = v; localStorage.setItem(KEY, `${v}`); };

/** A square grid of ground being shaped: a height and a surface every metre, from corner x0, z0. */
export interface Plot { x0: number; z0: number; n: number; heights: Float32Array; surfaces: Uint8Array }
/** The middle of a trail: points, and metres along at each. */
export interface Track { x: ArrayLike<number>; z: ArrayLike<number>; s: ArrayLike<number>; h: ArrayLike<number>; half: number }
export interface Rough {
  /** The same words always give the same trouble. */
  id: string;
  /** How bad, 0 to 1. */
  bad: number;
  /** 1 where the trail may be touched at this distance along, easing to 0 by junctions, fords and paint. */
  free(s: number): number;
  /** May this square be changed? */
  ours(k: number): boolean;
}
const GRAVEL = 3, SOFT = 8, STREAM = 6, WATER = 5, MUD = 7, TARMAC = 4;
const N1 = makeNoise(61), N2 = makeNoise(62);

/** How rough the trail is at a distance along it: long good stretches, then a bad one. */
export const badAt = (bad: number, shift: number) => (s: number) => clamp(0.12 + bad * 0.55 + N1(s / 62 + shift, shift, 2) * 1.25, 0, 1) * (0.35 + 0.65 * bad);

/**
 * Wear a trail out: a lumpy, uneven bed, a side washed away, gullies cut across the climbs, and stones and ledges poking through.
 * Everything is worked out from the trail alone, so squares built separately agree. Returns the stones: x, z, radius, height.
 */
export function roughen(p: Plot, t: Track, o: Rough): number[] {
  const { x0, z0, n, heights, surfaces } = p, m = t.s.length, end = t.s[m - 1], rnd = seeded(`${o.id} rough`), shift = rnd() * 900, bad = badAt(o.bad, shift), stones: number[] = [];
  if (m < 2 || end < 12) return stones;
  const at = (s: number) => { let a = 0, b = m - 1; while (b - a > 1) { const c = (a + b) >> 1; if (t.s[c] <= s) a = c; else b = c; } return a; };
  const spot = (s: number) => { const i = at(s), L = t.s[i + 1] - t.s[i] || 1, u = clamp((s - t.s[i]) / L, 0, 1), dx = t.x[i + 1] - t.x[i], dz = t.z[i + 1] - t.z[i], l = Math.hypot(dx, dz) || 1; return { x: t.x[i] + dx * u, z: t.z[i] + dz * u, h: t.h[i] + (t.h[i + 1] - t.h[i]) * u, tx: dx / l, tz: dz / l }; };
  const firm = (k: number) => surfaces[k] !== STREAM && surfaces[k] !== WATER && surfaces[k] !== TARMAC && o.ours(k);

  // ---- gullies: water crosses the trail on the climbs and takes a bite out of it
  const cuts: { s: number; deep: number; wide: number; slant: number }[] = [];
  for (let s = 14 + rnd() * 40; s < end - 8; s += 24 + rnd() * 62) {
    const a = rnd(), b = rnd(), c = rnd(), steep = Math.abs(spot(Math.min(end, s + 6)).h - spot(Math.max(0, s - 6)).h) / 12;
    if (steep > 0.035 && a < 0.35 + 0.6 * bad(s)) cuts.push({ s, deep: (0.09 + 0.24 * b) * (0.5 + 0.5 * o.bad), wide: 0.9 + 1.1 * c, slant: (a < 0.2 ? -1 : 1) * (0.35 + 0.5 * c) });
  }
  // ---- the bed itself
  const near = new Map<number, [number, number, number]>(), reach = t.half + 1.4;
  for (let q = 0; q + 1 < m; q++) {
    const ax = t.x[q] - x0, az = t.z[q] - z0, dx = t.x[q + 1] - t.x[q], dz = t.z[q + 1] - t.z[q], L2 = dx * dx + dz * dz || 1e-6, l = Math.sqrt(L2);
    if (Math.max(ax, ax + dx) < -reach || Math.max(az, az + dz) < -reach || Math.min(ax, ax + dx) > n + reach || Math.min(az, az + dz) > n + reach) continue;
    for (let j = Math.max(0, Math.ceil(Math.min(az, az + dz) - reach)); j <= Math.min(n - 1, Math.max(az, az + dz) + reach); j++) for (let i = Math.max(0, Math.ceil(Math.min(ax, ax + dx) - reach)); i <= Math.min(n - 1, Math.max(ax, ax + dx) + reach); i++) {
      const px = i - ax, pz = j - az, u = clamp((px * dx + pz * dz) / L2, 0, 1), d = Math.hypot(px - u * dx, pz - u * dz), k = j * n + i, was = near.get(k);
      if (d < reach && (!was || d < was[0])) near.set(k, [d, t.s[q] + (t.s[q + 1] - t.s[q]) * u, (pz * dx - px * dz) / l]);
    }
  }
  const lose = Math.sign(rnd() - 0.5) || 1;
  for (const [k, [d, s, side]] of near) {
    if (!firm(k)) continue;
    const free = o.free(s); if (free <= 0) continue;
    const x = x0 + (k % n), z = z0 + Math.floor(k / n), b = bad(s) * free, on = 1 - smoothstep(t.half, reach, d);
    let v = b * on * (0.16 * N1(x / 3.1, z / 3.1, 2) + 0.2 * N2(x / 7.5, z / 7.5, 1));
    // One edge has washed away, so there's less trail than there looks.
    const gone = smoothstep(0.28, 0.6, N2(s / 34 + shift, 4, 2) * 0.9 + 0.55 * b), edge = side * lose * (N1(s / 90 + shift, 9, 1) > 0 ? 1 : -1);
    const bite = gone * smoothstep(t.half * 0.28, t.half * 0.85, edge) * on; v -= bite * (0.12 + 0.26 * b); let bare = bite > 0.45;
    for (const c of cuts) { const e = Math.abs(s - c.s + side * c.slant); if (e < c.wide * 2.4) { const w = Math.exp(-((e / c.wide) ** 2)) * free * (0.55 + 0.45 * on); v -= c.deep * w; if (w > 0.5) bare = true; } }
    heights[k] += v;
    if (d < t.half + 0.2 && surfaces[k] !== MUD && surfaces[k] !== SOFT) { const r = N1(x / 2.3 + 30, z / 2.3, 2); if (bare ? r > -0.35 : r > 0.62 - 0.5 * b) surfaces[k] = GRAVEL; }
  }
  // ---- stones: beds of them where it's bad, singles elsewhere. Each sits on a grid point, so the ground really bulges where you see it
  const taken = new Set<number>();
  for (let s = 6 + rnd() * 4; s < end - 6; s += 0.5 + rnd() * 1.1) {
    const a = rnd(), b = rnd(), c = rnd(), e = rnd(), bed = smoothstep(0.18, 0.5, N2(s / 27 + shift, 17, 2) + 0.35 * bad(s));
    if (a > (0.12 + 0.88 * bed) * (0.35 + 0.65 * bad(s)) * o.free(s)) continue;
    const q = spot(s), off = (b * 2 - 1) * (t.half + 0.5), gx = Math.round(q.x - q.tz * off), gz = Math.round(q.z + q.tx * off), i = gx - x0, j = gz - z0, key = gx * 1048576 + gz, h = 0.05 + 0.14 * c * c + 0.03 * bed;
    if ([0, 1, -1].some((v) => taken.has(key + v) || taken.has(key + v * 1048576))) continue;
    taken.add(key);
    if (i < 0 || j < 0 || i >= n || j >= n) continue;
    const k = j * n + i; if (!firm(k) || surfaces[k] === MUD) continue;
    heights[k] += h; surfaces[k] = GRAVEL; stones.push(gx, gz, 0.36 + 0.3 * e + h * 0.9, h);
  }
  return stones;
}

/** How far past its lip a hollow's banks reach, against its size. */
export const BANKS = 1.7;
/** The ground in and round a hollow, `e` = 1 at the lip: a bowl you can roll into and out of, a level rim that holds the water, then a slope back to the ground as it was. Big deep ones start sloping right from the middle. */
export function dish(h: number, e: number, lip: number, depth: number) {
  if (e < 1) return lip - depth * smoothstep(1, depth > 0.5 ? 0.08 : 0.3, e);
  return h + (lip + 0.01 - h) * (1 - smoothstep(1.1, BANKS, e));
}
/** A hollow with a level lip, so it can hold water. `along` and `wide` are half its size. Adds to `pools` (see `Mire`), or does nothing where it can't. */
export function hollow(p: Plot, pools: number[], cx: number, cz: number, dx: number, dz: number, along: number, wide: number, depth: number, ok: (k: number) => boolean) {
  const { x0, z0, n, heights, surfaces } = p, R = Math.max(along, wide) * BANKS + 1, cut: [number, number][] = []; let low = Infinity, high = -Infinity;
  if (cx - R < x0 || cz - R < z0 || cx + R > x0 + n - 1 || cz + R > z0 + n - 1) return false;
  for (let j = Math.floor(cz - z0 - R); j <= cz - z0 + R; j++) for (let i = Math.floor(cx - x0 - R); i <= cx - x0 + R; i++) {
    const px = i + x0 - cx, pz = j + z0 - cz, e = Math.hypot((px * dx + pz * dz) / along, (pz * dx - px * dz) / wide), k = j * n + i; if (e >= BANKS) continue;
    if (!ok(k)) { if (e < 1.35) return false; continue; }
    if (e > 0.75 && e < 1.3) { low = Math.min(low, heights[k]); high = Math.max(high, heights[k]); } cut.push([k, e]);
  }
  if (!(high >= low) || high - low > 0.13 * along) return false; // too steep here for level water, or too small to land on any grid point
  const lip = low + (high - low) * 0.4; // dug into the high side, banked up on the low one
  for (const [k, e] of cut) { heights[k] = dish(heights[k], e, lip, depth); if (e < 1.02) surfaces[k] = MUD; else if (e < 1.35 && surfaces[k]) surfaces[k] = SOFT; }
  pools.push(cx, cz, dx, dz, along, wide, lip, depth); return true;
}

const A = makeNoise(91), B = makeNoise(92), C = makeNoise(93);
/**
 * How a wood varies from place to place. `share`: how many of the usual trees stand here (0 in a glade, over 1 in a thicket).
 * `age`: size against the usual, small in young thickets, big in the open old groves. `brush`: 0 to 1, saplings and scrub.
 */
export function woodAt(x: number, z: number) {
  const age = A(x / 175 + 7, z / 175, 2), knot = B(x / 52, z / 52 + 11, 2), glade = smoothstep(0.16, 0.34, C(x / 84 + 40, z / 84, 2)) * (0.75 + 0.25 * smoothstep(-0.2, 0.2, knot)), thick = smoothstep(0.02, 0.38, knot - age * 0.35), old = smoothstep(0.1, 0.4, age);
  return { share: (1 - 0.97 * glade) * clamp(0.62 + 0.75 * thick - 0.34 * old * (1 - thick) + knot * 0.35, 0.1, 1.45), age: clamp(1 + 0.5 * old - 0.42 * thick * (1 - 0.5 * old), 0.45, 1.5), glade, brush: clamp(0.1 + 0.9 * thick * (1 - old * 0.6) + 0.5 * glade * (1 - glade) * 4 * 0.6, 0, 1) };
}
