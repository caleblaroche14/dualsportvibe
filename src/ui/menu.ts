import { PHONE } from '../phone';
import { musicPanel, type Music } from '../audio/music';
import { pickTime, TIME, TIMES, type Hour } from '../graphics/time';
import { DAMAGE } from '../physics/damage';
import { HAUNT, saveHaunt, type Haunt } from '../replay/ghosts';
import { STYLE } from '../tricks/hud';
import { BIKES } from '../physics/specs';
import type { Board } from '../race/board';
import { findPlace } from '../roads/osm';
import { VIEWS } from '../render/cameras';
import type { Press } from '../input/input';
import { dailyPage, sheet } from './daily';
import { spots, step } from './focus';
import { MapPicker } from './mapPicker';
import type { Mode } from './modes';
import { myHills, type Design } from '../world/hillDesign';
import { GFX, lookNow, saveGraphics, setLook, type Look } from '../graphics/settings';
import type { Listening } from '../audio/space';
import { LANDS, pickLand } from '../world/rough';
import { graphicsPanel, lensPanel, soundPanel, loadPrefs, prefsPanel, stepper, trafficPanel, sightPanel, weatherPanel } from './prefs';

/** Good places to start, all checked to load. */
const PLACES: [string, number, number][] = [
  ['Eagle Ledge Trail, Vermont', 44.44305, -72.49934], ['West Hill Road, Montgomery, Vermont', 44.84585, -72.65253],
];
/** A legal trail in Vermont that's always worth a visit: Class 4 roads and legal trails all round it. */
export const VERMONT = { lat: 44.44305, lon: -72.49934, size: 4096, name: 'Eagle Ledge Trail, Vermont', heading: -2.24 };
/** Everything you can ride that isn't a real place. */
export type Start = 'daily' | 'race' | 'down' | 'hill' | 'mountain' | 'demo' | 'endless' | 'build';
export interface Pick { lat: number; lon: number; size: number; name: string }
export type Page = 'daily' | 'ride' | 'roads' | 'online' | 'garage' | 'settings';

const RIDES: [string, [Start, string, string][]][] = [
  ['Against the clock', [['race', 'Summit Drop', '1.3 miles off the top of the mountain, over jumps, gaps and whoops'], ['down', 'Downhill run', 'A new random hill, from the top: drops, ledges, creeks and mud'], ['hill', 'Hillclimb', 'A new random hill, from the bottom, with a wall at the top']]],
  ['Free ride', [['mountain', 'Mountain trail', 'From a 2,300 ft summit down through deep forest to the lake'], ['demo', 'Demo track', 'Jumps, berms and whoops'], ['endless', 'Endless road', 'Flat, straight and never ends']]],
];

const K = (...rows: [string, string][]) => rows;
/** The keys, by what they're for. */
const keys = (m: Mode): [string, [string, string][]][] => [
  ['Riding', K(['Gas', 'W'], m === 'v3' ? ['Brake, both wheels. Hold to back up', 'S'] : ['Front brake', 'S'], [m === 'v3' ? 'Skid the back wheel' : 'Rear brake', 'Space'], [m === 'v3' ? 'Steer' : 'Turn the bars', 'A D'], ['Half gas or brake', 'F'])],
  ['Your body', K(['Lean: tap for a step, hold for all', '← →'], ['Sit up from a lean', '← + →'], ['Weight forward, back', '↑ ↓'], ['Stand, sit', 'Z'], ['Crouch, release to pop', 'C'], ...(m === 'v3' ? K(['Backflip off a big jump', 'W + ↓']) : []))],
  ['Gears and engine', K(['Shift up, down', 'E Q'], ['Clutch', 'Shift'], ['Neutral', 'N'], ['Start the engine', 'X'], ['Auto shift', 'T'])],
  ['Getting around', K(['Back to the road, or restart a timed run', 'R'], ['Pick up the bike here', 'Y'], ['Back to the start', 'Backspace'], ['Full map', 'K'], ['Summit Drop start, on the mountain', 'O'], ['New random hill, or edit your own', 'Enter'], ['Ride a hill down, or back up', '1'], ['Watch a replay', '2'])],
  ['Bike and view', K(['Change camera', 'V'], ['Garage', 'I'], ['Swap bike', 'B'], ['Swap physics', 'H'], ['Swap graphics', 'J'], ['Mute', 'M'], ['Next song', '4'], ['Day or night', '3'], ['mph, km/h', 'U'])],
  ['Tools', K(['Menu', 'Esc'], ['Edit the ground or the hill', 'Tab'], ['Tuning panel', 'G'], ['Telemetry', 'L'])],
];
const PAD: [string, [string, string][]][] = [['Controller', K(['Gas, brake', 'RT LT'], ['Skid the back wheel', 'A'], ['Steer', 'Left stick'], ['Move your weight', 'Right stick'], ['Shift up, down', 'B X'], ['Clutch', 'LB'], ['Crouch, release to pop', 'RB'], ['Back to the road, or restart a run', 'Y'], ['Back to the start', 'View'], ['Change camera', 'Right stick click'], ['Watch a replay', 'D-pad down'], ['Day or night', 'D-pad up'], ['Next song', 'D-pad right'], ['Menu', 'Menu'])]];
const TOUCH: [string, [string, string][]][] = [['Touch', K(['Gas and brake', 'Thumb higher is more'], ['Steer', 'Slide between the arrows'], ['Lean your body, sit back for wheelies', 'Lean stick'], ['Skid the back wheel', 'Skid'], ['Crouch, let go to hop', 'Hop'], ['Shift', 'Gear + and −'], ['Look around', 'Drag the view'], ['Full map', 'Tap the mini map'])]];
const cap = (k: string) => (/^(← \+ →|W \+ ↓|D-pad .*|.* stick.*)$/.test(k) ? [k] : k.split(' ')).map((x) => `<kbd>${x}</kbd>`).join(' ');
const keyList = (list: [string, [string, string][]][], plain = false) => `<div class="keys">${list.map(([h, rows]) => `<section><h3>${h}</h3>${rows.map(([a, k]) => `<div><span>${a}</span><span>${plain ? k : cap(k)}</span></div>`).join('')}</section>`).join('')}</div>`;

