import { DEG } from './math';

/**
 * Bike definitions. Published figures where they exist; inertias, damping and
 * torque curves are engineering estimates.
 *
 * "Bike frame" used for all points: origin on the ground under the rear axle
 * with the bike at static sag, x forward, y up, z right. Metres, kg, N, rad.
 */
export interface WheelSpec {
  radius: number;
  /** Tyre cross-section radius: the profile the bike rolls across when leaning. */
  tube: number;
  inertia: number;
  unsprung: number;
  tyreK: number;
  tyreC: number;
  travel: number;
  /** Where in the travel the bike sits with a rider aboard. */
  sag: number;
  springK: number;
  preload: number;
  compC: number;
  rebC: number;
  maxBrake: number;
}

export interface EngineSpec {
  /** [rpm, crank Nm] at full throttle. */
  torque: [number, number][];
  idle: number;
  redline: number;
  limiter: number;
  inertia: number;
  /** Displacement. Sets how hard the engine drags with the gas shut. */
  cc: number;
  /** Extra drag from the shut throttle (bar). None where electronics hold it open a crack, as on big road bikes. */
  suck: number;
  /** Most the clutch can pass, Nm at the crank, and the most it lets the wheel push back if it's a slipper clutch. */
  clutchNm: number;
  backNm?: number;
  /** Clutch basket and gears, kg m² as felt at the crank. */
  shaft: number;
  /** Cush drive at the rear wheel: stiffness (Nm/rad), damping, and chain slack each way (rad). */
  cush: number; cushC: number; slack: number;
  primary: number;
  final: number;
  gears: number[];
  efficiency: number;
}

export interface BikeSpec {
  id: string;
  name: string;
  blurb: string;
  mass: number;
  com: [number, number];
  /** Roll, yaw, pitch inertia about the bike's own centre of mass. */
  inertia: [number, number, number];
  wheelbase: number;
  rake: number;
  trail: number;
  steerInertia: number;
  steerDamping: number;
  maxSteer: number;
  /** Fraction of drive force that extends the rear suspension (chain/swingarm geometry). */
  antiSquat: number;
  cda: number;
  seatHeight: number;
  front: WheelSpec;
  rear: WheelSpec;
  engine: EngineSpec;
  rider: { mass: number; pos: [number, number] };
  colors: { main: number; accent: number; trim: number; seat: number; frame: number; rim: number };
  /** Character of the exhaust note. */
  sound: { pipeHz: number; bark: number; thump: number; cylinders?: number };
  /** Which bodywork the model builds. Dirt if left out. */
  style?: 'dirt' | 'road';
  /** Tyre grip on hard and on loose ground, against the knobblies' 1. */
  grip?: { hard: number; loose: number };
  /** Where the feet go, bike frame. */
  pegs?: [number, number];
}

const drz400s: BikeSpec = {
  id: 'drz400s',
  name: 'DR-Z400S',
  blurb: '398cc · 5-speed · torquey, heavier, longer travel',
  mass: 146,
  com: [0.72, 0.56],
  inertia: [13, 22, 30],
  wheelbase: 1.485,
  rake: 27.6 * DEG,
  trail: 0.109,
  steerInertia: 0.65,
  steerDamping: 4,
  maxSteer: 43 * DEG,
  antiSquat: 0.4,
  cda: 0.62,
  seatHeight: 0.935,
  front: {
    radius: 0.347, tube: 0.043, inertia: 0.48, unsprung: 14, tyreK: 115000, tyreC: 420,
    travel: 0.288, sag: 0.095, springK: 8800, preload: 60, compC: 820, rebC: 1150, maxBrake: 520,
  },
  rear: {
    radius: 0.336, tube: 0.058, inertia: 0.62, unsprung: 18, tyreK: 130000, tyreC: 480,
    travel: 0.295, sag: 0.1, springK: 9800, preload: 60, compC: 950, rebC: 1350, maxBrake: 330,
  },
  engine: {
    torque: [[0, 8], [1000, 18], [2000, 26], [3000, 31], [4000, 34.5], [5000, 37], [6000, 39], [6600, 39.2], [7500, 37], [8500, 32.5], [9500, 26], [10500, 17]],
    idle: 1500, redline: 9500, limiter: 10200, inertia: 0.018, cc: 398, suck: 0.38, clutchNm: 95, shaft: 0.003, cush: 6000, cushC: 20, slack: 0.022,
    primary: 2.96, final: 2.933, gears: [2.285, 1.733, 1.375, 1.09, 0.863], efficiency: 0.87,
  },
  rider: { mass: 76, pos: [0.56, 1.18] },
  colors: { main: 0xf2c200, accent: 0x1b2a52, trim: 0xf4f4f0, seat: 0x15171c, frame: 0x24262b, rim: 0xb9bcc2 },
  sound: { pipeHz: 92, bark: 0.75, thump: 1.0 },
};

