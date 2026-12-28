import { PHONE } from '../phone';
import { BIKES } from '../physics/specs';
import { findPlace } from '../roads/osm';
import { MapPicker } from './mapPicker';
import type { Mode } from './modes';
import { GFX } from '../graphics/settings';
import { graphicsPanel, lensPanel, loadPrefs, prefsPanel } from './prefs';

/** Good places to start, all checked to load. */
const PLACES: [string, number, number][] = [
  ['Stelvio Pass, Italy', 46.5287, 10.4531], ['Tail of the Dragon, USA', 35.4785, -83.9335], ['Transfăgărășan, Romania', 45.5985, 24.6165], ['Moab, Utah', 38.5738, -109.5462],
];
export type Demo = 'demo' | 'mountain' | 'endless';
export interface Pick { lat: number; lon: number; size: number; name: string }

const EASY_CONTROLS: [string, string][] = [
  ['Gas', 'W'], ['Brake, hold to back up', 'S'], ['Steer', 'A D'], ['Steer (same thing)', '← →'], ['Skid the rear', 'Space'],
  ['Wheelie: sit back on the gas', '↓'], ['Nose up or down in the air', '↓ ↑'], ['Crouch, release to hop', 'C'],
  ['Back to the road', 'R'], ['Pick up the bike here', 'Y'], ['Back to start', 'Backspace'], ['Swap V1, V2, V3', 'H'], ['Swap graphics V1, V2', 'J'], ['Change camera view', 'V'], ['Swap bike', 'B'],
  ['Full map', 'K'], ['Shift yourself, up, down', 'E Q'], ['Auto shift', 'T'], ['Terrain editor', 'Tab'], ['Mute', 'M'], ['mph, km/h', 'U'],
];
const MIX_CONTROLS: [string, string][] = [
  ['Gas', 'W'], ['Brakes, hold to back up', 'S'], ['Lock the rear brake', 'Space'], ['Steer', 'A D'], ['Lean your body (tap: one step that stays, hold: all the way)', '← →'], ['Sit up from a lean', '← + →'], ['Weight forward, back', '↑ ↓'],
  ['Shift up, down', 'E Q'], ['Clutch', 'Shift'], ['Neutral', 'N'], ['Half gas or brake', 'F'], ['Crouch, release to pop', 'C'], ['Stand, sit', 'Z'],
  ['Back to the road', 'R'], ['Pick up the bike here', 'Y'], ['Back to start', 'Backspace'], ['Swap V1, V2, V3', 'H'], ['Swap graphics V1, V2', 'J'], ['Change camera view', 'V'], ['Full map', 'K'], ['Swap bike', 'B'],
  ['Auto shift', 'T'], ['Terrain editor', 'Tab'], ['Mute', 'M'], ['mph, km/h', 'U'],
];
const CONTROLS: [string, string][] = [
  ['Throttle', 'W'], ['Front brake', 'S'], ['Rear brake', 'Space'], ['Turn bars left, right', 'A D'], ['Lean (tap: one step that stays, hold: all the way)', '← →'], ['Sit up from a lean', '← + →'], ['Weight forward, back', '↑ ↓'],
  ['Shift up, down', 'E Q'], ['Clutch', 'Shift'], ['Neutral', 'N'], ['Half throttle or brake', 'F'], ['Crouch, release to pop', 'C'], ['Stand, sit', 'Z'],
  ['Back to the road', 'R'], ['Pick up the bike here', 'Y'], ['Swap V1, V2, V3', 'H'], ['Swap graphics V1, V2', 'J'], ['Full map', 'K'], ['Back to start', 'Backspace'], ['Change camera view', 'V'], ['Terrain editor', 'Tab'], ['Swap bike', 'B'],
  ['Auto shift', 'T'], ['Tuning panel', 'G'], ['Telemetry', 'L'], ['Mute', 'M'], ['mph, km/h', 'U'],
];

