import { expect, it } from 'vitest';
import { Region } from '../src/roads/build';
import { Frame, unmercX, unmercY } from '../src/roads/geo';
import { Nodes, TILE_ZOOM, tileElements } from '../src/roads/tiles';

// ---- a tiny writer for the tile format
const int = (n: number): number[] => (n > 127 ? [(n % 128) | 128, ...int(Math.floor(n / 128))] : [n]);
const field = (f: number, b: number[]) => [...int(f * 8 + 2), ...int(b.length), ...b], num = (f: number, n: number) => [...int(f * 8), ...int(n)], utf = (s: string) => [...new TextEncoder().encode(s)], zig = (n: number) => (n < 0 ? -n * 2 - 1 : n * 2);
type F = { kind: 2 | 3; tags: Record<string, string | number>; parts: [number, number][][] };
function layer(name: string, feats: F[]) {
  const keys: string[] = [], vals: (string | number)[] = [], put = <T,>(l: T[], v: T) => { let i = l.indexOf(v); if (i < 0) i = l.push(v) - 1; return i; };
  const fs = feats.map((f) => {
    const t = Object.entries(f.tags).flatMap(([k, v]) => [...int(put(keys, k)), ...int(put(vals, v))]), g: number[] = []; let x = 0, y = 0;
    for (const p of f.parts) p.forEach(([a, b], i) => { if (i === 0) g.push(...int(9)); else if (i === 1) g.push(...int((p.length - 1) * 8 + 2)); g.push(...int(zig(a - x)), ...int(zig(b - y))); x = a; y = b; if (f.kind === 3 && i === p.length - 1) g.push(15); });
    return field(2, [...field(2, t), ...num(3, f.kind), ...field(4, g)]);
  });
  return field(3, [...num(15, 2), ...field(1, utf(name)), ...fs.flat(), ...keys.flatMap((k) => field(3, utf(k))), ...vals.flatMap((v) => field(4, typeof v === 'string' ? field(1, utf(v)) : num(6, zig(v)))), ...num(5, 4096)]);
}
const tile = (...l: number[][]) => Uint8Array.from(l.flat()), X = 8500, Y = 5800;
const road = (parts: [number, number][][], tags = {}): F => ({ kind: 2, tags: { class: 'minor', ...tags }, parts });
const ways = (b: Uint8Array, n = new Nodes(), x = X) => tileElements(b, x, Y, n).filter((e) => e.tags?.highway);
const shared = (a: number[], b: number[]) => a.filter((n) => b.includes(n)).length;

it('puts back a T junction the tile left out', () => {
  const [a, b] = ways(tile(layer('transportation', [road([[[0, 1000], [4000, 1000]]]), road([[[2000, 1001], [2000, 3000]]], { surface: 'unpaved' })])));
  expect(a.nodes).toHaveLength(3); expect(shared(a.nodes!, b.nodes!)).toBe(1);
  expect(b.tags!.surface).toBe('gravel');
});
it('joins crossroads, but not a bridge over another road', () => {
  const cross = (t: object) => ways(tile(layer('transportation', [road([[[0, 1000], [4000, 1000]]]), road([[[2000, 0], [2000, 3000]]], t)])));
  let [a, b] = cross({}); expect(shared(a.nodes!, b.nodes!)).toBe(1);
  [a, b] = cross({ brunnel: 'bridge' }); expect(shared(a.nodes!, b.nodes!)).toBe(0);
});
it('carries a road across a tile edge as one', () => {
  const n = new Nodes(), [a] = ways(tile(layer('transportation', [road([[[3000, 500], [4150, 620]]])])), n), [b] = ways(tile(layer('transportation', [road([[[-60, 608], [900, 708]]])])), n, X + 1);
  expect(a.nodes!.at(-1)).toBe(b.nodes![0]);
  expect(Math.max(...a.geometry!.map((p) => p!.lon))).toBeCloseTo(unmercX((X + 1) / 2 ** TILE_ZOOM), 6);
});
it('reads names, buildings and water, and keeps a building in one tile only', () => {
  const box = (x: number, y: number, s: number): [number, number][] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
  const b = tile(layer('transportation', [road([[[0, 1000], [4000, 1000]]])]), layer('transportation_name', [{ kind: 2, tags: { class: 'minor', name: 'Mill Lane' }, parts: [[[0, 1001], [4000, 1001]]] }]),
    layer('building', [{ kind: 3, tags: { render_height: 9 }, parts: [box(500, 500, 30), box(4085, 500, 30)] }]), layer('water', [{ kind: 3, tags: { class: 'lake' }, parts: [box(1000, 2000, 500)] }]));
  const f = new Frame({ lat: unmercY((Y + 0.5) / 2 ** TILE_ZOOM), lon: unmercX((X + 0.5) / 2 ** TILE_ZOOM) }), r = new Region(f);
  r.add(tileElements(b, X, Y, new Nodes()));
  expect(r.lines[0].way.name).toBe('Mill Lane');
  expect(r.buildings.map((q) => q.height)).toEqual([9]);
  expect(r.areas.map((a) => a.kind)).toEqual(['water']);
});
