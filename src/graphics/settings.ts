import { PHONE } from '../phone';

/** Graphics V1, the original look, or V2, the realistic one. V2 only adds to materials while it is on, so V1 never changes. */
export const LOOKS = { v1: 'Graphics V1', v2: 'Graphics V2' } as const;
export type Look = keyof typeof LOOKS;

/** Sharp screens have many more pixels to fill, and some to spare. */
const DENSE = typeof devicePixelRatio === 'number' && devicePixelRatio > 1.3;

/** V2's sliders, all 0 to 1. */
export interface Dials { res: number; shadows: number; ao: number; glow: number; ground: number; water: number; plants: number }
export const GFX: { on: boolean; all: number; dials: Dials } = { on: false, all: 0.6, dials: from(0.6) };

/** What the one overall slider sets everything to. */
export function from(q: number): Dials {
  return { res: Math.min(1, DENSE ? q : 0.3 + q), shadows: Math.max(0.1, q), ao: q < 0.2 ? 0 : q, glow: q < 0.1 ? 0 : 0.5, ground: q, water: q, plants: q };
}

const LOOK = 'graphics', DIALS = 'graphics-v2', unit = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
export function loadGraphics() {
  GFX.all = PHONE ? 0.15 : DENSE ? 0.45 : 0.6; GFX.dials = from(GFX.all);
  try {
    GFX.on = localStorage.getItem(LOOK) === 'v2';
    const s = JSON.parse(localStorage.getItem(DIALS) ?? '{}');
    GFX.all = unit(s?.all, GFX.all); GFX.dials = from(GFX.all);
    for (const k of Object.keys(GFX.dials) as (keyof Dials)[]) GFX.dials[k] = unit(s?.[k], GFX.dials[k]);
  } catch { /* unreadable: keep the defaults */ }
}
export function saveGraphics() {
  localStorage.setItem(LOOK, GFX.on ? 'v2' : 'v1');
  localStorage.setItem(DIALS, JSON.stringify({ all: GFX.all, ...GFX.dials }));
}

/** The dials turned into what the drawing code needs. */
export const level = {
  /** Pixels drawn per screen point, up to `full`. */
  res: (full: number) => { const low = Math.min(0.75, full * 0.6); return low + (full - low) * GFX.dials.res; },
  shadowSize: () => (GFX.dials.shadows <= 0 ? 0 : GFX.dials.shadows < 0.3 ? 1024 : GFX.dials.shadows < 0.8 ? 2048 : 3072),
  shadowFar: () => 45 + 115 * GFX.dials.shadows,
  aoSamples: () => (GFX.dials.ao <= 0 ? 0 : GFX.dials.ao < 0.4 ? 6 : GFX.dials.ao < 0.8 ? 10 : 16),
  /** 0 colour only, 1 textures, 2 textures at two sizes with bumps. */
  ground: () => (GFX.dials.ground < 0.12 ? 0 : GFX.dials.ground < 0.45 ? 1 : 2),
  /** 0 ripples and sky, 1 depth and foam as well, 2 reflects the land too. */
  water: () => (GFX.dials.water < 0.2 ? 0 : GFX.dials.water < 0.45 ? 1 : 2),
  /** Whether anything needs the extra passes after the scene is drawn. */
  post: () => GFX.dials.ao > 0 || GFX.dials.glow > 0 || level.water() > 0,
  waterSteps: () => (GFX.dials.water < 0.8 ? 16 : 32),
  /** Clumps of grass each way, and how far full trees go (m). */
  grass: () => 2 * Math.round((PHONE ? 34 : 44) + (PHONE ? 20 : 48) * GFX.dials.plants),
  /** Trees closer than this get every bough (m). */
  detail: () => (PHONE ? 8 : 12) + 28 * GFX.dials.plants,
  trees: () => (PHONE ? 60 : 100) + (PHONE ? 40 : 100) * GFX.dials.plants,
};
