import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { World } from '../src/physics/world';
import { fnWorld, holdSpeed, rig } from './helpers';

/** Lean it right over, then let go of it. */
const lowside = (v: number) => (t: number, i: any, b: any) => { if (b.crashed) { i.throttle = 0; return; } holdSpeed(v)(t, i, b); i.steer = t > 0.3 ? 1 : 0; if (t > 0.9) b.crash('Lowside'); };
const tree = (z: number): World => ({ ...fnWorld(undefined, 0), obstaclesNear: () => [{ x: 12, z, r: 0.2, h: 5 }] });

/** Ride until thrown, then watch the whole tumble. */
function wreck(k: number, world: World, v: number, f: (t: number, i: any, b: any) => void) {
  const { b, run, roll } = rig(k, world);
  roll(v, v < 10 ? 1 : v < 20 ? 3 : 4);
  let gap = 0, top = 0, low = 0;
  run(12, (t, i, bike) => {
    f(t, i, bike);
    const d = bike.ragdoll; if (!d) return;
    for (const j of d.joints) {
      const p = d.bodies[j.a], c = d.bodies[j.b];
      gap = Math.max(gap, new Vector3().copy(j.ra).applyQuaternion(p.q).add(p.x).distanceTo(new Vector3().copy(j.rb).applyQuaternion(c.q).add(c.x)));
    }
    for (const o of d.bodies) { top = Math.max(top, o.v.length()); low = Math.min(low, o.x.y - world.heightAt(o.x.x, o.x.z)); }
  });
  return { b, doll: b.ragdoll!, gap, top, low };
}

describe('ragdoll', () => {
  it.each([[0, 6, 1], [1, 14, 1], [0, 27, 1], [2, 27, 4], [2, 50, 4]])('bike %i thrown at %i m/s, ground %i: stays in one piece, above ground, and comes to rest', (k, v, ground) => {
    const { b, doll, gap, top, low } = wreck(k, fnWorld(undefined, ground), v, lowside(v));
    expect(b.crashed).not.toBe('');
    expect(gap).toBeLessThan(0.01);
    expect(top).toBeLessThan(v + 15);
    expect(low).toBeGreaterThan(-0.05);
    expect(doll.resting).toBe(true);
  });
  it('tipping off slowly on dirt is not life threatening', () => {
    const { doll } = wreck(0, fnWorld(undefined, 1), 6, lowside(6));
    expect(doll.log.score).toBeLessThan(10);
  });
  it('hitting a tree gets worse with speed', () => {
    const [slow, mid, fast] = [6, 12, 20].map((v) => wreck(0, tree(0.1), v, holdSpeed(v)).doll.log);
    expect(mid.hic).toBeGreaterThan(slow.hic); expect(fast.hic).toBeGreaterThan(mid.hic);
    expect(fast.score).toBeGreaterThan(slow.score);
  });
  it('road rash grows with the slide on tarmac', () => {
    const rash = (v: number) => wreck(2, fnWorld(undefined, 4), v, lowside(v)).doll.log.injuries.filter((i) => i.rash).length;
    expect(rash(50)).toBeGreaterThan(rash(14));
  });
  it('getting back on clears it', () => {
    const { b } = wreck(0, fnWorld(undefined, 1), 14, lowside(14));
    b.remount();
    expect(b.ragdoll).toBeUndefined(); expect(b.crashed).toBe('');
  });
});
