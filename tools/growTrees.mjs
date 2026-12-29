// Grows Graphics V4's trees with EZ-Tree (MIT, Daniel Greenheck), thins them with meshoptimizer (MIT, Arseny Kapoulkine),
// and packs them into src/graphics/v4/trees.bin. Only needed again to change a tree: npm run trees
import { copyFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { MeshoptSimplifier } from 'meshoptimizer';
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {} }) }; globalThis.self ??= globalThis;
const { Tree, TreePreset } = await import('@dgreenheck/ez-tree');
await MeshoptSimplifier.ready;

/** Pictures, in the order of the texture stack: three barks, then four sprays of leaves. */
const OAK = 0, BIRCH = 1, PINE = 2, ASH = 3, ASPEN = 4, BROAD = 5, NEEDLE = 6;
const ever = (h, r, o = {}) => ({ base: 'Pine Medium', h, r, bark: PINE, leaf: NEEDLE, ...o }), broad = (base, h, r, o = {}) => ({ base, h, r, bark: OAK, leaf: BROAD, ...o });
/** `h`: height, `r`: half width of the crown (m), `trunk`: radius at the foot, `bare`: share of the trunk without boughs. */
const KINDS = {
  pine: ever(15, 3.1, { trunk: 0.25, bare: 0.36, children: 44, up: 78, size: 1.25 }), spruce: ever(14, 2.2, { trunk: 0.2, bare: 0.07, children: 78, up: 112 }), fir: ever(18, 3.4, { trunk: 0.27, bare: 0.12, children: 82, up: 100 }),
  giant: ever(52, 7, { trunk: 1.45, bare: 0.4, children: 80, up: 100 }), larch: ever(15, 2.3, { trunk: 0.2, bare: 0.16, children: 58, up: 100, size: 0.95 }), cypress: ever(12, 1.1, { trunk: 0.18, bare: 0.04, children: 80, up: 38 }), juniper: ever(4.6, 2, { trunk: 0.2, bare: 0.06, children: 50, up: 62, size: 1.5 }),
  maple: broad('Ash Medium', 12, 4.1, { trunk: 0.3, leaf: ASH }), autumn: broad('Ash Medium', 12, 4.1, { trunk: 0.3, leaf: BROAD, seed: 90 }), oak: broad('Oak Medium', 11, 5.4, { trunk: 0.44 }),
  birch: broad('Aspen Medium', 13, 2.6, { trunk: 0.16, bark: BIRCH, leaf: ASPEN }), aspen: broad('Aspen Medium', 14, 2, { trunk: 0.13, bark: BIRCH, leaf: ASPEN, seed: 40 }), snag: broad('Aspen Medium', 9, 1.6, { trunk: 0.24, leaf: -1 }),
  bush: broad('Bush 1', 1.5, 1.05, { trunk: 0.05, leaf: ASH, small: true }), sage: broad('Bush 2', 0.95, 0.75, { trunk: 0.04, leaf: ASPEN, small: true }),
};
const VARIANTS = 2, key = (n) => Object.keys(TreePreset).find((k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === n.toLowerCase().replace(/[^a-z0-9]/g, ''));
const rnd = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function grow(name, k, v) {
  const t = new Tree(), p = structuredClone(TreePreset[key(k.base)] ?? (() => { throw new Error(`no preset ${k.base}: ${Object.keys(TreePreset)}`); })());
  t.options.copy ? t.options.copy(p) : Object.assign(t.options, p); const o = t.options, r = rnd((k.seed ?? 1) * 97 + v * 31 + name.length);
  o.seed = 1000 + (k.seed ?? 0) * 13 + v * 977 + name.length * 7;
  if (k.children) { o.branch.children[0] = k.children; o.branch.start[1] = Math.max(0.03, k.bare); o.branch.angle[1] = k.up; }
  t.generate();
  const b = t.branchesMesh.geometry, l = t.leavesMesh.geometry, bp = b.attributes.position.array, lp = l.attributes.position.array, bi = b.index.array, bu = b.attributes.uv.array, bn = b.attributes.normal.array;
  // To size: height, crown width and trunk are each set on their own.
  let top = 0; for (let i = 1; i < bp.length; i += 3) top = Math.max(top, bp[i]); for (let i = 1; i < lp.length; i += 3) top = Math.max(top, lp[i]);
  const wides = []; for (let i = 0; i < lp.length; i += 3) wides.push(Math.hypot(lp[i], lp[i + 2])); if (k.leaf < 0) for (let i = 0; i < bp.length; i += 3) wides.push(Math.hypot(bp[i], bp[i + 2]));
  wides.sort((a, c) => a - c); const wide = wides[Math.floor(wides.length * 0.97)], sy = k.h / top, sx = k.r / wide, foot = (o.branch.radius[0] ?? 1) * sx, thick = k.trunk / foot;
  const fit = (x, y, z, trunk) => { const d = Math.hypot(x, z) * sx, m = trunk ? thick : 1; return [x * sx * m, y * sy, z * sx * m, d]; };
  const trunkVerts = (o.branch.sections[0] + 1) * (o.branch.segments[0] + 1);
  const crownLow = k.bare ? k.h * k.bare : k.h * 0.3, mid = [0, (crownLow + k.h) / 2, 0], tall = (k.h - crownLow) / 2;
  const deep = (x, y, z) => { const e = Math.hypot(x / k.r, (y - mid[1]) / tall, z / k.r); return Math.min(1.1, e); };
  const cone = !!k.children;
  // ---- wood
  const wood = { pos: [], nor: [], uv: [], shade: [], layer: [] };
  for (let i = 0; i < bp.length / 3; i++) { const [x, y, z] = fit(bp[i * 3], bp[i * 3 + 1], bp[i * 3 + 2], i < trunkVerts); wood.pos.push(x, i < o.branch.segments[0] + 1 ? -0.6 : y, z); wood.nor.push(bn[i * 3], bn[i * 3 + 1], bn[i * 3 + 2]); wood.uv.push(bu[i * 2] * (i < trunkVerts ? 2 : 1), bu[i * 2 + 1]); wood.shade.push(y > crownLow && k.leaf >= 0 ? 0.35 + 0.35 * deep(x, y, z) : 0.95); wood.layer.push(k.bark); }
  // ---- leaves: every cluster is a card with four corners
  const cards = []; for (let i = 0; i + 11 < lp.length; i += 12) cards.push(Array.from({ length: 4 }, (_, q) => fit(lp[i + q * 3], lp[i + q * 3 + 1], lp[i + q * 3 + 2]).slice(0, 3)));
  for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
  const level = (count, tris, spreadBy) => {
    const out = { pos: [], nor: [], uv: [], shade: [], layer: [], idx: [] };
    { const target = Math.min(bi.length, tris * 3), idx = target < bi.length ? MeshoptSimplifier.simplifySloppy ? pick(new Uint32Array(bi), new Float32Array(wood.pos), target) : bi : bi, map = new Map();
      for (const i of idx) { let n = map.get(i); if (n === undefined) { n = out.pos.length / 3; map.set(i, n); out.pos.push(...wood.pos.slice(i * 3, i * 3 + 3)); out.nor.push(...wood.nor.slice(i * 3, i * 3 + 3)); out.uv.push(...wood.uv.slice(i * 2, i * 2 + 2)); out.shade.push(wood.shade[i]); out.layer.push(wood.layer[i]); } out.idx.push(n); } }
    if (k.leaf < 0) return out;
    const n = Math.min(count, cards.length), grow_ = Math.min(spreadBy, Math.sqrt(cards.length / n)) * (k.size ?? 1);
    for (let c = 0; c < n; c++) {
      const q = cards[c], base = out.pos.length / 3, root = [0, 1, 2].map((a) => (q[1][a] + q[2][a]) / 2), own = 0.86 + r() * 0.28;
      q.forEach((p, i) => { const [x, y, z] = p.map((w, a) => root[a] + (w - root[a]) * grow_); out.pos.push(x, y, z);
        // Lit as one soft crown, with a little of each card's own direction.
        const e = deep(x, y, z), away = cone ? [x, k.r * 0.55 * (0.4 + (y - crownLow) / (k.h - crownLow)), z] : [x / k.r, (y - mid[1]) / tall * 0.9 + 0.25, z / k.r], m = Math.hypot(...away) || 1; out.nor.push(away[0] / m, away[1] / m, away[2] / m);
        const rim = cone ? Math.min(1, Math.hypot(x, z) / (k.r * (1.12 - 0.95 * Math.max(0, (y - crownLow) / (k.h - crownLow))) + 0.1)) : e;
        out.uv.push(i === 0 || i === 1 ? 0 : 1, i === 1 || i === 2 ? 0 : 1); out.shade.push(Math.min(1, own * (0.34 + 0.62 * Math.min(1, rim * rim)) * (0.86 + 0.16 * Math.min(1, y / k.h)))); out.layer.push(k.leaf); });
      out.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return out;
  };
  const s = k.small ? 0.35 : name === 'giant' ? 2 : 1;
  return [level(Math.round(850 * s), Math.round(1100 * s), 2.4), level(Math.round(250 * s), Math.round(190 * s), 3.4)];
}
/** Fewer triangles with the same outline, falling back to the thick parts when that isn't enough. */
function pick(idx, pos, target) {
  const [a] = MeshoptSimplifier.simplify(idx, pos, 3, target, 0.08, []); if (a.length <= target * 1.25) return a;
  const tris = []; for (let i = 0; i < a.length; i += 3) { const p = (q) => [pos[a[i + q] * 3], pos[a[i + q] * 3 + 1], pos[a[i + q] * 3 + 2]], [u, v, w] = [p(0), p(1), p(2)], e = v.map((x, q) => x - u[q]), f = w.map((x, q) => x - u[q]); tris.push([Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]), i]); }
  return tris.sort((x, y) => y[0] - x[0]).slice(0, target / 3).flatMap(([, i]) => [a[i], a[i + 1], a[i + 2]]);
}

