import { spots } from './focus';
import * as THREE from 'three';
import { BIKE_COLOURS, BIKE_PARTS, bikeColours, bikeParts, GARAGE, plain, RIDER_COLOURS, RIDER_PARTS, riderColours, riderParts, saveGarage } from '../garage/setup';
import { BIKES } from '../physics/specs';

const NAMES: Record<string, string> = {
  exhaust: 'Exhaust', light: 'Headlight', spots: 'Extra lights', guards: 'Handguards', fender: 'Front fender', screen: 'Windscreen', tyres: 'Tires', luggage: 'Luggage', street: 'Street gear', dirt: 'Dirt',
  helmet: 'Helmet', top: 'Top', armour: 'Add-ons', pants: 'Pants', boots: 'Boots', gloves: 'Gloves',
};
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
/** Colours that go together: bodywork, graphics, panels, frame, rims, seat. */
const PAINT: [string, number[]][] = [
  ['Desert', [0xc9a66b, 0x4b3a2a, 0xe9dfc8, 0x2a2622, 0x1c1c1e, 0x5b3a24]], ['Forest', [0x1f5c46, 0xe9e2cf, 0x1f5c46, 0x20242a, 0xb9bcc2, 0x6b4226]], ['Orange', [0xf26a1b, 0x16181d, 0xf4f4f0, 0xf26a1b, 0x17181b, 0x15171c]], ['Blue', [0x1d56c9, 0xf4f4f0, 0x1d56c9, 0x1b1d22, 0x1d56c9, 0x15171c]],
  ['Mint', [0x7fd1b9, 0xf06a7a, 0xf6f4ec, 0x2b2e34, 0xd9dbdf, 0x23252b]], ['Night', [0x17181c, 0xe03a2b, 0x202227, 0x0f1013, 0x17181b, 0x0f1013]], ['White', [0xf2f1ec, 0xc8202b, 0xf2f1ec, 0xc8202b, 0xc9a13a, 0x15171c]], ['Purple', [0x5b2fa8, 0xd8f23a, 0x1a1a20, 0xd8f23a, 0x1a1a20, 0x15171c]],
];
/** Helmet, stripe, lens, top, trim, pants, trim, boots, gloves. */
const KIT: [string, number[]][] = [
  ['Desert', [0xe9dfc8, 0x8a5a34, 0x4a3218, 0xb08a58, 0x3a3026, 0x5a4d3c, 0x2a2622, 0x4a3524, 0x3a2c20]], ['Forest', [0xe9e2cf, 0x1f5c46, 0x20342c, 0x2c4a3c, 0xe9e2cf, 0x3a3f3a, 0x1f5c46, 0x4a3524, 0x2a2622]], ['Orange', [0x1a1b20, 0xf26a1b, 0xd8641a, 0xf26a1b, 0x16181d, 0x16181d, 0xf26a1b, 0xf4f4f0, 0xf26a1b]], ['Blue', [0xf4f4f0, 0x1d56c9, 0x2a62c8, 0x1d56c9, 0xf4f4f0, 0x1a2236, 0x1d56c9, 0xf4f4f0, 0x16181d]],
  ['Mint', [0xf6f4ec, 0x7fd1b9, 0xb25a7a, 0x7fd1b9, 0xf06a7a, 0x2b2e34, 0x7fd1b9, 0xf6f4ec, 0xf06a7a]], ['Night', [0x121317, 0xe03a2b, 0x140c0c, 0x17181c, 0xe03a2b, 0x17181c, 0x2a2c31, 0x121317, 0x121317]], ['High-vis', [0xf4f4f0, 0xd8f23a, 0x20262c, 0xd8f23a, 0x2a2c31, 0x2a2c31, 0xd8f23a, 0x15161a, 0x2a2c31]], ['Purple', [0x5b2fa8, 0xd8f23a, 0x6a3fc0, 0x5b2fa8, 0xd8f23a, 0x1a1a20, 0x5b2fa8, 0xf4f4f0, 0x1a1a20]],
];

