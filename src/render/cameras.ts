import * as THREE from 'three';
import type { Motorcycle } from '../physics/motorcycle';
import { PARTS } from '../physics/ragdoll';
import type { World } from '../physics/world';
import type { Pose } from './pose';
import { PHONE } from '../phone';

/** Camera views, in the order the button goes through them. Add a line here for a new one. Metres, degrees and radians. */
/** The view you start with: first person. */
const FIRST = 3;
export const VIEWS: { name: string; first?: boolean; dist: number; height: number; look: number; fov: number; /** Round from behind the bike. */ around: number }[] = [
  { name: 'Normal', dist: 4.7, height: 1.5, look: 0.5, fov: 60, around: 0 },
  { name: 'Close', dist: 2.9, height: 0.85, look: 0.42, fov: 66, around: 0 },
  { name: 'Far', dist: 9, height: 3.4, look: 0.6, fov: 58, around: 0 },
  { name: 'First person', first: true, dist: 0, height: 0, look: 0, fov: 82, around: 0 },
  { name: 'Side', dist: 4.2, height: 0.35, look: 0.15, fov: 50, around: Math.PI / 2 },
  { name: 'Front', dist: 4.4, height: 0.7, look: 0.35, fov: 55, around: Math.PI },
  { name: 'Overhead', dist: 7, height: 13, look: 0, fov: 55, around: 0 },
];

/** The player's field of view slider: degrees added to every view, and the lens never goes outside `min`..`max`. */
export const LENS = { wider: 0, min: 25, max: 125 };

export class CameraRig {
  /** Which of VIEWS, remembered for next time. */
  view = Math.min(VIEWS.length - 1, Math.max(0, Math.floor(Number(globalThis.localStorage?.getItem('camera') ?? FIRST)) || 0));
  /** Player's look-around, decays back to centre when riding. */
  yaw = 0;
  pitch = 0;
  dragging = false;
  private dir = new THREE.Vector3(1, 0, 0);
  private focus = new THREE.Vector3();
  private shake = 0;
  private ready = false;

  constructor(readonly camera: THREE.PerspectiveCamera, private world: World) {}

  get now() { return VIEWS[this.view]; }
  next() { this.pick((this.view + 1) % VIEWS.length); }
  pick(i: number) { this.view = i; localStorage.setItem('camera', `${this.view}`); this.yaw = this.pitch = 0; }
  snap() { this.ready = false; }
  bump(n: number) { this.shake = Math.min(1, Math.max(this.shake, n)); }

  /** `eyes`: where the rider's eyes are, for first person. */
  update(b: Motorcycle, p: Pose, dt: number, eyes?: THREE.Vector3) {
    const cam = this.camera, shot = this.now, vel = b.crashed ? b.rider.vel : b.vel, speed = vel.length();
    if (!this.dragging && speed > 3) {
      const k = Math.exp(-dt * 1.6);
      this.yaw *= k; this.pitch *= k;
    }
    this.shake *= Math.exp(-dt * 7);
    const target = b.crashed ? p.rider : p.pos;
    if (!this.ready) { this.focus.copy(target); this.dir.copy(b.heading); this.ready = true; }

    if (shot.first && !b.crashed) {
      // The rider's eyes: rides with the body but keeps part of the lean out, as a real head does.
      const up = _u.set(0, 1, 0), bikeUp = _v.set(0, 1, 0).applyQuaternion(p.quat);
      up.lerp(bikeUp, 0.45).normalize();
      const fwd = _f.set(1, 0, 0).applyQuaternion(p.quat);
      // Just in front of the head that's drawn, however far they lean, so their own neck and chest stay behind the lens.
      if (eyes) cam.position.copy(eyes); else cam.position.copy(p.rider).addScaledVector(bikeUp, 0.44).addScaledVector(fwd, 0.26);
      fwd.y = fwd.y * 0.6 - 0.12 + this.pitch * 0.8;
      fwd.applyAxisAngle(_y, this.yaw - b.steer * 0.35);
      cam.up.copy(up);
      cam.lookAt(_v.copy(cam.position).add(fwd));
      this.lift();
      this.fov(shot.fov + speed * 0.25, dt);
      return;
    }

    const head = p.doll[PARTS.indexOf('head')];
    if (shot.first && head) {
      // Thrown off: still through the rider's eyes, wherever the head tumbles. Smoothed a little, or it's unwatchable.
      const fwd = _f.set(1, 0, 0).applyQuaternion(head.q), up = _u.set(0, 1, 0).applyQuaternion(head.q);
      cam.position.copy(head.x).addScaledVector(fwd, 0.1);
      cam.position.y = Math.max(cam.position.y, this.world.heightAt(cam.position.x, cam.position.z) + 0.12);
      fwd.applyAxisAngle(up, this.yaw).addScaledVector(up, this.pitch * 0.8);
      const was = _q.copy(cam.quaternion);
      cam.up.copy(up); cam.lookAt(_v.copy(cam.position).add(fwd));
      cam.quaternion.slerp(was, Math.exp(-dt * 14));
      this.fov(shot.fov, dt);
      return;
    }

    // Follow where the bike is going, not where it points, so slides and whips read on screen.
    const go = _f.set(vel.x, 0, vel.z);
    if (b.crashed) { if (go.length() < 2.5) go.copy(this.dir); }
    else if (go.length() > 2.5 && b.forwardSpeed > 0) go.normalize().lerp(b.heading, 0.35); else go.copy(b.heading);
    // Look into the turn as soon as the bike tips in; the path itself lags behind the lean.
    if (!b.airborne && !b.crashed) go.applyAxisAngle(_y, -b.lean * 0.3);
    this.dir.lerp(go.normalize(), 1 - Math.exp(-dt * (b.airborne || b.crashed ? 1.5 : 5.5))).normalize();
    this.focus.x = target.x; this.focus.z = target.z;
    this.focus.y += (target.y - this.focus.y) * (1 - Math.exp(-dt * 13));

    const { dist, height, look, fov, around } = shot;
    const yaw = this.yaw + around;
    const back = _v.copy(this.dir).applyAxisAngle(_y, yaw).negate();
    const pos = _p.copy(this.focus).addScaledVector(back, (dist + speed * 0.035) * Math.cos(this.pitch));
    pos.y += height + Math.sin(this.pitch) * dist;
    pos.y = Math.max(pos.y, this.world.heightAt(pos.x, pos.z) + 0.45);
    cam.position.copy(pos);
    if (this.shake > 0.01) cam.position.y += (Math.random() - 0.5) * this.shake * 0.12;
    cam.up.set(0, 1, 0);
    cam.lookAt(_v.copy(this.focus).addScaledVector(this.dir, around ? 0.2 : 1.2).setY(this.focus.y + look));
    // A touch of roll sells the lean.
    if (!b.crashed) cam.rotateZ(-b.lean * (around ? 0 : 0.16));
    this.lift();
    this.fov(fov + Math.min(speed * 0.45, 26), dt);
  }

  /** On an upright phone the thumb controls take the bottom third, so tip down to bring the bike up above them. */
  private lift() { if (PHONE && this.camera.aspect < 0.8) this.camera.rotateX(-Math.atan(0.17 * Math.tan((this.camera.fov * Math.PI) / 360))); }

  private fov(f: number, dt: number) {
    this.camera.fov += (Math.min(LENS.max, Math.max(LENS.min, f + LENS.wider)) - this.camera.fov) * Math.min(1, dt * 4);
    this.camera.updateProjectionMatrix();
  }
}
const _u = new THREE.Vector3(), _v = new THREE.Vector3(), _f = new THREE.Vector3(), _p = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion();
