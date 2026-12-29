import { PHONE } from '../phone';
import * as THREE from 'three';
import { enhance } from '../graphics/materials';
import { GFX, level, SIGHT } from '../graphics/settings';
import type { Obstacle } from '../physics/world';
import { mulberry } from './demoTrack';
import { Forest4, type Block4 } from '../graphics/v4/forest';
import { adopt, CARDS, photograph, TREES } from '../graphics/v4/trees';

/** A kind of tree: how to grow one, and what it looks like from far away. Sizes in metres at scale 1. */
interface Species {
  name: string;
  /** Trunk radius a bike would hit. */
  trunk: number;
  /** Different trees grown of this kind. */
  variants: number;
  grow(seed: number): THREE.BufferGeometry;
  /** V2's version: `near` for the few trees close by, otherwise lighter. */
  fine?(seed: number, near: boolean): THREE.BufferGeometry;
  /** V3's version: big soft shapes. */
  art?(seed: number, near: boolean): THREE.BufferGeometry;
  /** Distant stand-in: height, half width, colour, rounded crown or pointed. */
  far: { h: number; w: number; color: number; round: boolean };
}

type RGB = THREE.Color;
/** Which quarter of the foliage picture a triangle uses. */
const BARK = 0, NEEDLES = 1, LEAVES = 2;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), C = (h: number) => new THREE.Color(h);

/** Collects coloured triangles, with a direction to catch light from and a piece of the foliage picture. */
class Shape {
  private pos: number[] = []; private nor: number[] = []; private col: number[] = []; private uv: number[] = [];
  private c = new THREE.Color(); private n = new THREE.Vector3();
  private point(p: THREE.Vector3, n: THREE.Vector3, color: RGB, k: number, u: number, v: number, part: number) {
    this.pos.push(p.x, p.y, p.z); this.n.copy(n).normalize(); this.nor.push(this.n.x, this.n.y, this.n.z);
    this.c.copy(color).multiplyScalar(k); this.col.push(this.c.r, this.c.g, this.c.b); this.uv.push((part + 0.01 + u * 0.98) / 3, v);
  }
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3[], color: RGB, k = [1, 1, 1]) { [a, b, c].forEach((p, i) => this.point(p, n[i], color, k[i], 0.5, 0.5, BARK)); }
  /** A flat card of foliage. `a`-`b` is the near edge, `c`-`d` the far one. */
  card(q: THREE.Vector3[], n: THREE.Vector3[], color: RGB, k: number[], part: number, v0 = 0, v1 = 1) {
    const uv = [[0, v0], [1, v0], [0, v1], [1, v1]];
    for (const i of [0, 1, 2, 2, 1, 3]) this.point(q[i], n[i], color, k[i], uv[i][0], uv[i][1], part);
  }
  /** Tapered limb between two points. */
  limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides: number, color: (k: number) => RGB) {
    const d = b.clone().sub(a).normalize(), u = V(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), v = d.clone().cross(u);
    const out = (i: number) => { const q = (i / sides) * Math.PI * 2; return u.clone().multiplyScalar(Math.cos(q)).addScaledVector(v, Math.sin(q)); };
    for (let i = 0; i < sides; i++) {
      const m = out(i), n = out(i + 1), A = a.clone().addScaledVector(m, ra), B = a.clone().addScaledVector(n, ra), D = b.clone().addScaledVector(m, rb), E = b.clone().addScaledVector(n, rb), k = color(i);
      this.tri(A, D, B, [m, m, n], k); this.tri(B, D, E, [n, m, n], k);
    }
  }
  /** A ring of drooping boughs round the trunk. */
  boughs(at: THREE.Vector3, r: number, droop: number, count: number, turn: number, rnd: () => number, color: RGB) {
    for (let i = 0; i < count; i++) {
      const q = turn + ((i + rnd() * 0.5) / count) * Math.PI * 2, l = r * (0.8 + rnd() * 0.4), w = l * (0.36 + rnd() * 0.1), cx = Math.cos(q), cz = Math.sin(q), tilt = (rnd() - 0.5) * 0.5 * w, y = at.y + (rnd() - 0.5) * r * 0.2;
      const p = (out: number, side: number, up: number) => V(at.x + cx * out - cz * side, y + up, at.z + cz * out + cx * side), n = (side: number) => V(cx * 0.75 - cz * side, 0.8, cz * 0.75 + cx * side);
      const shade = 0.8 + rnd() * 0.4;
      this.card([p(-0.05 * l, -w, l * 0.12 - tilt), p(-0.05 * l, w, l * 0.12 + tilt), p(l, -w, -l * droop - tilt), p(l, w, -l * droop + tilt)], [n(-0.4), n(0.4), n(-0.4), n(0.4)], color, [0.5, 0.5, 1.15, 1.15].map((k) => k * shade), NEEDLES);
    }
  }
  /** A loose ball of leaves: cards turned every way, lit as if round. */
  leaves(o: THREE.Vector3, r: number, flat: number, rnd: () => number, color: RGB, count = 9) {
    for (let i = 0; i < count; i++) {
      const up = 1 - (2 * (i + 0.5)) / count, q = i * 2.4 + rnd(), side = Math.sqrt(1 - up * up), out = V(Math.cos(q) * side, up, Math.sin(q) * side), mid = o.clone().add(V(out.x, out.y * flat, out.z).multiplyScalar(r * 0.52));
      const a = V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(out).normalize(), b = a.clone().cross(out).addScaledVector(out, (rnd() - 0.5) * 0.9).normalize(), w = r * (0.72 + rnd() * 0.25), shade = 0.85 + rnd() * 0.3;
      const pts = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => mid.clone().addScaledVector(a, x * w).addScaledVector(b, y * w));
      this.card(pts, pts.map((p) => p.clone().sub(o).normalize().add(V(0, 0.45, 0))), color, pts.map((p) => shade * (0.78 + 0.32 * Math.max(-1, Math.min(1, (p.y - o.y) / r)))), LEAVES);
    }
  }
  /** V2: one bough that reaches out, lifts a little and hangs at the end. */
  spray(at: THREE.Vector3, q: number, l: number, droop: number, rnd: () => number, color: RGB, shade: number, bits: number) {
    const cx = Math.cos(q), cz = Math.sin(q), w = l * (0.25 + rnd() * 0.09), tilt = (rnd() - 0.5) * 0.7, lift = 0.10 + rnd() * 0.12;
    const p = (u: number, side: number) => { const out = l * u * (1 - droop * 0.18 * u), up = l * (lift * u - (droop + lift) * u * u) - Math.abs(side) * w * 0.22; return V(at.x + cx * out - cz * side * w, at.y + up + side * tilt * w, at.z + cz * out + cx * side * w); };
    const n = (side: number, u: number) => V(cx * (0.45 + 0.5 * u) - cz * side * 0.5, 0.85, cz * (0.45 + 0.5 * u) + cx * side * 0.5);
    for (let i = 0; i < bits; i++) { const a = i / bits, b = (i + 1) / bits, k = (u: number) => shade * (0.30 + 0.85 * Math.sqrt(u)); this.card([p(a, -1), p(a, 1), p(b, -1), p(b, 1)], [n(-1, a), n(1, a), n(-1, b), n(1, b)], color, [k(a), k(a), k(b), k(b)], NEEDLES, a, b); }
  }
  /** V2: light a crown as one mass, bright outside and dark within, instead of as separate balls. */
  crown(mid: THREE.Vector3, r: number, tall: number) {
    for (let i = 0; i < this.uv.length / 2; i++) if (this.uv[i * 2] > 0.667) {
      const o = i * 3, x = (this.pos[o] - mid.x) / r, y = (this.pos[o + 1] - mid.y) / tall, z = (this.pos[o + 2] - mid.z) / r, d = Math.hypot(x, y, z), k = (0.42 + 0.68 * Math.min(1, d * d)) * (0.86 + 0.2 * Math.max(-1, Math.min(1, y)));
      this.n.set(x * 1.3 + this.nor[o] * 0.6, y * 1.1 + 0.25 + this.nor[o + 1] * 0.5, z * 1.3 + this.nor[o + 2] * 0.6).normalize().toArray(this.nor, o);
      for (let c = 0; c < 3; c++) this.col[o + c] *= k;
    }
  }
  done() {
    const g = new THREE.BufferGeometry();
    for (const [name, a, n] of [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['uv', this.uv, 2]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
    return g;
  }
}

/** Bark (plain), a spray of needles and a cluster of leaves, side by side. White, so each tree brings its own colour. */
/** `fine`: V2's, twice as sharp with needles and leaves half the size. */
function foliagePicture(fine = false) {
  const S = fine ? 512 : 256, twigs = fine ? 44 : 30, needles = fine ? 44 : 19, bits = fine ? 1100 : 230, el = document.createElement('canvas'), g = el.getContext('2d')!, rnd = mulberry(4);
  el.width = S * 3; el.height = S;
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  const grey = (a: number, b: number) => { const v = Math.round(a + rnd() * (b - a)); return `rgb(${v},${v},${v})`; };
  g.save(); g.beginPath(); g.rect(S, 0, S, S); g.clip(); g.lineCap = 'round';
  // The bough grows up the picture from the bottom middle: side twigs, each fringed with needles.
  const line = (x: number, y: number, x2: number, y2: number, w: number) => { g.lineWidth = w; g.beginPath(); g.moveTo(S * 1.5 + x, S - y); g.lineTo(S * 1.5 + x2, S - y2); g.stroke(); };
  for (let i = 0; i < twigs; i++) {
    const k = i / (twigs - 1), y = 4 + k * (S - 42), side = i % 2 ? 1 : -1, l = (S * 0.46) * (1 - k * 0.8) * Math.min(1, 0.55 + k * 2.4) * (0.85 + rnd() * 0.25), a = 0.62 + rnd() * 0.25, ex = side * l * Math.cos(a * 0.8), ey = y + l * Math.sin(a) * 0.8;
    g.strokeStyle = '#8d8d8d'; line(0, y, ex, ey, 3);
    for (let q = 0; q < needles; q++) { const u = q / (needles - 1), bx = ex * u, by = y + (ey - y) * u, f = fine ? (6 + rnd() * 8) * (1.1 - 0.5 * u) : 13 + rnd() * 9; for (const d of [-0.9, 0.9]) { const h = Math.atan2(ey - y, ex) + d * (0.7 + rnd() * 0.5); g.strokeStyle = fine ? grey(110, 255) : grey(165, 255); line(bx, by, bx + Math.cos(h) * f, by + Math.sin(h) * f, fine ? 1.8 : 3.4); } }
  }
  for (let q = 0; q < 26; q++) { const y = S - 60 + q * 1.6, d = q % 2 ? 1 : -1; g.strokeStyle = grey(180, 255); line(0, y, d * 12, y + 13, 3.4); }
  g.restore();
  g.save(); g.beginPath(); g.rect(S * 2, 0, S, S); g.clip();
  for (let i = 0; i < bits; i++) {
    const q = rnd() * 6.28, d = Math.sqrt(rnd()) * S * 0.43 * (0.8 + 0.2 * Math.sin(q * 5)), x = S * 2.5 + Math.cos(q) * d, y = S / 2 + Math.sin(q) * d, r = 9 + rnd() * 6;
    g.fillStyle = fine ? grey(70 + (i / bits) * 90, 130 + (i / bits) * 125) : grey(140 + (i / 230) * 60, 255); g.beginPath(); g.ellipse(x, y, r, r * 0.55, rnd() * 3.14, 0, 6.29); g.fill();
  }
  g.restore();
  return finish(g, S);
}
function foliageFrom(S: number, draw: (g: CanvasRenderingContext2D, S: number, rnd: () => number) => void) {
  const el = document.createElement('canvas'), g = el.getContext('2d')!; el.width = S * 3; el.height = S; g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); draw(g, S, mulberry(4)); return finish(g, S);
}
function finish(g: CanvasRenderingContext2D, S: number) {
  // Clear pixels take the colour of the leaves, so edges don't go dark further away.
  const d = g.getImageData(0, 0, S * 3, S);
  for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] < 8) d.data[i] = d.data[i + 1] = d.data[i + 2] = 205;
  const t = new THREE.DataTexture(new Uint8Array(d.data.buffer), S * 3, S);
  // The canvas counts rows from the top; the picture's bottom is where each bough starts.
  const flip = new Uint8Array(d.data.length), row = S * 3 * 4;
  for (let y = 0; y < S; y++) flip.set(d.data.subarray((S - 1 - y) * row, (S - y) * row), y * row);
  t.image.data = flip; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

