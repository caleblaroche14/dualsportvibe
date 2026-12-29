import { mkdtempSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Races, raceDesk } from '../server/races';
import { rideServer } from '../server/ride';
import { parcels } from '../src/replay/ghosts';
import type { Ghost } from '../src/replay/ghost';
import { pack, Peer, readLink, readWhere, unpack } from '../src/net/group';
import { rig } from './helpers';

const dist = mkdtempSync(join(tmpdir(), 'ride-')); writeFileSync(join(dist, 'index.html'), '<p>game</p>'); writeFileSync(`${dist}-secret`, 'no'); writeFileSync(join(dist, 'song.mp3'), '0123456789');
let s: ReturnType<typeof rideServer>, port = 0;
beforeAll(async () => { s = rideServer({ dist, code: 'goodcode', hostKey: 'hostkey', most: 3, links: () => ['http://pi:8080/#ride=goodcode'], extra: raceDesk(new Races(join(dist, 'races', 'races.json'))) }); await new Promise<void>((r) => s.server.listen(0, '127.0.0.1', r)); port = (s.server.address() as AddressInfo).port; });
afterAll(() => s.stop());

async function rider(name: string, o: object = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`), got: any[] = [], bytes: ArrayBuffer[] = []; ws.binaryType = 'arraybuffer'; let shut = false;
  ws.onmessage = (e) => { if (typeof e.data === 'string') got.push(JSON.parse(e.data)); else bytes.push(e.data); }; ws.onclose = () => { shut = true; };
  await new Promise((r) => (ws.onopen = r)); ws.send(JSON.stringify({ t: 'join', code: 'goodcode', name, ...o }));
  const until = async (f: () => unknown) => { for (let n = 0; n < 200; n++) { const v = f(); if (v) return v as any; await new Promise((r) => setTimeout(r, 10)); } throw new Error(`nothing came: ${JSON.stringify(got)}`); };
  return { ws, got, bytes, until, find: (t: string) => until(() => got.find((m) => m.t === t)), get shut() { return shut; } };
}
const raw = (path: string) => new Promise<{ code: number; body: string }>((ok) => request({ port, path }, (r) => { let b = ''; r.on('data', (d) => (b += d)).on('end', () => ok({ code: r.statusCode!, body: b })); }).end());

it('hands out the game and nothing else on the computer', async () => {
  expect((await raw('/')).body).toContain('game'); expect((await raw('/ping')).body).toBe('dual sport');
  const name = dist.split('/').pop();
  for (const p of [`/../${name}-secret`, `/%2e%2e/${name}-secret`, `/..%2f${name}-secret`, '/%00', '/../../etc/passwd', '/%zz']) expect((await raw(p)).code).toBeGreaterThanOrEqual(400);
});
it('turns away a wrong code, and hangs up on rubbish', async () => {
  const w = await rider('Mallory', { code: 'badcode!' }); expect((await w.find('no')).why).toMatch(/wrong ride code/); await w.until(() => w.shut); expect(s.riders.size).toBe(0);
  const c = connect(port, '127.0.0.1'); c.write('GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n');
  await new Promise((r) => c.once('data', r)); c.write(Buffer.from([0x82, 0xff, 1, 2, 3, 4, 5, 6, 7, 8])); await new Promise((r) => c.once('close', r)); expect((await raw('/ping')).code).toBe(200);
});
it('riders see each other move, the host leads, and a full ride says so', async () => {
  const a = await rider('Ann', { key: 'hostkey' }), hi = await a.find('hi'); expect(hi.host).toBe(true); expect(hi.links).toHaveLength(1);
  a.ws.send(JSON.stringify({ t: 'world', world: { kind: 'mountain' } }));
  const b = await rider('Bob', { key: 'guess' }), hb = await b.find('hi'); expect(hb.host).toBe(false); expect(hb.links).toHaveLength(0); expect(hb.lead).toEqual({ kind: 'mountain' }); expect(hb.people[0].name).toBe('Ann');
  expect((await a.find('in')).who.name).toBe('Bob');
  const { b: bike, run } = rig(1); run(1, (_t, i) => { i.throttle = 0.4; }); a.ws.send(pack(5, bike, 1, true, false));
  const got = await b.until(() => b.bytes[0]); expect(new DataView(got).getUint32(0, true)).toBe(hi.id); expect(a.bytes).toHaveLength(0);
  const m = unpack(new Float32Array(got, 4))!; expect(m.pose.pos.distanceTo(bike.pos)).toBeLessThan(1e-3); expect(m.bike).toBe(1); expect(m.braking).toBe(true);
  b.ws.send(JSON.stringify({ t: 'world', world: { kind: 'demo' } })); expect((await a.find('world')).lead).toBe(false);
  const c = await rider('Cy'); await c.find('hi'); const d = await rider('Di'); expect((await d.find('no')).why).toMatch(/full/);
  b.ws.close(); expect((await a.find('out')).id).toBe(hb.id); a.ws.close(); c.ws.close(); await a.until(() => s.riders.size === 0);
});
it('plays another rider back smoothly through an uneven line', () => {
  const { b, run } = rig(0), p = new Peer(2, 'Ann', false); let clock = 100, prev = -1, worst = 0; b.vel.set(15, 0, 0);
  const wire: [number, Float32Array][] = []; let seed = 7; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  for (let n = 0; n < 60 * 6; n++) {
    run(1 / 60, (_t, i) => { i.throttle = 0.3; }); clock += 1 / 60;
    if (n % 3 === 0) wire.push([clock + 0.04 + rnd() * 0.05, pack(clock - 90, b, 0, false, false)]);
    while (wire.length && wire[0][0] <= clock) p.hear(unpack(wire.shift()![1])!, clock);
    if (p.play(clock)) { const x = p.pose.pos.x; if (prev >= 0 && n > 90) { expect(x).toBeGreaterThanOrEqual(prev - 0.02); worst = Math.max(worst, x - prev - b.speed / 60); } prev = x; }
  }
  expect(worst).toBeLessThan(0.15); expect(b.pos.x - p.pose.pos.x).toBeLessThan(b.speed * 0.3);
});
it('reads links, and refuses nonsense from the line', () => {
  expect(readLink('http://pi.local:8080/#ride=abc123')).toEqual({ address: 'http://pi.local:8080', code: 'abc123', key: undefined }); expect(readLink('pi.local:8080/#ride=abc123')?.address).toBe('http://pi.local:8080'); expect(readLink('hello')).toBeUndefined(); expect(readLink('javascript:x#ride=abc')).toBeUndefined();
  expect(readWhere({ kind: 'place', req: { lat: 1, lon: 'x', size: 8192 } })).toBeUndefined(); expect(readWhere({ kind: 'moon' })).toBeUndefined(); expect(readWhere(null)).toBeUndefined();
  const good = pack(1, rig(0).b, 0, false, false); expect(unpack(good)).toBeDefined(); good[3] = NaN; expect(unpack(good)).toBeUndefined(); expect(unpack(new Float32Array(30))).toBeUndefined();
});
it("shows everyone each other's bike and gear, including those who come later", async () => {
  const look = { bike: { parts: { exhaust: 2 }, colours: { main: 255 } }, rider: { parts: {}, colours: {} } }, a = await rider('Cat'); await a.find('hi'); a.ws.send(JSON.stringify({ t: 'look', look }));
  await a.until(() => [...s.riders.values()].find((r) => r.name === 'Cat')?.look); const b = await rider('Dan'), hi = await b.find('hi'); expect(hi.people.find((p: any) => p.name === 'Cat').look).toEqual(look);
  b.ws.send(JSON.stringify({ t: 'look', look: { junk: 'x'.repeat(3000) } })); b.ws.send(JSON.stringify({ t: 'look', look })); expect((await a.find('look')).look).toEqual(look); a.ws.close(); b.ws.close(); await a.until(() => a.shut && b.shut);
}, 15000);

it('serves songs a piece at a time, as players ask for them', async () => {
  const part = (range: string) => new Promise<{ code: number; body: string; type?: string; range?: string }>((ok) => request({ port, path: '/song.mp3', headers: { range } }, (r) => { let b = ''; r.on('data', (d) => (b += d)).on('end', () => ok({ code: r.statusCode!, body: b, type: r.headers['content-type'], range: r.headers['content-range'] })); }).end());
  expect(await part('bytes=2-4')).toEqual({ code: 206, body: '234', type: 'audio/mpeg', range: 'bytes 2-4/10' }); expect((await part('bytes=7-')).body).toBe('789'); expect((await part('bytes=-2')).body).toBe('89'); expect((await part('bytes=0-99')).body).toBe('0123456789'); expect((await part('bytes=50-')).code).toBe(416); expect((await raw('/song.mp3')).body).toBe('0123456789');
});
it("hands round the day's fastest rider's ghost, and nobody else's", async () => {
  const course = 'hill-x', data = 'QUJD'.repeat(45000), ghost = (time: number) => ({ v: 1, course, name: 'whoever', time, bike: 0, look: { bike: {}, rider: {} }, data }) as unknown as Ghost;
  const a = await rider('Fay'), b = await rider('Gus'); await a.find('hi'); await b.find('hi');
  const send = (r: typeof a, m: object) => r.ws.send(JSON.stringify(m)), post = async (r: typeof a, time: number) => { const all = parcels(ghost(time)); for (let k = 0; k < all.length; k++) { if (k % 8 === 7) await new Promise((q) => setTimeout(q, 200)); send(r, all[k]); } }, ran = (r: typeof a, time: number) => send(r, { t: 'race', course, time, bike: 0, mode: 'v3', splits: [10, 20] });
  ran(a, 100); await b.find('board'); await post(a, 100); expect((await b.find('ghostnew')).course).toBe(course);
  ran(b, 120); await b.until(() => b.got.filter((m) => m.t === 'board').length === 2); await post(b, 120); await post(b, 90); // slower, then a made-up time
  send(b, { t: 'ghostfor', course }); const g = (await b.find('ghost')).ghost; expect(g.name).toBe('Fay'); expect(g.time).toBe(100); expect(g.data).toBe(data); expect(b.got.filter((m) => m.t === 'ghostnew')).toHaveLength(1);
  a.ws.close(); b.ws.close(); await a.until(() => a.shut && b.shut);
}, 15000);
