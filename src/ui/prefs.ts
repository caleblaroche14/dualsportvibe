import { DETAIL_RANGE, from, GFX, SIGHT, VIEW_RANGE, type Dials } from '../graphics/settings';
import { pickWeather, pickWind, SKIES, WEATHER, WINDS, type Blow, type Choice } from '../graphics/weather';
import { HEAR, type Listening } from '../audio/space';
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

/** A setting with a few named choices, stepped through with arrows. Returns a function that shows the current one again. */
export function stepper<T extends string | number | boolean>(el: HTMLElement, id: string, label: string, note: string, list: [T, string][], get: () => T, set: (v: T) => void) {
  const at = () => Math.max(0, list.findIndex(([v]) => v === get())), row = document.createElement('div'); row.className = 'pickrow';
  row.innerHTML = `<span id="${id}-label">${label}</span><div class="stepper" id="${id}" tabindex="0" role="slider" aria-labelledby="${id}-label" aria-describedby="${id}-note" aria-valuemin="1" aria-valuemax="${list.length}"><button type="button" tabindex="-1" data-by="-1" aria-label="Previous">‹</button><output></output><button type="button" tabindex="-1" data-by="1" aria-label="Next">›</button></div><p id="${id}-note">${note}</p>`;
  const box = row.querySelector<HTMLElement>('.stepper')!, show = () => { box.querySelector('output')!.textContent = list[at()][1]; box.setAttribute('aria-valuenow', `${at() + 1}`); box.setAttribute('aria-valuetext', list[at()][1]); };
  row.querySelectorAll<HTMLElement>('[data-by]').forEach((b) => (b.onclick = () => { set(list[(at() + +b.dataset.by! + list.length) % list.length][0]); show(); }));
  el.append(row); show(); return show;
}

/** What you listen on, which decides how sounds are placed around you. */
export const soundPanel = (el: HTMLElement, changed: (on: Listening) => void) =>
  stepper<Listening>(el, 'pref-sound', 'Listening on', 'Headphones: sounds come from all around you, including behind, above and below. Speakers: left and right only, and duller when behind you.', [['headphones', 'Headphones'], ['speakers', 'Speakers']], () => HEAR.on, changed);
/** The sky, in every look but V1. */
export function weatherPanel(el: HTMLElement) {
  const sky = stepper<Choice>(el, 'pref-weather', 'Weather', 'Not in Graphics V1. Only changes how it looks and sounds: wet ground grips the same as dry.', [['auto', 'Changes by itself'], ...(Object.entries(SKIES) as [Choice, string][])], () => WEATHER.choice, pickWeather);
  const wind = stepper<Blow>(el, 'pref-wind', 'Wind', 'Sways trees and grass, and carries rain, dust and clouds. It never pushes the bike.', [['auto', 'Follows the weather'], ...(Object.entries(WINDS).map(([k, v]) => [k, v[0]]) as [Blow, string][])], () => WEATHER.blow, pickWind);
  return () => { sky(); wind(); };
}

export const TRAFFIC = { level: 0.4 };
/** How many cars there are. */
export function trafficPanel(el: HTMLElement, changed: () => void) {
  const saved = localStorage.getItem('traffic'), v = Number(saved); if (saved !== null && v >= 0 && v <= 1) TRAFFIC.level = v;
  el.innerHTML = '<label for="pref-traffic">Traffic</label><input id="pref-traffic" type="range" min="0" max="1" step="0.1" aria-describedby="note-traffic"><output for="pref-traffic"></output><p id="note-traffic">Cars on the endless road and the mountain\'s paved road. They keep right. Hitting one hurts.</p>';
  const input = el.querySelector('input')!, show = () => {
    const l = TRAFFIC.level, text = !l ? 'Off' : l < 0.35 ? 'Light' : l < 0.75 ? 'Normal' : 'Busy';
    input.value = `${l}`; input.setAttribute('aria-valuetext', text); el.querySelector('output')!.textContent = text;
  };
  input.oninput = () => { TRAFFIC.level = +input.value; localStorage.setItem('traffic', input.value); show(); changed(); };
  show();
}

/** How far things are drawn, whichever look is on. */
export function sightPanel(el: HTMLElement, changed: () => void) {
  const list = [['view', 'View distance', VIEW_RANGE, 500, 'How far off the land fades into the sky. Shorter is faster. The demo track is small, so it only shows a difference on the mountain and real roads.'], ['detail', 'Detail distance', DETAIL_RANGE, 0.1, 'How far out full trees, grass, fences and fine ground are drawn. Past 150% needs a strong graphics card.']] as const;
  el.innerHTML = list.map(([k, label, [a, b], step, note]) => `<label for="sight-${k}">${label}</label><input id="sight-${k}" type="range" min="${a}" max="${b}" step="${step}" aria-describedby="sight-${k}-note"><output for="sight-${k}"></output><p id="sight-${k}-note">${note}</p>`).join('');
  let wait = 0;
  const show = () => { for (const [k] of list) { const input = el.querySelector<HTMLInputElement>(`#sight-${k}`)!, text = k === 'view' ? `${(SIGHT.view / 1000).toFixed(1)} km` : `${Math.round(SIGHT.detail * 100)}%`; input.value = `${SIGHT[k]}`; input.setAttribute('aria-valuetext', text); el.querySelector(`output[for=sight-${k}]`)!.textContent = text; } };
  for (const [k] of list) el.querySelector<HTMLInputElement>(`#sight-${k}`)!.oninput = (e) => { SIGHT[k] = +(e.target as HTMLInputElement).value; show(); clearTimeout(wait); wait = window.setTimeout(changed, 220); };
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
/** Sliders for Graphics V2 and V3. Returns a function that shows the current values again. */
export function graphicsPanel(el: HTMLElement, changed: () => void) {
  el.innerHTML = DIALS.map((d) => `<label for="gfx-${d.key}">${d.label}</label><input id="gfx-${d.key}" type="range" min="0" max="1" step="0.05"${d.note ? ` aria-describedby="gfx-${d.key}-note"` : ''}><output for="gfx-${d.key}"></output>${d.note ? `<p id="gfx-${d.key}-note">${d.note}</p>` : ''}`).join('');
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