/** Any evergreen: boughs in rings up a slightly crooked trunk. */
function conifer(seed: number, o: { h: number; r: number; trunk: number; bare: number; layers: number; points: number; taper: number; droop: number; bark: number; green: [number, number]; sides?: number }) {
  const rnd = mulberry(seed), s = new Shape(), lx = (rnd() - 0.5) * o.h * 0.04, lz = (rnd() - 0.5) * o.h * 0.04, bark = C(o.bark), a = C(o.green[0]), b = C(o.green[1]);
  const mid = (k: number) => V(lx * k * k, o.h * k, lz * k * k), sides = o.sides ?? 6, tone = Array.from({ length: sides }, () => bark.clone().multiplyScalar(0.75 + rnd() * 0.5));
  const cuts = o.bare > 0.25 ? [0, 0.04, o.bare, 0.97] : [0, 0.97];
  for (let i = 0; i + 1 < cuts.length; i++) { const w = (k: number) => o.trunk * (1.02 - k) * (k === 0 && cuts.length > 2 ? 1.5 : 1); s.limb(mid(cuts[i]).setY(i ? o.h * cuts[i] : -0.8), mid(cuts[i + 1]), w(cuts[i]), w(cuts[i + 1]), sides, (q) => tone[q]); }
  for (let i = 0; i < o.layers; i++) {
    const k = i / (o.layers - 1), r = o.r * ((1 - k) ** o.taper * 0.9 + 0.1) * (0.82 + rnd() * 0.36) * (i === 0 ? 0.75 : 1);
    s.boughs(mid(o.bare + (0.965 - o.bare) * k), r, o.droop * (1 - 1.1 * k), Math.max(4, Math.round(o.points * (1 - 0.35 * k))), rnd() * 6, rnd, a.clone().lerp(b, rnd()));
  }
  // The very tip, pointing up.
  const tip = mid(0.94), l = o.h * 0.075, w = l * 0.3;
  for (const [x, z] of [[1, 0], [0, 1]]) s.card([V(tip.x - x * w, tip.y, tip.z - z * w), V(tip.x + x * w, tip.y, tip.z + z * w), V(tip.x - x * w, tip.y + l, tip.z - z * w), V(tip.x + x * w, tip.y + l, tip.z + z * w)], [0, 1, 2, 3].map(() => V(0, 1, 0)), b, [0.8, 0.8, 1.1, 1.1], NEEDLES);
  // Dead stubs and the odd low bough on a bare trunk.
  if (o.bare > 0.25) for (let i = 0; i < 6; i++) { const y = o.h * (o.bare * (0.45 + 0.5 * rnd())), q = rnd() * 6.28, l = o.r * (0.25 + rnd() * 0.3), p = V(Math.cos(q) * l, y - l * 0.1, Math.sin(q) * l); s.limb(V(0, y, 0), p, o.trunk * 0.12, 0.03, 3, () => bark); if (i % 2) s.boughs(p, l * 0.7, 0.2, 4, q, rnd, a); }
  return s.done();
}
type Conifer = Parameters<typeof conifer>[1];
/** V2's evergreen: many more, smaller boughs that droop, ragged spacing, and a bare leader at the top. */
function coniferFine(seed: number, o: Conifer, near: boolean) {
  const rnd = mulberry(seed), s = new Shape(), lx = (rnd() - 0.5) * o.h * 0.04, lz = (rnd() - 0.5) * o.h * 0.04, a = C(o.green[0]), b = C(o.green[1]), bark = C(o.bark).multiplyScalar(0.8), sides = near ? Math.max(8, o.sides ?? 0) : 5;
  const mid = (k: number) => V(lx * k * k, o.h * k, lz * k * k), thick = (k: number) => o.trunk * (1.02 - k) * (k === 0 ? 1.45 : 1), cuts = [0, 0.04, Math.max(0.12, o.bare), 0.6, 1];
  for (let i = 0; i + 1 < cuts.length; i++) s.limb(i ? mid(cuts[i]) : V(0, -0.8, 0), mid(cuts[i + 1]), thick(cuts[i]), Math.max(0.012, thick(cuts[i + 1])), sides, () => bark);
  const layers = Math.round(o.layers * (near ? 1.9 : 1)), points = o.points + (near ? 1 : -1), gap = rnd() * 6;
  for (let i = 0; i < layers; i++) {
    const k = (i + rnd() * 0.7) / layers, thin = Math.sin(k * 23 + gap) * 0.14, r = o.r * ((1 - k) ** o.taper * 0.93 + 0.05) * (i < 2 ? 0.7 : 1), y = o.bare + (0.985 - o.bare) * k, count = Math.max(3, Math.round(points * (1 - 0.4 * k))), turn = rnd() * 6.28;
    for (let q = 0; q < count; q++) {
      const l = r * (0.72 + rnd() * 0.5 + thin) * (near ? 1 : 1.12);
      s.spray(mid(Math.min(0.985, y + (rnd() - 0.5) * 0.02)), turn + ((q + rnd() * 0.7) / count) * 6.283, l, o.droop * (1.15 - 1.5 * k) + 0.12, rnd, a.clone().lerp(b, rnd()), (0.62 + 0.42 * k) * (0.85 + rnd() * 0.3), near ? 2 : 1);
    }
  }
  if (o.bare > 0.2) for (let i = 0; i < (near ? 11 : 4); i++) { const y = o.h * o.bare * (0.3 + 0.68 * rnd()), q = rnd() * 6.28, l = o.r * (0.12 + rnd() * 0.3); s.limb(V(0, y, 0), V(Math.cos(q) * l, y - l * 0.15, Math.sin(q) * l), Math.min(0.05, o.trunk * 0.1), 0.012, 3, () => bark); }
  return s.done();
}
type Broad = Parameters<typeof broadleaf>[1];
/** V2's broadleaf: limbs that split into twigs, each with small loose sprays of leaves, lit as one crown. */
function broadleafFine(seed: number, o: Broad, near: boolean) {
  const rnd = mulberry(seed), s = new Shape(), tint = C(o.colors[Math.floor(rnd() * o.colors.length)]), pick = () => tint.clone().lerp(C(o.colors[Math.floor(rnd() * o.colors.length)]), 0.3).multiplyScalar(0.86 + rnd() * 0.28), bark = C(o.bark(0, () => 1)).multiplyScalar(0.9);
  let at = V(0, -0.5, 0); const bits = 6, top = o.h * 0.74, sides = near ? 9 : 5, thick = (k: number) => o.trunk * (1.12 - 0.86 * k), lean = rnd() * 6.28;
  const puff = (p: THREE.Vector3, r: number) => s.leaves(p, r, o.flat, rnd, pick(), near ? 6 : 4);
  for (let i = 0; i < bits; i++) {
    const b = V(at.x + (rnd() - 0.5) * 0.3 + Math.cos(lean) * 0.06, ((i + 1) / bits) * top, at.z + (rnd() - 0.5) * 0.3 + Math.sin(lean) * 0.06);
    s.limb(at, b, thick(i / bits) * (i ? 1 : 1.25), thick((i + 1) / bits), sides, () => bark); at = b;
    if (i < 2) continue;
    for (let f = 0; f < o.forks + 1; f++) {
      const q = i * 2.4 + (f / (o.forks + 1)) * 6.28 + rnd() * 1.1, l = o.spread * (0.6 + rnd() * 0.45) * (1.2 - (i / bits) * 0.65), e = V(at.x + Math.cos(q) * l, at.y + l * (0.3 + rnd() * 0.45), at.z + Math.sin(q) * l);
      s.limb(at, e, o.trunk * 0.26, o.trunk * 0.07, near ? 5 : 3, () => bark);
      for (let t = 0; t < (near ? 3 : 2); t++) { const r = o.leaf * (0.55 + rnd() * 0.3) * (near ? 1 : 1.2), u = 0.62 + 0.45 * rnd(), d = V(rnd() - 0.5, rnd() * 0.7 - 0.15, rnd() - 0.5).multiplyScalar(o.leaf * 1.3); puff(at.clone().lerp(e, u).add(d), r); }
    }
  }
  for (let t = 0; t < 3; t++) puff(V(at.x + (rnd() - 0.5) * o.leaf, at.y + o.leaf * (0.2 + 0.35 * t), at.z + (rnd() - 0.5) * o.leaf), o.leaf * (0.85 - 0.12 * t));
  s.crown(V(at.x * 0.6, o.h * 0.62, at.z * 0.6), o.spread + o.leaf * 0.7, o.h * 0.42);
  return s.done();
}
/** Broadleaf: a trunk that forks a few times, with leaves on every end. */
function broadleaf(seed: number, o: { h: number; trunk: number; forks: number; spread: number; leaf: number; flat: number; colors: number[]; bark: (k: number, rnd: () => number) => number }) {
  const rnd = mulberry(seed), s = new Shape(), pick = () => C(o.colors[Math.floor(rnd() * o.colors.length)]).multiplyScalar(0.85 + rnd() * 0.3);
  let at = V(0, -0.5, 0); const bits = 5, top = o.h * 0.7;
  for (let i = 0; i < bits; i++) { // trunk in short lengths, for bark bands and a bend
    const b = V(at.x + (rnd() - 0.5) * 0.35, ((i + 1) / bits) * top, at.z + (rnd() - 0.5) * 0.35), w = (k: number) => o.trunk * (1.1 - 0.72 * k);
    s.limb(at, b, w(i / bits), w((i + 1) / bits), 6, () => C(o.bark(i, rnd))); at = b;
    if (i >= 1) for (let f = 0; f < o.forks; f++) {
      const q = rnd() * 6.28, l = o.spread * (0.55 + rnd() * 0.5) * (1.15 - (i / bits) * 0.6), e = V(at.x + Math.cos(q) * l, at.y + l * (0.35 + rnd() * 0.5), at.z + Math.sin(q) * l);
      s.limb(at, e, o.trunk * 0.32, o.trunk * 0.12, 3, () => C(o.bark(i, rnd)));
      s.leaves(e, o.leaf * (0.85 + rnd() * 0.5), o.flat, rnd, pick());
    }
  }
  s.leaves(V(at.x, at.y + o.leaf * 0.6, at.z), o.leaf * 1.25, o.flat, rnd, pick());
  return s.done();
}
/** V3's broadleaf: a sturdy bent trunk under a handful of big, round, overlapping clouds of leaves, each lit as one ball. */
function broadleafArt(seed: number, o: Broad, near: boolean) {
  const rnd = mulberry(seed), s = new Shape(), base = C(o.colors[Math.floor(rnd() * o.colors.length)]), bark = C(o.bark(0, () => 1)), bend = rnd() * 6.28, sides = near ? 9 : 6, top = o.h * 0.62;
  const mid = (k: number) => V(Math.cos(bend) * Math.sin(k * 2.2) * o.h * 0.035, top * k, Math.sin(bend) * Math.sin(k * 2.2) * o.h * 0.035), thick = (k: number) => o.trunk * (k === 0 ? 1.75 : 1.2 - 0.7 * k), cuts = [0, 0.07, 0.3, 0.6, 1];
  for (let i = 0; i + 1 < cuts.length; i++) s.limb(i ? mid(cuts[i]) : V(0, -0.6, 0), mid(cuts[i + 1]), thick(cuts[i]), thick(cuts[i + 1]), sides, () => bark);
  const puffs: [THREE.Vector3, number][] = [], R = o.spread + o.leaf * 0.35, n = near ? 9 : 7;
  for (let i = 0; i < n; i++) { const q = i * 2.4 + rnd() * 0.7, k = i / (n - 1), out = R * (0.62 - 0.42 * k) * (0.8 + rnd() * 0.4); puffs.push([V(Math.cos(q) * out, o.h * (0.47 + 0.36 * k + (rnd() - 0.5) * 0.06), Math.sin(q) * out), R * (0.52 - 0.13 * k) * (0.9 + rnd() * 0.25) * Math.min(1.25, 0.75 + o.flat * 0.3)]); }
  for (const [p, r] of puffs) { s.limb(mid(0.72), p, o.trunk * 0.36, o.trunk * 0.1, near ? 5 : 3, () => bark); s.leaves(p, r * 1.12, 0.86, rnd, base.clone().multiplyScalar(0.9 + rnd() * 0.22), near ? 20 : 11); }
  s.crown(V(0, o.h * 0.62, 0), R * 1.12, o.h * 0.42);
  return s.done();
}
/** V3's evergreen: clear tiers like stacked skirts, plump at the hem. */
function coniferArt(seed: number, o: Conifer, near: boolean) {
  const rnd = mulberry(seed), s = new Shape(), a = C(o.green[0]), b = C(o.green[1]), bark = C(o.bark), sides = near ? Math.max(8, o.sides ?? 0) : 5, lean = (rnd() - 0.5) * 0.05 * o.h, mid = (k: number) => V(lean * k * k, o.h * k, 0);
  for (const [k0, k1] of [[0, 0.05], [0.05, 0.5], [0.5, 0.97]]) s.limb(k0 ? mid(k0) : V(0, -0.7, 0), mid(k1), o.trunk * (k0 ? 1.1 - k0 : 1.7), Math.max(0.02, o.trunk * (1.08 - k1)), sides, () => bark);
  const tiers = Math.max(5, Math.round(o.layers * 0.62)), ring = near ? 11 : 8;
  for (let i = 0; i < tiers; i++) {
    const k = i / tiers, y = o.bare + (0.95 - o.bare) * k, r = o.r * ((1 - k) ** o.taper * 0.98 + 0.07) * (0.94 + rnd() * 0.14) * (i ? 1 : 0.86), tint = a.clone().lerp(b, 0.25 + rnd() * 0.5), n = Math.max(5, Math.round(ring * (1 - 0.35 * k)));
    for (const [row, droop, len, light] of [[0, 0.42, 1, 1], [1, 0.12, 0.74, 1.12]]) for (let q = 0; q < n; q++) s.spray(mid(Math.min(0.985, y + row * 0.018)), ((q + row * 0.5 + rnd() * 0.25) / n) * 6.283 + i, r * len * (0.93 + rnd() * 0.14), Math.max(-0.7, o.droop * 0.7 + droop - 0.35 * k), rnd, tint, light * (0.86 + 0.22 * k), near ? 2 : 1);
  }
  const tip = mid(0.93), l = o.h * 0.085, w = l * 0.34; for (const [x, z] of [[1, 0], [0, 1]]) s.card([V(tip.x - x * w, tip.y, tip.z - z * w), V(tip.x + x * w, tip.y, tip.z + z * w), V(tip.x - x * w, tip.y + l, tip.z - z * w), V(tip.x + x * w, tip.y + l, tip.z + z * w)], [0, 1, 2, 3].map(() => V(0, 1, 0)), b, [0.9, 0.9, 1.1, 1.1], NEEDLES);
  return s.done();
}
/** V3's foliage: fewer, bigger, clean-edged leaves and chunky needles, brushed rather than drawn. */
function paintedFoliage() {
  return foliageFrom(512, (g, S, rnd) => {
    const grey = (v: number) => { v = Math.round(Math.min(255, v)); return `rgb(${v},${v},${v})`; };
    g.save(); g.beginPath(); g.rect(S, 0, S, S); g.clip(); g.lineCap = 'round';
    const stroke = (x: number, y: number, x2: number, y2: number, w: number, v: number) => { const a = Math.atan2(y2 - y, x2 - x) + Math.PI / 2, dx = Math.cos(a) * w, dy = Math.sin(a) * w, X = (q: number) => S * 1.5 + q, Y = (q: number) => S - q; g.fillStyle = grey(v); g.beginPath(); g.moveTo(X(x - dx * 0.4), Y(y - dy * 0.4)); g.quadraticCurveTo(X((x + x2) / 2 - dx), Y((y + y2) / 2 - dy), X(x2), Y(y2)); g.quadraticCurveTo(X((x + x2) / 2 + dx), Y((y + y2) / 2 + dy), X(x + dx * 0.4), Y(y + dy * 0.4)); g.fill(); };
    for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 15; i++) { const k = i / 14, y = k * (S - 90), side = i % 2 ? 1 : -1, l = S * 0.44 * Math.sin(Math.min(1, 0.35 + k * 1.6) * 1.57) * (1 - 0.72 * k) * (1 - layer * 0.16), a = 0.55 + rnd() * 0.25 + layer * 0.18; stroke(0, y, side * l * Math.cos(a * 0.7), y + l * Math.sin(a) + 26, 21 - 7 * k, 168 + layer * 34 + rnd() * 18); }
    stroke(0, S - 140, 0, S - 6, 20, 240); g.restore();
    g.save(); g.beginPath(); g.rect(S * 2, 0, S, S); g.clip();
    for (let i = 0; i < 250; i++) { // from the shaded back to the bright front
      const q = rnd() * 6.283, d = Math.sqrt(rnd()) * S * 0.41 * (0.86 + 0.14 * Math.sin(q * 6 + 1)), x = S * 2.5 + Math.cos(q) * d, y = S / 2 + Math.sin(q) * d, r = 17 + rnd() * 10, t = q + (rnd() - 0.5) * 1.6;
      g.save(); g.translate(x, y); g.rotate(t); g.fillStyle = grey(150 + (i / 250) * 82 + rnd() * 20); g.beginPath(); g.moveTo(-r, 0); g.quadraticCurveTo(-r * 0.1, -r * 0.78, r, 0); g.quadraticCurveTo(-r * 0.1, r * 0.78, -r, 0); g.fill(); g.restore();
    }
    g.restore();
  });
}
function snag(seed: number) {
  const rnd = mulberry(seed), s = new Shape(), h = 7 + rnd() * 6, grey = () => C(0x8b8377).multiplyScalar(0.7 + rnd() * 0.5);
  s.limb(V(0, -0.5, 0), V(rnd() - 0.5, h, rnd() - 0.5), 0.3, 0.07, 6, grey);
  for (let i = 0; i < 9; i++) { const y = h * (0.25 + rnd() * 0.65), q = rnd() * 6.28, l = 0.6 + rnd() * 1.8; s.limb(V(0, y, 0), V(Math.cos(q) * l, y + l * (rnd() - 0.2), Math.sin(q) * l), 0.07, 0.015, 3, grey); }
  return s.done();
}

