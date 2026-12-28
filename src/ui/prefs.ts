import { LENS } from '../render/cameras';
import { HELP, NO_HELP, type Help } from '../physics/rider';

/** The player's riding preferences: sliders in the menu, kept in this browser. */
const KEY = 'riding', FOV = 'fov', FOV_RANGE = 35;
const SLIDERS: { key: keyof Help; label: string; note: string; min: number; max: number }[] = [
  { key: 'balance', label: 'Balance help', note: 'Off: nothing catches the bike but you. Up: the rider leans their body to keep it up, as if you were working the lean keys, with more strength the higher you go. It never touches the bars, gas or brakes.', min: 0, max: 1 },
  { key: 'torque', label: 'Torque control', note: 'Off: full throttle is full throttle, wheelies, wheelspin and all. Full: glued down, with no wheelies and no wheelspin, but much slower off the line.', min: 0, max: 1 },
  { key: 'sensitivity', label: 'Steering sensitivity', note: 'How hard a key or the stick pushes the bars.', min: 0.3, max: 2.5 },
  { key: 'speed', label: 'Extra push at speed', note: 'Off: the same push at every speed. Up: pushes harder the faster you go, so the bike tips in quicker.', min: 0, max: 1 },
];

export function loadPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    for (const { key, min, max } of SLIDERS) if (Number.isFinite(saved?.[key])) HELP[key] = Math.min(max, Math.max(min, saved[key]));
    const wider = Number(localStorage.getItem(FOV) ?? 0);
    if (Number.isFinite(wider)) LENS.wider = Math.min(FOV_RANGE, Math.max(-FOV_RANGE, wider));
  } catch { /* unreadable: keep the defaults */ }
}

/** Riding sliders, all or just some. Returns a function that shows the current values again. */
export function prefsPanel(el: HTMLElement, only?: (keyof Help)[]) {
  const list = SLIDERS.filter((s) => !only || only.includes(s.key)), id = (k: string) => `${el.id}-${k}`;
  el.innerHTML = list.map((s) => `<label for="${id(s.key)}">${s.label}</label><input id="${id(s.key)}" type="range" min="${s.min}" max="${s.max}" step="0.05" aria-describedby="${id(s.key)}-note"><output for="${id(s.key)}"></output><p id="${id(s.key)}-note">${s.note}</p>`).join('')
    + (only ? '' : '<button type="button">Reset to raw physics</button>');
  const show = () => list.forEach(({ key }) => {
    const input = el.querySelector<HTMLInputElement>(`#${id(key)}`)!, text = HELP[key] ? `${Math.round(HELP[key] * 100)}%` : 'Off';
    input.value = `${HELP[key]}`;
    input.setAttribute('aria-valuetext', text);
    el.querySelector(`output[for=${id(key)}]`)!.textContent = text;
  });
  const save = () => { localStorage.setItem(KEY, JSON.stringify(HELP)); show(); };
  for (const { key } of list) el.querySelector<HTMLInputElement>(`#${id(key)}`)!.oninput = (e) => { HELP[key] = +(e.target as HTMLInputElement).value; save(); };
  const reset = el.querySelector('button');
  if (reset) reset.onclick = () => { Object.assign(HELP, NO_HELP); save(); };
  show();
  return show;
}

/** The field of view slider, for both ways of riding. */
export function lensPanel(el: HTMLElement) {
  el.innerHTML = `<label for="pref-fov">Field of view</label><input id="pref-fov" type="range" min="${-FOV_RANGE}" max="${FOV_RANGE}" step="1" aria-describedby="note-fov"><output for="pref-fov"></output><p id="note-fov">Left: zoomed in. Right: wider, which also feels faster. Works on every camera view.</p>`;
  const input = el.querySelector('input')!, show = () => {
    const text = LENS.wider ? `${LENS.wider > 0 ? '+' : ''}${LENS.wider}°` : 'Normal';
    input.value = `${LENS.wider}`; input.setAttribute('aria-valuetext', text); el.querySelector('output')!.textContent = text;
  };
  input.oninput = () => { LENS.wider = +input.value; localStorage.setItem(FOV, input.value); show(); };
  show();
}
