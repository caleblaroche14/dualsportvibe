import { Vector3 } from 'three';
import type { Motorcycle } from '../src/physics/motorcycle';
import { BlendBike } from '../src/v3/bike';
import { neutralInput, type RiderInput } from '../src/physics/rider';
import { BIKES } from '../src/physics/specs';
import { SURFACES, type World } from '../src/physics/world';

/** Analytic terrain from a height function, for isolated tests. */
export function fnWorld(h: (x: number, z: number) => number = () => 0, surface = 1): World {
  const e = 0.02;
  return {
    heightAt: h,
    normalAt: (x, z, o: Vector3) => o.set(h(x - e, z) - h(x + e, z), 2 * e, h(x, z - e) - h(x, z + e)).normalize(),
    surfaceAt: () => SURFACES[surface],
  };
}
export function rig(bike = 0, world = fnWorld()) {
  const b: Motorcycle = new BlendBike(BIKES[bike], world);
  b.place(0, 0, 0);
  const inp = neutralInput();
  let t = 0;
  const run = (sec: number, f?: (t: number, i: RiderInput, b: Motorcycle) => void) => {
    const n = Math.round(sec * 120);
    for (let i = 0; i < n; i++) { f?.(t, inp, b); b.step(1 / 120, inp); t += 1 / 120; }
  };
  /** Give it a rolling start in gear. */
  const roll = (v: number, gear: number) => {
    b.vel.set(v, 0, 0); b.rider.vel.set(v, 0, 0);
    b.wheels[0].omega = v / b.spec.front.radius; b.wheels[1].omega = v / b.spec.rear.radius;
    b.drive.gear = gear; b.drive.omega = b.wheels[1].omega * b.drive.ratio(gear);
  };
  return { b, inp, run, roll };
}
export const holdSpeed = (v: number) => (_: number, i: RiderInput, b: Motorcycle) => {
  i.throttle = Math.min(1, Math.max(0, 0.15 + (v - b.forwardSpeed) * 0.25));
};

/**
 * A skilled rider with an analog stick: feels lean, lean rate and bar angle, and pushes the
 * bars within the same limits as the player. Everything the bike does about it is physics.
 */
export const countersteer = (b: Motorcycle, lean: number, wn = 5) => {
  const v = Math.max(b.speed, 3), want = lean * Math.min(1, b.speed / 6), h = b.pendulumLength;
  const side = 9.81 * Math.tan(Math.max(-1, Math.min(1, b.lean))) + h * (wn * wn * (b.lean - want) + 1.8 * wn * b.leanRate);
  const bars = Math.atan((b.spec.wheelbase * side) / (v * v));
  return Math.max(-1, Math.min(1, (bars - b.steer) * (8 + v) - 0.12 * b.steerRate));
};
