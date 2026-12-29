import { expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { CameraRig, LENS, VIEWS } from '../src/render/cameras';
import { Pose } from '../src/render/pose';
import { GARAGE } from '../src/garage/setup';
import { seat } from '../src/physics/seat';
import { BIKES } from '../src/physics/specs';
import { RiderModel2 } from '../src/render/rider2';
import { RiderModel, sitBack } from '../src/render/riderModel';
import { fnWorld, rig } from './helpers';

it('has a first person, close and far view, and each one shows the bike or sees ahead', () => {
  const names = VIEWS.map((v) => v.name); for (const n of ['Normal', 'Close', 'Far', 'First person']) expect(names).toContain(n);
  const { b, run, roll } = rig(0); roll(8, 2); run(0.2);
  const cam = new PerspectiveCamera(60, 1.5, 0.08, 1000), r = new CameraRig(cam, fnWorld()), pose = new Pose(); pose.capture(b);
  const away: Record<string, number> = {};
  VIEWS.forEach((v, i) => {
    r.view = i; r.snap(); for (let q = 0; q < 60; q++) r.update(b, pose, 1 / 60);
    cam.updateMatrixWorld(); away[v.name] = cam.position.distanceTo(pose.pos);
    const at = v.first ? new Vector3(pose.pos.x + 20, 0.5, pose.pos.z) : pose.pos.clone(), s = at.project(cam);
    expect(Math.abs(s.x), v.name).toBeLessThan(0.8); expect(Math.abs(s.y), v.name).toBeLessThan(0.95); expect(s.z, v.name).toBeLessThan(1);
  });
  expect(away.Close).toBeLessThan(away.Normal); expect(away.Normal).toBeLessThan(away.Far); expect(away['First person']).toBeLessThan(1.6);
});

it('the field of view slider widens and narrows every view', () => {
  const { b, run } = rig(0); run(0.2);
  const cam = new PerspectiveCamera(60, 1.5, 0.08, 1000), r = new CameraRig(cam, fnWorld()), pose = new Pose(); pose.capture(b);
  const at = (wider: number, i: number) => { LENS.wider = wider; r.view = i; for (let q = 0; q < 240; q++) r.update(b, pose, 1 / 60); return cam.fov; };
  VIEWS.forEach((_, i) => { const mid = at(0, i); expect(at(20, i)).toBeCloseTo(mid + 20, 0); expect(at(-20, i)).toBeCloseTo(mid - 20, 0); });
  LENS.wider = 0;
});

it('first person stays in the rider\'s head through a crash', () => {
  const { b, run } = rig(0, fnWorld((x) => (x < 30 ? 0 : 2.5))), cam = new PerspectiveCamera(60, 1.5, 0.08, 1000), pose = new Pose();
  const r = new CameraRig(cam, fnWorld()); r.view = VIEWS.findIndex((v) => v.first);
  let seen = 0;
  run(9, (_, i, m) => {
    i.throttle = 0.6; if (m.drive.rpm > 7000) m.drive.shift(1, m.wheels[1].omega);
    pose.capture(m); r.update(m, pose, 1 / 120);
    if (m.ragdoll) { seen++; expect(cam.position.distanceTo(m.ragdoll.bodies[2].x)).toBeLessThan(0.45); }
  });
  expect(b.crashed).not.toBe(''); expect(seen).toBeGreaterThan(100);
});

it.each([0, 1, 2])('first person stays in front of the rider\'s own chest and neck on bike %i, however they lean', (bike) => {
  const { b, run } = rig(bike); run(0.2); const spec = BIKES[bike], rest = new Vector3(spec.rider.pos[0] - spec.com[0], spec.rider.pos[1] - spec.com[1], 0);
  for (const model of [new RiderModel(spec), new RiderModel2(spec, GARAGE.rider, 0.5)]) for (const [x, y, z] of [[0, 0, 0], [0.2, -0.05, 0], [-0.37, -0.05, 0], [0, -0.24, 0], [0.2, -0.24, 0], [0.2, -0.05, 0.25]]) {
    const cam = new PerspectiveCamera(60, 1.5, 0.08, 1000), r = new CameraRig(cam, fnWorld()), pose = new Pose(); r.view = VIEWS.findIndex((v) => v.first); pose.capture(b);
    const m = rest.clone().add(new Vector3(x, y, z)); pose.rider.copy(m).applyQuaternion(pose.quat).add(pose.pos);
    model.headVisible = false; model.update(pose, { grips: [new Vector3(0.18, 0.66, -0.35), new Vector3(0.18, 0.66, 0.35)] }, { attached: true, feet: 0, push: 0, steer: 0, dt: 1 / 60 }); r.update(b, pose, 1 / 60, model.eyes);
    const hip = new Vector3(), chest = new Vector3(); seat(spec, sitBack(spec, m), hip, chest); const eye = cam.position.clone().sub(pose.pos).applyQuaternion(pose.quat.clone().conjugate());
    expect(eye.x - chest.x).toBeGreaterThan(0.18); expect(eye.y - chest.y).toBeGreaterThan(0.2); expect(Math.abs(eye.z - chest.z)).toBeLessThan(0.05);
  }
});
