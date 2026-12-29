import * as THREE from 'three';
import { enhance } from '../graphics/materials';
import type { BikeSpec, WheelSpec } from '../physics/specs';
import type { Pose } from './pose';

type V = [number, number, number];
const UP = new THREE.Vector3(0, 1, 0);

/** Procedural motorcycle, built in the bike frame from specs.ts. */
export class BikeModel {
  readonly root = new THREE.Group();
  /** Grip centres in chassis space, updated each frame for the rider's hands. */
  readonly grips = [new THREE.Vector3(), new THREE.Vector3()];
  private frame = new THREE.Group();
  private steer = new THREE.Group();
  private tilt = new THREE.Group();
  private forkLower = new THREE.Group();
  private swing = new THREE.Group();
  private frontWheel: THREE.Group;
  private rearWheel: THREE.Group;
  private gripNodes = [new THREE.Object3D(), new THREE.Object3D()];
  private pivot = new THREE.Vector2(0.6, 0.41);
  private brakeLight: THREE.MeshStandardMaterial;

  constructor(private spec: BikeSpec) {
    const c = spec.colors;
    const paint = std(c.main, 0.32, 0.05), accent = std(c.accent, 0.4, 0.05), trim = std(c.trim, 0.38, 0.02);
    const frameMat = std(c.frame, 0.5, 0.4), seat = std(c.seat, 0.85, 0), black = std(0x17181b, 0.75, 0.1);
    const alloy = std(0x9a9ca0, 0.38, 0.85), dark = std(0x3b3d42, 0.5, 0.7), steel = std(0xc7c9cd, 0.22, 0.95);
    const gold = std(0xa98238, 0.35, 0.8);
    this.brakeLight = new THREE.MeshStandardMaterial({ color: 0x7a0a0a, emissive: 0xff1a10, emissiveIntensity: 0.25, roughness: 0.4 });

    const f = this.frame;
    f.position.set(-spec.com[0], -spec.com[1], 0);
    this.root.add(f);
    const mats: Mats = { paint, accent, trim, frameMat, seat, black, alloy, dark, steel, gold, brake: this.brakeLight };
    const road = spec.style === 'road';
    if (road) roadBody(f, spec, mats); else dirtBody(f, spec, mats);

    // ---- steering + fork ----
    const sr = Math.sin(spec.rake), cr = Math.cos(spec.rake);
    const off = spec.front.radius * sr - spec.trail * cr;
    this.tilt.position.set(spec.wheelbase - cr * off, spec.front.radius - sr * off, 0);
    this.tilt.rotation.z = spec.rake;
    f.add(this.tilt);
    this.tilt.add(this.steer);
    this.steer.add(this.forkLower);
    const st = this.steer;
    const headL = road ? 0.52 : 0.7; // height of lower clamp along the axis
    for (const s of [-1, 1]) {
      const z = 0.1 * s;
      st.add(tube([off, 0.28, z], [off, headL + 0.2, z], 0.0215, gold));
      this.forkLower.add(tube([off, -0.02, z], [off, 0.36, z], 0.029, dark), box([off, 0, z], [0.06, 0.07, 0.035], alloy, 0.01));
      if (!road) this.forkLower.add(tube([off + 0.005, 0.05, z * 1.05], [off + 0.005, 0.33, z * 1.05], 0.034, trim));
    }
    st.add(box([off * 0.6, headL, 0], [0.09, 0.035, 0.25], alloy, 0.01), box([off * 0.6, headL + 0.17, 0], [0.08, 0.03, 0.24], alloy, 0.01));
    if (road) roadFront(st, this.forkLower, this.gripNodes, spec, mats, off, headL); else dirtFront(st, this.gripNodes, spec, mats, off, headL);

    this.frontWheel = (road ? roadWheel : wheel)(spec.front, c.rim, true);
    this.frontWheel.position.set(off, 0, 0);
    this.frontWheel.rotation.order = 'ZYX';
    this.forkLower.add(this.frontWheel);
    for (const z of road ? [-0.085, 0.085] : [-0.075]) this.forkLower.add(box([off - 0.1, 0.08, z], [0.05, 0.1, 0.04], gold, 0.01));

    // ---- swingarm (local -x reaches the axle) ----
    this.swing.position.set(this.pivot.x, this.pivot.y, 0);
    const L = Math.hypot(this.pivot.x, this.pivot.y - spec.rear.radius);
    for (const s of [-1, 1]) this.swing.add(tube([0, 0, 0.09 * s], [-L, 0, (road ? 0.135 : 0.11) * s], road ? 0.034 : 0.026, alloy, 0.7));
    this.swing.add(tube([-0.02, 0, -0.1], [-0.02, 0, 0.1], 0.03, alloy), tube([-0.17, 0, -0.1], [-0.17, 0, 0.1], 0.028, alloy));
    this.swing.add(box([-L / 2, 0.055, -0.075], [L * 0.95, 0.01, 0.014], black), box([-L / 2, -0.055, -0.075], [L * 0.95, 0.01, 0.014], black)); // chain
    f.add(this.swing);
    if (!road) f.add(tube([0.5, 0.82, 0], [0.46, 0.44, 0], 0.026, steel), coil([0.495, 0.77, 0], [0.465, 0.49, 0], 0.043, spec.id === 'crf300l' ? paint : std(0xe8e6df, 0.4, 0.1)));
    this.rearWheel = (road ? roadWheel : wheel)(spec.rear, c.rim, false);
    f.add(this.rearWheel);

    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }

