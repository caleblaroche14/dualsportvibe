import { BARS } from '../physics/rider';
import GUI from 'lil-gui';
import type { Motorcycle } from '../physics/motorcycle';

/** Live physics tuning. Values write straight into the running bike's spec. */
export function buildTuning(b: Motorcycle, game: { timeScale: number }) {
  const gui = new GUI({ title: `Tune ${b.spec.name}`, width: 270 });
  gui.add(game, 'timeScale', 0.1, 1, 0.05).name('Time scale');
  gui.add(b, 'gripScale', 0.3, 1.8, 0.05).name('Grip');
  gui.add(b.spec, 'mass', 90, 260, 1).name('Bike mass kg');
  gui.add(b.spec.rider, 'mass', 45, 130, 1).name('Rider mass kg');
  for (const [name, w] of [['Fork', b.spec.front], ['Shock', b.spec.rear]] as const) {
    const f = gui.addFolder(name);
    f.add(w, 'springK', 4000, 40000, 100).name('Spring N/m');
    f.add(w, 'preload', 0, 600, 10).name('Preload N');
    f.add(w, 'compC', 100, 2500, 10).name('Compression');
    f.add(w, 'rebC', 100, 3000, 10).name('Rebound');
    f.add(w, 'maxBrake', 100, 1200, 10).name('Brake Nm');
  }
  const d = gui.addFolder('Drivetrain');
  d.add(b.spec.engine, 'final', 2, 4.5, 0.01).name('Final drive');
  d.add(b.spec.engine, 'inertia', 0.005, 0.05, 0.001).name('Crank inertia');
  const a = gui.addFolder('Rider help');
  for (const k of ['balance', 'brakes', 'throttle', 'autoClutch', 'autoShift'] as const) a.add(b.assists, k).name(k === 'balance' ? 'countersteer for me' : k);
  a.add(b.assists, 'air', 0, 1.5, 0.05).name('air control');
  const st = gui.addFolder('Steering');
  st.add(BARS, 'force', 5, 80, 1).name('push N m');
  st.add(BARS, 'reach', 0.1, 0.7, 0.05).name('reach rad');
  st.add(BARS, 'hands', 0, 15, 0.5).name('hand drag');
  return gui;
}
