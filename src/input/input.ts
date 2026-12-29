import { approach, clamp } from '../physics/math';
import { Notches } from './notches';
import { neutralInput, type RiderInput } from '../physics/rider';

export type Action = 'shiftUp' | 'shiftDown' | 'remount' | 'restart' | 'camera' | 'editor' | 'bike' | 'menu' | 'mute' | 'tune' | 'units' | 'pickUp' | 'mode' | 'starter' | 'auto' | 'telemetry' | 'neutral' | 'map' | 'look' | 'race' | 'garage' | 'newHill' | 'flip' | 'replay' | 'night' | 'song';

/** A controller button, as menus see it. */
export type Press = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'menu' | 'prev' | 'next';

/** Rebind here. Values are KeyboardEvent.code. */
export const KEYS = {
  throttle: ['KeyW'], frontBrake: ['KeyS'], rearBrake: ['Space'], clutch: ['ShiftLeft', 'ShiftRight'],
  left: ['KeyA'], right: ['KeyD'],
  leanLeft: ['ArrowLeft'], leanRight: ['ArrowRight'], leanFwd: ['ArrowUp'], leanBack: ['ArrowDown'],
  crouch: ['KeyC'], half: ['KeyF'],
};
const ACTIONS: Record<string, Action> = {
  KeyE: 'shiftUp', KeyQ: 'shiftDown', KeyR: 'remount', Backspace: 'restart', KeyV: 'camera', Tab: 'editor', KeyB: 'bike',
  Escape: 'menu', KeyP: 'menu', KeyM: 'mute', KeyG: 'tune', KeyU: 'units', KeyX: 'starter', KeyT: 'auto', KeyL: 'telemetry', KeyN: 'neutral', KeyY: 'pickUp', KeyH: 'mode', KeyK: 'map', KeyJ: 'look', KeyO: 'race', KeyI: 'garage', Enter: 'newHill', Digit1: 'flip', Digit2: 'replay', Digit3: 'night', Digit4: 'song',
};
const PAD_ACTIONS: [number, Action][] = [[1, 'shiftUp'], [2, 'shiftDown'], [3, 'remount'], [8, 'restart'], [9, 'menu'], [11, 'camera'], [12, 'night'], [13, 'replay'], [15, 'song']];

/** Keyboard + gamepad to smoothed rider intent. */
export class Input {
  readonly rider: RiderInput = neutralInput();
  standing = false;
  usingPad = false;
  /** What a phone's on-screen controls are asking for. Stays at zero without them. */
  readonly touch = { throttle: 0, brake: 0, rear: 0, steer: 0, leanX: 0, leanY: 0, crouch: false };
  private down = new Set<string>();
  private lean = new Notches();
  private padPrev: boolean[] = [];

