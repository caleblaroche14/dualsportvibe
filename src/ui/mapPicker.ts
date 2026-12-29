import { mercX, mercY, unmercX, unmercY, type LatLon } from '../roads/geo';

/** Small draggable OpenStreetMap view with the area to build marked on it. */
export class MapPicker {
  center: LatLon = { lat: 38.5738, lon: -109.5462 };
  size = 8192;
  private zoom = 13;
  private tiles = new Map<string, HTMLImageElement>();
  private g: CanvasRenderingContext2D;

  constructor(private c: HTMLCanvasElement, private moved: () => void) {
    new ResizeObserver(() => this.draw()).observe(c); // also when it's first shown: hidden, there is nothing to draw on
    this.g = c.getContext('2d')!;
    let drag = false, at = [0, 0];
    c.addEventListener('pointerdown', (e) => { drag = true; at = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointerup', () => (drag = false));
    c.addEventListener('pointercancel', () => (drag = false));
    c.addEventListener('pointermove', (e) => { if (!drag) return; this.pan(at[0] - e.clientX, at[1] - e.clientY); at = [e.clientX, e.clientY]; });
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.wheel += e.deltaY; if (Math.abs(this.wheel) > 60) { this.zoomBy(this.wheel < 0 ? 1 : -1); this.wheel = 0; } }, { passive: false });
    c.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: [-40, 0], ArrowRight: [40, 0], ArrowUp: [0, -40], ArrowDown: [0, 40] }[e.key];
      if (step) { e.preventDefault(); this.pan(step[0], step[1]); }
      if (e.key === '+' || e.key === '=') this.zoomBy(1);
      if (e.key === '-') this.zoomBy(-1);
    });
  }
  private wheel = 0;
  go(p: LatLon) { this.center = { lat: p.lat, lon: p.lon }; this.fit(); }
  /** Zoom so the whole square shows, with room round it. */
  fit() {
    const H = this.c.clientHeight || 300, px = (z: number) => this.size / ((40075016 * Math.cos((this.center.lat * Math.PI) / 180)) / (256 * 2 ** z));
    this.zoom = 14; while (this.zoom > 8 && px(this.zoom) > H * 0.8) this.zoom--;
    this.draw();
  }
  zoomBy(d: number) { this.zoom = Math.max(3, Math.min(16, this.zoom + d)); this.draw(); }
  private pan(dx: number, dy: number) {
    const w = 256 * 2 ** this.zoom;
    const lat = unmercY(Math.max(0.05, Math.min(0.95, mercY(this.center.lat) + dy / w)));
    this.center = { lat: Math.max(-79, Math.min(79, lat)), lon: ((unmercX(mercX(this.center.lon) + dx / w) + 540) % 360) - 180 };
    this.moved(); this.draw();
  }

  draw() {
    const { c, g } = this, W = c.clientWidth, H = c.clientHeight, dpr = Math.min(devicePixelRatio, 2);
    if (!W) return;
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#d9d5cb'; g.fillRect(0, 0, W, H);
    const k = 2 ** this.zoom, px = mercX(this.center.lon) * k * 256 - W / 2, py = mercY(this.center.lat) * k * 256 - H / 2;
    for (let ty = Math.floor(py / 256); ty * 256 < py + H; ty++) for (let tx = Math.floor(px / 256); tx * 256 < px + W; tx++) {
      if (ty < 0 || ty >= k) continue;
      const key = `${this.zoom}/${((tx % k) + k) % k}/${ty}`;
      let img = this.tiles.get(key);
      if (!img) {
        if (this.tiles.size > 200) this.tiles.clear();
        img = new Image(); img.onload = () => this.draw(); img.src = `https://tile.openstreetmap.org/${key}.png`;
        this.tiles.set(key, img);
      }
      if (img.complete && img.naturalWidth) g.drawImage(img, Math.round(tx * 256 - px), Math.round(ty * 256 - py), 256, 256);
    }
    const side = Math.max(6, this.size / ((40075016 * Math.cos((this.center.lat * Math.PI) / 180)) / (256 * k)));
    const x = (W - side) / 2, y = (H - side) / 2;
    g.fillStyle = 'rgb(20 18 14 / 0.35)'; g.beginPath(); g.rect(0, 0, W, H); g.rect(x, y, side, side); g.fill('evenodd');
    g.strokeStyle = '#d9480f'; g.lineWidth = 2.5; g.strokeRect(x, y, side, side);
  }
}
