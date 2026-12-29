import type { PerspectiveCamera } from 'three';
import type { Press } from '../input/input';
import type { Traffic } from '../traffic/traffic';
import { CAMERAS, Crew, type Land, type Watch } from './shots';
import type { CarShot, Shot, Tape } from './tape';

/** Speeds, slowest last. Auto runs at full speed and slows for jumps and crashes. */
const PACES: [number, string][] = [[0, 'Auto'], [1, 'Normal'], [0.5, '½'], [0.25, '¼'], [0.1, '1/10']];
/** Seconds shown when there's no particular run to watch. */
const RECENT = 45;
const time = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/** Watching what was just ridden: play, pause, slow down, and pick a camera. */
export class Replay {
  private el = document.getElementById('replay')!;
  private crew: Crew;
  private t = 0; private a = 0; private b = 0;
  private playing = true; private pace = 0; private slow = 1; private cam = 0; private idle = 0; private seeking = false;
  private live: CarShot[] = [];
  get open() { return !this.el.hidden; }
  get watch(): Watch { return CAMERAS[this.cam]; }
  /** Now, in tape time. */
  get at() { return this.t; }
  /** How fast time is passing, 0 while paused. */
  get rate() { return this.playing && !this.seeking ? PACES[this.pace][0] || this.slow : 0; }

  constructor(private tape: Tape, camera: PerspectiveCamera, land: Land, private hooks: { closed: () => void; traffic: () => Traffic | undefined }) {
    this.crew = new Crew(camera, tape, land);
    const $ = <T extends HTMLElement>(q: string) => this.el.querySelector<T>(q)!, bar = $<HTMLInputElement>('input');
    bar.oninput = () => { this.seeking = true; this.jump(+bar.value); }; bar.onchange = () => { this.seeking = false; bar.blur(); };
    for (const [k, f] of [['play', () => this.play()], ['pace', () => this.faster(1)], ['cam', () => this.next()], ['done', () => this.close()]] as const) $(`[data-r=${k}]`).onclick = (e) => { (e.currentTarget as HTMLElement).blur(); f(); };
    for (const n of ['pointermove', 'pointerdown', 'keydown'] as const) addEventListener(n, () => (this.idle = 0));
    addEventListener('keydown', (e) => {
      if (!this.open || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLButtonElement && ['Space', 'Enter'].includes(e.code)) return e.stopImmediatePropagation(); // presses the button itself
      const f = ({ Space: () => this.play(), ArrowLeft: () => this.jump(this.t - 2), ArrowRight: () => this.jump(this.t + 2), ArrowUp: () => this.faster(-1), ArrowDown: () => this.faster(1), Comma: () => this.nudge(-1), Period: () => this.nudge(1), KeyV: () => this.next(), Digit2: () => this.close(), Enter: () => this.close(), Escape: () => this.close(), KeyP: () => this.close() } as Record<string, () => void>)[e.code];
      e.stopImmediatePropagation(); if (f) { e.preventDefault(); if (!e.repeat || /Arrow|Comma|Period/.test(e.code)) f(); } // none of it reaches the bike
    }, true);
  }

  /** Start watching. `from`: where on the tape, or else the last little while. */
  show(from?: number) {
    if (this.tape.empty) return false;
    this.b = this.tape.end; this.a = Math.max(this.tape.start, from ?? Math.max(this.b - RECENT, 0)); if (this.b - this.a < 0.5) return false;
    // With nothing in particular picked, open just before the last thing that happened.
    const last = from === undefined ? this.tape.marks.filter((m) => m.t > this.a).pop() : undefined;
    this.live = this.save(); this.el.hidden = false; document.body.classList.add('replaying'); this.playing = true; this.seeking = false; this.slow = 1; this.idle = 0; this.crew.yaw = this.crew.pitch = 0;
    this.jump(last ? last.t - last.long - 5 : this.a); this.label(); return true;
  }
  close() { if (!this.open) return; this.put(this.live, 0); this.live = []; this.el.hidden = true; document.body.classList.remove('replaying'); this.hooks.closed(); }
  drag(dx: number, dy: number) { this.crew.yaw -= dx * 0.005; this.crew.pitch = Math.max(-0.4, Math.min(1.2, this.crew.pitch + dy * 0.004)); }
  /** From a controller. */
  press(p: Press) { this.idle = 0; ({ ok: () => this.play(), left: () => this.jump(this.t - 2), right: () => this.jump(this.t + 2), up: () => this.faster(-1), down: () => this.faster(1), prev: () => this.next(-1), next: () => this.next(), back: () => this.close(), menu: () => this.close() })[p](); }

