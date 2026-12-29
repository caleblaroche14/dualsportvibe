import type { Vector3 } from 'three';
import type { Soak } from './mud';

/** How a kind of ground behaves under a tyre. */
export interface Surface {
  name: string;
  /** Peak friction coefficient for a dual-sport tyre. */
  mu: number;
  /** Slip ratio at which longitudinal grip peaks. Loose ground peaks later. */
  peakSlipX: number;
  /** tan(slip angle) at which lateral grip peaks. */
  peakSlipY: number;
  /** Magic-formula shape factor: higher = grip falls off more after the peak. */
  shape: number;
  /** Rolling resistance coefficient. */
  rolling: number;
  /** 0..1, how much dust/roost the ground throws. */
  loose: number;
  color: [number, number, number];
  /** Ground a wheel sinks into: how deep when dry and when soaked (m), and the share of grip rain takes. */
  soft?: { dry: number; wet: number; slick: number };
}

export const SURFACES: Surface[] = [
  { name: 'Grass', mu: 0.86, peakSlipX: 0.18, peakSlipY: 0.2, shape: 1.35, rolling: 0.035, loose: 0.35, color: [0.25, 0.33, 0.12] },
  { name: 'Packed dirt', mu: 1.0, peakSlipX: 0.17, peakSlipY: 0.19, shape: 1.3, rolling: 0.022, loose: 0.7, color: [0.42, 0.28, 0.17] },
  { name: 'Sand', mu: 0.74, peakSlipX: 0.3, peakSlipY: 0.32, shape: 1.2, rolling: 0.09, loose: 1.0, color: [0.66, 0.54, 0.35] },
  { name: 'Gravel', mu: 0.8, peakSlipX: 0.22, peakSlipY: 0.22, shape: 1.4, rolling: 0.03, loose: 0.6, color: [0.42, 0.41, 0.39] },
  { name: 'Tarmac', mu: 1.12, peakSlipX: 0.11, peakSlipY: 0.13, shape: 1.5, rolling: 0.014, loose: 0.0, color: [0.16, 0.165, 0.18] },
  { name: 'Water', mu: 0.45, peakSlipX: 0.3, peakSlipY: 0.3, shape: 1.2, rolling: 0.3, loose: 0.5, color: [0.06, 0.13, 0.17] },
  // A few inches of water over a firm, stony bed.
  { name: 'Stream', mu: 0.78, peakSlipX: 0.2, peakSlipY: 0.21, shape: 1.3, rolling: 0.13, loose: 0.5, color: [0.27, 0.26, 0.22] },
  { name: 'Mud', mu: 0.72, peakSlipX: 0.3, peakSlipY: 0.3, shape: 1.2, rolling: 0.04, loose: 0.8, color: [0.13, 0.085, 0.052], soft: { dry: 0.075, wet: 0.17, slick: 0.24 } },
  { name: 'Soft dirt', mu: 0.9, peakSlipX: 0.24, peakSlipY: 0.25, shape: 1.25, rolling: 0.03, loose: 0.8, color: [0.29, 0.195, 0.12], soft: { dry: 0.03, wet: 0.1, slick: 0.3 } },
];

/** A vertical cylinder the bike can hit (tree trunk, post...). */
export interface Obstacle { x: number; z: number; r: number; h: number; wall?: boolean; fence?: boolean; rock?: boolean }

/** A solid box that moves: a car. Heading tx, tz; `parts` are from x, to x and height, along it. */
export interface Mover {
  x: number; y: number; z: number; tx: number; tz: number; vx: number; vz: number;
  half: number; parts: [number, number, number][]; mass: number; truck: boolean; /** Someone else on a bike, who gives as much as you do. */ rider?: boolean;
  /** Push it has taken since its driver last looked (N s). */
  px: number; pz: number;
}

/** Everything the bike needs to know about the world. Swap this to ride on anything. */
export interface World {
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: Vector3): Vector3;
  surfaceAt(x: number, z: number): Surface;
  obstaclesNear?(x: number, z: number): readonly Obstacle[];
  /** Rain, puddles and mud, where the world has them. */
  mire?: Soak;
  /** Things that move by themselves. `advance` is called once every physics step. */
  traffic?: { movers: readonly Mover[]; advance(dt: number): void };
}

/** Which way out of a moving box is nearest for a ball at x, y, z, into `out` (x, y, z, depth). False if it isn't touching. */
export function boxHit(m: Mover, x: number, y: number, z: number, r: number, out: number[]) {
  const dx = x - m.x, dz = z - m.z;
  if (Math.abs(dx) > 6 || Math.abs(dz) > 6) return false;
  const a = dx * m.tx + dz * m.tz, b = dz * m.tx - dx * m.tz, h = y - m.y; let hit = false;
  for (const [from, to, top] of m.parts) {
    const front = to + r - a, back = a - from + r, side = m.half + r - Math.abs(b), over = top + r - h;
    if (front <= 0 || back <= 0 || side <= 0 || over <= 0) continue;
    const d = Math.min(front, back, side, over);
    if (hit && d <= out[3]) continue;
    const s = b < 0 ? -1 : 1; hit = true; out[3] = d;
    if (d === over) { out[0] = 0; out[1] = 1; out[2] = 0; } else if (d === side) { out[0] = -m.tz * s; out[1] = 0; out[2] = m.tx * s; } else { const q = d === front ? 1 : -1; out[0] = m.tx * q; out[1] = 0; out[2] = m.tz * q; }
  }
  return hit;
}