function shrub(seed: number, colors: number[]) {
  const rnd = mulberry(seed), s = new Shape();
  for (let i = 0; i < 4; i++) { const q = i * 1.7 + rnd(), d = i ? 0.28 + rnd() * 0.25 : 0, r = 0.42 + rnd() * 0.22; s.leaves(V(Math.cos(q) * d, r * 0.75, Math.sin(q) * d), r, 0.85, rnd, C(colors[Math.floor(rnd() * colors.length)]), 7); }
  return s.done();
}
function boulder(seed: number) {
  const rnd = mulberry(seed), s = new Shape(), g = new THREE.IcosahedronGeometry(1, 1).attributes.position, at = new Map<string, THREE.Vector3>();
  const p = (i: number) => { const k = [g.getX(i), g.getY(i), g.getZ(i)].map((v) => v.toFixed(3)).join(); let v = at.get(k); if (!v) at.set(k, (v = V(g.getX(i), g.getY(i) * 0.72, g.getZ(i)).multiplyScalar(0.42 + rnd() * 0.2).add(V(0, 0.12, 0)))); return v; };
  for (let i = 0; i < g.count; i += 3) { const [a, b, c] = [p(i), p(i + 1), p(i + 2)], n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(); s.tri(a, b, c, [n, n, n], C(0x9d978c).multiplyScalar(0.8 + rnd() * 0.3)); }
  return s.done();
}
/** A round hay bale on its side. */
function bale(seed: number) {
  const rnd = mulberry(seed), s = new Shape(), N = 14, R = 0.75, p = (i: number, z: number, r = R) => V(Math.cos((i / N) * 6.2832) * r, R - 0.05 + Math.sin((i / N) * 6.2832) * r, z);
  for (let i = 0; i < N; i++) {
    const a = p(i, -0.6), b = p(i + 1, -0.6), c = p(i, 0.6), d = p(i + 1, 0.6), n = V(Math.cos(((i + 0.5) / N) * 6.2832), Math.sin(((i + 0.5) / N) * 6.2832), 0), k = () => C(0xc9a95c).multiplyScalar(0.82 + rnd() * 0.3);
    s.tri(a, b, c, [n, n, n], k()); s.tri(c, b, d, [n, n, n], k());
    for (const z of [-0.6, 0.6]) { const e = V(0, 0, Math.sign(z)); for (const [r0, r1] of [[0, 0.4], [0.4, R]]) { const t = k().multiplyScalar(r0 ? 0.92 : 0.8); s.tri(p(i, z, r0), p(i + 1, z, r1), p(i, z, r1), [e, e, e], t); if (r0) s.tri(p(i, z, r0), p(i + 1, z, r0), p(i + 1, z, r1), [e, e, e], t); } }
  }
  return s.done();
}

