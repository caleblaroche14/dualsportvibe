// Grows what lives in the wild between the trees, and packs it into src/world/life/life.bin:
//   animals  threejs-procedural-animals (MIT, Majid Manzarpour): sculpted, then its walking, running and grazing recorded
//   rocks    SeedRock (MIT, SeedRock contributors)
//   ferns, leafy plants, fallen logs   jungle-trail (MIT, StarKnightt)
//   flowers, mushrooms, stumps         low-poly-asset-packs (CC0, flo-bit)
// and thins it all with meshoptimizer (MIT, Arseny Kapoulkine). Only needed again to change something: npm run life
// The libraries are fetched at fixed versions into a temporary folder. None of them ships with the game.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MeshoptSimplifier } from 'meshoptimizer';
import * as THREE from 'three';

const LIBS = process.argv[2] ?? join(tmpdir(), 'dualsport-life');
const FROM = {
  animals: ['majidmanzarpour/threejs-procedural-animals', 'c95ae49346aa8e140a924376cec6cf0073d99512'],
  rocks: ['reed-soul/SeedRock', 'ba753d551db27356f650e82af07ba095e4bbd605'],
  plants: ['StarKnightt/jungle-trail', '89820b205d515dbbc1fc084b532d5d7e289ab5b1'],
  small: ['flo-bit/low-poly-asset-packs', '61bbdb032e079c7276a6558cbedc3ef1ea8b1575'],
};
mkdirSync(LIBS, { recursive: true });
if (!existsSync(join(LIBS, 'node_modules'))) symlinkSync(join(process.cwd(), 'node_modules'), join(LIBS, 'node_modules'));
for (const [name, [repo, rev]] of Object.entries(FROM)) {
  const dir = join(LIBS, name), git = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'ignore', 'inherit'] }); if (existsSync(dir)) continue;
  console.log('fetching', repo); mkdirSync(dir); git('init', '-q'); git('remote', 'add', 'origin', `https://github.com/${repo}`); git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', rev); git('checkout', '-q', rev);
}
const load = (p) => import(pathToFileURL(join(LIBS, p)).href);
// A cow stretching for grass goes down on its knees. Have it lower its neck instead, as the library's horse does.
const cow = join(LIBS, 'animals/src/species/cow/behaviour.js'), was = readFileSync(cow, 'utf8'), bite = '    const c = (eat.t * 0.9) % 1;\n'; if (!was.includes('P.headReach *=')) { if (!was.includes(bite)) throw new Error('The cow has changed'); writeFileSync(cow, was.replace(bite, `    P.headReach *= 1 - w * 0.85;\n${bite}`)); }
const { createAnimal } = await load('animals/src/index.js'), rocks = await load('rocks/src/api/seedrock.js'), plants = await load('plants/src/world/plants.js');
await MeshoptSimplifier.ready;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, mix3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t)), hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const random = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** A shape being put together. col: linear colour and how much it sways. bone: four bones and weights a point, for animals. */
const shape = () => ({ pos: [], nor: [], col: [], idx: [], bone: [], weight: [] });
function join_(...list) { const o = shape(); for (const s of list) { const n = o.pos.length / 3; for (const k of ['pos', 'nor', 'col', 'bone', 'weight']) for (const v of s[k]) o[k].push(v); for (const i of s.idx) o.idx.push(i + n); } return o; }
/** Fewer triangles, keeping the outline, the light and the colours. */
function thin(s, tris, slack = 0.03) {
  if (s.idx.length / 3 <= tris) return s; const n = s.pos.length / 3, attr = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { attr[i * 6 + a] = s.nor[i * 3 + a]; attr[i * 6 + 3 + a] = Math.sqrt(s.col[i * 4 + a]); }
  let [idx] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(s.idx), new Float32Array(s.pos), 3, attr, 6, [0.25, 0.25, 0.25, 0.7, 0.7, 0.7], null, tris * 3, slack, []);
  if (idx.length > tris * 3.6 && idx.length < 6000) [idx] = MeshoptSimplifier.simplifySloppy(new Uint32Array(s.idx), new Float32Array(s.pos), 3, null, tris * 3, 0.5);
  else if (idx.length > tris * 3.6) [idx] = MeshoptSimplifier.simplify(new Uint32Array(s.idx), new Float32Array(s.pos), 3, tris * 3, 0.2, ['Prune']);
  const o = shape(), map = new Map(); for (const i of idx) { let q = map.get(i); if (q === undefined) { map.set(i, (q = o.pos.length / 3)); for (const [k, w] of [['pos', 3], ['nor', 3], ['col', 4], ['bone', 4], ['weight', 4]]) for (let a = 0; a < w && s[k].length; a++) o[k].push(s[k][i * w + a]); } o.idx.push(q); }
  return o;
}
/** Join up points in the same place, so there is a surface to thin rather than loose triangles. */
function weld(pos, idx, normals) { const map = new Map(), P = [], N = [], I = [], at = idx.map((i) => { const k = [0, 1, 2].map((a) => Math.round(pos[i * 3 + a] * 2e3)).join() + (normals ? [0, 1, 2].map((a) => Math.round(normals[i * 3 + a] * 4)).join() : ''); let q = map.get(k); if (q === undefined) { map.set(k, (q = P.length / 3)); P.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); if (normals) N.push(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]); } return q; }); for (let i = 0; i < at.length; i += 3) if (at[i] !== at[i + 1] && at[i + 1] !== at[i + 2] && at[i] !== at[i + 2]) I.push(at[i], at[i + 1], at[i + 2]); return { P, N, I }; }
function normalsOf(P, I) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return Array.from(g.attributes.normal.array); }

