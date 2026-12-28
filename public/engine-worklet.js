/**
 * Four-stroke, synthesised per firing event, one or more evenly spaced cylinders.
 * One combustion pulse per cylinder every two crank turns excites a pipe (delay line with
 * inverted reflection) and two body resonances. Load opens the tone up;
 * closed throttle gives a hollow burble with the odd pop.
 */
class Engine extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 0, minValue: 0, maxValue: 20000, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'on', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }
  constructor(o) {
    super();
    const s = (o.processorOptions && o.processorOptions.sound) || {};
    this.tune(s);
    this.port.onmessage = (e) => this.tune(e.data);
    this.phase = 0; this.rpm = 0; this.load = 0; this.on = 0;
    this.amp = 1; this.t = 1e9; this.pop = 0; this.popT = 1e9;
    this.line = new Float32Array(4096); this.w = 0; this.lpRef = 0;
    this.b1 = [0, 0]; this.b2 = [0, 0]; this.lp = 0; this.lp2 = 0; this.hp = 0; this.hpx = 0; this.nz = 0;
  }
  tune(s) { this.pipe = s.pipeHz || 95; this.bark = s.bark || 0.6; this.thump = s.thump || 1; this.cyl = s.cylinders || 1; this.n = 0; }
  res(st, x, f, r) { // two-pole resonator, unity gain at its peak
    const w = (2 * Math.PI * f) / sampleRate;
    const y = x * (1 - r) * 2 * Math.sin(w) + 2 * r * Math.cos(w) * st[0] - r * r * st[1];
    st[1] = st[0]; st[0] = y; return y;
  }
  process(_, outputs, p) {
    const out = outputs[0][0], sr = sampleRate;
    const delay = Math.min(4000, sr / (this.pipe * 2));
    for (let i = 0; i < out.length; i++) {
      this.rpm += (p.rpm[0] - this.rpm) * 0.0025;
      this.load += (p.load[0] - this.load) * 0.004;
      this.on += (p.on[0] - this.on) * 0.001;
      const rpm = this.rpm, load = this.load, cyc = (rpm / 120) * this.cyl; // power strokes per second
      const prev = this.phase;
      this.phase += cyc / sr;
      if (this.phase >= 1) {
        this.phase -= 1; this.t = 0; this.n = (this.n + 1) % this.cyl;
        // no two bangs are the same, least of all at idle
        const rough = 0.3 * Math.exp(-rpm / 2600) + 0.07;
        this.amp = (0.5 + 0.5 * load) * (1 - rough / 2 + Math.random() * rough);
        // no four cylinders are quite alike either: adds the growl under the scream
        if (this.cyl > 1) this.amp *= [1, 0.8, 0.93, 0.74][this.n % 4];
        if (load < 0.06 && rpm > 3800 && Math.random() < 0.1) { this.popT = 0; this.pop = 0.5 + Math.random() * 0.7; }
      }
      this.t += 1 / sr; this.popT += 1 / sr;
      const white = Math.random() * 2 - 1;
      // blowdown pulse: sharp front, tail set by crank speed
      const tail = (0.0011 + 0.0055 / (1 + rpm / 2500)) / Math.sqrt(this.cyl);
      const e = this.t < 0.0004 ? this.t / 0.0004 : Math.exp(-(this.t - 0.0004) / tail);
      let x = this.amp * e * (1 + white * (0.22 + 0.4 * load));
      x -= this.amp * 0.32 * Math.exp(-this.t / (tail * 3.2));
      if (this.popT < 0.03) x += this.pop * Math.exp(-this.popT / 0.004) * (0.4 + white * 0.8);
      // pipe
      const ri = (this.w - delay + 8192) % 4096, r0 = ri | 0, fr = ri - r0;
      const ref = this.line[r0] * (1 - fr) + this.line[(r0 + 1) & 4095] * fr;
      this.lpRef += (ref - this.lpRef) * (0.24 + 0.3 * load);
      const y = x - this.lpRef * 0.62;
      this.line[this.w] = y; this.w = (this.w + 1) & 4095;
      const body = this.res(this.b1, y * 1.5, 78 + rpm * 0.004, 0.988) * this.thump;
      const bark = this.res(this.b2, y * 2.6, 430 + rpm * 0.035, 0.965) * this.bark * (0.35 + load);
      // intake breath and top-end clatter
      this.nz += (white - this.nz) * 0.2;
      const suck = this.nz * Math.max(0, Math.sin(6.2832 * (this.phase - 0.5))) * (0.05 + 0.3 * load) * Math.min(1, rpm / 5000);
      const tick = ((this.phase * 2) % 1 < (prev * 2) % 1 ? 1 : 0) * 0.16 / this.cyl + Math.sin(this.phase * 6.2832 * 28 / this.cyl) * 0.012 * Math.min(1, rpm / 4000);
      let s = y * 0.5 + body * 0.75 + bark + suck + tick;
      const cut = 0.1 + 0.42 * load + Math.min(0.22, rpm / 42000);
      this.lp += (s - this.lp) * cut; this.lp2 += (this.lp - this.lp2) * Math.min(1, cut * 1.6);
      s = this.lp2;
      this.hp = 0.9965 * (this.hp + s - this.hpx); this.hpx = s;
      out[i] = Math.tanh(this.hp * (1.7 - load * 0.35)) * this.on * 0.8;
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    return true;
  }
}
registerProcessor('engine', Engine);