/** A palm: a bare, leaning stem and a mop of arching fronds. */
function palm(seed: number) {
  const rnd = mulberry(seed), s = new Shape(), h = 8 + rnd() * 3, bx = (rnd() - 0.5) * 2.4, bz = (rnd() - 0.5) * 2.4, mid = (k: number) => V(bx * k * k, h * k, bz * k * k), bark = C(0x8d7a62);
  for (let i = 0; i < 7; i++) s.limb(i ? mid(i / 7) : V(0, -0.6, 0), mid((i + 1) / 7), 0.24 - i * 0.014, 0.215 - i * 0.014, 6, () => bark.clone().multiplyScalar(i % 2 ? 0.85 : 1.05));
  for (let i = 0; i < 26; i++) s.spray(mid(1), i * 2.4 + rnd() * 0.5, 2.6 + rnd() * 1.1, 0.25 + (i / 26) * 1.1, rnd, C(i > 21 ? 0x8a7a48 : 0x5f8a3a).multiplyScalar(0.85 + rnd() * 0.35), 1, 3);
  return s.done();
}
/** A saguaro: a ribbed column with a few arms. */
function cactus(seed: number) {
  const rnd = mulberry(seed), s = new Shape(), h = 3.6 + rnd() * 2.4, rib = (i: number) => C(0x5f7a45).multiplyScalar(i % 2 ? 0.7 : 1.12);
  const col = (x: number, z: number, y0: number, y1: number, r: number) => { s.limb(V(x, y0, z), V(x, y1 - r * 0.6, z), r, r * 0.95, 12, rib); s.limb(V(x, y1 - r * 0.6, z), V(x, y1, z), r * 0.95, r * 0.3, 12, rib); };
  col(0, 0, -0.4, h, 0.27);
  for (let i = 0, n = Math.floor(rnd() * 4); i < n; i++) { const q = rnd() * 6.28, y = h * (0.35 + rnd() * 0.25), l = 0.62 + rnd() * 0.2, x = Math.cos(q) * l, z = Math.sin(q) * l; s.limb(V(0, y, 0), V(x, y + 0.12, z), 0.16, 0.17, 8, rib); col(x, z, y, y + 0.9 + rnd() * 1.3, 0.17); }
  return s.done();
}

