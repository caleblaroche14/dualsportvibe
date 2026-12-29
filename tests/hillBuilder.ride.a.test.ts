import { expect, it } from 'vitest';
import { buildHill } from '../src/world/hillclimb';
import { planOf, starter } from '../src/world/hillDesign';
import { Terrain } from '../src/world/terrain';
import { ride } from './climber';
const t = new Terrain();
it('gets up the hill you start from', () => { for (const seed of [1, 777]) { const r = ride(t, buildHill(t, planOf({ ...starter(), seed })), 0, 10); expect(r.run.done).toBe(true); expect(r.falls).toBeLessThanOrEqual(2); } }, 60000);
