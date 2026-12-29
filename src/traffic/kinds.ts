/** Sizes in metres. `x` runs forward from the middle of the car. */
export interface Kind {
  name: string; long: number; wide: number; tall: number; base: number; wheel: number; mass: number;
  /** What the bike and rider can hit: from x, to x, height. Low bonnets can be flown over. */
  parts: [number, number, number][];
  /** How common, how fast compared with the rest, and how briskly it pulls away (m/s²). */
  share: number; pace: number; pep: number; truck?: boolean;
}
export const KINDS: Kind[] = [
  { name: 'hatch', long: 4.05, wide: 1.76, tall: 1.5, base: 2.55, wheel: 0.31, mass: 1200, parts: [[-2.0, 2.0, 0.95], [-1.85, 0.75, 1.48]], share: 0.2, pace: 1, pep: 2.1 },
  { name: 'saloon', long: 4.75, wide: 1.83, tall: 1.45, base: 2.8, wheel: 0.33, mass: 1500, parts: [[-2.35, 2.35, 0.95], [-1.45, 0.75, 1.43]], share: 0.25, pace: 1.03, pep: 2.2 },
  { name: 'suv', long: 4.7, wide: 1.9, tall: 1.76, base: 2.75, wheel: 0.37, mass: 1900, parts: [[-2.33, 2.33, 1.1], [-2.2, 0.85, 1.74]], share: 0.22, pace: 1, pep: 1.9 },
  { name: 'pickup', long: 5.7, wide: 1.98, tall: 1.86, base: 3.6, wheel: 0.4, mass: 2300, parts: [[-2.83, 2.83, 1.16], [-0.6, 1.2, 1.84]], share: 0.17, pace: 0.98, pep: 1.8 },
  { name: 'van', long: 5.5, wide: 2.0, tall: 2.35, base: 3.4, wheel: 0.35, mass: 2200, parts: [[-2.73, 2.73, 1.15], [-2.73, 1.6, 2.33]], share: 0.09, pace: 0.94, pep: 1.4 },
  { name: 'truck', long: 8.2, wide: 2.36, tall: 3.35, base: 4.7, wheel: 0.48, mass: 7500, parts: [[-4.1, 4.1, 2.45], [-4.1, 2.0, 3.33]], share: 0.07, pace: 0.86, pep: 0.9, truck: true },
];
