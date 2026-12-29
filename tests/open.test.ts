import { mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Rules } from '../server/admin';
import { Races, raceDesk } from '../server/races';
import { rideServer } from '../server/ride';
import { Crowd } from '../src/net/crowd';
import { onto, pack, Peer, unpack } from '../src/net/group';
import { Frame } from '../src/roads/geo';
import { fnWorld, holdSpeed, rig } from './helpers';

const dir = mkdtempSync(join(tmpdir(), 'open-')); writeFileSync(join(dir, 'index.html'), 'game'); writeFileSync(join(dir, 'admin.html'), 'desk');
let now = new Date(2030, 0, 5, 12), s: ReturnType<typeof rideServer>, port = 0; const rules = new Rules(dir, () => now), races = new Races(join(dir, 'races.json'), () => rules.day());
beforeAll(async () => { s = rideServer({ dist: dir, code: 'unused1', hostKey: 'unused2', extra: raceDesk(races, undefined, (c) => c === rules.daily().course || c === 'summit-drop-1'), open: { rules, races, adminKey: 'the-admin-key-123', version: 'v1' } }); await new Promise<void>((r) => s.server.listen(0, '0.0.0.0', r)); port = (s.server.address() as AddressInfo).port; });
afterAll(() => s.stop());

async function line(first: object, headers: Record<string, string> = {}, host = '127.0.0.1') {
  const ws = new WebSocket(`ws://${host}:${port}/ws`, { headers } as any), got: any[] = [], bytes: ArrayBuffer[] = []; ws.binaryType = 'arraybuffer'; let shut = false;
  ws.onmessage = (e) => { if (typeof e.data === 'string') got.push(JSON.parse(e.data)); else bytes.push(e.data); }; ws.onclose = () => { shut = true; };
  await new Promise((r) => (ws.onopen = r)); const send = (m: object) => ws.send(JSON.stringify(m)); send(first);
  const until = async (f: () => unknown) => { for (let n = 0; n < 300; n++) { const v = f(); if (v) return v as any; await new Promise((r) => setTimeout(r, 10)); } throw new Error(`nothing came: ${JSON.stringify(got).slice(0, 600)}`); };
  return { ws, got, bytes, send, until, find: (t: string) => until(() => got.find((m) => m.t === t)), last: (t: string) => got.filter((m) => m.t === t).pop(), get shut() { return shut; } };
}
const join_ = async (name: string, world?: object, headers?: Record<string, string>) => { const r = await line({ t: 'join', name }, headers), hi = await r.find('hi'); if (world) { r.send({ t: 'world', world }); await r.until(() => s.riders.get(hi.id)?.world); } return Object.assign(r, { id: hi.id as number, hi }); };
const boss = async () => { const r = await line({ t: 'admin', key: 'the-admin-key-123' }); await r.find('report'); return Object.assign(r, { ask: async (m: object) => { const n = r.got.filter((q) => q.t === 'said').length; r.send({ t: 'do', ...m }); await r.until(() => r.got.filter((q) => q.t === 'said').length > n); return r.last('said').text as string; } }); };
const moment = () => pack(1, rig(0).b, 0, false, false), rest = () => new Promise((r) => setTimeout(r, 60));
const place = (lat: number, lon: number) => ({ kind: 'place', req: { lat, lon, size: 4096, name: 'Somewhere' } });

