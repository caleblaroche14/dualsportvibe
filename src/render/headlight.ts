import * as THREE from 'three';
import { WEATHER } from '../graphics/weather';
import { GFX } from '../graphics/settings';
import { TIME } from '../graphics/time';
import type { Pose } from './pose';

/** The bike's own beam. Off by day, so nothing pays for it then. */
export class Headlight {
  readonly group = new THREE.Group();
  private beam = new THREE.SpotLight(0xfff0d2, 0, 240, 0.72, 1, 0.5);
  private on = false; private flicker = 0; private f = new THREE.Vector3(); private u = new THREE.Vector3();
  constructor() { this.group.add(this.beam, this.beam.target); this.beam.visible = false; }
  /** `lamp`: how well it works, 0 smashed to 1. */
  update(p: Pose, lamp: number, dt: number) {
    const dim = TIME.now + (GFX.on ? WEATHER.now.dark * 0.35 : 0);
    if (this.on ? dim < 0.28 : dim > 0.36) this.on = !this.on;
    const lit = this.on && lamp > 0; if (this.beam.visible !== lit) this.beam.visible = lit; if (!lit) return;
    this.flicker = lamp < 0.98 ? Math.max(0, this.flicker - dt) : 0; if (lamp < 0.98 && Math.random() < dt * 1.1) this.flicker = 0.05 + Math.random() * 0.12; // a cracked one cuts out over bumps
    this.f.set(1, 0, 0).applyQuaternion(p.quat); this.u.set(0, 1, 0).applyQuaternion(p.quat);
    this.beam.position.copy(p.pos).addScaledVector(this.f, 0.78).addScaledVector(this.u, 0.42);
    this.f.applyAxisAngle(this.u, -p.steer * 0.8); this.beam.target.position.copy(this.beam.position).addScaledVector(this.f, 10).addScaledVector(this.u, -0.6);
    this.beam.intensity = (this.flicker > 0 ? 4 : 38) * lamp;
  }
}
