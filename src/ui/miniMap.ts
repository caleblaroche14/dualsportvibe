import type { Motorcycle } from '../physics/motorcycle';
import type { Terrain } from '../world/terrain';

/** What the map can show of the world being ridden. */
export interface MapWorld {
  /** More of it keeps arriving, so look again now and then. */
  grows: boolean;
  /** Is the ground here loaded? */
  has(x: number, z: number): boolean;
  /** Trees standing in the 8 m square round a spot. */
  trees(x: number, z: number): number;
  roads(): Iterable<{ line: Float32Array; half: number; surface: number; legal?: string }>;
  /** Building walls: x, z, x, z, height. */
  walls(): Iterable<Float32Array>;
  /** Where cars are now. */
  cars?(): Iterable<{ x: number; z: number }>;
  /** The people riding along. */
  riders?(): Iterable<{ x: number; z: number; name: string; colour: string }>;
}

const PX = 184, NEAR = 300;
/** Ground colours by surface: grass, dirt, sand, gravel, tarmac, water, stream, mud, soft dirt. */
const GROUND = [[96, 116, 66], [150, 116, 76], [205, 184, 134], [146, 140, 128], [92, 92, 94], [70, 112, 138], [82, 124, 146], [96, 66, 42], [128, 94, 60]], WOOD = [50, 78, 44], UNKNOWN = [58, 60, 54];

/** A north-up picture of a square of country, painted a little at a time so riding never hitches. */
export class Painting {
  readonly canvas = document.createElement('canvas');
  private soil = document.createElement('canvas'); private img: ImageData;
  private job?: Generator<void>;
  /** The square the finished picture shows: its middle, and half its side. */
  at = { x: 1e9, z: 1e9, r: 1 };
  /** Seconds since it was painted. */
  age = 1e9;
  constructor(private t: Terrain, size: number, private n: number) { this.canvas.width = this.canvas.height = size; this.soil.width = this.soil.height = n; this.img = new ImageData(n, n); }
  get busy() { return !!this.job; }
  forget() { this.job = undefined; this.at.x = 1e9; }
  start(w: MapWorld, x: number, z: number, r: number) { this.job = this.paint(w, x, z, r); }
  step(ms: number) { const end = performance.now() + ms; while (this.job && performance.now() < end) if (this.job.next().done) this.job = undefined; }

  private *paint(w: MapWorld, x: number, z: number, r: number) {
    const t = this.t, { n: N } = this, d = this.img.data, g = this.canvas.getContext('2d')!, W = this.canvas.width, step = (2 * r) / N, k = W / (2 * r);
    for (let j = 0, o = 0; j < N; j++, j % 4 || (yield)) for (let i = 0; i < N; i++, o += 4) {
      const X = x - r + (i + 0.5) * step, Z = z - r + (j + 0.5) * step;
      let c = UNKNOWN, shade = 1;
      if (w.has(X, Z)) {
        const s = t.surfaceIndexAt(X, Z), e = Math.max(3, step);
        c = GROUND[s] ?? GROUND[0];
        if (s === 0 && w.trees(X, Z) > 0) c = WOOD;
        // Light from the north-west, so hills stand out.
        if (s < 5) shade = Math.min(1.35, Math.max(0.65, 1 + (t.heightAt(X + e, Z + e) - t.heightAt(X - e, Z - e)) / e * 0.35));
      }
      d[o] = c[0] * shade; d[o + 1] = c[1] * shade; d[o + 2] = c[2] * shade; d[o + 3] = 255;
    }
    this.at = { x, z, r }; this.age = 0;
    this.soil.getContext('2d')!.putImageData(this.img, 0, 0);
    g.drawImage(this.soil, 0, 0, W, W);
    if (r < 1200) {
      g.strokeStyle = '#d9cdb8'; g.lineWidth = Math.max(1.5, 1.6 * k); g.beginPath();
      for (const q of w.walls()) for (let i = 0; i < q.length; i += 5) if (Math.abs(q[i] - x) < r && Math.abs(q[i + 1] - z) < r) { g.moveTo((q[i] - x + r) * k, (q[i + 1] - z + r) * k); g.lineTo((q[i + 2] - x + r) * k, (q[i + 3] - z + r) * k); }
      g.stroke();
    }
    // Dark edges first, then the roads on top, so junctions join up.
    const near = [...w.roads()].filter(({ line: l }) => { for (let i = 0; i < l.length; i += 8) if (Math.abs(l[i] - x) < r + 60 && Math.abs(l[i + 1] - z) < r + 60) return true; return false; });
    g.lineCap = g.lineJoin = 'round';
    for (const pass of [0, 1]) for (const { line: l, half, surface, legal } of near) {
      const paved = surface === 4, wide = Math.max(paved ? 4.5 : 3, 2 * half * k);
      g.lineWidth = pass ? wide : wide + 3; g.strokeStyle = pass ? (paved ? '#f3efe6' : legal ? '#e0703c' : '#e0a862') : 'rgb(30 27 20 / 0.7)';
      g.beginPath();
      for (let i = 0; i < l.length; i += 2) { const X = (l[i] - x + r) * k, Z = (l[i + 1] - z + r) * k; if (i) g.lineTo(X, Z); else g.moveTo(X, Z); }
      g.stroke();
    }
  }
}

