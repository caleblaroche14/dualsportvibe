/** The middle of a road or trail. `line` is x, z pairs. */
export interface Lane { line: ArrayLike<number>; half: number; surface: number; /** Colour of its earth, 0 to 1: see RoadStyle. */ soil?: number }
/** Finds the road at a place: metres to the side of its middle (left is minus), its half width, its surface, its soil. False if none is near. */
export type LaneAt = (x: number, z: number, out: number[]) => boolean;

const CELL = 8, PAST = 3;
/** Looks up unpaved roads by place, so Graphics V2 can draw ruts along them. */
export function laneFinder(lanes: Lane[]): LaneAt {
  const grid = new Map<number, number[]>(), segs: number[] = [], key = (i: number, j: number) => j * 65536 + i;
  for (const { line: L, half, surface, soil = 0.25 } of lanes) for (let q = 0; surface < 4 && q + 3 < L.length; q += 2) {
    const a = L[q], b = L[q + 1], c = L[q + 2], d = L[q + 3], r = half + PAST, id = segs.length;
    if (a === c && b === d) continue;
    segs.push(a, b, c, d, half, surface, soil);
    for (let j = Math.floor((Math.min(b, d) - r) / CELL); j <= Math.floor((Math.max(b, d) + r) / CELL); j++) for (let i = Math.floor((Math.min(a, c) - r) / CELL); i <= Math.floor((Math.max(a, c) + r) / CELL); i++) { const k = key(i, j), l = grid.get(k); if (l) l.push(id); else grid.set(k, [id]); }
  }
  return (x, z, out) => {
    const list = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    let best = Infinity;
    if (list) for (const s of list) {
      const dx = segs[s + 2] - segs[s], dz = segs[s + 3] - segs[s + 1], px = x - segs[s], pz = z - segs[s + 1], t = Math.min(1, Math.max(0, (px * dx + pz * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(px - t * dx, pz - t * dz), over = d - segs[s + 4];
      if (over < best && over < PAST) { best = over; out[0] = dx * pz - dz * px < 0 ? -d : d; out[1] = segs[s + 4]; out[2] = segs[s + 5]; if (out.length > 3) out[3] = segs[s + 6]; }
    }
    return best < Infinity;
  };
}
