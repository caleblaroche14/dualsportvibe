/**
 * What a crash does to the rider, from the forces the ragdoll measures. Limits are rounded from published impact
 * tolerances for adults, allowing for boots, helmet and body armour. It's a game: good for a wince, not a diagnosis.
 */
type Side = 'L' | 'R';
type Paired = 'ribs' | 'shoulder' | 'arm' | 'elbow' | 'forearm' | 'wrist' | 'hip' | 'thigh' | 'knee' | 'shin' | 'ankle' | 'foot';
export type Region = 'head' | 'jaw' | 'neck' | 'belly' | 'back' | 'spine' | 'tail' | `${Paired}${Side}`;
export interface Injury { region: Region; name: string; /** 1 minor, 2 moderate, 3 serious, 4 severe, 5 critical */ level: number; /** Until it's healed enough to ride. */ weeks: number; rash?: boolean }
export const LEVELS = ['Fine', 'Minor', 'Moderate', 'Serious', 'Severe', 'Critical'];

type Step = [limit: number, level: number, name: string, weeks: number];
/** Contact force on the part (N). */
const HIT: Record<string, Step[]> = {
  jaw: [[3200, 1, 'Cut chin', 0], [5600, 1, 'Broken tooth', 1], [8200, 2, 'Broken jaw', 6]],
  ribs: [[2500, 1, 'Bruised ribs', 2], [4300, 1, 'Cracked rib', 4], [5400, 2, 'Two broken ribs', 6], [6800, 3, 'Four broken ribs', 8], [8600, 3, 'Broken ribs, collapsed lung', 10], [11500, 4, 'Crushed ribs, both lungs hurt', 16]],
  belly: [[2300, 1, 'Winded', 0], [4300, 1, 'Bruised stomach', 1], [6600, 2, 'Bruised liver', 6], [8800, 3, 'Torn spleen', 10], [12000, 4, 'Internal bleeding', 16]],
  back: [[3300, 1, 'Bruised shoulder blades', 1], [7600, 2, 'Cracked shoulder blade', 6], [11500, 3, 'Cracked upper vertebra', 12]],
  spine: [[3000, 1, 'Bruised lower back', 1], [7200, 2, 'Chipped lower vertebra', 8], [10500, 3, 'Crushed lower vertebra', 16]],
  tail: [[2600, 1, 'Bruised tailbone', 2], [5600, 1, 'Cracked tailbone', 6], [9500, 2, 'Broken tailbone', 8]],
  hip: [[2800, 1, 'Bruised hip', 1], [8800, 2, 'Cracked pelvis', 8], [12500, 3, 'Broken pelvis', 16]],
  shoulder: [[1900, 1, 'Bruised shoulder', 1], [4000, 1, 'Sprained shoulder', 3], [5200, 2, 'Broken collarbone', 7], [8000, 2, 'Shattered collarbone', 12]],
  arm: [[1600, 1, 'Bruised upper arm', 1], [6000, 3, 'Broken upper arm', 12]],
  elbow: [[1400, 1, 'Bruised elbow', 1], [3900, 2, 'Broken elbow', 8], [6000, 3, 'Shattered elbow', 14]],
  forearm: [[1400, 1, 'Bruised forearm', 1], [3600, 2, 'Broken forearm', 10], [5600, 3, 'Forearm snapped, both bones', 16]],
  wrist: [[950, 1, 'Jammed fingers', 1], [1300, 1, 'Sprained wrist', 2], [1700, 2, 'Broken thumb', 5], [2000, 2, 'Broken wrist', 7], [3300, 3, 'Shattered wrist', 14]],
  thigh: [[2600, 1, 'Bruised thigh', 1], [5200, 1, 'Deep thigh bruise', 3], [8800, 3, 'Broken thigh bone', 20]],
  knee: [[2000, 1, 'Bruised knee', 1], [5200, 2, 'Cracked kneecap', 8], [8800, 3, 'Shattered kneecap', 16]],
  shin: [[1700, 1, 'Bruised shin', 1], [4300, 2, 'Cracked shin', 8], [6400, 3, 'Broken lower leg, both bones', 20]],
  ankle: [[2600, 1, 'Bruised heel', 1], [5200, 2, 'Broken heel', 12]],
  foot: [[1700, 1, 'Bruised foot', 1], [2900, 1, 'Broken toe', 3], [4200, 2, 'Broken foot', 7]],
};
/** Bending moment past the end of a joint's range (N m). */
const BEND: Record<string, Step[]> = {
  spine: [[210, 1, 'Pulled back muscles', 2], [430, 2, 'Slipped disc', 10], [640, 3, 'Broken lower vertebra', 18]],
  shoulder: [[85, 1, 'Strained shoulder', 2], [150, 2, 'Dislocated shoulder', 10], [270, 2, 'Torn rotator cuff', 18]],
  elbow: [[80, 1, 'Sprained elbow', 2], [155, 2, 'Dislocated elbow', 8]],
  knee: [[125, 1, 'Twisted knee', 2], [270, 2, 'Torn inner knee ligament', 8], [430, 2, 'Torn cruciate ligament', 36]],
  ankle: [[70, 1, 'Twisted ankle', 2], [130, 2, 'Broken ankle', 9], [230, 3, 'Ankle broken in two places', 16]],
  hip: [[260, 1, 'Strained groin', 3], [480, 3, 'Dislocated hip', 14]],
};
/** Neck loads as the crash-test neck injury number: push or pull along it plus bending, each against what a neck can take that way. At 1, about one person in five is badly hurt. */
const NECK: Step[] = [[0.5, 1, 'Stiff neck', 1], [0.9, 1, 'Whiplash', 3], [1.5, 2, 'Torn neck ligaments', 8], [2.05, 3, 'Cracked neck vertebra', 14], [2.9, 4, 'Broken neck', 26], [3.9, 5, 'Broken neck, spinal cord damage', 104]];
/** Head injury criterion, over any 15 ms. */
const HEAD: Step[] = [[110, 1, 'Bang on the head', 0], [220, 1, 'Dazed', 1], [390, 2, 'Concussion', 3], [700, 2, 'Knocked out, concussion', 6], [1150, 3, 'Bleeding on the brain', 20], [1900, 4, 'Severe brain injury', 52], [3200, 5, 'Critical brain injury', 104]];
/** Energy scraped off through one part's gear (J). */
const SCRAPE: Step[] = [[700, 1, 'scrapes', 0], [1700, 1, 'road rash', 1], [4200, 2, 'deep road rash', 4]];

