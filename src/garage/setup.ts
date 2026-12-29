import { BIKES, type BikeSpec } from '../physics/specs';

/** Everything that can be swapped, with the choices in order. The first is what a bike or rider comes with. */
export const BIKE_PARTS = {
  exhaust: ['Stock', 'Titanium', 'Carbon', 'Shorty', 'Twin'],
  light: ['Stock', 'LED', 'Round', 'Rally tower'],
  spots: ['None', 'Fog lights', 'Light bar'],
  guards: ['Stock', 'Full wrap', 'None'],
  fender: ['Stock', 'Low', 'None'],
  screen: ['Stock', 'Tall', 'None'],
  tyres: ['Stock', 'Knobby', 'Street'],
  luggage: ['None', 'Rack', 'Tail bag', 'Panniers'],
  street: ['Mirrors and plate', 'Stripped'],
  dirt: ['Clean', 'Dusty', 'Muddy'],
} as const;
export const RIDER_PARTS = {
  helmet: ['Motocross', 'Adventure', 'Full face', 'Open face'],
  top: ['Jersey', 'Riding jacket', 'Race leathers', 'Hoodie'],
  armour: ['None', 'Chest guard', 'Backpack', 'Both'],
  pants: ['Motocross', 'Jeans', 'Adventure', 'Leather'],
  boots: ['Motocross', 'Touring', 'Work boots'],
  gloves: ['Motocross', 'Gauntlets'],
} as const;
export const BIKE_COLOURS = { main: 'Bodywork', accent: 'Graphics', trim: 'Panels', frame: 'Frame', rim: 'Rims', seat: 'Seat' } as const;
export const RIDER_COLOURS = { helmetA: 'Helmet', helmetB: 'Helmet stripe', lens: 'Lens', topA: 'Top', topB: 'Top trim', pantsA: 'Pants', pantsB: 'Pants trim', boot: 'Boots', glove: 'Gloves' } as const;
type Choice<T> = { [K in keyof T]: number };
export type BikeParts = Choice<typeof BIKE_PARTS>; export type RiderParts = Choice<typeof RIDER_PARTS>;
export type BikeColours = { [K in keyof typeof BIKE_COLOURS]: number }; export type RiderColours = { [K in keyof typeof RIDER_COLOURS]: number };
/** Only what differs from standard. */
export interface BikeSetup { parts: Partial<BikeParts>; colours: Partial<BikeColours> }
export interface RiderSetup { parts: Partial<RiderParts>; colours: Partial<RiderColours> }
export const plain = () => ({ parts: {}, colours: {} });

const zero = <T extends object>(t: T) => Object.fromEntries(Object.keys(t).map((k) => [k, 0])) as Choice<T>;
/** What a bike comes with where that isn't the first choice. */
const FITTED: Record<string, Partial<BikeParts>> = { drz400s: { screen: 1, luggage: 1 }, crf300l: { luggage: 2 } };
export const bikeParts = (s: BikeSetup, spec: BikeSpec): BikeParts => ({ ...zero(BIKE_PARTS), ...FITTED[spec.id], ...s.parts });
export const bikeColours = (spec: BikeSpec, s: BikeSetup): BikeColours => ({ ...spec.colors, ...s.colours });
/** Road riders start out in a full face helmet and leathers. */
export const riderParts = (spec: BikeSpec, s: RiderSetup): RiderParts => ({ ...zero(RIDER_PARTS), ...(spec.style === 'road' ? { helmet: 2, top: 2, pants: 3, boots: 1, gloves: 1 } : {}), ...s.parts });
/** Gear matches the bike until it's chosen. */
export function riderColours(spec: BikeSpec, s: RiderSetup): RiderColours {
  const c = spec.colors, light = c.trim, dark = 0x1b1d23;
  return { helmetA: light, helmetB: c.main, lens: 0x1b2a3c, topA: c.main, topB: spec.style === 'road' ? light : c.accent, pantsA: dark, pantsB: c.main, boot: spec.style === 'road' ? 0x15161a : 0xe9e7e0, glove: 0x1b1c20, ...s.colours };
}
/** The bike with its chosen paint, for the V1 models and anything else that reads the spec. */
export const painted = (spec: BikeSpec, s: BikeSetup): BikeSpec => ({ ...spec, colors: bikeColours(spec, s), sound: note(spec, bikeParts(s, spec).exhaust) });
/** What a different pipe does to the sound. */
function note(spec: BikeSpec, exhaust: number) { const s = spec.sound, [hz, bark, thump] = [[1, 1, 1], [1.05, 1.25, 1.05], [0.92, 1.05, 1.2], [1.12, 1.5, 1.1], [0.96, 1.15, 1.3]][exhaust] ?? [1, 1, 1]; return { ...s, pipeHz: s.pipeHz * hz, bark: s.bark * bark, thump: s.thump * thump }; }

function read<P extends Record<string, readonly string[]>, C extends object>(o: any, parts: P, colours: C) {
  const out = plain() as { parts: Record<string, number>; colours: Record<string, number> };
  for (const k of Object.keys(parts)) { const v = o?.parts?.[k]; if (Number.isInteger(v) && v >= 0 && v < parts[k].length) out.parts[k] = v; }
  for (const k of Object.keys(colours)) { const v = o?.colours?.[k]; if (Number.isInteger(v) && v >= 0 && v <= 0xffffff) out.colours[k] = v; }
  return out;
}
/** Anything from storage or another player, keeping only what makes sense. */
export const readBike = (o: unknown) => read(o, BIKE_PARTS, BIKE_COLOURS) as BikeSetup;
export const readRider = (o: unknown) => read(o, RIDER_PARTS, RIDER_COLOURS) as RiderSetup;

/** The player's own garage. */
export const GARAGE: { models: 'v1' | 'v2'; bikes: BikeSetup[]; rider: RiderSetup } = { models: 'v2', bikes: BIKES.map(plain), rider: plain() };
export function loadGarage() {
  try {
    GARAGE.models = localStorage.getItem('models') === 'v1' ? 'v1' : 'v2';
    const s = JSON.parse(localStorage.getItem('garage') ?? 'null');
    BIKES.forEach((b, i) => (GARAGE.bikes[i] = readBike(s?.bikes?.[b.id]))); GARAGE.rider = readRider(s?.rider);
  } catch { /* unreadable: standard everything */ }
}
export function saveGarage() { localStorage.setItem('models', GARAGE.models); localStorage.setItem('garage', JSON.stringify({ bikes: Object.fromEntries(BIKES.map((b, i) => [b.id, GARAGE.bikes[i]])), rider: GARAGE.rider })); }
