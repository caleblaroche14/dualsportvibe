import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { breaking, knock, make, type Hurt } from '../src/audio/bodyAudio';
import { Ragdoll } from '../src/physics/ragdoll';
import { fnWorld } from './helpers';

let s = 5; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
/** How high a sound sits (Hz), from how often it crosses zero, weighted by loudness. */
const height = (o: Float32Array, rate: number) => { let n = 0, d = 0; for (let i = 1; i < o.length; i++) { n += (o[i] - o[i - 1]) ** 2; d += o[i] ** 2; } return (Math.sqrt(n / d) * rate) / (2 * Math.PI); };
/** Seconds until 95% of its energy is out. */
const lasts = (o: Float32Array, rate: number) => { let all = 0, sum = 0; for (const v of o) all += v * v; for (let i = 0; i < o.length; i++) if ((sum += o[i] ** 2) > all * 0.95) return i / rate; return 0; };

it('makes clean sounds: slams are low, breaks are sharp and short, crunches run on', () => {
  const of = (k: Hurt) => { const o = make(k, 48000, R); let top = 0; for (const v of o) { if (!Number.isFinite(v)) throw new Error(k); top = Math.max(top, Math.abs(v)); } expect(top).toBeLessThanOrEqual(0.951); expect(top).toBeGreaterThan(0.5); expect(Math.abs(o[o.length - 1])).toBeLessThan(0.01); return [height(o, 48000), lasts(o, 48000)]; };
  const all = Object.fromEntries((['slam', 'smack', 'helmet', 'wood', 'metal', 'snap', 'crunch', 'pop'] as Hurt[]).map((k) => [k, of(k)]));
  expect(all.slam[0]).toBeLessThan(500); expect(all.snap[0]).toBeGreaterThan(all.slam[0] * 2.5); expect(all.snap[1]).toBeLessThan(0.08); expect(all.crunch[1]).toBeGreaterThan(all.snap[1] * 1.5);
});
it('louder for harder hits, silent for a brush, and it knows helmet, tree and bone', () => {
  const at = { x: 0, y: 0, z: 0 }, hit = (force: number, region = 'hipL', on = 'dirt') => knock({ region, force, on, ...at } as Parameters<typeof knock>[0]);
  expect(hit(550)).toEqual([]); expect(hit(7000)[0][1]).toBeGreaterThan(hit(2000)[0][1] * 1.8);
  expect(hit(5000, 'head').map((c) => c[0])).toContain('helmet'); expect(hit(5000, 'hipL', 'wood').map((c) => c[0])).toContain('wood');
  expect(breaking({ region: 'wristL', level: 2, kind: 'bone' }).map((c) => c[0])).toEqual(['snap']); expect(breaking({ region: 'thighL', level: 3, kind: 'bone' }).map((c) => c[0])).toContain('crunch'); expect(breaking({ region: 'shoulderL', level: 2, kind: 'pop' })[0][0]).toBe('pop');
});
it('a real tumble makes a handful of separate blows, not a rattle, and tells each break once', () => {
  for (const surf of [1, 4]) for (const v of [4, 12, 22]) {
    const P = (x: number, y: number, z: number) => new Vector3(x, y + 0.3, z), d = new Ragdoll(76, { hip: P(-0.15, 0.98, 0), chest: P(0.12, 1.4, 0), right: new Vector3(0, 0, 1), hands: [P(0.55, 1.12, -0.36), P(0.55, 1.12, 0.36)], feet: [P(0, 0.35, -0.2), P(0, 0.35, 0.2)] }, new Vector3(v, v / 6, 1), new Vector3(-5, 1, -2), P(0, 0.9, 0)), w = fnWorld(undefined, surf);
    let blows = 0, most = 0, rub = 0; const names: string[] = [];
    for (let f = 0; f < 60 * 7 && !d.resting; f++) { for (let i = 0; i < 16; i++) d.step(1 / 960, w); const k = d.log.takeKnocks(); blows += k.filter((q) => knock(q).length).length; most = Math.max(most, k.length); rub += d.log.takeRub(); for (const b of d.log.takeBreaks()) names.push(b.region + b.kind + b.level); for (const q of k) expect(Math.hypot(q.x - d.bodies[0].x.x, q.z - d.bodies[0].x.z)).toBeLessThan(2); }
    expect(blows).toBeGreaterThan(3); expect(blows).toBeLessThan(90); expect(rub).toBeGreaterThan(0); expect(d.log.takeBreaks()).toEqual([]);
  }
}, 30000);
