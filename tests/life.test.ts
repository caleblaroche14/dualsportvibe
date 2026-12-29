import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { mulberry } from '../src/world/demoTrack';
import { buildMountain } from '../src/world/mountain';
import { Terrain } from '../src/world/terrain';
import { Wildlife } from '../src/world/life/herds';
import { unpack } from '../src/world/life/load';
import { Planting, type Growth, type Setting } from '../src/world/life/undergrowth';

const raw = readFileSync('src/world/life/life.bin'), stock = unpack(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer), t = new Terrain();
let s: Setting, line: { x: number; z: number }[];
beforeAll(() => { const m = buildMountain(t, 5); line = m.line; s = { terrain: t, cover: m.cover, has: () => true, trees: (x, z) => m.trees.density(x, z) }; }, 60000);
const plan = () => new Planting(s, stock, (k) => stock.things[k].length);

describe('life in the wild', () => {
  it('unpacks into sound shapes', () => {
    const all = [...Object.values(stock.things).flat(), ...Object.values(stock.beasts)]; expect(all.length).toBeGreaterThan(30);
    for (const q of all) for (const g of [q.near, q.far]) { const n = g.attributes.position.count; expect(g.attributes.position.array.every(Number.isFinite)).toBe(true); expect(Math.max(...g.index!.array)).toBeLessThan(n); }
    for (const b of Object.values(stock.beasts)) { expect(b.film.image.height).toBe(b.steps * 4); expect(b.clips[3].dist / b.clips[3].time).toBeGreaterThan(b.clips[2].dist / b.clips[2].time * 1.8); }
  });
  it('grows the same things every time, only on grass, with logs well clear of the trail', () => {
    const seen = new Map<string, number>(), one: Growth[] = [], two: Growth[] = []; const a = plan(), b = plan();
    for (let i = 0; i < line.length; i += Math.floor(line.length / 25)) { const p = line[i]; a.around(p.x, p.z, 60, (g) => { one.push(g); seen.set(g.kind, (seen.get(g.kind) ?? 0) + 1); }); b.around(p.x, p.z, 60, (g) => two.push(g)); }
    console.log('> growing along the trail', Object.fromEntries(seen)); expect(one).toEqual(two); expect(seen.size).toBeGreaterThan(5);
    for (const g of one) { expect(t.surfaceIndexAt(g.x, g.z)).toBe(0); if (g.kind === 'log') { const L = 2.6; for (const k of [-L, L]) expect(t.surfaceIndexAt(g.x + Math.cos(g.turn) * k, g.z - Math.sin(g.turn) * k)).toBe(0); expect(a.solid(g.x, g.z).length).toBeGreaterThan(3); } }
    for (const p of line) for (const o of a.solid(p.x, p.z)) expect(Math.hypot(o.x - p.x, o.z - p.z)).toBeGreaterThan(2);
  }, 60000);
  it('animals settle out of sight, stay on the ground, and run from a bike', () => {
    const w = new Wildlife(s, stock, true, mulberry(4)), at = line[Math.floor(line.length * 0.3)]; let bad = 0;
    for (let i = 0; i < 60 * 60; i++) { w.update(at, undefined, 1 / 30); for (const h of w.herds) for (const a of h.all) if (![a.x, a.y, a.z, a.way, a.tilt, a.step].every(Number.isFinite) || Math.abs(a.y - t.heightAt(a.x, a.z)) > 1.2) bad++; }
    console.log('> animals', w.herds.map((h) => h.all.map((a) => a.kind).join())); expect(w.count).toBeGreaterThan(2); expect(bad).toBe(0);
    const h = w.herds[0], a = h.all[0], from = { x: a.x + 12, z: a.z, vx: -1, vz: 0 }, d = () => Math.hypot(a.x - from.x, a.z - from.z); let top = 0; for (let i = 0; i < 120; i++) { w.update(at, from, 1 / 30); top = Math.max(top, a.speed); } expect(d()).toBeGreaterThan(20); expect(top).toBeGreaterThan(2.5);
  }, 60000);
});
