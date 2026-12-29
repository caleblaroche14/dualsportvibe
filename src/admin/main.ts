import { clock, SHORT, type Board } from '../race/board';
import type { Challenge, Daily } from '../race/challenge';
import { profile, sheetOf } from '../ui/daily';

interface Day { day: string; picked: boolean; challenge: Challenge; daily: Daily }
interface Report { up: number; memory: number; week: Day[]; usual: Challenge; collide: boolean; most: number; welcome: string; bans: { i: number; name: string; at: number }[]; board: Board; drop?: Board; people: { id: number; name: string; since: number; place: string }[] }

const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q)!, val = (q: string) => $<HTMLInputElement | HTMLSelectElement>(q);
const make = (tag: string, text = '') => { const e = document.createElement(tag); e.textContent = text; return e; };
const button = (text: string, f: () => void) => { const b = make('button', text) as HTMLButtonElement; b.type = 'button'; b.onclick = f; return b; };
const age = (s: number) => (s < 60 ? 'under a minute' : s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h ${Math.floor(s / 60) % 60} min` : `${Math.floor(s / 86400)} days`);
const nameOf = (day: string, i: number) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }));

// The key can come after # in the link npm run admin opens. It never goes to the server that way, and is taken out of the address bar.
const given = new URLSearchParams(location.hash.slice(1)).get('key'); if (given) { sessionStorage.setItem('admin', given); history.replaceState(null, '', location.pathname); }
let ws: WebSocket | undefined, now: Report | undefined, at = 0, quiet = 0, refused = false;
/** Only redraw what changed, so nothing moves under the pointer. */
const drawn: Record<string, string> = {}; const fresh = (k: string, v: unknown) => { const s = JSON.stringify(v); if (drawn[k] === s) return false; drawn[k] = s; return true; };
const tell = (m: object) => { if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'do', ...m })); else say('Not connected'); };
function say(s: string) { const e = $('#said'); e.textContent = s; e.classList.add('on'); clearTimeout(quiet); quiet = window.setTimeout(() => e.classList.remove('on'), 3500); }

function door(why = '') { $('#door').hidden = false; $('#desk').hidden = true; $('#state').textContent = ''; $('#why').textContent = why; $('#key').focus(); }
function dial(key: string) {
  refused = false; const s = (ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws`)); $('#state').textContent = 'Connecting';
  s.onopen = () => s.send(JSON.stringify({ t: 'admin', key }));
  s.onmessage = (e) => {
    const m = JSON.parse(e.data as string);
    if (m.t === 'no') { refused = true; sessionStorage.removeItem('admin'); door(String(m.why)); } else if (m.t === 'said') say(String(m.text));
    else if (m.t === 'report') { sessionStorage.setItem('admin', key); now = m; $('#door').hidden = true; $('#desk').hidden = false; show(m); }
  };
  s.onclose = () => { if (refused) return; $('#state').textContent = 'Lost the server, trying again'; setTimeout(() => dial(key), 2000); };
}