/** The last step of a table that x has passed. */
const reached = (steps: Step[] | undefined, x: number) => steps?.filter((s) => x >= s[0]).pop();
const kind = (r: Region) => r.replace(/[LR]$/, '');
const NAMES: Record<string, string> = { back: 'upper back', spine: 'lower back', tail: 'backside', arm: 'upper arm' };
export const partName = (r: Region) => `${/[LR]$/.test(r) ? (r.endsWith('L') ? 'left ' : 'right ') : ''}${NAMES[kind(r)] ?? kind(r)}`;
/** The six areas doctors score a badly hurt person by. */
const AREA = (r: Region) => (/^(head|neck)/.test(r) ? 'head' : r === 'jaw' ? 'face' : /^(ribs|back)/.test(r) ? 'chest' : /^(belly|spine)/.test(r) ? 'belly' : 'limbs');

/** What the rider hit. */
export type Struck = 'dirt' | 'road' | 'wood' | 'metal';
/** One blow, at its hardest (N), and where in the world. */
export interface Knock { region: Region; force: number; on: Struck; x: number; y: number; z: number }
/** Something giving way, for the sound of it. `at`: where that part was last hit. */
export interface Breaking { region: Region; level: number; kind: 'bone' | 'pop'; at?: { x: number; y: number; z: number } }
const BONE = /broken|crack|shatter|snapped|crushed|chipped/i, POP = /dislocated|ligament|slipped|rotator/i;

