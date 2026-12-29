import { describe, expect, it } from 'vitest';
import { Motorcycle } from '../src/physics/motorcycle';
import { waterDrag } from '../src/physics/mud';
import { neutralInput } from '../src/physics/rider';
import { BIKES } from '../src/physics/specs';
import { SURFACES, type World } from '../src/physics/world';
import { markLegal } from '../src/roads/classes';
import { Region } from '../src/roads/build';
import { Frame, mercX, mercY, unmercX, unmercY } from '../src/roads/geo';
import { E, Nodes, TILE_ZOOM } from '../src/roads/tiles';
import { BlendBike } from '../src/v3/bike';
import { Mire, POOL, poolLevel } from '../src/world/mire';
import { puddleV2 } from '../src/world/puddles';
import { fnWorld } from './helpers';

const RIDES = { v3: BlendBike };
/** Firm dirt with a stretch of `kind` from 20 m on. */
function bog(kind: number, wet: number, long = 14) { const m = new Mire(), w: World = { ...fnWorld(), surfaceAt: (x) => SURFACES[x > 20 && x < 20 + long ? kind : 1], mire: m }; m.wet = wet; return { w, m }; }
function cross(Kind: typeof Motorcycle, bike: number, w: World, v: number, gas = 0.5, seconds = 9, to = 40) {
  const b = new Kind(BIKES[bike], w); b.place(8, 0, 0); b.assists.autoShift = true; b.assists.balance = true;
  b.vel.set(v, 0, 0); b.rider.vel.set(v, 0, 0); b.wheels.forEach((q) => (q.omega = v / q.spec.radius)); b.drive.gear = v > 9 ? 2 : 1; b.drive.omega = b.wheels[1].omega * b.drive.ratio(b.drive.gear);
  const i = neutralInput(); i.throttle = gas; let sink = 0, spin = 0, slow = 99, t = 0;
  for (; t < seconds && b.pos.x < to && !b.crashed; t += 1 / 120) { b.step(1 / 120, i); for (const q of b.wheels) sink = Math.max(sink, q.sink); if (b.pos.x > 20) { spin = Math.max(spin, b.wheels[1].omega * b.wheels[1].spec.radius - b.forwardSpeed); slow = Math.min(slow, b.forwardSpeed); } }
  return { b, t, sink, spin, slow, x: b.pos.x };
}
describe('mud', () => {
  it.each(Object.keys(RIDES) as (keyof typeof RIDES)[])('%s: a wheel sinks in, spins and bogs down, but momentum and gas get you through', (k) => {
    for (const bike of [0, 1]) {
      const hard = cross(RIDES[k] as typeof Motorcycle, bike, bog(1, 1).w, 7), wet = cross(RIDES[k] as typeof Motorcycle, bike, bog(7, 1).w, 7), dry = cross(RIDES[k] as typeof Motorcycle, bike, bog(7, 0).w, 7);
      console.log(k, bike, 'firm', hard.t.toFixed(2), 'dry', dry.t.toFixed(2), dry.sink.toFixed(3), 'wet', wet.t.toFixed(2), 'sink', wet.sink.toFixed(3), 'spin', wet.spin.toFixed(1), 'slowest', wet.slow.toFixed(1), 'x', wet.x.toFixed(1), wet.b.crashed);
      expect(hard.sink).toBe(0); expect(wet.sink).toBeGreaterThan(0.07); expect(wet.sink).toBeGreaterThan(dry.sink); expect(wet.t).toBeGreaterThan(hard.t * 1.12);
      expect(wet.b.crashed).toBeFalsy(); expect(wet.x).toBeGreaterThanOrEqual(40);
    }
  });
  it('a dead stop in the deepest mud can still be ridden out of', () => { const { w } = bog(7, 1, 40), r = cross(BlendBike, 0, { ...w, surfaceAt: () => SURFACES[7] }, 0.3, 0.6, 12, 20); console.log('standing start', r.t.toFixed(1), r.x.toFixed(1), r.sink.toFixed(2), r.spin, r.b.forwardSpeed.toFixed(1), r.b.wheels[1].omega.toFixed(1), r.b.lean.toFixed(2)); expect(r.x).toBeGreaterThan(14); });
  it('wheels churn it, and churned mud is deeper', () => {
    const { w, m } = bog(7, 1), a = cross(BlendBike, 0, w, 7); expect(m.churnAt(27, 0)).toBeGreaterThan(0.02);
    for (let x = 20; x < 34; x += 0.4) for (const z of [-0.4, 0, 0.4]) m.churn(x, z, 1);
    expect(cross(BlendBike, 0, w, 7).sink).toBeGreaterThan(a.sink * 1.05);
  });
  it('firm ground is untouched by rain: the bike does exactly what it always did', () => {
    const a = cross(BlendBike, 0, fnWorld(), 7), b = cross(BlendBike, 0, bog(1, 1).w, 7); expect(b.b.pos.x).toBe(a.b.pos.x); expect(b.b.vel.x).toBe(a.b.vel.x);
  });
  it('puddles swell with rain, drag at the wheels, and leave with their page', () => {
    const m = new Mire(); m.add('0,0', new Float32Array([5, 5, 1, 0, 6, 2, 10, 0.4])); const low = m.waterAt(5, 5); m.fill = 1; const full = m.waterAt(5, 5);
    expect(low).toBeGreaterThan(9.6); expect(full - low).toBeGreaterThan(0.3); expect(full).toBeLessThan(10); expect(m.waterAt(5, 8)).toBe(-Infinity); expect(m.waterAt(10, 5)).toBe(full);
    const w = fnWorld(() => 9.62); w.mire = m; m.clear(); expect(m.waterAt(5, 5)).toBe(-Infinity);
    const dry = cross(BlendBike, 0, w, 12, 0.2, 3, 60); m.add('a', new Float32Array([26, 0, 1, 0, 8, 2, 10, 0.4])); const wet = cross(BlendBike, 0, w, 12, 0.2, 3, 60);
    expect(wet.x).toBeLessThan(dry.x - 2); expect(wet.b.crashed).toBeFalsy(); m.remove('a'); expect(m.waterAt(26, 0)).toBe(-Infinity);
  });
  it('deep water drags hard, harder with depth and with speed, and stays wet in dry weather', () => {
    const pond = (deep: number) => { const m = new Mire(), at = (x: number) => -deep * Math.min(1, Math.max(0, Math.min(x - 18, 38 - x)) / 4), w: World = { ...fnWorld((x) => at(x)), mire: m }; if (deep) m.add('a', new Float32Array([28, 0, 1, 0, 10, 8, 0.02, deep + 0.02])); m.fill = 1; return w; };
    const go = (deep: number, v: number) => { const r = cross(BlendBike, 0, pond(deep), v, 0.5, 9, 40); console.log(`water ${deep} m at ${v} m/s: slowest ${r.slow.toFixed(1)}, ${r.t.toFixed(2)} s, out at ${r.x.toFixed(0)} m ${r.b.crashed}`); return r; };
    const none = go(0, 9), shallow = go(0.15, 9), deep = go(0.6, 9), slow = go(0.6, 4); go(0.6, 15);
    expect(shallow.slow).toBeLessThan(none.slow - 0.4); expect(deep.slow).toBeLessThan(shallow.slow - 1.5); expect(slow.b.crashed).toBeFalsy(); expect(slow.x).toBeGreaterThanOrEqual(40);
    expect(waterDrag(0.3, 10, 0.1) / waterDrag(0.3, 5, 0.1)).toBeCloseTo(4, 5); expect(poolLevel(0, 0.7, 0)).toBeGreaterThan(-0.2); expect(poolLevel(0, 0.4, 0)).toBeLessThan(-0.3);
  });
  it('the puddle shader still finds its places in the water shader', () => { expect(puddleV2().fragmentShader).toContain('wake(w.xz)'); });
});