  dispose() { this.root.removeFromParent(); this.root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); }
  update(p: Pose, braking: boolean) {
    const s = this.spec;
    this.root.position.copy(p.pos);
    this.root.quaternion.copy(p.quat);
    this.steer.rotation.y = -p.steer;
    this.forkLower.position.y = p.frontX - s.front.sag;
    this.frontWheel.rotation.z = -p.frontSpin;
    const y = s.rear.radius + p.rearX - s.rear.sag;
    this.rearWheel.position.set(0, y, 0);
    this.rearWheel.rotation.z = -p.rearSpin;
    this.swing.rotation.z = Math.atan2(this.pivot.y - y, this.pivot.x);
    this.brakeLight.emissiveIntensity = braking ? 3 : 0.25;
    this.root.updateMatrixWorld(true);
    this.gripNodes.forEach((n, i) => this.root.worldToLocal(n.getWorldPosition(this.grips[i])));
  }
}

interface Mats { paint: Mat; accent: Mat; trim: Mat; frameMat: Mat; seat: Mat; black: Mat; alloy: Mat; dark: Mat; steel: Mat; gold: Mat; brake: Mat }
type Mat = THREE.MeshStandardMaterial;

// ------------------------------------------------------------------ dual sport
function dirtBody(f: THREE.Group, spec: BikeSpec, m: Mats) {
  const { paint, accent, trim, frameMat, seat, black, alloy, dark, steel } = m;
    const sh = spec.seatHeight; // panels hang off seat height so both bikes sit right

    // ---- frame ----
    const head: V = [spec.wheelbase - 0.42, 0.98, 0];
    for (const s of [-1, 1]) {
      const z = 0.1 * s;
      f.add(
        tube([head[0], head[1], 0.02 * s], [0.62, 0.72, z], 0.017, frameMat),
        tube([0.62, 0.72, z], [0.58, 0.36, z], 0.018, frameMat),
        tube([head[0], head[1] - 0.1, 0.02 * s], [0.98, 0.38, 0.06 * s], 0.015, frameMat),
        tube([0.98, 0.38, 0.06 * s], [0.58, 0.33, 0.08 * s], 0.014, frameMat),
        tube([0.62, 0.74, z], [-0.1, sh - 0.08, 0.075 * s], 0.012, frameMat),
        tube([0.58, 0.46, z], [0.12, sh - 0.12, 0.08 * s], 0.012, frameMat),
        // pegs, levers
        tube([0.6, 0.36, 0.11 * s], [0.59, 0.365, 0.27 * s], 0.014, dark),
        box([0.6, 0.38, 0.215 * s], [0.055, 0.012, 0.1], dark),
      );
    }
    f.add(tube([0.62, 0.355, 0.15], [0.76, 0.35, 0.16], 0.007, steel), tube([0.62, 0.36, -0.15], [0.76, 0.375, -0.16], 0.007, steel));

    // ---- engine ----
    f.add(
      box([0.76, 0.43, 0], [0.36, 0.2, 0.19], dark, 0.03),
      cyl([0.7, 0.44, 0.115], 0.1, 0.05, alloy), cyl([0.7, 0.44, 0.145], 0.07, 0.02, dark),   // clutch cover
      cyl([0.85, 0.42, -0.11], 0.082, 0.05, alloy),                                            // stator cover
      box([0.8, 0.31, 0], [0.42, 0.03, 0.2], alloy, 0.01),                                     // skid plate
    );
    const barrel = new THREE.Group();
    barrel.position.set(0.86, 0.5, 0); barrel.rotation.z = -0.16;
    for (let i = 0; i < 7; i++) barrel.add(box([0, 0.05 + i * 0.024, 0], [0.16, 0.009, 0.16], dark, 0.003));
    barrel.add(box([0, 0.12, 0], [0.13, 0.2, 0.13], dark), box([0, 0.26, 0], [0.17, 0.09, 0.16], alloy, 0.02));
    f.add(barrel);
    // header + muffler
    f.add(pipe([[0.95, 0.72, 0.03], [1.04, 0.68, 0.06], [1.03, 0.5, 0.1], [0.9, 0.52, 0.15], [0.6, 0.66, 0.145], [0.36, 0.74, 0.14]], 0.02, steel));
    f.add(tube([0.36, 0.72, 0.15], [-0.12, 0.84, 0.165], 0.052, alloy), tube([-0.1, 0.835, 0.165], [-0.16, 0.85, 0.166], 0.036, black));
    // carb / airbox, battery side
    f.add(box([0.62, 0.62, 0], [0.18, 0.16, 0.15], black, 0.02));

    // ---- bodywork ----
    const y = sh - 0.9;
    const tank = panel([[0.5, 0.87], [0.62, 0.95], [0.86, 1.04], [1.0, 1.02], [1.02, 0.9], [0.86, 0.78], [0.6, 0.78]], 0.17, 0.045, paint);
    tank.position.y = y; f.add(tank);
    f.add(cyl([0.86, 1.075 + y, 0], 0.03, 0.02, black, 'y'));
    for (const s of [-1, 1]) {
      const shroud = panel([[0.78, 0.99], [1.0, 1.0], [1.16, 0.9], [1.1, 0.72], [0.98, 0.6], [0.9, 0.68], [0.76, 0.82]], 0.014, 0.008, paint);
      shroud.position.set(0, y, 0.135 * s); shroud.rotation.y = -0.13 * s; shroud.position.x = 0.0; f.add(shroud);
      const flash = panel([[0.86, 0.95], [1.05, 0.94], [1.12, 0.86], [0.94, 0.76]], 0.006, 0.003, accent);
      flash.position.set(0, y, 0.153 * s); flash.rotation.y = -0.13 * s; f.add(flash);
      f.add(box([0.99, 0.76 + y, 0.105 * s], [0.05, 0.25, 0.1], black, 0.008)); // radiators
      const side = panel([[0.52, 0.84], [0.5, 0.62], [0.36, 0.6], [0.14, 0.76], [0.02, 0.86]], 0.012, 0.007, trim);
      side.position.set(0, y, 0.115 * s); f.add(side);
      const num = panel([[0.44, 0.8], [0.43, 0.68], [0.33, 0.67], [0.18, 0.79]], 0.004, 0.002, accent);
      num.position.set(0, y, 0.128 * s); f.add(num);
    }
    const seatMesh = panel([[0.72, 0.97], [0.66, 0.89], [0.4, 0.85], [-0.12, 0.88], [-0.18, 0.93], [0.1, 0.92], [0.42, 0.905], [0.6, 0.935]], 0.15, 0.035, seat);
    seatMesh.position.y = y; f.add(seatMesh);
    const tail = panel([[0.1, 0.86], [-0.2, 0.885], [-0.52, 0.93], [-0.54, 0.915], [-0.22, 0.85], [0.08, 0.82]], 0.13, 0.015, trim);
    tail.position.y = y; f.add(tail);
    f.add(box([-0.46, 0.885 + y, 0], [0.05, 0.05, 0.09], m.brake, 0.01));
    f.add(tube([-0.46, 0.87 + y, 0], [-0.56, 0.68 + y, 0], 0.012, black), box([-0.56, 0.68 + y, 0], [0.012, 0.13, 0.17], black));
}