const out = { things: {}, beasts: {} }, parts = []; let at = 0;
const push = (b) => { const o = at; parts.push(b); at += b.length; const pad = (4 - (at % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); at += pad; } return o; };
function pack(s) {
  const n = s.pos.length / 3, size = s.pos.reduce((m, v) => Math.max(m, Math.abs(v)), 0) * 1.001, w = s.bone.length ? 24 : 16, b = Buffer.alloc(n * w); if (n > 65535) throw new Error('too many points');
  for (let i = 0; i < n; i++) { const o = i * w; for (let a = 0; a < 3; a++) { b.writeInt16LE(Math.round((s.pos[i * 3 + a] / size) * 32767), o + a * 2); b.writeInt8(Math.round(clamp(s.nor[i * 3 + a], -1, 1) * 127), o + 8 + a); b.writeUInt8(Math.round(Math.sqrt(clamp(s.col[i * 4 + a])) * 255), o + 12 + a); } b.writeUInt8(Math.round(clamp(s.col[i * 4 + 3]) * 255), o + 15);
    if (w === 24) { const q = [0, 1, 2, 3].map((a) => Math.round(s.weight[i * 4 + a] * 255)); q[0] += 255 - q.reduce((x, y) => x + y); for (let a = 0; a < 4; a++) { b.writeUInt8(s.bone[i * 4 + a], o + 16 + a); b.writeUInt8(q[a], o + 20 + a); } } }
  return { size, n, at: push(b), idx: push(Buffer.from(new Uint16Array(s.idx).buffer)), tris: s.idx.length / 3 };
}
const add = (name, near, far) => { (out.things[name] ??= []).push([pack(near), pack(far)]); console.log(name.padEnd(9), near.idx.length / 3, far.idx.length / 3, 'triangles'); };

