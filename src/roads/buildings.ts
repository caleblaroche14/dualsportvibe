import { ShapeUtils, Vector2 } from 'three';
import type { Building } from './osm';

/** Triangles of a page's buildings. wall = metres along the wall, metres above the floor, wall height, 1 with windows / 2 small, no windows / 0 roof. */
export interface Mass { pos: Float32Array; nor: Float32Array; col: Float32Array; wall: Float32Array }
const WALLS = [[0.68, 0.7, 0.6], [0.3, 0.36, 0.3], [0.74, 0.62, 0.36], [0.24, 0.3, 0.4], [0.55, 0.36, 0.24], [0.3, 0.2, 0.13], [0.58, 0.62, 0.66], [0.46, 0.14, 0.09], [0.78, 0.76, 0.7], [0.62, 0.6, 0.55], [0.7, 0.6, 0.45], [0.42, 0.18, 0.12], [0.36, 0.42, 0.46], [0.82, 0.8, 0.78], [0.5, 0.42, 0.3]];
const BRICK = [[0.36, 0.13, 0.08], [0.42, 0.2, 0.13], [0.5, 0.42, 0.33], [0.55, 0.54, 0.5]], METAL = [[0.1, 0.2, 0.13], [0.3, 0.05, 0.04], [0.42, 0.44, 0.46], [0.09, 0.14, 0.22]];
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
    const mood = Math.abs(Math.sin(Math.floor(box.x / 260) * 3.7 + Math.floor(box.z / 260) * 9.1) * 1000) % 1; // streets were often built together, so neighbours look alike
    const barn = b.kind === 'barn' || b.kind === 'farm_auxiliary', shade = 0.85 + pick(100) * 0.003, wallC = (barn && pick(3) ? BARN : b.height > 7.5 || (mood > 0.72 && pick(4)) ? BRICK[pick(BRICK.length)] : mood < 0.3 && pick(3) ? WALLS[8 + pick(3)] : WALLS[pick(WALLS.length)]).map((v) => v * shade), roofC = barn ? ROOFS[3] : o.tiles && pick(4) ? TILE : pick(100) < 22 ? METAL[pick(4)] : ROOFS[pick(3)];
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
      const e = area < 30 ? 0.15 : 0.45, A = box.a + e, B = box.b + e, rise = Math.min(4.2, box.b * (o.tiles ? 0.55 : 0.5 + pick(100) * 0.0055)), y = top - 0.05, hip = !barn && area > 60 && pick(100) < 30 ? Math.min(box.a * 0.8, box.b) : 0;
      const slope = (s: number) => { tri([at(-A, s * B, y - 0.15), at(A, s * B, y - 0.15), at(A - hip, 0, y + rise)], roofC); tri([at(-A, s * B, y - 0.15), at(A - hip, 0, y + rise), at(-A + hip, 0, y + rise)], roofC); };
      slope(1); slope(-1);
      for (const s of [-1, 1]) if (hip) tri([at(s * A, -B, y - 0.15), at(s * A, B, y - 0.15), at(s * (A - hip), 0, y + rise)], roofC); else tri([at(s * box.a, -box.b, y), at(s * box.a, box.b, y), at(s * box.a, 0, y + rise * 0.97)], wallC);
      /** A plain upright box: middle a0, q0 along and across the house. */
      const block = (a0: number, q0: number, ha: number, hq: number, y0: number, y1: number, c: number[]) => {
        const e = [[-ha, -hq], [ha, -hq], [ha, hq], [-ha, hq]].map(([a, q]) => [a0 + a, q0 + q]);
        for (let i = 0; i < 4; i++) { const [p0, p1] = [e[i], e[(i + 1) % 4]], out = [p0[0] + p1[0] - 2 * a0, p0[1] + p1[1] - 2 * q0], L = Math.hypot(out[0], out[1]) || 1, N = [(box.ux * out[0] - box.uz * out[1]) / L, 0, (box.uz * out[0] + box.ux * out[1]) / L]; tri([at(p0[0], p0[1], y0), at(p1[0], p1[1], y0), at(p1[0], p1[1], y1)], c, undefined, N); tri([at(p0[0], p0[1], y0), at(p1[0], p1[1], y1), at(p0[0], p0[1], y1)], c, undefined, N); }
        tri([at(e[0][0], e[0][1], y1), at(e[1][0], e[1][1], y1), at(e[2][0], e[2][1], y1)], c, undefined, [0, 1, 0]); tri([at(e[0][0], e[0][1], y1), at(e[2][0], e[2][1], y1), at(e[3][0], e[3][1], y1)], c, undefined, [0, 1, 0]);
      };
      if (area > 45 && !barn && !PLAIN.test(b.kind)) {
        if (pick(100) < 62) block(box.a * (pick(2) ? 0.62 : -0.55), box.b * 0.22, 0.42, 0.34, y, y + rise + 0.75, BRICK[pick(3)]); // chimney
        if (pick(100) < 45) { // porch: a deck, posts and a lean-to roof along one long side
          const s = pick(2) ? 1 : -1, a = box.a * (0.45 + pick(50) * 0.01), q0 = s * (box.b + 0.9), py = floor + 2.35, c = [0.7, 0.69, 0.65];
          block(0, q0, a, 0.9, low - 0.4, floor + 0.05, [0.3, 0.26, 0.2]); for (let i = 0; i < 4; i++) block(-a + 0.1 + ((2 * a - 0.2) * i) / 3, s * (box.b + 1.7), 0.06, 0.06, floor, py, c);
          for (const [u, v, w2] of [[0, 1, 2], [0, 2, 3]]) { const e = [at(-a - 0.2, s * box.b, py + 0.65), at(a + 0.2, s * box.b, py + 0.65), at(a + 0.2, s * (box.b + 2), py), at(-a - 0.2, s * (box.b + 2), py)]; tri([e[u], e[v], e[w2]], roofC); }
        }
      }
      if (barn && area > 90 && pick(100) < 55) { // a silo beside it
        const r = 1.7 + pick(100) * 0.008, cx = box.a + r + 0.5, cq = box.b * 0.3, H = Math.max(8, b.height + 4), N = 12, c = pick(2) ? [0.55, 0.55, 0.52] : [0.16, 0.24, 0.36], ring = (i: number, k: number, u: number) => at(cx + Math.cos((i / N) * 6.2832) * r * k, cq + Math.sin((i / N) * 6.2832) * r * k, u);
        for (let i = 0; i < N; i++) { const m = ((i + 0.5) / N) * 6.2832, nn = [box.ux * Math.cos(m) - box.uz * Math.sin(m), 0, box.uz * Math.cos(m) + box.ux * Math.sin(m)], g0 = low - 0.5, h1 = low + H; tri([ring(i, 1, g0), ring(i + 1, 1, g0), ring(i + 1, 1, h1)], c, undefined, nn); tri([ring(i, 1, g0), ring(i + 1, 1, h1), ring(i, 1, h1)], c, undefined, nn); tri([ring(i, 1, h1), ring(i + 1, 1, h1), at(cx, cq, h1 + r * 0.8)], [0.5, 0.51, 0.52]); }
        const w0 = ring(0, 1, 0), w1 = ring(6, 1, 0); walls.push(w0[0], w0[2], w1[0], w1[2], H);
      }
    } else {
      const ring = p.map(([x, z]) => new Vector2(x, z)), flat = roofC.map((v) => v * 1.6 + 0.05);
      for (const t of ShapeUtils.triangulateShape(ring, [])) tri(t.map((i) => [p[i][0], top, p[i][1]]), flat, undefined, [0, 1, 0]);
    }
  }
  return { mass: { pos: Float32Array.from(pos), nor: Float32Array.from(upright(nor)), col: Float32Array.from(col), wall: Float32Array.from(wall) }, walls: Float32Array.from(walls) };
}
/** Roof slopes are drawn from both sides; light them from above. */
function upright(n: number[]) { for (let i = 0; i < n.length; i += 3) if (n[i + 1] < 0) { n[i] = -n[i]; n[i + 1] = -n[i + 1]; n[i + 2] = -n[i + 2]; } return n; }