  constructor(private onAction: (a: Action) => void) {
    addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLInputElement && t.type !== 'range' && t.type !== 'checkbox') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (t instanceof HTMLInputElement && t.type === 'range' && e.code.startsWith('Arrow')) return; // moves the slider
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code)) e.preventDefault();
      this.syncShift(e);
      if (e.repeat) return;
      this.down.add(e.code);
      this.usingPad = false;
      if (e.code === 'KeyZ') this.standing = !this.standing;
      const a = ACTIONS[e.code];
      if (a) this.onAction(a);
    });
    addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.syncShift(e);
      if (e.key === 'Meta') this.down.clear(); // macOS drops keyups while Cmd is held
    });
    addEventListener('blur', () => this.down.clear());
  }

  /** Browsers can lose a Shift keyup, which would leave the clutch pulled in. */
  private syncShift(e: KeyboardEvent) {
    if (!e.shiftKey && !e.code.startsWith('Shift')) { this.down.delete('ShiftLeft'); this.down.delete('ShiftRight'); }
  }

  held(name: keyof typeof KEYS) { return KEYS[name].some((k) => this.down.has(k)); }
  key(code: string) { return this.down.has(code); }

  private aim?: Press; private again = 0;
  /** What the controller asks of a menu, once per press. Holding a direction repeats it. */
  menuPad(now = performance.now()): Press | undefined {
    const pad = navigator.getGamepads?.().find((p) => p && p.mapping === 'standard'); if (!pad) return undefined;
    const was = this.padPrev, on = (this.padPrev = pad.buttons.map((b) => b.pressed)), [x = 0, y = 0] = pad.axes;
    for (const [i, c] of [[0, 'ok'], [1, 'back'], [9, 'menu'], [4, 'prev'], [5, 'next']] as const) if (on[i] && !was[i]) { this.usingPad = true; return c; }
    const aim: Press | undefined = on[12] || y < -0.6 ? 'up' : on[13] || y > 0.6 ? 'down' : on[14] || x < -0.6 ? 'left' : on[15] || x > 0.6 ? 'right' : undefined, fresh = aim !== this.aim;
    this.aim = aim; if (!aim || (!fresh && now < this.again)) return undefined;
    this.again = now + (fresh ? 380 : 95); this.usingPad = true; return aim;
  }

  update(dt: number) {
    const r = this.rider, on = (k: keyof typeof KEYS) => (this.held(k) ? 1 : 0);
    // Keys are switches; hands are not. Ramp like a wrist and fingers would.
    const part = this.held('half') ? 0.45 : 1;
    let throttle = on('throttle') * part, front = on('frontBrake') * part, rear = on('rearBrake'), clutch = on('clutch');
    this.lean.update(dt, this.held('leanLeft'), this.held('leanRight'));
    let steer = on('right') - on('left'), lx = this.lean.value, ly = on('leanFwd') - on('leanBack');
    let crouch = !!on('crouch'), analog = false;

    const t = this.touch;
    throttle = Math.max(throttle, t.throttle); front = Math.max(front, t.brake); rear = Math.max(rear, t.rear);
    steer = clamp(steer + t.steer, -1, 1); lx = clamp(lx + t.leanX, -1, 1); ly = clamp(ly + t.leanY, -1, 1); crouch ||= t.crouch;

    const pad = navigator.getGamepads?.().find((p) => p && p.mapping === 'standard');
    if (pad) {
      const dz = (v: number) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
      const b = (i: number) => pad.buttons[i]?.value ?? 0;
      if (pad.axes.some((v) => Math.abs(v) > 0.25) || pad.buttons.some((x) => x.pressed)) this.usingPad = true;
      if (this.usingPad) {
        analog = true;
        throttle = Math.max(throttle, b(7)); front = Math.max(front, b(6)); rear = Math.max(rear, b(0)); clutch = Math.max(clutch, b(4));
        const s = dz(pad.axes[0]);
        steer = clamp(steer + Math.sign(s) * Math.abs(s) ** 1.4, -1, 1);
        lx = clamp(lx + dz(pad.axes[2]), -1, 1); ly = clamp(ly - dz(pad.axes[3]), -1, 1);
        crouch ||= b(5) > 0.5;
      }
      PAD_ACTIONS.forEach(([i, a]) => { const p = !!pad.buttons[i]?.pressed; if (p && !this.padPrev[i]) this.onAction(a); this.padPrev[i] = p; }); this.padPrev[0] = !!pad.buttons[0]?.pressed;
    }

    const k = analog ? 4 : 1;
    r.throttle = approach(r.throttle, throttle, dt * k * (throttle > r.throttle ? 2.8 : 9));
    r.frontBrake = approach(r.frontBrake, front, dt * k * (front > r.frontBrake ? 3 : 9));
    r.rearBrake = approach(r.rearBrake, rear, dt * k * (rear > r.rearBrake ? 5 : 10));
    r.clutch = approach(r.clutch, clutch, dt * k * (clutch > r.clutch ? 14 : 7));
    r.steer = approach(r.steer, steer, dt * k * (steer === 0 || steer * r.steer < 0 ? 9 : 8));
    r.leanX = approach(r.leanX, lx, dt * k * 5);
    r.leanY = approach(r.leanY, ly, dt * k * 5);
    r.crouch = crouch;
    r.standing = this.standing;
  }
  release() { this.down.clear(); Object.assign(this.touch, { throttle: 0, brake: 0, rear: 0, steer: 0, leanX: 0, leanY: 0, crouch: false }); this.lean.reset(); Object.assign(this.rider, neutralInput()); }
}