// ---------------------------------------------------------------- rocks
const MOSS = hex(0x55662c), LICHEN = hex(0xa8a98c), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A closed ball drawn in onto a shape from every side. The shapes themselves have a gap down one seam. */
function wrap(g) {
  g.computeBoundingBox(); const mid = g.boundingBox.getCenter(new THREE.Vector3()), mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster(), { P, I } = weld(...((q) => [q, Array.from({ length: q.length / 3 }, (_, i) => i)])(new THREE.IcosahedronGeometry(1, 20).attributes.position.array)), n = P.length / 3, R = new Float32Array(n), dir = new THREE.Vector3();
  for (let i = 0; i < n; i++) { ray.set(mid, dir.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).normalize()); R[i] = ray.intersectObject(mesh).at(-1)?.distance ?? 0; }
  for (let go = 0; go < 60 && R.includes(0); go++) { const sum = new Float32Array(n), k = new Uint8Array(n); for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) for (const o of [I[t + (e + 1) % 3], I[t + (e + 2) % 3]]) if (R[o]) { sum[I[t + e]] += R[o]; k[I[t + e]]++; } for (let i = 0; i < n; i++) if (!R[i] && k[i]) R[i] = sum[i] / k[i]; }
  return { P: P.map((v, i) => v * R[Math.floor(i / 3)] + mid.getComponent(i % 3)), I };
}
/** SeedRock gives the body; its cracks and grain live in its materials, which stay behind, so faces are split off here and the colour is painted on. */
function rock(kind, seed, stone, tris) {
  const g = rocks.generate({ species: kind, seed }).geometry; const { P, I } = wrap(g), r = random(seed * 91 + kind.length), n = P.length / 3; let wide = 0, low = 1e9, high = -1e9;
  for (let i = 0; i < n; i++) { wide = Math.max(wide, Math.hypot(P[i * 3], P[i * 3 + 2])); low = Math.min(low, P[i * 3 + 1]); high = Math.max(high, P[i * 3 + 1]); }
  const cuts = Array.from({ length: 22 }, () => { const y = r() * 1.7 - 0.7, a = r() * 6.283, w = Math.sqrt(Math.max(0, 1 - y * y)); return [[Math.cos(a) * w, y, Math.sin(a) * w], 0.62 + r() * 0.26]; }), half = (high - low) / 2 / wide, waves = Array.from({ length: 6 }, () => [r() * 6, r() * 6, r() * 6, r() * 6.28]), wave = (p, k) => waves.reduce((a, w) => a + Math.sin(k * (p[0] * w[0] + p[1] * w[1] + p[2] * w[2]) + w[3]), 0) / 6;
  for (let i = 0; i < n; i++) {
    const p = [P[i * 3] / wide, (P[i * 3 + 1] - low) / wide - half, P[i * 3 + 2] / wide]; for (const [q, d] of cuts) { const over = dot(p, q) - d; if (over > 0) for (let a = 0; a < 3; a++) p[a] -= q[a] * over * 0.94; }
    const k = 1 + 0.035 * wave(p, 2.6); P[i * 3] = p[0] * k; P[i * 3 + 1] = p[1] * k + half * 0.4; P[i * 3 + 2] = p[2] * k; // a third of it is under the ground
  }
  const [slim] = MeshoptSimplifier.simplify(new Uint32Array(I), new Float32Array(P), 3, tris * 3, 0.2), N = normalsOf(P, Array.from(slim)), s = shape();
  // Each face keeps most of its own light, so it reads as broken stone and not as a pillow.
  for (let f = 0; f < slim.length; f += 3) {
    const v = [0, 1, 2].map((k) => P.slice(slim[f + k] * 3, slim[f + k] * 3 + 3)), e = [0, 1, 2].map((a) => v[1][a] - v[0][a]), h = [0, 1, 2].map((a) => v[2][a] - v[0][a]), flat = [e[1] * h[2] - e[2] * h[1], e[2] * h[0] - e[0] * h[2], e[0] * h[1] - e[1] * h[0]], L = Math.hypot(...flat) || 1, own = 0.93 + r() * 0.14;
    for (let k = 0; k < 3; k++) {
      const p = v[k], m = [0, 1, 2].map((a) => (flat[a] / L) * 0.7 + N[slim[f + k] * 3 + a] * 0.3), M = Math.hypot(...m) || 1, q = wave(p, 1), fine = wave(p, 5); s.idx.push(s.pos.length / 3); s.pos.push(...p); s.nor.push(...m.map((x) => x / M));
      let c = stone.map((x) => x * own * (0.86 + 0.22 * q + 0.16 * fine)); c = mix3(c, LICHEN, clamp(q + fine * 1.4 - 0.35) * 0.6); c = mix3(c, MOSS, clamp((m[1] / M - 0.45) * 1.5 + q * 1.2 + fine * 0.5 - 0.3) * 0.6); s.col.push(...c.map((x) => x * mix(0.5, 1, clamp((p[1] + 0.02) / 0.22))), 0);
    }
  }
  return s;
}
// They stand in for the V4 forest's boulders, so they are made to the size those are: half a metre across the middle, and what a wheel hits is set in trees.ts.
for (const [k, seed, c] of [['granite', 11, hex(0x9a938a)], ['limestone', 5, hex(0x8b8d8c)]]) { const [near, far] = [560, 110].map((tris) => { const s = rock(k, seed, c, tris); for (let i = 0; i < s.pos.length; i++) s.pos[i] *= i % 3 === 1 ? 0.62 : 0.58; return s; }); add('boulder', near, far); }

