import * as THREE from 'three';
import type { Input } from '../input/input';
import { clamp } from '../physics/math';
import { SURFACES } from '../physics/world';
import type { BrushMode, Rect, Terrain } from '../world/terrain';


type Tool = BrushMode | 'jump';
const TOOLS: [Tool, string, string][] = [
  ['raise', 'Raise', '1'], ['lower', 'Lower', '2'], ['smooth', 'Smooth', '3'], ['flatten', 'Flatten', '4'], ['jump', 'Jump', '5'], ['surface', 'Paint', '6'],
];
const MAP = 256;

/** Terrain sculpting: paint in the 3D view, or straight onto the 2D heightmap. */
export class Editor {
  active = false;
  tool: Tool = 'raise';
  radius = 5;
  strength = 0.5;
  jumpHeight = 1.4;
  jumpYaw = 0;
  surface = 1;
  readonly ring: THREE.LineLoop;
  private arrow: THREE.Mesh;
  private el: HTMLElement;
  private map: HTMLCanvasElement;
  private mapImg: ImageData;
  private mapDirty = true;
  private focus = new THREE.Vector3();
  private yaw = 0.6;
  private tilt = 0.75;
  private dist = 38;
  private mouse = new THREE.Vector2();
  private hover?: THREE.Vector3;
  private painting: '' | '3d' | 'map' = '';
  private orbiting = false;
  private flatTarget = 0;
  private undoStack: { h: Float32Array; s: Uint8Array }[] = [];
  private saveTimer = 0;

