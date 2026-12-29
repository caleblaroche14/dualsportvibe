import { mkdtempSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { rideServer } from '../server/ride';
import { pack, Peer, readLink, readWhere, unpack } from '../src/net/group';
import { rig } from './helpers';

const dist = mkdtempSync(join(tmpdir(), 'ride-')); writeFileSync(join(dist, 'index.html'), '<p>game</p>'); writeFileSync(`${dist}-secret`, 'no');
let s: ReturnType<typeof rideServer>, port = 0;
beforeAll(async () => { s = rideServer({ dist, code: 'goodcode', hostKey: 'hostkey', most: 3, links: () => ['http://pi:8080/#ride=goodcode'] }); await new Promise<void>((r) => s.server.listen(0, '127.0.0.1', r)); port = (s.server.address() as AddressInfo).port; });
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
});
