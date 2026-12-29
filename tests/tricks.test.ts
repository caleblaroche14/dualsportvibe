import { describe, expect, it } from 'vitest';
import type { Motorcycle } from '../src/physics/motorcycle';
import { HOLD, PAY, Tricks, type Said } from '../src/tricks/tricks';

const T = 1 / 120;
/** A bike that does as it's told. */
function act() {
  const b = { crashed: '', wheels: [{ load: 900, vy: 0 }, { load: 900, vy: 0 }], speed: 10, pitchToGround: 0, pitchRate: 0, roll: 0, pos: { x: 0, z: 0 } }, t = new Tricks(), said: Said[] = [];
  return { b, t, said, go(s: number, o: Partial<typeof b> & { f?: number; r?: number; vy?: number } = {}) { const { f = 900, r = 900, vy = 0, ...rest } = o; Object.assign(b, { pitchToGround: 0, pitchRate: 0, roll: 0, crashed: '' }, rest); b.wheels[0].load = f; b.wheels[1].load = r; b.wheels[1].vy = vy; for (let k = 0; k < s * 120; k++) { b.pos.x += b.speed * T; const q = t.step(b as unknown as Motorcycle, T); if (q) said.push(q); } } };
}
describe('trick scores', () => {
  it('pay nothing for plain riding, or for a skip off a bump', () => { const a = act(); a.go(5); for (let k = 0; k < 8; k++) { a.go(0.2, { f: 0, r: 0 }); a.go(0.3); a.go(0.3, { f: 0, pitchToGround: 0.3 }); a.go(0.3); } a.go(4); expect(a.said).toEqual([]); });
  it('pay for a wheelie once you have ridden on', () => { const a = act(); a.go(3, { f: 0, pitchToGround: 0.5 }); expect(a.said).toEqual([]); a.go(HOLD + 0.3); expect(a.said).toHaveLength(1); expect(a.said[0]).toMatchObject({ kind: 'banked', best: true }); expect(a.said[0].points).toBeCloseTo(3 * 1.5 * PAY.wheelie, -1); });
  it('count a wheel brushing the ground as the same wheelie', () => { const a = act(); a.go(1, { f: 0, pitchToGround: 0.4 }); a.go(0.1); a.go(1, { f: 0, pitchToGround: 0.4 }); expect(a.t.chain).toHaveLength(1); });
  it('tell a backflip from a frontflip, and count both turns of a double', () => {
    for (const [turns, name] of [[1, 'Backflip'], [-1, 'Frontflip'], [2, 'Double backflip']] as const) { const a = act(); a.go(1.5, { f: 0, r: 0, pitchRate: (turns * 2 * Math.PI) / 1.5 }); a.go(0.1); expect(a.t.chain.map((c) => c.name)).toEqual([name, 'Big air']); }
  });
  it('multiply by how many different tricks there are, and pay less for repeats', () => {
    const a = act(); a.go(1, { f: 0, r: 0 }); a.go(1, { vy: 5 }); expect(a.t.times).toBe(2); const one = a.t.chain[0].points; a.go(1, { f: 0, r: 0 }); a.go(0.05); expect(a.t.times).toBe(2); expect(a.t.chain.at(-1)!.points).toBeLessThan(one * 0.7);
    const sum = a.t.points; a.go(HOLD + 0.2); expect(a.said).toEqual([{ kind: 'banked', points: sum * 2, best: true, count: 3 }]); expect(a.t.score).toBe(sum * 2);
  });
  it('are lost in a crash, even just after landing', () => { const a = act(); a.go(1.5, { f: 0, r: 0, pitchRate: 4.3 }); a.go(0.5); a.go(0.1, { crashed: 'Lowside' }); expect(a.said).toHaveLength(1); expect(a.said[0].kind).toBe('lost'); expect(a.t.score).toBe(0); a.go(5); expect(a.said).toHaveLength(1); });
});
