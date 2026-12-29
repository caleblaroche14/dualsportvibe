import { describe, expect, it } from 'vitest';
import { Steady } from '../src/graphics/v4/steady';

/** Run for `secs` on a screen of `hz`, where a frame costs `fixed` ms plus `pixels` ms at full sharpness. */
function run(secs: number, fixed: number, pixels: number, hz = 60, s = new Steady()) {
  let t = 0, changes = 0, slow = 0, frames = 0;
  while (t < secs) { const ms = Math.max(1000 / hz, fixed + pixels * s.scale ** 2); t += ms / 1000; if (s.frame(ms / 1000)) changes++; if (t > secs / 2) { frames++; if (ms > 17.6) slow++; } }
  return { s, changes, slow: slow / frames };
}
describe('steady frame rate', () => {
  it('stays fully sharp when the machine keeps up', () => { const r = run(60, 4, 8); expect(r.s.scale).toBe(1); expect(r.changes).toBe(0); });
  it('gives up sharpness to hold 60, and settles', () => { const r = run(240, 5, 18); expect(r.s.scale).toBeGreaterThan(0.6); expect(r.s.scale).toBeLessThan(0.95); expect(r.slow).toBeLessThan(0.15); });
  it('gets sharp again when the view gets easier', () => { const { s } = run(30, 5, 24); expect(s.scale).toBeLessThan(0.85); run(200, 4, 8, 60, s); expect(s.scale).toBe(1); });
  it('keeps the picture sharp when pixels are not what is slow', () => { const r = run(120, 26, 1); expect(r.s.scale).toBeGreaterThan(0.75); });
  it('takes no notice of loading or a hidden tab', () => { const s = new Steady(); for (let i = 0; i < 200; i++) s.frame(0.5); expect(s.scale).toBe(1); });
});
