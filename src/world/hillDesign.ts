import { clamp, lerp, smoothstep } from '../physics/math';
import { bestLine, HILL, planHill, profile, THEMES, type HillPlan, type Trouble } from './hillclimb';
import { makeNoise } from './demoTrack';

/** One stretch of a hill you build yourself. Sizes in metres, amounts from 0 to 1. */
export interface Section {
  len: number; /** Rise over run: 0.5 = 50%. */ grade: number;
  /** How far it drifts sideways on the way up, + = right. */
  turn: number; /** Half the width there is to ride on. */ half: number;
  kind: 'clear' | Trouble['kind']; /** How bad that is. */ bad: number; side: 1 | -1;
  ground: number; rocks: number; ledges: number; boulders: number; whoops: number; /** Height of a jump near the end. */ jump: number;
  creek: boolean; mud: boolean; /** The clock takes a split here, and R brings you back to it. */ stop: boolean;
}
export interface Design { /** Names it in the saved list. */ id: string; name: string; theme: string; /** Decides the small details: ruts, trees, hills around. */ seed: number; /** Side of an easier way round the last stretch. */ easy: 1 | -1 | 0; sections: Section[] }

export const KINDS = ['clear', 'spine', 'shelf', 'gone', 'tilt'] as const;
/** What the climb can be made of, and which surface that is. */
export const GROUNDS: [string, number | undefined][] = [['Mixed dirt', undefined], ['Hard dirt', 1], ['Loose gravel', 3], ['Sand', 2], ['Soft dirt', 8], ['Mud', 7]];
export const LIMITS = { len: [10, 120], grade: [-0.35, 0.8], turn: [-45, 45], half: [0.6, 6], jump: [0, 2.5], sections: 40, long: 1250, aside: 120, /** Steepest a creek crossing or mud hole can sit on. */ wet: 0.15, /** Closest two crossings can be. */ apart: 40 } as const;
export const newId = () => Math.random().toString(36).slice(2, 10);
export const section = (o: Partial<Section> = {}): Section => ({ len: 50, grade: 0.35, turn: 0, half: 3, kind: 'clear', bad: 0.5, side: 1, ground: 0, rocks: 0, ledges: 0, boulders: 0, whoops: 0, jump: 0, creek: false, mud: false, stop: false, ...o });

const num = (v: unknown, lo: number, hi: number, step: number, or: number) => { const n = Number(v); return Math.round((Math.round(clamp(Number.isFinite(n) ? n : or, lo, hi) / step) * step) * 1000) / 1000 || 0; };
/** Any design, made safe to build: everything in range and rounded to what a hill code can hold. */
export function clean(o: any): Design {
  const list = Array.isArray(o?.sections) ? o.sections.slice(0, LIMITS.sections) : [], sections: Section[] = [];
  let long = 0, aside = 0;
  for (const s of list) {
    const len = num(s?.len, LIMITS.len[0], LIMITS.len[1], 1, 50); if (long + len > LIMITS.long) break; long += len;
    // Bends no sharper than the ground can be cut to, and never off the side of the map.
    const most = Math.min(LIMITS.turn[1], Math.floor(len * 0.4)), turn = num(s?.turn, Math.max(-most, -LIMITS.aside - aside), Math.min(most, LIMITS.aside - aside), 1, 0); aside += turn;
    const part = (v: unknown) => num(v, 0, 1, 0.1, 0);
    sections.push({ len, grade: num(s?.grade, LIMITS.grade[0], LIMITS.grade[1], 0.01, 0.3), turn, half: num(s?.half, LIMITS.half[0], LIMITS.half[1], 0.1, 3), kind: KINDS.includes(s?.kind) ? s.kind : 'clear', bad: part(s?.bad ?? 0.5), side: s?.side === -1 ? -1 : 1,
      ground: num(s?.ground, 0, GROUNDS.length - 1, 1, 0), rocks: part(s?.rocks), ledges: part(s?.ledges), boulders: part(s?.boulders), whoops: part(s?.whoops), jump: num(s?.jump, 0, LIMITS.jump[1], 0.1, 0), creek: !!s?.creek, mud: !!s?.mud, stop: !!s?.stop });
  }
  if (!sections.length) sections.push(section());
  return { id: /^[a-z0-9]{1,12}$/.test(o?.id) ? o.id : newId(), name: String(o?.name ?? '').trim().slice(0, 24) || 'My hill', theme: THEMES.some((t) => t.name === o?.theme) ? o.theme : 'pine', seed: num(o?.seed, 1, 999999, 1, 1), easy: o?.easy === 1 || o?.easy === -1 ? o.easy : 0, sections };
}