// ---------------------------------------------------------------- plants
const DRY = hex(0x8a6a38), PUNK = hex(0x9c7a50), DARK = hex(0x3a2c20), BARK = hex(0x6b5644), GREEN = hex(0x5f7a34);
/** Their leaves are cut to shape already, so each point only needs a colour: darker at the heart, dry where it is dying back. */
function leaves(g, tint, sway) {
  const s = shape(); if (!g) return s; const p = g.attributes; s.pos = Array.from(p.position.array); s.nor = Array.from(p.normal.array); s.idx = Array.from(g.index.array);
  for (let i = 0; i < p.position.count; i++) { const id = p.aSurf.getY(i), occ = p.aSurf.getX(i), f = p.aFlex.getX(i), c = mix3(tint.map((v, a) => v * (0.78 + 0.44 * ((id * [3.1, 5.7, 7.3][a]) % 1)) ), DRY, clamp(p.aDead.getX(i)) * 0.85); s.col.push(...c.map((v) => v * (0.35 + 0.65 * occ) * (0.5 + 0.6 * clamp(f))), clamp(f) * sway); }
  return s;
}
function wood(g, bark, sway = 0) {
  const s = shape(); if (!g) return s; const p = g.attributes; s.pos = Array.from(p.position.array); s.nor = Array.from(p.normal.array); s.idx = Array.from(g.index.array);
  for (let i = 0; i < p.position.count; i++) { const occ = p.aSurf.getX(i), m = p.aSurf.getY(i), x = s.pos[i * 3], y = s.pos[i * 3 + 1], z = s.pos[i * 3 + 2], q = 0.5 + 0.25 * Math.sin(x * 9 + y * 31 + z * 23) + 0.25 * Math.sin(x * 3.7 - y * 53 + z * 47); let c = mix3(bark, DARK, 0.55 * q); c = m > 0 ? mix3(c, GREEN, clamp(m * 1.1)) : mix3(c, PUNK, clamp(-m)); s.col.push(...c.map((v) => v * (0.3 + 0.75 * occ)), clamp(p.aFlex.getX(i)) * sway); }
  return s;
}
const plant = (name, make, count, tint, near, far, o = {}) => { for (let v = 0; v < count; v++) { const [a, b] = [0, 1].map((lod) => { const g = make(plants.makeRng((o.seed ?? 500) + v * 37), o.scale ?? 1, lod, o.vi?.[v] ?? v); return [leaves(g.leaf, tint, o.sway ?? 1), wood(g.wood, o.bark ?? BARK, o.sway ?? 1)]; }); add(name, join_(thin(b[0], near), thin(b[1], o.wood ?? 120)), join_(thin(b[0], far, 0.5), thin(b[1], (o.wood ?? 120) * 0.35, 0.3))); } };
plant('fern', plants.fern, 3, hex(0x3d7d3a), 900, 300, { vi: [0, 0, 3], scale: 0.85 });
plant('leafy', plants.broadleaf, 2, hex(0x43802f), 420, 150, { vi: [1, 3], scale: 0.7 });
// Fallen trunks lie along x. Their leaf litter is left out: ours lies on grass.
for (let v = 0; v < 4; v++) { const g = plants.log(plants.makeRng(900 + v * 53), 1, 0), s = wood(g.wood, BARK); let half = 0, thick = 0; for (let i = 0; i < s.pos.length; i += 3) { half = Math.max(half, Math.abs(s.pos[i])); thick = Math.max(thick, s.pos[i + 1]); } add('log', thin(s, 760), thin(s, 160, 0.3)); (out.logs ??= []).push([half, thick]); }

