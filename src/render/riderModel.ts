import * as THREE from 'three';
import type { BikeSpec } from '../physics/specs';
import { LIMB, PARTS, type Part } from '../physics/ragdoll';
import { seat } from '../physics/seat';
import type { Pose } from './pose';
import { std } from './bikeModel';

const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Rider posed by IK from the physics point mass: hips and chest follow it, hands and feet stay on the bike. */
/** In first person the rider is drawn sitting further back, and swings less fore and aft, so the bars stay in sight over any lean. Looks only: the weight is where it always was. */
export function sitBack(spec: BikeSpec, m: THREE.Vector3) { const rest = spec.rider.pos[0] - spec.com[0]; m.x = rest - 0.24 + (m.x - rest) * 0.35; return m; }
export class RiderModel {
  readonly root = new THREE.Group();
  /** Where the rider's eyes are, in the world. Set by `update` while they're on the bike. */
  readonly eyes = new THREE.Vector3();
  private limbs: Record<string, THREE.Mesh> = {};
  private head = new THREE.Group();
  private torso: THREE.Mesh;
  private hips: THREE.Mesh;
  private shoulders: THREE.Mesh[] = [];
  private first = false;
  private look = 0;
  private effort = 0;

  constructor(private spec: BikeSpec) {
    const c = spec.colors;
    const jersey = std(c.main, 0.8, 0), pants = std(0x23262e, 0.85, 0), boot = std(0x121316, 0.6, 0), glove = std(0x1a1b1f, 0.8, 0);
    const shell = std(c.trim, 0.25, 0.02), accent = std(c.accent, 0.35, 0.02);
    const limb = (name: string, r0: number, r1: number, mat: THREE.Material) => {
      const g = new THREE.CapsuleGeometry(1, 1, 5, 12);
      // Unit-length capsule tapered r1 (far) to r0 (near); stretched along y per frame.
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i), t = THREE.MathUtils.clamp(y + 0.5, 0, 1), r = r0 + (r1 - r0) * t;
        const cap = y > 0.5 ? (y - 0.5) * r : y < -0.5 ? (y + 0.5) * r : 0;
        p.setXYZ(i, p.getX(i) * r, THREE.MathUtils.clamp(y, -0.5, 0.5) + cap * 2.5, p.getZ(i) * r);
      }
      g.computeVertexNormals();
      this.root.add((this.limbs[name] = new THREE.Mesh(g, mat)));
    };
    for (const s of ['L', 'R']) {
      limb('thigh' + s, 0.088, 0.062, pants);
      limb('shin' + s, 0.062, 0.05, boot);
      limb('foot' + s, 0.045, 0.036, boot);
      limb('upper' + s, 0.056, 0.044, jersey);
      limb('fore' + s, 0.045, 0.034, jersey);
      limb('hand' + s, 0.036, 0.036, glove);
    }
    limb('neck', 0.05, 0.05, glove);
    // Unit-height torso: waist, ribs, shoulders, neck.
    const outline = [[0, -0.5], [0.1, -0.48], [0.108, -0.3], [0.122, 0], [0.135, 0.22], [0.125, 0.38], [0.085, 0.49], [0.04, 0.55], [0, 0.56]];
    this.torso = new THREE.Mesh(new THREE.LatheGeometry(outline.map(([x, y]) => new THREE.Vector2(x, y)), 24), jersey);
    this.hips = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), pants);
    this.root.add(this.torso, this.hips);
    for (let i = 0; i < 2; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 12), jersey); this.shoulders.push(m); this.root.add(m); }

    // helmet, +x is forward
    const h = this.head;
    const part = (r: number, m: THREE.Material, at: [number, number, number], k: [number, number, number]) => {
      const x = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), m); x.position.set(...at); x.scale.set(...k); return x;
    };
    const lens = std(0x0b0e14, 0.1, 0.5);
    h.add(
      part(0.142, shell, [-0.008, 0.012, 0], [1.08, 1.0, 0.9]),       // shell
      part(0.118, shell, [0.05, -0.075, 0], [1.2, 0.62, 0.92]),       // chin bar
      part(0.128, lens, [0.036, -0.002, 0], [1.02, 0.44, 0.93]),      // goggles
      part(0.145, accent, [-0.012, 0.03, 0], [1.06, 1.0, 0.32]),      // stripe
    );
    const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.014, 20, 1, false, 0.35, Math.PI - 0.7), accent);
    peak.scale.set(1.15, 1, 0.8); peak.position.set(0.055, 0.095, 0); peak.rotation.z = 0.14;
    if (spec.style !== 'road') h.add(peak);
    this.root.add(h);
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  }

  set headVisible(v: boolean) { this.head.visible = v; this.first = !v; this.limbs.neck.visible = v; }

  dispose() { this.root.removeFromParent(); this.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); }
  update(p: Pose, bike: { grips: THREE.Vector3[] }, o: { attached: boolean; feet: number; push: number; steer: number; dt: number }) {
    const [cx, cy] = this.spec.com;
    if (o.attached) {
      this.root.position.copy(p.pos);
      this.root.quaternion.copy(p.quat);
      const m = _m.copy(p.rider).sub(p.pos).applyQuaternion(_q.copy(p.quat).conjugate()); if (this.first) sitBack(this.spec, m);
      // Show balance help at work: the harder it pushes, the further the rider hangs off.
      this.effort += (THREE.MathUtils.clamp(o.push / 700, -1, 1) * 0.24 - this.effort) * Math.min(1, o.dt * 9);
      m.z = THREE.MathUtils.clamp(m.z + this.effort, -0.42, 0.42);
      const hip = _hip, chest = _chest;
      seat(this.spec, m, hip, chest);
      const foot = (s: number, out: THREE.Vector3) => {
        const [px, py] = this.spec.pegs ?? [0.6, 0.36];
        out.set(px - cx, py + 0.06 - cy, 0.2 * s);
        // Only the left foot dabs, like a real stop.
        if (s < 0) out.lerp(_v.set(0.62 - cx, 0.07 - cy, -0.42), o.feet);
        return out;
      };
      this.pose(hip, chest, bike.grips[0], bike.grips[1], foot(-1, _fl), foot(1, _fr));
      this.look += (o.steer * 0.55 - this.look) * Math.min(1, o.dt * 5);
      this.head.position.set(chest.x + 0.1, chest.y + 0.27, chest.z); this.eyes.copy(this.head.position).add(_v.set(0.11, 0.03, 0)).applyQuaternion(p.quat).add(p.pos);
      this.head.rotation.set(0, -this.look, -0.12);
      this.stretch('neck', _a.copy(chest).add(_v.set(0.03, 0.12, 0)), this.head.position);
    } else this.drawDoll(p.doll);
  }

  /** Every part straight from its ragdoll body. */
  private drawDoll(d: Pose['doll']) {
    if (!d.length) return;
    const origin = this.root.position.copy(d[1].x);
    this.root.quaternion.identity();
    const at = (part: Part, x: number, y: number, z: number) => { const b = d[PARTS.indexOf(part)]; return V().set(x, y, z).applyQuaternion(b.q).add(b.x).sub(origin); };
    const hip = at('pelvis', 0, 0, 0), chest = at('chest', 0, 0.13, 0);
    this.torso.position.lerpVectors(hip, chest, 0.63);
    this.torso.quaternion.slerpQuaternions(d[0].q, d[1].q, 0.6); this.torso.scale.set(1, hip.distanceTo(chest) * 1.2, 1.42);
    this.hips.position.copy(hip); this.hips.quaternion.copy(d[0].q); this.hips.scale.set(0.13, 0.13, 0.17);
    this.head.position.copy(d[2].x).sub(origin); this.head.quaternion.copy(d[2].q);
    this.stretch('neck', at('chest', 0.02, 0.24, 0), this.head.position);
    for (const [k, z] of [['L', -1], ['R', 1]] as const) {
      const shoulder = at('chest', 0, 0.2, 0.185 * z), elbow = at(`upper${k}`, 0, -LIMB.upper / 2, 0), wrist = at(`fore${k}`, 0, -LIMB.fore / 2, 0);
      this.shoulders[z < 0 ? 0 : 1].position.copy(shoulder);
      this.stretch('upper' + k, shoulder, elbow);
      this.stretch('fore' + k, elbow, wrist);
      this.stretch('hand' + k, wrist, at(`fore${k}`, 0.01, -LIMB.fore / 2 - 0.06, 0));
      const knee = at(`thigh${k}`, 0, -LIMB.thigh / 2, 0), ankle = at(`shin${k}`, 0, -LIMB.shin / 2, 0);
      this.stretch('thigh' + k, at('pelvis', 0, -0.04, 0.1 * z), knee);
      this.stretch('shin' + k, knee, ankle);
      this.stretch('foot' + k, at(`foot${k}`, -0.08, -0.01, 0), at(`foot${k}`, 0.11, -0.025, 0));
    }
  }

  private pose(hip: THREE.Vector3, chest: THREE.Vector3, gl: THREE.Vector3, gr: THREE.Vector3, fl: THREE.Vector3, fr: THREE.Vector3) {
    const spine = _s.copy(chest).sub(hip), len = spine.length();
    _q.setFromUnitVectors(UP, spine.normalize());
    this.torso.position.lerpVectors(hip, chest, 0.63);
    this.torso.quaternion.copy(_q); this.torso.scale.set(1, len * 1.2, 1.42);
    this.hips.position.copy(hip); this.hips.quaternion.copy(_q); this.hips.scale.set(0.13, 0.13, 0.17);
    for (const [s, hand, foot, k] of [[-1, gl, fl, 'L'], [1, gr, fr, 'R']] as const) {
      const sh = _sh.copy(chest).add(_v.set(0.0, 0.07, 0.185 * s));
      this.shoulders[s < 0 ? 0 : 1].position.copy(sh);
      const elbow = ik(sh, hand, 0.31, 0.29, _pole.set(-0.45, -0.1, 1.0 * s), _e);
      this.stretch('upper' + k, sh, elbow);
      this.stretch('fore' + k, elbow, hand);
      this.stretch('hand' + k, hand, _v.copy(hand).add(_v2.set(0.01, 0, 0.05 * s)));
      const hj = _sh.copy(hip).add(_v.set(0.02, -0.03, 0.1 * s));
      const ankle = _ank.copy(foot).add(_v.set(-0.06, 0.07, 0));
      const knee = ik(hj, ankle, 0.45, 0.45, _pole.set(1, 0.35, 0.28 * s), _e);
      this.stretch('thigh' + k, hj, knee);
      this.stretch('shin' + k, knee, ankle);
      this.stretch('foot' + k, _v.copy(ankle).add(_v2.set(-0.03, -0.03, 0)), _v2.copy(foot).add(_pole.set(0.13, 0.005, 0.01 * s)));
    }
  }

  private stretch(name: string, a: THREE.Vector3, b: THREE.Vector3) {
    const m = this.limbs[name], d = _d.copy(b).sub(a), l = Math.max(d.length(), 0.01);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.scale.set(1, l, 1);
    m.quaternion.setFromUnitVectors(UP, d.divideScalar(l));
  }
}

/** Two-bone IK: joint position between a and b, bent toward `pole`. */
function ik(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3) {
  const d = _d.copy(b).sub(a);
  const len = THREE.MathUtils.clamp(d.length(), 0.05, (l1 + l2) * 0.999);
  d.normalize();
  const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(l1 * l1 - x * x, 0));
  pole.addScaledVector(d, -pole.dot(d)).normalize();
  return out.copy(a).addScaledVector(d, x).addScaledVector(pole, h);
}

const _m = V(), _hip = V(), _chest = V(), _v = V(), _v2 = V(), _a = V(), _fl = V(), _fr = V(), _s = V(), _sh = V(), _e = V(), _pole = V(), _d = V(), _ank = V();
const _q = new THREE.Quaternion();
