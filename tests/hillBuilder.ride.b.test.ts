import { expect, it } from 'vitest';
import { buildHill } from '../src/world/hillclimb';
import { designOf, planOf } from '../src/world/hillDesign';
import { Terrain } from '../src/world/terrain';
import { ride } from './climber';
const t = new Terrain();
it('gets up a random hill opened in the builder', () => { expect(ride(t, buildHill(t, planOf(designOf(7))), 0, 10).run.done).toBe(true); }, 90000);
