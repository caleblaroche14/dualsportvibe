import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { order, report, type Desk, type Rules } from './admin.ts';
import type { Races } from './races.ts';
import { apart, readSpot, roomOf, ROADS, SIGHT, type Spot } from '../src/net/rooms.ts';
import { Socket } from './socket.ts';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac' };
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
export const newCode = (n = 10) => [...randomBytes(n)].map((b) => LETTERS[b % LETTERS.length]).join('');
const same = (a: unknown, b: string) => { const x = Buffer.from(String(a)), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export interface Rider { id: number; name: string; host: boolean; world: unknown; look?: unknown; socket: Socket; /** When they joined (ms), from what address, and who they can see. */ since: number; address: string; room?: string; spot?: Spot; /** Moments sent. */ sent: number; token?: string }
export interface Options {
  /** The built game. */
  dist: string;
  /** Needed to join, and to be the host. */
  code: string; hostKey: string;
  most?: number;
  /** Addresses for the host to hand out. */
  links?: () => string[];
  log?: (s: string) => void;
  /** Anything else riders ask of the server, such as race times. True if it was understood. */
  extra?: (from: Rider, m: Record<string, unknown>, all: Iterable<Rider>) => boolean;
  /** More to tell someone who has just joined. */
  greet?: () => Record<string, unknown>;
  /** An always-on server: anyone may join, nobody leads, riders see whoever is in the same place, and there's an admin page. */
  open?: { rules: Rules; races: Races; adminKey: string; /** Changes whenever the game does. */ version: string };
}
/** Who is calling. Behind a web server on the same machine, that's whoever it says. */
function caller(req: IncomingMessage) {
  const near = req.socket.remoteAddress ?? '', local = /^(::1|(::ffff:)?127\.)/.test(near), said = req.headers['x-forwarded-for'], through = local && said !== undefined;
  return { address: through ? String(said).split(',').pop()!.trim() : near, /** Nobody along the way can read it. */ safe: local && (!through || req.headers['x-forwarded-proto'] === 'https') };
}

/** Hands out the game, and passes riders' positions to each other. It knows nothing about bikes. */
export function rideServer(o: Options): { server: Server; riders: Map<number, Rider>; stop: () => void } {
  const riders = new Map<number, Rider>(), root = resolve(o.dist), log = o.log ?? (() => {}), open = o.open, limit = () => open?.rules.kept.most ?? o.most ?? 16;
  let lead: unknown = null, next = 1, waiting = 0;

  const server = createServer(async (req, res) => {
    const plain = (code: number, s: string) => { res.writeHead(code, { 'content-type': 'text/plain' }); res.end(s); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405, 'No');
    let path: string;
    try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { return plain(400, 'Bad address'); }
    if (path === '/ping') return plain(200, 'dual sport');
    if (path === '/about') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return void res.end(JSON.stringify({ game: 'dual sport', open: !!open, riders: riders.size })); }
    if (path === '/admin' && !open) return plain(404, 'Not here');
    const file = resolve(join(root, path === '/' ? 'index.html' : path === '/admin' ? 'admin.html' : path));
    if (!file.startsWith(root + sep) || path.includes('\0')) return plain(404, 'Not here');
    const s = await stat(file).catch(() => undefined);
    if (!s?.isFile()) return plain(404, 'Not here');
    // Players ask for songs a piece at a time.
    const ask = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? ''), some = !!ask && !!(ask[1] || ask[2]), from = !some ? 0 : ask![1] ? Number(ask![1]) : Math.max(0, s.size - Number(ask![2])), to = some && ask![1] && ask![2] ? Math.min(s.size - 1, Number(ask![2])) : s.size - 1;
    if (some && (from > to || from >= s.size)) { res.writeHead(416, { 'content-range': `bytes */${s.size}` }); return void res.end(); }
    res.writeHead(some ? 206 : 200, { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'content-length': to - from + 1, 'accept-ranges': 'bytes', ...(some ? { 'content-range': `bytes ${from}-${to}/${s.size}` } : {}), 'cache-control': path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff', ...(path.startsWith('/admin') ? { 'x-frame-options': 'DENY' } : {}), 'referrer-policy': 'strict-origin-when-cross-origin' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file, s.size ? { start: from, end: to } : {}).on('error', () => res.destroy()).pipe(res);
  });

  const tell = (m: object, but?: Rider) => { const s = JSON.stringify(m); for (const r of riders.values()) if (r !== but) r.socket.text(s); };
  const card = (r: Rider) => ({ id: r.id, name: r.name, host: r.host, world: r.world, look: r.look, spot: r.spot });

  const desk: Desk | undefined = open && { riders, tell, rules: open.rules, races: open.races, log, began: Date.now(), turnOut: (r, why) => { r.socket.text(JSON.stringify({ t: 'no', why })); r.socket.close(1008); } };
  /** Can `a` be seen from where `b` is? */
  const together = (a: Rider, b: Rider) => !open || (!!a.room && a.room === b.room && (a.room !== ROADS || (!!a.spot && !!b.spot && apart(a.spot, b.spot) < SIGHT)));
  /** A name nobody else is using right now. */
  const spare = (name: string) => { const used = new Set([...riders.values()].map((r) => r.name)); if (!used.has(name)) return name; for (let n = 2; ; n++) { const s = `${name.slice(0, 15 - `${n}`.length)} ${n}`; if (!used.has(s)) return s; } };

  server.on('upgrade', (req, wire) => {
    wire.on('error', () => wire.destroy());
    if ((req.url ?? '').split('?')[0] !== '/ws' || waiting > 40) return wire.destroy();
    const socket = Socket.open(req, wire);
    if (!socket) return;
    let me: Rider | undefined, count = 0, since = Date.now(), here = true, boss: ReturnType<typeof setInterval> | undefined, big = 0; const { address, safe } = caller(req);
    waiting++;
    const late = setTimeout(() => { if (!me && !boss) socket.close(1008); }, 8000);
    const settle = () => { if (here) { here = false; waiting--; clearTimeout(late); } };
    /** More than anyone could need: 60 a second. */
    const flood = () => { const now = Date.now(); if (now - since > 1000) { since = now; count = big = 0; } return ++count > 60; };
    const no = (why: string) => { socket.text(JSON.stringify({ t: 'no', why })); socket.close(1008); };

    socket.onText = (s) => {
      if (flood()) return;
      let m: Record<string, unknown>;
      try { m = JSON.parse(s); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (boss) { if (m.t === 'do' && desk) { socket.text(JSON.stringify({ t: 'said', text: order(desk, m) })); socket.text(JSON.stringify(report(desk))); } return; }
      if (!me && m.t === 'admin' && desk) {
        if (!safe) return no('The admin page only works over https, or through npm run admin.');
        if (!same(m.key, open!.adminKey)) { log('Someone tried a wrong admin key'); setTimeout(() => no('That is not the admin key.'), 1000); return; }
        settle(); let n = 0; const show = () => { if (n++ % 5 === 4) { if (!socket.alive) return socket.close(1001); socket.ping(); } socket.text(JSON.stringify(report(desk))); }; boss = setInterval(show, 2000); show(); return;
      }
      if (!me) {
        if (m.t !== 'join') return;
        if (open?.rules.banned(address)) return no('You are banned from this server.');
        // Back on a new line before the old one was missed: the old one goes.
        const token = open && typeof m.token === 'string' ? m.token.slice(0, 40) : undefined; if (token) for (const r of [...riders.values()]) if (r.token === token) r.socket.close(1000);
        if (!open && !same(m.code, o.code)) return no('That link has the wrong ride code. Ask the host for a new one.');
        if (riders.size >= limit()) return no(`${open ? 'The server' : 'This ride'} is full (${limit()} riders).`);
        const host = !open && !!m.key && same(m.key, o.hostKey);
        let name = String(m.name ?? '').replace(/[\p{C}]/gu, '').trim().slice(0, 16) || 'Rider'; if (open) name = spare(name);
        settle();
        me = { id: next++, name, host, world: null, socket, since: Date.now(), address, sent: 0, token };
        socket.text(JSON.stringify({ t: 'hi', id: me.id, host, lead, links: host ? o.links?.() ?? [] : [], people: [...riders.values()].map(card), ...(open ? { open: true, name, version: open.version, daily: open.rules.told(), collide: open.rules.kept.collide, welcome: open.rules.kept.welcome } : {}), ...o.greet?.() }));
        riders.set(me.id, me); tell({ t: 'in', who: card(me) }, me);
        log(`${name} joined (${riders.size} riding)`);
      } else if (open && (m.t === 'world' || m.t === 'look') && ++big > 5) { return;
      } else if (open && m.t === 'world' && m.world === null) { me.world = null; me.room = me.spot = undefined; tell({ t: 'world', id: me.id, world: null }, me); // their own ground, which nobody else has
      } else if (open && m.t === 'spot') { me.spot = readSpot(m); if (me.spot && me.room === ROADS) { const s = JSON.stringify({ t: 'spot', id: me.id, ...me.spot }); for (const r of riders.values()) if (r !== me && r.room === ROADS) r.socket.text(s); }
      } else if (m.t === 'world' && m.world && typeof m.world === 'object') {
        me.room = roomOf(m.world); me.spot = undefined;
        me.world = m.world; if (me.host) lead = m.world;
        tell({ t: 'world', id: me.id, world: m.world, lead: me.host }, me);
      } else if (m.t === 'look' && m.look && typeof m.look === 'object') {
        if (s.length > 2000) return;
        me.look = m.look; tell({ t: 'look', id: me.id, look: m.look }, me);
      } else o.extra?.(me, m, riders.values());
    };
    socket.onBytes = (b) => {
      if (!me || flood() || b.length > 1024 || b.length % 4) return;
      const out = Buffer.alloc(4 + b.length); out.writeUInt32LE(me.id); b.copy(out, 4);
      const near = [...riders.values()].filter((r) => r !== me && together(me!, r)); me.sent++;
      if (near.length < 16 || me.sent % 2) for (const r of near) r.socket.bytes(out); // a crowd gets half as many
    };
    socket.onClose = () => { settle(); clearInterval(boss); if (me && riders.delete(me.id)) { tell({ t: 'out', id: me.id }); log(`${me.name} left (${riders.size} riding)`); } };
  });
  let day = open?.rules.day();
  const dawn = open && setInterval(() => { if (open.rules.day() !== day) { day = open.rules.day(); tell({ t: 'daily', daily: open.rules.told() }); } }, 5000);
  // A laptop lid shut or a dropped line says nothing, so ask now and then.
  const beat = setInterval(() => { for (const r of riders.values()) if (r.socket.alive) r.socket.ping(); else r.socket.close(1001); }, 10000);
  return { server, riders, stop: () => { clearInterval(beat); clearInterval(dawn); for (const r of riders.values()) r.socket.close(1001); server.close(); server.closeAllConnections(); } };
}
