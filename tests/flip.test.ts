import { expect, it } from 'vitest';
import { jumpProfile } from '../src/world/terrain';
import { fnWorld, rig } from './helpers';

/** The demo track's big table, taken at `v`. Holds back with `gas` until it has turned `until` degrees. */
function jump(bike: number, v: number, until: number, gas = 1, steer = 0) {
  const { b, run, roll } = rig(bike, fnWorld((x) => jumpProfile(x - 40, 9, 10, 16, 2.3))); roll(v, 4);
  let turned = 0, off = false, down = false;
  run(8, (_, i, m) => {
    const up = m.pos.x > 48, hold = up && !down && turned < until;
    i.throttle = up ? (hold ? gas : 0) : Math.min(1, 0.3 + (v - m.forwardSpeed) * 0.3); i.leanY = hold ? -1 : 0; i.steer = up && m.airborne && m.airTime < 0.3 ? steer : 0;
    if (up && m.airborne && !m.crashed && !down) { off = true; turned += (m.pitchRate / 120) * 57.3; } else if (off && !m.airborne && m.pos.x > 52) down = true;
  });
  return { turned, crashed: b.crashed, b };
}

it.each([0, 1])('bike %i backflips off the big table and rides away, letting go early or late', (bike) => {
  for (const until of [120, 150, 180]) { const j = jump(bike, 22, until); expect(j.crashed, `let go at ${until}`).toBe(''); expect(j.turned).toBeGreaterThan(290); expect(j.b.forwardSpeed).toBeGreaterThan(3); }
});
it('a flip started crooked still comes round straight', () => { for (const s of [-1, 1]) { const j = jump(0, 22, 150, 1, s); expect(j.crashed).toBe(''); expect(j.turned).toBeGreaterThan(290); } });
it('leaning back without gas only lifts the nose', () => expect(jump(0, 22, 999, 0).turned).toBeLessThan(60));
it('never letting go is still a crash', () => expect(jump(0, 22, 9999).crashed).not.toBe(''));
