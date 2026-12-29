import { Vector2 } from 'three';
import { PHONE } from '../phone';

/** Graphics V1, the original look; V2, the realistic one; V3, painted; or V4, in between and the quickest for what it shows. The later ones only add to materials while they're on, so V1 never changes. */
export const LOOKS = { v1: 'Graphics V1', v2: 'Graphics V2', v3: 'Graphics V3', v4: 'Graphics V4' } as const;
export type Look = keyof typeof LOOKS;

/** Sharp screens have many more pixels to fill, and some to spare. */
const DENSE = typeof devicePixelRatio === 'number' && devicePixelRatio > 1.3;

/** V2's sliders, all 0 to 1. */
export interface Dials { res: number; shadows: number; ao: number; glow: number; ground: number; water: number; plants: number }
/** `on`: V2 or later. `art`: V3, which draws with V2's machinery in its own style. `next`: V4. `steady`: V4 may draw fewer pixels to keep the frame rate up. */
export const GFX: { on: boolean; art: boolean; next: boolean; steady: boolean; all: number; dials: Dials } = { on: false, art: false, next: false, steady: true, all: 0.6, dials: from(0.6) };

/** What the one overall slider sets everything to. */
export function from(q: number): Dials {
  return { res: Math.min(1, DENSE ? q : 0.3 + q), shadows: Math.max(0.1, q), ao: q < 0.2 ? 0 : q, glow: q < 0.1 ? 0 : 0.5, ground: q, water: q, plants: q };
}

/** V4 became the default after people had already picked a look, so it has its own key and everyone sees it once. */
const LOOK = 'graphics-look', DIALS = 'graphics-v2', unit = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
export function loadGraphics() {
  GFX.all = PHONE ? 0.15 : DENSE ? 0.45 : 0.6; GFX.dials = from(GFX.all);
  setLook('v4');
  try {
    const look = localStorage.getItem(LOOK); if (look && look in LOOKS) setLook(look as Look); GFX.steady = localStorage.getItem('graphics-steady') !== '0';
    const s = JSON.parse(localStorage.getItem(DIALS) ?? '{}');
    GFX.all = unit(s?.all, GFX.all); GFX.dials = from(GFX.all);
    for (const k of Object.keys(GFX.dials) as (keyof Dials)[]) GFX.dials[k] = unit(s?.[k], GFX.dials[k]);
  } catch { /* unreadable: keep the defaults */ }
}
export function saveGraphics() {
  localStorage.setItem(LOOK, lookNow()); localStorage.setItem('graphics-steady', `${+GFX.steady}`);
  localStorage.setItem(DIALS, JSON.stringify({ all: GFX.all, ...GFX.dials }));
}

export const lookNow = (): Look => (GFX.next ? 'v4' : GFX.art ? 'v3' : GFX.on ? 'v2' : 'v1');
export function setLook(l: Look) { GFX.on = l !== 'v1'; GFX.art = l === 'v3'; GFX.next = l === 'v4'; }

/** How far things are drawn, in every look. `view`: metres to where the land fades into the sky. `detail`: how far full trees, grass, fences and fine ground go, 1 being normal. */
export const SIGHT = { view: 5500, detail: 1 }, FULL_VIEW = 5500, VIEW_RANGE = [500, 12000] as const, DETAIL_RANGE = [0.5, 2.5] as const;
/** Start and end of the haze, shared by every hand-written shader. */
export const HAZE = new Vector2(1, 1000);
export function loadSight() {
  try { const s = JSON.parse(localStorage.getItem('view-distance') ?? '{}'), n = (v: unknown, [a, b]: readonly [number, number], d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d); SIGHT.view = n(s?.view, VIEW_RANGE, 5500); SIGHT.detail = n(s?.detail, DETAIL_RANGE, 1); } catch { /* keep the defaults */ }
}
export const saveSight = () => localStorage.setItem('view-distance', JSON.stringify(SIGHT));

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
  grass: () => 2 * Math.round(Math.min(2, SIGHT.detail) * ((PHONE ? 34 : 44) + (PHONE ? 20 : 48) * GFX.dials.plants)),
  /** Trees closer than this get every bough (m). */
  detail: () => (PHONE ? 8 : 12) + 28 * GFX.dials.plants,
  trees: () => ((PHONE ? 60 : 100) + (PHONE ? 40 : 100) * GFX.dials.plants) * SIGHT.detail,
};
