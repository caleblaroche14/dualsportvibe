import { clock, loadOwn, SHORT, type Board } from '../race/board';
import { daily, timeLeft, type Daily } from '../race/daily';
import { planHill } from '../world/hillclimb';

const LAND: Record<string, string> = { pine: 'Pine forest', autumn: 'Autumn woods', alpine: 'Alpine', desert: 'Desert', meadow: 'Meadow' };
export interface Sheet { course: string; name: string; what: string; facts: (metric: boolean) => [string, string][]; /** Heights from start to finish (m), and where the checkpoints are (0 to 1). */ line?: number[]; long: number; marks: number[] }
let made: Sheet | undefined;
/** Everything the menu says about today's challenge, read off the course itself. */
export function sheet(): Sheet { const d = daily(); return made?.course === d.course ? made : (made = sheetOf(d)); }
export function sheetOf(d: Daily): Sheet {
  if (d.kind === 'race') return { course: d.course, name: 'Summit Drop', what: 'Downhill race', long: 2100, marks: [], facts: (m) => [['Length', m ? '2.1 km' : '1.3 mi'], ['Jumps', 'Tables and gaps'], ['Ground', 'Dirt']] };
  const p = planHill(d.seed), end = p.long + 18, line = Array.from({ length: 141 }, (_, i) => p.climb((i / 140) * end)), turn = (u: number) => (d.down ? 1 - u / end : u / end);
  if (d.down) line.reverse();
  return { course: d.course, name: p.name, what: d.down ? 'Downhill run' : 'Hillclimb', line, long: end, marks: p.benches.map(([, b]) => turn(b - 2.5)).filter((x) => x > 0.03 && x < 0.97).sort((a, b) => a - b),
    facts: (m) => [[d.down ? 'Drop' : 'Climb', m ? `${p.rise.toFixed(0)} m` : `${(p.rise * 3.281).toLocaleString('en-US', { maximumFractionDigits: 0 })} ft`], ['Length', m ? `${(end / 1000).toFixed(1)} km` : `${(end / 1609).toFixed(1)} mi`], ['Steepest', `${Math.round(Math.max(...p.pieces.map((q) => Math.abs(q[1]))) * 100)}%`], ['Country', LAND[p.theme.name] ?? p.theme.name]] };
}

/** The hill side on, at its true steepness. */
export function profile(s: Sheet) {
  if (!s.line) return '';
  const W = 600, low = Math.min(...s.line), k = W / s.long, H = Math.max(...s.line.map((h) => h - low)) * k, y = (h: number) => (H - (h - low) * k + 26).toFixed(1), pts = s.line.map((h, i) => `${((i / (s.line!.length - 1)) * W).toFixed(1)},${y(h)}`);
  const at = (u: number) => s.line![Math.round(u * (s.line!.length - 1))], base = H + 40;
  return `<svg class="profile" preserveAspectRatio="xMinYMid" viewBox="-6 0 612 ${base.toFixed(0)}" role="img" aria-label="Side view of the hill, start on the left"><polygon points="0,${base} ${pts.join(' ')} ${W},${base}"/><polyline points="${pts.join(' ')}"/>${s.marks.map((u) => `<path d="M${(u * W).toFixed(1)} ${y(at(u))}v-15h9l-3 4 3 4h-9"/>`).join('')}<circle cx="0" cy="${y(s.line[0])}" r="5"/><circle cx="${W}" cy="${y(s.line[s.line.length - 1])}" r="5"/></svg>`;
}

/** Fills in the daily challenge page. `board` is the shared one when riding together. */
export function dailyPage(el: HTMLElement, metric: boolean, me: string, shared?: Board) {
  const s = sheet(), b = shared?.course === s.course ? shared : loadOwn(s.course), $ = (q: string) => el.querySelector<HTMLElement>(q)!;
  $('.day').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); $('.what').textContent = s.what; $('.title').textContent = s.name;
  $('.facts').innerHTML = s.facts(metric).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  const side = $('.side'); if (side.dataset.of !== s.course) { side.dataset.of = s.course; side.innerHTML = profile(s); }
  $('.left').textContent = `Next one in ${timeLeft()}`;
  $('.board h3').textContent = shared ? "Today's times, everyone" : "Today's times on this computer";
  const at = b.top.findIndex((r) => r.name === me), rows = b.top.slice(0, 5).map((r, i) => [i, r] as const); if (at >= 5) rows.push([at, b.top[at]]);
  $('.board ol').replaceChildren(...(rows.length ? rows.map(([i, r]) => { const li = document.createElement('li'); li.className = i === at ? 'me' : ''; for (const t of [`${i + 1}`, r.name, SHORT[r.bike], clock(r.time)]) { const c = document.createElement('span'); c.textContent = t; li.append(c); } return li; }) : [Object.assign(document.createElement('li'), { className: 'none', textContent: 'No times yet. Set the first one.' })]));
}
