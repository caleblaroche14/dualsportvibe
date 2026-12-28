/** The ways of riding, in the order H goes through them. */
export const MODES = { v1: 'V1 raw', v2: 'V2 easy', v3: 'V3 mix' } as const;
export type Mode = keyof typeof MODES;
export const savedMode = (): Mode => { const m = localStorage.getItem('mode'); return m && m in MODES ? (m as Mode) : 'v3'; };
export const nextMode = (m: Mode): Mode => { const l = Object.keys(MODES) as Mode[]; return l[(l.indexOf(m) + 1) % l.length]; };
/** V3 and first person became the defaults: switch over anyone with older choices saved, once. */
export function adoptDefaults() {
  if (localStorage.getItem('defaults') === 'v3') return;
  localStorage.setItem('defaults', 'v3'); localStorage.removeItem('mode'); localStorage.removeItem('camera');
}
