import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Kind } from './kinds';

type P2 = [number, number];
/** A vehicle in three materials: paint (takes the car's colour), glass and trim (keeps its own colours). Lamps are x, y, z, wide, tall. */
export interface Look { paint: THREE.BufferGeometry; glass: THREE.BufferGeometry; trim: THREE.BufferGeometry; front: number[]; rear: number[] }

const BLACK = 0x15161a, DARK = 0x24262b, CHROME = 0xb9bec4;
class Parts {
  private list: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color = 0xffffff) {
    const f = g.index ? g.toNonIndexed() : g, n = f.attributes.position.count, c = new THREE.Color(color), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    f.deleteAttribute('uv'); f.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (f !== g) g.dispose();
    this.list.push(f); return this;
  }
  box(x0: number, x1: number, y0: number, y1: number, wide: number, color?: number, z = 0) { return this.add(new THREE.BoxGeometry(x1 - x0, y1 - y0, wide).translate((x0 + x1) / 2, (y0 + y1) / 2, z), color); }
  /** A side outline pushed out to a width, with rounded edges. */
  slab(points: P2[], wide: number, round: number, arches: [number, number, number][] = [], color?: number) {
    const s = new THREE.Shape(); s.moveTo(...points[0]);
    for (const p of points.slice(1)) s.lineTo(...p);
    // Back to front along the sill, over each wheel.
    const y = points[0][1];
    for (const [x, cy, r] of arches) { const a = Math.asin((y - cy) / r); s.absarc(x, cy, r, Math.PI - a, a, true); }
    s.closePath();
    const b = round, g = new THREE.ExtrudeGeometry(s, { depth: wide - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 9 });
    return this.add(g.translate(0, 0, -(wide - 2 * b) / 2), color);
  }
  /** Eight-cornered block: bottom from x0 to x1 and half width w0 at y0, top likewise. */
  frustum(x0: number, x1: number, y0: number, w0: number, X0: number, X1: number, y1: number, w1: number, color?: number) {
    const g = new THREE.BoxGeometry(1, 1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const top = p.getY(i) > 0, f = p.getX(i) > 0, z = Math.sign(p.getZ(i)); p.setXYZ(i, top ? (f ? X1 : X0) : f ? x1 : x0, top ? y1 : y0, z * (top ? w1 : w0)); }
    const f = g.toNonIndexed(); f.computeVertexNormals(); return this.add(f, color);
  }
  /** A thin bar from a to b. */
  bar(a: number[], b: number[], t: number, color?: number) {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length(), g = new THREE.BoxGeometry(t, l, t * 0.7);
    return this.add(g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), color);
  }
  sides(f: (z: 1 | -1) => void) { f(1); f(-1); return this; }
  done() { const g = mergeGeometries(this.list)!; for (const q of this.list) q.dispose(); return g; }
}

/** Roof, pillars and windows, for anything with a separate cabin. */
function cabin(paint: Parts, glass: Parts, x0: number, x1: number, X0: number, X1: number, belt: number, top: number, w0: number, w1: number, posts: number[]) {
  glass.frustum(x0 + 0.03, x1 - 0.03, belt - 0.05, w0 - 0.025, X0 + 0.03, X1 - 0.03, top - 0.05, w1 - 0.025);
  paint.frustum(X0 - 0.03, X1 + 0.05, top - 0.09, w1 + 0.015, X0 + 0.12, X1 - 0.1, top, w1 - 0.12);
  paint.sides((z) => {
    paint.bar([x0, belt - 0.05, w0 * z], [X0, top - 0.05, w1 * z], 0.11).bar([x1, belt - 0.05, w0 * z], [X1, top - 0.05, w1 * z], 0.07);
    for (const p of posts) { const u = (p - x0) / (x1 - x0), q = X0 + (X1 - X0) * Math.min(1, Math.max(0, (p - X0) / (X1 - X0))); paint.bar([p, belt - 0.05, w0 * z], [u > 0 ? q : p, top - 0.05, w1 * z], 0.075); }
  });
}