describe('an open server', () => {
  it('lets anyone in without a code, nobody leads, and names never clash', async () => {
    const a = await join_('Ann'), b = await join_('Ann'); expect(a.hi).toMatchObject({ open: true, host: false, version: 'v1' }); expect(b.hi.name).toBe('Ann 2'); expect(a.hi.daily).toMatchObject({ day: '2030-01-05', left: 12 * 3600e3 });
    a.ws.close(); b.ws.close(); await a.until(() => !s.riders.size);
  });
  it('shows riders only to those in the same place', async () => {
    const a = await join_('A', { kind: 'demo' }), b = await join_('B', { kind: 'demo' }), c = await join_('C', { kind: 'mountain' }), d = await join_('D');
    a.ws.send(moment()); await b.until(() => b.bytes.length); await rest(); expect([c.bytes.length, d.bytes.length, a.bytes.length]).toEqual([0, 0, 0]);
    b.send({ t: 'world', world: null }); await a.until(() => s.riders.get(b.id)!.world === null); a.ws.send(moment()); await rest(); expect(b.bytes).toHaveLength(1);
    for (const r of [a, b, c, d]) r.ws.close(); await a.until(() => !s.riders.size);
  });
  it('on real roads, shows those close by, wherever each began', async () => {
    const a = await join_('A', place(44.44, -72.5)), b = await join_('B', place(44.46, -72.5)), c = await join_('C', place(44.44, -72.5));
    a.send({ t: 'spot', lat: 44.45, lon: -72.5 }); b.send({ t: 'spot', lat: 44.455, lon: -72.5 }); c.send({ t: 'spot', lat: 44.6, lon: -72.5 }); await a.until(() => [a, b, c].every((r) => s.riders.get(r.id)!.spot));
    a.ws.send(moment()); await b.until(() => b.bytes.length); await rest(); expect(c.bytes).toHaveLength(0); expect((await b.find('spot')).lat).toBeCloseTo(44.45);
    for (const r of [a, b, c]) r.ws.close(); await a.until(() => !s.riders.size);
  });
  it('drops the old line when someone comes back on a new one', async () => { const a = await line({ t: 'join', name: 'Eve', token: 'tok' }); await a.find('hi'); const b = await line({ t: 'join', name: 'Eve', token: 'tok' }); expect((await b.find('hi')).name).toBe('Eve'); await a.until(() => a.shut); expect(s.riders.size).toBe(1); b.ws.close(); await b.until(() => !s.riders.size); });
});
describe('the admin page', () => {
  it('needs the key, and a line nobody can listen in on', async () => {
    const bad = await line({ t: 'admin', key: 'guess' }); expect((await bad.find('no')).why).toMatch(/not the admin key/);
    const open = await line({ t: 'admin', key: 'the-admin-key-123' }, { 'x-forwarded-for': '9.9.9.9', 'x-forwarded-proto': 'http' }); expect((await open.find('no')).why).toMatch(/https/);
    const good = await line({ t: 'admin', key: 'the-admin-key-123' }, { 'x-forwarded-for': '9.9.9.9', 'x-forwarded-proto': 'https' }); await good.find('report'); good.ws.close();
    const lan = Object.values(networkInterfaces()).flat().find((n) => n && n.family === 'IPv4' && !n.internal)?.address; if (lan) { const far = await line({ t: 'admin', key: 'the-admin-key-123' }, { 'x-forwarded-proto': 'https', 'x-forwarded-for': '127.0.0.1' }, lan); expect((await far.find('no')).why).toMatch(/https/); }
    const a = await join_('Mal'); a.send({ t: 'do', do: 'say', text: 'hi' }); await rest(); expect(a.last('say')).toBeUndefined(); a.ws.close();
    expect(await new Promise((ok) => request({ port, path: '/admin' }, (r) => { r.resume(); ok(r.headers['x-frame-options']); }).end())).toBe('DENY'); await a.until(() => !s.riders.size);
  });
  it('removes, bans by address, lets back in, and speaks to everyone', async () => {
    const x = { 'x-forwarded-for': '1.2.3.4' }, b = await boss(), a = await join_('Ann', { kind: 'demo' }), m = await join_('Mal', undefined, x);
    expect(await b.ask({ do: 'say', text: 'Back in 5' })).toBe('Sent to everyone'); expect((await a.find('say')).text).toBe('Back in 5');
    await b.ask({ do: 'kick', id: m.id }); await m.until(() => m.shut); const m2 = await join_('Mal', undefined, x); await b.ask({ do: 'ban', id: m2.id }); await m2.until(() => m2.shut);
    const m3 = await line({ t: 'join', name: 'Other' }, x); expect((await m3.find('no')).why).toMatch(/banned/); expect(s.riders.size).toBe(1); expect(new Rules(dir).banned('1.2.3.4')).toBe(true); expect(JSON.stringify(b.last('report'))).not.toContain('1.2.3.4');
    await b.ask({ do: 'unban', i: 0 }); const m4 = await join_('Mal', undefined, x); m4.ws.close(); a.ws.close(); b.ws.close(); await a.until(() => !s.riders.size);
  });
  it('sets the daily challenge, and only its times count', async () => {
    const b = await boss(), a = await join_('Ann'), usual = rules.daily().course, run = (course: string) => a.send({ t: 'race', course, time: 40, bike: 0, mode: 'v3', splits: [10, 20] });
    await b.ask({ do: 'day', day: '2030-01-05', challenge: { kind: 'hill', way: 'up', seed: 77 } }); expect((await a.find('daily')).daily.challenge).toEqual({ kind: 'hill', way: 'up', seed: 77 }); const course = rules.daily().course; expect(course).toBe('daily-2030-01-05-77-up');
    run(usual); run('hill-made-up'); run(course); await a.find('board'); expect(races.board(usual).top).toEqual([]); expect(races.board(course).top[0].name).toBe('Ann');
    expect(await b.ask({ do: 'unscore', course, name: 'Ann' })).toMatch(/removed/); expect(races.board(course).top).toEqual([]);
    expect(await b.ask({ do: 'day', day: '2030-01-05', challenge: { kind: 'hill', way: 'sideways' } })).toMatch(/no sense/); expect(await b.ask({ do: 'day', day: '2030-01-04', challenge: { kind: 'race' } })).toMatch(/over/);
    await b.ask({ do: 'day', day: '2030-01-06', fresh: true, challenge: { kind: 'hill', way: 'down' } }); expect(new Rules(dir, () => now).daily('2030-01-06')).toMatchObject({ kind: 'hill', down: true }); expect(rules.kept.days['2030-01-06']).toHaveProperty('seed');
    await b.ask({ do: 'day', day: '2030-01-05', challenge: null }); expect(rules.daily().course).toBe(usual);
    now = new Date(2030, 0, 6, 9); expect(rules.told().day).toBe('2030-01-06'); a.ws.close(); b.ws.close(); await a.until(() => !s.riders.size);
  });
});
describe('riders sharing ground', () => {
  it('are put in the right spot on a map that began somewhere else', () => {
    const { b } = rig(0); b.pos.set(300, 12, -450); const from = { lat: 44.44, lon: -72.5, size: 4096, name: 'a' }, to = { lat: 44.46, lon: -72.47, size: 8192, name: 'b' };
    const m = onto(unpack(pack(1, b, 0, false, false, 11.4))!, from, to, () => 15), f = new Frame(from), g = new Frame(to);
    expect(g.lat(m.pose.pos.z)).toBeCloseTo(f.lat(-450), 7); expect(g.lon(m.pose.pos.x)).toBeCloseTo(f.lon(300), 7); expect(m.pose.pos.y).toBeCloseTo(15.6, 3);
  });
  const meet = (mine: number, theirs: number, side: number, away = 25) => {
    const w = fnWorld(), a = rig(0, w), o = rig(0), c = new Crowd(), p = new Peer(2, 'B', false); w.traffic = c;
    if (mine) a.roll(mine, 3); if (theirs) o.roll(Math.abs(theirs), 3); if (theirs < 0) { /* coming the other way */ o.b.quat.set(0, 1, 0, 0); o.b.vel.x *= -1; }
    let x = away, top = 0; for (let n = 0; n < 60 * 4; n++) { o.b.pos.x = x; o.b.pos.z = side; x += theirs / 60; p.pose.copy(unpack(pack(n / 60, o.b, 0, false, false))!.pose); p.now = unpack(pack(n / 60, o.b, 0, false, false)); c.update([p], a.b.pos); a.run(1 / 60, mine ? holdSpeed(mine) : undefined); top = Math.max(top, Math.abs(a.b.vel.z)); }
    return { why: a.b.crashed, x: a.b.pos.x, speed: a.b.speed, top };
  };
  it('crash when they hit hard, not when they pass or come up behind gently', () => {
    const hard = meet(14, 0, 0), pass = meet(14, 0, 1.6), nudge = meet(8, 7, 0, 5), head = meet(10, -10, 0); console.log('>', { hard, pass, nudge, head });
    expect(hard.why).toMatch(/another rider/); expect(head.why).toMatch(/another rider/); expect(pass.why).toBe(''); expect(nudge.why).toBe('');
  });
  it('are not solid until there has been room between them', () => {
    const c = new Crowd(), p = new Peer(2, 'B', false), { b } = rig(0); const at = (x: number) => { b.pos.x = x; p.now = unpack(pack(1, b, 0, false, false))!; p.pose.copy(p.now.pose); c.update([p], new Vector3(0, 0.6, 0)); return c.movers.length; };
    expect(at(1)).toBe(0); expect(at(4)).toBe(1); expect(at(1)).toBe(1); c.clear(); expect(at(1)).toBe(0);
  });
});
