import type { Motorcycle } from '../physics/motorcycle';
import { Frame, mercX, mercY, unmercX, unmercY, type LatLon } from '../roads/geo';
import type { Terrain } from '../world/terrain';
import { arrow, bearing, dot, Painting, type MapWorld } from './miniMap';

const AROUND = 40075016;

/** The fullscreen map: drag to move, scroll to zoom, north up. Real places show the OpenStreetMap street map, others are drawn from the ground itself. */
export class BigMap {
  private el = document.getElementById('bigmap')!;
  private c = this.el.querySelector('canvas')!;
  private g = this.c.getContext('2d')!;
  private pic: Painting;
  private world?: MapWorld; private frame?: Frame;
  /** Middle of the view (world metres) and metres per pixel. */
  private x = 0; private z = 0; private scale = 4;
  private bike?: Motorcycle;
  private tiles = new Map<string, HTMLImageElement>();
  private painted = '';
  get open() { return !this.el.hidden; }

  constructor(private t: Terrain, private closed: () => void) {
    this.pic = new Painting(t, 1400, 360);
    const { c } = this, held = new Map<number, [number, number]>();
    c.addEventListener('pointerdown', (e) => { held.set(e.pointerId, [e.clientX, e.clientY]); c.setPointerCapture(e.pointerId); });
    for (const n of ['pointerup', 'pointercancel'] as const) c.addEventListener(n, (e) => held.delete(e.pointerId));
    c.addEventListener('pointermove', (e) => {
      const was = held.get(e.pointerId);
      if (!was) return;
      const other = [...held].find(([id]) => id !== e.pointerId)?.[1], now: [number, number] = [e.clientX, e.clientY];
      if (other) this.zoomBy(Math.hypot(was[0] - other[0], was[1] - other[1]) / Math.max(1, Math.hypot(now[0] - other[0], now[1] - other[1])), other[0], other[1]); // pinch
      else this.pan(was[0] - now[0], was[1] - now[1]);
      held.set(e.pointerId, now);
    });
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomBy(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.006), e.clientX, e.clientY); }, { passive: false });
    this.el.querySelectorAll<HTMLElement>('[data-map]').forEach((b) => (b.onclick = () => { b.blur(); const a = b.dataset.map; if (a === 'in') this.zoomBy(1 / 1.6); else if (a === 'out') this.zoomBy(1.6); else if (a === 'me') this.findMe(); else this.close(); }));
    addEventListener('keydown', (e) => {
      if (!this.open) return;
      const by = { ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80] }[e.code];
      if (by) this.pan(by[0], by[1]); else if (e.key === '+' || e.key === '=') this.zoomBy(1 / 1.4); else if (e.key === '-') this.zoomBy(1.4); else if (e.code === 'Space') this.findMe();
    });
  }
  use(world?: MapWorld, origin?: LatLon) { this.painted = ''; if (world) { this.world = world; this.frame = origin && new Frame(origin); this.pic.forget(); this.scale = origin ? 6 : 1.2; } }
  show(b: Motorcycle) { this.bike = b; this.el.hidden = false; this.el.classList.toggle('real', !!this.frame); this.painted = ''; this.findMe(); }
  close() { if (!this.open) return; this.el.hidden = true; this.closed(); }
  private findMe() { if (this.bike) { this.x = this.bike.pos.x; this.z = this.bike.pos.z; } }
  private pan(dx: number, dy: number) { [this.x, this.z] = this.ground(innerWidth / 2 + dx, innerHeight / 2 + dy); }
  private zoomBy(f: number, sx = innerWidth / 2, sy = innerHeight / 2) {
    const [x, z] = this.ground(sx, sy); // stays under the pointer
    this.scale = Math.min(this.frame ? 4000 : (1.3 * this.t.size) / Math.min(innerWidth, innerHeight), Math.max(0.25, this.scale * f));
    const [u, v] = this.screen(x, z);
    this.pan(u - sx, v - sy);
  }
  /** Pixels round the whole Earth at this zoom. */
  private get earth() { return (AROUND * Math.cos((this.frame!.lat(this.z) * Math.PI) / 180)) / this.scale; }
  private screen(x: number, z: number): [number, number] {
    const f = this.frame, w = innerWidth / 2, h = innerHeight / 2;
    if (!f) return [w + (x - this.x) / this.scale, h + (z - this.z) / this.scale];
    const e = this.earth;
    return [w + (mercX(f.lon(x)) - mercX(f.lon(this.x))) * e, h + (mercY(f.lat(z)) - mercY(f.lat(this.z))) * e];
  }
  private ground(sx: number, sy: number): [number, number] {
    const f = this.frame, dx = sx - innerWidth / 2, dy = sy - innerHeight / 2;
    if (!f) return [this.x + dx * this.scale, this.z + dy * this.scale];
    const e = this.earth;
    return [f.x(unmercX(mercX(f.lon(this.x)) + dx / e)), f.z(unmercY(Math.max(0.03, Math.min(0.97, mercY(f.lat(this.z)) + dy / e))))];
  }

  /** Once a frame while it's open. */
  draw() {
    if (!this.open || !this.world || !this.bike) return;
    const { c, g, bike: b } = this, W = innerWidth, H = innerHeight, d = Math.min(devicePixelRatio || 1, 2);
    if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); }
    g.setTransform(d, 0, 0, d, 0, 0);
    g.fillStyle = this.frame ? '#d9d5cb' : '#3a3c36'; g.fillRect(0, 0, W, H);
    if (this.frame) this.streets(W, H); else this.country(W, H);
    for (const q of this.world.cars?.() ?? []) dot(g, ...this.screen(q.x, q.z), 4);
    for (const q of this.world.riders?.() ?? []) {
      const [X, Y] = this.screen(q.x, q.z); dot(g, X, Y, 8, q.colour);
      g.font = "700 17px 'Avenir Next Condensed', 'Roboto Condensed', sans-serif"; g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = 'rgb(20 18 14 / 0.85)'; g.strokeText(q.name, X + 14, Y); g.fillStyle = '#f7f4ec'; g.fillText(q.name, X + 14, Y);
    }
    const [x, y] = this.screen(b.pos.x, b.pos.z), m = 34, ex = Math.max(m, Math.min(W - m, x)), ey = Math.max(m, Math.min(H - m, y));
    // Off the edge of the view: point the way back to the bike.
    if (ex !== x || ey !== y) { g.globalAlpha = 0.75; arrow(g, ex, ey, Math.atan2(x - W / 2, H / 2 - y), 1.6); g.globalAlpha = 1; return; }
    g.fillStyle = 'rgb(240 160 44 / 0.28)'; g.strokeStyle = '#f0a02c'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 24, 0, 7); g.fill(); g.stroke();
    arrow(g, x, y, bearing(b), 1.5);
  }
  private country(W: number, H: number) {
    const p = this.pic, r = Math.max(W, H) * this.scale * 0.56, want = `${Math.round(this.x)},${Math.round(this.z)},${this.scale.toFixed(3)}`;
    if (want !== this.painted) { this.painted = want; p.start(this.world!, this.x, this.z, r); }
    p.step(9);
    if (p.at.x > 1e8) return;
    const [x, y] = this.screen(p.at.x, p.at.z), s = (2 * p.at.r) / this.scale;
    this.g.drawImage(p.canvas, x - s / 2, y - s / 2, s, s);
  }
  private streets(W: number, H: number) {
    const e = this.earth, f = this.frame!, z = Math.max(2, Math.min(18, Math.round(Math.log2(e / 256)))), n = 2 ** z, s = e / n, px = mercX(f.lon(this.x)) * e - W / 2, py = mercY(f.lat(this.z)) * e - H / 2;
    const at = (zz: number, x: number, y: number) => this.tiles.get(`${zz}/${x}/${y}`), ready = (i?: HTMLImageElement) => !!i?.complete && i.naturalWidth > 0;
    for (let ty = Math.max(0, Math.floor(py / s)); ty < n && ty * s < py + H; ty++) for (let tx = Math.floor(px / s); tx * s < px + W; tx++) {
      const x = ((tx % n) + n) % n, key = `${z}/${x}/${ty}`, X = tx * s - px, Y = ty * s - py;
      let img = this.tiles.get(key);
      if (!img) {
        if (this.tiles.size > 400) for (const k of [...this.tiles.keys()].slice(0, 150)) this.tiles.delete(k);
        img = new Image(); img.src = `https://tile.openstreetmap.org/${key}.png`; this.tiles.set(key, img);
      }
      if (ready(img)) { this.g.drawImage(img, X, Y, s + 0.6, s + 0.6); continue; }
      // Until it arrives, stretch a coarser one already here.
      for (let q = 1; q <= 4 && z - q >= 0; q++) { const o = at(z - q, x >> q, ty >> q); if (ready(o)) { const w = 256 / 2 ** q; this.g.drawImage(o!, (x % 2 ** q) * w, (ty % 2 ** q) * w, w, w, X, Y, s + 0.6, s + 0.6); break; } }
    }
  }
}
