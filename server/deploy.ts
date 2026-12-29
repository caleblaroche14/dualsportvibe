/** `npm run deploy -- root@1.2.3.4` puts the game on an Ubuntu or Debian server, or updates it. `npm run admin` opens that server's admin page. See "Your own server" in README.md. */
import { spawn, spawnSync, type StdioOptions } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const quit = (s: string): never => { console.error(`\n${s}`); process.exit(1); };
const top = fileURLToPath(new URL('..', import.meta.url)), notes = join(top, 'server/data/server.json');
const { values: a, positionals: [job, given] } = parseArgs({ allowPositionals: true, options: { domain: { type: 'string' } } });
let kept: { host?: string; domain?: string } = {}; try { kept = JSON.parse(readFileSync(notes, 'utf8')); } catch { /* the first time */ }
const host: string = given ?? kept.host ?? quit(`Which server? For example: npm run ${job} -- root@203.0.113.7`), domain = a.domain ?? (given && given !== kept.host ? undefined : kept.domain);
if (!/^([a-z_][\w-]*@)?[A-Za-z0-9][\w.-]*$/.test(host)) quit('The server should look like root@203.0.113.7');
if (domain && !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain)) quit('--domain should look like ride.example.com');

// One connection for everything, so a password is only asked for once.
const line = ['-o', 'ControlMaster=auto', '-o', `ControlPath=${join(homedir(), '.ssh', 'ds-%C')}`, '-o', 'ControlPersist=120', '-o', 'ConnectTimeout=15'];
const run = (args: string[], o: { input?: Buffer; stdio?: StdioOptions } = {}) => spawnSync('ssh', [...line, ...args], { stdio: 'inherit', maxBuffer: 1 << 28, ...o });

if (job === 'admin') {
  const got = run([host, 'cat /var/lib/dualsport/admin.key'], { stdio: ['inherit', 'pipe', 'inherit'] }), key = got.stdout?.toString().trim();
  if (got.status || !key) quit('Could not read the admin key. Has the game been put on that server with npm run deploy?');
  // Through ssh, so the key is safe even where the server has no https.
  const port = 18080, tunnel = spawn('ssh', ['-N', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=15', '-o', `ControlPath=none`, '-L', `127.0.0.1:${port}:127.0.0.1:8080`, host], { stdio: 'inherit' });
  tunnel.on('exit', () => quit('The connection to the server closed.'));
  const url = `http://localhost:${port}/admin#key=${key}`; let up = false;
  for (let n = 0; n < 60 && !up; n++) { await new Promise((r) => setTimeout(r, 500)); up = await fetch(`http://127.0.0.1:${port}/ping`).then((r) => r.ok, () => false); }
  if (!up) { tunnel.removeAllListeners('exit'); tunnel.kill(); quit('The game is not answering on that server.'); }
  console.log(`\nAdmin page:\n  ${url}\n\nKeep this window open while you use it. Ctrl+C closes it.`);
  if (process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore' });
} else {
  console.log(`Sending the game to ${host}`);
  const files = ['dist', 'package.json', 'server/admin.ts', 'server/host.ts', 'server/races.ts', 'server/ride.ts', 'server/socket.ts', 'server/setup.sh', 'src/net/rooms.ts', 'src/race/board.ts', 'src/race/challenge.ts'];
  const pack = spawnSync('tar', ['-czf', '-', '--exclude', '.DS_Store', ...files], { cwd: top, maxBuffer: 1 << 29, env: { ...process.env, COPYFILE_DISABLE: '1' } }); if (pack.status !== 0) quit(`Could not pack the game: ${pack.stderr}`);
  if (run([host, 'rm -rf ~/.dualsport-new && mkdir -m 700 ~/.dualsport-new && tar -xzf - -C ~/.dualsport-new'], { input: pack.stdout, stdio: ['pipe', 'inherit', 'inherit'] }).status !== 0) quit(`Could not reach ${host}. Check that this works first: ssh ${host}`);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone, safe = /^[\w/+-]+$/.test(zone) ? zone : 'UTC'; // the daily challenge changes at your midnight
  if (run(['-t', host, `sh ~/.dualsport-new/server/setup.sh ${safe} ${domain ?? ''}`]).status !== 0) quit('The setup did not finish. What went wrong is just above. It is safe to run again.');
  mkdirSync(join(top, 'server/data'), { recursive: true }); writeFileSync(notes, JSON.stringify({ host, domain }));
  const url = domain ? `https://${domain}` : `http://${/^hostname (.+)$/m.exec(spawnSync('ssh', ['-G', host], { encoding: 'utf8' }).stdout)?.[1] ?? host.split('@').pop()}`; let ok = false;
  for (let n = 0; n < 15 && !ok; n++) { ok = await fetch(`${url}/about`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json(), () => null).then((m) => m?.game === 'dual sport', () => false); if (!ok) await new Promise((r) => setTimeout(r, 2000)); }
  console.log(ok ? `\nIt's up. Send this to friends:\n  ${url}\n\nAdmin page:   npm run admin\nUpdate later: npm run deploy` : `\nThe game is running on the server, but ${url} does not answer from here yet.\nCheck that your provider's firewall lets in ports 80 and 443${domain ? `, and that ${domain} points at the server's address` : ''}.`);
  process.exit(ok ? 0 : 1);
}