  constructor(
    private t: Terrain, private camera: THREE.PerspectiveCamera, private canvas: HTMLCanvasElement, private input: Input,
    private cb: { rideHere: (x: number, z: number, yaw: number) => void; reset: () => void; save: () => Promise<unknown>; edited: () => void; toast: (s: string) => void },
  ) {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(64 * 3), 3));
    this.ring = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9 }));
    this.ring.frustumCulled = false; this.ring.renderOrder = 10; this.ring.visible = false;
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2, 12).rotateZ(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb020, depthTest: false }));
    this.arrow.renderOrder = 11; this.arrow.visible = false;

    this.el = document.getElementById('editor')!;
    this.el.innerHTML = `
      <h2>Terrain</h2>
      <div class="tools">${TOOLS.map(([id, label, k]) => `<button data-tool="${id}"><kbd>${k}</kbd>${label}</button>`).join('')}</div>
      <label>Size <output id="e-r"></output><input id="e-radius" type="range" min="1" max="30" step="0.5"></label>
      <label id="e-strength-row">Strength <output id="e-s"></output><input id="e-strength" type="range" min="0.05" max="1" step="0.05"></label>
      <label id="e-jump-row">Height <output id="e-j"></output><input id="e-jump" type="range" min="0.4" max="4" step="0.1"></label>
      <div id="e-surf-row" class="swatches">${SURFACES.map((s, i) => `<button data-surf="${i}"><i style="background:rgb(${s.color.map((c) => Math.round(Math.sqrt(c) * 255)).join()})"></i>${s.name}</button>`).join('')}</div>
      <div class="maphead">Heightmap <span id="e-range"></span></div>
      <canvas id="e-map" width="${MAP}" height="${MAP}" aria-label="Heightmap, paint here"></canvas>
      <div class="row"><button id="e-undo">Undo</button><button id="e-import">Import image</button><button id="e-export">Export image</button></div>
      <div class="row"><button id="e-flat">Flat field</button><button id="e-reset">Start over</button></div>
      <button id="e-ride" class="primary">Ride from here</button>
      <p class="hint">Drag to sculpt, or paint on the map. Right-drag orbits, wheel zooms, WASD moves. Shift inverts raise and lower. [ ] resize. In Jump, , and . turn the take-off.</p>
      <input id="e-file" type="file" accept="image/*" hidden>`;
    const $ = <T extends HTMLElement>(id: string) => this.el.querySelector<T>('#' + id)!;
    this.map = $('e-map');
    this.mapImg = new ImageData(MAP, MAP);
    this.el.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => (b.onclick = () => this.setTool(b.dataset.tool as Tool)));
    this.el.querySelectorAll<HTMLElement>('[data-surf]').forEach((b) => (b.onclick = () => { this.surface = +b.dataset.surf!; this.refresh(); }));
    const slider = (id: string, set: (v: number) => void) => { $<HTMLInputElement>(id).oninput = (e) => { set(+(e.target as HTMLInputElement).value); this.refresh(); }; };
    slider('e-radius', (v) => (this.radius = v)); slider('e-strength', (v) => (this.strength = v)); slider('e-jump', (v) => (this.jumpHeight = v));
    $('e-undo').onclick = () => this.undo();
    $('e-export').onclick = () => this.exportImage();
    $('e-import').onclick = () => $('e-file').click();
    $<HTMLInputElement>('e-file').onchange = async (e) => {
      const inp = e.target as HTMLInputElement, f = inp.files?.[0];
      if (f) await this.importImage(f).catch(() => cb.toast('Could not read that image'));
      inp.value = '';
    };
    $('e-flat').onclick = () => { this.push(); t.heights.fill(0); t.surfaces.fill(0); this.commit(true); };
    $('e-reset').onclick = () => { this.push(); clearTimeout(this.saveTimer); cb.reset(); this.mapDirty = true; };
    $('e-ride').onclick = () => cb.rideHere(this.focus.x, this.focus.z, this.yaw);

    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      canvas.setPointerCapture(e.pointerId);
      if (e.button === 0) { this.aim(e); if (this.hover) this.begin('3d', this.hover); } else this.orbiting = true;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      if (this.orbiting) { this.yaw -= e.movementX * 0.005; this.tilt = clamp(this.tilt + e.movementY * 0.004, 0.15, 1.5); }
      this.aim(e);
    });
    const end = () => { if (this.painting) this.commit(false); this.painting = ''; this.orbiting = false; };
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => { if (this.active) { e.preventDefault(); this.dist = clamp(this.dist * Math.exp(e.deltaY * 0.001), 6, 240); } }, { passive: false });
    const mapPoint = (e: PointerEvent) => {
      const r = this.map.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width - 0.5) * t.size + t.cx, z = ((e.clientY - r.top) / r.height - 0.5) * t.size + t.cz;
      return new THREE.Vector3(x, t.heightAt(x, z), z);
    };
    this.map.addEventListener('pointerdown', (e) => {
      this.map.setPointerCapture(e.pointerId);
      const p = mapPoint(e);
      if (e.button !== 0) { this.focus.copy(p); return; }
      this.hover = p; this.begin('map', p);
    });
    this.map.addEventListener('pointermove', (e) => { this.hover = mapPoint(e); if (e.buttons & 2) this.focus.copy(this.hover); });
    this.map.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => {
      if (!this.active) return;
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') { e.preventDefault(); this.undo(); return; }
      if (e.metaKey || e.ctrlKey) return;
      const tool = TOOLS.find((x) => x[2] === e.key);
      if (tool) this.setTool(tool[0]);
      if (e.key === '[') this.radius = clamp(this.radius * 0.85, 1, 30);
      if (e.key === ']') this.radius = clamp(this.radius * 1.18, 1, 30);
      this.refresh();
    });
    t.onChange(() => (this.mapDirty = true));
    this.refresh();
  }

  open(at: THREE.Vector3, yaw: number) {
    this.active = true;
    this.focus.copy(at); this.yaw = yaw;
    this.el.hidden = false;
    this.mapDirty = true;
  }
  close() { this.active = false; this.painting = ''; this.orbiting = false; this.el.hidden = true; this.ring.visible = this.arrow.visible = false; }
  addTo(scene: THREE.Scene) { scene.add(this.ring, this.arrow); }

  private setTool(t: Tool) { this.tool = t; this.refresh(); }
  private refresh() {
    const $ = (id: string) => this.el.querySelector<HTMLElement>('#' + id)!;
    this.el.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === this.tool));
    this.el.querySelectorAll<HTMLElement>('[data-surf]').forEach((b) => b.classList.toggle('on', +b.dataset.surf! === this.surface));
    $('e-r').textContent = `${this.radius.toFixed(1)} m`; ($('e-radius') as HTMLInputElement).value = `${this.radius}`;
    $('e-s').textContent = `${Math.round(this.strength * 100)}%`; ($('e-strength') as HTMLInputElement).value = `${this.strength}`;
    $('e-j').textContent = `${this.jumpHeight.toFixed(1)} m`; ($('e-jump') as HTMLInputElement).value = `${this.jumpHeight}`;
    $('e-jump-row').hidden = this.tool !== 'jump';
    $('e-strength-row').hidden = this.tool === 'jump' || this.tool === 'surface';
    $('e-surf-row').hidden = this.tool !== 'surface';
  }

  private begin(where: '3d' | 'map', p: THREE.Vector3) {
    this.push();
    this.flatTarget = this.t.heightAt(p.x, p.z);
    if (this.tool === 'jump') { this.t.stampJump(p.x, p.z, this.jumpYaw, this.jumpHeight, clamp(this.radius, 2, 14)); this.commit(false); return; }
    this.painting = where;
  }

  private push() {
    this.undoStack.push({ h: this.t.heights.slice(), s: this.t.surfaces.slice() });
    // About 250 MB of history at most.
    while (this.undoStack.length > Math.max(2, Math.min(20, 5e7 / this.t.heights.length))) this.undoStack.shift();
  }
  /** Forget history when the ground is swapped out. */
  forget() { this.undoStack = []; clearTimeout(this.saveTimer); this.mapDirty = true; }
  undo() {
    const u = this.undoStack.pop();
    if (!u) return this.cb.toast('Nothing to undo');
    this.t.heights.set(u.h); this.t.surfaces.set(u.s);
    this.commit(true);
  }
  private commit(all: boolean) {
    if (all) this.t.changed();
    this.cb.edited();
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.cb.save().catch(() => this.cb.toast('Could not save terrain in this browser')), 500);
  }

  private aim(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.pick();
  }
  /** March the view ray through the heightfield. */
  private pick() {
    _ray.setFromCamera(this.mouse, this.camera);
    const { origin: o, direction: d } = _ray.ray;
    let prev = 0;
    for (let s = 0.5; s < 500; s += Math.max(0.4, s * 0.012)) {
      const x = o.x + d.x * s, z = o.z + d.z * s;
      if (o.y + d.y * s < this.t.heightAt(x, z)) {
        let a = prev, b = s;
        for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (o.y + d.y * m < this.t.heightAt(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; }
        const px = o.x + d.x * b, pz = o.z + d.z * b;
        this.hover = this.t.inside(px, pz) > 0 ? new THREE.Vector3(px, o.y + d.y * b, pz) : undefined;
        return;
      }
      prev = s;
    }
    this.hover = undefined;
  }

  update(dt: number) {
    const k = this.input, sp = this.dist * 0.9 * dt;
    const fx = Math.cos(this.yaw), fz = -Math.sin(this.yaw);
    const f = (k.key('KeyW') ? 1 : 0) - (k.key('KeyS') ? 1 : 0), r = (k.key('KeyD') ? 1 : 0) - (k.key('KeyA') ? 1 : 0);
    const lim = this.t.size / 2;
    this.focus.x = clamp(this.focus.x + (fx * f - fz * r) * sp, this.t.cx - lim, this.t.cx + lim);
    this.focus.z = clamp(this.focus.z + (fz * f + fx * r) * sp, this.t.cz - lim, this.t.cz + lim);
    this.focus.y += (this.t.heightAt(this.focus.x, this.focus.z) - this.focus.y) * Math.min(1, dt * 8);
    if (k.key('Comma')) this.jumpYaw += dt * 1.8;
    if (k.key('Period')) this.jumpYaw -= dt * 1.8;

    const c = this.camera, h = Math.cos(this.tilt) * this.dist;
    c.position.set(this.focus.x - fx * h, this.focus.y + Math.sin(this.tilt) * this.dist, this.focus.z - fz * h);
    c.position.y = Math.max(c.position.y, this.t.heightAt(c.position.x, c.position.z) + 1);
    c.up.set(0, 1, 0); c.lookAt(this.focus);
    if (c.fov !== 55) { c.fov = 55; c.updateProjectionMatrix(); }

    if (this.painting && this.hover) {
      const p = this.hover;
      let mode = this.tool as BrushMode;
      const inv = k.key('ShiftLeft') || k.key('ShiftRight');
      if (inv && mode === 'raise') mode = 'lower'; else if (inv && mode === 'lower') mode = 'raise';
      const amt = mode === 'raise' || mode === 'lower' ? this.strength * 7 * dt : clamp(this.strength * 9 * dt, 0, 1);
      this.t.brush(mode, p.x, p.z, this.radius, amt, { target: this.flatTarget, surface: this.surface });
    }
    this.drawRing();
    if (this.mapDirty) { this.mapDirty = false; this.drawMap(); }
  }

  private drawRing() {
    this.ring.visible = !!this.hover;
    this.arrow.visible = !!this.hover && this.tool === 'jump';
    if (!this.hover) return;
    const p = this.ring.geometry.attributes.position, R = this.tool === 'jump' ? clamp(this.radius, 2, 14) / 2 : this.radius;
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2, x = this.hover.x + Math.cos(a) * R, z = this.hover.z + Math.sin(a) * R;
      p.setXYZ(i, x, this.t.heightAt(x, z) + 0.06, z);
    }
    p.needsUpdate = true;
    this.arrow.position.copy(this.hover).y += 1;
    this.arrow.rotation.y = this.jumpYaw;
  }

  private range(): [number, number] {
    let lo = Infinity, hi = -Infinity;
    // Every vertex on the demo, a sample of them on a big map.
    const all = this.t.heights, step = Math.max(1, Math.floor(all.length / 6e5));
    for (let k = 0; k < all.length; k += step) { const h = all[k]; if (h < lo) lo = h; if (h > hi) hi = h; }
    return [lo, hi];
  }
  private drawMap() {
    const { t, mapImg } = this, [lo, hi] = this.range(), span = Math.max(hi - lo, 0.5), d = mapImg.data;
    for (let j = 0; j < MAP; j++) for (let i = 0; i < MAP; i++) {
      const k = t.index(Math.round((i / (MAP - 1)) * (t.n - 1)), Math.round((j / (MAP - 1)) * (t.n - 1)));
      const v = ((t.heights[k] - lo) / span) * 255, o = (j * MAP + i) * 4, track = t.surfaces[k] !== 0;
      d[o] = v + (track ? 38 : 0); d[o + 1] = v + (track ? 14 : 0); d[o + 2] = v; d[o + 3] = 255;
    }
    const g = this.map.getContext('2d')!;
    g.putImageData(mapImg, 0, 0);
    const fx = ((this.focus.x - t.cx) / t.size + 0.5) * MAP, fz = ((this.focus.z - t.cz) / t.size + 0.5) * MAP;
    g.strokeStyle = '#ffb020'; g.lineWidth = 1.5; g.beginPath(); g.arc(fx, fz, 4, 0, 7); g.stroke();
    this.el.querySelector('#e-range')!.textContent = `${lo.toFixed(0)} to ${hi.toFixed(0)} m`;
  }

  private exportImage() {
    const { t } = this, [lo, hi] = this.range(), c = document.createElement('canvas');
    c.width = c.height = t.n;
    const g = c.getContext('2d')!, img = g.createImageData(t.n, t.n);
    for (let j = 0; j < t.n; j++) for (let i = 0; i < t.n; i++) { const v = ((t.heights[t.index(i, j)] - lo) / Math.max(hi - lo, 0.01)) * 255; img.data.set([v, v, v, 255], (j * t.n + i) * 4); }
    g.putImageData(img, 0, 0);
    c.toBlob((b) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b!); a.download = `heightmap_${(hi - lo).toFixed(0)}m.png`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }

  /** Greyscale image to terrain: black = 0 m, white = 30 m (or the "_NNm" in the file name). */
  private async importImage(file: File) {
    const bmp = await createImageBitmap(file), { t } = this, n = t.n;
    const c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, n, n);
    const px = g.getImageData(0, 0, n, n).data;
    const top = clamp(Number(/_(\d+)m\b/.exec(file.name)?.[1] ?? 30), 1, 200);
    this.push();
    const h = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) h[i] = ((0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255) * top;
    // 8-bit images only have 256 levels; blur away the stair-steps.
    for (let pass = 0; pass < 3; pass++) {
      const s = h.slice();
      for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
        const k = j * n + i;
        h[k] = (s[k] * 4 + (s[k - 1] + s[k + 1] + s[k - n] + s[k + n]) * 2 + s[k - n - 1] + s[k - n + 1] + s[k + n - 1] + s[k + n + 1]) / 16;
      }
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) t.heights[t.index(i, j)] = h[j * n + i];
    t.surfaces.fill(0);
    this.commit(true);
    this.cb.toast(`Imported. White = ${top} m`);
  }
}
export type { Rect };
const _ray = new THREE.Raycaster();