  /** Call once a frame. Moves time on and gives what to draw. */
  step(dt: number): Shot | undefined {
    if (this.playing && !this.seeking) {
      // Ease into and out of slow motion, or it reads as a stutter.
      const near = this.tape.marks.some((m) => (m.kind === 'crash' ? this.t > m.t - 0.5 && this.t < m.t + 1.3 : m.long > 0.8 && this.t > m.t - m.long * 0.8 && this.t < m.t - m.long * 0.15));
      this.slow += ((near ? 0.22 : 1) - this.slow) * (1 - Math.exp(-dt * 7)); this.t += dt * this.rate;
      if (this.t >= this.b) { this.t = this.b; this.playing = false; this.idle = 0; this.label(); }
    }
    const bar = this.el.querySelector('input')!; if (!this.seeking) bar.value = `${this.t}`;
    this.el.querySelector('output')!.textContent = `${time(this.t - this.a)} / ${time(this.b - this.a)}`;
    this.el.classList.toggle('idle', this.playing && !this.seeking && (this.idle += dt) > 2.6);
    const c = this.tape.cars(this.t); if (c) this.put(c.list, c.late);
    return this.tape.at(this.t);
  }
  /** Point the camera. Not for the views ridden with, which the game's own camera does. */
  aim(s: Shot, dt: number) { this.crew.shoot(this.watch, this.t, s, dt); }

  private play() { if (!this.playing && this.t >= this.b - 0.05) this.jump(this.a); this.playing = !this.playing; this.label(); }
  private jump(t: number) { this.t = Math.max(this.a, Math.min(this.b, t)); this.crew.cut(); }
  private nudge(way: number) { this.playing = false; this.t = Math.max(this.a, Math.min(this.b, this.t + way / 60)); this.label(); }
  private faster(by: number) { this.pace = Math.max(0, Math.min(PACES.length - 1, by > 0 && this.pace === PACES.length - 1 ? 0 : this.pace + by)); this.label(); }
  private next(by = 1) { this.cam = (this.cam + by + CAMERAS.length) % CAMERAS.length; this.crew.yaw = this.crew.pitch = 0; this.crew.cut(); this.label(); }
  private label() {
    const $ = (q: string) => this.el.querySelector<HTMLElement>(q)!, bar = this.el.querySelector('input')!; bar.min = `${this.a}`; bar.max = `${this.b}`; bar.value = `${this.t}`;
    $('[data-r=play] span').textContent = this.playing ? 'Pause' : 'Play'; $('[data-r=pace] b').textContent = PACES[this.pace][1]; $('[data-r=cam] b').textContent = this.watch;
    // Where the jumps and crashes are, over the bar.
    $('.marks').replaceChildren(...this.tape.marks.filter((m) => m.t > this.a && (m.kind === 'crash' || m.long > 0.8)).map((m) => { const i = document.createElement('i'); i.className = m.kind; i.style.left = `${((m.t - this.a) / (this.b - this.a)) * 100}%`; return i; }));
  }

  // ---- traffic was moving too: put it where it was, and back again after
  private save(): CarShot[] { return (this.hooks.traffic()?.cars ?? []).filter((c) => c.live).map((car) => { const m = car.mover; return { car, x: m.x, z: m.z, tx: m.tx, tz: m.tz, vx: m.vx, vz: m.vz, rolled: car.rolled, steer: car.steer, braking: car.braking }; }); }
  private put(list: CarShot[], late: number) {
    for (const c of this.hooks.traffic()?.cars ?? []) c.live = false;
    for (const s of list) { const m = s.car.mover; s.car.live = true; m.x = s.x + s.vx * late; m.z = s.z + s.vz * late; m.tx = s.tx; m.tz = s.tz; m.vx = s.vx; m.vz = s.vz; s.car.rolled = s.rolled + Math.hypot(s.vx, s.vz) * late; s.car.steer = s.steer; s.car.braking = s.braking; }
  }
}
