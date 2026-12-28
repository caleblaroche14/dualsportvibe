/**
 * What a crash does to the rider, from the forces the ragdoll measures. Limits are rounded from
 * published impact tolerances for adults in riding gear. It's a game: good for a wince, not a diagnosis.
 */
type Side = 'L' | 'R';
export type Region = 'head' | 'neck' | 'chest' | 'back' | 'pelvis' | `${'shoulder' | 'arm' | 'hand' | 'thigh' | 'knee' | 'shin' | 'foot'}${Side}`;
export interface Injury { region: Region; name: string; /** 1 minor, 2 moderate, 3 serious, 4 severe, 5 critical */ level: number; rash?: boolean }
export const LEVELS = ['Fine', 'Minor', 'Moderate', 'Serious', 'Severe', 'Critical'];

type Step = [limit: number, level: number, name: string];
/** Contact force on the part (N). */
const HIT: Record<string, Step[]> = {
  chest: [[2600, 1, 'Bruised ribs'], [5000, 2, 'Broken rib'], [7500, 3, 'Several broken ribs'], [10500, 4, 'Broken ribs, collapsed lung']],
  back: [[3500, 1, 'Bruised back'], [7000, 2, 'Cracked shoulder blade'], [11000, 3, 'Fractured vertebra']],
  pelvis: [[3500, 1, 'Bruised hip'], [8000, 2, 'Cracked pelvis'], [12000, 3, 'Broken pelvis']],
  shoulder: [[1800, 1, 'Bruised shoulder'], [3600, 2, 'Broken collarbone']],
  arm: [[1500, 1, 'Bruised elbow'], [3200, 2, 'Broken elbow'], [5500, 3, 'Shattered elbow']],
  hand: [[1100, 1, 'Sprained wrist'], [2300, 2, 'Broken wrist'], [4200, 3, 'Broken forearm']],
  thigh: [[3000, 1, 'Bruised thigh'], [8000, 3, 'Broken thigh bone']],
  knee: [[2200, 1, 'Bruised knee'], [4800, 2, 'Cracked kneecap'], [8500, 3, 'Broken thigh bone']],
  shin: [[2000, 1, 'Bruised shin'], [4200, 2, 'Broken shin'], [7500, 3, 'Badly broken lower leg']],
  foot: [[1800, 1, 'Bruised foot'], [3600, 2, 'Broken foot']],
};
/** Bending moment past the end of a joint's range (N m), and pull on it (N). */
const BEND: Record<string, Step[]> = {
  neck: [[60, 1, 'Whiplash'], [130, 3, 'Neck fracture'], [220, 5, 'Broken neck']],
  back: [[190, 1, 'Strained back'], [420, 3, 'Fractured vertebra']],
  shoulder: [[75, 1, 'Strained shoulder'], [140, 2, 'Dislocated shoulder']],
  arm: [[60, 1, 'Sprained elbow'], [120, 2, 'Dislocated elbow']],
  knee: [[110, 1, 'Sprained knee'], [200, 2, 'Torn knee ligaments']],
  foot: [[55, 1, 'Sprained ankle'], [110, 2, 'Broken ankle']],
  pelvis: [[230, 1, 'Strained groin'], [420, 3, 'Dislocated hip']],
};
const PULL: Record<string, Step[]> = { neck: [[2400, 1, 'Whiplash'], [4600, 3, 'Neck fracture'], [7000, 5, 'Broken neck']] };
/** Head injury criterion, over any 15 ms. */
const HEAD: Step[] = [[120, 1, 'Dazed'], [350, 2, 'Concussion'], [900, 3, 'Serious concussion'], [1600, 4, 'Brain injury'], [3000, 5, 'Critical brain injury']];
/** Energy scraped off through one part's gear (J). */
const SCRAPE: Step[] = [[1100, 1, 'road rash'], [3800, 2, 'deep road rash']];

/** The last step of a table that x has passed. */
const reached = (steps: Step[] | undefined, x: number) => steps?.filter((s) => x >= s[0]).pop();
const kind = (r: Region) => r.replace(/[LR]$/, '');
export const partName = (r: Region) => {
  const n: Record<string, string> = { head: 'head', neck: 'neck', chest: 'chest', back: 'back', pelvis: 'hip', shoulder: 'shoulder', arm: 'elbow', hand: 'hand', thigh: 'thigh', knee: 'knee', shin: 'shin', foot: 'foot' };
  return `${/[LR]$/.test(r) ? (r.endsWith('L') ? 'left ' : 'right ') : ''}${n[kind(r)]}`;
};

class Peak { now = 0; frame = 0; max = 0 }

export class InjuryLog {
  /** Head injury criterion so far, and the hardest hit in g. */
  hic = 0; peakG = 0;
  slide = 0; air = 0; time = 0; done = false;
  /** Knocked out. */
  out = false;
  /** The latest new injury, for a flash on screen. */
  version = 0;
  /** Hardest contact since the sound last asked (N). */
  thump = 0;
  private hits = new Map<Region, Peak>();
  private bends = new Map<Region, Peak>();
  private pulls = new Map<Region, Peak>();
  private scrapes = new Map<Region, number>();
  private g = new Float32Array(15);
  private gi = 0; private gAcc = 0; private gT = 0; private gNow = 0;
  private touched = 0;
  private cache: Injury[] = [];
  private dirty = true;

