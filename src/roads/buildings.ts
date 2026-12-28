import { ShapeUtils, Vector2 } from 'three';
import type { Building } from './osm';

/** Triangles of a page's buildings. wall = metres along the wall, metres above the floor, wall height, 1 with windows / 2 small, no windows / 0 roof. */
export interface Mass { pos: Float32Array; nor: Float32Array; col: Float32Array; wall: Float32Array }
const WALLS = [[0.78, 0.76, 0.7], [0.62, 0.6, 0.55], [0.7, 0.6, 0.45], [0.42, 0.18, 0.12], [0.36, 0.42, 0.46], [0.82, 0.8, 0.78], [0.5, 0.42, 0.3]];
const ROOFS = [[0.17, 0.165, 0.17], [0.24, 0.2, 0.17], [0.27, 0.15, 0.115], [0.36, 0.37, 0.39]], TILE = [0.36, 0.13, 0.07], BARN = [0.33, 0.05, 0.035];
const PLAIN = /^(shed|garage|garages|hut|barn|warehouse|farm_auxiliary|carport|greenhouse)$/;

/** Oriented box round a footprint: centre, long axis, half length, half width. */
export function boxAround(p: [number, number][]) {
  let best = { area: Infinity, x: 0, z: 0, ux: 1, uz: 0, a: 1, b: 1 };
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length], L = Math.hypot(q[0] - p[i][0], q[1] - p[i][1]);
    if (L < 0.5) continue;
    const ux = (q[0] - p[i][0]) / L, uz = (q[1] - p[i][1]) / L;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of p) { const a = x * ux + z * uz, b = -x * uz + z * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const area = (a1 - a0) * (b1 - b0);
    if (area >= best.area) continue;
    const a = (a0 + a1) / 2, b = (b0 + b1) / 2;
    best = { area, x: a * ux - b * uz, z: a * uz + b * ux, ux, uz, a: (a1 - a0) / 2, b: (b1 - b0) / 2 };
  }
  return best.b > best.a ? { ...best, ux: -best.uz, uz: best.ux, a: best.b, b: best.a } : best;
}
const areaOf = (p: [number, number][]) => { let s = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += p[i][0] * q[1] - q[0] * p[i][1]; } return s / 2; };

export function raise(list: Building[], ground: (x: number, z: number) => number, o: { tiles: boolean }): { mass: Mass; walls: Float32Array } {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], wall: number[] = [], walls: number[] = [];
  const tri = (p: number[][], c: number[], w?: number[][], n?: number[]) => {
    if (!n) { const [a, b, d] = p, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map((x) => x / l); }
    p.forEach((q, i) => { pos.push(...q); nor.push(...n!); col.push(...c); wall.push(...(w ? w[i] : [0, 0, 0, 0])); });
  };
  for (const b of list) {
    const p = areaOf(b.pts) > 0 ? b.pts : [...b.pts].reverse(), area = Math.abs(areaOf(b.pts)); // outside is on the right of each wall
    if (p.length < 3 || area < 5) continue;
    const box = boxAround(p), hs = p.map(([x, z]) => ground(x, z)), low = Math.min(...hs), high = Math.max(...hs), floor = low + Math.min(high - low, 1.6) + 0.12, top = floor + b.height;
    let seed = Math.abs(Math.sin(box.x * 12.9898 + box.z * 78.233) * 43758.5453) % 1; const pick = (n: number) => { seed = (seed * 9301.7 + 0.2113) % 1; return Math.floor(seed * n); };
    const barn = b.kind === 'barn' || b.kind === 'farm_auxiliary', shade = 0.85 + pick(100) * 0.003, wallC = (barn && pick(3) ? BARN : WALLS[pick(b.height > 10 ? 3 : WALLS.length)]).map((v) => v * shade), roofC = barn ? ROOFS[3] : o.tiles && pick(4) ? TILE : ROOFS[pick(3)];
    const windows = PLAIN.test(b.kind) || b.height < 2.8 ? 2 : 1;
    for (let i = 0; i < p.length; i++) {
      const [ax, az] = p[i], [bx, bz] = p[(i + 1) % p.length], L = Math.hypot(bx - ax, bz - az), y = low - 0.6;
      if (L < 0.05) continue;
      const n = [(bz - az) / L, 0, -(bx - ax) / L], w = (u: number, v: number) => [u, v - floor, b.height, windows + Math.min(0.49, L / 1000)];
      tri([[ax, y, az], [ax, top, az], [bx, top, bz]], wallC, [w(0, y), w(0, top), w(L, top)], n);
      tri([[ax, y, az], [bx, top, bz], [bx, y, bz]], wallC, [w(0, y), w(L, top), w(L, y)], n);
      walls.push(ax, az, bx, bz, top - low);
    }
    const at = (a: number, q: number, y: number) => [box.x + box.ux * a - box.uz * q, y, box.z + box.uz * a + box.ux * q];
    if (area < 420 && b.height < 11 && area > box.a * box.b * 4 * 0.68) {
      // Pitched roof over the whole footprint, with eaves.
      const e = area < 30 ? 0.15 : 0.45, A = box.a + e, B = box.b + e, rise = Math.min(3.6, box.b * (o.tiles ? 0.55 : 0.75)), y = top - 0.05;
      const slope = (s: number) => { tri([at(-A, s * B, y - 0.15), at(A, s * B, y - 0.15), at(A, 0, y + rise)], roofC); tri([at(-A, s * B, y - 0.15), at(A, 0, y + rise), at(-A, 0, y + rise)], roofC); };
      slope(1); slope(-1);
      for (const s of [-1, 1]) tri([at(s * box.a, -box.b, y), at(s * box.a, box.b, y), at(s * box.a, 0, y + rise * 0.97)], wallC);
    } else {
      const ring = p.map(([x, z]) => new Vector2(x, z)), flat = roofC.map((v) => v * 1.6 + 0.05);
      for (const t of ShapeUtils.triangulateShape(ring, [])) tri(t.map((i) => [p[i][0], top, p[i][1]]), flat, undefined, [0, 1, 0]);
    }
  }
  return { mass: { pos: Float32Array.from(pos), nor: Float32Array.from(upright(nor)), col: Float32Array.from(col), wall: Float32Array.from(wall) }, walls: Float32Array.from(walls) };
}
/** Roof slopes are drawn from both sides; light them from above. */
function upright(n: number[]) { for (let i = 0; i < n.length; i += 3) if (n[i + 1] < 0) { n[i] = -n[i]; n[i + 1] = -n[i + 1]; n[i + 2] = -n[i + 2]; } return n; }
