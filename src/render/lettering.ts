import * as THREE from 'three';
import type { Finish, Kit, P3 } from './kit';

/** Lettering and artwork for bodywork, cut from flat outlines and laid on with `Kit.sticker`. */
export type Surface = (u: number, v: number) => THREE.Vector3;
export type Line = [number, number][];

/** Strokes of each letter in a unit box. */
const LETTERS: Record<string, Line[]> = {
  S: [[[1, 0.8], [0.86, 1], [0.14, 1], [0, 0.86], [0, 0.66], [0.14, 0.54], [0.86, 0.46], [1, 0.34], [1, 0.14], [0.86, 0], [0.14, 0], [0, 0.2]]], U: [[[0, 1], [0, 0.16], [0.16, 0], [0.84, 0], [1, 0.16], [1, 1]]], Z: [[[0, 1], [1, 1], [0, 0], [1, 0]]],
  K: [[[0, 0], [0, 1]], [[1, 1], [0.12, 0.48], [1, 0]]], I: [[[0.1, 0], [0.1, 1]]], D: [[[0, 0], [0, 1], [0.7, 1], [1, 0.74], [1, 0.26], [0.7, 0], [0, 0]]], R: [[[0, 0], [0, 1], [0.84, 1], [1, 0.86], [1, 0.62], [0.84, 0.48], [0.05, 0.48]], [[0.5, 0.48], [1, 0]]],
  C: [[[1, 0.8], [0.86, 1], [0.14, 1], [0, 0.86], [0, 0.14], [0.14, 0], [0.86, 0], [1, 0.2]]], F: [[[0, 0], [0, 1], [1, 1]], [[0, 0.52], [0.8, 0.52]]], H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]], N: [[[0, 0], [0, 1], [1, 0], [1, 1]]], A: [[[0, 0], [0.5, 1], [1, 0]], [[0.2, 0.34], [0.8, 0.34]]],
  O: [[[0.5, 0], [0.16, 0], [0, 0.18], [0, 0.82], [0.16, 1], [0.84, 1], [1, 0.82], [1, 0.18], [0.84, 0], [0.5, 0]]],
  '-': [[[0.15, 0.48], [0.85, 0.48]]], '4': [[[0.74, 0], [0.74, 1], [0, 0.3], [1, 0.3]]], '0': [[[0.5, 0], [0.16, 0], [0, 0.18], [0, 0.82], [0.16, 1], [0.84, 1], [1, 0.82], [1, 0.18], [0.84, 0], [0.5, 0]]],
};
/** A line given thickness, corners mitred. */
export function ribbon(p: Line, half: number): Line {
  const L: Line = [], R: Line = [], dir = (a: number[], b: number[]) => { const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y); return [x / l, y / l]; };
  p.forEach((q, i) => {
    const a = i ? dir(p[i - 1], q) : dir(q, p[1]), b = i < p.length - 1 ? dir(q, p[i + 1]) : a, nx = -(a[1] + b[1]), ny = a[0] + b[0], l = Math.hypot(nx, ny) || 1, m = half * Math.min(2, 2 / l);
    L.push([q[0] + (nx / l) * m, q[1] + (ny / l) * m]); R.push([q[0] - (nx / l) * m, q[1] - (ny / l) * m]);
  });
  return [...L, ...R.reverse()];
}
/** A flat patch laid on a surface at one spot: metres to the right and up, as someone facing it sees them. */
export function flat(S: Surface, u0: number, v0: number, right: THREE.Vector3, up: THREE.Vector3) {
  const e = 0.004, a = S(u0 + e, v0).sub(S(u0 - e, v0)).divideScalar(2 * e), b = S(u0, v0 + e).sub(S(u0, v0 - e)).divideScalar(2 * e), aa = a.dot(a), ab = a.dot(b), bb = b.dot(b), d = aa * bb - ab * ab;
  const solve = (w: THREE.Vector3): [number, number] => { const x = a.dot(w), y = b.dot(w); return [(bb * x - ab * y) / d, (aa * y - ab * x) / d]; }, r = solve(right), t = solve(up);
  return (x: number, y: number): [number, number] => [u0 + r[0] * x + t[0] * y, v0 + r[1] * x + t[1] * y];
}
export type Patch = ReturnType<typeof flat>;
/** Words centred on a patch: letter height, slant, stroke. */
export function word(k: Kit, S: Surface, at: Patch, text: string, h: number, f: Finish, out: P3, o: { slant?: number; weight?: number; wide?: number; lift?: number } = {}) {
  const wide = h * (o.wide ?? 0.72), half = h * (o.weight ?? 0.1), step = wide + half * 2 + h * 0.13, from = -(step * text.length) / 2 + half + h * 0.065;
  [...text].forEach((c, i) => { for (const l of LETTERS[c] ?? []) k.sticker(S, ribbon(l.map(([x, y]) => [from + i * step + x * wide, (y - 0.5) * (h - half * 2)]), half).map(([x, y]) => at(x + y * (o.slant ?? 0), y)), f, out, o.lift ?? 0.0032); });
}
/** Bodywork from a formula, its thickness going inward from the `out` side. */
export function skin(k: Kit, S: Surface, nu: number, nv: number, out: P3, paint: Finish, thick = 0.0035) {
  const a = S(0.52, 0.5).sub(S(0.48, 0.5)), b = S(0.5, 0.52).sub(S(0.5, 0.48)); return k.sheet(S, nu, nv, a.cross(b).dot(new THREE.Vector3(...out)) > 0 ? thick : -thick, paint);
}
