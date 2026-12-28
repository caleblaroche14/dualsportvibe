import { PHONE } from '../phone';
import type { Ragdoll } from '../physics/ragdoll';
import { LEVELS, partName, type Region } from '../physics/injuries';

/** Body seen from behind, so the rider's left is on the left. */
const FIGURE: [Region, string][] = [
  ['head', '<circle cx="80" cy="24" r="17"/>'],
  ['neck', '<rect x="74" y="42" width="12" height="11" rx="3"/>'],
  ['chest', '<path d="M56 56h48l-3 52H59z"/>'],
  ['back', '<rect x="75" y="58" width="10" height="56" rx="4"/>'],
  ['pelvis', '<path d="M59 111h13v6h16v-6h13l4 27H55z"/>'],
  ...(['L', 'R'] as const).flatMap((s): [Region, string][] => {
    const x = (v: number) => (s === 'L' ? 80 - v : 80 + v), line = (a: number, b: number, c: number, d: number, w: number) => `<line x1="${x(a)}" y1="${b}" x2="${x(c)}" y2="${d}" stroke-width="${w}"/>`;
    const dot = (a: number, b: number, r: number) => `<circle cx="${x(a)}" cy="${b}" r="${r}"/>`;
    return [
      [`shoulder${s}`, dot(32, 63, 9)], [`arm${s}`, line(36, 78, 42, 104, 11) + line(43, 112, 48, 134, 9)], [`hand${s}`, dot(50, 147, 7)],
      [`thigh${s}`, line(15, 149, 17, 182, 17)], [`knee${s}`, dot(18, 200, 9)], [`shin${s}`, line(18, 216, 19, 248, 12)], [`foot${s}`, line(20, 263, 26, 267, 11)],
    ];
  }),
];

export class InjuryPanel {
  private el = document.getElementById('crash')!;
  private drawn = -1;
  private doll?: Ragdoll;

  constructor() {
    this.el.innerHTML = `<strong></strong><p class="verdict"></p>
      <div class="hurt"><svg viewBox="22 0 116 278" role="img" aria-label="Injury diagram, seen from behind">${FIGURE.map(([r, s]) => `<g data-r="${r}">${s}</g>`).join('')}</svg><ul></ul></div>
      <p class="facts"></p><p>${PHONE ? 'Tap Back to road to get up' : 'Press <kbd>R</kbd> to get back on the road'}</p>`;
  }

  update(reason: string, doll: Ragdoll | undefined, metric: boolean) {
    this.el.hidden = !reason;
    if (!reason || !doll) { this.doll = undefined; return; }
    const log = doll.log, $ = (q: string) => this.el.querySelector(q)!, list = log.injuries;
    const dist = metric ? `${log.slide.toFixed(0)} m` : `${(log.slide * 3.281).toFixed(0)} ft`;
    $('.facts').textContent = `Crashed at ${(log.speed * (metric ? 3.6 : 2.237)).toFixed(0)} ${metric ? 'km/h' : 'mph'}. Slid ${dist}. Hardest knock to the head ${log.peakG.toFixed(0)}\u00a0g.`;
    // Hold the verdict until the tumble is over.
    $('.verdict').textContent = log.done || doll.time > 9 ? log.verdict : 'Still tumbling';
    if (this.doll === doll && this.drawn === log.version) return;
    this.doll = doll; this.drawn = log.version;
    $('strong').textContent = reason;
    const levels = log.levels();
    for (const g of this.el.querySelectorAll<SVGGElement>('[data-r]')) g.setAttribute('class', `l${levels.get(g.dataset.r as Region) ?? 0}`);
    const rows = list.filter((i) => !i.rash).map((i) => ({ level: i.level, name: i.name }));
    for (const level of [2, 1]) {
      const r = list.filter((i) => i.rash && i.level === level).map((i) => partName(i.region));
      if (r.length) rows.push({ level, name: `${level > 1 ? 'Deep road rash' : 'Road rash'}: ${r.length > 4 ? `${r.slice(0, 3).join(', ')} and ${r.length - 3} more` : r.join(', ')}` });
    }
    rows.sort((a, b) => b.level - a.level);
    const shown = rows.length > 9 ? rows.slice(0, 8) : rows;
    $('ul').replaceChildren(...shown.map((i) => {
      const li = document.createElement('li'), b = document.createElement('b');
      li.className = `l${i.level}`; b.textContent = LEVELS[i.level]; li.append(i.name, b);
      return li;
    }));
    if (shown.length < rows.length) { const li = document.createElement('li'); li.textContent = `and ${rows.length - shown.length} smaller injuries`; $('ul').append(li); }
    if (!rows.length) { const li = document.createElement('li'); li.textContent = 'Nothing broken'; $('ul').append(li); }
  }
}
