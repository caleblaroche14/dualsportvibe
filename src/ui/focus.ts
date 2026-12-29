/** Moving round a menu with arrow keys or a controller: whatever is nearest in the direction pressed. */
export type Move = 'up' | 'down' | 'left' | 'right';
const CAN = 'button, input, select, a[href], canvas[tabindex], .stepper';
export const spots = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(CAN)].filter((e) => e.tabIndex >= 0 && !(e as HTMLButtonElement).disabled && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden');
/** The row of a slider or stepper is worked with left and right. */
function turn(e: HTMLElement, by: number) {
  if (e.matches('.stepper')) { e.querySelector<HTMLElement>(`[data-by="${by}"]`)!.click(); return true; }
  if (e instanceof HTMLInputElement && e.type === 'range') { const s = Number(e.step) || 1, wide = Math.max(1, Math.round((+e.max - +e.min) / s / 20)); e.value = `${+e.value + by * s * wide}`; e.dispatchEvent(new Event('input', { bubbles: true })); return true; }
  return false;
}
/** Returns false if there was nothing that way. */
export function step(root: HTMLElement, m: Move): boolean {
  const on = document.activeElement as HTMLElement | null, all = spots(root);
  if (!on || !all.includes(on)) { all[0]?.focus(); return !!all.length; }
  const side = m === 'left' || m === 'right', sign = m === 'right' || m === 'down' ? 1 : -1;
  if (side && turn(on, sign)) return true;
  const a = on.getBoundingClientRect(); let best: HTMLElement | undefined, least = Infinity;
  for (const e of all) {
    if (e === on) continue;
    const b = e.getBoundingClientRect(), go = side ? (sign > 0 ? b.left - a.right : a.left - b.right) : sign > 0 ? b.top - a.bottom : a.top - b.bottom;
    if (go < -4) continue;
    const off = side ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right), skew = side ? Math.abs(b.top - a.top) : Math.abs(b.left - a.left);
    if (side && off > 0) continue;
    const far = go + off * 3 + skew * 0.05; if (far < least) { least = far; best = e; }
  }
  if (!best) return false;
  best.focus({ preventScroll: true }); best.scrollIntoView({ block: 'nearest' }); return true;
}
