import type { Terrain } from '../world/terrain';
import type { Mass } from './buildings';
import type { Ground, Region } from './build';
import { seeded } from './character';
import { LAND } from './cover';
import { meets, type Box } from './osm';

/** Poles, wires, fences, stone walls, guardrails and signs along the roads. `rails`: what a bike can hit, as x0, z0, x1, z1, height. */
export interface Roadside { tall: Mass[]; small: Mass[]; rails: Float32Array }
type P3 = [number, number, number];
const WOOD: P3 = [0.2, 0.145, 0.1], GREY: P3 = [0.33, 0.31, 0.28], STEEL: P3 = [0.42, 0.44, 0.46], WHITE: P3 = [0.78, 0.77, 0.73], BLACK: P3 = [0.03, 0.03, 0.035], YELLOW: P3 = [0.8, 0.5, 0.03], RED: P3 = [0.55, 0.04, 0.03], STONE: P3 = [0.33, 0.32, 0.3];

/** Collects boxes and quads in one drawable piece. */
class Heap {
  pos: number[] = []; nor: number[] = []; col: number[] = [];
  quad(a: P3, b: P3, c: P3, d: P3, k: P3, n?: P3) {
    if (!n) { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0], l = Math.hypot(x, y, z) || 1; n = [x / l, y / l, z / l]; }
    for (const p of [a, b, c, a, c, d]) { this.pos.push(...p); this.nor.push(...n); this.col.push(...k); }
  }
  /** A straight bar from a to b, `w` across and `h` deep. */
  bar(a: P3, b: P3, w: number, h: number, k: P3) {
    const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, sx = (-dz / l) * w / 2, sz = (dx / l) * w / 2;
    const p = (q: P3, s: number, y: number): P3 => [q[0] + sx * s, q[1] + y * h / 2, q[2] + sz * s];
    this.quad(p(a, -1, 1), p(a, 1, 1), p(b, 1, 1), p(b, -1, 1), k, [0, 1, 0]);
    for (const s of [-1, 1]) this.quad(p(a, s, -1), p(b, s, -1), p(b, s, 1), p(a, s, 1), k, [(-dz / l) * s, 0, (dx / l) * s]);
  }
  /** Something standing up: `r0` half as wide at the foot, `r1` at the top. */
  post(x: number, y: number, z: number, h: number, r0: number, r1: number, k: P3, sides = 4, turn = 0.4) {
    for (let i = 0; i < sides; i++) {
      const a = turn + (i / sides) * 6.2832, b = turn + ((i + 1) / sides) * 6.2832, m = (a + b) / 2, c = (q: number, r: number, u: number): P3 => [x + Math.cos(q) * r, y + u, z + Math.sin(q) * r];
      this.quad(c(a, r0, 0), c(b, r0, 0), c(b, r1, h), c(a, r1, h), k, [Math.cos(m), 0, Math.sin(m)]);
    }
    const c = (i: number): P3 => [x + Math.cos(turn + (i / sides) * 6.2832) * r1, y + h, z + Math.sin(turn + (i / sides) * 6.2832) * r1];
    this.quad(c(0), c(1), c(2), c(3 % sides), k, [0, 1, 0]);
  }
  done(): Mass { return { pos: Float32Array.from(this.pos), nor: Float32Array.from(this.nor), col: Float32Array.from(this.col), wall: new Float32Array((this.pos.length / 3) * 4) }; }
}

const shade = (k: P3, v: number): P3 => [k[0] * v, k[1] * v, k[2] * v];