const evergreen = (o: Conifer) => ({ grow: (s: number) => conifer(s, o), fine: (s: number, near: boolean) => coniferFine(s, o, near), art: (s: number, near: boolean) => coniferArt(s, o, near) });
const leafy = (o: Broad) => ({ grow: (s: number) => broadleaf(s, o), fine: (s: number, near: boolean) => broadleafFine(s, o, near), art: (s: number, near: boolean) => broadleafArt(s, o, near) });
export const SPECIES: Species[] = [
  { name: 'pine', trunk: 0.24, variants: 3, far: { h: 15, w: 2.7, color: 0x47653a, round: false }, ...evergreen({ h: 15, r: 3, trunk: 0.27, bare: 0.3, layers: 11, points: 6, taper: 0.6, droop: 0.05, bark: 0x8a705c, green: [0x557a3a, 0x74934a] }) },
  { name: 'spruce', trunk: 0.2, variants: 3, far: { h: 14, w: 1.9, color: 0x365640, round: false }, ...evergreen({ h: 14, r: 2.1, trunk: 0.21, bare: 0.08, layers: 17, points: 7, taper: 0.9, droop: 0.42, bark: 0x6e6153, green: [0x3b6645, 0x527c54] }) },
  { name: 'fir', trunk: 0.26, variants: 3, far: { h: 18, w: 3, color: 0x3a5a36, round: false }, ...evergreen({ h: 18, r: 3.4, trunk: 0.29, bare: 0.12, layers: 17, points: 7, taper: 0.8, droop: 0.28, bark: 0x74685a, green: [0x42693a, 0x5f8748] }) },
  { name: 'giant', trunk: 1.45, variants: 2, far: { h: 52, w: 6.2, color: 0x3c5c36, round: false }, ...evergreen({ h: 52, r: 7, trunk: 1.5, bare: 0.36, layers: 22, points: 8, taper: 0.6, droop: 0.3, bark: 0x8f6a55, green: [0x456b3c, 0x5c8049], sides: 11 }) },
  { name: 'maple', trunk: 0.3, variants: 3, far: { h: 12, w: 4.1, color: 0x5c7a30, round: true }, ...leafy({ h: 12, trunk: 0.32, forks: 2, spread: 3.2, leaf: 1.9, flat: 0.8, colors: [0x6c9438, 0x85a642, 0x5d8436, 0xa8ab40], bark: () => 0x7a6f62 }) },
  { name: 'birch', trunk: 0.16, variants: 3, far: { h: 13, w: 2.5, color: 0x8b9c3e, round: true }, ...leafy({ h: 13, trunk: 0.17, forks: 1, spread: 1.7, leaf: 1.35, flat: 1.1, colors: [0x9dba48, 0xbcc44e, 0x88a642, 0xd8c24a], bark: (_, r) => (r() < 0.16 ? 0x3a3834 : 0xd9d6cb) }) },
  { name: 'snag', trunk: 0.26, variants: 2, far: { h: 9, w: 0.5, color: 0x837b70, round: false }, grow: snag },
  // Small things, too low to see from far off. No trunk means the bike rides over them.
  { name: 'bush', trunk: 0, variants: 2, far: { h: 0, w: 0, color: 0, round: true }, grow: (s) => shrub(s, [0x5d7c34, 0x71903f, 0x4c6b30]) },
  { name: 'sage', trunk: 0, variants: 2, far: { h: 0, w: 0, color: 0, round: true }, grow: (s) => shrub(s, [0x87906a, 0x9a9a72, 0x757f5c]) },
  { name: 'boulder', trunk: 0, variants: 2, far: { h: 0, w: 0, color: 0, round: true }, grow: boulder },
  { name: 'bale', trunk: 0.72, variants: 1, far: { h: 0, w: 0, color: 0, round: true }, grow: bale },
  // Added later, so the numbers above never change.
  { name: 'oak', trunk: 0.42, variants: 3, far: { h: 11, w: 5.6, color: 0x4c6a2e, round: true }, ...leafy({ h: 11, trunk: 0.46, forks: 3, spread: 4.6, leaf: 2.1, flat: 0.72, colors: [0x55792f, 0x688a38, 0x466a2c], bark: () => 0x5d5348 }) },
  { name: 'aspen', trunk: 0.13, variants: 3, far: { h: 14, w: 1.9, color: 0xc2a63a, round: true }, ...leafy({ h: 14, trunk: 0.14, forks: 1, spread: 1.2, leaf: 1.1, flat: 1.25, colors: [0xe0b63a, 0xcfc046, 0xe8a92e], bark: (_, r) => (r() < 0.12 ? 0x44423c : 0xdedbcf) }) },
  { name: 'autumn', trunk: 0.3, variants: 4, far: { h: 12, w: 4.1, color: 0xb3582a, round: true }, ...leafy({ h: 12, trunk: 0.31, forks: 2, spread: 3.2, leaf: 1.85, flat: 0.85, colors: [0xc4492a, 0xdc7a2c, 0xe0a035, 0xa93a2c], bark: () => 0x6f6459 }) },
  { name: 'cypress', trunk: 0.18, variants: 2, far: { h: 12, w: 1.05, color: 0x2f4a30, round: false }, ...evergreen({ h: 12, r: 1.05, trunk: 0.2, bare: 0.04, layers: 22, points: 7, taper: 0.45, droop: -0.75, bark: 0x6b5a4a, green: [0x35552f, 0x486a3a] }) },
  { name: 'juniper', trunk: 0.16, variants: 2, far: { h: 4.6, w: 2, color: 0x5a6e45, round: true }, ...evergreen({ h: 4.6, r: 2.2, trunk: 0.24, bare: 0.06, layers: 9, points: 8, taper: 0.5, droop: -0.2, bark: 0x7d6a58, green: [0x5c7446, 0x76895a] }) },
  { name: 'larch', trunk: 0.2, variants: 2, far: { h: 15, w: 2, color: 0x8a963c, round: false }, ...evergreen({ h: 15, r: 2.3, trunk: 0.23, bare: 0.16, layers: 14, points: 6, taper: 0.8, droop: 0.3, bark: 0x7c6350, green: [0x8a9a3e, 0xa9a844] }) },
  { name: 'palm', trunk: 0.22, variants: 3, far: { h: 11, w: 2.6, color: 0x5d7a3a, round: true }, grow: palm },
  { name: 'cactus', trunk: 0.26, variants: 3, far: { h: 5, w: 0.35, color: 0x5a7043, round: false }, grow: cactus },
];
/** Species numbers by name. */
export const KIND = Object.fromEntries(SPECIES.map((s, i) => [s.name, i])) as Record<string, number>;

