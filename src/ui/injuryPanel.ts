import { PHONE } from '../phone';
import type { Ragdoll } from '../physics/ragdoll';
import { LEVELS, partName, type Region } from '../physics/injuries';

/** Body seen from behind, so the rider's left is on the left. */
const FIGURE: [Region, string][] = [
  ['jaw', '<path d="M66 30h28v6a14 12 0 0 1-28 0z"/>'], ['head', '<path d="M63 24a17 17 0 0 1 34 0v8H63z"/>'], ['neck', '<rect x="74" y="46" width="12" height="9" rx="3"/>'],
  ['belly', '<path d="M62 98h36l-1 14H63z"/>'], ['ribsL', '<path d="M56 58h23v38H61z"/>'], ['ribsR', '<path d="M104 58H81v38h18z"/>'],
  ['back', '<path d="M69 60h22l-5 26H74z"/>'], ['spine', '<rect x="75" y="89" width="10" height="26" rx="4"/>'], ['hipL', '<path d="M62 115h16v18l-6 5H56z"/>'], ['hipR', '<path d="M98 115H82v18l6 5h16z"/>'], ['tail', '<path d="M75 118h10l-5 18z"/>'],
  ...(['L', 'R'] as const).flatMap((s): [Region, string][] => {
    const x = (v: number) => (s === 'L' ? 80 - v : 80 + v), line = (a: number, b: number, c: number, d: number, w: number) => `<line x1="${x(a)}" y1="${b}" x2="${x(c)}" y2="${d}" stroke-width="${w}"/>`;
    const dot = (a: number, b: number, r: number) => `<circle cx="${x(a)}" cy="${b}" r="${r}"/>`;
    return [
      [`shoulder${s}`, dot(32, 63, 9)], [`arm${s}`, line(36, 77, 39, 91, 11)], [`elbow${s}`, dot(42, 104, 6)], [`forearm${s}`, line(44, 115, 47, 130, 9)], [`wrist${s}`, dot(50, 145, 7)],
      [`thigh${s}`, line(15, 150, 17, 182, 17)], [`knee${s}`, dot(18, 200, 9)], [`shin${s}`, line(18, 216, 19, 242, 12)], [`ankle${s}`, dot(20, 256, 6)], [`foot${s}`, line(21, 269, 27, 272, 10)],
    ];
  }),
];

export class InjuryPanel {
  private el = document.getElementById('crash')!;
  /** Black behind the ride screen, so the injuries and the buttons still show. */
  private black = document.getElementById('blackout')!;
  private drawn = -1;
  private doll?: Ragdoll;

  constructor() {
    this.el.innerHTML = `<strong></strong><p class="verdict"></p>
      <div class="hurt"><svg viewBox="22 0 116 278" role="img" aria-label="Injury diagram, seen from behind">${FIGURE.map(([r, s]) => `<g data-r="${r}">${s}</g>`).join('')}</svg><ul></ul></div>
      <p class="facts"></p><p class="next"></p>`;
  }

  update(reason: string, doll: Ragdoll | undefined, metric: boolean) {
    this.el.hidden = !reason;
    this.black.classList.toggle('on', !!reason && !!doll && (doll.log.out || doll.log.dead));
    if (!reason || !doll) { this.doll = undefined; return; }
    const log = doll.log, $ = (q: string) => this.el.querySelector(q)!, list = log.injuries;
    const dist = metric ? `${log.slide.toFixed(0)} m` : `${(log.slide * 3.281).toFixed(0)} ft`;
    $('.facts').textContent = `Crashed at ${(log.speed * (metric ? 3.6 : 2.237)).toFixed(0)} ${metric ? 'km/h' : 'mph'}. Slid ${dist}. Hardest knock to the head ${log.peakG.toFixed(0)}\u00a0g.`;
    // Hold the verdict until the tumble is over.
    $('.verdict').textContent = log.done || log.dead || doll.time > 9 ? log.verdict : log.out ? 'Knocked out' : 'Still tumbling';
    if (this.doll === doll && this.drawn === log.version) return;
    this.doll = doll; this.drawn = log.version;
    $('strong').textContent = reason;
    // What R does here, as its button on the ride screen says.
    const again = document.getElementById('hud-road')!.textContent!.startsWith('Restart');
    $('.next').innerHTML = PHONE ? (again ? 'Tap Restart run to go again' : 'Tap Back to road to get up') : `Press <kbd>R</kbd> to ${again ? 'go again from the start' : 'get back on the road'}, or <kbd>2</kbd> to watch that again`;
    const levels = log.levels();
    for (const g of this.el.querySelectorAll<SVGGElement>('[data-r]')) g.setAttribute('class', `l${levels.get(g.dataset.r as Region) ?? 0}`);
    const rows = list.filter((i) => !i.rash).map((i) => ({ level: i.level, name: i.name, weeks: i.weeks }));
    for (const level of [2, 1]) {
      const r = list.filter((i) => i.rash && i.level === level && !/scrapes$/.test(i.name)).map((i) => partName(i.region));
      if (r.length) rows.push({ level, weeks: Math.max(...list.filter((i) => i.rash && i.level === level).map((i) => i.weeks)), name: `${level > 1 ? 'Deep road rash' : 'Road rash'}: ${r.length > 4 ? `${r.slice(0, 3).join(', ')} and ${r.length - 3} more` : r.join(', ')}` });
    }
    rows.sort((a, b) => b.level - a.level);
    const shown = rows.length > 9 ? rows.slice(0, 8) : rows;
    $('ul').replaceChildren(...shown.map((i) => {
      const li = document.createElement('li'), b = document.createElement('b');
      li.className = `l${i.level}`; b.textContent = i.weeks > 1 ? `${LEVELS[i.level]}, ${i.weeks < 14 ? `${i.weeks} weeks` : i.weeks < 100 ? `${Math.round(i.weeks / 4.3)} months` : 'for good'}` : LEVELS[i.level]; li.append(i.name, b);
      return li;
    }));
    if (shown.length < rows.length) { const li = document.createElement('li'); li.textContent = `and ${rows.length - shown.length} smaller injuries`; $('ul').append(li); }
    if (!rows.length) { const li = document.createElement('li'); li.textContent = 'Nothing broken'; $('ul').append(li); }
  }
}
