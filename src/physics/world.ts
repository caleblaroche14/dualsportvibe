import type { Vector3 } from 'three';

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
];

/** A vertical cylinder the bike can hit (tree trunk, post...). */
export interface Obstacle { x: number; z: number; r: number; h: number; wall?: boolean }

/** Everything the bike needs to know about the world. Swap this to ride on anything. */
export interface World {
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: Vector3): Vector3;
  surfaceAt(x: number, z: number): Surface;
  obstaclesNear?(x: number, z: number): readonly Obstacle[];
}
