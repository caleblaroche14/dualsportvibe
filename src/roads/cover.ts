/** Works out what covers the ground, from land cover maps and aerial or satellite photos. */

/** Classes of the Esri / Impact Observatory 10 m land cover map. */
export const LAND = { none: 0, water: 1, trees: 2, wet: 4, crops: 5, built: 7, bare: 8, snow: 9, cloud: 10, range: 11 } as const;
/** The colours the map service draws them in. */
const LEGEND: [number, number, number, number][] = [
  [LAND.water, 26, 91, 171], [LAND.trees, 53, 130, 33], [LAND.wet, 135, 209, 158], [LAND.crops, 255, 219, 92], [LAND.built, 237, 2, 42],
  [LAND.bare, 237, 233, 228], [LAND.snow, 242, 250, 255], [LAND.cloud, 200, 200, 200], [LAND.range, 239, 207, 168],
];
export function landOf(r: number, g: number, b: number): number {
  let best = 900, kind: number = LAND.none; // anything not close to a legend colour is unknown
  for (const [k, R, G, B] of LEGEND) { const d = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2; if (d < best) { best = d; kind = k; } }
  return kind;
}

/** What one square of ground looks like: average colour, and how speckled it is. */
export interface Look {
  /** r, g, b per square, 0-255. */
  rgb: Uint8Array;
  /** Local contrast, 0-255. Tree crowns are speckled, mown grass isn't. */
  grain: Uint8Array;
  /** Fine enough to tell single trees and roofs apart. */
  sharp: boolean;
}

/** Shares of each square, 0-255. */
export interface Cover {
  m: number;
  tree: Uint8Array; open: Uint8Array; dirt: Uint8Array; hard: Uint8Array; water: Uint8Array;
  land: Uint8Array;
}

type Stats = [mean: number, sd: number][]; // brightness, green, warm, grain
/** Typical looks, for where a place has no clear examples of its own. */
const TYPICAL: Record<'sharp' | 'soft', Stats[]> = {
  //      brightness   green       warm        grain
  sharp: [
    [[74, 20], [7, 6], [3, 7], [17, 6]],     // trees
    [[122, 26], [9, 7], [8, 7], [7, 4]],     // grass, crops
    [[156, 26], [0, 4], [14, 6], [9, 5]],    // bare earth
    [[172, 36], [-1, 4], [2, 5], [24, 10]],  // roofs, paving
    [[62, 24], [1, 6], [-9, 8], [3, 3]],     // water
  ],
  soft: [
    [[38, 13], [9, 7], [2, 8], [6, 8]],
    [[74, 22], [8, 8], [12, 9], [6, 8]],
    [[118, 30], [0, 5], [18, 8], [8, 9]],
    [[112, 28], [-1, 4], [2, 6], [13, 9]],
    [[30, 16], [1, 8], [-12, 10], [3, 5]],
  ],
};
/** How likely each cover is before looking at the photo: trees, open, dirt, hard, water. */
const BEFORE: Record<number, number[]> = {
  [LAND.none]: [0.3, 0.45, 0.12, 0.1, 0.03],
  [LAND.water]: [0.02, 0.02, 0.01, 0.005, 0.945],
  [LAND.trees]: [0.9, 0.07, 0.02, 0.008, 0.002],
  [LAND.wet]: [0.25, 0.5, 0.03, 0.01, 0.21],
  [LAND.crops]: [0.05, 0.87, 0.06, 0.018, 0.002],
  [LAND.built]: [0.3, 0.33, 0.05, 0.315, 0.005],
  [LAND.bare]: [0.03, 0.12, 0.8, 0.04, 0.01],
  [LAND.snow]: [0.03, 0.2, 0.74, 0.02, 0.01],
  [LAND.cloud]: [0.3, 0.45, 0.12, 0.1, 0.03],
  [LAND.range]: [0.14, 0.72, 0.12, 0.015, 0.005],
};
/** Which land class teaches the look of which cover. Built-up land is too mixed to teach anything. */
const TEACHES: Record<number, number> = { [LAND.trees]: 0, [LAND.crops]: 1, [LAND.range]: 1, [LAND.bare]: 2, [LAND.water]: 4 };