function dirtFront(st: THREE.Group, grips: THREE.Object3D[], spec: BikeSpec, m: Mats, off: number, headL: number) {
  const { paint, accent, trim, black, dark, steel } = m;
    const bh = headL + 0.29;
    st.add(pipe([[-0.06, bh + 0.045, -0.4], [-0.02, bh + 0.05, -0.24], [0.03, bh - 0.05, -0.08], [0.03, bh - 0.05, 0.08], [-0.02, bh + 0.05, 0.24], [-0.06, bh + 0.045, 0.4]], 0.011, dark));
    st.add(tube([-0.005, bh + 0.035, -0.19], [-0.005, bh + 0.035, 0.19], 0.007, dark), tube([0.0, bh + 0.035, -0.09], [0.0, bh + 0.035, 0.09], 0.024, accent));
    [-1, 1].forEach((s, i) => {
      st.add(tube([-0.045, bh + 0.047, 0.29 * s], [-0.062, bh + 0.045, 0.415 * s], 0.017, black));
      st.add(tube([0.0, bh + 0.045, 0.24 * s], [0.02, bh + 0.03, 0.4 * s], 0.005, steel));
      const guard = panel([[0.05, bh + 0.11], [0.09, bh + 0.02], [0.07, bh - 0.05], [0.04, bh - 0.03], [0.05, bh + 0.03], [0.02, bh + 0.1]], 0.15, 0.012, trim);
      guard.position.z = 0.33 * s; st.add(guard);
      grips[i].position.set(-0.05, bh + 0.05, 0.35 * s);
      st.add(grips[i]);
    });
    // headlight mask + front fender
    const mask = panel([[off + 0.05, headL + 0.27], [off + 0.13, headL + 0.16], [off + 0.12, headL - 0.02], [off + 0.05, headL - 0.05]], 0.17, 0.03, trim);
    st.add(mask);
    const lamp = cyl([off + 0.145, headL + 0.07, 0], 0.062, 0.03, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d0, emissiveIntensity: 0.9 }), 'x');
    lamp.rotation.z += -0.1; st.add(lamp);
    const fender = panel([[-0.2, 0.62], [0.0, 0.665], [0.2, 0.62], [0.44, 0.44], [0.45, 0.425], [0.2, 0.59], [0.0, 0.63], [-0.2, 0.59]], 0.12, 0.012, paint);
    fender.position.set(off + 0.06, -0.06, 0); fender.rotation.z = -spec.rake + 0.2;
    st.add(fender);
}