const NAV: [Page, string][] = [['daily', 'Daily challenge'], ['ride', 'Ride'], ['roads', 'Real roads'], ['online', 'Ride together'], ['garage', 'Garage'], ['settings', 'Settings']];
const TABS: [string, string][] = [['riding', 'Riding'], ['world', 'World'], ['graphics', 'Graphics'], ['camera', 'Camera'], ['sound', 'Sound'], ['controls', 'Controls']];
const page = (p: Page, title: string, body: string) => `<section class="page" data-page="${p}" aria-label="${title}" hidden><button type="button" class="back" data-back>‹ Menu</button>${p === 'daily' ? '' : `<h2>${title}</h2>`}${body}</section>`;
const tab = (t: string, body: string) => `<div class="tab" data-tab="${t}" role="tabpanel" hidden>${body}</div>`;

/** Settings the game itself keeps. */
export interface Options { auto: boolean; metric: boolean; sound: boolean; view: number }
export interface MenuCalls {
  bike(i: number): void; go(): void; start(k: Start): void; own(d: Design): void; place(p: Pick & { heading?: number }): void; again(): void; restart(): void;
  mode(m: Mode): void; look(): void; sight(): void; land: () => void; traffic(): void; listen(on: Listening): void; join(link: string, name: string): void; leave(): void; visit(id: number): void; garage(): void;
  /** The daily page is showing: get the shared times, if there are any. */
  daily(): void; options: Options;
  /** On an always-on server: to a shared place, to a rider, and online under this name. */
  lobby(k: 'demo' | 'daily'): void; meet(id: number): void; online(name: string): void;
  /** The ghost to race against was changed. */
  haunt(): void; music: Music; say(s: string): void;
}

/** The title screen and the pause menu: the same pages, with the bike and the world behind them. */
export class Menu {
  private el = document.getElementById('menu')!;
  private map!: MapPicker;
  private shows: (() => void)[] = [];
  private showDials = () => {};
  /** Nobody has ridden yet: this is the title screen. */
  home = true;
  private at: Page = 'daily'; private tab = 'riding'; private me = 'You'; private shared?: Board;
  get open() { return !this.el.hidden; }
  /** Let the camera circle the bike. Not over the settings, where you want to see what they do. */
  get tour() { return this.open && this.home && this.at !== 'settings'; }

