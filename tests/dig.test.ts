import { Vector3, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { DIG_FINE, DIG_LAYER, DIG_TILE } from '../src/graphics/glsl';
import { Dig, type Stroke } from '../src/world/dig';
import { Terrain } from '../src/world/terrain';

interface Inside { tiles: Map<number, { i: number; j: number; h: Float32Array; mesh?: Mesh }> }
const land = () => { const t = new Terrain(128, 0.5); for (let j = 0; j < t.n; j++) for (let i = 0; i < t.n; i++) t.heights[j * t.n + i] = Math.sin(i * 0.3) * 0.4 + Math.cos(j * 0.23) * 0.3; return t; };
const stroke = (o: Partial<Stroke> = {}): Stroke => ({ x0: 0.3, z0: 0.4, x1: 0.8, z1: 0.6, half: 0.055, press: 0.06, eat: 0, max: 0.15, heap: 0.7, steep: 0.9, fresh: 1, wheel: 1, ...o });
const sum = (d: Dig) => { let up = 0, down = 0; for (let x = -3; x < 5; x += 1 / DIG_FINE) for (let z = -3; z < 5; z += 1 / DIG_FINE) { const h = d.rise(x, z); if (h > 0) up += h; else down -= h; } return { up, down }; };

describe('dug ground', () => {
  it('leaves a rut with soil heaped on both sides', () => {
    const d = new Dig(land()); d.carve(stroke({ x0: 0, z0: 1, x1: 1, z1: 1 }));
    expect(d.rise(0.5, 1)).toBeLessThan(-0.03);
    expect(Math.max(d.rise(0.5, 1.1), d.rise(0.5, 1.13), d.rise(0.5, 1.07))).toBeGreaterThan(0.004); expect(Math.max(d.rise(0.5, 0.9), d.rise(0.5, 0.87), d.rise(0.5, 0.93))).toBeGreaterThan(0.004);
    expect(d.rise(0.5, 1.6)).toBe(0); d.dispose();
  });
  it('never makes much more soil than it dug', () => {
    const d = new Dig(land()); for (let i = 0; i < 30; i++) d.carve(stroke({ eat: 0.01 }));
    const { up, down } = sum(d); expect(down).toBeGreaterThan(0); expect(up).toBeLessThan(down * 1.25); d.dispose();
  });
  it('stops at its deepest', () => {
    const d = new Dig(land()); for (let i = 0; i < 400; i++) d.carve(stroke({ x1: 0.3, z1: 0.4, eat: 0.03 }));
    expect(d.rise(0.3, 0.4)).toBeGreaterThan(-0.151); expect(d.rise(0.3, 0.4)).toBeLessThan(-0.08); d.dispose();
  });
  it('changes nothing the second time over at the same depth, once settled', () => {
    const d = new Dig(land()); for (let i = 0; i < 40; i++) d.carve(stroke()); const a = d.rise(0.55, 0.5); for (let i = 0; i < 10; i++) d.carve(stroke()); expect(Math.abs(d.rise(0.55, 0.5) - a)).toBeLessThan(0.004); d.dispose();
  });
  it('matches across the edges of tiles, and lies flat where no tile is next door', () => {
    const d = new Dig(land()), D = d as unknown as Inside; for (let k = 0; k < 60; k++) { const a = k * 0.4; d.carve(stroke({ x0: a * 0.2, z0: Math.sin(a) + 2, x1: (a + 0.4) * 0.2, z1: Math.sin(a + 0.4) + 2, eat: 0.02 })); d.drop(a * 0.2 + 0.1, Math.sin(a) + 2.1, 0.01); }
    const N = DIG_TILE * DIG_FINE, tiles = [...D.tiles.values()], by = new Map(tiles.map((q) => [`${q.i},${q.j}`, q])); expect(tiles.length).toBeGreaterThan(3);
    for (const q of tiles) for (let b = 0; b <= N; b++) { const east = by.get(`${q.i + 1},${q.j}`), at = (t: typeof q, x: number, z: number) => t.h[(z + 2) * DIG_LAYER + x + 2]; if (east) { for (const o of [-2, -1, 0, 1, 2]) expect(at(q, N + o, b)).toBeCloseTo(at(east, o, b), 6); } else expect(at(q, N, b)).toBe(0); const south = by.get(`${q.i},${q.j + 1}`); if (south) for (const o of [-2, -1, 0, 1, 2]) expect(at(q, b, N + o)).toBeCloseTo(at(south, b, o), 6); else expect(at(q, b, N)).toBe(0); }
    d.dispose();
  });
  it('is cut exactly out of the ground it replaces, and keeps to its limit on a long ride', () => {
    const t = land(), d = new Dig(t), D = d as unknown as Inside; d.carve(stroke()); d.update(new Vector3(0, 1, 0));
    const q = [...D.tiles.values()].find((e) => e.mesh)!, p = q.mesh!.geometry.attributes.position; for (let v = 0; v < 65 * 65; v += 37) expect(p.getY(v)).toBeCloseTo(d.drawn(p.getX(v), p.getZ(v)), 4);
    for (let x = 0; x < 900; x += 1.5) d.carve(stroke({ x0: x, z0: 300, x1: x + 1.5, z1: 300 })); expect(D.tiles.size).toBeLessThanOrEqual(250); expect(d.rise(890, 300)).toBeLessThan(-0.02);
    d.clear(); expect(D.tiles.size).toBe(0); expect(d.rise(890, 300)).toBe(0); d.dispose();
  });
});
