import type { Action, Input } from './input';
import { clamp } from '../physics/math';

/** On-screen controls for phones. They feed the same inputs as the keys and the gamepad. */
export function touchControls(input: Input, act: (a: Action) => void) {
  document.documentElement.classList.add('phone');
  const el = document.createElement('div'), t = input.touch;
  el.id = 'touch';
  el.innerHTML = `<div class="t-left"><div class="t-lean" data-pad="lean"><i></i><span>Lean</span></div><div class="t-steer" data-pad="steer"><b data-side="-1"><svg viewBox="0 0 24 24" width="30" fill="currentColor" aria-hidden="true"><path d="M17 3 5 12l12 9z"/></svg></b><b data-side="1"><svg viewBox="0 0 24 24" width="30" fill="currentColor" aria-hidden="true"><path d="M7 3l12 9-12 9z"/></svg></b></div></div>
    <div class="t-right"><button type="button" class="t-hop" data-pad="hop">Hop</button><button type="button" class="t-skid" data-pad="skid">Skid</button><button type="button" class="t-up" data-act="shiftUp">Gear +</button><button type="button" class="t-down" data-act="shiftDown">Gear −</button><div class="t-brake" data-pad="brake"><span>Brake</span></div><div class="t-gas" data-pad="gas"><span>Gas</span></div></div>`;
  document.getElementById('hud')!.append(el);
  addEventListener('contextmenu', (e) => { if ((e.target as Element).closest?.('#touch')) e.preventDefault(); });

  /** Follows one finger on one control. `f` gets its place on the control, each way 0..1 from the top left, or nothing when it lets go. */
  const pad = (name: string, f: (p: HTMLElement, x?: number, y?: number) => void) => {
    const p = el.querySelector<HTMLElement>(`[data-pad=${name}]`)!; let finger = -1;
    const at = (e: PointerEvent) => { const r = p.getBoundingClientRect(); f(p, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); };
    const off = (e?: PointerEvent) => { if (e && e.pointerId !== finger) return; finger = -1; p.classList.remove('held'); f(p); };
    p.addEventListener('pointerdown', (e) => { e.preventDefault(); if (finger >= 0) return; finger = e.pointerId; p.setPointerCapture(finger); p.classList.add('held'); at(e); });
    p.addEventListener('pointermove', (e) => { if (e.pointerId === finger) at(e); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) p.addEventListener(n, off);
    addEventListener('blur', () => off());
  };
  // Higher up the pedal is more. A thumb resting low on it gives about a third.
  const lever = (set: (v: number) => void) => (p: HTMLElement, _x?: number, y?: number) => { const v = y === undefined ? 0 : clamp(1.15 - y, 0.3, 1); set(v); p.style.setProperty('--v', `${v}`); };
  pad('gas', lever((v) => (t.throttle = v)));
  pad('brake', lever((v) => (t.brake = v)));
  // Slide between the two arrows without lifting. Further out is harder.
  pad('steer', (p, x) => {
    const d = x === undefined ? 0 : (x - 0.5) * 2;
    t.steer = Math.abs(d) < 0.06 ? 0 : Math.sign(d) * clamp(Math.abs(d) * 1.5, 0.35, 1);
    p.querySelectorAll<HTMLElement>('b').forEach((b) => b.classList.toggle('on', Math.sign(t.steer) === +b.dataset.side!));
  });
  pad('lean', (p, x = 0.5, y = 0.5) => {
    const far = (v: number) => { const d = clamp((v - 0.5) * 2.4, -1, 1); return Math.abs(d) < 0.15 ? 0 : d; };
    t.leanX = far(x); t.leanY = -far(y);
    p.style.setProperty('--x', `${t.leanX * 24}px`); p.style.setProperty('--y', `${-t.leanY * 24}px`);
  });
  pad('skid', (_p, x) => (t.rear = x === undefined ? 0 : 1));
  pad('hop', (_p, x) => (t.crouch = x !== undefined));
  el.querySelectorAll<HTMLElement>('[data-act]').forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); act(b.dataset.act as Action); }));

  const quick = document.getElementById('quick')!, menu = document.createElement('button');
  menu.type = 'button'; menu.textContent = 'Menu'; menu.onclick = () => { menu.blur(); act('menu'); };
  quick.prepend(menu);
  document.getElementById('hint')!.addEventListener('click', () => act('starter'));
}
