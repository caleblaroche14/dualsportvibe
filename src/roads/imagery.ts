import { landOf, type Look } from './cover';
import { decodePng } from './elevation';
import { mercX, mercY, type Frame } from './geo';

const LAND_COVER = 'https://ic.imagery1.arcgis.com/arcgis/rest/services/Sentinel2_10m_LandCover/ImageServer/exportImage';
interface Photos { zoom: number; url: (z: number, x: number, y: number) => string; sharp: boolean }
/** US aerial photos, public domain. */
const USGS: Photos = { zoom: 16, sharp: true, url: (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}` };
/** Satellite photos of everywhere, 10 m a pixel. */
const SENTINEL: Photos = { zoom: 14, sharp: false, url: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg` };
const inUsa = (lat: number, lon: number) => (lat > 24 && lat < 49.5 && lon > -125 && lon < -66) || (lat > 51 && lat < 72 && lon > -170 && lon < -129) || (lat > 18 && lat < 23 && lon > -161 && lon < -154);

const EARTH = 40075016.68;
/** Land cover in squares of BLOCK metres, fetched once each. */
const BLOCK = 4096;
export class LandCover {
  private blocks = new Map<string, Promise<(x: number, z: number) => number>>();
  constructor(private f: Frame) {}
  /** Class at every square of an m x m grid; `cell` metres apart from x0, z0. */
  async grid(x0: number, z0: number, m: number, cell: number): Promise<Uint8Array> {
    const out = new Uint8Array(m * m), b = (v: number) => Math.floor(v / BLOCK), at = new Map<string, (x: number, z: number) => number>(), end = m * cell;
    const keys: [number, number][] = [];
    for (let j = b(z0); j <= b(z0 + end); j++) for (let i = b(x0); i <= b(x0 + end); i++) keys.push([i, j]);
    await Promise.all(keys.map(async ([i, j]) => at.set(`${i},${j}`, await this.block(i, j))));
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell; out[j * m + i] = at.get(`${b(x)},${b(z)}`)!(x, z); }
    return out;
  }
  private block(i: number, j: number) {
    const key = `${i},${j}`;
    let p = this.blocks.get(key);
    if (!p) {
      p = landImage(this.f, i * BLOCK, j * BLOCK, BLOCK, 420);
      p.catch(() => this.blocks.delete(key));
      if (this.blocks.size > 40) this.blocks.delete(this.blocks.keys().next().value!);
      this.blocks.set(key, p);
    }
    return p;
  }
}
/** One square of the land cover map, as a lookup by place. */
export async function landImage(f: Frame, x0: number, z0: number, size: number, px: number) {
  const X = (x: number) => (mercX(f.lon(x)) - 0.5) * EARTH, Y = (z: number) => (0.5 - mercY(f.lat(z))) * EARTH, l = X(x0), r = X(x0 + size), t = Y(z0), b = Y(z0 + size);
  const res = await fetch(`${LAND_COVER}?bbox=${[l, b, r, t].map((v) => v.toFixed(1)).join()}&bboxSR=3857&imageSR=3857&size=${px},${px}&format=png24&interpolation=RSP_NearestNeighbor&f=image`);
  if (!res.ok) throw new Error('No land cover here');
  const img = await decodePng(new Uint8Array(await res.arrayBuffer())), kind = new Uint8Array(px * px), known = new Map<number, number>();
  for (let k = 0; k < kind.length; k++) {
    const o = k * img.channels, R = img.px[o], G = img.px[o + 1], B = img.px[o + 2], c = R * 65536 + G * 256 + B;
    let v = known.get(c); if (v === undefined) known.set(c, (v = landOf(R, G, B)));
    kind[k] = v;
  }
  const c = (v: number) => Math.max(0, Math.min(px - 1, Math.floor(v * px)));
  return (x: number, z: number) => kind[c((t - Y(z)) / (t - b)) * px + c((X(x) - l) / (r - l))];
}