// ---------------------------------------------------------------- hill codes: a design as a line of text
const HEAD = 'hill1';
const shape = (d: Design) => [d.theme, d.seed, d.easy, d.sections.map((s) => [s.len, s.grade * 100, s.turn, s.half * 10, KINDS.indexOf(s.kind), s.bad * 10, s.ground, s.rocks * 10, s.ledges * 10, s.boulders * 10, s.whoops * 10, s.jump * 10, (s.side > 0 ? 1 : 0) | (s.creek ? 2 : 0) | (s.mud ? 4 : 0) | (s.stop ? 8 : 0)].map((v) => Math.round(v).toString(36)).join('.')).join('_')].join('~');
export const encode = (d: Design) => `${HEAD}~${encodeURIComponent(d.name).replace(/~/g, '%7E')}~${shape(d)}`;
export function decode(code: unknown): Design | undefined {
  if (typeof code !== 'string' || code.length > 1900) return undefined;
  const p = code.trim().split('~'); if (p[0] !== HEAD || p.length !== 6) return undefined;
  try {
    const sections = p[5].split('_').map((q) => { const v = q.split('.').map((e) => parseInt(e, 36)); if (v.length !== 13 || v.some((e) => !Number.isFinite(e))) throw 0; const f = v[12]; return { len: v[0], grade: v[1] / 100, turn: v[2], half: v[3] / 10, kind: KINDS[v[4]], bad: v[5] / 10, ground: v[6], rocks: v[7] / 10, ledges: v[8] / 10, boulders: v[9] / 10, whoops: v[10] / 10, jump: v[11] / 10, side: f & 1 ? 1 : -1, creek: !!(f & 2), mud: !!(f & 4), stop: !!(f & 8) }; });
    return clean({ id: newId(), name: decodeURIComponent(p[1]), theme: p[2], seed: +p[3], easy: +p[4], sections });
  } catch { return undefined; }
}
/** A short name for exactly this shape of hill, so lap times never carry over to a changed one. */
export function courseOf(d: Design) { let a = 2166136261, b = 5381; for (const c of shape(d)) { a = Math.imul(a ^ c.charCodeAt(0), 16777619); b = (Math.imul(b, 33) + c.charCodeAt(0)) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }

/** Where each stretch starts and ends, in metres from the foot. */
export function spans(d: Design): [number, number][] { let u = 0; return d.sections.map((s) => [u, (u += s.len)]); }
/** What keeps a creek or mud hole from being built, if anything. */
export function dry(d: Design, i: number): string {
  const s = d.sections[i], at = spans(d); if (!s.creek && !s.mud) return '';
  if (Math.abs(s.grade) > LIMITS.wet) return `Water runs off anything steeper than ${LIMITS.wet * 100}%. Flatten this section to hold it.`;
  if (s.creek && at[i][0] + s.len / 2 < 16) return 'Too close to the foot for a creek. Move it up the hill.';
  if (s.creek && !fords(d).some((u) => u > at[i][0] && u < at[i][1])) return `Creek crossings need ${LIMITS.apart} m between them.`;
  return '';
}
const both = (s: Section) => s.creek && s.mud && s.len >= 30;
function fords(d: Design) {
  const out: number[] = []; spans(d).forEach(([a], i) => { const s = d.sections[i], u = a + s.len * (both(s) ? 0.3 : 0.5); if (s.creek && Math.abs(s.grade) <= LIMITS.wet && u >= 16 && u - (out.at(-1) ?? -99) >= LIMITS.apart) out.push(u); }); return out;
}

/** Turn a design into a plan the ground can be cut from. */
/** `down`: shaped for riding from the top, which only turns the jumps round. */
export function planOf(d: Design, down = false): HillPlan {
  const at = spans(d), S = d.sections, long = at[at.length - 1][1], grades: number[] = [], noise = makeNoise(d.seed + 3);
  S.forEach((s, i) => { while (grades.length < at[i][1] * 2) grades.push(s.grade); });
  const hill = profile(long, grades), trouble: Trouble[] = [], ledges: number[] = [], steps: number[] = [], rocks: [number, number, number][] = [], bogs: number[] = [], boulders: [number, number, number][] = [], crossings = fords(d);
  S.forEach((s, i) => {
    const [a, b] = at[i], pad = Math.min(4, s.len * 0.15), from = a + pad, to = b - pad, wash = (f: number, e: number, kind: Trouble['kind'], deep: number, half: number) => trouble.push({ kind, from: f, to: e, side: s.side, deep, half });
    if (s.kind === 'spine') wash(from, to, 'spine', 1 + s.bad * 7, s.half);
    else if (s.kind === 'shelf') wash(from, to, 'shelf', 0.6 + s.bad * 2.4, Math.min(s.half, lerp(1.3, 0.55, s.bad)));
    else if (s.kind === 'tilt') wash(from, to, 'tilt', 0.05 + s.bad * 0.22, 3);
    else if (s.kind === 'gone') { const n = Math.max(1, Math.round((to - from) / 16)); for (let k = 0; k < n; k++) wash(lerp(from, to, k / n), lerp(from, to, (k + 1) / n), 'gone', 0.3 + s.bad * 0.9, 3); }
    if (s.rocks) rocks.push([from, to, s.rocks * 1.3]);
    if (s.ledges) for (let u = a + 7; u < b - 3; u += lerp(20, 9, s.ledges)) { ledges.push(u); steps.push(0.1 + s.ledges * 0.24); }
    if (s.mud && Math.abs(s.grade) <= LIMITS.wet && (!s.creek || both(s))) bogs.push(a + s.len * (s.creek ? 0.78 : 0.5));
    // Boulders to weave between: always with a way past, first one side and then the other.
    if (s.boulders) for (let u = a + 7, k = i; u < b - 5; u += lerp(26, 9, s.boulders), k++) if (!crossings.some((f) => Math.abs(f - u) < 7)) boulders.push([u, (k % 2 ? 1 : -1) * clamp(s.half * 0.45, 0.5, 2.2) * (0.8 + 0.3 * noise(u, 4, 1)), 0.42 + 0.14 * noise(u, 9, 1) + s.boulders * 0.14]);
  });
  const climb = (q: number) => {
    let h = hill(q);
    for (let i = 0; i < ledges.length; i++) { const e = q - ledges[i]; if (e > -7 && e < 1) h += steps[i] * (e < 0 ? -smoothstep(-7, 0, e) : -(1 - smoothstep(0, 1, e))); }
    for (let i = 0; i < S.length; i++) {
      const s = S[i], [a, b] = at[i];
      if (s.whoops && q > a && q < b) h += (0.08 + s.whoops * 0.42) * (1 - Math.cos(((q - a) / (b - a)) * Math.max(1, Math.round((b - a) / 7.5)) * Math.PI * 2)) * 0.5;
      if (s.jump) { const lip = down ? a + s.len * 0.3 - q : q - (a + s.len * 0.7), run = 4 + s.jump * 3.2; if (lip > -run && lip < 1.6) h += s.jump * (lip < 0 ? (1 + lip / run) ** 1.6 : 1 - smoothstep(0, 1.6, lip)); }
    }
    return h;
  };
  const sweep = (q: number, of: (s: Section) => number) => { let w = of(S[0]); for (let i = 1; i < S.length && at[i][0] - 4 < q; i++) w = lerp(w, of(S[i]), smoothstep(at[i][0] - 4, at[i][0] + 4, q)); return w; };
  const half = (q: number) => lerp(sweep(q, (s) => (s.kind === 'shelf' || s.kind === 'gone' ? Math.max(3, s.half) : s.half)), HILL.half, Math.max(1 - smoothstep(-2, 10, q), smoothstep(long - 3, long + 6, q)));
  const middle = (q: number) => { let x = 0; for (let i = 0; i < S.length && at[i][0] < q; i++) x += S[i].turn * smoothstep(at[i][0], at[i][1], q); return x; };
  const under = (u: number) => { const i = at.findIndex(([a, b]) => u >= a && u < b); return i < 0 ? undefined : GROUNDS[S[i].ground][1]; };
  const flat = at.filter((_, i) => S[i].stop), last = at[at.length - 1];
  return { seed: d.seed, name: d.name, theme: THEMES.find((t) => t.name === d.theme)!, long, rise: hill(long + 20) - HILL.base, middle, hill, climb, benches: flat, wall: d.easy ? last : [1e6, 1e6], fords: crossings, ledges, rocks, trouble, pieces: S.map((s) => [s.len, s.grade, s.stop]), half, best: bestLine(trouble), easy: d.easy, design: d, bogs, ground: under, boulders };
}

/** A random hill as a design, to change from there. Close to the original, not a copy. */
export function designOf(seed: number): Design {
  const p = planHill(seed), sections: Section[] = []; let u = 0, x = p.middle(0);
  p.pieces.forEach(([l, grade, flat], i) => {
    const a = u, b = (u += l), inThere = p.trouble.filter((o) => o.from >= a && o.to <= b), cuts = inThere.slice(1).map((o, k) => (inThere[k].to + o.from) / 2), ends = [a, ...cuts, b], pebbly = p.rocks.some(([f, t]) => f < b && t > a), steps = p.ledges.some((e) => e > a && e < b), ford = p.fords.some((f) => f > a && f < b);
    for (let k = 0; k + 1 < ends.length; k++) {
      const [f, t] = [ends[k], ends[k + 1]], o = inThere[k], to = p.middle(t), of: Partial<Record<Section['kind'], (d: number) => number>> = { spine: (d) => (d - 1) / 7, shelf: (d) => (d - 0.6) / 2.4, gone: (d) => (d - 0.3) / 0.9, tilt: (d) => (d - 0.05) / 0.22 };
      const len = Math.round(t) - Math.round(f), turn = Math.round(to - x); x += clamp(turn, -Math.floor(len * 0.4), Math.floor(len * 0.4));
      sections.push(section({ len, grade, turn, half: o?.kind === 'spine' ? o.half : p.half((f + t) / 2), kind: o?.kind ?? 'clear', bad: o ? of[o.kind]!(o.deep) : 0.5, side: o?.side ?? 1, rocks: pebbly && !flat ? 0.6 : 0, ledges: steps && !pebbly ? 0.4 : 0, creek: flat && ford, mud: flat && !ford, stop: flat, boulders: !flat && !o && i > 0 ? 0.2 : 0 }));
    }
  });
  return clean({ id: newId(), name: p.name, theme: p.theme.name, seed, easy: p.easy, sections });
}
/** Something small and rideable to start from. */
export const starter = (): Design => clean({ id: newId(), name: 'My hill', theme: 'pine', seed: 1 + Math.floor(Math.random() * 999998), easy: 0, sections: [
  section({ len: 50, grade: 0.25, half: 3.5 }), section({ len: 24, grade: 0.04, half: 5, creek: true, stop: true }), section({ len: 60, grade: 0.4, half: 2.5, rocks: 0.5, turn: 12 }), section({ len: 40, grade: 0.42, half: 1.2, kind: 'spine', bad: 0.4 }), section({ len: 22, grade: 0.04, half: 5, mud: true, stop: true }), section({ len: 45, grade: 0.55, half: 3, ledges: 0.3 }),
] });

// ---------------------------------------------------------------- your hills, kept in this browser
const LIST = 'my-hills', DRAFT = 'hill-draft';
const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
export const myHills = (): Design[] => { const l = read(LIST); return Array.isArray(l) ? l.map(clean) : []; };
/** Throws if the browser won't keep it. */
export const keepHill = (d: Design) => { const l = myHills(), i = l.findIndex((q) => q.id === d.id); if (i < 0) l.unshift(d); else l[i] = d; localStorage.setItem(LIST, JSON.stringify(l)); };
export const dropHill = (id: string) => localStorage.setItem(LIST, JSON.stringify(myHills().filter((q) => q.id !== id)));
export const loadDraft = (): Design | undefined => { const d = read(DRAFT); return d ? clean(d) : undefined; };
export const saveDraft = (d: Design) => { try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch { /* only a safety net */ } };
