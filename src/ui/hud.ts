import { PHONE } from '../phone';
import type { Motorcycle } from '../physics/motorcycle';
import type { RiderInput } from '../physics/rider';
import { BlendBike } from '../v3/bike';
import { InjuryPanel } from './injuryPanel';
import { clamp } from '../physics/math';

const INK = '#f3efe6', HOT = '#f0a02c', RED = '#e5482f', FAINT = 'rgb(243 239 230 / 0.28)', BACK = 'rgb(20 18 14 / 0.62)';
const FACE = "'Avenir Next Condensed','DIN Condensed','Roboto Condensed','Arial Narrow',sans-serif";
const DEG = 180 / Math.PI;

export class Hud {
  metric = false;
  readonly el = document.getElementById('hud')!;
  private dash = canvas('dash', 300, 190);
  private body = canvas('body-gauge', 250, 190);
  private status = document.getElementById('status')!;
  private crash = new InjuryPanel();
  private tele = document.getElementById('telemetry')!;
  private toastEl = document.getElementById('toast')!;
  private toastTimer = 0;
  private hint = document.getElementById('hint')!;
  private stuckSince = 0;

  toast(s: string, ms = 1600) {
    this.toastEl.textContent = s; this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }
  private hurt = '';
  /** What crashing has broken. */
  damage(list: string[]) { const s = list.join(', '); if (s === this.hurt) return; this.hurt = s; document.getElementById('broken')!.textContent = s; }
  toggleTelemetry() { this.tele.hidden = !this.tele.hidden; }

  setStatus(bike: string, auto: boolean) {
    this.status.innerHTML = `<b></b><span></span><span id="where"></span><span id="broken" role="status"></span>`; this.hurt = '';
    this.where = '';
    this.status.children[0].textContent = bike;
    this.status.children[1].textContent = auto ? 'Auto shift' : '';
  }

  update(b: Motorcycle, i: RiderInput, fps: number) {
    this.crash.update(b.crashed, b.ragdoll, this.metric);
    this.el.classList.toggle('down', !!b.crashed);
    this.explainStuck(b, i);
    this.drawDash(b, i);
    this.drawBody(b, i);
    if (!this.tele.hidden) {
      const [f, r] = b.wheels, n = (v: number, d = 0, w = 6) => v.toFixed(d).padStart(w);
      this.tele.textContent = [
        `fps ${n(fps)}   surface ${r.surface.name}`,
        `lean ${n(b.lean * DEG, 1)}  want ${n(b.brain.leanTarget * DEG, 1)}`,
        `bars ${n(b.steer * DEG, 1)}  pitch ${n(b.pitch * DEG, 1)}`,
        `clutch ${n(b.drive.engagement * 100)}%  throttle ${n(b.brain.out.throttle * 100)}%`,
        `          front   rear`,
        `load N   ${n(f.load)} ${n(r.load)}`,
        `travel mm${n(f.x * 1000)} ${n(r.x * 1000)}`,
        `slip     ${n(f.slipX, 2)} ${n(r.slipX, 2)}`,
        `grip use ${n(f.rho, 2)} ${n(r.rho, 2)}`,
      ].join('\n');
    }
  }

  private where = '';
  /** Road name and elevation, on real places. */
  setWhere(s: string) { if (s !== this.where) { this.where = s; this.status.children[2].textContent = s; } }

  /** Gas on but going nowhere: say why. */
  private explainStuck(b: Motorcycle, i: RiderInput) {
    const now = performance.now();
    if (i.throttle < 0.3 || b.speed > 3 || b.crashed) this.stuckSince = now;
    const why = !b.drive.running ? PHONE ? 'Engine stalled. Tap here to start it' : 'Engine stalled. Hold Shift, press X to start, then ease off Shift'
      : b.drive.gear === 0 ? PHONE ? 'In neutral. Tap Gear +' : 'In neutral. Press E for 1st'
      : i.clutch > 0.5 ? 'Clutch is pulled in. Let go of Shift'
      : i.rearBrake > 0.3 || i.frontBrake > 0.3 ? 'Brake is on'
      : b.drive.gear > 1 ? PHONE ? 'Gear is too high to pull away. Tap Gear −' : 'Gear is too high to pull away. Press Q' : '';
    this.hint.hidden = !why || now - this.stuckSince < 700;
    if (this.hint.textContent !== why) this.hint.textContent = why;
  }