// ---------------------------------------------------------------- flowers, mushrooms, stumps
function glb(name) {
  const b = readFileSync(join(LIBS, 'small/nature-pack/glb', `${name}.glb`)), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), body = 28 + n, read = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType], len = a.count * { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type], from = body + (v.byteOffset ?? 0) + (a.byteOffset ?? 0); return new T(b.buffer.slice(b.byteOffset + from, b.byteOffset + from + len * T.BYTES_PER_ELEMENT)); };
  const list = [], walk = (i, up) => { const q = j.nodes[i], m = new THREE.Matrix4().compose(new THREE.Vector3(...(q.translation ?? [0, 0, 0])), new THREE.Quaternion(...(q.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(q.scale ?? [1, 1, 1]))).premultiply(up); if (q.mesh !== undefined) for (const p of j.meshes[q.mesh].primitives) list.push([p, m]); for (const c of q.children ?? []) walk(c, m); }; for (const i of j.scenes[0].nodes) walk(i, new THREE.Matrix4());
  return list.map(([p, m]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(read(p.attributes.POSITION), 3)); g.setAttribute('normal', new THREE.BufferAttribute(read(p.attributes.NORMAL), 3)); g.applyMatrix4(m); const mat = j.materials[p.material]; return { name: mat.name, pos: g.attributes.position.array, nor: g.attributes.normal.array, idx: Array.from(read(p.indices)) }; });
}
/** `paint`: material name, place and size to a colour; `tall`: height to make it (m). */
function small(name, tall, paint, sway = 0, tris = 1e9) {
  const list = glb(name), top = Math.max(...list.map((p) => p.pos.reduce((m, v, i) => (i % 3 === 1 ? Math.max(m, v) : m), 0))), k = tall / top;
  return join_(...list.map((p) => { const { P, I } = weld(p.pos.map((v) => v * k), p.idx), N = normalsOf(P, I), s = shape(); s.pos = P; s.nor = N; s.idx = I; for (let i = 0; i < P.length / 3; i++) { const y = P[i * 3 + 1] / tall; s.col.push(...paint(p.name, y, Math.hypot(P[i * 3], P[i * 3 + 2]) / tall, N[i * 3 + 1]), clamp(y) * sway); } return thin(s, Math.round(tris * p.idx.length / list.reduce((a, q) => a + q.idx.length, 0)), 0.6); }));
}
const spread = (s, spots) => join_(...spots.map(([x, z, k, t]) => { const c = shape(), C = Math.cos(t), S = Math.sin(t); c.idx = s.idx; c.col = s.col; for (let i = 0; i < s.pos.length; i += 3) { c.pos.push((s.pos[i] * C - s.pos[i + 2] * S) * k + x, s.pos[i + 1] * k, (s.pos[i] * S + s.pos[i + 2] * C) * k + z); c.nor.push(s.nor[i] * C - s.nor[i + 2] * S, s.nor[i + 1], s.nor[i] * S + s.nor[i + 2] * C); } return c; }));
const patch = (seed, n, r0) => { const r = random(seed); return Array.from({ length: n }, () => { const a = r() * 6.28, d = r0 * Math.sqrt(r()); return [Math.cos(a) * d, Math.sin(a) * d, 0.7 + r() * 0.55, r() * 6.28]; }); };
const STEM = hex(0x55752f);
for (const [file, petals, tall] of [['flower_1', { Red: 0xc23a2c }, 0.4], ['flower_1', { Red: 0xe2963a }, 0.36], ['flower_2', { Yellow: 0xe9b62c, Black: 0x3a2618 }, 0.52], ['flower_2', { Yellow: 0xf0ece0, Black: 0xd9a42c }, 0.34], ['flower_3', { Purple: 0x8a5cc0, Blue: 0x5a62c8 }, 0.46], ['flower_3', { Purple: 0xd884a8, Blue: 0xe6d8e6 }, 0.42]]) {
  const paint = (m, y) => (petals[m] ? hex(petals[m]) : STEM).map((v) => v * (0.5 + 0.55 * clamp(y))), s = small(file, tall, paint, 0.8, 130), f = small(file, tall, paint, 0.8, 44); add('flower', spread(s, patch(file.length + tall * 100, 7, 0.55)), spread(f, patch(file.length + tall * 100, 7, 0.55)));
}
for (const [file, cap, tall, n] of [['mushroom_5', 0xb8402a, 0.17, 3], ['mushroom_group_1', 0x8a5a34, 0.14, 2], ['mushroom_3', 0x9a6a3c, 0.12, 6], ['mushroom_1', 0xd09a3c, 0.1, 7]]) { const s = small(file, tall, (m, y) => (m === 'White' ? hex(0xd8cdb4) : hex(cap)).map((v) => v * (0.55 + 0.45 * clamp(y)))); add('mushroom', spread(s, patch(tall * 1000, n, 0.32)), spread(thin(s, 24, 0.5), patch(tall * 1000, n, 0.32))); }
for (const [file, tall] of [['tree_stump_1', 0.55], ['tree_stump_2', 0.42], ['tree_stump_3', 0.6]]) { const s = small(file, tall, (m, y, d, up) => m === 'trunk_inner' ? mix3(hex(0xb08a5a), hex(0x8a6640), 0.5 + 0.5 * Math.sin(d * 60)) : mix3(BARK.map((v) => v * (0.5 + 0.5 * y)), MOSS, clamp(up * 1.3 - 0.2) * 0.8)); add('stump', s, s); }