// ------------------------------------------------------------------ sport bike
function roadBody(f: THREE.Group, spec: BikeSpec, m: Mats) {
  const { paint, accent, trim, frameMat, seat, black, alloy, dark, steel } = m;
  const [px, py] = spec.pegs ?? [0.42, 0.42];
  // frame spars, pegs, engine
  for (const s of [-1, 1]) {
    f.add(
      tube([1.08, 0.86, 0.05 * s], [0.56, 0.56, 0.14 * s], 0.032, frameMat, 0.6),
      tube([0.56, 0.62, 0.13 * s], [-0.12, 0.84, 0.06 * s], 0.014, frameMat),
      tube([0.56, 0.56, 0.14 * s], [0.56, 0.36, 0.1 * s], 0.026, frameMat),
      tube([px, py, 0.12 * s], [px - 0.01, py + 0.005, 0.26 * s], 0.012, dark),
      box([px + 0.02, py + 0.05, 0.14 * s], [0.13, 0.12, 0.012], black, 0.004),
    );
  }
  f.add(box([0.76, 0.42, 0], [0.42, 0.26, 0.34], dark, 0.04), cyl([0.66, 0.42, 0.185], 0.095, 0.04, alloy), cyl([0.86, 0.4, -0.185], 0.075, 0.04, alloy));
  f.add(box([0.88, 0.62, 0], [0.18, 0.2, 0.36], dark, 0.02), box([1.02, 0.58, 0], [0.04, 0.26, 0.3], black, 0.008));
  // four headers into one, then a stubby can
  for (const z of [-0.12, -0.04, 0.04, 0.12]) f.add(pipe([[0.96, 0.6, z], [1.05, 0.5, z], [1.0, 0.3, z * 0.8], [0.78, 0.22, z * 0.4]], 0.018, steel));
  f.add(pipe([[0.8, 0.22, 0], [0.6, 0.21, 0.03], [0.42, 0.28, 0.12], [0.28, 0.38, 0.17]], 0.03, steel));
  f.add(tube([0.3, 0.37, 0.175], [-0.06, 0.55, 0.2], 0.058, alloy), tube([-0.05, 0.545, 0.2], [-0.09, 0.565, 0.202], 0.042, black));
  // tank, seat, tail
  f.add(panel([[0.46, 0.8], [0.52, 0.9], [0.68, 0.985], [0.9, 1.0], [1.05, 0.93], [1.06, 0.82], [0.8, 0.76], [0.52, 0.74]], 0.25, 0.06, paint));
  f.add(cyl([0.84, 1.005, 0], 0.032, 0.012, black, 'y'));
  f.add(panel([[0.5, 0.82], [0.44, 0.8], [0.12, 0.8], [0.04, 0.85], [0.0, 0.84], [0.06, 0.75], [0.5, 0.74]], 0.22, 0.035, seat));
  f.add(panel([[0.08, 0.86], [-0.04, 0.93], [-0.34, 0.98], [-0.36, 0.95], [-0.1, 0.8], [0.3, 0.7], [0.44, 0.74], [0.12, 0.8]], 0.15, 0.04, paint));
  f.add(box([-0.33, 0.945, 0], [0.04, 0.035, 0.13], m.brake, 0.01));
  f.add(tube([-0.18, 0.85, 0], [-0.4, 0.68, 0], 0.012, black), box([-0.4, 0.66, 0], [0.012, 0.13, 0.17], black));
  // full fairing: two sides, a belly pan and a nose that stays with the frame
  for (const s of [-1, 1]) {
    const side = panel([[1.3, 0.98], [1.36, 0.86], [1.22, 0.7], [1.12, 0.62], [1.1, 0.42], [1.0, 0.24], [0.62, 0.17], [0.44, 0.2], [0.56, 0.32], [0.72, 0.42], [0.78, 0.62], [0.92, 0.8], [1.08, 0.95]], 0.016, 0.01, paint);
    side.position.set(0, 0, 0.285 * s); side.rotation.set(-0.06 * s, 0.07 * s, 0); f.add(side);
    const flash = panel([[1.22, 0.84], [1.05, 0.7], [0.96, 0.46], [0.66, 0.26], [0.52, 0.225], [0.86, 0.3], [1.03, 0.45], [1.1, 0.66]], 0.004, 0.002, trim);
    flash.position.set(0, 0, 0.3 * s); flash.rotation.set(-0.06 * s, 0.07 * s, 0); f.add(flash);
    const lamp = cyl([1.44, 0.87, 0.075 * s], 0.045, 0.02, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeaf2ff, emissiveIntensity: 0.9 }), 'x');
    lamp.rotation.z += 0.5; f.add(lamp);
    f.add(tube([1.2, 1.02, 0.14 * s], [1.16, 1.09, 0.3 * s], 0.007, black), box([1.16, 1.1, 0.33 * s], [0.03, 0.06, 0.11], black, 0.01));
  }
  f.add(panel([[1.04, 0.3], [0.96, 0.19], [0.5, 0.15], [0.46, 0.2], [0.9, 0.25]], 0.3, 0.04, accent));
  f.add(panel([[1.14, 1.0], [1.34, 0.98], [1.47, 0.87], [1.45, 0.8], [1.3, 0.77], [1.2, 0.86]], 0.27, 0.07, paint));
  const screen = panel([[1.08, 1.17], [1.13, 1.16], [1.32, 1.02], [1.3, 0.99], [1.16, 1.0]], 0.2, 0.05, new THREE.MeshStandardMaterial({ color: 0x1a2028, roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.6 }));
  f.add(screen);
}

