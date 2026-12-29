/** `npm run host`: ride together. With `--open`, an always-on server for anyone. See "Riding together" and "Your own server" in README.md. */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Rules } from './admin.ts';
import { Races, raceDesk } from './races.ts';
import { newCode, rideServer } from './ride.ts';

const quit = (s: string): never => { console.error(s); process.exit(1); };
const { values: a } = parseArgs({ options: { port: { type: 'string', default: '8080' }, pi: { type: 'string' }, address: { type: 'string' }, code: { type: 'string' }, open: { type: 'boolean' }, data: { type: 'string' }, listen: { type: 'string' } } });
const port = Number(a.port), pi = a.pi;
if (!Number.isInteger(port) || port < 1024 || port > 65535) quit('--port needs a number from 1024 to 65535');
if (pi !== undefined && !/^[\w.-]+(@[\w.-]+)?$/.test(pi) || pi?.startsWith('-')) quit('--pi needs a name like pi@raspberrypi.local');
if (a.code !== undefined && !/^[\w-]{6,40}$/.test(a.code)) quit('--code needs 6 to 40 letters or numbers');
const dist = fileURLToPath(new URL('../dist', import.meta.url));
if (!existsSync(`${dist}/index.html`)) quit('Nothing built yet. Use "npm run host", which builds the game first.');

const code = a.code ?? newCode(), hostKey = newCode(16);
// The Pi's real address, even if --pi is a nickname from your ssh settings.
const piHost = pi && (/^hostname (.+)$/m.exec(spawnSync('ssh', ['-G', pi], { encoding: 'utf8' }).stdout ?? '')?.[1] ?? pi.split('@').pop()!);
const lan = Object.values(networkInterfaces()).flat().filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n!.address);
const at = (h: string) => `http://${h}/#ride=${code}`;
const links = () => [...(a.address ? [at(a.address)] : []), ...(piHost ? [at(`${piHost}:${port}`)] : lan.map((h) => at(`${h}:${port}`)))];

const log = (s: string) => console.log(`  ${s}`), data = a.data ? resolve(a.data) : fileURLToPath(new URL('./data', import.meta.url)), races = new Races(join(data, 'races.json'));
/** The admin key is made once and kept beside the times. */
function adminKey() { const f = join(data, 'admin.key'); try { const k = readFileSync(f, 'utf8').trim(); if (k.length >= 16) return k; } catch { /* the first time */ } mkdirSync(data, { recursive: true }); const k = newCode(24); writeFileSync(f, `${k}\n`, { mode: 0o640 }); return k; }
const rules = a.open ? new Rules(data) : undefined, key = rules && adminKey(), lasting = (c: string) => !rules || c === rules.daily().course || c === 'summit-drop-1' || races.board(c).top.length > 0;
const { server, stop } = rideServer({ dist, code, hostKey, links, log, extra: raceDesk(races, log, lasting), ...(rules && { open: { rules, races, adminKey: key!, version: createHash('sha256').update(readFileSync(`${dist}/index.html`)).digest('hex').slice(0, 12) } }) });
server.on('error', (e: NodeJS.ErrnoException) => quit(e.code === 'EADDRINUSE' ? `Port ${port} is busy. Try --port ${port + 1}` : e.message));
// With a Pi in front, only the Pi's tunnel and this laptop can reach the server.
server.listen(port, a.listen ?? (pi ? '127.0.0.1' : '0.0.0.0'), () => {
  if (rules) return console.log(`\nOpen server on port ${port}. Anyone who opens the game here can ride.\n  Game   http://localhost:${port}/\n  Admin  http://localhost:${port}/admin${process.stdout.isTTY ? `#key=${key}` : `   (key in ${join(data, 'admin.key')})`}\n`);
  console.log(`\nYou (the host) open this:\n  http://localhost:${port}/#ride=${code}&host=${hostKey}\n\nFriends open this:\n${links().map((l) => `  ${l}`).join('\n') || '  (no network found)'}\n\nKeep this window open while you ride. Ctrl+C stops it.\n`);
  if (pi) tunnel();
});

let ssh: ReturnType<typeof spawn> | undefined, over = false, wait = 2;
/** A connection from the laptop out to the Pi, which listens for friends and sends them back down it. */
function tunnel() {
  const began = Date.now();
  ssh = spawn('ssh', ['-N', '-T', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=3', '-o', 'IPQoS=lowdelay', '-R', `*:${port}:127.0.0.1:${port}`, pi!], { stdio: 'inherit' });
  ssh.on('error', () => quit('ssh is not installed, and --pi needs it'));
  const look = setInterval(async () => {
    const up = await fetch(`http://${piHost}:${port}/ping`, { signal: AbortSignal.timeout(2500) }).then((r) => r.text()).then((t) => t === 'dual sport', () => false);
    if (up) { clearInterval(look); console.log('  The Pi is passing riders through.'); }
    else if (Date.now() - began > 25000) { clearInterval(look); console.log(`  Connections to ${piHost}:${port} are not getting through yet. If ssh is logged in, run server/pi-setup.sh on the Pi once (README, "Riding together").`); }
  }, 3000);
  ssh.on('exit', () => {
    clearInterval(look); if (over) return;
    wait = Date.now() - began > 60000 ? 2 : Math.min(30, wait * 2);
    console.log(`  Lost the Pi. Trying again in ${wait} s`); setTimeout(() => { if (!over) tunnel(); }, wait * 1000);
  });
}
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { over = true; ssh?.kill(); stop(); process.exit(0); });
