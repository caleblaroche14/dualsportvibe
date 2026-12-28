import type { Surface } from './world';
import { clamp, smoothstep } from './math';

/**
 * Transient combined-slip tyre.
 *
 * The contact patch is a pair of bristle deflections (zx, zy) that wind up
 * over a relaxation length. At speed that settles to ordinary slip ratio and
 * slip angle; at a standstill it behaves as a spring, so a parked bike stays
 * put instead of creeping. Force follows a Magic-Formula-style curve over
 * the combined slip, so braking or drive eats into cornering grip.
 */
export interface TyreState { zx: number; zy: number }

export interface TyreResult {
  /** + forward */ fx: number;
  /** + right */ fy: number;
  /** Combined slip, 1 = peak grip, above = sliding. */
  rho: number;
  slipX: number;
}

const RELAX_X = 0.16;
const RELAX_Y = 0.2;

export function stepTyre(
  s: TyreState, dt: number, surf: Surface, mu: number, load: number,
  /** forward / rightward speed of the patch over the ground, wheel surface speed */
  vx: number, vy: number, wheelSpeed: number,
  camber: number, out: TyreResult,
): TyreResult {
  const vRef = Math.max(Math.abs(vx), Math.abs(wheelSpeed));
  // Implicit relaxation: stable at any speed.
  s.zx = (s.zx + (wheelSpeed - vx) * dt) / (1 + (vRef * dt) / RELAX_X);
  s.zy = (s.zy - vy * dt) / (1 + (vRef * dt) / RELAX_Y);
  s.zx = clamp(s.zx, -RELAX_X, RELAX_X);
  s.zy = clamp(s.zy, -1.5 * RELAX_Y, 1.5 * RELAX_Y);

  if (load <= 0) {
    s.zx = s.zy = 0;
    out.fx = out.fy = out.rho = out.slipX = 0;
    return out;
  }

  const C = surf.shape;
  const B = Math.tan(Math.PI / (2 * C)); // puts the peak at rho = 1
  const slipX = s.zx / RELAX_X;

  // Camber thrust: a leaned round-profile tyre pushes sideways ~ N*tan(lean) with no slip.
  const rolling = smoothstep(0.2, 2, vRef);
  const camberGain = 0.85 / (mu * B * C);
  const qx = slipX / surf.peakSlipX;
  const qy = s.zy / RELAX_Y / surf.peakSlipY + camberGain * Math.tan(clamp(camber, -1.1, 1.1)) * rolling;

  const rho = Math.hypot(qx, qy);
  // Real tyres lose friction coefficient as load rises.
  const muN = mu * load * clamp(1.06 - 0.00004 * load, 0.8, 1.06);
  const gain = rho > 1e-6 ? (muN * Math.sin(C * Math.atan(B * rho))) / rho : muN * B * C;
  let fx = gain * qx;
  let fy = gain * qy;

  // Carcass damping, matters only near standstill.
  const c = 350 * (1 - smoothstep(0.5, 4, vRef));
  if (c > 0) {
    fx += c * (wheelSpeed - vx);
    fy -= c * vy;
    const f = Math.hypot(fx, fy);
    if (f > muN) { fx *= muN / f; fy *= muN / f; }
  }

  out.fx = fx;
  out.fy = fy;
  out.rho = rho;
  out.slipX = slipX;
  return out;
}