const crf300l: BikeSpec = {
  id: 'crf300l',
  name: 'CRF300L',
  blurb: '286cc · 6-speed · light, revvy, softer',
  mass: 142,
  com: [0.71, 0.54],
  inertia: [12, 20, 27],
  wheelbase: 1.453,
  rake: 27.5 * DEG,
  trail: 0.109,
  steerInertia: 0.62,
  steerDamping: 4,
  maxSteer: 43 * DEG,
  antiSquat: 0.38,
  cda: 0.6,
  seatHeight: 0.88,
  front: {
    radius: 0.347, tube: 0.041, inertia: 0.46, unsprung: 13, tyreK: 110000, tyreC: 400,
    travel: 0.26, sag: 0.095, springK: 8500, preload: 40, compC: 700, rebC: 1000, maxBrake: 480,
  },
  rear: {
    radius: 0.325, tube: 0.055, inertia: 0.56, unsprung: 16.5, tyreK: 125000, tyreC: 460,
    travel: 0.26, sag: 0.098, springK: 9300, preload: 50, compC: 820, rebC: 1180, maxBrake: 300,
  },
  engine: {
    torque: [[0, 5], [1000, 12], [2000, 18], [3000, 21.5], [4000, 23.8], [5000, 25.4], [6500, 26.6], [7500, 25.2], [8500, 22.9], [9500, 18.5], [10500, 13]],
    idle: 1450, redline: 9700, limiter: 10500, inertia: 0.0125, cc: 286, suck: 0.38, clutchNm: 70, backNm: 24, shaft: 0.0025, cush: 5000, cushC: 18, slack: 0.022,
    primary: 2.807, final: 2.857, gears: [3.416, 2.25, 1.65, 1.35, 1.115, 0.925], efficiency: 0.87,
  },
  rider: { mass: 76, pos: [0.55, 1.13] },
  colors: { main: 0xd3121b, accent: 0x16181d, trim: 0xf6f6f4, seat: 0x17181c, frame: 0x1d1f24, rim: 0x2a2c31 },
  sound: { pipeHz: 112, bark: 0.5, thump: 0.7 },
};

/** A made-up 1200cc inline-four, close to the big sport bikes of the last 20 years. */
const ss1200r: BikeSpec = {
  id: 'ss1200r',
  name: 'SS-1200R',
  blurb: '1199cc · 6-speed · about 200 hp, 190+ mph, road tyres',
  mass: 205,
  com: [0.78, 0.55],
  inertia: [16, 42, 42],
  wheelbase: 1.44,
  rake: 24 * DEG,
  trail: 0.12,
  steerInertia: 0.6,
  steerDamping: 10, // steering damper: without it the bike weaves itself off the road past 140 mph
  maxSteer: 30 * DEG,
  antiSquat: 0.35,
  cda: 0.31,
  seatHeight: 0.82,
  front: {
    radius: 0.3, tube: 0.058, inertia: 0.3, unsprung: 13, tyreK: 180000, tyreC: 520,
    travel: 0.125, sag: 0.036, springK: 27500, preload: 200, compC: 1300, rebC: 1900, maxBrake: 900,
  },
  rear: {
    radius: 0.316, tube: 0.09, inertia: 0.5, unsprung: 17, tyreK: 190000, tyreC: 560,
    travel: 0.135, sag: 0.036, springK: 30500, preload: 200, compC: 1500, rebC: 2200, maxBrake: 360,
  },
  engine: {
    torque: [[0, 30], [1000, 62], [2000, 84], [3000, 98], [4000, 108], [5000, 116], [6000, 123], [7500, 132], [8500, 137], [9500, 135], [10500, 130], [11500, 120], [12500, 98]],
    idle: 1200, redline: 11500, limiter: 12000, inertia: 0.035, cc: 1199, suck: 0, clutchNm: 260, backNm: 85, shaft: 0.007, cush: 11000, cushC: 26, slack: 0.014,
    primary: 1.6, final: 2.45, gears: [2.6, 1.95, 1.56, 1.32, 1.16, 1.04], efficiency: 0.92,
  },
  rider: { mass: 76, pos: [0.6, 1.02] },
  colors: { main: 0x0f4fd6, accent: 0x111318, trim: 0xf2f3f5, seat: 0x15161a, frame: 0x2a2c31, rim: 0x17181b },
  sound: { pipeHz: 150, bark: 1, thump: 0.45, cylinders: 4 },
  style: 'road',
  grip: { hard: 1.2, loose: 0.72 },
  pegs: [0.42, 0.42],
};

export const BIKES: BikeSpec[] = [drz400s, crf300l, ss1200r];