/** The bike's arrow, pointing `turn` clockwise from up. */
export function arrow(g: CanvasRenderingContext2D, x: number, y: number, turn: number, s = 1) {
  g.save(); g.translate(x, y); g.rotate(turn); g.scale(s, s);
  g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath();
  g.fillStyle = '#f0a02c'; g.strokeStyle = '#1c1509'; g.lineWidth = 3; g.lineJoin = 'round'; g.stroke(); g.fill();
  g.restore();
}
/** A car on the map. */
export function dot(g: CanvasRenderingContext2D, x: number, y: number, r = 3, colour = '#f7f4ec') { g.fillStyle = colour; g.strokeStyle = '#1c1509'; g.lineWidth = 1.6; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); g.fill(); }
/** Heading, clockwise from north. */
export const bearing = (b: Motorcycle) => Math.atan2(b.heading.x, -b.heading.z);

/** The round map in the corner: the way you're heading is up. It is always there while you ride. */
export class MiniMap {
  private el = document.getElementById('minimap') as HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private pic: Painting;
  private world?: MapWorld;

  constructor(t: Terrain) {
    const d = Math.min(devicePixelRatio || 1, 2);
    this.el.width = this.el.height = PX * d;
    this.g = this.el.getContext('2d')!; this.g.scale(d, d);
    this.pic = new Painting(t, 760, 220);
  }
  /** Hand over a new world, or nothing if the same one was edited. */
  use(world?: MapWorld) { this.pic.age = 1e9; if (world) { this.world = world; this.pic.forget(); } }

  update(b: Motorcycle, dt: number) {
    if (!this.world) return;
    const r = NEAR, { x, z } = b.pos, p = this.pic, g = this.g, c = PX / 2, far = Math.hypot(x - p.at.x, z - p.at.z);
    p.age += dt;
    if (!p.busy && (p.age > (this.world.grows ? 4 : 1e8) || far > r * 0.2)) p.start(this.world, x, z, r * 1.35);
    p.step(far > 2 * r ? Infinity : 1.2); // somewhere new: all at once
    const up = bearing(b), k = c / r, s = 2 * p.at.r * k;
    g.clearRect(0, 0, PX, PX);
    g.save();
    g.beginPath(); g.arc(c, c, c - 2, 0, 7); g.clip();
    g.fillStyle = `rgb(${UNKNOWN})`; g.fillRect(0, 0, PX, PX);
    g.translate(c, c); g.rotate(-up);
    g.drawImage(p.canvas, (p.at.x - x) * k - s / 2, (p.at.z - z) * k - s / 2, s, s);
    for (const q of this.world.cars?.() ?? []) if (Math.hypot(q.x - x, q.z - z) < r) dot(g, (q.x - x) * k, (q.z - z) * k);
    // Friends too far away to fit sit on the rim, showing which way they are.
    for (const q of this.world.riders?.() ?? []) { const d = Math.hypot(q.x - x, q.z - z), s = d > r * 0.93 ? (r * 0.93) / d : 1; dot(g, (q.x - x) * k * s, (q.z - z) * k * s, s < 1 ? 4 : 5.5, q.colour); }
    g.restore();
    g.strokeStyle = 'rgb(20 18 14 / 0.75)'; g.lineWidth = 4; g.beginPath(); g.arc(c, c, c - 2, 0, 7); g.stroke();
    const nx = c - Math.sin(up) * (c - 14), ny = c - Math.cos(up) * (c - 14);
    g.fillStyle = 'rgb(20 18 14 / 0.8)'; g.beginPath(); g.arc(nx, ny, 9, 0, 7); g.fill();
    g.fillStyle = '#f3efe6'; g.font = "700 13px 'Avenir Next Condensed', 'Roboto Condensed', sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', nx, ny + 0.5);
    arrow(g, c, c, 0);
  }
}