function show(r: Report) {
  $('#state').textContent = `${r.people.length} online, running for ${age(r.up)}, ${r.memory} MB of memory`;
  if (fresh('people', r.people.map((p) => [p.id, p.place, age((Date.now() - p.since) / 1000)]))) {
    $('#people').hidden = !r.people.length; $('#nobody').hidden = !!r.people.length;
    $('#people tbody').replaceChildren(...r.people.map((p) => { const tr = make('tr'), act = make('td'); act.append(button('Remove', () => tell({ do: 'kick', id: p.id })), button('Ban', () => { if (confirm(`Ban ${p.name}? This blocks their internet address, so anyone sharing it is blocked too.`)) tell({ do: 'ban', id: p.id }); })); tr.append(make('td', p.name), make('td', p.place), make('td', age((Date.now() - p.since) / 1000)), act); return tr; }));
  }
  if (fresh('week', [r.week, at])) {
    $('#week').replaceChildren(...r.week.map((d, i) => { const b = button('', () => { at = i; fill(); show(now!); }), s = sheetOf(d.daily); b.setAttribute('aria-pressed', `${i === at}`); b.append(make('b', nameOf(d.day, i)), make('span', `${s.name}, ${s.what.toLowerCase()}`)); return b; }));
    if (fresh('day', r.week[at])) fill();
  }
  if (fresh('usual', r.usual)) val('#usual-way').value = r.usual.kind === 'race' ? 'race' : r.usual.way;
  if (fresh('boards', [r.board, r.drop])) $('#boards').replaceChildren(...[r.board, r.drop].filter((b) => !!b).flatMap((b, i) => [make('h3', i || b.course === 'summit-drop-1' ? 'Summit Drop' : 'Daily challenge'), times(b)]));
  if (fresh('rules', [r.collide, r.most, r.welcome])) { val('#most').value = `${r.most}`; $<HTMLInputElement>('#collide').checked = r.collide; val('#welcome').value = r.welcome; }
  if (fresh('bans', r.bans)) $('#bans').replaceChildren(...(r.bans.length ? r.bans.map((b) => { const li = make('li', `${b.name}, ${new Date(b.at).toLocaleDateString()}`); li.append(button('Let back in', () => tell({ do: 'unban', i: b.i }))); return li; }) : [Object.assign(make('li', 'Nobody'), { className: 'none' })]));
}
function times(b: Board) {
  if (!b.top.length) return Object.assign(make('p', 'No times yet.'), { className: 'none' });
  const t = make('table'), body = make('tbody'); t.append(body);
  body.append(...b.top.map((r, i) => { const tr = make('tr'), act = make('td'); act.append(button('Remove', () => { if (confirm(`Remove ${r.name}'s ${clock(r.time)}?`)) tell({ do: 'unscore', course: b.course, name: r.name }); })); tr.append(make('td', `${i + 1}`), make('td', r.name), make('td', SHORT[r.bike]), make('td', clock(r.time)), act); return tr; })); return t;
}
/** The form, as the chosen day has it. */
function fill() { const d = now!.week[at], c = d.challenge; val('#kind').value = !d.picked ? 'usual' : c.kind === 'race' ? 'race' : c.seed ? 'seed' : 'usual'; if (c.kind === 'hill') val('#way').value = c.way; if (d.daily.kind === 'hill') val('#seed').value = `${d.daily.seed}`; rows(); }
/** What's on the form, as a day's challenge. Undefined while the hill's number isn't one. */
function chosen(): Daily | undefined {
  const d = now!.week[at], kind = val('#kind').value, seed = Number(val('#seed').value), way = val('#way').value; if (kind === 'race') return { day: d.day, kind: 'race', course: 'summit-drop-1' };
  if (kind === 'usual') return d.picked ? undefined : d.daily; if (kind === 'new' || !Number.isInteger(seed) || seed < 1 || seed >= 1e7) return undefined;
  const down = way === 'down' || (way === 'either' && Math.round(Date.parse(`${d.day}T00:00:00Z`) / 864e5) % 2 === 0); return { day: d.day, kind: 'hill', seed, down, course: `daily-${d.day}-${seed}-${down}` };
}
function rows() {
  const k = val('#kind').value; $('#way-row').hidden = k === 'usual' || k === 'race'; $('#seed-row').hidden = k !== 'seed';
  const d = chosen(), box = $('#hill'); box.replaceChildren(); if (!d) { box.append(make('p', k === 'new' ? 'A hill is picked when you set it. Set it again for another.' : k === 'usual' ? 'Goes back to what every other day has.' : 'Type a hill number from 1 to 9,999,999.')); return; }
  const s = sheetOf(d), art = make('div'); art.innerHTML = profile(s); box.append(make('h3', s.name), make('p', [s.what, ...s.facts(false).map(([a, b]) => `${a.toLowerCase()} ${b}`)].join(', ')), art);
}

const on = (q: string, f: () => void) => { $<HTMLFormElement>(q).onsubmit = (e) => { e.preventDefault(); f(); }; };
on('#door', () => dial(val('#key').value.trim()));
on('#say', () => { const i = val('#say input'); tell({ do: 'say', text: i.value }); i.value = ''; });
on('#pick', () => {
  const k = val('#kind').value, day = now!.week[at].day, way = val('#way').value; if (k === 'seed' && !chosen()) return say('Type a hill number first');
  if (at === 0 && now!.board.top.length && !confirm("Change today's challenge? The times already set on it won't count for the new one.")) return;
  delete drawn.day; tell({ do: 'day', day, fresh: k === 'new', challenge: k === 'usual' ? null : k === 'race' ? { kind: 'race' } : k === 'new' ? { kind: 'hill', way } : { kind: 'hill', way, seed: Number(val('#seed').value) } });
});
on('#usual', () => { const w = val('#usual-way').value; tell({ do: 'usual', challenge: w === 'race' ? { kind: 'race' } : { kind: 'hill', way: w } }); });
on('#rules', () => tell({ do: 'rules', most: Number(val('#most').value), collide: $<HTMLInputElement>('#collide').checked, welcome: val('#welcome').value }));
for (const q of ['#kind', '#way', '#seed']) val(q).oninput = rows;
const kept = sessionStorage.getItem('admin'); if (kept) dial(kept); else door();
