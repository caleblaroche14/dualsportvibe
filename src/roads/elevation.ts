import { Frame, mercX, mercY } from './geo';

/** Patch of elevation pixels in Web Mercator. x0,y0 = global pixel of the first sample. */
export interface Dem { zoom: number; x0: number; y0: number; w: number; h: number; data: Float32Array }

const TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium'; // open data, no key

/** Elevation tiles, fetched as needed and kept for a while. */
export class DemTiles {
  readonly zoom: number;
  private world: number;
  private tiles = new Map<string, Promise<void>>();
  private got = new Map<string, Float32Array>();
  /** `metres`: finest pixel worth having. 5-10 m is about as fine as the source data gets. */
  constructor(private f: Frame, metres = 5, private get: (url: string) => Promise<Response> = (u) => fetch(u)) {
    this.zoom = Math.max(6, Math.min(15, Math.floor(Math.log2((156543 * Math.cos((f.origin.lat * Math.PI) / 180)) / metres))));
    this.world = 256 * 2 ** this.zoom;
  }
  private px(x: number) { return mercX(this.f.lon(x)) * this.world - 0.5; }
  private py(z: number) { return mercY(this.f.lat(z)) * this.world - 0.5; }
  private load(tx: number, ty: number) {
    const key = `${tx}/${ty}`;
    let p = this.tiles.get(key);
    if (!p) {
      const k = 2 ** this.zoom;
      p = (async () => {
        const r = await this.get(`${TILES}/${this.zoom}/${((tx % k) + k) % k}/${ty}.png`);
        if (!r.ok) throw new Error('No elevation data here');
        const { width, height, channels, px } = await decodePng(new Uint8Array(await r.arrayBuffer())), data = new Float32Array(65536);
        for (let j = 0; j < Math.min(256, height); j++) for (let i = 0; i < Math.min(256, width); i++) { const s = (j * width + i) * channels; data[j * 256 + i] = px[s] * 256 + px[s + 1] + px[s + 2] / 256 - 32768; }
        this.got.set(key, data);
      })();
      p.catch(() => this.tiles.delete(key));
      this.tiles.set(key, p);
    }
    return p;
  }
  private span(x0: number, z0: number, x1: number, z1: number) { return [this.px(x0) - 2, this.py(z0) - 2, this.px(x1) + 3, this.py(z1) + 3].map((v) => Math.floor(v / 256)); }
  /** Make sure a rectangle (local metres) is there. */
  async cover(x0: number, z0: number, x1: number, z1: number) {
    const [a, b, c, d] = this.span(x0, z0, x1, z1), jobs: Promise<void>[] = [];
    for (let ty = b; ty <= d; ty++) for (let tx = a; tx <= c; tx++) jobs.push(this.load(tx, ty));
    await Promise.all(jobs);
  }
  /** Make sure every point of these lines (x, z, x, z...) is there. */
  async along(lines: Iterable<ArrayLike<number>>) {
    const jobs = new Map<string, Promise<void>>();
    for (const l of lines) for (let i = 0; i < l.length; i += 2) {
      const a = this.px(l[i]), b = this.py(l[i + 1]);
      for (const y of [-2, 3]) for (const x of [-2, 3]) { const tx = Math.floor((a + x) / 256), ty = Math.floor((b + y) / 256), k = `${tx}/${ty}`; if (!jobs.has(k)) jobs.set(k, this.load(tx, ty)); }
    }
    await Promise.all(jobs.values());
  }
  /** The loaded pixels under a rectangle. */
  patch(x0: number, z0: number, x1: number, z1: number): Dem {
    const [a, b, c, d] = this.span(x0, z0, x1, z1), w = (c - a + 1) * 256, h = (d - b + 1) * 256, data = new Float32Array(w * h);
    for (let ty = b; ty <= d; ty++) for (let tx = a; tx <= c; tx++) {
      const t = this.got.get(`${tx}/${ty}`);
      if (t) for (let j = 0; j < 256; j++) data.set(t.subarray(j * 256, j * 256 + 256), ((ty - b) * 256 + j) * w + (tx - a) * 256);
    }
    return { zoom: this.zoom, x0: a * 256, y0: b * 256, w, h, data };
  }
  private pixel(i: number, j: number) { return this.got.get(`${i >> 8}/${j >> 8}`)?.[(j & 255) * 256 + (i & 255)] ?? 0; }
  /** Height at one spot, matching what `resample` gives. */
  at = (x: number, z: number) => {
    const p = this.px(x), q = this.py(z), i = Math.floor(p), j = Math.floor(q), a = spline(p - i), b = spline(q - j);
    let s = 0;
    for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) s += a[u] * b[v] * this.pixel(i + u - 1, j + v - 1);
    return s;
  };
  /** Drop the oldest tiles. Only between jobs, so nothing vanishes in use. */
  trim(keep = 260) { for (const k of this.got.keys()) { if (this.got.size <= keep) break; this.got.delete(k); this.tiles.delete(k); } }
}
const spline = (t: number) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];

