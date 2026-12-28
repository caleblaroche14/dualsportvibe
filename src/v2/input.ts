import type { Input } from '../input/input';
import { approach, clamp } from '../physics/math';
import { neutralInput, type RiderInput } from '../physics/rider';

/** V2 keys: either A/D or the left and right arrows steer. Everything else reads as usual. */
export class EasyInput {
  readonly rider: RiderInput = neutralInput();
  private arrows = 0;
  update(dt: number, input: Input) {
    Object.assign(this.rider, input.rider);
    this.arrows = approach(this.arrows, +input.held('leanRight') - +input.held('leanLeft'), dt * 9);
    this.rider.steer = clamp(input.rider.steer + this.arrows, -1, 1);
    this.rider.leanX = 0;
  }
}
