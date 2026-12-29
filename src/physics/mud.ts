import type { Wheel } from './motorcycle';
import type { Surface, World } from './world';
import { approach, clamp, smoothstep } from './math';

/** Soft ground that changes: how soaked it is, where water stands, and how much wheels have stirred it up. */
export interface Soak {
  /** 0 dry to 1 soaked. */
  wet: number;
  /** Height of standing water here, or -Infinity. */
  waterAt(x: number, z: number): number;
  /** 0 untouched to 1 stirred to soup. */
  churnAt(x: number, z: number): number;
  churn(x: number, z: number, more: number): void;
}

/** Tune the mud here. */
export const MIRE = {
  /** Share of grip lost once the tyre is buried, and how deep that is (m). */
  smear: 0.3, buried: 0.13,
  /** Push against a wheel ploughing 1 m deep, as a share of its load. */
  plough: 1.1,
  /** It pushes back harder the faster you hit it: twice as hard at this speed (m/s), up to `slam` times. */
  shove: 7, slam: 3.2,
  /** How much deeper stirred mud lets a wheel go. */
  stir: 0.7,
  /** A wheel at this speed (m/s) sinks about two thirds as far as a slow one. */
  float: 9,
  /** Thrust from mud flung off a spinning tyre: N per (m/s)^2, and its limit as a share of load. */
  fling: 9, flingMost: 0.3,
  /** Ruts tug the wheel sideways, as a share of load. */
  tug: 0.07,
  /** How deep a tyre spinning on the spot digs itself into loose but firm ground (m). */
  hole: 0.075,
};

/**
 * Water in the way. Drag is half the density x shape x area x speed squared, like any other fluid, but water is 800 times
 * thicker than air: hub deep at 25 mph pushes back about as hard as full brakes. Deep enough, forks, engine and boots drag too.
 */
export const FORD = {
  density: 1000,
  /** How badly a round, spoked, turning wheel cuts through water, and how badly the rest of the bike does. */
  wheel: 0.62, bike: 0.8,
  /** Above this depth (m) the rest of the bike is in it, this wide (m). Each wheel carries half. */
  sill: 0.3, wide: 0.3,
  /** Share of grip lost when a tyre skims at speed, and the speed (m/s) where that's well under way. */
  skim: 0.4, plane: 17,
  /** Most force on one wheel, N, so a huge splash can't break the sums. */
  most: 4200,
};
/** Push of water this deep (m) on one wheel moving this fast (m/s), N. `tyre`: its width (m). */
export const waterDrag = (deep: number, v: number, tyre: number) => Math.min(FORD.most, 0.5 * FORD.density * v * v * (FORD.wheel * tyre * Math.min(deep, 0.66) + FORD.bike * 0.5 * FORD.wide * clamp(deep - FORD.sill, 0, 0.5)));

/** Grip left on this ground in this weather. */
export const slick = (world: World, s: Surface) => (s.soft ? 1 - s.soft.slick * (world.mire?.wet ?? 0) : 1);

/** Let a wheel sink into soft ground, or rise out of it. Sets `sink`, `water`, `tugX`, `tugY`, and takes grip off `mu`. Does nothing on firm, dry ground. */
export function press(w: Wheel, world: World, surf: Surface, load: number, wheelSpeed: number, dt: number) {
  w.tugX = w.tugY = 0;
  const m = world.mire, soft = surf.soft, P = w.contact;
  const deep = m ? Math.max(0, m.waterAt(P.x, P.z) - P.y - w.sink) : 0;
  w.water = deep;
  if (!soft) { // firm ground only gives way to a tyre spinning on the spot, which digs itself a hole
    const hole = surf.loose > 0.2 && load > 200 ? MIRE.hole * surf.loose * smoothstep(3, 11, wheelSpeed - w.vx) / (1 + (w.vx / 2.2) ** 2) : 0;
    w.sink = approach(w.sink, hole, dt * (hole > w.sink ? 0.09 : 0.35));
  } else {
    const wet = Math.max(m?.wet ?? 0, smoothstep(0, 0.06, deep)), churn = m?.churnAt(P.x, P.z) ?? 0, v = Math.abs(w.vx), slip = wheelSpeed - w.vx, spin = Math.abs(slip);
    const depth = (soft.dry + (soft.wet - soft.dry) * wet) * (1 + MIRE.stir * churn);
    const want = Math.min(depth * 1.2, 0.27, depth * Math.min(1.15, load / 1300) * (0.4 + 0.6 / (1 + (v / MIRE.float) ** 2)) + depth * 0.5 * Math.min(1, spin / 9));
    w.sink = approach(w.sink, want, dt * (want > w.sink ? 0.3 + 0.04 * Math.min(spin, 12) : 0.7));
    m?.churn(P.x, P.z, dt * (0.06 * v + 0.3 * Math.min(spin, 8)) * Math.min(1, w.sink / 0.06));
    const under = w.sink / MIRE.buried;
    w.mu *= (1 - soft.slick * wet) * (1 - MIRE.smear * smoothstep(0, 1, under));
    const along = clamp(w.vx / 0.4, -1, 1);
    w.tugX -= along * MIRE.plough * w.sink * load * Math.min(MIRE.slam, 1 + (v / MIRE.shove) ** 2);
    if (slip > 1) w.tugX += Math.min(MIRE.fling * slip * slip, MIRE.flingMost * load) * Math.min(1, under);
    // The sides of the rut hold the wheel, and its uneven bottom shoves it about.
    const hold = Math.min(1, under) * load;
    w.tugY -= clamp(w.vy / 1.5, -1, 1) * 0.1 * hold;
    w.tugY += hold * MIRE.tug * (0.4 + 0.6 * churn) * Math.min(1, v / 4) * Math.sin(P.x * 2.3 + Math.sin(P.z * 1.7) * 2) * Math.cos(P.z * 2.9 + P.x * 0.6);
  }
  if (deep > 0.01) {
    const tyre = 2 * w.spec.tube, r = w.spec.radius, d = Math.min(deep, 2 * r), long = 2 * Math.sqrt(Math.max(0, d * (2 * r - d)) + 1e-6); // how much of the wheel is under, end to end
    w.tugX -= Math.sign(w.vx) * waterDrag(deep, w.vx, tyre);
    // Sideways it has to shove its whole flank through, which steadies a sliding wheel. Spokes let some past.
    w.tugY -= Math.sign(w.vy) * Math.min(1200, 0.5 * FORD.density * 0.55 * long * d * 0.5 * w.vy * w.vy);
    w.mu *= 1 - FORD.skim * smoothstep(0.02, 0.12, deep) * smoothstep(FORD.plane * 0.45, FORD.plane * 1.3, Math.abs(w.vx));
  }
}