const CELL = 8, NONE: Obstacle[] = [];
/** Every tree in a world, packed small, findable by place. */
/** Boulders bigger than this are solid; the bike bumps over smaller ones. */
export const SOLID = 0.95;
export const rockOf = (d: ArrayLike<number>, o: number): Obstacle => ({ x: d[o], z: d[o + 1], r: d[o + 2] * 0.42, h: d[o + 2] * 0.42, rock: true });
export class TreeSet {
  /** Boulders in this set can be hit. */
  solid = false;
  /** x, z, scale, turn, species, five numbers a tree. */
  data: Float32Array = new Float32Array(5 * 2000);
  count = 0;
  /** Trees sorted by 8 m square: those of square c are order[start[c]] to order[start[c + 1] - 1]. */
  start = new Uint32Array(0); order = new Uint32Array(0);
  readonly side: number;
  constructor(readonly size: number, readonly cx = 0, readonly cz = 0) { this.side = Math.ceil(size / CELL); }
  add(x: number, z: number, scale: number, turn: number, kind: number) {
    if ((this.count + 1) * 5 > this.data.length) { const d = new Float32Array(this.data.length * 2); d.set(this.data); this.data = d; }
    this.data.set([x, z, scale, turn, kind], this.count++ * 5);
  }
  private square(x: number, z: number) { const c = (v: number) => Math.min(this.side - 1, Math.max(0, Math.floor((v + this.size / 2) / CELL))); return c(z - this.cz) * this.side + c(x - this.cx); }
  finish() {
    this.data = this.data.slice(0, this.count * 5);
    this.start = new Uint32Array(this.side * this.side + 1); this.order = new Uint32Array(this.count);
    for (let i = 0; i < this.count; i++) this.start[this.square(this.data[i * 5], this.data[i * 5 + 1]) + 1]++;
    for (let c = 0; c < this.side * this.side; c++) this.start[c + 1] += this.start[c];
    const next = this.start.slice();
    for (let i = 0; i < this.count; i++) this.order[next[this.square(this.data[i * 5], this.data[i * 5 + 1])]++] = i;
  }
  /** Fell every tree where `there` says so. */
  remove(there: (x: number, z: number) => boolean) {
    const d = this.data; let n = 0;
    for (let i = 0; i < this.count; i++) if (!there(d[i * 5], d[i * 5 + 1])) { if (n !== i) d.copyWithin(n * 5, i * 5, i * 5 + 5); n++; }
    this.count = n; this.finish();
  }
  /** How many trees stand in the 8 m square round a place. */
  density(x: number, z: number) {
    if (Math.abs(x - this.cx) >= this.size / 2 || Math.abs(z - this.cz) >= this.size / 2) return 0;
    const c = this.square(x, z); return this.start[c + 1] - this.start[c];
  }
  /** Calls back with every tree in the squares within `r` of a place. */
  near(x: number, z: number, r: number, f: (i: number) => void) {
    x -= this.cx; z -= this.cz;
    const h = this.size / 2 + r;
    if (Math.abs(x) > h || Math.abs(z) > h) return;
    const c = (v: number) => Math.floor((v + this.size / 2) / CELL), lim = (v: number) => Math.min(this.side - 1, Math.max(0, v));
    for (let j = lim(c(z - r)); j <= lim(c(z + r)); j++) { const a = this.start[j * this.side + lim(c(x - r))], b = this.start[j * this.side + lim(c(x + r)) + 1]; for (let q = a; q < b; q++) f(this.order[q]); }
  }
  /** Trunks for the bike to hit, looked up a square at a time. */
  finder() {
    const seen = new Map<number, Obstacle[]>();
    return (x: number, z: number): readonly Obstacle[] => {
      const key = Math.floor(z / CELL) * 65536 + Math.floor(x / CELL);
      let list = seen.get(key);
      if (!list) {
        if (seen.size > 4000) seen.clear();
        list = NONE;
        const made: Obstacle[] = [], d = this.data;
        this.near((Math.floor(x / CELL) + 0.5) * CELL, (Math.floor(z / CELL) + 0.5) * CELL, CELL, (i) => { const o = i * 5; if (SPECIES[d[o + 4]].trunk) made.push({ x: d[o], z: d[o + 1], r: SPECIES[d[o + 4]].trunk * d[o + 2], h: 6 }); else if (this.solid && d[o + 4] === KIND.boulder && d[o + 2] > SOLID) made.push(rockOf(d, o)); });
        if (made.length) list = made;
        seen.set(key, list);
      }
      return list;
    };
  }
}