// ---------------------------------------------------------------- animals
const STEPS = 20;
/** `clips`: what each does, at the speed (m/s) it is recorded at. */
const BEASTS = {
  doe: ['deer', { seed: 2, sex: 'female', age: 'adult', variant: 'summer' }, 'walk', 'gallop'], buck: ['deer', { seed: 5, sex: 'male', age: 'adult', variant: 'winter' }, 'walk', 'gallop'], fawn: ['deer', { seed: 8, age: 'juvenile', variant: 'summer' }, 'walk', 'gallop'],
  fox: ['fox', { seed: 1, age: 'adult' }, 'trot', 'gallop'], rabbit: ['rabbit', { seed: 1, age: 'adult' }, 'halfbound', 'bound'], boar: ['boar', { seed: 3, age: 'adult' }, 'walk', 'gallop'], bear: ['bear', { seed: 2, age: 'adult' }, 'walk', 'gallop'],
  cow: ['cow', { seed: 1, age: 'adult' }, 'walk', 'canter'], cow2: ['cow', { seed: 6, age: 'adult' }, 'walk', 'canter'], sheep: ['sheep', { seed: 2, age: 'adult' }, 'walk', 'gallop'], horse: ['horse', { seed: 3, age: 'adult' }, 'walk', 'gallop'],
};
const DT = 1 / 120;
async function beast(name, [species, o, slow, fast]) {
  const make = () => createAnimal(species, { ...o, quality: 'crowd', worker: false }), a0 = await make(), d = a0.data, bones = d.bones.length, gears = a0.gears;
  const pick = (g) => gears[g] ?? Object.values(gears).at(g === slow ? 0 : -1), pose = (a) => { const root = new THREE.Matrix4().makeRotationY(a.heading).setPosition(a.position.x, 0, a.position.z).invert(), m = new THREE.Matrix4(), f = new Float32Array(bones * 12); a.render.skeleton.bones.forEach((b, i) => { m.multiplyMatrices(root, b.matrixWorld).multiply(a.render.skeleton.inverses[i]); const e = m.elements; f.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]], i * 12); }); return f; };
  const gap = (x, y) => { let s = 0; for (let i = 0; i < x.length; i++) s += (x[i] - y[i]) ** 2; return s; };
  /** Record until the pose comes round again, then keep one whole turn of it. */
  const record = async (start, settle, least, most) => {
    const a = await make(); start(a); for (let t = 0; t < settle; t += DT) a.update(DT); const n0 = Math.round(most / DT) * 2, film = [], way = []; for (let i = 0; i < n0; i++) { a.update(DT); film.push(pose(a)); way.push(Math.hypot(a.position.x, a.position.z)); }
    let best = [Infinity, 0, 0]; for (let s = Math.ceil(most * 0.3 / DT); s < n0 / 2; s += 6) for (let n = Math.round(least / DT); n <= most / DT && s + n + 2 < n0; n++) { const e = gap(film[s], film[s + n]) + gap(film[s + 2], film[s + n + 2]); if (e < best[0]) best = [e, s, n]; }
    const [e, s, n] = best, frames = Array.from({ length: STEPS }, (_, k) => { const u = (k / STEPS) * n, i = Math.floor(u), f = u - i, w = Math.max(0, (k / STEPS - 0.8) / 0.2), now = film[s + i].map((v, q) => mix(v, film[s + i + 1][q], f)); if (w && s + i - n >= 0) return now.map((v, q) => mix(v, film[s + i - n][q], w)); return now; });
    a.dispose(); return { frames, time: n * DT, dist: way[s + n] - way[s], error: Math.sqrt(e / bones) };
  };
  const clips = [await record(() => {}, 1.5, 2.2, 3.4), await record((a) => { void a.play('eat', { duration: 60, hold: true }); }, 3.5, 1.8, 3.4), await record((a) => a.move({ speed: pick(slow), heading: 0 }), 3, 0.25, 2), await record((a) => a.move({ speed: pick(fast), heading: 0 }), 4, 0.15, 1.2)];
  const s = shape(), eyes = d.eyes, tone = [0.9, 0.915, 0.935]; s.pos = Array.from(d.pos); s.nor = Array.from(d.nrm); s.idx = Array.from(d.index); s.bone = Array.from(d.skinIndex); s.weight = Array.from(d.skinWeight);
  for (let i = 0; i < d.nV; i++) { const id = Math.round(d.tint[i * 4 + 3]), w = clamp(d.pat[i * 4 + 3]) * (d.coat[i * 4] < 0 ? 1 : 0); let c = [0, 1, 2].map((q) => mix(d.tint[i * 4 + q], d.pat[i * 4 + q], w) * tone[q]); if (id === 1) c = [0.05, 0.042, 0.04]; if (id === 2) c = [0.02, 0.018, 0.016]; s.col.push(...c, 0); const sum = s.weight.slice(i * 4, i * 4 + 4).reduce((x, y) => x + y, 0) || 1; for (let q = 0; q < 4; q++) s.weight[i * 4 + q] /= sum; }
  // Eyes: a dark bead on the head for each.
  const beads = eyes.map((e) => { const g = new THREE.IcosahedronGeometry(e.spec.r * (e.scale || 1) * 1.04, 1), b = shape(), n = g.attributes.position.count, bone = d.bones.findIndex((q) => q.name === e.bone); for (let i = 0; i < n; i++) { b.pos.push(...[0, 1, 2].map((q) => g.attributes.position.array[i * 3 + q] + e.c[q])); b.nor.push(...g.attributes.normal.array.slice(i * 3, i * 3 + 3)); b.col.push(0.012, 0.009, 0.007, 0); b.bone.push(Math.max(0, bone), 0, 0, 0); b.weight.push(1, 0, 0, 0); b.idx.push(i); } return b; });
  const near = join_(thin(s, 3400, 0.02), ...beads), far = thin(s, 700, 0.08), film = new Uint16Array(clips.length * STEPS * bones * 12); clips.forEach((c, k) => c.frames.forEach((f, q) => f.forEach((v, i) => { film[(k * STEPS + q) * bones * 12 + i] = THREE.DataUtils.toHalfFloat(v); })));
  let tall = 0, long = 0; for (let i = 0; i < s.pos.length; i += 3) { tall = Math.max(tall, s.pos[i + 1]); long = Math.max(long, Math.abs(s.pos[i + 2])); }
  out.beasts[name] = { lods: [pack(near), pack(far)], bones, steps: STEPS, film: push(Buffer.from(film.buffer)), tall, long, clips: clips.map((c) => ({ time: c.time, dist: c.dist })) };
  console.log(name.padEnd(9), near.idx.length / 3, far.idx.length / 3, 'triangles;', clips.map((c, i) => `${['stand', 'graze', slow, fast][i]} ${c.time.toFixed(2)} s ${(c.dist / c.time).toFixed(1)} m/s, off by ${c.error.toFixed(3)}`).join('; ')); a0.dispose();
}
for (const [name, o] of Object.entries(BEASTS)) await beast(name, o);

const head = Buffer.from(JSON.stringify(out)), pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32), size = Buffer.alloc(4); size.writeUInt32LE(head.length + pad.length);
const all = Buffer.concat([size, head, pad, ...parts]); writeFileSync('src/world/life/life.bin', all); console.log((all.length / 1e6).toFixed(2), 'MB');
