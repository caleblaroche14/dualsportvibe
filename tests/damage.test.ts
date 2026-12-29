import { afterEach, describe, expect, it } from 'vitest';
import { DAMAGE } from '../src/physics/damage';
import { neutralInput } from '../src/physics/rider';
import { BIKES } from '../src/physics/specs';
import { BlendBike } from '../src/v3/bike';
import { fnWorld } from './helpers';

const T = 1 / 120, flat = () => new BlendBike(BIKES[0], fnWorld(() => 0, 1));
afterEach(() => { DAMAGE.on = true; });
/** Get going, then see where it ends up. */
function run(hurt: (b: BlendBike) => void, seconds: number, o: { steer?: number; brake?: boolean } = {}) {
  const b = flat(), i = neutralInput(); b.assists.autoShift = true; b.place(0, 0, 0); hurt(b); i.throttle = 0.6; for (let k = 0; k < 600; k++) b.step(T, i);
  const v = b.speed, x = b.pos.x; if (o.brake) { i.throttle = 0; i.frontBrake = 1; } i.steer = o.steer ?? 0; let most = 0;
  for (let k = 0; k < seconds * 120; k++) { b.step(T, i); most = Math.max(most, Math.abs(b.steerRate)); } return { b, v, far: b.pos.x - x, most };
}
describe('crash damage', () => {
  it('comes from hard knocks only, and stays after getting back on', () => {
    const b = flat(); for (let k = 0; k < 5000; k++) b.damage.hit(0, 900, 1 / 960); b.damage.settle(true, T); expect(b.damage.any).toBe(false);
    for (let k = 0; k < 30; k++) b.damage.hit(0, 24000, 1 / 960); b.damage.settle(true, T); expect(b.damage.list()).toContain('Badly bent bars'); b.remount(); expect(b.damage.bend).not.toBe(0); b.damage.fix(); expect(b.damage.list()).toEqual([]); expect(b.damage.bend).toBe(0);
  });
  it('needs a crash: a hard knock you ride away from does nothing', () => {
    const d = flat().damage; for (let k = 0; k < 30; k++) d.hit(0, 24000, 1 / 960); for (let k = 0; k < 120; k++) d.settle(false, T); d.settle(true, T); expect(d.any).toBe(false);
    for (let k = 0; k < 30; k++) d.hit(0, 24000, 1 / 960); d.settle(false, T); d.settle(true, T); expect(d.any).toBe(true); // the crash came just after the knock
  });
  it('bent bars pull to one side, gently enough to hold straight', () => {
    const bend = (b: BlendBike) => { b.damage.any = true; b.damage.parts.bars = 1; }, free = run(bend, 3), held = run(bend, 3, { steer: -0.2 });
    expect(free.b.crashed).toBe(''); expect(Math.abs(free.b.pos.z)).toBeGreaterThan(3); expect(Math.abs(held.b.pos.z - run(bend, 0).b.pos.z)).toBeLessThan(Math.abs(free.b.pos.z));
  });
  it('a snapped lever takes longer to stop', () => { const ok = run(() => {}, 6, { brake: true }), bad = run((b) => { b.damage.any = true; b.damage.parts.front = 1; }, 6, { brake: true }); expect(bad.far).toBeGreaterThan(ok.far * 1.12); });
  it('a hurt engine is slower', () => expect(run((b) => { b.damage.any = true; b.damage.parts.engine = 1; }, 3).v).toBeLessThan(run(() => {}, 3).v * 0.95));
  it('a bent wheel shakes the bike without throwing it or wagging the bars', () => { const r = run((b) => { b.damage.any = true; b.damage.parts.wheel = 1; }, 4); expect(r.b.crashed).toBe(''); expect(r.most).toBeLessThan(2.5); });
  it('changes nothing at all on a bike that is whole, or with damage off', () => {
    const a = run(() => {}, 4, { steer: 0.3 }).b.pos; DAMAGE.on = false; const c = run((b) => { b.damage.any = true; Object.keys(b.damage.parts).forEach((k) => (b.damage.parts[k as 'bars'] = 1)); }, 4, { steer: 0.3 }).b.pos; expect(c.distanceTo(a)).toBeLessThan(1e-9);
  });
});