  private drawDash(b: Motorcycle, i: RiderInput) {
    const g = this.dash; g.clearRect(0, 0, 300, 190);
    plate(g, 300, 190);
    const e = b.spec.engine, max = Math.ceil((e.limiter + 300) / 1000) * 1000, rpm = b.drive.rpm;
    // rev bar: one cell per 250 rpm, taller toward redline
    const cells = max / 250, w = 268 / cells;
    for (let c = 0; c < cells; c++) {
      const at = c * 250, red = at >= e.redline, h = 16 + 26 * (c / cells) ** 1.8;
      g.fillStyle = rpm > at ? (red ? RED : rpm > e.redline ? RED : HOT) : red ? 'rgb(229 72 47 / 0.4)' : FAINT;
      g.fillRect(16 + c * w, 58 - h, w - 1.5, h);
    }
    g.fillStyle = INK; g.font = `600 12px ${FACE}`; g.textAlign = 'center';
    for (let k = 0; k <= max / 1000; k += 2) g.fillText(`${k}`, clamp(16 + (k * 1000 / 250) * w, 20, 282), 72);

    const v = Math.abs(b.forwardSpeed) * (this.metric ? 3.6 : 2.237);
    g.textAlign = 'right'; g.font = `700 ${v >= 99.5 ? 62 : 82}px ${FACE}`; g.fillText(`${Math.round(v)}`, 196, 146);
    g.font = `600 17px ${FACE}`; g.fillText(this.metric ? 'km/h' : 'mph', 196, 168);
    g.textAlign = 'center'; g.font = `700 82px ${FACE}`;
    g.fillStyle = b.drive.limiting ? RED : b.drive.shifting ? FAINT : INK;
    g.fillText(b.drive.gear === 0 ? 'N' : `${b.drive.gear}`, 250, 146);
    g.font = `600 17px ${FACE}`; g.fillStyle = INK; g.fillText(b.drive.running ? 'gear' : 'stalled, X', 250, 168);
    // controls, left edge
    bar(g, 18, 84, 88, i.throttle, HOT, 'T'); bar(g, 40, 84, 88, i.frontBrake, RED, 'F'); bar(g, 62, 84, 88, b instanceof BlendBike ? Math.max(i.frontBrake, i.rearBrake) : i.rearBrake, RED, 'R'); // main physics works both wheels off the one brake
    if (i.clutch > 0.02) bar(g, 84, 84, 88, i.clutch, INK, 'C');
  }

  /** Rear view: bike lean against the horizon, rider's mass, suspension. */
  private drawBody(b: Motorcycle, i: RiderInput) {
    const g = this.body; g.clearRect(0, 0, 250, 190);
    plate(g, 250, 190);
    const cx = 92, gy = 150;
    g.strokeStyle = FAINT; g.lineWidth = 2;
    g.beginPath(); g.moveTo(18, gy); g.lineTo(166, gy); g.stroke();
    // lean scale
    for (const a of [-45, -30, -15, 0, 15, 30, 45]) {
      const r = a / DEG; g.beginPath();
      g.moveTo(cx + Math.sin(r) * 116, gy - Math.cos(r) * 116); g.lineTo(cx + Math.sin(r) * 124, gy - Math.cos(r) * 124); g.stroke();
    }
    g.save(); g.translate(cx, gy); g.rotate(clamp(b.roll, -1.5, 1.5));
    g.strokeStyle = INK; g.lineCap = 'round';
    g.lineWidth = 9; g.beginPath(); g.moveTo(0, -6); g.lineTo(0, -40); g.stroke();
    g.lineWidth = 6; g.beginPath(); g.moveTo(0, -40); g.lineTo(0, -66); g.stroke();
    g.lineWidth = 4; g.beginPath(); g.moveTo(-25, -70); g.lineTo(25, -70); g.stroke();
    // rider mass, moved by body english
    const o = b.brain.out.offset;
    if (b.rider.attached) { g.fillStyle = HOT; g.beginPath(); g.arc(o[2] * 90, -92 - o[1] * 60, 10, 0, 7); g.fill(); }
    g.restore();
    g.fillStyle = INK; g.font = `700 22px ${FACE}`; g.textAlign = 'center';
    g.fillText(`${Math.abs(Math.round(b.lean * DEG))}°`, cx, 176);
    // fore/aft weight pad
    const px = 208, py = 58;
    g.strokeStyle = FAINT; g.lineWidth = 2; g.strokeRect(px - 26, py - 36, 52, 72);
    g.beginPath(); g.moveTo(px - 26, py); g.lineTo(px + 26, py); g.moveTo(px, py - 36); g.lineTo(px, py + 36); g.stroke();
    g.fillStyle = HOT; g.beginPath(); g.arc(px + b.brain.out.leanX * 20, py - i.leanY * 30, 6, 0, 7); g.fill();
    g.fillStyle = INK; g.font = `600 13px ${FACE}`; g.fillText('weight', px, 110);
    b.wheels.forEach((w, k) => {
      const x = px - 20 + k * 26, h = 44, t = clamp(w.x / w.spec.travel, 0, 1);
      g.fillStyle = FAINT; g.fillRect(x, 122, 14, h);
      g.fillStyle = t > 0.93 ? RED : w.load > 0 ? INK : 'rgb(243 239 230 / 0.5)'; g.fillRect(x, 122, 14, h * t);
    });
    g.fillStyle = INK; g.fillText('front  rear', px, 181);
  }
}

function canvas(id: string, w: number, h: number) {
  const c = document.getElementById(id) as HTMLCanvasElement, s = 2;
  c.width = w * s; c.height = h * s;
  const g = c.getContext('2d')!; g.scale(s, s);
  return g;
}
function plate(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = BACK; g.beginPath(); g.roundRect(0, 0, w, h, 6); g.fill();
}
function bar(g: CanvasRenderingContext2D, x: number, y: number, h: number, v: number, color: string, label: string) {
  g.fillStyle = FAINT; g.fillRect(x, y, 13, h - 16);
  g.fillStyle = color; g.fillRect(x, y + (h - 16) * (1 - v), 13, (h - 16) * v);
  g.fillStyle = INK; g.font = `600 13px ${FACE}`; g.textAlign = 'center'; g.fillText(label, x + 6.5, y + h);
}