/** Resample to an n x n grid in the local frame, centred unless told where it starts. B-spline, so coarse pixels become smooth hills. */
export function resample(d: Dem, f: Frame, n: number, cell: number, x0 = -((n - 1) * cell) / 2, z0 = x0): Float32Array {
  const world = 256 * 2 ** d.zoom;
  const axis = (from: number, pos: (v: number) => number, limit: number) => {
    const idx = new Int32Array(n * 4), wt = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const p = pos(from + i * cell) - 0.5, b = Math.floor(p), w = spline(p - b);
      for (let q = 0; q < 4; q++) { idx[i * 4 + q] = Math.max(0, Math.min(limit - 1, b + q - 1)); wt[i * 4 + q] = w[q]; }
    }
    return { idx, wt };
  };
  const X = axis(x0, (x) => mercX(f.lon(x)) * world - d.x0, d.w), Y = axis(z0, (z) => mercY(f.lat(z)) * world - d.y0, d.h);
  const rows = new Float32Array(n * d.h), out = new Float32Array(n * n);
  for (let j = 0; j < d.h; j++) for (let i = 0; i < n; i++) {
    let s = 0;
    for (let q = i * 4; q < i * 4 + 4; q++) s += X.wt[q] * d.data[j * d.w + X.idx[q]];
    rows[j * n + i] = s;
  }
  for (let j = 0; j < n; j++) {
    const [a, b, c, e] = [0, 1, 2, 3].map((q) => Y.idx[j * 4 + q] * n), [wa, wb, wc, we] = [0, 1, 2, 3].map((q) => Y.wt[j * 4 + q]);
    for (let i = 0; i < n; i++) out[j * n + i] = wa * rows[a + i] + wb * rows[b + i] + wc * rows[c + i] + we * rows[e + i];
  }
  return out;
}

/**
 * Minimal PNG reader (8-bit RGB/RGBA, not interlaced). Heights are packed in the
 * exact pixel values, and reading them back through a canvas is not exact in
 * browsers that colour-manage or add anti-fingerprinting noise.
 */
export async function decodePng(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let width = 0, height = 0, channels = 0;
  const idat: Uint8Array[] = [];
  for (let p = 8; p < b.length;) {
    const len = v.getUint32(p), type = String.fromCharCode(...b.subarray(p + 4, p + 8)), at = p + 8;
    if (type === 'IHDR') {
      width = v.getUint32(at); height = v.getUint32(at + 4);
      channels = b[at + 9] === 2 ? 3 : b[at + 9] === 6 ? 4 : 0;
      if (b[at + 8] !== 8 || !channels || b[at + 12]) throw new Error('Unsupported elevation image');
    } else if (type === 'IDAT') idat.push(b.subarray(at, at + len));
    p = at + len + 4;
  }
  const stream = new Blob(idat as BlobPart[]).stream().pipeThrough(new DecompressionStream('deflate'));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer());
  const stride = width * channels, px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], src = y * (stride + 1) + 1, o = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? px[o + x - channels] : 0, up = y ? px[o + x - stride] : 0, ul = y && x >= channels ? px[o + x - stride - channels] : 0;
      let add = 0;
      if (filter === 1) add = left; else if (filter === 2) add = up; else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const e = left + up - ul, da = Math.abs(e - left), db = Math.abs(e - up), dc = Math.abs(e - ul);
        add = da <= db && da <= dc ? left : db <= dc ? up : ul;
      }
      px[o + x] = raw[src + x] + add;
    }
  }
  return { width, height, channels, px };
}
