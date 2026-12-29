import * as THREE from 'three';
import { enhance } from '../graphics/materials';
import { mulberry } from './demoTrack';

export const stoneMaterial = () => enhance(new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }), 'plain');
let shared: THREE.BufferGeometry | undefined;
/** Low stones set into the ground, shaped to the bump each makes so wheels roll over what you see. Four numbers each: x, z, radius, height of the bump. */
export function stoneMesh(list: Float32Array, ground: (x: number, z: number) => number, /** Share this instead of making new ones, for many small heaps. */ mat?: THREE.Material) {
  const n = list.length / 4, rnd = mulberry(mat ? Math.abs(Math.round(list[0] * 31 + list[1])) + 1 : 7), g = mat ? (shared ??= pebble(1)) : pebble(2);
  const mesh = new THREE.InstancedMesh(g, mat ?? stoneMaterial(), n), o = new THREE.Object3D(), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const [x, z, r, h] = list.subarray(i * 4, i * 4 + 4);
    o.position.set(x, ground(x, z) - h, z); o.rotation.set(0, rnd() * 6.28, 0); o.scale.set(r * 1.05, h * 1.22, r * 0.92); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, c.setHex(0x8f897d).multiplyScalar(0.7 + rnd() * 0.5));
  }
  mesh.castShadow = mesh.receiveShadow = true; mesh.computeBoundingSphere();
  return mesh;
}
/** A rough lump, finer with more `detail`. */
function pebble(detail: number) {
  const rnd = mulberry(7), g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, at = new Map<string, number>();
  for (let i = 0; i < p.count; i++) { // the same corner always moves the same way, so no gaps open up
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join(); let k = at.get(key); if (k === undefined) at.set(key, (k = 0.88 + rnd() * 0.22));
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * (0.94 + (k - 0.88) * 0.4), p.getZ(i) * k);
  }
  g.computeVertexNormals(); return g;
}
