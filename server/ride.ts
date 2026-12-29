import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { Socket } from './socket.ts';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm' };
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
export const newCode = (n = 10) => [...randomBytes(n)].map((b) => LETTERS[b % LETTERS.length]).join('');
const same = (a: unknown, b: string) => { const x = Buffer.from(String(a)), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export interface Rider { id: number; name: string; host: boolean; world: unknown; look?: unknown; socket: Socket }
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
}

/** Hands out the game, and passes riders' positions to each other. It knows nothing about bikes. */
export function rideServer(o: Options): { server: Server; riders: Map<number, Rider>; stop: () => void } {
  const riders = new Map<number, Rider>(), root = resolve(o.dist), log = o.log ?? (() => {}), most = o.most ?? 16;
  let lead: unknown = null, next = 1, waiting = 0;

  const server = createServer(async (req, res) => {
    const plain = (code: number, s: string) => { res.writeHead(code, { 'content-type': 'text/plain' }); res.end(s); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405, 'No');
    let path: string;
    try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { return plain(400, 'Bad address'); }
    if (path === '/ping') return plain(200, 'dual sport');
    const file = resolve(join(root, path === '/' ? 'index.html' : path));
    if (!file.startsWith(root + sep) || path.includes('\0')) return plain(404, 'Not here');
    const s = await stat(file).catch(() => undefined);
    if (!s?.isFile()) return plain(404, 'Not here');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': s.size, 'cache-control': path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });

  const tell = (m: object, but?: Rider) => { const s = JSON.stringify(m); for (const r of riders.values()) if (r !== but) r.socket.text(s); };
  const card = (r: Rider) => ({ id: r.id, name: r.name, host: r.host, world: r.world, look: r.look });

  server.on('upgrade', (req, wire) => {
    wire.on('error', () => wire.destroy());
    if ((req.url ?? '').split('?')[0] !== '/ws' || waiting > 40) return wire.destroy();
    const socket = Socket.open(req, wire);
    if (!socket) return;
    let me: Rider | undefined, count = 0, since = Date.now(), here = true;
    waiting++;
    const late = setTimeout(() => { if (!me) socket.close(1008); }, 8000);
    const settle = () => { if (here) { here = false; waiting--; clearTimeout(late); } };
    /** More than anyone could need: 60 a second. */
    const flood = () => { const now = Date.now(); if (now - since > 1000) { since = now; count = 0; } return ++count > 60; };
    const no = (why: string) => { socket.text(JSON.stringify({ t: 'no', why })); socket.close(1008); };

    socket.onText = (s) => {
      if (flood()) return;
      let m: Record<string, unknown>;
      try { m = JSON.parse(s); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (!me) {
        if (m.t !== 'join') return;
        if (!same(m.code, o.code)) return no('That link has the wrong ride code. Ask the host for a new one.');
        if (riders.size >= most) return no(`This ride is full (${most} riders).`);
        const host = !!m.key && same(m.key, o.hostKey);
        const name = String(m.name ?? '').replace(/[\p{C}]/gu, '').trim().slice(0, 16) || 'Rider';
        settle();
        me = { id: next++, name, host, world: null, socket };
        socket.text(JSON.stringify({ t: 'hi', id: me.id, host, lead, links: host ? o.links?.() ?? [] : [], people: [...riders.values()].map(card), ...o.greet?.() }));
        riders.set(me.id, me); tell({ t: 'in', who: card(me) }, me);
        log(`${name} joined (${riders.size} riding)`);
      } else if (m.t === 'world' && m.world && typeof m.world === 'object') {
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
      for (const r of riders.values()) if (r !== me) r.socket.bytes(out);
    };
    socket.onClose = () => { settle(); if (me && riders.delete(me.id)) { tell({ t: 'out', id: me.id }); log(`${me.name} left (${riders.size} riding)`); } };
  });
  // A laptop lid shut or a dropped line says nothing, so ask now and then.
  const beat = setInterval(() => { for (const r of riders.values()) if (r.socket.alive) r.socket.ping(); else r.socket.close(1001); }, 10000);
  return { server, riders, stop: () => { clearInterval(beat); for (const r of riders.values()) r.socket.close(1001); server.close(); server.closeAllConnections(); } };
}