/** Where bikes and riders get dressed. The game draws them live beside the panel. */
export class Garage {
  open = false;
  tab: 'bike' | 'rider' = 'bike';
  private el = document.getElementById('garage')!;
  private body: HTMLElement;
  /** The camera goes round the bike: turn it by dragging, closer or further with the wheel. */
  private az = 0.75; private up = 0.16; private far = 3.7; private want = new THREE.Vector3(); private turned = 0;

  constructor(private cb: { bike: () => number; pick: (i: number) => void; changed: () => void; closed: () => void }) {
    this.el.innerHTML = `<header><h1>Garage</h1><button type="button" class="primary" data-do="done">Done</button></header><div class="tabs" role="tablist"><button type="button" role="tab" data-tab="bike">Bike</button><button type="button" role="tab" data-tab="rider">Rider</button></div><div class="shelf"></div>`;
    this.body = this.el.querySelector('.shelf')!;
    this.el.querySelector<HTMLElement>('[data-do=done]')!.onclick = () => this.show(false);
    this.el.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => (b.onclick = () => { this.tab = b.dataset.tab as 'bike' | 'rider'; this.az = this.tab === 'bike' ? 0.75 : 0.55; this.turned = 0; this.fill(); this.cb.changed(); }));
  }
  show(on: boolean) { if (on === this.open) return; this.open = on; this.el.hidden = !on; document.body.classList.toggle('in-garage', on); if (on) { this.turned = 0; this.fill(); this.el.querySelector<HTMLElement>('[data-do=done]')!.focus({ preventScroll: true }); } this.cb.changed(); if (!on) { (document.activeElement as HTMLElement | null)?.blur(); this.cb.closed(); } }
  drag(dx: number, dy: number) { this.az += dx * 0.008; this.up = Math.min(1.2, Math.max(-0.02, this.up + dy * 0.006)); this.turned = 1; }
  zoom(d: number) { this.far = Math.min(7, Math.max(1.3, this.far * Math.exp(d * 0.0012))); }
  /** On a tall screen the camera stands far enough back for grass to hide the bike. */
  get mown() { return this.open && innerWidth <= 760; }
  /** Point the camera at whatever is on show, left of the panel (or above it on a tall screen). */
  aim(c: THREE.PerspectiveCamera, at: THREE.Vector3, yaw: number, ground: (x: number, z: number) => number, dt: number) {
    if (!this.turned) this.az += dt * 0.12;
    const wide = innerWidth > 760, tan = Math.tan((34 * Math.PI) / 360), t = this.want.copy(at); t.y += this.tab === 'bike' ? 0.02 : 0.42;
    const far = this.far * (this.tab === 'rider' ? 1.1 : 1) * Math.max(1, 1.25 / (wide ? c.aspect * 0.62 : c.aspect)), a = -yaw + this.az, d = far * Math.cos(this.up);
    c.fov = 34; c.updateProjectionMatrix(); c.up.set(0, 1, 0); c.position.set(t.x + Math.cos(a) * d, t.y + Math.sin(this.up) * far, t.z + Math.sin(a) * d); c.position.y = Math.max(c.position.y, ground(c.position.x, c.position.z) + 0.12); c.lookAt(t);
    // Shift the picture so the bike sits in the clear part of the screen.
    if (wide) c.translateX(tan * far * c.aspect * Math.min(0.42, 400 / innerWidth)); else c.translateY(-tan * far * 0.52); c.updateMatrixWorld();
  }

  private change() { saveGarage(); this.cb.changed(); this.fill(); }
  private fill() {
    const at = this.body.scrollTop, i = this.cb.bike(), spec = BIKES[i], set = GARAGE.bikes[i], ride = { ...spec, colors: bikeColours(spec, set) }, bike = this.tab === 'bike', v2 = GARAGE.models === 'v2', make = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
    this.el.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => { const on = b.dataset.tab === this.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', `${on}`); });
    const button = (text: string, on: boolean | undefined, f: () => void) => { const b = make('button', on ? 'on' : '', text) as HTMLButtonElement; b.type = 'button'; if (on !== undefined) b.setAttribute('aria-pressed', `${on}`); b.onclick = f; return b; };
    const row = (name: string, items: HTMLElement[]) => { const d = make('div', 'pick'), h = make('h2', '', name), c = make('div', 'chips'); c.append(...items); d.append(h, c); return d; };
    const out: HTMLElement[] = [row('Models', [button('V2 realistic', v2, () => { GARAGE.models = 'v2'; this.change(); }), button('V1 original', !v2, () => { GARAGE.models = 'v1'; this.change(); })])];
    if (bike) out.push(row('Bike', BIKES.map((b, k) => button(b.name, k === i, () => { this.cb.pick(k); this.fill(); }))));
    const own = bike ? set : GARAGE.rider, colours = (bike ? bikeColours(spec, set) : riderColours(ride, GARAGE.rider)) as Record<string, number>, names = (bike ? BIKE_COLOURS : RIDER_COLOURS) as Record<string, string>, keys = Object.keys(names);
    const looks = (bike ? PAINT : KIT).map(([n, c]) => { const b = button('', undefined, () => { keys.forEach((k, j) => ((own.colours as Record<string, number>)[k] = c[j])); this.change(); }); b.className = 'scheme'; b.title = n; b.setAttribute('aria-label', `${n} colors`); const s = bike ? [c[0], c[1], c[2]] : [c[0], c[3], c[4]]; b.style.background = `linear-gradient(115deg, ${hex(s[0])} 0 48%, ${hex(s[1])} 48% 72%, ${hex(s[2])} 72%)`; return b; });
    out.push(row(bike ? 'Paint' : 'Outfit', looks));
    const paints = make('div', 'paints'); for (const k of keys) { const l = make('label', '', names[k]), c = document.createElement('input'); c.type = 'color'; c.value = hex(colours[k]); let wait = 0; c.oninput = () => { (own.colours as Record<string, number>)[k] = parseInt(c.value.slice(1), 16); clearTimeout(wait); wait = window.setTimeout(() => { saveGarage(); this.cb.changed(); }, 90); }; l.prepend(c); paints.append(l); } out.push(paints);
    if (v2) { const parts = (bike ? BIKE_PARTS : RIDER_PARTS) as Record<string, readonly string[]>, now = (bike ? bikeParts(set, spec) : riderParts(spec, GARAGE.rider)) as Record<string, number>; for (const k of Object.keys(parts)) { if (bike && spec.style === 'road' && (k === 'guards' || k === 'light')) continue; out.push(row(NAMES[k], parts[k].map((n, j) => button(n, now[k] === j, () => { (own.parts as Record<string, number>)[k] = j; this.change(); })))); } }
    else out.push(make('p', 'note', 'The original models take your colors, but parts and gear only show on V2.'));
    if (bike) out.push(make('p', 'note', 'Parts change how the bike looks, and the exhaust how it sounds. They never change how fast it is, so race times stay fair.'));
    out.push(row('', [button('Surprise me', undefined, () => { const c = (bike ? PAINT : KIT)[Math.floor(Math.random() * 8)][1]; keys.forEach((k, j) => ((own.colours as Record<string, number>)[k] = c[j])); const parts = (bike ? BIKE_PARTS : RIDER_PARTS) as Record<string, readonly string[]>; for (const k of Object.keys(parts)) (own.parts as Record<string, number>)[k] = Math.floor(Math.random() * parts[k].length); this.change(); }), button(bike ? 'Back to standard' : 'Match the bike', undefined, () => { if (bike) GARAGE.bikes[i] = plain(); else GARAGE.rider = plain(); this.change(); })]));
    const was = spots(this.body).indexOf(document.activeElement as HTMLElement); // rebuilt, so put the keys or controller back where they were
    this.body.replaceChildren(...out); this.body.scrollTop = at; if (was >= 0) spots(this.body)[was]?.focus({ preventScroll: true });
  }
}