// ---- a made-up tile in Vermont
const TX = 4892, TY = 5929, K = 2 ** TILE_ZOOM, at = (x: number, y: number) => ({ lon: unmercX((TX + x / E) / K), lat: unmercY((TY + y / E) / K) }), ll = (x: number, y: number): [number, number] => [at(x, y).lon, at(x, y).lat];
const road = (id: number, pts: [number, number][], highway: string, nodes: Nodes) => ({ type: 'way', id, tags: { highway }, geometry: pts.map(([x, y]) => at(x, y)), nodes: pts.map(([x, y]) => nodes.id(TX * E + x, TY * E + y)) });
describe('state road classes', () => {
  it('cuts a road where its class changes, adds what the map lacks, and ties it on', () => {
    const nodes = new Nodes(), main = road(1, [[200, 1000], [1000, 1000], [2000, 1000], [3000, 1000]], 'unclassified', nodes), out = markLegal([main], [
      { cls: 'Class 4', name: 'Bog Road', surface: 'dirt', lines: [[ll(1000, 1008), ll(3000, 1008)]] }, { cls: 'Legal trail', name: 'LT 9', surface: 'dirt', lines: [[ll(2500, 1010), ll(2500, 2600)]] }], TX, TY, nodes);
    expect(out.map((e) => e.tags!.legal)).toEqual([undefined, 'Class 4', 'Legal trail']); expect(out[1].tags!.name).toBe('Bog Road');
    expect(out[0].nodes!.at(-1)).toBe(out[1].nodes![0]); expect(out[1].nodes).toContain(out[2].nodes![0]);
    expect(markLegal([main], [], TX, TY, nodes)).toEqual([main]);
  });
  it('a trail is mostly firm, soft in patches, and its puddles can hold water, whichever square is built', () => {
    const f = new Frame(at(2048, 2048)), h = (x: number, z: number) => Math.sin(x / 40) * 1.6 + Math.sin(z / 90) * 2, nodes = new Nodes(), zoom = 14, W = 256 * 2 ** zoom, o = f.origin, w = 190, x0 = Math.floor(mercX(o.lon) * W) - 95, y0 = Math.floor(mercY(o.lat) * W) - 95, data = new Float32Array(w * w);
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) data[j * w + i] = h(f.x(unmercX((x0 + i + 0.5) / W)), f.z(unmercY((y0 + j + 0.5) / W)));
    const R = new Region(f, 0), t = road(5, [[1500, 2048], [2600, 2060]], 'track', nodes); R.add([{ ...t, tags: { ...t.tags, legal: 'Legal trail', ground: 'dirt' } }] as never); R.settle([-400, -400, 400, 400], h);
    const dem = { zoom, x0, y0, w, h: w, data }, cover = { m: 129, land: new Uint8Array(129 * 129).fill(2), water: new Uint8Array(129 * 129), dirt: new Uint8Array(129 * 129), hard: new Uint8Array(129 * 129) } as never;
    const a = R.ground(-256, -256, 513, dem, cover), n = [0, 0, 0]; for (const s of a.surfaces) { if (s === 1) n[0]++; if (s === 8) n[1]++; if (s === 7) n[2]++; }
    console.log('firm, soft, mud', n, 'pools', a.pools.length / POOL);
    expect(n[0]).toBeGreaterThan((n[1] + n[2]) * 1.5); expect(n[1] + n[2]).toBeGreaterThan(n[0] * 0.05); expect(a.pools.length).toBeGreaterThan(0);
    const H = (x: number, z: number) => a.heights[Math.round(z + 256) * 513 + Math.round(x + 256)];
    for (let q = 0; q < a.pools.length; q += POOL) { const [x, z, dx, dz, hl, wide, lip, deep] = a.pools.subarray(q, q + POOL); expect(H(x, z)).toBeLessThan(lip - deep * 0.75); for (let r = 0; r < 6.28; r += 0.3) { const u = Math.cos(r) * hl * 1.12, v = Math.sin(r) * wide * 1.12; expect(H(x + u * dx - v * dz, z + u * dz + v * dx)).toBeGreaterThan(lip - 0.14); } }
    const b = R.ground(-128, -256, 385, dem, { ...(cover as object), m: 97, land: new Uint8Array(97 * 97).fill(2) } as never); let off = 0; for (let j = 100; j < 385; j++) for (let i = 20; i < 360; i++) if (a.surfaces[j * 513 + i + 128] !== b.surfaces[j * 385 + i]) off++; expect(off).toBe(0);
  });
});
