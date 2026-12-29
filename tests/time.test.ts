import { expect, it } from 'vitest';
import { isSong, Music, titleOf } from '../src/audio/music';
import { Clock, hazeTint, sunLeft, sunTint } from '../src/graphics/time';

it('gets dark gradually, and light again', () => {
  const c = new Clock(); c.pick('night'); let was = 0; for (let k = 0; k < 400; k++) { c.update(0.01); expect(c.now).toBeGreaterThanOrEqual(was); expect(c.now - was).toBeLessThan(0.01); was = c.now; } expect(c.now).toBe(1); c.pick('day'); for (let k = 0; k < 400; k++) c.update(0.01); expect(c.now).toBe(0);
});
it('goes right round by itself, without jumps', () => { const c = new Clock(); c.pick('cycle'); let most = 0, least = 1, step = 0; for (let k = 0; k < 18 * 60 * 3; k++) { const was = c.now; c.update(1); if (k) step = Math.max(step, Math.abs(c.now - was)); most = Math.max(most, c.now); least = Math.min(least, c.now); } expect(most).toBeGreaterThan(0.99); expect(least).toBeLessThan(0.01); expect(step).toBeLessThan(0.02); });
it('light fades from day to dusk to night', () => { expect(sunLeft(0)).toBe(1); expect(sunLeft(0.5)).toBeLessThan(0.3); expect(sunLeft(1)).toBeLessThan(sunLeft(0.5)); expect(sunTint(0.5)[0]).toBeGreaterThan(sunTint(0.5)[2]); expect(sunTint(1)[2]).toBeGreaterThan(sunTint(1)[0]); expect(hazeTint(1)[2]).toBeLessThan(0.05); });
it('names songs after their files', () => { expect(titleOf('/a/01 - Some_Song.mp3')).toBe('Some Song'); expect(titleOf('02 Second.wav')).toBe('Second'); expect(titleOf('99 Problems.mp3')).toBe('99 Problems'); expect(titleOf('50% off.ogg')).toBe('50% off'); });
it('takes songs and nothing else', async () => { const m = new Music(), had = m.songs.length; expect(isSong({ name: 'a.txt', type: 'text/plain' })).toBe(false); expect((await m.add([new File(['x'], 'a.mp3'), new File(['x'], 'b.txt')])).n).toBe(1); expect(m.songs.length).toBe(had + 1); });
