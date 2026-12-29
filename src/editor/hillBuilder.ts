import * as THREE from 'three';
import type { Input } from '../input/input';
import { clamp } from '../physics/math';
import { FOOT, THEMES, type HillPlan } from '../world/hillclimb';
import { clean, decode, designOf, dropHill, dry, encode, GROUNDS, keepHill, KINDS, LIMITS, loadDraft, myHills, newId, planOf, saveDraft, section, spans, starter, type Design, type Section } from '../world/hillDesign';
import { HillView } from './hillView';

const NAMES: Record<Section['kind'], string> = { clear: 'Clear', spine: 'Razorback', shelf: 'Shelf', gone: 'Washed out', tilt: 'Off-camber' };
const ABOUT: Record<Section['kind'], string> = { clear: 'Nothing nasty about the trail itself.', spine: 'The ground drops away on both sides. Width sets how thin it gets.', shelf: 'The trail has slid away, all but a ledge down one side.', gone: 'The trail is washed out right across, with rubble at the bottom.', tilt: 'The whole trail leans over to one side.' };
type Num = 'grade' | 'len' | 'turn' | 'half' | 'bad' | 'rocks' | 'ledges' | 'boulders' | 'whoops' | 'jump';
/** Slider, its range, and how many of its steps make one of the design's units. */
const DIALS: [Num, string, number, number, number, number][] = [
  ['grade', 'Steepness', LIMITS.grade[0] * 100, LIMITS.grade[1] * 100, 1, 100], ['len', 'Length', LIMITS.len[0], LIMITS.len[1], 1, 1], ['turn', 'Bend', LIMITS.turn[0], LIMITS.turn[1], 1, 1], ['half', 'Width', LIMITS.half[0] * 10, LIMITS.half[1] * 10, 1, 10], ['bad', 'How bad', 0, 10, 1, 10],
  ['rocks', 'Rocks', 0, 10, 1, 10], ['ledges', 'Ledges', 0, 10, 1, 10], ['boulders', 'Boulders', 0, 10, 1, 10], ['whoops', 'Whoops', 0, 10, 1, 10], ['jump', 'Jump', 0, 25, 1, 10],
];
const dial = ([k, name, lo, hi, step]: (typeof DIALS)[number]) => `<label data-row="${k}">${name} <output></output><input type="range" data-dial="${k}" min="${lo}" max="${hi}" step="${step}"></label>`;
const _v = new THREE.Vector3(), _r = new THREE.Raycaster(), _m = new THREE.Vector2();

