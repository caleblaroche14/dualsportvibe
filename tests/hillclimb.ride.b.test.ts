import { expect, it } from 'vitest';
import { buildHill } from '../src/world/hillclimb';
import { Terrain } from '../src/world/terrain';
import { ride } from './climber';

const t = new Terrain();
it.each([[7, 0], [42, 0], [99, 1]])('gets up hill %i on bike %i', (seed, bike) => { const r = ride(t, buildHill(t, seed), bike, 10); expect(r.run.done).toBe(true); expect(r.falls).toBeLessThanOrEqual(5); }, 90000);