function roadFront(st: THREE.Group, lower: THREE.Group, grips: THREE.Object3D[], spec: BikeSpec, m: Mats, off: number, headL: number) {
  const y = headL + 0.15;
  [-1, 1].forEach((s, i) => {
    st.add(tube([off * 0.6, y, 0.11 * s], [-0.07, y - 0.015, 0.36 * s], 0.013, m.dark));
    st.add(tube([-0.03, y - 0.008, 0.24 * s], [-0.07, y - 0.015, 0.365 * s], 0.018, m.black));
    st.add(tube([0.03, y - 0.005, 0.2 * s], [0.03, y - 0.03, 0.34 * s], 0.005, m.steel));
    grips[i].position.set(-0.055, y - 0.005, 0.3 * s);
    st.add(grips[i]);
  });
  // mudguard hugs the tyre and rides with the wheel
  const R = spec.front.radius + 0.02, arc: [number, number][] = [];
  for (let k = 0; k <= 14; k++) { const a = 0.35 + (k / 14) * 1.9; arc.push([Math.cos(a) * R, Math.sin(a) * R]); }
  for (let k = 14; k >= 0; k--) { const a = 0.35 + (k / 14) * 1.9; arc.push([Math.cos(a) * (R + 0.012), Math.sin(a) * (R + 0.012)]); }
  const guard = panel(arc, 0.13, 0.012, m.paint);
  guard.position.x = off; lower.add(guard);
}