class Peak {
  now = 0; frame = 0; max = 0;
  /** For the sound: the top of the blow going on now, whether it's been told, and when. */
  top = 0; told = false; since = 1; on: Struck = 'dirt'; most = 0; x = 0; y = 0; z = 0;
}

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
  /** Whether the last thing slid along was hard. */
  hard = false;
  private knocks: Knock[] = [];
  private heard = new Set<string>();
  private rub = 0;
  private hits = new Map<Region, Peak>();
  private bends = new Map<Region, Peak>();
  private nij = new Peak();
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
  hit(r: Region, f: number, on: Struck, x: number, y: number, z: number) {
    let p = this.hits.get(r); if (!p) this.hits.set(r, (p = new Peak()));
    p.frame += f; if (f > p.most) { p.most = f; p.on = on; p.x = x; p.y = y; p.z = z; } if (f > 60) this.touched = 0;
  }
  joint(r: Region, moment: number, h: number) {
    this.feel(this.bends, r, moment, h, 0.006);
  }
  /** Load on the neck this substep: pull along it (N, minus is squashing), then bending back (minus is forward), sideways and twisting (N m). */
  neck(pull: number, back: number, side: number, twist: number, h: number) {
    if (back < 0) back *= 0.45; // bent right forward, the chin rests on the chest and takes the rest
    const n = Math.abs(pull) / (pull > 0 ? 6800 : 6200) + Math.hypot(back / (back > 0 ? 135 : 310), side / 190, twist / 110), p = this.nij;
    p.now += (n - p.now) * Math.min(1, h / 0.004); if (p.now > p.max * 1.02) { p.max = p.now; this.dirty = true; }
  }
  get neckLoad() { return this.nij.max; }
  scrape(r: Region, joules: number, rough: number) {
    if (joules > 0) { this.rub += joules; this.hard = rough === 1; this.scrapes.set(r, (this.scrapes.get(r) ?? 0) + joules * rough); this.dirty = true; }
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
    for (const [r, p] of this.hits) {
      p.now += (p.frame - p.now) * Math.min(1, h / 0.004); p.frame = p.most = 0;
      // A blow is told once, as it passes its hardest, and not again until it has let go.
      p.since += h;
      if (p.now > p.top) p.top = p.now;
      else if (!p.told && p.top > 700 && p.now < p.top * 0.88 && p.since > 0.09) { p.told = true; p.since = 0; if (this.knocks.length < 40) this.knocks.push({ region: r, force: p.top, on: p.on, x: p.x, y: p.y, z: p.z }); }
      if (p.now < p.top * 0.3) { p.top = p.now; p.told = false; }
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
    const all: Injury[] = [];
    // Being hit and being bent hurt a part in different ways, so each gets its own line.
    const add = (r: Region, steps: Step[] | undefined, x: number) => { const s = reached(steps, x); if (s) all.push({ region: r, level: s[1], name: s[2], weeks: s[3] }); };
    for (const [r, p] of this.hits) add(r, HIT[kind(r)], p.max);
    for (const [r, p] of this.bends) add(r, BEND[kind(r)], p.max);
    add('neck', NECK, this.nij.max); add('head', HEAD, this.hic);
    const worst = new Map<Region, number>(); for (const i of all) worst.set(i.region, Math.max(worst.get(i.region) ?? 0, i.level));
    const best = all.filter((i) => i.level > 1 || worst.get(i.region) === 1), rash: Injury[] = []; // a bruise isn't news next to a break
    for (const [r, j] of this.scrapes) {
      const s = r === 'head' || r === 'jaw' ? undefined : reached(SCRAPE, j); // the helmet takes the head's
      if (s) rash.push({ rash: true, region: r, level: s[1], weeks: s[3], name: `${partName(r)[0].toUpperCase()}${partName(r).slice(1)} ${s[2]}` });
    }
    const list = best.map((i) => (/[LR]$/.test(i.region) ? { ...i, name: `${i.name}, ${i.region.endsWith('L') ? 'left' : 'right'}` } : i)).concat(rash).sort((a, b) => b.level - a.level || b.weeks - a.weeks);
    if (list.length !== this.cache.length || list.some((x, i) => x.name !== this.cache[i].name)) { this.version++; this.cache = list; }
    return this.cache;
  }
  /** Blows since last asked. */
  takeKnocks() { const k = this.knocks; this.knocks = []; return k; }
  /** Energy rubbed off along the ground since last asked (J). */
  takeRub() { const j = this.rub; this.rub = 0; return j; }
  /** Bones and joints that have gone since last asked, each told once. */
  takeBreaks(): Breaking[] {
    const out: Breaking[] = [];
    for (const i of this.injuries) {
      const kind = i.rash ? undefined : POP.test(i.name) ? 'pop' : BONE.test(i.name) ? 'bone' : undefined;
      if (!kind || this.heard.has(i.name)) continue;
      this.heard.add(i.name); const p = this.hits.get(i.region); out.push({ region: i.region, level: i.level, kind, at: p?.max ? { x: p.x, y: p.y, z: p.z } : undefined });
    }
    return out;
  }
  /** Worst level per region. */
  levels(): Map<Region, number> {
    const m = new Map<Region, number>();
    for (const i of this.injuries) m.set(i.region, Math.max(m.get(i.region) ?? 0, i.level));
    return m;
  }
  /** Injury Severity Score: the worst injury in each of the three worst areas of the body, squared and added. */
  get score() { const m = new Map<string, number>(); for (const [r, l] of this.levels()) m.set(AREA(r), Math.max(m.get(AREA(r)) ?? 0, l)); return [...m.values()].sort((a, b) => b - a).slice(0, 3).reduce((s, l) => s + l * l, 0); }
  /** How long before you could ride again. */
  get weeks() { return this.injuries.reduce((w, i) => Math.max(w, i.weeks), 0); }
  get dead() { return this.score >= 50 || this.injuries.some((i) => i.level > 4); }
  get verdict() {
    const s = this.score, w = this.weeks, back = w < 2 ? 'Sore for a few days' : w < 9 ? `Off the bike for ${w} weeks` : w < 50 ? `Off the bike for ${Math.round(w / 4.3)} months` : 'Life-changing injuries';
    return s === 0 ? 'Walked away' : this.dead ? 'Not survivable' : s > 24 ? 'Intensive care' : s > 8 && w < 50 ? `Hospital. ${back}` : back;
  }
  max(r: Region) { return this.hits.get(r)?.max ?? 0; }
}