  constructor(/** Speed at the moment of the crash, m/s. */ readonly speed: number) {}

  private feel(map: Map<Region, Peak>, r: Region, f: number, h: number, tc: number) {
    let p = map.get(r); if (!p) map.set(r, (p = new Peak()));
    p.now += (f - p.now) * Math.min(1, h / tc);
    if (p.now > p.max * 1.02) { p.max = p.now; this.dirty = true; }
  }
  /** Contact force this substep. Parts can have several contacts; they add up. */
  hit(r: Region, f: number, _h: number) {
    let p = this.hits.get(r); if (!p) this.hits.set(r, (p = new Peak()));
    p.frame += f; if (f > 60) this.touched = 0;
  }
  joint(r: Region, force: number, moment: number, h: number) {
    this.feel(this.bends, r, moment, h, 0.006);
    if (r === 'neck') this.feel(this.pulls, r, force, h, 0.006);
  }
  scrape(r: Region, joules: number, rough: number) {
    if (joules > 0) { this.scrapes.set(r, (this.scrapes.get(r) ?? 0) + joules * rough); this.dirty = true; }
  }
  head(g: number, h: number) {
    this.gNow += (g - this.gNow) * Math.min(1, h / 0.002);
    this.peakG = Math.max(this.peakG, this.gNow);
    this.gAcc += this.gNow * h; this.gT += h;
    if (this.gT < 0.001) return;
    this.g[this.gi = (this.gi + 1) % 15] = this.gAcc / this.gT;
    const ms = this.gT; this.gAcc = this.gT = 0;
    let sum = 0;
    for (let n = 1; n <= 15; n++) { sum += this.g[(this.gi - n + 16) % 15]; const v = (sum / n) ** 2.5 * n * ms; if (v > this.hic * 1.02 && v > 20) { this.hic = v; this.dirty = true; } }
    if (this.hic > 700) this.out = true;
  }
  /** Close the substep. */
  track(time: number, chest: { v: { x: number; z: number } }, done: boolean) {
    const h = time - this.time; this.time = time; this.done = done;
    for (const p of this.hits.values()) {
      p.now += (p.frame - p.now) * Math.min(1, h / 0.004); p.frame = 0;
      if (p.now > this.thump) this.thump = p.now;
      if (p.now > p.max * 1.02) { p.max = p.now; this.dirty = true; }
    }
    this.touched += h;
    if (this.touched < 0.08) this.slide += Math.hypot(chest.v.x, chest.v.z) * h; else this.air += h;
  }

  /** Everything hurt so far, worst first. One line per part and cause. */
  get injuries(): readonly Injury[] {
    if (!this.dirty) return this.cache;
    this.dirty = false;
    const best = new Map<Region, Injury>(), rash: Injury[] = [];
    const add = (r: Region, steps: Step[] | undefined, x: number) => {
      const s = reached(steps, x), old = best.get(r);
      if (s && (!old || s[1] > old.level)) best.set(r, { region: r, level: s[1], name: s[2] });
    };
    for (const [r, p] of this.hits) add(r, HIT[kind(r)], p.max);
    for (const [r, p] of this.bends) add(r, BEND[kind(r)], p.max);
    for (const [r, p] of this.pulls) add(r, PULL[kind(r)], p.max);
    add('head', HEAD, this.hic);
    for (const [r, j] of this.scrapes) {
      const s = r === 'head' ? undefined : reached(SCRAPE, j); // the helmet takes the head's
      if (s) rash.push({ rash: true, region: r, level: s[1], name: `${partName(r)[0].toUpperCase()}${partName(r).slice(1)} ${s[2]}` });
    }
    const list = [...best.values()].map((i) => (/[LR]$/.test(i.region) ? { ...i, name: `${i.name}, ${i.region.endsWith('L') ? 'left' : 'right'}` } : i)).concat(rash).sort((a, b) => b.level - a.level);
    if (list.length !== this.cache.length || list.some((x, i) => x.name !== this.cache[i].name)) { this.version++; this.cache = list; }
    return this.cache;
  }
  /** Worst level per region. */
  levels(): Map<Region, number> {
    const m = new Map<Region, number>();
    for (const i of this.injuries) m.set(i.region, Math.max(m.get(i.region) ?? 0, i.level));
    return m;
  }
  /** Injury Severity Score: the three worst parts, squared and added. */
  get score() { return [...this.levels().values()].sort((a, b) => b - a).slice(0, 3).reduce((s, l) => s + l * l, 0); }
  get verdict() {
    const s = this.score;
    return s === 0 ? 'Walked away' : s <= 3 ? 'Sore tomorrow' : s <= 8 ? 'Off the bike for a few weeks' : s <= 15 ? 'Hospital, months to heal' : s < 50 && this.injuries.every((i) => i.level < 5) ? 'Intensive care' : 'Not survivable';
  }
  max(r: Region) { return this.hits.get(r)?.max ?? 0; }
}