const TOUCH_CONTROLS: [string, string][] = [
  ['Gas and brake', 'Thumb higher is more'], ['Steer', 'Slide between the arrows'], ['Lean your body, sit back for wheelies', 'Lean stick'], ['Lock the rear brake', 'Skid'], ['Crouch, let go to hop', 'Hop'],
  ['Shift', 'Gear + and −'], ['Look around', 'Drag the view'], ['Full map', 'Tap the mini map'],
];
const keyList = (list: [string, string][]) => PHONE ? `<div class="keys">${TOUCH_CONTROLS.map(([a, k]) => `<div><span>${a}</span><span>${k}</span></div>`).join('')}</div>` : `<div class="keys">${list.map(([a, k]) => `<div><span>${a}</span><span>${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join(' ')}</span></div>`).join('')}</div>`;

export class Menu {
  private el = document.getElementById('menu')!;
  private sync = () => {};
  private showDials = () => {};
  private map!: MapPicker;
  /** The question shown when the game loads, in place of the full menu. */
  get asking() { return this.el.classList.contains('asking'); }
  get open() { return !this.el.hidden; }

  constructor(cb: { bike: (i: number) => void; go: () => void; demo: () => void; endless: () => void; mountain: () => void; place: (p: Pick) => void; again: () => void; start: (kind: Demo) => void; mode: (m: Mode) => void; look: () => void }) {
    loadPrefs();
    this.el.innerHTML = `<div class="inner"><h1>Dual Sport</h1>
      <div class="ask"><p class="question">Where do you want to ride?</p><button type="button" id="again" class="primary" hidden></button><div class="skip"><span>Skip to a demo:</span><button type="button" data-start="demo">Demo track</button><button type="button" data-start="mountain">Mountain trail</button><button type="button" data-start="endless">Endless road</button><button type="button" id="full">Bikes and settings</button></div></div>
      <h2>Bike</h2><div class="cards">${BIKES.map((b, i) => `<button data-bike="${i}"><b>${b.name}</b><span>${b.blurb}</span></button>`).join('')}</div>
      <h2>Riding</h2><div class="cards"><button data-mode="v3"><b>V3 Mix</b><span>V2's easy steering on V1's bike. You shift, throw your weight and get all the torque. Slides, highsides and loop-outs are yours too</span></button><button data-mode="v1"><b>V1 Raw</b><span>You work the bars and your weight. Hard, and nothing holds the bike up unless you turn on help</span></button><button data-mode="v2"><b>V2 Easy</b><span>Press a side and the bike leans into the turn. Real tyres, engine and jumps, and it won't tip over</span></button></div>
      <h2>Where</h2><div class="cards"><button data-where="demo"><b>Demo track</b><span>Jumps, berms and whoops</span></button><button data-where="mountain"><b>Mountain trail</b><span>Dirt from a 2,300 ft summit down through deep forest, streams and a lakeside road</span></button><button data-where="endless"><b>Endless road</b><span>Flat, straight and never ends</span></button><button data-where="place"><b>Real roads</b><span id="place-now">Anywhere on Earth: real roads, hills, forests, fields and towns, read from maps and satellite images</span></button></div>
      <section id="places" hidden>
        <form id="find"><input id="find-q" type="search" placeholder="Town, pass, road, or 46.53, 10.45" aria-label="Search for a place"><button>Search</button></form>
        <div id="found" class="chips"></div>
        <div class="mapwrap"><canvas id="pick" tabindex="0" aria-label="Map. Drag to move, plus and minus to zoom"></canvas>
          <div class="zoom"><button data-z="1" aria-label="Zoom in">+</button><button data-z="-1" aria-label="Zoom out">−</button></div>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></div>
        <div class="buildrow"><label>Area <select id="size"><option value="4096">4 km</option><option value="8192" selected>8 km</option><option value="16384">16 km</option><option value="24576">24 km</option><option value="32768">32 km</option></select></label><button id="build" class="primary">Load the orange square</button></div>
        <p class="note">You start in the middle. The square is downloaded ahead while you ride, and the map keeps loading past its edge.</p><p id="place-msg" role="status"></p>
      </section>
      <button id="go" class="primary">Ride</button>
      <h2>Graphics</h2><div class="cards"><button data-look="v2"><b>Graphics V2</b><span>Realistic light, sky, ground, plants and water, with sliders to trade looks for speed</span></button><button data-look="v1"><b>Graphics V1</b><span>The original look, simple and quick</span></button></div><div id="dials" class="sliders" hidden></div>
      <h2>Camera</h2><div id="lens" class="sliders"></div>
      <div id="v1-help"><h2>Steering</h2><p class="note">The keys turn the handlebars, and you do the countersteering. At speed, push <b>left</b> to drop the bike <b>right</b>, then push <b>right</b> to catch it and stand it back up. Your feet help below about 9 mph. With balance help off, nothing else holds the bike up but you, so keep making small taps.</p><div id="prefs" class="sliders"></div>
      <h2>Controls</h2>${keyList(CONTROLS)}</div>
      <div id="v3-help" hidden><h2>Steering</h2><p class="note">Hold a side and the bike leans into the turn. The rider keeps it up while the tyres grip. Lock the rear, or stay on full gas while leaned over, and it will slide, then throw you off. Lean your body into a turn to go tighter, right up to the edge of grip. ${PHONE ? 'Keep your thumb low on Gas for less of it.' : 'Hold F for half gas.'}</p><div id="prefs3" class="sliders"></div>
      <h2>Controls</h2>${keyList(MIX_CONTROLS)}</div>
      <div id="v2-help" hidden><h2>Controls</h2>${keyList(EASY_CONTROLS)}</div>
      <h2>Gamepad</h2><div class="pad">Triggers for throttle and front brake, A rear brake, left stick steers, right stick moves your weight, B and X shift, LB clutch, RB crouch, Y puts you back on the road.</div>${PHONE ? `<p class="credits">${document.getElementById('credit')!.textContent}</p>` : ''}
    </div>`;
    this.el.querySelectorAll<HTMLElement>('[data-bike]').forEach((b) => (b.onclick = () => cb.bike(+b.dataset.bike!)));
    this.el.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => (b.onclick = () => cb.mode(b.dataset.mode as Mode)));
    this.el.querySelectorAll<HTMLElement>('[data-look]').forEach((b) => (b.onclick = () => { const on = b.dataset.look === 'v2'; if (on !== GFX.on) { GFX.on = on; cb.look(); } }));
    const $ = <T extends HTMLElement>(q: string) => this.el.querySelector<T>(q)!;
    const map = new MapPicker($<HTMLCanvasElement>('#pick'), () => (name = ''));
    let name = '';
    this.map = map;
    this.el.querySelectorAll<HTMLElement>('[data-start]').forEach((b) => (b.onclick = () => cb.start(b.dataset.start as Demo)));
    $('#again').onclick = () => cb.again();
    $('#full').onclick = () => this.show(true);
    const showPrefs = [prefsPanel($('#prefs')), prefsPanel($('#prefs3'), ['torque'])]; this.sync = () => showPrefs.forEach((f) => f()); lensPanel($('#lens')); this.showDials = graphicsPanel($('#dials'), cb.look); this.markLook();
    const chips = (list: { name: string; lat: number; lon: number }[]) => $('#found').replaceChildren(...list.map((p) => {
      const b = document.createElement('button');
      b.textContent = p.name;
      b.onclick = () => { map.go(p); name = p.name.split(',')[0]; };
      return b;
    }));
    const presets = PLACES.map(([n, lat, lon]) => ({ name: n, lat, lon }));
    chips(presets);
    map.go(presets[0]); name = 'Stelvio Pass';
    $('[data-where=demo]').onclick = () => { $('#places').hidden = true; cb.demo(); };
    $('[data-where=endless]').onclick = () => { $('#places').hidden = true; cb.endless(); };
    $('[data-where=mountain]').onclick = () => { $('#places').hidden = true; cb.mountain(); };
    $('[data-where=place]').onclick = () => { $('#places').hidden = false; map.fit(); };
    addEventListener('resize', () => map.draw());
    this.el.querySelectorAll<HTMLElement>('[data-z]').forEach((b) => (b.onclick = () => map.zoomBy(+b.dataset.z!)));
    $<HTMLSelectElement>('#size').onchange = (e) => { map.size = +(e.target as HTMLSelectElement).value; map.fit(); };
    $<HTMLFormElement>('#find').onsubmit = async (e) => {
      e.preventDefault();
      const q = $<HTMLInputElement>('#find-q').value.trim();
      if (!q) return chips(presets);
      this.say('Searching');
      try {
        const list = await findPlace(q);
        this.say(list.length ? '' : 'Nothing found. Try a nearby town, or coordinates.');
        if (list.length) { chips(list); map.go(list[0]); name = list[0].name.split(',')[0]; }
      } catch { this.say('Place search is not answering. You can still drag the map or type coordinates.'); }
    };
    $('#build').onclick = () => cb.place({ ...map.center, size: map.size, name: name || `${map.center.lat.toFixed(3)}, ${map.center.lon.toFixed(3)}` });
    this.el.querySelector<HTMLElement>('#go')!.onclick = () => cb.go();
    this.el.addEventListener('keydown', (e) => { if (e.code === 'Enter' && (e.target === this.el || e.target === document.body)) cb.go(); });
  }
  /** Ask where to ride, offering the last real place again if there was one. */
  ask(last?: { name: string; lat: number; lon: number }) {
    const $ = (q: string) => this.el.querySelector<HTMLElement>(q)!;
    this.show(true);
    this.el.classList.add('asking'); $('#places').hidden = false; $('#build').textContent = 'Ride here';
    $('#again').hidden = !last;
    if (last) $('#again').textContent = `Back to ${last.name}`;
    this.map.fit(); if (!PHONE) $('#find-q').focus({ preventScroll: true }); // it would pop the keyboard up
  }
  show(on: boolean) {
    if (this.asking) {
      this.el.classList.remove('asking'); this.el.scrollTop = 0;
      this.el.querySelector<HTMLElement>('#places')!.hidden = true; this.el.querySelector('#build')!.textContent = 'Load the orange square';
    }
    this.el.hidden = !on;
    if (on) this.el.querySelector<HTMLElement>('#go')!.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur();
  }
  /** Progress or a problem, next to the map. */
  say(s: string) { this.el.querySelector('#place-msg')!.textContent = s; }
  busy(on: boolean) { this.el.querySelectorAll<HTMLButtonElement>('#build, #go, #again, #full, [data-where], [data-start]').forEach((b) => (b.disabled = on)); }
  /** Show which world is loaded. */
  markWorld(kind: 'demo' | 'mountain' | 'endless' | 'place', place?: string) {
    this.el.querySelectorAll<HTMLElement>('[data-where]').forEach((b) => b.classList.toggle('on', b.dataset.where === kind));
    this.el.querySelector('#place-now')!.textContent = place ?? 'Anywhere on Earth: real roads, hills, forests, fields and towns, read from maps and satellite images';
  }
  /** Show which way of riding is on, and its controls. */
  markMode(m: Mode) {
    this.el.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => { const on = b.dataset.mode === m; b.classList.toggle('on', on); b.setAttribute('aria-pressed', `${on}`); });
    for (const k of ['v1', 'v2', 'v3']) this.el.querySelector<HTMLElement>(`#${k}-help`)!.hidden = k !== m;
    this.sync();
  }
  /** Show which graphics are on, and V2's sliders with them. */
  markLook() {
    this.el.querySelectorAll<HTMLElement>('[data-look]').forEach((b) => { const on = (b.dataset.look === 'v2') === GFX.on; b.classList.toggle('on', on); b.setAttribute('aria-pressed', `${on}`); });
    this.el.querySelector<HTMLElement>('#dials')!.hidden = !GFX.on; this.showDials();
  }
  mark(bike: number) {
    this.el.querySelectorAll<HTMLElement>('[data-bike]').forEach((b) => b.classList.toggle('on', +b.dataset.bike! === bike));
  }
}
