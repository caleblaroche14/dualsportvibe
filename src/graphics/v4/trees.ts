import * as THREE from 'three';
import { PHONE } from '../../phone';
import trees from './trees.bin?url';
import barkOak from './bark-oak.jpg'; import barkBirch from './bark-birch.jpg'; import barkPine from './bark-pine.jpg';
import leafAsh from './leaf-ash.png'; import leafAspen from './leaf-aspen.png'; import leafOak from './leaf-oak.png'; import leafPine from './leaf-pine.png';

/** Graphics V4's trees: grown with EZ-Tree and packed by `tools/growTrees.mjs`, plus a picture of each from eight sides for the distance. */

/** Colours the leaves of each kind come in. Trees that aren't here keep their older shape and colours. */
export const TINTS: Record<string, number[]> = {
  pine: [0x4d6b2f, 0x5b7a37, 0x47662f], spruce: [0x36573a, 0x426545, 0x2f4f38], fir: [0x3c5f33, 0x4a703a, 0x35573a], giant: [0x3f6134, 0x4d713b], larch: [0x82903a, 0xa39f3f, 0x6f8438], cypress: [0x33502d, 0x405f34], juniper: [0x587046, 0x6b7f52],
  maple: [0x5c8430, 0x729a38, 0x4e7630, 0x8a9a3a], autumn: [0xb5532f, 0xc9702f, 0xd39a3a, 0x9c4630, 0xc0652e, 0xc4a246], oak: [0x4d702b, 0x5f8133, 0x426428], birch: [0x86a53c, 0xa3b243, 0x739438], aspen: [0xd6a42c, 0xc4b038, 0xe09a22, 0xa8ac3c], snag: [0xffffff], bush: [0x54742f, 0x688538, 0x46652c], sage: [0x7d8866, 0x8f936e],
};
export interface Grown { geo: THREE.BufferGeometry; /** Half width and height of its picture (m), and which layer that is. */ wide: number; tall: number; layer: number }
/** `near` and `mid` for each kind and variant. */
export const TREES = { ready: false, near: new Map<string, THREE.BufferGeometry[]>(), mid: new Map<string, THREE.BufferGeometry[]>(), pictures: null as THREE.DataArrayTexture | null };
/** Tree pictures: colour, and which way each bit faces. Eight views side by side, a layer for every tree. */
export const CARDS = { color: { value: null as THREE.Texture | null }, normal: { value: null as THREE.Texture | null }, size: { value: [] as THREE.Vector2[] }, first: new Map<string, number>(), count: 0 };
export const VIEWS = 8, MOST = 40;
/** The layer that is plain white, for shapes that bring their own colour. */
export const PLAIN = 7;

