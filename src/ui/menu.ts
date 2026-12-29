import { PHONE } from '../phone';
import { BIKES } from '../physics/specs';
import { findPlace } from '../roads/osm';
import { MapPicker } from './mapPicker';
import type { Mode } from './modes';
import { myHills, type Design } from '../world/hillDesign';
import { GFX, lookNow, setLook, type Look } from '../graphics/settings';
import { graphicsPanel, lensPanel, loadPrefs, prefsPanel, trafficPanel, sightPanel } from './prefs';

/** Good places to start, all checked to load. */
const PLACES: [string, number, number][] = [
  ['Stelvio Pass, Italy', 46.5287, 10.4531], ['Tail of the Dragon, USA', 35.4785, -83.9335], ['Transfăgărășan, Romania', 45.5985, 24.6165], ['Moab, Utah', 38.5738, -109.5462], ['Eagle Ledge Trail, Vermont', 44.44305, -72.49934],
];
/** A legal trail in Vermont that's always worth a visit: Class 4 roads and legal trails all round it. */
export const VERMONT = { lat: 44.44305, lon: -72.49934, size: 4096, name: 'Eagle Ledge Trail, Vermont', heading: -2.24 };
export type Demo = 'vermont' | 'demo' | 'mountain' | 'endless' | 'race' | 'hill' | 'build';
export interface Pick { lat: number; lon: number; size: number; name: string }