/** Slick-looking tyre, five-spoke cast rim, big discs. */
function roadWheel(s: WheelSpec, rimColor: number, front: boolean) {
  const g = new THREE.Group(), rubber = std(0x18181a, 0.8, 0), rim = std(rimColor, 0.35, 0.6), disc = std(0xb8babf, 0.25, 0.9);
  const ring = s.radius - s.tube, rr = 0.222;
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(ring, s.tube, 20, 64), rubber);
  g.add(tyre);
  for (const z of [-1, 1]) {
    const lip = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.012, 8, 56), rim); lip.position.z = z * s.tube * 0.78; g.add(lip);
  }
  const well = new THREE.Mesh(new THREE.CylinderGeometry(rr - 0.012, rr - 0.012, s.tube * 1.6, 56, 1, true), rim.clone());
  (well.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide; well.rotation.x = Math.PI / 2; g.add(well);
  g.add(cyl([0, 0, 0], 0.042, 0.13, rim));
  for (let i = 0; i < 5; i++) for (const d of [-0.13, 0.13]) {
    const a = (i / 5) * Math.PI * 2;
    g.add(tube([Math.cos(a) * 0.03, Math.sin(a) * 0.03, 0], [Math.cos(a + d) * (rr - 0.008), Math.sin(a + d) * (rr - 0.008), 0], 0.012, rim));
  }
  for (const z of front ? [-0.07, 0.07] : [0.085]) {
    const r = front ? 0.16 : 0.11, d = new THREE.Mesh(new THREE.RingGeometry(r * 0.66, r, 44), disc.clone());
    (d.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide; d.position.z = z; g.add(d);
  }
  if (!front) {
    const sp = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.1, 44), std(0x55585e, 0.4, 0.8));
    (sp.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide; sp.position.z = -0.095; g.add(sp);
  }
  return g;
}

// ------------------------------------------------------------------ helpers
export const std = (color: number, roughness: number, metalness: number) => enhance(new THREE.MeshStandardMaterial({ color, roughness, metalness }), 'plain');
export function tube(a: V, b: V, r: number, mat: THREE.Material, squash = 1) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 12), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, d.normalize());
  m.scale.z = squash;
  return m;
}
function pipe(pts: V[], r: number, mat: THREE.Material) {
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 40, r, 10), mat);
}
function box(at: V, size: V, mat: THREE.Material, bevel = 0) {
  let g: THREE.BufferGeometry;
  if (bevel) {
    const [w, h, d] = size, s = new THREE.Shape();
    s.moveTo(-w / 2 + bevel, -h / 2 + bevel); s.lineTo(w / 2 - bevel, -h / 2 + bevel);
    s.lineTo(w / 2 - bevel, h / 2 - bevel); s.lineTo(-w / 2 + bevel, h / 2 - bevel);
    g = new THREE.ExtrudeGeometry(s, { depth: d - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 }).translate(0, 0, -d / 2 + bevel);
  } else g = new THREE.BoxGeometry(...size);
  const m = new THREE.Mesh(g, mat);
  m.position.set(...at);
  return m;
}
function cyl(at: V, r: number, h: number, mat: THREE.Material, axis: 'x' | 'y' | 'z' = 'z') {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), mat);
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  m.position.set(...at);
  return m;
}
/** Side profile (x, y) extruded across the bike with rounded edges. */
function panel(profile: [number, number][], width: number, bevel: number, mat: THREE.Material) {
  const s = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
  const d = Math.max(width - bevel, 0.002);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelSize: bevel * 0.6, bevelThickness: bevel, bevelSegments: 4 }).translate(0, 0, -d / 2);
  return new THREE.Mesh(g, mat);
}
function coil(a: V, b: V, r: number, mat: THREE.Material) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), pts: THREE.Vector3[] = [];
  const u = new THREE.Vector3(1, 0, 0), w = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= 120; i++) {
    const t = i / 120, an = t * Math.PI * 2 * 7;
    pts.push(A.clone().addScaledVector(d, t).addScaledVector(u, Math.cos(an) * r).addScaledVector(w, Math.sin(an) * r));
  }
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, 0.007, 6), mat);
}

