import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BIKE_PARTS, painted, plain, readBike, readRider, RIDER_PARTS, riderColours } from '../src/garage/setup';
import { BIKES } from '../src/physics/specs';
import { BikeModel2 } from '../src/render/bike2';
import { Pose } from '../src/render/pose';
import { RiderModel2 } from '../src/render/rider2';

const meshes = (o: THREE.Object3D) => { const l: THREE.Mesh[] = []; o.traverse((m) => { if (m instanceof THREE.Mesh) l.push(m); }); return l; };
function sound(o: THREE.Object3D) {
  let tris = 0; for (const m of meshes(o)) { const g = m.geometry, n = g.attributes.position.count; tris += g.index!.count / 3; expect(Math.max(...(g.index!.array as Uint32Array).reduce((a, b) => (b > a[0] ? [b] : a), [0]))).toBeLessThan(n); for (const k of ['position', 'normal', 'color', 'fin']) { const a = g.attributes[k].array; let ok = true; for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) ok = false; expect(ok, k).toBe(true); } } return tris;
}
const stand = (i: number) => { const s = BIKES[i], p = new Pose(); p.pos.set(100, s.com[1], -40); p.rider.set(100 + s.rider.pos[0] - s.com[0], s.rider.pos[1], -40); p.frontX = s.front.sag; p.rearX = s.rear.sag; return p; };
describe('V2 models', () => {
  it.each([0, 1, 2])('bike %i builds with every choice of every part, in few pieces', (i) => {
    for (const [k, list] of Object.entries(BIKE_PARTS)) for (let j = 0; j < list.length; j++) { const m = new BikeModel2(BIKES[i], { parts: { [k]: j }, colours: {} }, 0.4); expect(sound(m.root)).toBeGreaterThan(5000); expect(meshes(m.root).length).toBeLessThanOrEqual(11); m.dispose(); }
    const m = new BikeModel2(BIKES[i], plain()); expect(sound(m.root)).toBeLessThan(110000); m.dispose();
  });
  it('riders build in everything, and are one mesh', () => {
    for (const [k, list] of Object.entries(RIDER_PARTS)) for (let j = 0; j < list.length; j++) { const m = new RiderModel2(BIKES[0], { parts: { [k]: j }, colours: {} }, 0.4); expect(sound(m.root)).toBeGreaterThan(5000); expect(meshes(m.root)).toHaveLength(1); m.dispose(); }
  });
  it.each([0, 1, 2])('hands stay on the grips of bike %i, whatever the bars and body do', (i) => {
    const b = new BikeModel2(BIKES[i], plain(), 0.3), r = new RiderModel2(BIKES[i], plain(), 0.3), bones = (r as any).bones as THREE.Bone[];
    for (const steer of [-0.5, 0, 0.5]) for (const [dx, dy, dz] of [[0, 0, 0], [-0.25, 0.1, 0], [0.15, 0.15, 0], [0, 0, 0.3], [0, -0.15, -0.3]]) {
      const p = stand(i); p.steer = steer; p.rider.x += dx; p.rider.y += dy; p.rider.z += dz; b.update(p, false); r.update(p, b, { attached: true, feet: 0, push: 0, steer, dt: 0.016 });
      [7, 8].forEach((k, s) => { const at = new THREE.Vector3(-0.031, -0.085, 0).applyMatrix4(bones[k].matrixWorld); expect(at.distanceTo(b.grips[s])).toBeLessThan(0.02); });
      for (const o of bones) expect(o.matrixWorld.elements.every(Number.isFinite)).toBe(true);
    }
  });
});
describe('setups', () => {
  it('keep only what makes sense, whoever sent them', () => {
    expect(readBike(null)).toEqual(plain()); expect(readBike({ parts: { exhaust: 2, light: 99, dirt: -1, junk: 1 }, colours: { main: 0x112233, frame: 'red', rim: 1e9 } })).toEqual({ parts: { exhaust: 2 }, colours: { main: 0x112233 } }); expect(readRider({ parts: 'x', colours: [1] })).toEqual(plain());
  });
  it('never change how the bike rides', () => { const s = BIKES[0], p = painted(s, { parts: { exhaust: 3 }, colours: { main: 1 } }); expect({ ...p, colors: 0, sound: 0 }).toEqual({ ...s, colors: 0, sound: 0 }); expect(p.sound.bark).toBeGreaterThan(s.sound.bark); expect(painted(s, plain())).toEqual(s); });
  it('dress the rider to match the bike until told otherwise', () => { expect(riderColours(painted(BIKES[0], { parts: {}, colours: { main: 0x123456 } }), plain()).topA).toBe(0x123456); });
});
