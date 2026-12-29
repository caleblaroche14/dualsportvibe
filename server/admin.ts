import { randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { today } from '../src/race/board.ts';
import { CHALLENGE, dailyOf, isDay, readChallenge, SHORT_HILLS, type Challenge } from '../src/race/challenge.ts';
import type { Races } from './races.ts';
import type { Rider } from './ride.ts';
import { roomOf, type Where } from '../src/net/rooms.ts';

export interface Ban { name: string; address: string; at: number }
/** Everything the admin page can change. Kept in a file. */
export interface Kept { /** Challenges picked for particular days. */ days: Record<string, Challenge>; /** Every other day. */ usual: Challenge; bans: Ban[]; collide: boolean; most: number; welcome: string }
const START: Kept = { days: {}, usual: CHALLENGE, bans: [], collide: true, most: 32, welcome: '' };
const words = (s: unknown, n: number) => String(s ?? '').replace(/[\p{C}]/gu, ' ').trim().slice(0, n);

/** The server's own settings, the daily challenge among them. */
export class Rules {
  kept: Kept; private file: string; private now: () => Date;
  constructor(dir: string, now: () => Date = () => new Date()) {
    this.file = join(dir, 'admin.json'); this.now = now; let o: any = {};
    try { o = JSON.parse(readFileSync(this.file, 'utf8')); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') { console.warn(`Could not read ${this.file}, so it was set aside`); try { renameSync(this.file, `${this.file}.bad-${Date.now()}`); } catch { /* nothing more to do */ } } }
    const days: Record<string, Challenge> = {}; for (const [d, c] of Object.entries(o?.days ?? {})) { const k = readChallenge(c); if (isDay(d) && k) days[d] = k; }
    this.kept = { days, usual: readChallenge(o?.usual) ?? START.usual, bans: Array.isArray(o?.bans) ? o.bans.filter((b: any) => typeof b?.address === 'string') : [], collide: o?.collide !== false, most: Rules.cap(o?.most) ?? START.most, welcome: words(o?.welcome, 140) };
  }
  static cap(n: unknown) { return Number.isInteger(n) && Number(n) >= 2 && Number(n) <= 100 ? Number(n) : undefined; }
  save() { const d = this.day(); for (const k of Object.keys(this.kept.days)) if (k < d) delete this.kept.days[k]; mkdirSync(join(this.file, '..'), { recursive: true }); writeFileSync(`${this.file}.new`, JSON.stringify(this.kept, null, 1), { mode: 0o600 }); renameSync(`${this.file}.new`, this.file); }
  day() { return today(this.now()); }
  challenge(day = this.day()) { return this.kept.days[day] ?? this.kept.usual; }
  daily(day = this.day()) { return dailyOf(day, this.challenge(day)); }
  /** Today's challenge, as riders are told it. `left`: ms until the next. */
  told() { const n = this.now(); return { day: this.day(), challenge: this.challenge(), left: new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1).getTime() - n.getTime() }; }
  banned(address: string) { return this.kept.bans.some((b) => b.address === address); }
}

export interface Desk { riders: Map<number, Rider>; tell(m: object): void; turnOut(r: Rider, why: string): void; rules: Rules; races: Races; log(s: string): void; began: number }
/** What the admin page shows. */
export function report(d: Desk) {
  const { rules: r } = d, day = r.day(), t = r.daily(), week = Array.from({ length: 7 }, (_, i) => { const q = new Date(`${day}T12:00:00Z`); q.setUTCDate(q.getUTCDate() + i); const k = q.toISOString().slice(0, 10); return { day: k, picked: k in r.kept.days, challenge: r.challenge(k), daily: r.daily(k) }; });
  return { t: 'report', up: Math.round((Date.now() - d.began) / 1000), memory: Math.round(process.memoryUsage().rss / 1048576), week, usual: r.kept.usual, collide: r.kept.collide, most: r.kept.most, welcome: r.kept.welcome,
    bans: r.kept.bans.map(({ name, at }, i) => ({ i, name, at })), board: d.races.board(t.course), drop: t.course === 'summit-drop-1' ? undefined : d.races.board('summit-drop-1'),
    people: [...d.riders.values()].map((p) => ({ id: p.id, name: p.name, since: p.since, place: placeName(p.world as Where, r) })) };
}
function placeName(w: Where | null, r: Rules) {
  const room = roomOf(w), d = r.daily(); if (!w || !room) return 'In the menu, or riding alone'; if (d.kind === 'hill' && w.kind === 'hill' && w.seed === d.seed) return 'Daily challenge';
  return w.kind === 'place' ? words(w.req?.name, 60) || 'Real roads' : { demo: 'Test track', mountain: 'Mountain', endless: 'Endless road', hill: 'A hill' }[w.kind];
}
/** Do what the admin asked. Returns what to say back. */
export function order(d: Desk, m: Record<string, unknown>): string {
  const { rules, riders } = d, k = rules.kept, who = riders.get(Number(m.id)), renew = () => { rules.save(); d.tell({ t: 'daily', daily: rules.told() }); };
  switch (m.do) {
    case 'kick': if (!who) return 'They have already left'; d.turnOut(who, 'You were removed from the server.'); d.log(`${who.name} was removed`); return `${who.name} was removed. They can come back`;
    case 'ban': {
      if (!who) return 'They have already left'; const { name, address } = who; if (!address) return 'Their address is not known, so they can only be removed';
      if (!rules.banned(address)) k.bans.push({ name, address, at: Date.now() }); rules.save();
      for (const r of [...riders.values()]) if (r.address === address) d.turnOut(r, 'You are banned from this server.'); d.log(`${name} was banned`); return `${name} is banned`;
    }
    case 'unban': { const [b] = k.bans.splice(Number(m.i), Number.isInteger(m.i) && Number(m.i) >= 0 ? 1 : 0); rules.save(); return b ? `${b.name} can come back` : 'Nobody to let back in'; }
    case 'say': { const s = words(m.text, 140); if (!s) return 'Nothing to say'; d.tell({ t: 'say', text: s }); return 'Sent to everyone'; }
    case 'day': {
      if (!isDay(m.day) || m.day < rules.day()) return 'That day is over'; const c = m.challenge === null ? null : readChallenge(m.challenge); if (c === undefined) return 'That challenge makes no sense';
      if (c) k.days[m.day] = c.kind === 'hill' && m.fresh ? { ...c, seed: SHORT_HILLS + randomInt(1, 999999) } : c; else delete k.days[m.day];
      if (m.day === rules.day()) renew(); else rules.save(); return c ? 'Challenge set' : 'Back to the usual';
    }
    case 'usual': { const c = readChallenge(m.challenge); if (!c) return 'That challenge makes no sense'; k.usual = c; renew(); return 'Saved'; }
    case 'unscore': { const course = String(m.course), b = d.races.remove(course, String(m.name)); if (!b) return 'That time is already gone'; d.tell({ t: 'board', board: b }); d.tell({ t: 'ghostgone', course }); return `${String(m.name)}'s time was removed`; }
    case 'rules': { const most = Rules.cap(m.most); if (!most) return 'Riders at once can be 2 to 100'; k.most = most; k.collide = !!m.collide; k.welcome = words(m.welcome, 140); rules.save(); d.tell({ t: 'rules', collide: k.collide }); return 'Saved'; }
  }
  return 'Not understood';
}