/** Photo of an m x m grid of squares, averaged down to one look per square. Undefined where no photo loads. */
export async function photograph(f: Frame, x0: number, z0: number, m: number, cell: number, /** Only the colours matter, so smaller pictures will do. */ rough = false): Promise<Look | undefined> {
  const list = inUsa(f.lat(z0), f.lon(x0)) ? [USGS, SENTINEL] : [SENTINEL];
  for (const full of list) { const need = Math.ceil(Math.log2((EARTH * Math.cos((f.lat(z0) * Math.PI) / 180)) / (256 * (cell / 5)))), src = rough ? { ...full, zoom: Math.min(full.zoom, need) } : full; try { return await shoot(src, f, x0, z0, m, cell); } catch { /* try the next */ } }
}
async function shoot(src: Photos, f: Frame, x0: number, z0: number, m: number, cell: number): Promise<Look> {
  const k = 2 ** src.zoom, world = 256 * k, PX = (x: number) => mercX(f.lon(x)) * world, PY = (z: number) => mercY(f.lat(z)) * world;
  const a = Math.floor(PX(x0) / 256), b = Math.floor(PY(z0) / 256), c = Math.floor(PX(x0 + m * cell) / 256), d = Math.floor(PY(z0 + m * cell) / 256), w = (c - a + 1) * 256, h = (d - b + 1) * 256;
  const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!, jobs: Promise<void>[] = [];
  for (let ty = b; ty <= d; ty++) for (let tx = a; tx <= c; tx++) jobs.push((async () => {
    const r = await fetch(src.url(src.zoom, ((tx % k) + k) % k, ty));
    if (!r.ok) throw new Error('No photo here');
    const img = await createImageBitmap(await r.blob());
    g.drawImage(img, (tx - a) * 256, (ty - b) * 256, 256, 256); img.close();
  })());
  await Promise.all(jobs);
  const px = g.getImageData(0, 0, w, h).data;
  let blank = 0; for (let q = 0; q < px.length; q += 4 * 97) if (px[q] > 250 && px[q + 1] > 250 && px[q + 2] > 250) blank++;
  if (blank > (px.length / (4 * 97)) * 0.6) throw new Error('Blank photo');
  return looks(px, w, h, m, src.sharp, (i) => PX(x0 + i * cell) - a * 256, (j) => PY(z0 + j * cell) - b * 256);
}
/** Boil pixels down to one colour and grain per square. Exported for tests. */
export function looks(px: ArrayLike<number>, w: number, h: number, m: number, sharp: boolean, X: (i: number) => number, Y: (j: number) => number): Look {
  const rgb = new Uint8Array(m * m * 3), grain = new Uint8Array(m * m), cl = (v: number, n: number) => Math.max(0, Math.min(n - 1, v));
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const l = Math.floor(X(i)), r = Math.max(l + 1, Math.floor(X(i + 1))), t = Math.floor(Y(j)), b = Math.max(t + 1, Math.floor(Y(j + 1)));
    let R = 0, G = 0, B = 0, n = 0, s = 0, s2 = 0, q = 0;
    for (let y = t - 1; y <= b; y++) for (let x = l - 1; x <= r; x++) {
      const o = (cl(y, h) * w + cl(x, w)) * 4, L = 0.3 * px[o] + 0.59 * px[o + 1] + 0.11 * px[o + 2];
      s += L; s2 += L * L; q++;
      if (y >= t && y < b && x >= l && x < r) { R += px[o]; G += px[o + 1]; B += px[o + 2]; n++; }
    }
    const k = j * m + i;
    rgb[k * 3] = R / n; rgb[k * 3 + 1] = G / n; rgb[k * 3 + 2] = B / n; grain[k] = Math.min(255, Math.sqrt(Math.max(0, s2 / q - (s / q) ** 2)));
  }
  return { rgb, grain, sharp };
}