const MIX_CONTROLS: [string, string][] = [
  ['Gas', 'W'], ['Brakes, hold to back up', 'S'], ['Lock the rear brake', 'Space'], ['Steer', 'A D'], ['Lean your body (tap: one step that stays, hold: all the way)', '← →'], ['Sit up from a lean', '← + →'], ['Weight forward, back', '↑ ↓'],
  ['Shift up, down', 'E Q'], ['Clutch', 'Shift'], ['Neutral', 'N'], ['Half gas or brake', 'F'], ['Crouch, release to pop', 'C'], ['Stand, sit', 'Z'],
  ['Back to the road', 'R'], ['Pick up the bike here', 'Y'], ['Back to start', 'Backspace'], ['Swap physics', 'H'], ['Swap graphics V1, V2, V3', 'J'], ['Change camera view', 'V'], ['Full map', 'K'], ['Garage', 'I'], ['Race start', 'O'], ['New random hill, or edit your own', 'Enter'], ['Swap bike', 'B'],
  ['Auto shift', 'T'], ['Terrain editor', 'Tab'], ['Mute', 'M'], ['mph, km/h', 'U'],
];
const CONTROLS: [string, string][] = [
  ['Throttle', 'W'], ['Front brake', 'S'], ['Rear brake', 'Space'], ['Turn bars left, right', 'A D'], ['Lean (tap: one step that stays, hold: all the way)', '← →'], ['Sit up from a lean', '← + →'], ['Weight forward, back', '↑ ↓'],
  ['Shift up, down', 'E Q'], ['Clutch', 'Shift'], ['Neutral', 'N'], ['Half throttle or brake', 'F'], ['Crouch, release to pop', 'C'], ['Stand, sit', 'Z'],
  ['Back to the road', 'R'], ['Pick up the bike here', 'Y'], ['Swap physics', 'H'], ['Swap graphics V1, V2, V3', 'J'], ['Full map', 'K'], ['Garage', 'I'], ['Race start', 'O'], ['New random hill, or edit your own', 'Enter'], ['Back to start', 'Backspace'], ['Change camera view', 'V'], ['Terrain editor', 'Tab'], ['Swap bike', 'B'],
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

  constructor(cb: { bike: (i: number) => void; go: () => void; demo: () => void; endless: () => void; mountain: () => void; hill: () => void; own: (d: Design) => void; place: (p: Pick) => void; again: () => void; start: (kind: Demo) => void; mode: (m: Mode) => void; look: () => void; sight: () => void; traffic: () => void; join: (link: string, name: string) => void; leave: () => void; visit: (id: number) => void; garage: () => void }) {
    loadPrefs();
    this.el.innerHTML = `<div class="inner"><h1>Dual Sport</h1>
      <div class="ask"><p class="question">Where do you want to ride?</p><button type="button" id="again" class="primary" hidden></button><div class="skip"><span>Skip to a demo:</span><button type="button" data-start="demo">Demo track</button><button type="button" data-start="mountain">Mountain trail</button><button type="button" data-start="hill">Random hillclimb</button><button type="button" data-start="build">Build a hill</button><button type="button" data-start="endless">Endless road</button><button type="button" data-start="vermont">Vermont trail</button><button type="button" data-start="race">Daily race</button><button type="button" data-garage>Garage</button><button type="button" id="full">Bikes and settings</button></div></div>
      <section id="together"><h2>Ride together</h2><p class="note" id="with-how">Ride with friends. One person runs <b>npm run host</b> on their computer and sends the link it prints. Paste it here, or just open it.</p>
        <form id="with-join"><input id="with-name" maxlength="16" placeholder="Your name" aria-label="Your name" autocomplete="nickname"><input id="with-link" placeholder="Paste the ride link" aria-label="Ride link" autocomplete="off"><button class="primary">Join</button></form>
        <div id="with-now" hidden><p id="with-state" role="status"></p><div id="with-who"></div><div class="chips" id="with-do"></div></div></section>
      <h2>Bike</h2><div class="cards">${BIKES.map((b, i) => `<button data-bike="${i}"><b>${b.name}</b><span>${b.blurb}</span></button>`).join('')}</div><p class="garage"><button type="button" data-garage>Open the garage</button><span>Paint, parts and riding gear</span></p>
      <h2>Riding</h2><div class="cards"><button data-mode="v3"><b>MAIN PHYSICS</b><span>Hold a side to lean into the turn. You shift, throw your weight and get all the torque. Slides, highsides and loop-outs are yours too</span></button><button data-mode="v1"><b>REAL/IMPOSSIBLE</b><span>You work the bars and your weight, and nothing holds the bike up unless you turn on help</span></button></div>
      <h2>Where</h2><div class="cards"><button data-where="demo"><b>Demo track</b><span>Jumps, berms and whoops</span></button><button data-where="mountain"><b>Mountain trail</b><span>Dirt from a 2,300 ft summit down through deep forest, streams and a lakeside road</span></button><button data-where="hill"><b>Random hillclimb</b><span id="hill-now">A new hill every time: rocks, creek crossings, mud and a wall at the top. Pick it again for another</span></button><button data-where="build"><b>Build a hill</b><span>Shape your own climb in 3D, save it and ride it</span></button><button data-where="endless"><b>Endless road</b><span>Flat, straight and never ends</span></button><button data-where="race"><b>Daily race</b><span>Summit Drop: 1.3 miles off the top of the mountain, over jumps, gaps and whoops. The board starts empty every day</span></button><button data-where="place"><b>Real roads</b><span id="place-now">Anywhere on Earth: real roads, hills, forests, fields and towns, read from maps and satellite images</span></button></div>
      <section id="mine" hidden><h2>Your hills</h2><div class="chips"></div></section>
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
      <h2>Graphics</h2><div class="cards"><button data-look="v3"><b>Graphics V3</b><span>A painted world: bold skies, rich colour and soft, round trees, with the same weather and sliders as V2</span></button><button data-look="v2"><b>Graphics V2</b><span>Realistic light, sky, ground, plants and water, with sliders to trade looks for speed</span></button><button data-look="v1"><b>Graphics V1</b><span>The original look, simple and quick</span></button></div><div id="sight" class="sliders"></div><div id="dials" class="sliders" hidden></div>
      <h2>Roads</h2><div id="traffic" class="sliders"></div>
      <h2>Camera</h2><div id="lens" class="sliders"></div>
      <div id="v1-help"><h2>Steering</h2><p class="note">The keys turn the handlebars, and you do the countersteering. At speed, push <b>left</b> to drop the bike <b>right</b>, then push <b>right</b> to catch it and stand it back up. Your feet help below about 9 mph. With balance help off, nothing else holds the bike up but you, so keep making small taps.</p><div id="prefs" class="sliders"></div>
      <h2>Controls</h2>${keyList(CONTROLS)}</div>
      <div id="v3-help" hidden><h2>Steering</h2><p class="note">Hold a side and the bike leans into the turn. The rider keeps it up while the tyres grip. Lock the rear, or stay on full gas while leaned over, and it will slide, then throw you off. Lean your body into a turn to go tighter, right up to the edge of grip. ${PHONE ? 'Keep your thumb low on Gas for less of it.' : 'Hold F for half gas.'}</p><div id="prefs3" class="sliders"></div>
      <h2>Controls</h2>${keyList(MIX_CONTROLS)}</div>
      <h2>Gamepad</h2><div class="pad">Triggers for throttle and front brake, A rear brake, left stick steers, right stick moves your weight, B and X shift, LB clutch, RB crouch, Y puts you back on the road.</div>${PHONE ? `<p class="credits">${document.getElementById('credit')!.textContent}</p>` : ''}
    </div>`;
    this.el.querySelectorAll<HTMLElement>('[data-bike]').forEach((b) => (b.onclick = () => cb.bike(+b.dataset.bike!)));
    this.el.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => (b.onclick = () => cb.mode(b.dataset.mode as Mode)));
    this.el.querySelectorAll<HTMLElement>('[data-look]').forEach((b) => (b.onclick = () => { const l = b.dataset.look as Look; if (l !== lookNow()) { setLook(l); cb.look(); } }));
    const $ = <T extends HTMLElement>(q: string) => this.el.querySelector<T>(q)!;
    const map = new MapPicker($<HTMLCanvasElement>('#pick'), () => (name = ''));
    let name = '';
    this.map = map;
    this.el.querySelectorAll<HTMLElement>('[data-start]').forEach((b) => (b.onclick = () => cb.start(b.dataset.start as Demo)));
    $('#again').onclick = () => cb.again();
    $('#full').onclick = () => this.show(true);
    const name0 = $<HTMLInputElement>('#with-name'), link0 = $<HTMLInputElement>('#with-link'); name0.value = localStorage.getItem('name') ?? '';
    $<HTMLFormElement>('#with-join').onsubmit = (e) => { e.preventDefault(); localStorage.setItem('name', name0.value.trim()); cb.join(link0.value, name0.value.trim()); };
    this.el.querySelectorAll<HTMLElement>('[data-garage]').forEach((b) => (b.onclick = () => cb.garage()));
    this.leave = cb.leave; this.visit = cb.visit;
    const showPrefs = [prefsPanel($('#prefs')), prefsPanel($('#prefs3'), ['torque'])]; this.sync = () => showPrefs.forEach((f) => f()); lensPanel($('#lens')); trafficPanel($('#traffic'), cb.traffic); sightPanel($('#sight'), cb.sight); this.showDials = graphicsPanel($('#dials'), cb.look); this.markLook();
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
    $('[data-where=hill]').onclick = () => { $('#places').hidden = true; cb.hill(); };
    $('[data-where=build]').onclick = () => { $('#places').hidden = true; cb.start('build'); };
    this.own = cb.own; this.hills();
    $('[data-where=mountain]').onclick = () => { $('#places').hidden = true; cb.mountain(); };
    $('[data-where=race]').onclick = () => { $('#places').hidden = true; cb.start('race'); };
    $('[data-where=place]').onclick = () => { $('#places').hidden = false; map.fit(); };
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
  private own = (_: Design) => {};
  /** The hills you've saved, ready to ride. */
  hills() { const l = myHills(); this.el.querySelector<HTMLElement>('#mine')!.hidden = !l.length; this.el.querySelector('#mine .chips')!.replaceChildren(...l.map((d) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = d.name; b.onclick = () => this.own(d); return b; })); }
  private leave = () => {};
  private visit = (_: number) => {};
  /** Opened from a ride link: all that's left is a name. */
  invite(link: string) { this.el.classList.add('invited'); this.el.querySelector<HTMLInputElement>('#with-link')!.value = link; this.el.querySelector('#with-how')!.textContent = "You're invited to a ride. Pick a name and join."; if (!PHONE) this.el.querySelector<HTMLElement>('#with-name')!.focus({ preventScroll: true }); }
  /** Who is on the ride. */
  company(g: { on: boolean; connected: boolean; host: boolean; links: string[]; people: { id: number; name: string; host: boolean; here: boolean; colour: string }[] }) {
    const $ = <T extends HTMLElement>(q: string) => this.el.querySelector<T>(q)!, make = (tag: string, text: string) => { const e = document.createElement(tag); e.textContent = text; return e; };
    $('#with-join').hidden = $('#with-how').hidden = g.on; $('#with-now').hidden = !g.on;
    if (!g.on) return;
    this.el.classList.remove('invited');
    $('#with-state').textContent = !g.connected ? 'Connecting' : `${g.people.length ? `Riding with ${g.people.length}` : 'Nobody else is here yet'}. ${g.host ? 'You are the host: wherever you go, everyone goes.' : 'The host picks where to ride.'}`;
    $('#with-who').replaceChildren(...g.people.map((p) => {
      const row = make('div', ''), d = make('i', ''); d.style.background = p.colour; row.append(d, make('span', `${p.name}${p.host ? ', host' : ''}${p.here ? '' : ', riding somewhere else'}`));
      if (p.here) { const b = make('button', 'Ride to them') as HTMLButtonElement; b.type = 'button'; b.onclick = () => this.visit(p.id); row.append(b); }
      return row;
    }));
    const copy = g.links.map((l) => { const b = make('button', `Copy link: ${new URL(l).host}`) as HTMLButtonElement; b.type = 'button'; b.onclick = () => { void this.copy(l, b); }; return b; }), out = make('button', 'Leave the ride') as HTMLButtonElement;
    out.type = 'button'; out.onclick = () => this.leave(); $('#with-do').replaceChildren(...copy, out);
  }
  private async copy(l: string, b: HTMLButtonElement) { try { await navigator.clipboard.writeText(l); b.textContent = 'Copied. Send it to your friends'; } catch { prompt('Copy this link', l); } }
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
  markWorld(kind: 'demo' | 'mountain' | 'endless' | 'place' | 'hill', place?: string) {
    this.el.querySelectorAll<HTMLElement>('[data-where]').forEach((b) => b.classList.toggle('on', b.dataset.where === kind));
    this.el.querySelector('#place-now')!.textContent = place ?? 'Anywhere on Earth: real roads, hills, forests, fields and towns, read from maps and satellite images';
  }
  /** Show which way of riding is on, and its controls. */
  markMode(m: Mode) {
    this.el.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => { const on = b.dataset.mode === m; b.classList.toggle('on', on); b.setAttribute('aria-pressed', `${on}`); });
    for (const k of ['v1', 'v3']) this.el.querySelector<HTMLElement>(`#${k}-help`)!.hidden = k !== m;
    this.sync();
  }
  /** Show which graphics are on, and V2's sliders with them. */
  markLook() {
    this.el.querySelectorAll<HTMLElement>('[data-look]').forEach((b) => { const on = b.dataset.look === lookNow(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', `${on}`); });
    this.el.querySelector<HTMLElement>('#dials')!.hidden = !GFX.on; this.showDials();
  }
  mark(bike: number) {
    this.el.querySelectorAll<HTMLElement>('[data-bike]').forEach((b) => b.classList.toggle('on', +b.dataset.bike! === bike));
  }
}