const NEAR = PHONE ? 75 : 165, BLOCK = 256, SHADE = 48;
/** How far full trees, and their shadows, go in the look that's on. */
const nearBy = () => (GFX.on ? level.trees() : NEAR * SIGHT.detail), shadeBy = () => (GFX.on ? Math.min(level.shadowFar() * 0.8, level.trees()) : SHADE), closeBy = () => level.shadowFar() * 0.27 + 20;
/** Most trees of one kind and shape that can stand at full detail. */
const roomFor = () => Math.min(12000, Math.ceil(2400 * Math.max(1, (nearBy() / 200) ** 2)));
interface Stand { set: TreeSet; heights: Float32Array; far: ({ mesh?: THREE.InstancedMesh; round: boolean } & Block4)[] }
/** V4's trees are loaded and photographed, ready to draw. */
export const ready4 = () => GFX.next && TREES.ready && CARDS.count > 0;
/** Finish V4's trees once they've loaded: kinds that weren't grown afresh join in with their older shapes, then each has its picture taken. */
export function prepare4(gl: THREE.WebGLRenderer) {
  if (!TREES.ready || CARDS.count) return;
  SPECIES.forEach((sp, k) => { if (!TREES.near.has(sp.name)) for (const [to, near] of [[TREES.near, true], [TREES.mid, false]] as const) to.set(sp.name, Array.from({ length: sp.variants }, (_, v) => { const old = sp.fine ? sp.fine(k * 31 + v * 7 + 5, near) : sp.grow(k * 31 + v * 7 + 5); return adopt(old); })); });
  photograph(gl, SPECIES.map((sp) => [sp.name, TREES.near.get(sp.name)!]));
}
/** Draws TreeSets: full trees around the viewer, simple shapes all the way out. */
export class Forest {
  readonly group = new THREE.Group();
  private near: THREE.InstancedMesh[] = [];
  /** V2's trees: detailed ones close by, lighter ones beyond. Grown the first time V2 is on. */
  private v2?: [THREE.InstancedMesh[], THREE.InstancedMesh[]];
  private shaded = new Map<THREE.InstancedMesh, number>();
  /** Of those, the ones V2's close, sharp shadow map needs. */
  private closest = new Map<THREE.InstancedMesh, number>();
  private first: number[] = [];
  private stands = new Map<string, Stand>(); private v4?: Forest4;
  private pointed = farCone(); private round = farBall();
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide, map: foliagePicture(), alphaTest: 0.42 });
  private farMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  private fine?: THREE.Texture; private painted?: THREE.Texture;
  private room = roomFor(); private art = GFX.art;
  private hole = { value: new THREE.Vector3(1e9, 0, 1e9) };
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private c = new THREE.Color();

  /** `thin`: share of the trees still drawn beyond 1.5 km, thinning out `from` this far. */
  constructor(set: TreeSet | undefined, private ground: { heightAt(x: number, z: number): number }, public see: number, private thin = 0.55, private from = 700) {
    if (PHONE) { this.thin = Math.min(thin, 0.16); this.from = 200; }
    this.near = this.plant((sp, seed) => sp.grow(seed));
    // Both sides of a leaf take the light of the tree's outline, so crowns look soft and full.
    this.mat.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        // Leaves dissolve right in front of the camera, so they never blind the rider.
        .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\nif (vMapUv.x > .334 && length(vViewPosition) < 2. + 3.5*fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453)) discard;');
    };
    // Distant trees step aside where the full ones stand.
    this.farMat.onBeforeCompile = (s) => {
      s.uniforms.hole = this.hole;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 hole;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nif (distance(instanceMatrix[3].xz, hole.xz) < hole.y) transformed *= 0.;`);
    };
    const plain = this.mat.map!;
    enhance(this.mat, 'leaf', () => { this.mat.alphaToCoverage = GFX.on && level.post(); this.mat.map = GFX.art ? (this.painted ??= paintedFoliage()) : GFX.on ? (this.fine ??= foliagePicture(true)) : plain; }); enhance(this.farMat, 'far', () => { this.farMat.flatShading = !GFX.on; }); // smooth leaf edges in V2
    if (set) for (const _ of this.add('all', set)) { /* all at once */ }
  }
  /** One set of meshes, a few variants of every species. */
  private plant(grow: (sp: Species, seed: number) => THREE.BufferGeometry) {
    const out: THREE.InstancedMesh[] = [];
    SPECIES.forEach((sp, k) => {
      this.first[k] = out.length;
      for (let v = 0; v < sp.variants; v++) {
        const mesh = new THREE.InstancedMesh(grow(sp, k * 31 + v * 7 + 5), this.mat, this.room);
        mesh.setColorAt(0, this.c.set(1, 1, 1)); mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = GFX.on;
        // Shadows only show close by, so only the closest trees, kept at the front of the list, are drawn into them.
        const full = { n: 0 }; mesh.onBeforeShadow = (_r, _o, _c, light) => { full.n = mesh.count; mesh.count = (light.userData.close ? this.closest : this.shaded).get(mesh) ?? 0; }; mesh.onAfterShadow = () => { mesh.count = full.n; };
        out.push(mesh); this.group.add(mesh);
      }
    });
    return out;
  }
  /** Add trees, a block at a time so it can be spread over frames. `heights`: the ground at each tree, if known. */
  *add(key: string, set: TreeSet, heights?: Float32Array): Generator<void> {
    const lists = new Map<string, number[]>(), d = set.data, st: Stand = { set, heights: heights ?? new Float32Array(set.count), far: [] };
    if (!heights) for (let i = 0; i < set.count; i++) st.heights[i] = this.ground.heightAt(d[i * 5], d[i * 5 + 1]);
    this.stands.set(key, st);
    for (let i = 0; i < set.count; i++) {
      const o = i * 5, f = SPECIES[d[o + 4]].far;
      if (!f.h) continue;
      const k = `${Math.floor(d[o] / BLOCK)},${Math.floor(d[o + 1] / BLOCK)},${+f.round}`, l = lists.get(k);
      if (l) l.push(i); else lists.set(k, [i]);
    }
    const rnd = mulberry(9);
    for (const [k, list] of lists) {
      yield;
      if (this.stands.get(key) !== st) return; // dropped meanwhile
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } // shuffled, so thinning is even
      if (PHONE) list.length = Math.ceil(list.length * 0.6);
      const [bx, bz, r] = k.split(',').map(Number), block: Stand['far'][number] = { round: !!r, list, x: (bx + 0.5) * BLOCK, z: (bz + 0.5) * BLOCK };
      if (this.v4) this.v4.seat(st, block); else this.simple(st, block); st.far.push(block);
    }
    this.hole.value.x = 1e9;
  }
  /** One block of far trees as plain shapes, for the looks before V4. */
  private simple(st: Stand, b: Stand['far'][number]) {
    const d = st.set.data; b.mesh = new THREE.InstancedMesh(b.round ? this.round : this.pointed, this.farMat, b.list.length);
    b.list.forEach((i, a) => b.mesh!.setColorAt(a, this.tint(st.set, i, this.c.set(SPECIES[d[i * 5 + 4]].far.color)))); this.seat(st, b); this.group.add(b.mesh);
  }
  remove(key: string) {
    const st = this.stands.get(key);
    if (!st) return;
    this.stands.delete(key);
    for (const b of st.far) { if (b.mesh) { this.group.remove(b.mesh); b.mesh.dispose(); } this.v4?.drop(b); } this.v4?.refresh();
  }
  /** Every tree its own shade. */
  private tint(set: TreeSet, i: number, c: THREE.Color) { const t = set.data[i * 5 + 3], a = (t * 7.13) % 1, b = (t * 3.71) % 1; c.r *= 0.78 + a * 0.5; c.g *= 0.82 + a * 0.36; c.b *= 0.78 + b * 0.4; return c; }

  /** Re-seat every tree, after the ground changes. With a place, only the stands around it. */
  settle(x?: number, z?: number) {
    for (const st of this.stands.values()) {
      const d = st.set.data, r = st.set.size / 2 + 300;
      if (x !== undefined && z !== undefined && (Math.abs(x - st.set.cx) > r || Math.abs(z - st.set.cz) > r)) continue;
      for (let i = 0; i < st.set.count; i++) st.heights[i] = this.ground.heightAt(d[i * 5], d[i * 5 + 1]);
      for (const f of st.far) { if (f.mesh) this.seat(st, f); if (f.card) this.v4?.seat(st, f); }
    }
    this.v4?.refresh();
    this.hole.value.x = 1e9;
  }
  private seat({ set, heights }: Stand, { mesh, list }: Stand['far'][number]) {
    if (!mesh) return;
    const d = set.data;
    list.forEach((i, a) => { const o = i * 5, f = SPECIES[d[o + 4]].far, s = d[o + 2]; mesh.setMatrixAt(a, this.m.compose(this.p.set(d[o], heights[i] - 0.3, d[o + 1]), this.q.setFromAxisAngle(UP, d[o + 3]), this.s.set(f.w * s, f.h * s, f.w * s))); });
    mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
  }
  /** Swap between V4's trees and the older ones when the look changes, or V4's have just arrived. */
  private hand() {
    const want = ready4(); if (want === !!this.v4) return;
    if (want) { for (const st of this.stands.values()) for (const b of st.far) if (b.mesh) { this.group.remove(b.mesh); b.mesh.dispose(); b.mesh = undefined; } for (const m of this.meshes()) { m.count = 0; m.visible = false; } this.v4 = new Forest4(SPECIES.map((s) => ({ name: s.name, low: !s.far.h })), this.stands); this.group.add(this.v4.group); }
    else { this.v4!.dispose(); this.v4 = undefined; for (const m of this.meshes()) m.visible = true; for (const st of this.stands.values()) for (const b of st.far) this.simple(st, b); this.hole.value.x = 1e9; }
  }
  update(cam: THREE.Vector3) {
    this.hand(); if (this.v4) { this.v4.update(cam, this.see); return; }
    for (const st of this.stands.values()) for (const f of st.far) {
      // Thin the forest with distance: far off, some of the trees look like all of them.
      const d = Math.hypot(f.x - cam.x, f.z - cam.z);
      if (!f.mesh) continue;
      f.mesh.visible = d < this.see + BLOCK * 0.7;
      f.mesh.count = Math.ceil(f.list.length * (d < this.from ? 1 : d > 1500 ? this.thin : 1 - ((1 - this.thin) * (d - this.from)) / (1500 - this.from)));
    }
    const h = this.hole.value;
    if (Math.hypot(h.x - cam.x, h.z - cam.z) < 14) return;
    if (GFX.on) this.v2 ??= [this.plant((sp, q) => (GFX.art && sp.art ? sp.art(q, true) : sp.fine ? sp.fine(q, true) : sp.grow(q))), this.plant((sp, q) => (GFX.art && sp.art ? sp.art(q, false) : sp.fine ? sp.fine(q, false) : sp.grow(q)))];
    const near = nearBy(), shade = shadeBy(), [inner, outer] = GFX.on ? this.v2! : [this.near, this.near], all = this.meshes(), detail = level.detail();
    h.set(cam.x, near, cam.z);
    for (const m of all) m.count = 0;
    const fill = (from: number, to: number) => { for (const { set, heights } of this.stands.values()) { const d = set.data; set.near(h.x, h.z, to, (i) => {
      const o = i * 5, away = Math.hypot(d[o] - h.x, d[o + 1] - h.z);
      if (away >= to || away < from) return;
      const k = d[o + 4], mesh = (away < detail ? inner : outer)[this.first[k] + (i % SPECIES[k].variants)];
      if (mesh.count >= mesh.instanceMatrix.count) return;
      const a = mesh.count++, s = d[o + 2];
      mesh.setMatrixAt(a, this.m.compose(this.p.set(d[o], heights[i], d[o + 1]), this.q.setFromAxisAngle(UP, d[o + 3]), this.s.setScalar(s)));
      mesh.setColorAt(a, this.tint(set, i, this.c.set(1, 1, 1)));
    }); } };
    const close = Math.min(shade, closeBy());
    fill(0, close); for (const m of all) this.closest.set(m, m.count);
    fill(close, shade); for (const m of all) this.shaded.set(m, m.count);
    fill(shade, near);
    for (const m of all) { m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; }
  }
  /** Look again, after the look or a dial changes. */
  look() {
    this.hole.value.x = 1e9; this.v4?.refresh(); if (GFX.next) return;
    if (this.room !== roomFor() || this.art !== GFX.art) { // other trees, or space for more of them
      const old = this.meshes(), all = this.room !== roomFor(); this.room = roomFor(); this.art = GFX.art;
      for (const m of all ? old : this.v2 ? [...this.v2[0], ...this.v2[1]] : []) { this.group.remove(m); m.geometry.dispose(); m.dispose(); this.closest.delete(m); this.shaded.delete(m); }
      this.v2 = undefined; if (all) this.near = this.plant((sp, seed) => sp.grow(seed));
    }
    for (const m of this.meshes()) m.receiveShadow = GFX.on; }
  private meshes() { return this.v2 ? [...this.near, ...this.v2[0], ...this.v2[1]] : this.near; }
  dispose() {
    for (const k of [...this.stands.keys()]) this.remove(k); this.v4?.dispose(); this.v4 = undefined;
    for (const m of this.meshes()) { m.geometry.dispose(); m.dispose(); }
    this.pointed.dispose(); this.round.dispose();
    this.mat.map!.dispose(); this.fine?.dispose(); this.painted?.dispose(); this.mat.dispose(); this.farMat.dispose(); this.group.removeFromParent();
  }
}
const UP = new THREE.Vector3(0, 1, 0);
function farCone() {
  const pos: number[] = [], col: number[] = [], n = 5;
  for (const [y0, y1, r] of [[0.1, 0.66, 1], [0.42, 1, 0.66]]) for (let i = 0; i < n; i++) { const p = (q: number) => [Math.cos((q / n) * 6.283) * r, y0, Math.sin((q / n) * 6.283) * r]; pos.push(0, y1, 0, ...p(i + 1), ...p(i)); col.push(0.95, 0.95, 0.95, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}
function farBall() {
  const g = new THREE.IcosahedronGeometry(1, 0).toNonIndexed(), n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.fill(0.72 + 0.28 * (g.attributes.position.getY(i) * 0.5 + 0.5), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g.scale(1, 0.38, 1).translate(0, 0.6, 0);
}
