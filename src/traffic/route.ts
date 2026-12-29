/** The line cars follow. `s` is metres along it, sideways is + to the right of travel. */
export interface Spot { x: number; z: number; tx: number; tz: number }
export interface Fix { s: number; lat: number; tx: number; tz: number }
export interface Route {
  /** Metres round, or Infinity for one that never comes back. */
  readonly length: number;
  /** From the lane being driven to the middle of the oncoming one. */
  readonly across: number;
  at(s: number, out: Spot): Spot;
  /** Fastest a careful driver goes here (m/s), slowing in time for what's ahead. */
  limit(s: number): number;
  /** Where a place is along the route. A road there and back passes each place twice, so there can be two answers. */
  find(x: number, z: number): Fix[];
}

/** One lane of the endless road. `way` 1 drives toward +x, -1 the other way. */
export class Straight implements Route {
  readonly length = Infinity;
  constructor(private way: 1 | -1, private half: number) {}
  get across() { return this.half; }
  at(s: number, o: Spot) { o.x = s * this.way; o.z = (this.half / 2) * this.way; o.tx = this.way; o.tz = 0; return o; }
  limit() { return Infinity; }
  find(x: number, z: number) { const lat = z * this.way - this.half / 2; return Math.abs(lat) < 14 ? [{ s: x * this.way, lat, tx: this.way, tz: 0 }] : []; }
}

const TURN = 4.4, RAMP = 26, INSET = 7;
/** A road with two ends, driven up one side and back down the other, with room to turn round at each end. */
export class ThereAndBack implements Route {
  readonly length: number; readonly across: number;
  private n: number; private p: Float32Array; private t: Float32Array; private max: Float32Array;
  constructor(line: ArrayLike<number>, half: number) {
    this.across = half;
    const m = line.length / 2, at = [0], raw: number[] = [];
    for (let i = 1; i < m; i++) at.push(at[i - 1] + Math.hypot(line[i * 2] - line[i * 2 - 2], line[i * 2 + 1] - line[i * 2 - 1]));
    const L = at[m - 1], spot = (s: number): [number, number] => { let k = 1; while (k < m - 1 && at[k] < s) k++; const u = (s - at[k - 1]) / (at[k] - at[k - 1]); return [line[k * 2 - 2] + (line[k * 2] - line[k * 2 - 2]) * u, line[k * 2 - 1] + (line[k * 2 + 1] - line[k * 2 - 1]) * u]; };
    const frame = (s: number) => { const [x, z] = spot(s), a = spot(Math.max(0, s - 2)), b = spot(Math.min(L, s + 2)), l = Math.hypot(b[0] - a[0], b[1] - a[1]); return { x, z, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l }; };
    const wide = (s: number) => { const e = Math.min(s, L - s) - INSET, u = 1 - Math.min(1, Math.max(0, e / RAMP)); return half / 2 + (TURN - half / 2) * u * u * (3 - 2 * u); };
    const bend = (s: number, way: number) => { const f = frame(s); for (let i = 1; i < 14; i++) { const a = (i / 14) * Math.PI, r = TURN * Math.cos(a) * way, q = TURN * Math.sin(a) * way; raw.push(f.x - f.tz * r + f.tx * q, f.z + f.tx * r + f.tz * q); } };
    for (let s = INSET; s <= L - INSET; s += 2) { const f = frame(s), r = wide(s); raw.push(f.x - f.tz * r, f.z + f.tx * r); }
    bend(L - INSET, 1);
    for (let s = L - INSET; s >= INSET; s -= 2) { const f = frame(s), r = wide(s); raw.push(f.x + f.tz * r, f.z - f.tx * r); }
    bend(INSET, -1);
    // Even steps of about a metre, so looking a place up is just an index.
    const k = raw.length / 2, d = [0]; for (let i = 1; i <= k; i++) d.push(d[i - 1] + Math.hypot(raw[(i % k) * 2] - raw[i * 2 - 2], raw[(i % k) * 2 + 1] - raw[i * 2 - 1]));
    const n = this.n = Math.round(d[k]); this.length = n; this.p = new Float32Array(n * 2); this.t = new Float32Array(n * 2); this.max = new Float32Array(n);
    for (let i = 0, q = 0; i < n; i++) { const s = (i / n) * d[k]; while (d[q + 1] < s) q++; const u = (s - d[q]) / (d[q + 1] - d[q] || 1), j = (q + 1) % k; this.p[i * 2] = raw[q * 2] + (raw[j * 2] - raw[q * 2]) * u; this.p[i * 2 + 1] = raw[q * 2 + 1] + (raw[j * 2 + 1] - raw[q * 2 + 1]) * u; }
    const w = (i: number) => ((i % n) + n) % n, p = this.p, t = this.t;
    for (let i = 0; i < n; i++) { const a = w(i - 1), b = w(i + 1), l = Math.hypot(p[b * 2] - p[a * 2], p[b * 2 + 1] - p[a * 2 + 1]) || 1; t[i * 2] = (p[b * 2] - p[a * 2]) / l; t[i * 2 + 1] = (p[b * 2 + 1] - p[a * 2 + 1]) / l; }
    for (let i = 0; i < n; i++) { const a = w(i - 3), b = w(i + 3), turn = Math.abs(Math.atan2(t[a * 2] * t[b * 2 + 1] - t[a * 2 + 1] * t[b * 2], t[a * 2] * t[b * 2] + t[a * 2 + 1] * t[b * 2 + 1])) / 6; this.max[i] = Math.sqrt(2.4 / Math.max(turn, 1e-4)); }
    for (let i = 2 * n; i-- > 0;) this.max[w(i)] = Math.min(this.max[w(i)], Math.sqrt(this.max[w(i + 1)] ** 2 + 2 * 1.7)); // braking distance
  }
  at(s: number, o: Spot) {
    const n = this.n, q = ((s % n) + n) % n, i = Math.floor(q) % n, j = (i + 1) % n, u = q - Math.floor(q), { p, t } = this;
    o.x = p[i * 2] + (p[j * 2] - p[i * 2]) * u; o.z = p[i * 2 + 1] + (p[j * 2 + 1] - p[i * 2 + 1]) * u;
    const x = t[i * 2] + (t[j * 2] - t[i * 2]) * u, z = t[i * 2 + 1] + (t[j * 2 + 1] - t[i * 2 + 1]) * u, l = Math.hypot(x, z) || 1;
    o.tx = x / l; o.tz = z / l; return o;
  }
  limit(s: number) { const n = this.n; return this.max[Math.floor(((s % n) + n) % n) % n]; }
  find(x: number, z: number) {
    const { n, p, t } = this, out: Fix[] = [];
    for (const [a, b] of [[0, n >> 1], [n >> 1, n]]) {
      let best = 256, k = -1; for (let i = a; i < b; i++) { const dx = p[i * 2] - x, dz = p[i * 2 + 1] - z, d = dx * dx + dz * dz; if (d < best) { best = d; k = i; } }
      if (k < 0) continue;
      const dx = x - p[k * 2], dz = z - p[k * 2 + 1], tx = t[k * 2], tz = t[k * 2 + 1];
      out.push({ s: k + dx * tx + dz * tz, lat: dz * tx - dx * tz, tx, tz });
    }
    return out;
  }
}
