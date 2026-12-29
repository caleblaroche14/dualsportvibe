import * as THREE from 'three';
import { adopt, TREES } from '../../graphics/v4/trees';
import file from './life.bin?url';

/** What `tools/growLife.mjs` grew: plants and logs in a few shapes each, near and far, and animals with their movements. */
export interface Thing { near: THREE.BufferGeometry; far: THREE.BufferGeometry }
export interface Clip { /** Seconds for one round, and metres covered in it. */ time: number; dist: number }
/** `film`: three texels a bone across, a row for every step of every clip (stand, graze, walk, run). */
export interface Beast { near: THREE.BufferGeometry; far: THREE.BufferGeometry; film: THREE.DataTexture; steps: number; tall: number; long: number; clips: Clip[] }
export interface Stock { things: Record<string, Thing[]>; beasts: Record<string, Beast>; /** Half length and height of each log. */ logs: [number, number][] }
interface Packed { size: number; n: number; at: number; idx: number; tris: number }
interface Listing { things: Record<string, [Packed, Packed][]>; beasts: Record<string, { lods: [Packed, Packed]; bones: number; steps: number; film: number; tall: number; long: number; clips: Clip[] }>; logs: [number, number][] }

export function unpack(bin: ArrayBuffer): Stock {
  const n = new DataView(bin).getUint32(0, true), list = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, n))) as Listing, body = 4 + n;
  const shape = (p: Packed, bones = false) => {
    const w = bones ? 24 : 16, v = new DataView(bin, body + p.at, p.n * w), pos = new Float32Array(p.n * 3), nor = new Int8Array(p.n * 4), col = new Float32Array(p.n * 3), give = new Uint8Array(p.n), bone = new Uint8Array(bones ? p.n * 4 : 0), weight = new Uint8Array(bones ? p.n * 4 : 0);
    for (let i = 0; i < p.n; i++) { const o = i * w; for (let a = 0; a < 3; a++) { pos[i * 3 + a] = (v.getInt16(o + a * 2, true) / 32767) * p.size; nor[i * 4 + a] = v.getInt8(o + 8 + a); col[i * 3 + a] = (v.getUint8(o + 12 + a) / 255) ** 2; } give[i] = v.getUint8(o + 15); if (bones) for (let a = 0; a < 4; a++) { bone[i * 4 + a] = v.getUint8(o + 16 + a); weight[i * 4 + a] = v.getUint8(o + 20 + a); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (bones) { g.setAttribute('bone', new THREE.BufferAttribute(bone, 4)); g.setAttribute('pull', new THREE.BufferAttribute(weight, 4, true)); } else g.setAttribute('give', new THREE.BufferAttribute(give, 1, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin.slice(body + p.idx, body + p.idx + p.tris * 6)), 1)); return g;
  };
  const things = Object.fromEntries(Object.entries(list.things).map(([k, all]) => [k, all.map(([a, b]) => ({ near: shape(a), far: shape(b) }))]));
  const beasts = Object.fromEntries(Object.entries(list.beasts).map(([k, b]) => {
    const wide = b.bones * 3, high = b.steps * b.clips.length, film = new THREE.DataTexture(new Uint16Array(bin.slice(body + b.film, body + b.film + wide * high * 8)), wide, high, THREE.RGBAFormat, THREE.HalfFloatType); film.needsUpdate = true;
    return [k, { near: shape(b.lods[0], true), far: shape(b.lods[1], true), film, steps: b.steps, tall: b.tall, long: b.long, clips: b.clips }];
  }));
  return { things, beasts, logs: list.logs };
}

/** Filled in once it has arrived. The game is complete without it, so a failed download only leaves the woods quieter. */
export const LIFE: { stock?: Stock } = {};
let loading: Promise<void> | undefined;
export const loadLife = () => (loading ??= fetch(file).then((r) => { if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.arrayBuffer(); }).then((bin) => {
  const s = LIFE.stock = unpack(bin), rocks = s.things.boulder;
  // Weathered boulders for the V4 forest, before it takes its pictures.
  TREES.near.set('boulder', rocks.map((r) => adopt(r.near.toNonIndexed()))); TREES.mid.set('boulder', rocks.map((r) => adopt(r.far.toNonIndexed())));
}).catch((e) => { loading = undefined; console.warn('The animals and undergrowth didn\'t load', e); }));
