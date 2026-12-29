import { Quaternion, Vector3 } from 'three';
import type { Motorcycle } from '../physics/motorcycle';

/** The slice of physics state that rendering needs, interpolable between ticks. */
export class Pose {
  pos = new Vector3();
  quat = new Quaternion();
  rider = new Vector3();
  steer = 0;
  frontX = 0;
  rearX = 0;
  frontSpin = 0;
  rearSpin = 0;
  /** Ragdoll bodies, once thrown. */
  doll: { x: Vector3; q: Quaternion }[] = [];

  capture(b: Motorcycle) {
    this.pos.copy(b.pos); this.quat.copy(b.quat); this.rider.copy(b.rider.pos);
    this.steer = b.steer + b.damage.bend;
    this.frontX = b.wheels[0].x; this.rearX = b.wheels[1].x;
    this.frontSpin = b.wheels[0].angle; this.rearSpin = b.wheels[1].angle;
    const d = b.ragdoll?.bodies ?? [];
    this.size(d.length);
    d.forEach((o, i) => { this.doll[i].x.copy(o.x); this.doll[i].q.copy(o.q); });
  }
  lerp(a: Pose, b: Pose, t: number) {
    this.pos.lerpVectors(a.pos, b.pos, t); this.quat.slerpQuaternions(a.quat, b.quat, t); this.rider.lerpVectors(a.rider, b.rider, t);
    for (const k of ['steer', 'frontX', 'rearX', 'frontSpin', 'rearSpin'] as const) this[k] = a[k] + (b[k] - a[k]) * t;
    this.size(b.doll.length);
    b.doll.forEach((o, i) => { const f = a.doll[i] ?? o; this.doll[i].x.lerpVectors(f.x, o.x, t); this.doll[i].q.slerpQuaternions(f.q, o.q, t); });
    return this;
  }
  setDoll(n: number, f: (i: number, x: Vector3, q: Quaternion) => void) { this.size(n); this.doll.forEach((o, i) => f(i, o.x, o.q)); }
  private size(n: number) { while (this.doll.length < n) this.doll.push({ x: new Vector3(), q: new Quaternion() }); this.doll.length = n; }
  copy(o: Pose) { return this.lerp(o, o, 0); }
}
