import { Vector3 } from 'three';
import type { BikeSpec } from './specs';

/** Hips and chest of a seated rider in the chassis frame, from where their mass is. Shared by the model and the ragdoll. */
export function seat(spec: BikeSpec, m: Vector3, hip: Vector3, chest: Vector3) {
  const [cx, cy] = spec.com, n = spec.rider.pos, dx = m.x - (n[0] - cx), dy = m.y - (n[1] - cy), dz = m.z;
  // Seat stops the hips; anything lower folds the torso instead.
  hip.set(m.x - 0.13 + dx * 0.35, Math.max(m.y - 0.17 + dy * 0.3, spec.seatHeight - cy + 0.1), dz * 1.15);
  const lean = (spec.style === 'road' ? 1.12 : 0.62) + Math.max(0, dy) * 1.2 + dx * 1.0 - Math.min(0, dy) * 1.5; // radians forward
  chest.set(hip.x + Math.sin(lean) * 0.4, hip.y + Math.cos(lean) * 0.4, dz * 0.85);
}