export function roadside(g: Ground, t: Terrain, region: Region, page: Box, land: (x: number, z: number) => number, wooded: (x: number, z: number) => number, taken: Uint8Array): Roadside {
  const heaps = new Map<string, Heap>(), rails: number[] = [], { lat, lon } = region.f.origin, { x0, z0, n } = g;
  const inPage = (x: number, z: number) => x >= page[0] && x < page[2] && z >= page[1] && z < page[3];
  const heap = (kind: 'tall' | 'small', x: number, z: number) => { const s = kind === 'tall' ? 512 : 256, key = `${kind},${Math.floor(x / s)},${Math.floor(z / s)}`; let h = heaps.get(key); if (!h) heaps.set(key, (h = new Heap())); return h; };
  const at = (x: number, z: number) => { const i = Math.round(x - x0), j = Math.round(z - z0); return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i; };
  /** Is this spot, `off` metres from its own road's edge, clear of other roads, water and houses? */
  const free = (x: number, z: number, off: number) => { const k = at(x, z); return k >= 0 && !taken[k] && g.gap[k] > off - 0.45 && g.surfaces[k] !== 5 && g.surfaces[k] !== 6 && !(g.level[k] > -1e9); };
  /** Old farm walls run through the woods in New England, and along the lanes in Britain and Ireland. */
  const walled = (lat > 41 && lat < 45.6 && lon > -74 && lon < -69) || (lat > 50 && lat < 59 && lon > -10.5 && lon < 2);
  const west = lon < -98 && lon > -125 && lat > 25;
  const box: Box = [page[0] - 60, page[1] - 60, page[2] + 60, page[3] + 60];

  for (const l of region.lines) {
    const w = l.way, m = l.x.length, end = l.s[m - 1];
    if (!l.done || w.bridge || !meets(l.box, box) || end < 12) continue;
    const paved = w.surface === 4, rnd = seeded(`${w.name}${w.name.startsWith('Unnamed') || w.rank < 3 ? w.id : ''}side`), r = Array.from({ length: 8 }, rnd);
    let q = 0;
    /** Where the road is, `s` metres along: x, z, direction and height. */
    const spot = (s: number) => {
      if (l.s[q] > s) q = 0;
      while (q < m - 2 && l.s[q + 1] <= s) q++;
      const f = Math.min(1, (s - l.s[q]) / (l.s[q + 1] - l.s[q] || 1)), dx = l.x[q + 1] - l.x[q], dz = l.z[q + 1] - l.z[q], L = Math.hypot(dx, dz) || 1;
      return { x: l.x[q] + dx * f, z: l.z[q] + dz * f, tx: dx / L, tz: dz / L, h: l.h[q] + (l.h[q + 1] - l.h[q]) * f };
    };
    const beside = (s: number, off: number, side: number) => { const p = spot(s), d = (w.half + off) * side; return { ...p, x: p.x - p.tz * d, z: p.z + p.tx * d }; };

    // ---- power lines: one side, with crossarms, and lamps through towns
    if (paved && w.rank <= 5 && r[0] < 0.62) {
      const side = r[1] < 0.5 ? -1 : 1, off = 2.4 + w.shoulder + r[2] * 1.6, gap = 38 + r[3] * 12, tall = 8.4 + r[4] * 1.8, arms = r[5] < 0.6 ? 1 : 2, k = r[6] < 0.7 ? shade(WOOD, 0.9 + r[7] * 0.5) : GREY;
      const wires = [-0.95, -0.35, 0.95];
      for (let s = gap / 2; s < end; s += gap) {
        const p = beside(s, off, side);
        if (!inPage(p.x, p.z) || !free(p.x, p.z, off)) continue;
        const h = heap('tall', p.x, p.z), y = t.heightAt(p.x, p.z), top = p.h + tall, nx = -p.tz, nz = p.tx;
        h.post(p.x, y - 0.4, p.z, top - y + 0.4, 0.15, 0.095, k, 6); rails.push(p.x, p.z, p.x, p.z, 6);
        for (let a = 0; a < arms; a++) { const u = top - 0.45 - a * 0.9; h.bar([p.x - nx * 1.1, u, p.z - nz * 1.1], [p.x + nx * 1.1, u, p.z + nz * 1.1], 0.1, 0.12, k); for (const o of wires) h.post(p.x + nx * o, u + 0.05, p.z + nz * o, 0.16, 0.035, 0.025, GREY); }
        if (land(p.x, p.z) === LAND.built && w.rank >= 4) { const o = -side * 2.1, u = top - 2.4; h.bar([p.x, u - 0.3, p.z], [p.x + nx * o, u, p.z + nz * o], 0.06, 0.06, STEEL); h.bar([p.x + nx * o * 0.8, u, p.z + nz * o * 0.8], [p.x + nx * o * 1.1, u, p.z + nz * o * 1.1], 0.24, 0.12, STEEL); }
        if (Math.floor(s / gap) % 5 === 2) h.post(p.x + nx * 0.32, top - 2, p.z + nz * 0.32, 0.8, 0.2, 0.2, GREY, 6); // a transformer
        if (s + gap >= end) continue;
        const e = beside(s + gap, off, side), far = at(e.x, e.z);
        if (far >= 0 && !free(e.x, e.z, off)) continue;
        for (const o of wires) for (let a = 0, last: P3 | undefined; a <= 7; a++) { // hanging wires
          const f = a / 7, ex = -e.tz, ez = e.tx, c: P3 = [p.x + nx * o + (e.x + ex * o - p.x - nx * o) * f, top - 0.24 + (e.h + tall - top) * f - 4 * 0.75 * f * (1 - f), p.z + nz * o + (e.z + ez * o - p.z - nz * o) * f];
          if (last) h.quad([last[0], last[1] - 0.014, last[2]], [c[0], c[1] - 0.014, c[2]], [c[0], c[1] + 0.014, c[2]], [last[0], last[1] + 0.014, last[2]], BLACK, [0, 1, 0]);
          last = c;
        }
      }
    }

    for (const side of [-1, 1]) {
      const own = seeded(`${w.name}${w.id}${side}`), kind = own(), off = 2.2 + w.shoulder + own() * 2.6, step = 3, colour = 0.8 + own() * 0.5;
      // ---- fences and walls, in stretches with gaps to ride through
      let run = 0, gap = own() * 90, last: { x: number; z: number; y: number } | undefined;
      for (let s = 1; w.rank <= 5 && s < end; s += step) {
        if (gap > 0) { gap -= step; last = undefined; if (gap <= 0) run = 60 + own() * 220; continue; }
        run -= step; if (run <= 0) { gap = 14 + own() * (own() < 0.4 ? 40 : 260); last = undefined; continue; }
        const p = beside(s, off, side), lnd = land(p.x, p.z), trees = wooded(p.x, p.z), farm = lnd === LAND.crops || lnd === LAND.range;
        const stone = walled && kind < 0.55 && (farm || trees > 0.3 || lnd === LAND.trees), fenced = farm && trees < 0.45 && w.rank >= 2;
        if (!inPage(p.x, p.z) && !last || !(stone || fenced) || !free(p.x, p.z, off)) { last = undefined; continue; }
        const y = t.heightAt(p.x, p.z), here = { x: p.x, z: p.z, y };
        if (inPage(p.x, p.z)) {
          const h = heap('small', p.x, p.z), v = 0.8 + own() * 0.4, j = own();
          if (stone) { // lichen-grey, uneven, tumbled here and there
            const high = 0.45 + j * 0.4, wide = 0.34 + v * 0.1;
            if (last && own() > 0.05) { const a: P3 = [last.x, last.y, last.z], b: P3 = [here.x, y, here.z]; for (let c = 0; c < 4; c++) { const f = (u: number, up: number): P3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + up, a[2] + (b[2] - a[2]) * u]; const hh = high * (0.75 + own() * 0.45); h.bar(f(c / 4, hh / 2 - 0.1), f((c + 1) / 4, hh / 2 - 0.1), wide * (0.85 + own() * 0.4), hh + 0.2, shade(STONE, (0.6 + own() * 0.7) * colour)); } rails.push(last.x, last.z, here.x, here.z, high); }
          } else {
            const white = !west && kind > 0.86, wire = west || kind < 0.75, k = shade(white ? WHITE : wire ? GREY : WOOD, white ? 1 : v * colour), high = white ? 1.35 : 1.2;
            h.post(here.x, y - 0.2, here.z, high + 0.2 + (wire ? j * 0.12 : 0), white ? 0.075 : 0.065, white ? 0.075 : 0.055, west && j < 0.6 ? shade(STEEL, 0.5) : k);
            if (last) {
              for (const u of wire ? [0.35, 0.65, 0.95, 1.15] : white ? [0.35, 0.75, 1.15] : [0.4, 0.78, 1.1]) { const a: P3 = [last.x, last.y + u, last.z], b: P3 = [here.x, y + u + (wire || white ? 0 : (own() - 0.5) * 0.14), here.z]; if (wire) h.quad([a[0], a[1] - 0.006, a[2]], [b[0], b[1] - 0.006, b[2]], [b[0], b[1] + 0.006, b[2]], [a[0], a[1] + 0.006, a[2]], shade(STEEL, 0.4), [0, 1, 0]); else h.bar(a, b, 0.045, white ? 0.14 : 0.1, k); }
              rails.push(last.x, last.z, here.x, here.z, 1.1);
            }
          }
        }
        last = here;
      }
      // ---- guardrails where the ground drops away
      let from: { x: number; z: number; y: number } | undefined, seen = 0;
      const timber = r[2] < 0.3 && w.rank < 6;
      for (let s = 2; paved && w.rank >= 4 && s < end; s += 4) {
        const p = beside(s, 0.75 + w.shoulder * 0.7, side), o = beside(s, 7.5, side), d = at(o.x, o.z), drop = d >= 0 && p.h - g.heights[d] > 1.9;
        seen = drop ? 3 : seen - 1;
        if (seen <= 0 || !inPage(p.x, p.z) || !free(p.x, p.z, 0.75 + w.shoulder * 0.7)) { from = undefined; continue; }
        const y = t.heightAt(p.x, p.z), h = heap('small', p.x, p.z);
        h.post(p.x, y - 0.2, p.z, 0.86, timber ? 0.1 : 0.06, timber ? 0.1 : 0.06, timber ? WOOD : shade(STEEL, 0.6));
        if (from) { h.bar([from.x, from.y + 0.56, from.z], [p.x, y + 0.56, p.z], timber ? 0.12 : 0.05, timber ? 0.24 : 0.3, timber ? shade(WOOD, 1.3) : STEEL); rails.push(from.x, from.z, p.x, p.z, 0.75); }
        from = { x: p.x, z: p.z, y };
      }
      // ---- signs: warnings before sharp bends, plates and reflectors along the way
      for (let s = 30; paved && w.rank >= 4 && s < end - 60; s += 25) {
        const go = side > 0 ? 1 : -1, here = spot(s), a = { ...here }, b = spot(Math.min(end, Math.max(0, s + go * 55))), bend = Math.abs(a.tx * b.tz - a.tz * b.tx), p = beside(s, 1.3 + w.shoulder, side);
        if (!inPage(p.x, p.z) || !free(p.x, p.z, 1.3 + w.shoulder)) continue;
        const back = spot(Math.min(end, Math.max(0, s - go * 25))), was = Math.abs(back.tx * a.tz - back.tz * a.tx), y = t.heightAt(p.x, p.z), h = heap('small', p.x, p.z), dice = own(), nx = -a.tz, nz = a.tx, fx = -a.tx * go, fz = -a.tz * go;
        const plate = (cx: number, cy: number, cz: number, hw: number, hh: number, k: P3, diamond = false) => { const e = (u: number, v: number): P3 => [cx + nx * u * hw + fx * 0.04, cy + v * hh, cz + nz * u * hw + fz * 0.04]; if (diamond) h.quad(e(0, -1), e(1, 0), e(0, 1), e(-1, 0), k, [fx, 0.2, fz]); else h.quad(e(-1, -1), e(1, -1), e(1, 1), e(-1, 1), k, [fx, 0.2, fz]); };
        if (bend > 0.55 && was < 0.2 && w.rank >= 4) { h.post(p.x, y - 0.2, p.z, 2.5, 0.035, 0.035, STEEL); plate(p.x, y + 2.05, p.z, 0.5, 0.5, YELLOW, true); plate(p.x + fx * 0.005, y + 2.05, p.z + fz * 0.005, 0.07, 0.24, BLACK); rails.push(p.x, p.z, p.x, p.z, 2); }
        else if (dice < 0.018) { h.post(p.x, y - 0.2, p.z, 2.3, 0.035, 0.035, STEEL); plate(p.x, y + 1.85, p.z, 0.3, 0.38, WHITE); plate(p.x + fx * 0.005, y + 1.85, p.z + fz * 0.005, 0.16, 0.12, BLACK); }
        else if (land(p.x, p.z) === LAND.built && w.rank === 4 && dice < 0.3) { h.post(p.x, y - 0.1, p.z, 1.05, 0.05, 0.05, WOOD); h.bar([p.x - fx * 0.24, y + 1.08, p.z - fz * 0.24], [p.x + fx * 0.24, y + 1.08, p.z + fz * 0.24], 0.2, 0.24, dice < 0.1 ? BLACK : dice < 0.2 ? GREY : shade(RED, 0.8)); } // a mailbox
        else if (w.rank >= 5 && r[7] < 0.5) { h.post(p.x, y - 0.1, p.z, 1.05, 0.055, 0.045, WHITE); h.post(p.x, y + 0.72, p.z, 0.14, 0.06, 0.058, s % 2 ? BLACK : shade(RED, 1.2)); }
      }
    }
  }
  const list = (k: string) => [...heaps].filter(([key, h]) => key.startsWith(k) && h.pos.length).map(([, h]) => h.done());
  return { tall: list('tall'), small: list('small'), rails: Float32Array.from(rails) };
}