  constructor(private cb: MenuCalls) {
    loadPrefs();
    const tiles = (list: [Start, string, string][]) => `<div class="tiles">${list.map(([k, n, about]) => `<button type="button" class="tile shot-${k}" data-start="${k}"><b>${n}</b><span>${about}</span></button>`).join('')}</div>`;
    this.el.innerHTML = `<header class="brand"><h1 aria-label="Dual Sport"><b>Dual</b><b>Sport</b></h1><p id="m-where"></p></header>
      <nav id="m-nav" aria-label="Menu"><button type="button" data-do="go" class="pausing">Resume</button><button type="button" data-do="restart" class="pausing" id="m-restart">Restart</button>${NAV.map(([p, n]) => `<button type="button" data-page="${p}">${n}${p === 'daily' ? '<small></small>' : ''}</button>`).join('')}</nav>
      <div id="m-pages">
        ${page('daily', 'Daily challenge', `<div class="kicker"><b>Daily challenge</b><span class="day"></span></div><h2 class="title"></h2><p class="what"></p><dl class="facts"></dl><div class="side"></div><div class="go"><button type="button" class="primary big" data-start="daily">Ride it</button><span class="left"></span></div><div class="board"><h3></h3><ol></ol></div>`)}
        ${page('ride', 'Ride', `${RIDES.map(([h, l]) => `<h3>${h}</h3>${tiles(l)}`).join('')}<h3>Your hills</h3><div class="tiles own"><button type="button" class="tile shot-build" data-start="build"><b>Build a hill</b><span>Shape your own climb in 3D, save it and ride it</span></button><div id="mine" class="list"></div></div>`)}
        ${page('roads', 'Real roads', `<p class="note">Anywhere on Earth: real roads, hills, forests, fields and towns, read from maps and satellite images.</p><button type="button" id="again" class="primary" hidden></button>
          <form id="find"><input id="find-q" type="search" placeholder="Town, pass, road, or 46.53, 10.45" aria-label="Search for a place"><button>Search</button></form><div id="found" class="chips"></div>
          <div class="mapwrap"><canvas id="pick" tabindex="0" aria-label="Map. Drag to move, plus and minus to zoom"></canvas><div class="zoom"><button type="button" data-z="1" aria-label="Zoom in">+</button><button type="button" data-z="-1" aria-label="Zoom out">−</button></div><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" tabindex="-1">© OpenStreetMap contributors</a></div>
          <div id="size" class="sliders"></div><div class="go"><button type="button" id="build" class="primary big">Ride here</button><p id="place-msg" role="status"></p></div>${PHONE ? `<p class="credits">${document.getElementById('credit')!.textContent}</p>` : ''}`)}
        ${page('online', 'Ride together', `<div id="srv" hidden><p class="note" id="srv-state" role="status"></p><div id="srv-on"><h3>Lobbies</h3><div class="lobbies">${([['demo', 'Test track'], ['daily', 'Daily challenge']] as const).map(([k, n]) => `<div><b>${n}</b><span></span><button type="button" class="primary" data-lobby="${k}">Join</button></div>`).join('')}</div>
            <p class="note" id="srv-roads"></p><div id="srv-who"></div></div><form id="srv-name"><label>Your name<input maxlength="16" autocomplete="nickname"></label><button>Save</button></form><div class="chips"><button type="button" id="srv-go"></button></div></div>
          <p class="note" id="with-how">Ride with friends. One person runs <b>npm run host</b> on their computer and sends the link it prints. Paste it here, or just open it.</p>
          <form id="with-join"><label>Your name<input id="with-name" maxlength="16" autocomplete="nickname"></label><label>Ride link<input id="with-link" autocomplete="off"></label><button class="primary">Join</button></form>
          <div id="with-now" hidden><p id="with-state" role="status"></p><div id="with-who"></div><div class="chips" id="with-do"></div></div>`)}
        ${page('garage', 'Garage', `<div class="list bikes">${BIKES.map((b, i) => `<button type="button" data-bike="${i}"><b>${b.name}</b><span>${b.blurb}</span></button>`).join('')}</div><div class="go"><button type="button" class="primary big" data-garage>Customize</button><span class="left">Paint, parts and riding gear</span></div>`)}
        ${page('settings', 'Settings', `<div class="tabs" role="tablist">${TABS.map(([k, n]) => `<button type="button" role="tab" data-to="${k}">${n}</button>`).join('')}</div>
          ${tab('riding', `<div class="list"><button type="button" data-mode="v3"><b>MAIN PHYSICS</b><span>Hold a side to lean into the turn. You shift, throw your weight and get all the torque. Slides, highsides and loop-outs are yours too</span></button><button type="button" data-mode="v1"><b>REAL/IMPOSSIBLE</b><span>You work the bars and your weight, and nothing holds the bike up unless you turn on help</span></button></div>
            <div id="s-auto" class="sliders"></div><div id="s-game" class="sliders"></div><div data-for="v3"><div id="prefs3" class="sliders"></div></div><div data-for="v1"><div id="prefs" class="sliders"></div></div>
            <p class="note" data-for="v3">Hold a side and the bike leans into the turn. The rider keeps it up while the tyres grip. Lock the rear, or stay on full gas while leaned over, and it will slide, then throw you off. Lean your body into a turn to go tighter, right up to the edge of grip. ${PHONE ? 'Keep your thumb low on Gas for less of it.' : 'Hold F for half gas.'}</p>
            <p class="note" data-for="v1">The keys turn the handlebars, and you do the countersteering. At speed, push <b>left</b> to drop the bike <b>right</b>, then push <b>right</b> to catch it and stand it back up. Your feet help below about 9 mph. With balance help off, nothing else holds the bike up but you, so keep making small taps.</p>`)}
          ${tab('world', '<div id="s-world" class="sliders"></div><div id="traffic" class="sliders"></div>')}
          ${tab('graphics', `<div class="list looks"><button type="button" data-look="v1"><b>Graphics V1</b><span>The original look, simple and quick</span></button><button type="button" data-look="v2"><b>Graphics V2</b><span>Realistic light, sky, ground, plants and water</span></button><button type="button" data-look="v3"><b>Graphics V3</b><span>A painted world: bold skies, rich colour and soft, round trees</span></button><button type="button" data-look="v4"><b>Graphics V4</b><span>Real trees, light and water with a touch of the painted look, and the smoothest</span></button></div><div id="sight" class="sliders"></div><div id="s-steady"></div><div id="dials" class="sliders" hidden></div>`)}
          ${tab('camera', '<div id="s-view" class="sliders"></div><div id="lens" class="sliders"></div>')}
          ${tab('sound', '<div id="sound" class="sliders"></div><div id="s-music"></div>')}
          ${tab('controls', PHONE ? keyList(TOUCH, true) : `<div data-for="v3">${keyList(keys('v3'))}</div><div data-for="v1">${keyList(keys('v1'))}</div>${keyList(PAD)}`)}`)}
      </div>
      <footer><p id="m-tip"></p><p id="m-keys"></p></footer>`;
    const $ = <T extends HTMLElement>(q: string) => this.el.querySelector<T>(q)!, all = (q: string, f: (b: HTMLElement) => void) => this.el.querySelectorAll<HTMLElement>(q).forEach(f), o = cb.options;
    // ---- getting about
    all('#m-nav [data-page]', (b) => { const p = b.dataset.page as Page; b.onfocus = () => this.turn(p); b.onclick = () => { this.turn(p); this.enter(PHONE); }; });
    all('[data-back]', (b) => (b.onclick = () => this.back()));
    all('[data-to]', (b) => { b.onclick = b.onfocus = () => this.leaf(b.dataset.to!); });
    $('[data-do=go]').onclick = () => cb.go(); $('#m-restart').onclick = () => cb.restart();
    const tip = (e: Event) => { const id = (e.target as Element).closest?.('.sliders > *, .pickrow')?.querySelector('[aria-describedby]')?.getAttribute('aria-describedby') ?? (e.target as Element).getAttribute?.('aria-describedby'); $('#m-tip').textContent = id ? (document.getElementById(id)?.textContent ?? '') : ''; };
    this.el.addEventListener('focusin', tip); this.el.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse' && (e.target as Element).closest('.sliders')) tip(e); });
    document.addEventListener('keydown', (e) => this.key(e));
    document.addEventListener('pointerdown', () => this.pad(false));
    // ---- what the pages do
    all('[data-start]', (b) => (b.onclick = () => cb.start(b.dataset.start as Start)));
    all('[data-bike]', (b) => (b.onclick = () => cb.bike(+b.dataset.bike!)));
    all('[data-mode]', (b) => (b.onclick = () => cb.mode(b.dataset.mode as Mode)));
    all('[data-look]', (b) => (b.onclick = () => { const l = b.dataset.look as Look; if (l !== lookNow()) { setLook(l); cb.look(); } }));
    all('[data-garage]', (b) => (b.onclick = () => cb.garage()));
    const name0 = $<HTMLInputElement>('#with-name'), link0 = $<HTMLInputElement>('#with-link'); name0.value = localStorage.getItem('name') ?? '';
    $<HTMLFormElement>('#with-join').onsubmit = (e) => { e.preventDefault(); localStorage.setItem('name', name0.value.trim()); cb.join(link0.value, name0.value.trim()); };
    all('[data-lobby]', (b) => (b.onclick = () => cb.lobby(b.dataset.lobby as 'demo' | 'daily')));
    $<HTMLFormElement>('#srv-name').onsubmit = (e) => { e.preventDefault(); const n = $<HTMLInputElement>('#srv-name input').value.trim(); if (n) cb.online(n); };
    // ---- settings
    this.shows.push(prefsPanel($('#prefs')), prefsPanel($('#prefs3'), ['torque']),
      stepper($('#s-auto'), 'pref-auto', 'Gearbox', 'Automatic shifts for you. You can still shift by hand whenever you like.', [[false, 'Manual'], [true, 'Automatic']], () => o.auto, (v) => (o.auto = v)),
      stepper<Haunt>($('#s-game'), 'pref-ghost', 'Ghost', 'A see-through rider to race on timed runs. The fastest of the day needs a ride with friends; on your own it races your best.', [['best', 'Your best run'], ['day', "Today's fastest"], ['off', 'Off']], () => HAUNT.who, (v) => { HAUNT.who = v; saveHaunt(); cb.haunt(); }),
      stepper($('#s-game'), 'pref-damage', 'Crash damage', 'Bent bars pull to one side, broken levers brake badly, a smashed headlight goes dark. Back to start, a new run or the garage puts it right.', [[true, 'On'], [false, 'Off']], () => DAMAGE.on, (v) => { DAMAGE.on = v; localStorage.setItem('damage', `${+v}`); }),
      stepper($('#s-game'), 'pref-tricks', 'Trick scores', 'Points for wheelies, stoppies, slides, air, whips and flips. Different tricks close together multiply. Crash and the combo is gone.', [[true, 'On'], [false, 'Off']], () => STYLE.on, (v) => { STYLE.on = v; localStorage.setItem('tricks', `${+v}`); }),
      stepper<Hour>($('#s-world'), 'pref-time', 'Time of day', 'Your headlight comes on by itself when it gets dark.', Object.entries(TIMES) as [Hour, string][], () => TIME.choice, pickTime), musicPanel($('#s-music'), cb.music, (s) => cb.say(s)),
      weatherPanel($('#s-world')), stepper<number>($('#s-world'), 'pref-land', 'Land', 'Wild: rough trails with rocks, washouts, streams and puddles, some of them deep, and woods that change as you go. Original: smoother and simpler. Shared rides always use Wild.', [[2, 'Wild'], [1, 'Original']], () => LANDS.version, (v) => { pickLand(v); cb.land(); }), stepper($('#s-world'), 'pref-units', 'Units', 'For speed, distance and height, everywhere in the game.', [[false, 'Miles and feet'], [true, 'Kilometres and metres']], () => o.metric, (v) => { o.metric = v; this.today(); }),
      stepper($('#s-view'), 'pref-view', 'View', 'You can also change it while riding.', VIEWS.map((v, i) => [i, v.name] as [number, string]), () => o.view, (v) => (o.view = v)),
      stepper($('#sound'), 'pref-mute', 'Sound', 'Everything: engine, tyres, wind, water and weather.', [[true, 'On'], [false, 'Off']], () => o.sound, (v) => (o.sound = v)), soundPanel($('#sound'), cb.listen));
    lensPanel($('#lens')); trafficPanel($('#traffic'), cb.traffic); sightPanel($('#sight'), cb.sight); stepper($('#s-steady'), 'pref-steady', 'Smooth frame rate', 'Graphics V4 draws a little less sharply whenever your machine falls behind, and sharpens up again when it catches up.', [[true, 'On'], [false, 'Off']], () => GFX.steady, (v) => { GFX.steady = v; saveGraphics(); }); this.showDials = graphicsPanel($('#dials'), cb.look); this.markLook();
    // ---- real roads
    let name = ''; const map = (this.map = new MapPicker($<HTMLCanvasElement>('#pick'), () => (name = '')));
    const chips = (list: { name: string; lat: number; lon: number }[]) => $('#found').replaceChildren(...list.map((p) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = p.name; b.onclick = () => { map.go(p); name = p.name === VERMONT.name ? p.name : p.name.split(',')[0]; }; return b; }));
    const presets = PLACES.map(([n, lat, lon]) => ({ name: n, lat, lon })); chips(presets); map.go(presets[0]); name = presets[0].name;
    $('#again').onclick = () => cb.again();
    all('[data-z]', (b) => (b.onclick = () => map.zoomBy(+b.dataset.z!)));
    stepper($('#size'), 'pref-size', 'Area', 'The orange square is downloaded ahead while you ride, and the map keeps loading past its edge.', [4096, 8192, 16384, 24576, 32768].map((n) => [n, `${Math.round(n / 1000)} km`] as [number, string]), () => map.size, (v) => { map.size = v; map.fit(); });
    $<HTMLFormElement>('#find').onsubmit = async (e) => {
      e.preventDefault();
      const q = $<HTMLInputElement>('#find-q').value.trim(); if (!q) return chips(presets);
      this.say('Searching');
      try {
        const list = await findPlace(q);
        this.say(list.length ? '' : 'Nothing found. Try a nearby town, or coordinates.');
        if (list.length) { chips(list); map.go(list[0]); name = list[0].name.split(',')[0]; }
      } catch { this.say('Place search is not answering. You can still drag the map or type coordinates.'); }
    };
    $('#build').onclick = () => cb.place({ ...(name === VERMONT.name ? { heading: VERMONT.heading } : {}), ...map.center, size: map.size, name: name || `${map.center.lat.toFixed(3)}, ${map.center.lon.toFixed(3)}` });
    this.hills(); this.pad(false); setInterval(() => { if (this.open && this.at === 'daily') this.today(); }, 20000);
  }

  // ---------------------------------------------------------- getting about
  private get nav() { return this.el.querySelector<HTMLElement>('#m-nav')!; }
  private get now() { return this.el.querySelector<HTMLElement>(`.page[data-page=${this.at}]`)!; }
  /** Show a page beside the menu. */
  turn(p: Page) {
    this.at = p; this.el.dataset.at = p;
    this.el.querySelectorAll<HTMLElement>('.page').forEach((e) => (e.hidden = e.dataset.page !== p));
    this.nav.querySelectorAll<HTMLElement>('[data-page]').forEach((b) => (b.dataset.page === p ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    this.el.querySelector('#m-pages')!.scrollTop = 0;
    if (p === 'daily') { this.today(); this.cb.daily(); } if (p === 'roads') this.map.fit(); if (p === 'settings') this.leaf(this.tab);
  }
  /** Step into the page. On a narrow screen it takes the menu's place. */
  private enter(quiet = false) {
    this.el.classList.add('deep'); if (quiet) return;
    const p = this.now, on = p.querySelector<HTMLElement>('[role=tab].on'), first = on ?? spots(p).find((e) => !e.matches('.back')); first?.focus({ preventScroll: true });
  }
  private back() {
    if (this.el.classList.contains('invited')) return;
    const here = this.nav.querySelector<HTMLElement>(`[data-page=${this.at}]`)!, inside = this.el.classList.contains('deep') || this.now.contains(document.activeElement);
    if (inside) { this.el.classList.remove('deep'); here.focus({ preventScroll: true }); } else if (!this.home) this.cb.go();
  }
  /** Show one tab of the settings. */
  private leaf(t: string) {
    if (t !== this.tab) this.el.querySelector('#m-tip')!.textContent = ''; this.tab = t; this.shows.forEach((f) => f());
    this.el.querySelectorAll<HTMLElement>('.tab').forEach((e) => (e.hidden = e.dataset.tab !== t));
    this.el.querySelectorAll<HTMLElement>('[data-to]').forEach((b) => { const on = b.dataset.to === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', `${on}`); });
  }
  private move(m: Press) {
    const shop = document.getElementById('garage')!; if (!shop.hidden) { if (m === 'up' || m === 'down' || m === 'left' || m === 'right') step(shop, m); return; }
    const a = document.activeElement as HTMLElement | null, p = this.now;
    if (m === 'prev' || m === 'next') { if (this.at !== 'settings') return; const i = TABS.findIndex(([k]) => k === this.tab), t = TABS[(i + (m === 'next' ? 1 : TABS.length - 1)) % TABS.length][0]; this.el.querySelector<HTMLElement>(`[data-to=${t}]`)!.focus(); return; }
    if (m !== 'up' && m !== 'down' && m !== 'left' && m !== 'right') return;
    if (p.contains(a)) { if (!step(p, m) && m === 'left') this.back(); return; }
    if (m === 'right' && this.nav.contains(a) && a!.dataset.page) return this.enter();
    if (this.nav.contains(a)) step(this.nav, m); else (this.nav.querySelector<HTMLElement>('[aria-current]') ?? spots(this.nav)[0])?.focus();
  }
  /** Keys belong to the menu while it's open, and never reach the bike. */
  private key(e: KeyboardEvent) {
    const shop = !document.getElementById('garage')!.hidden, wait = !document.getElementById('loading')!.hidden;
    if ((!this.open && !shop) || wait || e.metaKey || e.ctrlKey || e.altKey) return;
    const m = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as Record<string, Press>)[e.code], t = e.target as HTMLElement, typing = t instanceof HTMLInputElement && !['range', 'color', 'checkbox'].includes(t.type);
    if (shop && !m && !['Enter', 'Space', 'Tab'].includes(e.code)) return; // Esc and I close it
    e.stopPropagation(); this.pad(false); if (e.defaultPrevented) return; // the map moved itself
    if (typing && (m === 'left' || m === 'right')) return;
    if (m) { e.preventDefault(); this.move(m); }
    else if (e.code === 'Escape' || (e.code === 'Backspace' && !typing)) { e.preventDefault(); this.back(); }
    else if (e.code === 'KeyP' && !typing && !this.home) this.cb.go();
    else if (e.code === 'Enter' && (t === document.body || t === this.el)) this.move('down');
  }
  /** The same, from a controller. */
  press(p: Press) {
    this.pad(true); const shop = document.getElementById('garage')!;
    if (p === 'ok') { const a = document.activeElement as HTMLElement | null; if (a && a !== document.body) { if (a.matches('.stepper')) step(this.now, 'right'); else a.click(); } else this.move('down'); }
    else if (!shop.hidden) { if (p === 'back' || p === 'menu') shop.querySelector<HTMLElement>('[data-do=done]')!.click(); else this.move(p); }
    else if (p === 'back') this.back(); else if (p === 'menu') { if (!this.home) this.cb.go(); } else this.move(p);
  }
  private hints = '';
  private pad(on: boolean) {
    const k = on ? 'pad' : 'keys'; if (k === this.hints) return; this.hints = k;
    this.el.querySelector('#m-keys')!.innerHTML = PHONE ? '' : (on ? [['A', 'Select'], ['B', 'Back']] : [['↑ ↓', 'Move'], ['Enter', 'Select'], ['Esc', 'Back']]).map(([c, n]) => `<span><kbd>${c}</kbd>${n}</span>`).join('');
  }

  // ------------------------------------------------------------- the pages
  /** The daily challenge, as it stands. Give it a board when times are shared. */
  today(me = this.me, shared = this.shared) {
    this.me = me; this.shared = shared; const s = sheet();
    dailyPage(this.el.querySelector('.page[data-page=daily]')!, this.cb.options.metric, me, shared); this.nav.querySelector('small')!.textContent = `${s.name}, ${s.what.toLowerCase()}`;
  }
  /** The hills you've saved, ready to ride. */
  hills() { this.el.querySelector('#mine')!.replaceChildren(...myHills().map((d) => { const b = document.createElement('button'), n = document.createElement('b'); b.type = 'button'; n.textContent = d.name; b.append(n); b.onclick = () => this.cb.own(d); return b; })); }
  /** Opened from a ride link: all that's left is a name. */
  invite(link: string) { this.el.classList.add('invited', 'deep'); this.turn('online'); this.el.querySelector<HTMLInputElement>('#with-link')!.value = link; this.el.querySelector('#with-how')!.textContent = "You're invited to a ride. Pick a name and join."; if (!PHONE) this.el.querySelector<HTMLElement>('#with-name')!.focus({ preventScroll: true }); }
  /** Who is on an always-on server, and where. */
  server(s: { on: boolean; connected: boolean; name: string; collide: boolean; people: { id: number; name: string; colour: string; at: string; place?: string; far?: number; here: boolean }[] }) {
    const $ = <T extends HTMLElement>(q: string) => this.el.querySelector<T>(q)!, make = (tag: string, text = '') => { const e = document.createElement(tag); e.textContent = text; return e; }, km = this.cb.options.metric, n = s.people.length, riding = (k: string) => { const c = s.people.filter((p) => p.at === k).length; return c ? `${c} riding` : 'Nobody here yet'; };
    $('#srv').hidden = false; $('#with-join').hidden = $('#with-how').hidden = $('#with-now').hidden = true; $('#srv-on').hidden = !s.connected; if (!s.on) this.shared = undefined;
    $('#srv-state').textContent = !s.on ? 'You are riding offline. Go online to see other riders and share your times.' : !s.connected ? 'Connecting' : n ? `${n} other ${n === 1 ? 'rider' : 'riders'} online. Go where someone is riding and you'll see each other.` : "You're online. Nobody else is, yet.";
    this.nav.querySelector('[data-page=online]')!.innerHTML = `Ride together${s.connected && n ? `<small>${n} online</small>` : ''}`;
    $('[data-lobby=demo]').previousElementSibling!.textContent = `${riding('demo')}. ${s.collide ? 'Bikes can hit each other' : 'Bikes pass through each other'}`; $('[data-lobby=daily]').previousElementSibling!.textContent = `${riding('daily')}. Bikes pass through each other`;
    $('#srv-roads').textContent = 'On real roads you see anyone riding within about 2 miles of you.'.replace('2 miles', km ? '4 km' : '2 miles');
    $('#srv-who').replaceChildren(...[...s.people].sort((a, b) => +b.here - +a.here || (a.far ?? 1e9) - (b.far ?? 1e9)).map((p) => {
      const row = make('div'), d = make('i'), far = p.far === undefined || p.far > 1e5 ? '' : `, ${km ? `${(p.far / 1000).toFixed(1)} km` : `${(p.far / 1609).toFixed(1)} mi`} away`; d.style.background = p.colour;
      row.append(d, make('span', `${p.name}, ${{ '': 'looking around', demo: 'on the test track', daily: 'on the daily challenge', mountain: 'on the mountain', endless: 'on the endless road', hill: 'on a hill', place: `${p.place ?? 'on real roads'}${far}` }[p.at] ?? ''}`));
      if (p.at) { const b = make('button', 'Ride to them') as HTMLButtonElement; b.type = 'button'; b.onclick = () => this.cb.meet(p.id); row.append(b); } return row;
    }));
    const name = $<HTMLInputElement>('#srv-name input'); if (document.activeElement !== name) name.value = s.name; const go = $<HTMLButtonElement>('#srv-go'); go.textContent = s.on ? 'Go offline' : 'Go online'; go.onclick = () => (s.on ? this.cb.leave() : this.cb.online(name.value.trim()));
  }
  /** Who is on the ride. */
  company(g: { on: boolean; connected: boolean; host: boolean; links: string[]; people: { id: number; name: string; host: boolean; here: boolean; colour: string }[] }) {
    const $ = <T extends HTMLElement>(q: string) => this.el.querySelector<T>(q)!, make = (tag: string, text: string) => { const e = document.createElement(tag); e.textContent = text; return e; };
    $('#srv').hidden = true; $('#with-join').hidden = $('#with-how').hidden = g.on; $('#with-now').hidden = !g.on;
    if (!g.on) { this.shared = undefined; return; }
    this.el.classList.remove('invited');
    $('#with-state').textContent = !g.connected ? 'Connecting' : `${g.people.length ? `Riding with ${g.people.length}` : 'Nobody else is here yet'}. ${g.host ? 'You are the host: wherever you go, everyone goes.' : 'The host picks where to ride.'}`;
    $('#with-who').replaceChildren(...g.people.map((p) => {
      const row = make('div', ''), d = make('i', ''); d.style.background = p.colour; row.append(d, make('span', `${p.name}${p.host ? ', host' : ''}${p.here ? '' : ', riding somewhere else'}`));
      if (p.here) { const b = make('button', 'Ride to them') as HTMLButtonElement; b.type = 'button'; b.onclick = () => this.cb.visit(p.id); row.append(b); }
      return row;
    }));
    const copy = g.links.map((l) => { const b = make('button', `Copy link: ${new URL(l).host}`) as HTMLButtonElement; b.type = 'button'; b.onclick = () => { void this.copy(l, b); }; return b; }), out = make('button', 'Leave the ride') as HTMLButtonElement;
    out.type = 'button'; out.onclick = () => this.cb.leave(); $('#with-do').replaceChildren(...copy, out);
  }
  private async copy(l: string, b: HTMLButtonElement) { try { await navigator.clipboard.writeText(l); b.textContent = 'Copied. Send it to your friends'; } catch { prompt('Copy this link', l); } }
  /** The last real place ridden, offered again. */
  last(p?: { name: string }) { const b = this.el.querySelector<HTMLElement>('#again')!; b.hidden = !p; if (p) b.textContent = `Back to ${p.name}`; }

  show(on: boolean) {
    this.el.hidden = !on; if (!on) { this.home = false; (document.activeElement as HTMLElement | null)?.blur(); return; }
    this.el.classList.toggle('paused', !this.home); if (!this.el.classList.contains('invited')) this.el.classList.remove('deep');
    this.shows.forEach((f) => f()); this.turn(this.at);
    if (!PHONE) this.nav.querySelector<HTMLElement>(this.home ? '[data-page=daily]' : '[data-do=go]')!.focus({ preventScroll: true });
  }
  /** Progress or a problem, next to the map. */
  say(s: string) { this.el.querySelector('#place-msg')!.textContent = s; }
  /** Where you are, and what starting again means there. */
  markWorld(kind: Start | 'place', name: string, again: string) {
    this.el.querySelectorAll<HTMLElement>('.tile').forEach((b) => b.classList.toggle('on', b.dataset.start === kind));
    this.el.querySelector('#m-where')!.textContent = name; this.el.querySelector('#m-restart')!.textContent = again;
  }
  /** Show which way of riding is on, and its controls. */
  markMode(m: Mode) {
    this.el.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => { const on = b.dataset.mode === m; b.classList.toggle('on', on); b.setAttribute('aria-pressed', `${on}`); });
    this.el.querySelectorAll<HTMLElement>('[data-for]').forEach((e) => (e.hidden = e.dataset.for !== m)); this.shows.forEach((f) => f());
  }
  /** Show which graphics are on, and their sliders with them. */
  markLook() {
    this.el.querySelectorAll<HTMLElement>('[data-look]').forEach((b) => { const on = b.dataset.look === lookNow(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', `${on}`); });
    this.el.querySelector<HTMLElement>('#dials')!.hidden = !GFX.on; this.el.querySelector<HTMLElement>('#s-steady')!.hidden = !GFX.next; this.showDials();
  }
  mark(bike: number) { this.el.querySelectorAll<HTMLElement>('[data-bike]').forEach((b) => { const on = +b.dataset.bike! === bike; b.classList.toggle('on', on); b.setAttribute('aria-pressed', `${on}`); }); }
}
