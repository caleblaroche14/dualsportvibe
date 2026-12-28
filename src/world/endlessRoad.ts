import type { Road } from '../roads/build';
import { mulberry, type Plant } from './demoTrack';
import type { Terrain } from './terrain';

/**
 * How far the scenery jumps ahead to keep up with the bike. The world repeats
 * exactly at this distance (whole tree blocks, whole paint dashes), so the jump
 * can't be seen. The bike's own position just keeps counting up.
 */
export const REPEAT = 1152;
export const ROAD_NAME = 'Endless road';
const CELLS = 3072, HALF = 4;

/** Dead flat, dead straight, along x. */
export function buildEndless(t: Terrain) {
  t.reset(CELLS, 1);
  const half = CELLS / 2, n = CELLS / 2 + 1, line = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) line[i * 2] = i * 2 - half;
  for (let j = half - HALF; j <= half + HALF; j++) t.surfaces.fill(4, j * t.n, (j + 1) * t.n);
  const road: Road = { name: ROAD_NAME, rank: 6, half: HALF, surface: 4, oneway: false, line, junction: new Uint8Array(n) };

  const rnd = mulberry(21), plants: Plant[] = [];
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * REPEAT, side = rnd() < 0.5 ? -1 : 1, z = side * (13 + 240 * rnd() ** 1.7), roll = rnd();
    const p: Plant = { x, z, scale: 0.75 + rnd() * 0.9, rot: rnd() * 6.28, kind: roll < 0.4 ? 'pine' : roll < 0.85 ? 'bush' : 'rock' };
    for (let k = -2; k <= 1; k++) if (Math.abs(x + k * REPEAT) < half) plants.push({ ...p, x: x + k * REPEAT });
  }
  const trunks = plants.filter((p) => p.kind === 'pine').map((p) => ({ x: p.x, z: p.z, r: 0.17 * p.scale, h: 4 }));
  return { road, plants, trunks, start: { x: 0, z: 2, yaw: 0 } };
}
