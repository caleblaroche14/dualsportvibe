import { describe, expect, it } from 'vitest';
import { readWhere } from '../src/net/group';
import { buildHill, FOOT } from '../src/world/hillclimb';
import { clean, courseOf, decode, designOf, dry, encode, LIMITS, planOf, section, starter } from '../src/world/hillDesign';
import { Terrain } from '../src/world/terrain';

const t = new Terrain(), d2 = new Terrain(), hill = (sections: Parameters<typeof section>[0][], more = {}) => clean({ name: 'Test', seed: 5, theme: 'pine', sections: sections.map((s) => section(s)), ...more });
describe('hills you build', () => {
  it('survive being turned into a code and back, and nonsense is refused', () => {
    for (const d of [starter(), designOf(1), designOf(901234), hill([{ kind: 'tilt', side: -1, turn: -9, jump: 1.3, grade: -0.2 }], { name: 'Ünï~co_de.é', easy: -1 })]) { const b = decode(encode(d))!; expect({ ...b, id: '' }).toEqual({ ...d, id: '' }); expect(encode(d).length).toBeLessThan(1500); }
    for (const bad of ['', 'hill1~x', 'hill1~a~pine~1~0~zz', 'hill1~%E0%A4%A~pine~1~0~1', null, 7, 'x'.repeat(5000)]) expect(decode(bad)).toBeUndefined();
    const wild = clean({ sections: Array.from({ length: 90 }, () => ({ len: 1e9, grade: NaN, turn: 1e9, half: -4, kind: 'x' })) }); expect(planOf(wild).long).toBeLessThanOrEqual(LIMITS.long); expect(Math.abs(planOf(wild).middle(2000))).toBeLessThanOrEqual(LIMITS.aside);
  });
  it('can be shared with a ride', () => { const code = encode(starter()); expect(readWhere({ kind: 'hill', code })).toEqual({ kind: 'hill', code }); expect(readWhere({ kind: 'hill', code: 'rubbish' })).toBeUndefined(); expect(JSON.stringify({ t: 'where', where: { kind: 'hill', code: encode(designOf(901234)) } }).length).toBeLessThan(2000); });
  it('get a fresh leaderboard when their shape changes, but not their name', () => { const a = starter(), b = clean({ ...a, name: 'Other' }), c = clean({ ...a, sections: a.sections.map((s, i) => (i ? s : { ...s, grade: s.grade + 0.01 })) }); expect(courseOf(b)).toBe(courseOf(a)); expect(courseOf(c)).not.toBe(courseOf(a)); });
  it('put every feature where its section is', () => {
    const d = hill([{ len: 40, grade: 0.1 }, { len: 40, grade: 0.3, kind: 'spine', half: 1, bad: 0.6 }, { len: 30, grade: 0.02, half: 5, creek: true }, { len: 40, grade: 0.3, kind: 'tilt', bad: 1, side: 1 }, { len: 40, grade: 0.2, ground: 2, rocks: 1, jump: 2 }, { len: 30, grade: 0.02, half: 5, mud: true, stop: true }, { len: 40, grade: 0.3, boulders: 1 }]), p = planOf(d), m = buildHill(t, p), at = (u: number, s = 0) => t.heightAt(p.middle(u) + s, FOOT - u);
    for (const s of [-5, 5]) expect(at(60) - at(60, s)).toBeGreaterThan(1.5);
    expect(t.surfaceAt(p.middle(p.fords[0]), FOOT - p.fords[0]).name).toBe('Stream'); expect(at(130, 2.5) - at(130, -2.5)).toBeGreaterThan(0.8);
    let gravel = 0; for (let u = 155; u < 185; u++) if (t.surfaceAt(p.middle(u), FOOT - u).name === 'Gravel') gravel++; expect(gravel).toBeGreaterThan(24);
    expect(p.climb(178) - p.climb(181)).toBeGreaterThan(1); expect(t.surfaceAt(p.middle(205), FOOT - 205).name).toBe('Mud'); expect(p.boulders!.length).toBeGreaterThan(2); expect(m.hill.course.gates).toHaveLength(3); expect(m.hill.stones.length / 4).toBeGreaterThan(20);
  });
  it('hold water only where it would stay', () => { const d = hill([{ len: 50, creek: true, grade: 0.4 }, { len: 50, creek: true, grade: 0.05 }, { len: 12, creek: true, grade: 0.05 }]); expect(dry(d, 0)).not.toBe(''); expect(dry(d, 1)).toBe(''); expect(dry(d, 2)).not.toBe(''); expect(planOf(d).fords).toHaveLength(1); });
  it('look the same while being built as when they are ridden', () => {
    for (const d of [starter(), designOf(7)]) { const p = planOf(d); buildHill(t, p); for (const how of ['live', 'still', 'live'] as const) { buildHill(d2, p, how); let off = 0, wrong = 0; for (let u = -60; u < p.long + 50; u += 2) for (let s = -100; s <= 100; s += 4) { const x = p.middle(u) + s, z = FOOT - u; off = Math.max(off, Math.abs(t.heightAt(x, z) - d2.heightAt(x, z))); wrong += +(t.surfaceIndexAt(x, z) !== d2.surfaceIndexAt(x, z)); } expect(off).toBeLessThan(0.001); expect(wrong).toBe(0); } }
  }, 30000);
  it('build at the extremes without breaking', () => {
    for (const d of [hill([{ len: 10 }]), hill(Array.from({ length: 11 }, () => ({ len: 110, grade: 0.8, turn: 40 }))), hill([{ grade: -0.35, len: 100 }, { grade: 0.6 }, { grade: -0.35, len: 60, creek: true }]), hill([{ grade: 0, len: 120, creek: true, mud: true }], { easy: 1 })]) { const m = buildHill(t, planOf(d)); let ok = true; for (const v of t.heights) if (!(v > -50 && v < 2500)) { ok = false; break; } expect(ok).toBe(true); expect(m.hill.course.gates.length).toBeGreaterThan(1); }
  }, 30000);
});