export function shape(k: Kind): Look {
  const paint = new Parts(), glass = new Parts(), trim = new Parts(), hl = k.long / 2, hw = k.wide / 2, ax = k.base / 2, r = k.wheel, sill = r * 0.72;
  const arches: [number, number, number][] = [[-ax, r, r + 0.07], [ax, r, r + 0.07]];
  // The outline starts at the front bottom, runs over the top to the back, then along the sill.
  const outline = (p: P2[]) => p, front: number[] = [], rear: number[] = [];
  trim.box(-hl + 0.25, hl - 0.25, sill - 0.04, r * 2 + 0.05, k.wide - 0.55, BLACK);
  const mirrors = (x: number, y: number) => trim.sides((z) => trim.box(x - 0.09, x + 0.07, y, y + 0.15, 0.2, DARK, z * (hw + 0.06)));
  const face = (grille: number, h: number, plate = 0.42) => { trim.box(hl - 0.04, hl + 0.012, grille, grille + h, k.wide * 0.5, BLACK); trim.box(hl - 0.03, hl + 0.02, sill, sill + 0.13, k.wide * 0.86, DARK); trim.box(-hl - 0.02, -hl + 0.03, sill, sill + 0.15, k.wide * 0.86, DARK); trim.box(-hl - 0.018, -hl + 0.02, plate + 0.18, plate + 0.31, 0.32, 0xd8d6cc); };
  const seams = (xs: number[], y0: number, y1: number) => trim.sides((z) => { for (const x of xs) trim.box(x - 0.006, x + 0.006, y0, y1, 0.012, BLACK, z * (hw - 0.001)); });
  if (k.name === 'truck') {
    const back = 2.05;
    paint.slab(outline([[hl, 0.55], [hl, 1.35], [hl - 0.12, 1.5], [hl - 0.42, 2.42], [hl - 0.62, 2.52], [back + 0.1, 2.52], [back + 0.1, 0.55]]), k.wide - 0.16, 0.07, [[ax, r, r + 0.09]]);
    glass.frustum(hl - 0.45, hl - 0.08, 1.52, hw - 0.2, hl - 0.6, hl - 0.38, 2.3, hw - 0.26);
    trim.sides((z) => glass.box(back + 0.55, hl - 0.6, 1.5, 2.2, 0.02, undefined, z * (hw - 0.075)));
    trim.box(-hl, back - 0.05, 1.0, k.tall, k.wide, 0xe6e6e2).box(-hl + 0.1, hl - 0.4, 0.62, 0.98, 0.9, BLACK).box(-hl - 0.02, -hl + 0.06, 0.5, 0.62, k.wide - 0.2, DARK);
    trim.box(hl - 0.03, hl + 0.02, 0.86, 1.3, k.wide * 0.55, BLACK).box(hl - 0.05, hl + 0.06, 0.5, 0.72, k.wide - 0.12, CHROME).box(-hl - 0.012, -hl + 0.01, 1.05, k.tall - 0.1, 0.03, 0x8b8d90);
    trim.sides((z) => trim.box(hl - 0.62, hl - 0.5, 1.55, 2.0, 0.16, DARK, z * (hw + 0.12)));
    front.push(hl + 0.02, 0.98, hw - 0.34, 0.3, 0.17); rear.push(-hl - 0.03, 0.8, hw - 0.22, 0.24, 0.14);
  } else if (k.name === 'van') {
    paint.slab(outline([[hl, sill], [hl, 0.85], [hl - 0.12, 1.02], [hl - 0.72, 1.24], [hl - 1.28, 2.16], [hl - 1.6, k.tall], [-hl + 0.12, k.tall], [-hl, k.tall - 0.2], [-hl, sill]]), k.wide, 0.09, arches);
    glass.frustum(hl - 1.28, hl - 0.74, 1.27, hw - 0.16, hl - 1.62, hl - 1.25, 2.12, hw - 0.26);
    trim.sides((z) => glass.add(new THREE.ShapeGeometry(new THREE.Shape([[hl - 1.0, 1.3], [hl - 1.42, 1.95], [hl - 2.05, 1.95], [hl - 2.05, 1.3]].map(([x, y]) => new THREE.Vector2(x, y)))).applyMatrix4(new THREE.Matrix4().makeScale(1, 1, 1)).translate(0, 0, z * (hw + 0.006))));
    glass.box(-hl - 0.012, -hl + 0.02, 1.35, 1.95, k.wide * 0.72);
    face(0.55, 0.26); seams([hl - 2.12, hl - 0.95, -0.35], 0.5, 1.95); mirrors(hl - 1.05, 1.3);
    front.push(hl - 0.03, 0.9, hw - 0.27, 0.3, 0.19); rear.push(-hl - 0.012, 1.15, hw - 0.12, 0.13, 0.42);
  } else if (k.name === 'pickup') {
    const bed = -0.72;
    paint.slab(outline([[hl, sill + 0.08], [hl, 1.0], [hl - 0.1, 1.12], [1.32, 1.2], [bed, 1.2], [bed, 0.62], [-hl + 0.06, 0.62], [-hl, 0.62], [-hl, sill + 0.08]]), k.wide, 0.07, arches);
    // The bed: open on top, with a tailgate.
    paint.sides((z) => paint.box(-hl, bed, 0.95, 1.2, 0.09, undefined, z * (hw - 0.05))); paint.box(-hl, -hl + 0.08, 0.6, 1.2, k.wide - 0.04); trim.box(-hl + 0.1, bed, 0.9, 0.94, k.wide - 0.2, DARK);
    paint.sides((z) => paint.box(-hl + 0.02, bed, 0.62, 0.96, 0.12, undefined, z * (hw - 0.07)));
    cabin(paint, glass, bed + 0.03, 1.42, bed + 0.16, 0.62, 1.2, k.tall, hw - 0.08, hw - 0.24, [0.32]);
    face(0.66, 0.36, 0.5); seams([0.32, 1.3, bed + 0.1], 0.5, 1.18); mirrors(1.08, 1.24);
    trim.box(hl - 0.02, hl + 0.05, sill + 0.05, sill + 0.24, k.wide * 0.94, CHROME); trim.box(-hl - 0.06, -hl + 0.02, sill + 0.08, sill + 0.25, k.wide * 0.94, CHROME);
    front.push(hl - 0.012, 0.88, hw - 0.24, 0.3, 0.2); rear.push(-hl - 0.012, 0.98, hw - 0.1, 0.12, 0.34);
  } else {
    const hatch = k.name === 'hatch', suv = k.name === 'suv', belt = suv ? 1.08 : 0.93, nose = belt - (suv ? 0.12 : 0.2), deck = hatch || suv ? belt : belt + 0.02;
    const c0 = suv ? -hl + 0.1 : hatch ? -hl + 0.14 : -hl + 0.62, c1 = suv ? 1.12 : hatch ? 1.02 : 1.08, C0 = suv ? -hl + 0.42 : hatch ? -hl + 0.62 : -hl + 1.4, C1 = suv ? 0.4 : hatch ? 0.22 : 0.2;
    paint.slab(outline([[hl - 0.05, sill], [hl, nose - 0.22], [hl - 0.05, nose - 0.04], [hl - 0.22, nose], [c1 + 0.1, belt], [c0, deck], [-hl + 0.1, deck - 0.03], [-hl, deck - 0.2], [-hl + 0.05, sill]]), k.wide, 0.1, arches);
    cabin(paint, glass, c0, c1, C0, C1, belt, k.tall, hw - 0.1, hw - 0.27, suv ? [-0.2, -1.2] : hatch ? [-0.25] : [-0.32]);
    face(nose - 0.36, 0.2, sill + 0.05); seams([c1 - 0.15, suv ? -0.2 : hatch ? -0.25 : -0.32, suv || !hatch ? -1.2 : -0.25], sill + 0.1, belt - 0.03); mirrors(c1 - 0.3, belt + 0.02);
    if (suv) trim.sides((z) => { trim.box(C0 + 0.1, C1 - 0.1, k.tall + 0.01, k.tall + 0.05, 0.04, DARK, z * (hw - 0.36)); trim.box(-hl + 0.1, hl - 0.1, sill - 0.02, sill + 0.1, 0.05, DARK, z * (hw - 0.02)); });
    front.push(hl - 0.03, nose - 0.13, hw - 0.27, 0.36, 0.12); rear.push(-hl - 0.004, deck - 0.17, hw - 0.24, 0.36, 0.13);
  }
  trim.sides((z) => { for (const x of [-ax, ax]) trim.add(new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.06, 16).rotateX(Math.PI / 2).translate(x, r, z * (hw - 0.3)), BLACK); }); // dark behind each wheel
  return { paint: paint.done(), glass: glass.done(), trim: trim.done(), front, rear };
}

/** One wheel, 1 m in radius and 1 m wide, axle along z, outside toward +z. */
export function wheelShape() {
  const p = new Parts();
  p.add(new THREE.CylinderGeometry(1, 1, 0.86, 22, 1).rotateX(Math.PI / 2), 0x17181a).add(new THREE.CylinderGeometry(0.9, 1, 0.07, 22, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.465), 0x1c1d20).add(new THREE.CircleGeometry(0.9, 22).translate(0, 0, 0.44), 0x17181a);
  p.add(new THREE.RingGeometry(0.56, 0.68, 22).translate(0, 0, 0.47), CHROME).add(new THREE.CircleGeometry(0.16, 10).translate(0, 0, 0.49), CHROME);
  for (let i = 0; i < 5; i++) p.add(new THREE.PlaneGeometry(0.17, 0.5).translate(0, 0.36, 0.475).rotateZ((i / 5) * Math.PI * 2), 0xa9aeb5);
  return p.done();
}