let loading: Promise<void> | undefined;
/** Fetch and unpack. Safe to call again. */
export const loadTrees = () => (loading ??= unpack().catch((e) => { loading = undefined; throw e; }));
async function unpack() {
  const get = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r; };
  const [bin, ...pics] = await Promise.all([get(trees).then((r) => r.arrayBuffer()), ...[barkOak, barkBirch, barkPine, leafAsh, leafAspen, leafOak, leafPine].map((u) => get(u).then((r) => r.blob()).then((b) => createImageBitmap(b)))]);
  const n = new DataView(bin).getUint32(0, true), list = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, n))) as Record<string, { size: number; n: number; at: number; idx: number; tris: number }[][]>, body = 4 + n;
  for (const [name, variants] of Object.entries(list)) {
    const made = variants.map((lods) => lods.map((l) => {
      const v = new DataView(bin, body + l.at, l.n * 16), pos = new Float32Array(l.n * 3), nor = new Int8Array(l.n * 4), col = new Uint8Array(l.n * 4), uv = new Float32Array(l.n * 2);
      for (let i = 0; i < l.n; i++) { const o = i * 16; for (let a = 0; a < 3; a++) { pos[i * 3 + a] = (v.getInt16(o + a * 2, true) / 32767) * l.size; nor[i * 4 + a] = v.getInt8(o + 8 + a); col[i * 4 + a] = v.getUint8(o + 6); } col[i * 4 + 3] = v.getUint8(o + 7); for (let a = 0; a < 2; a++) uv[i * 2 + a] = (v.getInt16(o + 12 + a * 2, true) / 32767) * 16; }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('paint', new THREE.BufferAttribute(col, 4)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin.slice(body + l.idx, body + l.idx + l.tris * 6)), 1)); return g;
    }));
    TREES.near.set(name, made.map((m) => m[0])); TREES.mid.set(name, made.map((m) => m[1]));
  }
  // One stack of pictures. Leaves are evened out to near white, so every tree can bring its own colour.
  const S = PHONE ? 256 : 512, data = new Uint8Array(S * S * 4 * 8).fill(255), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!; c.width = c.height = S;
  pics.forEach((p, k) => {
    g.clearRect(0, 0, S, S); g.save(); g.translate(0, S); g.scale(1, -1); g.drawImage(p, 0, 0, S, S); g.restore(); p.close();
    const d = g.getImageData(0, 0, S, S).data, leaf = k > 2, sum = [0, 0, 0]; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { n++; for (let a = 0; a < 3; a++) sum[a] += d[i + a]; }
    for (let i = 0; i < d.length; i += 4) for (let a = 0; a < 3; a++) {
      const mean = sum[a] / n, l = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / ((sum[0] * 0.3 + sum[1] * 0.59 + sum[2] * 0.11) / n);
      if (leaf) d[i + a] = d[i + 3] < 8 ? 165 : Math.min(255, 165 * (0.35 * (d[i + a] / Math.max(mean, 12)) + 0.65 * l));
    }
    data.set(d, k * S * S * 4);
  });
  const t = new THREE.DataArrayTexture(data, S, S, 8); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = PHONE ? 2 : 4; t.needsUpdate = true;
  TREES.pictures = t; TREES.ready = true;
}
/** Give an older shape, coloured point by point, the same layout as the grown ones. */
export function adopt(old: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry(), n = old.attributes.position.count, c = old.attributes.color, u = old.attributes.uv, col = new Uint8Array(n * 4), uv = new Float32Array(n * 2);
  const s = (v: number) => Math.round(Math.min(1, v < 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255);
  for (let i = 0; i < n; i++) { const x = u ? u.getX(i) * 3 : 0, part = Math.min(2, Math.floor(x)); col.set([s(c.getX(i)), s(c.getY(i)), s(c.getZ(i)), part === 0 ? PLAIN + 8 : (part === 1 ? 6 : 5) + 8], i * 4); uv[i * 2] = x - part; uv[i * 2 + 1] = u ? u.getY(i) : 0; }
  g.setAttribute('position', old.attributes.position); g.setAttribute('normal', old.attributes.normal); g.setAttribute('paint', new THREE.BufferAttribute(col, 4)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}

/** Photograph every tree from eight sides. `all`: name and its shapes, one layer each. */
export function photograph(gl: THREE.WebGLRenderer, all: [string, THREE.BufferGeometry[]][]) {
  const count = all.reduce((s, [, g]) => s + g.length, 0), H = PHONE ? 128 : 256, W = (H / 2) * VIEWS; if (count > MOST) throw new Error('more tree pictures than the shaders have room for');
  const target = () => { const t = new THREE.WebGLArrayRenderTarget(W, H, count, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 2 }); t.texture.colorSpace = THREE.NoColorSpace; return t; };
  const out = [target(), target()], was = gl.getRenderTarget(), clear = new THREE.Color(), alpha = gl.getClearAlpha(), mapping = gl.toneMapping; gl.getClearColor(clear); gl.setClearColor(0, 0); gl.toneMapping = THREE.NoToneMapping;
  const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, glslVersion: THREE.GLSL3, uniforms: { pics: { value: TREES.pictures }, size: { value: new THREE.Vector2() }, what: { value: 0 } },
    vertexShader: `in vec4 paint; uniform vec2 size; out vec3 vN; out vec4 vP; out vec2 vU; out float vX;
      void main(){ float a = float(gl_InstanceID)*${(Math.PI * 2 / VIEWS).toFixed(6)}; vec3 f = vec3(cos(a),0.,sin(a)), r = vec3(f.z,0.,-f.x); float x = dot(position, r)/size.x; vX = x;
        gl_Position = vec4((x*.98 + 1. + 2.*float(gl_InstanceID))/${VIEWS}. - 1., position.y/size.y*2. - 1., -dot(position, f)/(size.x*2.+size.y), 1.); vN = vec3(dot(normal, r), normal.y, dot(normal, f)); vP = paint; vU = uv; }`,
    fragmentShader: `precision highp sampler2DArray; uniform sampler2DArray pics; uniform int what; in vec3 vN; in vec4 vP; in vec2 vU; in float vX; out vec4 o;
      void main(){ float l = floor(vP.a+.5); bool own = l > 7.5; if (own) l -= 8.; vec4 t = texture(pics, vec3(vU, l)); if (t.a < .35 || abs(vX) > 1.) discard;
        bool leaf = l > 2.5 && l < 6.5; vec3 c = pow(vP.rgb/255., vec3(own ? 2.2 : 1.))*t.rgb;
        // Leaves are kept grey, marked in the other picture, and coloured when drawn.
        o = what == 0 ? vec4(sqrt(c), 1.) : vec4(normalize(vN).xy*.5+.5, leaf && !own ? 1. : 0., 1.); }` });
  const mesh = new THREE.Mesh(undefined, mat), scene = new THREE.Scene(), cam = new THREE.Camera(); mesh.frustumCulled = false; scene.add(mesh); CARDS.size.value = []; CARDS.first.clear(); let layer = 0;
  for (const [name, shapes] of all) {
    CARDS.first.set(name, layer);
    for (const g of shapes) {
      let w = 0, h = 0; const p = g.attributes.position; for (let i = 0; i < p.count; i++) { w = Math.max(w, Math.hypot(p.getX(i), p.getZ(i))); h = Math.max(h, p.getY(i)); }
      const copy = new THREE.InstancedBufferGeometry(); for (const n of ['position', 'normal', 'uv', 'paint']) copy.setAttribute(n, g.attributes[n]); copy.setIndex(g.index); copy.instanceCount = VIEWS; mesh.geometry = copy;
      const size = new THREE.Vector2(w * 1.02, h * 1.01); mat.uniforms.size.value.copy(size); CARDS.size.value.push(size);
      out.forEach((t, k) => { mat.uniforms.what.value = k; mat.uniformsNeedUpdate = true; gl.setRenderTarget(t, layer); gl.clear(); gl.render(scene, cam); });
      layer++;
    }
  }
  CARDS.count = layer; while (CARDS.size.value.length < MOST) CARDS.size.value.push(new THREE.Vector2(1, 1)); CARDS.color.value = out[0].texture; CARDS.normal.value = out[1].texture;
  gl.setRenderTarget(was); gl.setClearColor(clear, alpha); gl.toneMapping = mapping; mat.dispose();
}