const parts = [], list = {}; let at = 0; const push = (b) => { const o = at; parts.push(b); at += b.length; const pad = (4 - (at % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); at += pad; } return o; };
for (const [name, k] of Object.entries(KINDS)) {
  list[name] = Array.from({ length: VARIANTS }, (_, v) => grow(name, k, v).map((g, lod) => {
    const n = g.pos.length / 3, size = Math.max(...g.pos.map(Math.abs)) * 1.001, b = Buffer.alloc(n * 16);
    for (let i = 0; i < n; i++) { const o = i * 16; for (let a = 0; a < 3; a++) { b.writeInt16LE(Math.round((g.pos[i * 3 + a] / size) * 32767), o + a * 2); b.writeInt8(Math.max(-127, Math.min(127, Math.round(g.nor[i * 3 + a] * 127))), o + 8 + a); }
      b.writeUInt8(Math.round(Math.min(1, g.shade[i]) * 255), o + 6); b.writeUInt8(g.layer[i], o + 7); for (let a = 0; a < 2; a++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round((g.uv[i * 2 + a] / 16) * 32767))), o + 12 + a * 2); }
    console.log(name, v, `lod${lod}`, n, 'points', g.idx.length / 3, 'triangles');
    return { size, n, at: push(b), idx: push(Buffer.from(new Uint16Array(g.idx).buffer)), tris: g.idx.length / 3 };
  }));
}
const head = Buffer.from(JSON.stringify(list)), pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32), size = Buffer.alloc(4); size.writeUInt32LE(head.length + pad.length);
const all = Buffer.concat([size, head, pad, ...parts]); writeFileSync('src/graphics/v4/trees.bin', all); console.log((all.length / 1e6).toFixed(2), 'MB');
// The pictures, at the size the game uses.
const from = 'node_modules/@dgreenheck/ez-tree/src/lib/assets/', to = 'src/graphics/v4/';
for (const n of ['oak', 'birch', 'pine']) execFileSync('sips', ['-Z', '512', '-s', 'formatOptions', '70', `${from}bark/${n}_color_1k.jpg`, '--out', `${to}bark-${n}.jpg`], { stdio: 'ignore' });
for (const n of ['ash', 'aspen', 'oak', 'pine']) execFileSync('sips', ['-Z', '512', `${from}leaves/${n}_color.png`, '--out', `${to}leaf-${n}.png`], { stdio: 'ignore' });