/**
 * Splits every square into trees, open ground, dirt, hard surfaces and water. The land cover map says roughly
 * what is where; the photo then refines it. How forest or grass looks changes with season, light and camera,
 * so the typical looks are first corrected with this place's own examples.
 */
export function readCover(m: number, land: Uint8Array, look?: Look): Cover {
  const n = m * m, share = Array.from({ length: 5 }, () => new Float32Array(n));
  if (!look) for (let k = 0; k < n; k++) { const b = BEFORE[land[k]] ?? BEFORE[0], top = b.indexOf(Math.max(...b)); for (let c = 0; c < 5; c++) share[c][k] = c === top ? 0.85 : 0; }
  else {
    const f = [0, 1, 2, 3].map(() => new Float32Array(n));
    for (let k = 0; k < n; k++) {
      const r = look.rgb[k * 3], g = look.rgb[k * 3 + 1], b = look.rgb[k * 3 + 2], sum = r + g + b + 12;
      f[0][k] = 0.3 * r + 0.59 * g + 0.11 * b; f[1][k] = ((2 * g - r - b) / sum) * 100; f[2][k] = ((r - b) / sum) * 100; f[3][k] = look.grain[k];
    }
    const stats = TYPICAL[look.sharp ? 'sharp' : 'soft'].map((s) => s.map((v) => [...v] as [number, number]));
    for (const c of [0, 1, 2, 4]) {
      let count = 0; const s1 = [0, 0, 0, 0], s2 = [0, 0, 0, 0];
      for (let k = 0; k < n; k++) if (TEACHES[land[k]] === c) { count++; for (let q = 0; q < 4; q++) { s1[q] += f[q][k]; s2[q] += f[q][k] ** 2; } }
      const w = count / (count + 700);
      for (let q = 0; q < 4 && count; q++) {
        const mean = s1[q] / count, sd = Math.sqrt(Math.max(0, s2[q] / count - mean * mean)), [m0, d0] = stats[c][q];
        // A wide spread means the examples are mixed, so never let one cover swallow the rest.
        stats[c][q] = [m0 + (mean - m0) * w, Math.min(d0 * 1.5, Math.max(d0 * 0.6, d0 + (sd - d0) * w))];
      }
    }
    const p = [0, 0, 0, 0, 0], weigh = [0.8, 0.6, 0.6, look.sharp ? 0.6 : 0.15];
    for (let k = 0; k < n; k++) {
      const before = BEFORE[land[k]] ?? BEFORE[0];
      let top = -Infinity;
      for (let c = 0; c < 5; c++) {
        let l = Math.log(before[c]);
        for (let q = 0; q < 4; q++) { const [mean, sd] = stats[c][q], d = (f[q][k] - mean) / sd; l -= weigh[q] * (Math.min(d * d, 14) / 2 + Math.log(sd)); }
        p[c] = l; if (l > top) top = l;
      }
      let sum = 0;
      for (let c = 0; c < 5; c++) sum += p[c] = Math.exp(p[c] - top);
      for (let c = 0; c < 5; c++) share[c][k] = p[c] / sum;
    }
  }
  const [tree, open, dirt, hard, water] = share.map((s) => soften(s, m));
  return { m, tree, open, dirt, hard, water, land };
}

/** Average with the neighbours, so single odd squares don't show. */
function soften(a: Float32Array, m: number) {
  const out = new Uint8Array(m * m);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    let s = 0, w = 0;
    for (let y = Math.max(0, j - 1); y <= Math.min(m - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(m - 1, i + 1); x++) { const q = x === i && y === j ? 3 : 1; s += a[y * m + x] * q; w += q; }
    out[j * m + i] = Math.round((s / w) * 255);
  }
  return out;
}
