import { HOLD, type Said, type Tricks } from './tricks';

/** Whether tricks are scored on screen. */
export const STYLE = { on: true };
export const loadStyle = () => { STYLE.on = globalThis.localStorage?.getItem('tricks') !== '0'; };
const say = (n: number) => Math.round(n).toLocaleString('en-US');

/** The combo as it builds, and what it paid. */
export class TrickHud {
  private el = document.getElementById('tricks')!;
  private drawn = ''; private until = 0;
  said(s: Said, best = 0) {
    this.until = performance.now() + (s.kind === 'lost' ? 1800 : 2200); this.drawn = '';
    this.el.className = s.kind; this.el.querySelector('p')!.textContent = s.kind === 'lost' ? 'Combo lost' : s.best && s.points >= 500 ? 'New best combo' : `Combo landed. Your best is ${say(best)}`; this.el.querySelector('strong')!.textContent = say(s.points); this.bar(0); this.el.hidden = false;
  }
  update(t: Tricks) {
    const live = STYLE.on && t.chain.length > 0;
    if (!live) { if (performance.now() > this.until || !STYLE.on) this.el.hidden = true; return; }
    const last = t.chain.slice(-4), text = `${t.chain.length > 4 ? '… + ' : ''}${last.map((c) => c.name).join(' + ')}`, sum = `${say(t.points)}${t.times > 1 ? ` × ${t.times}` : ''}`, key = `${text}|${sum}`;
    this.until = 0; this.el.hidden = false; this.bar(t.left / HOLD);
    if (key === this.drawn) return; this.drawn = key; this.el.className = ''; this.el.querySelector('p')!.textContent = text; this.el.querySelector('strong')!.textContent = sum;
  }
  hide() { this.el.hidden = true; this.until = 0; }
  private bar(k: number) { this.el.querySelector<HTMLElement>('i')!.style.transform = `scaleX(${Math.max(0, Math.min(1, k)).toFixed(3)})`; }
}