/** Build a hillclimb: pull it about in 3D or on its side view, set each section in the panel, save it and ride it. */
export class HillBuilder {
  open = false;
  design!: Design; private plan!: HillPlan; private pick = 0;
  private view?: HillView;
  private el = document.getElementById('builder')!; private side: HTMLCanvasElement;
  private focus = new THREE.Vector3(); private want = new THREE.Vector3(); private yaw = 0.9; private tilt = 0.72; private dist = 105;
  private changed = true; /** The trees and flags are up to date too. */ private done = false; private quiet = 0; private wait = 0;
  private handles: THREE.Mesh[] = []; private outline = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffb020, depthTest: false, transparent: true }));
  private past: string[] = []; private stamp = 0; private kept = ''; private sure = 0;
  private fingers = new Map<number, [number, number]>();
  private held?: { how: '3d' | 'side' | 'orbit'; i: number; x: number; y: number; from: Design; moved: boolean; scale: { u: number; h: number } };

  constructor(private camera: THREE.PerspectiveCamera, private canvas: HTMLCanvasElement, private input: Input, private cb: { ride: (d: Design, from?: number) => void; close: () => void; saved: () => void; toast: (s: string) => void; metric: () => boolean }) {
    this.el.innerHTML = `
      <div class="b-top"><button type="button" data-do="close">Back</button><button type="button" data-do="undo">Undo</button><span id="b-stats" role="status"></span></div>
      <canvas id="b-side" aria-label="The hill from the side. Drag a point to change how steep and how long a section is"></canvas>
      <div class="b-panel">
        <div class="b-scroll">
          <label class="b-name">Name<input id="b-name" maxlength="24" autocomplete="off" spellcheck="false"></label>
          <div class="row"><button type="button" data-do="new">New hill</button><button type="button" data-do="random">Random hill</button><button type="button" data-do="paste">Paste code</button></div>
          <div id="b-list" class="chips"></div>
          <div class="b-head"><h2 id="b-which"></h2><button type="button" data-do="prev" aria-label="Section below">▼</button><button type="button" data-do="next" aria-label="Section above">▲</button></div>
          <div class="row"><button type="button" data-do="add">Add above</button><button type="button" data-do="copy">Copy</button><button type="button" data-do="cut">Delete</button></div>
          ${DIALS.slice(0, 4).map(dial).join('')}
          <h3>Trail</h3><div class="chips" data-set="kind">${KINDS.map((k) => `<button type="button" data-v="${k}">${NAMES[k]}</button>`).join('')}</div><p class="hint" id="b-about"></p>
          ${dial(DIALS[4])}<div class="chips" data-set="side" data-row="side"><button type="button" data-v="-1">Left side</button><button type="button" data-v="1">Right side</button></div>
          <h3>Surface</h3><div class="chips" data-set="ground">${GROUNDS.map(([n], i) => `<button type="button" data-v="${i}">${n}</button>`).join('')}</div>
          <h3>In the way</h3>${DIALS.slice(5).map(dial).join('')}
          <div class="b-ticks"><label><input type="checkbox" data-tick="creek">Creek crossing</label><label><input type="checkbox" data-tick="mud">Mud hole</label><label><input type="checkbox" data-tick="stop">Checkpoint</label></div><p class="hint" id="b-dry"></p>
          <h2>Whole hill</h2><div class="chips" data-all="theme">${THEMES.map((t) => `<button type="button" data-v="${t.name}">${t.name[0].toUpperCase() + t.name.slice(1)}</button>`).join('')}</div>
          <h3>Easier way round the last section</h3><div class="chips" data-all="easy"><button type="button" data-v="0">None</button><button type="button" data-v="-1">On the left</button><button type="button" data-v="1">On the right</button></div>
          <div class="row"><button type="button" data-do="shuffle">Shuffle the scenery</button><button type="button" data-do="code">Copy code</button><button type="button" data-do="drop">Delete hill</button></div>
          <p class="hint">Drag a dot on the hill, or on the side view, to make its section steeper, longer or bendier. Drag anywhere else to look around, scroll to zoom, and use W A S D to move.</p>
        </div>
        <div class="b-foot"><button type="button" data-do="save">Save</button><button type="button" data-do="here">Ride from this section</button><button type="button" data-do="ride" class="primary">Ride it</button></div>
      </div>`;
    this.side = this.$('b-side');
    this.el.querySelectorAll<HTMLElement>('[data-do]').forEach((b) => (b.onclick = () => this.act(b.dataset.do!)));
    this.el.querySelectorAll<HTMLInputElement>('[data-dial]').forEach((e) => (e.oninput = () => { const d = DIALS.find((q) => q[0] === e.dataset.dial)!; this.edit((s) => { s[d[0]] = +e.value / d[5]; }, d[0]); }));
    this.el.querySelectorAll<HTMLInputElement>('[data-tick]').forEach((e) => (e.onchange = () => this.edit((s) => { s[e.dataset.tick as 'creek' | 'mud' | 'stop'] = e.checked; })));
    this.el.querySelectorAll<HTMLElement>('[data-set] button').forEach((b) => (b.onclick = () => this.edit((s) => {
      const k = b.parentElement!.dataset.set, v = b.dataset.v!;
      if (k === 'kind') { s.kind = v as Section['kind']; if (v === 'spine' && s.half > 1.6) s.half = 1.2; } else if (k === 'side') s.side = v === '1' ? 1 : -1; else s.ground = +v;
    })));
    this.el.querySelectorAll<HTMLElement>('[data-all] button').forEach((b) => (b.onclick = () => this.change((d) => { if (b.parentElement!.dataset.all === 'theme') d.theme = b.dataset.v!; else d.easy = +b.dataset.v! as Design['easy']; })));
    this.$<HTMLInputElement>('b-name').oninput = (e) => { this.design.name = (e.target as HTMLInputElement).value.slice(0, 24); saveDraft(this.design); this.marks(); };
    this.$<HTMLInputElement>('b-name').onchange = () => this.change(() => {}, 'name');
    this.outline.renderOrder = 10; this.outline.frustumCulled = false;
    this.listen();
  }
  private $<T extends HTMLElement>(id: string) { return this.el.querySelector<T>('#' + id)!; }

  show(d?: Design) {
    this.open = true; this.el.hidden = false; document.body.classList.add('building');
    this.view ??= new HillView(); this.view.scene.add(this.outline); this.past = []; this.stamp = 0;
    this.load(d ?? loadDraft() ?? starter()); this.focus.copy(this.want);
    this.el.querySelector<HTMLElement>('.b-scroll')!.scrollTop = 0;
  }
  hide() {
    this.open = false; this.el.hidden = true; document.body.classList.remove('building'); this.held = undefined; this.fingers.clear(); saveDraft(this.design);
    for (const h of this.handles) { h.geometry.dispose(); (h.material as THREE.Material).dispose(); } this.handles = [];
    this.view?.dispose(); this.view = undefined; // it's a lot of ground to keep around
  }
  private load(d: Design) { this.design = clean(d); this.kept = myHills().filter((h) => h.id === this.design.id).map(encode)[0] ?? ''; this.pick = 0; this.fresh(); this.aim(); }

  // ------------------------------------------------------------------ changes
  /** Remember how things were. Changes of the same thing in quick succession count as one. */
  private note(what = '') { const now = performance.now(), key = what && `${what}${this.pick}`; if (!key || key !== this.last || now - this.stamp > 900) { this.past.push(JSON.stringify([this.design, this.pick])); if (this.past.length > 100) this.past.shift(); } this.last = key; this.stamp = now; }
  private last = '';
  private change(f: (d: Design) => void, what = '') { this.note(what); const d = structuredClone(this.design); f(d); this.design = clean(d); this.pick = Math.min(this.pick, this.design.sections.length - 1); this.fresh(); }
  private edit(f: (s: Section) => void, what = '') { this.change((d) => f(d.sections[this.pick]), what); }
  private fresh() { this.plan = planOf(this.design); this.changed = true; this.done = false; this.quiet = 0; saveDraft(this.design); this.marks(); }
  private undo() { const u = this.past.pop(); if (!u) return this.cb.toast('Nothing to undo'); const [d, i] = JSON.parse(u); this.design = clean(d); this.pick = Math.min(i, this.design.sections.length - 1); this.last = ''; this.kept = myHills().filter((h) => h.id === this.design.id).map(encode)[0] ?? ''; this.fresh(); this.aim(); }
  private choose(i: number) { this.pick = clamp(i, 0, this.design.sections.length - 1); this.marks(); this.aim(); }
  private aim() { const [a, b] = spans(this.design)[this.pick], u = (a + b) / 2; this.want.set(this.plan.middle(u), this.plan.climb(u), FOOT - u); }

  private act(what: string) {
    const d = this.design, i = this.pick;
    if (what !== 'drop') this.sure = 0;
    switch (what) {
      case 'close': return this.cb.close();
      case 'undo': return this.undo();
      case 'new': this.note(); return this.load(starter());
      case 'random': this.note(); return this.load(designOf(1 + Math.floor(Math.random() * 999998)));
      case 'paste': return void this.paste();
      case 'prev': return this.choose(i - 1);
      case 'next': return this.choose(i + 1);
      case 'add': case 'copy': {
        const s = what === 'copy' ? { ...d.sections[i] } : section({ grade: d.sections[i].grade, half: Math.max(1.5, d.sections[i].half), len: 40 });
        if (d.sections.length >= LIMITS.sections) return this.cb.toast(`${LIMITS.sections} sections is the most a hill can have`);
        if (this.plan.long + s.len > LIMITS.long) return this.cb.toast('This hill is as long as the map allows. Shorten something first');
        this.change((q) => { q.sections.splice(i + 1, 0, s); }); return this.choose(i + 1);
      }
      case 'cut': if (d.sections.length < 2) return this.cb.toast('A hill needs at least one section'); this.change((q) => { q.sections.splice(i, 1); }); return this.choose(Math.max(0, i - 1));
      case 'shuffle': return this.change((q) => { q.seed = 1 + Math.floor(Math.random() * 999998); });
      case 'save': return this.save();
      case 'code': return void navigator.clipboard.writeText(encode(d)).then(() => this.cb.toast('Hill code copied. Anyone can paste it into their builder'), () => this.cb.toast('The browser would not copy that'));
      case 'drop':
        if (!this.kept) return this.cb.toast('This hill is not saved, so there is nothing to delete');
        if (!this.sure) { this.sure = 1; return this.marks(); }
        dropHill(d.id); this.sure = 0; this.kept = ''; this.cb.saved(); this.marks(); return this.cb.toast(`Deleted ${d.name} from your hills. It stays open here until you leave it`);
      case 'ride': return this.cb.ride(clean(d));
      case 'here': return this.cb.ride(clean(d), spans(d)[i][0]);
    }
  }
  private save() {
    const d = clean(this.design); this.design.name = d.name;
    try { keepHill(d); this.kept = encode(d); this.cb.saved(); this.cb.toast(`Saved ${d.name}`); } catch { this.cb.toast('This browser would not save it. Use Copy code to keep it somewhere safe'); }
    this.marks();
  }
  private async paste() {
    let code: string | null = null; try { code = await navigator.clipboard.readText(); } catch { /* ask instead */ }
    let d = decode(code); if (!d) { code = prompt('Paste a hill code'); if (code === null) return; d = decode(code); }
    if (!d) return this.cb.toast('That is not a hill code'); this.note(); this.load({ ...d, id: newId() }); this.cb.toast(`Opened ${d.name}`);
  }

  // ------------------------------------------------------------------ the panel
  private long(m: number) { return this.cb.metric() ? `${m.toFixed(0)} m` : `${(m * 3.281).toFixed(0)} ft`; }
  private marks() {
    const d = this.design, s = d.sections[this.pick], name = this.$<HTMLInputElement>('b-name'), on = (q: string, v: string) => this.el.querySelectorAll<HTMLElement>(`${q} button`).forEach((b) => { b.classList.toggle('on', b.dataset.v === v); b.setAttribute('aria-pressed', `${b.dataset.v === v}`); });
    if (document.activeElement !== name) name.value = d.name;
    this.$('b-which').textContent = `Section ${this.pick + 1} of ${d.sections.length}`;
    for (const [k, , , , , per] of DIALS) {
      const row = this.el.querySelector<HTMLElement>(`[data-row=${k}]`)!, v = s[k], e = row.querySelector('input')!; e.value = `${Math.round(v * per)}`;
      if (k === 'turn') { const most = Math.min(LIMITS.turn[1], Math.floor(s.len * 0.4)); e.min = `${-most}`; e.max = `${most}`; e.value = `${v}`; }
      row.querySelector('output')!.textContent = k === 'grade' ? `${Math.round(v * 100)}%` : k === 'len' ? this.long(v) : k === 'turn' ? (v ? `${this.long(Math.abs(v))} ${v < 0 ? 'left' : 'right'}` : 'straight') : k === 'half' ? (this.cb.metric() ? `${(v * 2).toFixed(1)} m` : `${(v * 6.562).toFixed(1)} ft`) : k === 'jump' ? (v ? (this.cb.metric() ? `${v.toFixed(1)} m` : `${(v * 3.281).toFixed(1)} ft`) : 'none') : v ? `${Math.round(v * 100)}%` : k === 'bad' ? 'mild' : 'none';
    }
    on('[data-set=kind]', s.kind); on('[data-set=side]', `${s.side}`); on('[data-set=ground]', `${s.ground}`); on('[data-all=theme]', d.theme); on('[data-all=easy]', `${d.easy}`);
    this.el.querySelector<HTMLElement>('[data-row=bad]')!.hidden = s.kind === 'clear'; this.el.querySelector<HTMLElement>('[data-row=side]')!.hidden = s.kind !== 'shelf' && s.kind !== 'tilt';
    this.$('b-about').textContent = ABOUT[s.kind]; this.$('b-dry').textContent = dry(d, this.pick);
    this.el.querySelectorAll<HTMLInputElement>('[data-tick]').forEach((e) => (e.checked = s[e.dataset.tick as 'creek' | 'mud' | 'stop']));
    const top = Math.max(...d.sections.map((q) => q.grade)); this.$('b-stats').textContent = `${this.long(this.plan.rise)} up in ${this.long(this.plan.long)}, steepest ${Math.round(top * 100)}%`;
    const safe = this.kept && this.kept === encode(clean(d)), save = this.el.querySelector<HTMLButtonElement>('[data-do=save]')!; save.textContent = safe ? 'Saved' : 'Save'; save.disabled = !!safe;
    const drop = this.el.querySelector<HTMLElement>('[data-do=drop]')!; drop.hidden = !this.kept; drop.textContent = this.sure ? 'Really delete it?' : 'Delete hill';
    this.$('b-list').replaceChildren(...myHills().map((h) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = h.name; b.classList.toggle('on', h.id === d.id); b.onclick = () => { if (h.id === this.design.id) return; this.note(); this.load(h); }; return b; }));
    this.draw();
  }

  // ------------------------------------------------------------------ the side view
  private frame() {
    const w = this.side.clientWidth, h = this.side.clientHeight, p = this.plan, pad = 16, u0 = -25, u1 = p.long + 40; let lo = 1e9, hi = -1e9; for (let u = u0; u <= u1; u += 4) { const y = p.climb(u); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    const sx = (w - pad * 2) / (u1 - u0), sy = Math.min(sx * 2.2, (h - pad * 2) / Math.max(12, hi - lo));
    return { w, h, sx, sy, X: (u: number) => pad + (u - u0) * sx, Y: (y: number) => h - pad - (y - lo) * sy, U: (x: number) => (x - pad) / sx + u0 };
  }
  private draw() {
    const c = this.side, r = Math.min(2, devicePixelRatio), { w, h, sx, X, Y } = this.frame(), g = c.getContext('2d')!, p = this.plan, at = spans(this.design); if (!w) return;
    if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
    g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
    const path = (a: number, b: number) => { g.beginPath(); for (let u = a; u < b; u += Math.max(0.5, 1.5 / sx)) g.lineTo(X(u), Y(p.climb(u))); g.lineTo(X(b), Y(p.climb(b))); };
    path(-25, p.long + 40); g.lineTo(w, h); g.lineTo(0, h); g.fillStyle = 'rgb(243 239 230 / 0.12)'; g.fill();
    const [a, b] = at[this.pick]; path(a, b); g.lineTo(X(b), h); g.lineTo(X(a), h); g.fillStyle = 'rgb(240 160 44 / 0.28)'; g.fill();
    const COLOURS: Record<string, string> = { spine: '#ff7a6b', shelf: '#f0a02c', gone: '#e5482f', tilt: '#d9b36a' };
    at.forEach(([f, t], i) => { path(f, t); g.lineWidth = 3; g.strokeStyle = COLOURS[this.design.sections[i].kind] ?? '#f3efe6'; g.stroke(); });
    g.fillStyle = '#6fb7e8'; for (const u of p.fords) { g.beginPath(); g.arc(X(u), Y(p.climb(u)) + 7, 3.5, 0, 7); g.fill(); }
    at.forEach(([, t], i) => { g.beginPath(); g.arc(X(t), Y(p.climb(t)), i === this.pick ? 7 : 4.5, 0, 7); g.fillStyle = i === this.pick ? '#f0a02c' : '#f3efe6'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#1c1509'; g.stroke(); });
  }

  // ------------------------------------------------------------------ pulling things about
  private listen() {
    const { canvas, side } = this;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.open) return; canvas.setPointerCapture(e.pointerId); (document.activeElement as HTMLElement | null)?.blur?.();
      this.fingers.set(e.pointerId, [e.clientX, e.clientY]); if (this.fingers.size > 1) { this.held = undefined; return; }
      const i = e.button ? -1 : this.grab(e, e.pointerType === 'touch' ? 34 : 20); if (i >= 0) { this.pick = i; this.marks(); }
      const u = this.reach(i);
      this.held = { how: i >= 0 ? '3d' : 'orbit', i, x: e.clientX, y: e.clientY, from: this.design, moved: false, scale: { u, h: u } };
    });
    side.addEventListener('pointerdown', (e) => {
      side.setPointerCapture(e.pointerId); const r = side.getBoundingClientRect(), f = this.frame(), x = e.clientX - r.left, y = e.clientY - r.top, at = spans(this.design); let i = -1, best = 26;
      at.forEach(([, t], k) => { const d = Math.hypot(f.X(t) - x, f.Y(this.plan.climb(t)) - y); if (d < best) { best = d; i = k; } });
      if (i < 0) { const u = f.U(x), k = at.findIndex(([a, b]) => u >= a && u < b); this.choose(k < 0 ? (u < 0 ? 0 : at.length - 1) : k); return; }
      this.choose(i); this.held = { how: 'side', i, x: e.clientX, y: e.clientY, from: this.design, moved: false, scale: { u: 1 / f.sx, h: 1 / f.sy } };
    });
    const move = (e: PointerEvent) => {
      if (!this.open) return;
      const was = this.fingers.get(e.pointerId);
      if (was && this.fingers.size === 2) { // pinch to zoom, two fingers to slide along
        const other = [...this.fingers].find(([k]) => k !== e.pointerId)![1], far = (p: [number, number]) => Math.hypot(p[0] - other[0], p[1] - other[1]); this.dist = clamp((this.dist * (far(was) || 1)) / (far([e.clientX, e.clientY]) || 1), 12, 900);
        this.slide((was[0] - e.clientX) / 2, (e.clientY - was[1]) / 2, this.reach(-1)); this.fingers.set(e.pointerId, [e.clientX, e.clientY]); return;
      }
      if (was) this.fingers.set(e.pointerId, [e.clientX, e.clientY]);
      const h = this.held; if (!h) return; const dx = e.clientX - h.x, dy = e.clientY - h.y;
      if (!h.moved) { if (Math.hypot(dx, dy) < 4) return; h.moved = true; if (h.how !== 'orbit') this.note(); }
      if (h.how === 'orbit') { this.yaw -= dx * 0.005; this.tilt = clamp(this.tilt + dy * 0.004, 0.06, 1.5); h.x = e.clientX; h.y = e.clientY; return; }
      const d = structuredClone(h.from), s = d.sections[h.i], rise = s.grade * s.len - dy * h.scale.h;
      if (h.how === 'side') s.len += dx * h.scale.u; else { const rx = Math.sin(this.yaw), rz = Math.cos(this.yaw); if (Math.abs(rx) > 0.35) s.turn += dx * h.scale.u * rx; if (Math.abs(rz) > 0.6) s.len -= dx * h.scale.u * rz; } // sideways on the screen is a bend or a stretch, whichever way you're looking
      s.len = clamp(s.len, LIMITS.len[0], Math.min(LIMITS.len[1], LIMITS.long - this.total(d, h.i))); s.grade = rise / s.len;
      this.design = clean(d); this.last = ''; this.fresh();
    };
    const end = (e: PointerEvent) => {
      this.fingers.delete(e.pointerId); const h = this.held; if (!h || !this.open) return; this.held = undefined;
      if (h.how === 'orbit' && !h.moved && e.button === 0) { const p = this.ground(e); if (p) { const u = FOOT - p.z, k = spans(this.design).findIndex(([a, b]) => u >= a && u < b); if (k >= 0 && Math.abs(p.x - this.plan.middle(u)) < 14) this.choose(k); } }
      if (h.how !== 'orbit' && h.moved) this.aim();
    };
    canvas.addEventListener('pointermove', move); side.addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (e) => { if (this.open) { e.preventDefault(); this.dist = clamp(this.dist * Math.exp(e.deltaY * 0.001), 12, 900); } }, { passive: false });
    addEventListener('resize', () => { if (this.open) this.draw(); });
    addEventListener('keydown', (e) => {
      if (!this.open || (e.target instanceof HTMLInputElement && e.target.type === 'text')) return;
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') { e.preventDefault(); this.undo(); } else if ((e.metaKey || e.ctrlKey) && e.code === 'KeyS') { e.preventDefault(); this.save(); }
      else if (e.metaKey || e.ctrlKey || e.target instanceof HTMLInputElement) return; else if (e.code === 'ArrowUp') this.choose(this.pick + 1); else if (e.code === 'ArrowDown') this.choose(this.pick - 1);
    });
  }
  private total(d: Design, but: number) { return d.sections.reduce((n, s, k) => n + (k === but ? 0 : s.len), 0); }
  /** Metres to a pixel, at a section's handle or at what the camera is looking at. */
  private reach(i: number) { const at = i < 0 ? this.focus : this.spot(i, _v); return (2 * at.distanceTo(this.camera.position) * Math.tan((this.camera.fov * Math.PI) / 360)) / this.canvas.clientHeight; }
  private slide(right: number, ahead: number, k: number) { const sx = Math.sin(this.yaw), cx = Math.cos(this.yaw); this.want.x += (sx * right + cx * ahead) * k; this.want.z += (cx * right - sx * ahead) * k; this.bound(); }
  private bound() { this.want.z = clamp(this.want.z, FOOT - this.plan.long - 80, FOOT + 60); const m = this.plan.middle(FOOT - this.want.z); this.want.x = clamp(this.want.x, m - 150, m + 150); this.want.y = this.view!.heightAt(this.want.x, this.want.z); }
  private spot(i: number, out: THREE.Vector3) { const u = spans(this.design)[i][1]; return out.set(this.plan.middle(u), this.plan.climb(u) + 1.4, FOOT - u); }
  private grab(e: PointerEvent, room: number) {
    const r = this.canvas.getBoundingClientRect(); let best = room, at = -1;
    this.design.sections.forEach((_, i) => { const p = this.spot(i, _v).project(this.camera); if (p.z > 1) return; const d = Math.hypot(r.left + ((p.x + 1) / 2) * r.width - e.clientX, r.top + ((1 - p.y) / 2) * r.height - e.clientY); if (d < best) { best = d; at = i; } });
    return at;
  }
  private ground(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect(), { origin: o, direction: d } = (_r.setFromCamera(_m.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera), _r.ray);
    for (let s = 1; s < 2000; s += Math.max(0.5, s * 0.01)) { const x = o.x + d.x * s, z = o.z + d.z * s; if (o.y + d.y * s < this.view!.heightAt(x, z)) return new THREE.Vector3(x, 0, z); }
    return undefined;
  }

  // ------------------------------------------------------------------ every frame
  update(dt: number, fill: number) {
    const v = this.view!, k = this.input; this.quiet += dt; this.wait -= dt;
    // Rebuild as fast as this computer manages without choking, and put the trees back once things settle.
    const settled = this.quiet > 0.4 && !this.held;
    if (this.changed ? this.wait <= 0 : settled && !this.done) { const t = performance.now(); v.build(this.plan, settled); this.done = settled; this.changed = false; this.wait = Math.min(0.25, ((performance.now() - t) / 1000) * 0.6); }
    const typing = document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'text', sp = this.dist * 0.9 * dt, f = typing ? 0 : +k.key('KeyW') - +k.key('KeyS'), r = typing ? 0 : +k.key('KeyD') - +k.key('KeyA'); if (f || r) this.slide(r, f, sp);
    this.focus.lerp(this.want, 1 - Math.exp(-dt * 7));
    const c = this.camera, flat = Math.cos(this.tilt) * this.dist; c.position.set(this.focus.x - Math.cos(this.yaw) * flat, this.focus.y + Math.sin(this.tilt) * this.dist, this.focus.z + Math.sin(this.yaw) * flat);
    c.position.y = Math.max(c.position.y, v.heightAt(c.position.x, c.position.z) + 1.5); c.up.set(0, 1, 0); c.lookAt(this.focus); // then step aside, so what's being worked on sits clear of the panel and the side view
    { const w = this.canvas.clientWidth, h = this.canvas.clientHeight, k = this.reach(-1), low = w <= 820; c.translateX(low ? 0 : 170 * k); c.translateY(-(low ? h * 0.23 - 78 : 70) * k); c.position.y = Math.max(c.position.y, v.heightAt(c.position.x, c.position.z) + 1.5); } if (c.fov !== 55) { c.fov = 55; c.updateProjectionMatrix(); } c.updateMatrixWorld();
    this.pins(); v.update(this.focus, c, dt, fill);
  }
  private pins() {
    const S = this.design.sections, v = this.view!;
    while (this.handles.length < S.length) { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ depthTest: false, transparent: true, fog: false })); m.renderOrder = 11; this.handles.push(m); v.scene.add(m); }
    this.handles.forEach((m, i) => { m.visible = i < S.length; if (!m.visible) return; this.spot(i, m.position); const on = i === this.pick, d = m.position.distanceTo(this.camera.position); m.scale.setScalar(d * (on ? 0.0125 : 0.0075)); (m.material as THREE.MeshBasicMaterial).color.setHex(on ? 0xffb020 : 0xf3efe6); (m.material as THREE.MeshBasicMaterial).opacity = on ? 1 : 0.85; });
    // A line round the section that's picked, lying on the ground.
    const [a, b] = spans(this.design)[this.pick], pts: number[] = [], put = (u: number, s: number) => { const x = this.plan.middle(u) + s * (this.plan.half(u) + 0.3), z = FOOT - u; pts.push(x, v.heightAt(x, z) + 0.15, z); }, n = Math.ceil((b - a) / 1.5);
    for (let i = 0; i <= n; i++) put(a + ((b - a) * i) / n, -1); for (let i = n; i >= 0; i--) put(a + ((b - a) * i) / n, 1); put(a, -1);
    const g = this.outline.geometry, old = g.attributes.position; if (old?.count === pts.length / 3) { (old.array as Float32Array).set(pts); old.needsUpdate = true; } else { g.dispose(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); }
  }
  get scene() { return this.view!.scene; }
  tidy() { this.view?.tidy(); }
}
