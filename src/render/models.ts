import { GARAGE, painted, type BikeSetup, type RiderSetup } from '../garage/setup';
import type { BikeSpec } from '../physics/specs';
import { BikeModel } from './bikeModel';
import { BikeModel2 } from './bike2';
import { RiderModel } from './riderModel';
import { RiderModel2 } from './rider2';

/** A bike and its rider in whichever models are on. `fine`: 1 for the player's own, less for others and for phones. */
export function dressed(spec: BikeSpec, bike: BikeSetup, rider: RiderSetup, fine: number): { bike: BikeModel | BikeModel2; rider: RiderModel | RiderModel2 } {
  const own = painted(spec, bike), r = rider.colours;
  if (GARAGE.models === 'v2') return { bike: new BikeModel2(spec, bike, fine), rider: new RiderModel2(own, rider, fine, bike.parts.dirt ?? 0) };
  return { bike: new BikeModel(own), rider: new RiderModel({ ...own, colors: { ...own.colors, main: r.topA ?? own.colors.main, trim: r.helmetA ?? own.colors.trim, accent: r.helmetB ?? own.colors.accent } }) };
}
