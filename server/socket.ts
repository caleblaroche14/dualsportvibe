import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const MAX = 8192;

/** The server end of one WebSocket (RFC 6455): small messages only, and anything malformed hangs up. */
export class Socket {
  onText = (_: string) => {};
  onBytes = (_: Buffer) => {};
  onClose = () => {};
  /** Heard from since the last ping. */
  alive = true;
  private left: Buffer = Buffer.alloc(0);
  private parts: Buffer[] = [];
  private kind = 0;
  private closed = false;
  private wire: Duplex;

  /** Answers the browser's request to switch to a WebSocket, or hangs up if it isn't one. */
  static open(req: IncomingMessage, wire: Duplex): Socket | undefined {
    const key = req.headers['sec-websocket-key'];
    if (req.headers.upgrade?.toLowerCase() !== 'websocket' || typeof key !== 'string' || req.headers['sec-websocket-version'] !== '13') { wire.destroy(); return undefined; }
    const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    wire.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    return new Socket(wire);
  }
  private constructor(wire: Duplex) {
    this.wire = wire;
    wire.on('data', (d: Buffer) => { try { this.read(d); } catch { this.close(1002); } });
    for (const e of ['close', 'end', 'error']) wire.on(e, () => this.gone());
  }
  text(s: string) { this.frame(1, Buffer.from(s)); }
  /** Positions go stale at once, so a rider on a slow line skips some rather than falling behind. */
  bytes(b: Buffer) { if (this.wire.writableLength < 32768) this.frame(2, b); }
  ping() { this.alive = false; this.frame(9, Buffer.alloc(0)); }
  close(code = 1000) { if (this.closed) return; const b = Buffer.alloc(2); b.writeUInt16BE(code); this.frame(8, b); this.wire.end(); this.gone(); }

  private gone() { if (this.closed) return; this.closed = true; setTimeout(() => this.wire.destroy(), 1000).unref(); this.onClose(); }
  private frame(op: number, b: Buffer) {
    if (this.closed || !this.wire.writable) return;
    const n = b.length, head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.alloc(10);
    if (n >= 65536) { head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    this.wire.write(Buffer.concat([head, b]));
  }
  private read(d: Buffer) {
    this.left = this.left.length ? Buffer.concat([this.left, d]) : d;
    while (!this.closed && this.left.length >= 2) {
      const b = this.left, op = b[0] & 15, end = !!(b[0] & 128);
      let n = b[1] & 127, at = 2;
      if (!(b[1] & 128) || b[0] & 0x70) return this.close(1002); // browsers always mask
      if (n === 126) { if (b.length < 4) return; n = b.readUInt16BE(2); at = 4; } else if (n === 127) return this.close(1009);
      if (n > MAX || (op >= 8 && (n > 125 || !end))) return this.close(1009);
      if (b.length < at + 4 + n) return;
      const body = Buffer.alloc(n);
      for (let i = 0; i < n; i++) body[i] = b[at + 4 + i] ^ b[at + (i & 3)];
      this.left = b.subarray(at + 4 + n);
      this.alive = true;
      if (op === 8) return this.close();
      if (op === 9) { this.frame(10, body); continue; }
      if (op === 10) continue;
      if (op === 0 ? !this.kind : op > 2 || this.kind) return this.close(1002);
      if (op) this.kind = op;
      this.parts.push(body);
      if (this.parts.reduce((s, p) => s + p.length, 0) > MAX) return this.close(1009);
      if (!end) continue;
      const all = this.parts.length === 1 ? body : Buffer.concat(this.parts), text = this.kind === 1;
      this.parts = []; this.kind = 0;
      if (text) this.onText(all.toString('utf8')); else this.onBytes(all);
    }
  }
}