function wheel(s: WheelSpec, rimColor: number, front: boolean) {
  const g = new THREE.Group();
  const rubber = std(0x1b1b1c, 0.95, 0), rim = std(rimColor, 0.3, 0.8), hub = std(0x8d9096, 0.35, 0.85), spoke = std(0xcfd2d6, 0.3, 0.9);
  const ring = s.radius - s.tube;
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(ring, s.tube * 0.94, 14, 56), rubber);
  g.add(tyre);
  // knobs
  const rows = front ? [-0.62, 0, 0.62] : [-0.75, -0.25, 0.25, 0.75];
  const count = front ? 42 : 36;
  const knobs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.013, front ? 0.026 : 0.03, front ? 0.022 : 0.024), rubber, rows.length * count);
  const o = new THREE.Object3D(), m = new THREE.Matrix4();
  let k = 0;
  rows.forEach((row, ri) => {
    for (let i = 0; i < count; i++) {
      const a = ((i + (ri % 2) * 0.5) / count) * Math.PI * 2;
      const r = ring + Math.cos(row) * s.tube * 0.95;
      o.position.set(Math.cos(a) * r, Math.sin(a) * r, Math.sin(row) * s.tube * 0.95);
      o.rotation.set(0, 0, a);
      o.updateMatrix();
      m.copy(o.matrix).multiply(_tiltM.makeRotationY(-row));
      knobs.setMatrixAt(k++, m);
    }
  });
  g.add(knobs);
  const rr = ring - s.tube * 0.72;
  const rimMesh = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, s.tube * 1.1, 48, 1, true), rim);
  rimMesh.rotation.x = Math.PI / 2;
  (rimMesh.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  g.add(rimMesh);
  for (const z of [-1, 1]) {
    const lip = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.007, 6, 48), rim);
    lip.position.z = z * s.tube * 0.55; g.add(lip);
  }
  g.add(cyl([0, 0, 0], front ? 0.03 : 0.05, 0.13, hub), cyl([0, 0, 0.05], 0.055, 0.008, hub), cyl([0, 0, -0.05], 0.055, 0.008, hub));
  const spokes = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0022, 0.0022, 1, 4), spoke, 36);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2, side = i % 2 ? 1 : -1, lean = (i % 4 < 2 ? 1 : -1) * 0.32;
    const A = new THREE.Vector3(Math.cos(a + lean) * 0.052, Math.sin(a + lean) * 0.052, side * 0.05);
    const B = new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr, 0);
    const d = B.clone().sub(A);
    o.position.copy(A).add(B).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(UP, d.clone().normalize());
    o.scale.set(1, d.length(), 1);
    o.updateMatrix(); spokes.setMatrixAt(i, o.matrix);
  }
  g.add(spokes);
  const disc = new THREE.Mesh(new THREE.RingGeometry(front ? 0.085 : 0.07, front ? 0.128 : 0.11, 40), std(0xb8babf, 0.25, 0.9));
  (disc.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  disc.position.z = front ? -0.068 : 0.072; g.add(disc);
  if (!front) {
    const sprocket = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.108, 44), std(0x55585e, 0.4, 0.8));
    (sprocket.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    sprocket.position.z = -0.075; g.add(sprocket);
  }
  return g;
}
const _tiltM = new THREE.Matrix4();
