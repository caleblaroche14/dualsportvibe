import { describe, expect, it } from 'vitest';
import { neutralInput } from '../src/physics/rider';
import { BIKES } from '../src/physics/specs';
import { GhostRun, press, readGhost, type Ghost } from '../src/replay/ghost';
import { parcels, PIECE } from '../src/replay/ghosts';
import { LONGEST, Tape } from '../src/replay/tape';
import { BlendBike } from '../src/v3/bike';
import { fnWorld } from './helpers';

const T = 1 / 120, world = fnWorld((x, z) => 0.4 * Math.sin(x * 0.15) + 0.2 * Math.cos(z * 0.2), 1);
/** Rides for a while, weaving, with everything taped. */
function ride(seconds: number, each: (b: BlendBike, k: number, tape: Tape) => void = () => {}) {
  const b = new BlendBike(BIKES[0], world), i = neutralInput(), tape = new Tape(), truth: [number, number, number, number][] = []; b.assists.autoShift = true; b.place(0, 0, 0); i.throttle = 0.35;
  for (let k = 0; k < seconds * 120; k++) { i.steer = Math.sin(k * 0.01) * 0.4; b.step(T, i); tape.step(b, 0, false); if (k % 2 === 0) truth.push([tape.end, b.pos.x, b.pos.y, b.pos.z]); each(b, k, tape); }
  return { b, tape, truth };
}
const full = ride(20), look = { bike: { parts: {}, colours: {} }, rider: { parts: {}, colours: {} } } as unknown as Ghost['look'];

describe('the tape', () => {
  it('plays back exactly where the bike was', () => {
    for (const [t, x, y, z] of full.truth.slice(3).filter((_, k) => k % 50 === 0)) { const p = full.tape.at(t)!.pose.pos; expect(Math.hypot(p.x - x, p.y - y, p.z - z)).toBeLessThan(0.002); }
  });
  it('is smooth between pictures, for slow motion', () => {
    const a = full.tape.at(9)!.pose.pos.clone(), c = full.tape.at(9 + 1 / 60)!.pose.pos.clone(), m = full.tape.at(9 + 1 / 120)!.pose.pos.clone(); expect(m.distanceTo(a.add(c).multiplyScalar(0.5))).toBeLessThan(0.001);
  });
  it('jumps rather than slides when the bike is set down elsewhere', () => {
    const { tape } = ride(4, (b, k, t) => { if (k === 240) { b.place(300, 0, 0); t.cut(); } });
    for (let t = 1.9; t < 2.2; t += 0.003) { const x = tape.at(t)!.pose.pos.x; expect(x < 60 || x > 295).toBe(true); }
    expect(tape.setDown(3.5)).toBeCloseTo(2, 1);
  });
  it('keeps the body after a crash', () => { const { tape } = ride(4, (b, k) => { if (k === 240) b.crash('Lowside'); }); expect(tape.at(1)!.pose.doll.length).toBe(0); const s = tape.at(3)!; expect(s.crashed).toBe(true); expect(s.pose.doll.length).toBeGreaterThan(5); });
  it('forgets the oldest riding, and the times still line up', () => {
    const b = full.b, tape = new Tape(); for (let k = 0; k < (LONGEST + 25) * 120; k++) tape.step(b, 0, false);
    expect(tape.end - tape.start).toBeLessThanOrEqual(LONGEST + 11); expect(tape.end).toBeCloseTo(LONGEST + 25, 0); expect(tape.at(0)).toBeDefined();
  }, 30000);
});

describe('ghosts', () => {
  const data = press(full.tape, 4, 19.3)!, ghost: Ghost = { v: 1, course: 'c', name: 'Me', time: 15.3, bike: 0, look, data };
  it('ride the same line, to within a few centimetres', () => {
    const g = new GhostRun(ghost); let worst = 0; for (const [t, x, y, z] of full.truth) if (t > 4 && t < 19) { g.play(t - 4); worst = Math.max(worst, Math.hypot(g.pose.pos.x - x, g.pose.pos.y - y, g.pose.pos.z - z)); } expect(worst).toBeLessThan(0.05);
  });
  it('are small: under 400 bytes a second', () => { expect(data.length / 15.3).toBeLessThan(400); console.log('> ghost bytes a second', data.length / 15.3); });
  it('survive being sent in pieces', () => { const all = parcels(ghost); expect(all.every((p) => p.data.length <= PIECE && JSON.stringify(p).length < 8192)).toBe(true); expect(all.map((p) => p.data).join('')).toBe(data); });
  it('are turned away when they cannot be real', () => {
    expect(readGhost(JSON.parse(JSON.stringify(ghost)))).toBeDefined();
    for (const bad of [null, {}, { ...ghost, data: 'AAAA' }, { ...ghost, data: data.slice(0, -300) }, { ...ghost, time: 3 }, { ...ghost, bike: 9 }, { ...ghost, data: '%%%' }, { ...ghost, data: 7 }]) expect(readGhost(bad)).toBeUndefined();
  });
  it('are not made from a run that is too long to keep', () => expect(press(full.tape, 0, 5000)).toBeUndefined());
});
