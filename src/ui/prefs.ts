import { from, GFX, type Dials } from '../graphics/settings';
import { pickWeather, SKIES, WEATHER, type Choice } from '../graphics/weather';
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

const DIALS: { key: keyof Dials | 'all'; label: string; note?: string }[] = [
  { key: 'all', label: 'Overall quality', note: 'Moves every slider below together, from fastest to best looking. If the ride stutters, turn this down first.' },
  { key: 'res', label: 'Sharpness', note: 'Costs the most on big, high resolution screens.' },
  { key: 'shadows', label: 'Shadows', note: 'How sharp they are and how far out they reach.' },
  { key: 'ao', label: 'Contact shading', note: 'Soft dark where things meet, under the bike and in the grass.' },
  { key: 'glow', label: 'Glow', note: 'Bright light spilling over from the sun, chrome and water.' },
  { key: 'ground', label: 'Ground detail' },
  { key: 'water', label: 'Water', note: 'From simple ripples up to foam, depth and mirrored hills.' },
  { key: 'plants', label: 'Trees and grass', note: 'How far detailed trees and grass go.' },
];
/** Sliders for Graphics V2. Returns a function that shows the current values again. */
export function graphicsPanel(el: HTMLElement, changed: () => void) {
  el.innerHTML = `<label for="gfx-weather">Weather</label><select id="gfx-weather" aria-describedby="gfx-weather-note"><option value="auto">Changes by itself</option>${Object.entries(SKIES).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select><output></output><p id="gfx-weather-note">Only changes how it looks and sounds. Wet ground grips the same as dry.</p>` + DIALS.map((d) => `<label for="gfx-${d.key}">${d.label}</label><input id="gfx-${d.key}" type="range" min="0" max="1" step="0.05"${d.note ? ` aria-describedby="gfx-${d.key}-note"` : ''}><output for="gfx-${d.key}"></output>${d.note ? `<p id="gfx-${d.key}-note">${d.note}</p>` : ''}`).join('');
  const sky = el.querySelector('select')!; sky.value = WEATHER.choice; sky.onchange = () => pickWeather(sky.value as Choice);
  let wait = 0;
  const show = () => DIALS.forEach(({ key }) => {
    const v = key === 'all' ? GFX.all : GFX.dials[key], text = v > 0 ? (v === 1 ? 'Max' : `${Math.round(v * 100)}%`) : key === 'ao' || key === 'glow' || key === 'shadows' ? 'Off' : 'Min', input = el.querySelector<HTMLInputElement>(`#gfx-${key}`)!;
    input.value = `${v}`; input.setAttribute('aria-valuetext', text); el.querySelector(`output[for=gfx-${key}]`)!.textContent = text;
  });
  for (const { key } of DIALS) el.querySelector<HTMLInputElement>(`#gfx-${key}`)!.oninput = (e) => {
    const v = +(e.target as HTMLInputElement).value;
    if (key === 'all') { GFX.all = v; GFX.dials = from(v); } else GFX.dials[key] = v;
    show(); clearTimeout(wait); wait = window.setTimeout(changed, 160); // once the slider settles
  };
  show();
  return show;
}
