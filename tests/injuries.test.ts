import { Quaternion, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { Ragdoll } from '../src/physics/ragdoll';
import { fnWorld } from './helpers';

/** Ways of coming off, each a bit different every time but the same from one run to the next. */
let s = 7; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647), U = (a: number, b: number) => a + R() * (b - a);
const KINDS: Record<string, () => { v: Vector3; w: Vector3; h: number; roll: number; pitch: number }> = {
  tip: () => ({ v: new Vector3(U(0, 4), 0, 0), w: new Vector3(U(1.5, 3), 0, 0), h: 0.15, roll: U(0.5, 0.9), pitch: 0 }),
  lowside: () => ({ v: new Vector3(U(8, 25), U(-0.5, 0), U(-1, 1)), w: new Vector3(U(1, 3), U(-1, 1), 0), h: -0.15, roll: U(0.8, 1.15), pitch: 0 }),
  highside: () => ({ v: new Vector3(U(10, 25), U(2, 4.5), U(0, 3)), w: new Vector3(U(-8, -3), U(-2, 2), U(-3, 1)), h: 0.3, roll: U(-0.3, 0.4), pitch: 0 }),
  bars: () => ({ v: new Vector3(U(5, 16), U(0.5, 2.5), U(-0.5, 0.5)), w: new Vector3(U(-1, 1), 0, U(-6, -2)), h: 0.4, roll: U(-0.2, 0.2), pitch: U(-0.8, -0.2) }),
  loop: () => ({ v: new Vector3(U(1, 10), U(0, 1), 0), w: new Vector3(U(-0.5, 0.5), 0, U(2, 4)), h: 0.1, roll: U(-0.2, 0.2), pitch: U(0.9, 1.3) }),
};
function crash(k: string, surf: number) {
  const c = KINDS[k](), q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), c.pitch).premultiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), c.roll)), P = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(q).add(new Vector3(0, Math.max(0, c.h + 0.1), 0));
  const d = new Ragdoll(76, { hip: P(-0.15, 0.98, 0), chest: P(0.12, 1.4, 0), right: new Vector3(0, 0, 1).applyQuaternion(q), hands: [P(0.55, 1.12, -0.36), P(0.55, 1.12, 0.36)], feet: [P(0, 0.35, -0.2), P(0, 0.35, 0.2)] }, c.v, c.w, P(0, 0.9, 0)), w = fnWorld(undefined, surf);
  for (let i = 0; i < 960 * 8 && !d.resting; i++) d.step(1 / 960, w); return d;
}
/** Share of `n` crashes where `f` is true. */
const share = (k: string, n: number, f: (l: Ragdoll['log']) => boolean, surf = 1) => { let c = 0; for (let i = 0; i < n; i++) if (f(crash(k, surf).log)) c++; return c / n; };
const neck = (l: Ragdoll['log']) => l.injuries.some((i) => i.region === 'neck' && i.level >= 3);
it('a slow tip-over leaves bruises, not a hospital bed', () => { expect(share('tip', 30, (l) => l.injuries.some((i) => i.level > 1))).toBeLessThan(0.2); expect(share('tip', 10, neck, 4)).toBe(0); }, 30000);
it('a lowside hardly ever does worse than bruises, sprains and rash', () => { expect(share('lowside', 30, (l) => l.score > 9)).toBeLessThan(0.1); expect(share('lowside', 20, neck, 4)).toBe(0); }, 30000);
it('going over the bars or highsiding breaks things, but seldom the neck', () => {
  for (const k of ['bars', 'highside']) { expect(share(k, 40, neck)).toBeLessThan(0.15); expect(share(k, 25, (l) => l.injuries.some((i) => i.level > 1))).toBeGreaterThan(0.4); expect(share(k, 25, (l) => l.verdict === 'Not survivable', 4)).toBeLessThan(0.1); }
}, 60000);
it('no two parts of the body are always hurt together: crashes differ', () => { const seen = new Set<string>(); for (let i = 0; i < 25; i++) for (const q of crash('highside', 1).log.injuries) seen.add(q.name); expect(seen.size).toBeGreaterThan(25); }, 30000);
