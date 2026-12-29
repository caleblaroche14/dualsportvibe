import { expect, it } from 'vitest';
import { buildMountain } from '../src/world/mountain';
import { Terrain } from '../src/world/terrain';
import { lap } from './lapper';

it.each([[0, 14], [1, 12]])('bike %i gets round the wild mountain: rocks, washouts, ponds and all', (bike, top) => {
  const t = new Terrain(), w = buildMountain(t, 5, true); t.mire.add('mountain', w.pools!);
  const r = lap(t, w, bike, top);
  expect(r.crashed).toBe(''); expect(r.done).toBeGreaterThanOrEqual(w.line.length); expect(r.off).toBeLessThan(3);
}, 200000);
