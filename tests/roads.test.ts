import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Region } from '../src/roads/build';
import { decodePng, resample, type Dem } from '../src/roads/elevation';
import { Frame, mercX, mercY, unmercX, unmercY } from '../src/roads/geo';
import { surfaceOf } from '../src/roads/osm';
import { Terrain } from '../src/world/terrain';
import { rig } from './helpers';

const f = new Frame({ lat: 45, lon: 7 }), SIZE = 512;
/** Elevation patch from a function of local metres. */
function demOf(h: (x: number, z: number) => number): Dem {
  const zoom = 14, W = 256 * 2 ** zoom, w = 160, x0 = Math.floor(mercX(7) * W) - 80, y0 = Math.floor(mercY(45) * W) - 80;
  const data = new Float32Array(w * w);
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) data[j * w + i] = h(f.x(unmercX((x0 + i + 0.5) / W)), f.z(unmercY((y0 + j + 0.5) / W)));
  return { zoom, x0, y0, w, h: w, data };
}
const way = (nodes: number[], pts: [number, number][], tags: Record<string, string>) => ({ type: 'way', nodes, tags, geometry: pts.map(([x, z]) => ({ lat: f.lat(z), lon: f.lon(x) })) });
const make = (h: (x: number, z: number) => number, ways: ReturnType<typeof way>[]) => {
  const at = (x: number, z: number) => h(x, z), p = new Region(f, Math.round(h(0, 0)));
  p.add(ways as never); p.settle([-256, -256, 256, 256], at);
  const g = p.ground(-256, -256, SIZE + 1, demOf(h)), t = new Terrain(64, 1);
  t.reset(SIZE, 1, g.heights, g.surfaces);
  return { p, t };
};

it('reads every PNG filter exactly', async () => {
  const w = 5, h = 5, px = Uint8Array.from({ length: w * h * 3 }, (_, i) => (i * 73 + (i >> 2) * 31) & 255), rows: number[] = [];
  for (let y = 0; y < h; y++) {
    rows.push(y); // filter type = row number
    for (let x = 0; x < w * 3; x++) {
      const at = (yy: number, xx: number) => (yy < 0 || xx < 0 ? 0 : px[yy * w * 3 + xx]);
      const a = at(y, x - 3), b = at(y - 1, x), c = x < 3 ? 0 : at(y - 1, x - 3), e = a + b - c;
      const paeth = Math.abs(e - a) <= Math.abs(e - b) && Math.abs(e - a) <= Math.abs(e - c) ? a : Math.abs(e - b) <= Math.abs(e - c) ? b : c;
      rows.push((px[y * w * 3 + x] - [0, a, b, (a + b) >> 1, paeth][y]) & 255);
    }
  }
  const chunk = (type: string, d: Uint8Array) => { const b = Buffer.alloc(d.length + 12); b.writeUInt32BE(d.length); b.write(type, 4, 'latin1'); b.set(d, 8); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const png = Buffer.concat([Buffer.alloc(8), chunk('IHDR', head), chunk('IDAT', deflateSync(Uint8Array.from(rows))), chunk('IEND', new Uint8Array())]);
  expect([...(await decodePng(png)).px]).toEqual([...px]);
});

it('puts elevation in the right place', () => {
  const g = resample(demOf((x, z) => 100 + x * 0.1 - z * 0.05), f, 201, 1);
  expect(g[100 * 201 + 100]).toBeCloseTo(100, 1);
  expect(g[100 * 201 + 200]).toBeCloseTo(110, 1); // 100 m east
  expect(g[200 * 201 + 100]).toBeCloseTo(95, 1); // 100 m south
});

it('reads road surfaces from tags, with sensible guesses', () => {
  expect(surfaceOf({ surface: 'asphalt' }, 2)).toBe(4);
  expect(surfaceOf({ surface: 'fine_gravel' }, 4)).toBe(3);
  expect(surfaceOf({}, 5)).toBe(4);
  expect(surfaceOf({}, 2)).toBe(1);
});

describe('building roads', () => {
  const road = { highway: 'secondary', name: 'Pass Road' };
  it('keeps a road level side to side and rideable along a steep, lumpy hillside', () => {
    // 60% side slope with 6 m lumps; the road is mapped as three separate ways.
    const { p, t } = make((x, z) => 800 + z * 0.6 + 3 * Math.sin(x / 9), [
      way([1, 2], [[-250, 0], [-80, 0]], road), way([2, 3], [[-80, 0], [70, 0]], road), way([3, 4], [[70, 0], [250, 0]], road),
    ]);
    for (let x = -200; x < 200; x += 3) {
      expect(Math.abs(t.heightAt(x, 2.5) - t.heightAt(x, -2.5))).toBeLessThan(0.1);
      expect(Math.abs(t.heightAt(x + 2, 0) - t.heightAt(x - 2, 0)) / 4).toBeLessThan(0.13);
      expect(t.surfaceAt(x, 0).name).toBe('Tarmac');
    }
    expect(p.base).toBeGreaterThan(780);
    const { b, inp, run } = rig(0, t);
    b.place(-200, 0, 0);
    run(14, (_t, i, bike) => {
      i.throttle = Math.max(0, Math.min(0.6, (13 - bike.speed) * 0.25));
      i.steer = Math.max(-1, Math.min(1, -bike.pos.z * 0.25 - Math.atan2(bike.vel.z, Math.max(bike.vel.x, 1)) * 2));
    });
    expect(inp && b.crashed).toBe('');
    expect(b.pos.x).toBeGreaterThan(-80);
  });
  it('meets side roads without a step', () => {
    const { t } = make((x, z) => 500 + x * 0.1 + z * 0.35, [way([1, 2, 3], [[-250, 0], [0, 0], [250, 0]], road), way([2, 5], [[0, 0], [0, 200]], { highway: 'track' })]);
    for (let z = 0; z < 60; z += 1) expect(Math.abs(t.heightAt(0, z + 1) + t.heightAt(0, z - 1) - 2 * t.heightAt(0, z))).toBeLessThan(0.15);
    expect(t.surfaceAt(0, 60).name).toBe('Packed dirt');
  });
  it('fills lakes and leaves holes in them alone', () => {
    const ring = (r: number) => [[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]].map(([x, z]) => ({ lat: f.lat(z + 100), lon: f.lon(x) }));
    const lake = { type: 'relation', tags: { natural: 'water' }, members: [{ type: 'way', role: 'outer', geometry: ring(60) }, { type: 'way', role: 'inner', geometry: ring(20) }] };
    const { t } = make(() => 10, [way([1, 2], [[-250, -100], [250, -100]], road), lake as never]);
    expect(t.surfaceAt(40, 100).name).toBe('Water');
    expect(t.surfaceAt(0, 100).name).toBe('Grass');
  });
  it('says so when there are no roads', () => { expect(() => new Region(f).start(0, 0)).toThrow(/No roads/); });
});
