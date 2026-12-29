import * as THREE from 'three';
import { std } from '../render/bikeModel';
import type { Course, Gate } from './course';

function banner(text: string, colour: string) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = 1024; c.height = 128;
  g.fillStyle = colour; g.fillRect(0, 0, 1024, 128);
  for (let i = 0; i < 64; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#f4f1e8' : '#17181b'; g.fillRect(i * 16, j * 10, 16, 10); g.fillRect(i * 16, 108 + j * 10, 16, 10); }
  g.fillStyle = '#f7f4ec'; g.font = "800 76px 'Avenir Next Condensed', 'Roboto Condensed', sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 512, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function jumpSign() {
  const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = c.height = 128;
  g.translate(64, 64); g.fillStyle = '#17181b'; g.fillRect(-64, -64, 128, 128); g.fillStyle = '#f2c21a'; g.fillRect(-57, -57, 114, 114);
  g.rotate(Math.PI / 4); g.fillStyle = '#17181b'; g.beginPath(); g.moveTo(-46, 24); g.quadraticCurveTo(-6, 22, 4, -16); g.lineTo(4, 24); g.moveTo(16, 24); g.lineTo(16, 4); g.quadraticCurveTo(30, 22, 46, 24); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
/** Arches over the start and finish, flags at the gates, and stakes down both edges. */
export class CourseView {
  readonly group = new THREE.Group();
  private bin: { dispose(): void }[] = [];
  constructor(c: Course, ground: (x: number, z: number) => number) {
    const keep = <T extends { dispose(): void }>(o: T) => { this.bin.push(o); return o; }, dark = keep(std(0x24262b, 0.6, 0.3));
    const post = keep(new THREE.CylinderGeometry(0.09, 0.11, 1, 10).translate(0, 0.5, 0));
    const side = (g: Gate, d: number, out: THREE.Vector3) => { out.set(g.x - g.tz * d, 0, g.z + g.tx * d); out.y = ground(out.x, out.z); return out; }, p = new THREE.Vector3();
    const arch = (g: Gate, text: string, colour: string) => {
      const wide = 6.2, top = ground(g.x, g.z) + 5.2;
      for (const d of [-wide, wide]) { side(g, d, p); const m = new THREE.Mesh(post, dark); m.position.copy(p); m.scale.set(1.6, top + 0.65 - p.y, 1.6); m.castShadow = true; this.group.add(m); }
      const face = keep(new THREE.MeshStandardMaterial({ map: keep(banner(text, colour)), roughness: 0.8 })), sheet = keep(new THREE.PlaneGeometry(wide * 2, 1.55));
      for (const flip of [0, 1]) { const m = new THREE.Mesh(sheet, face); m.position.set(g.x, top, g.z).addScaledVector(p.set(g.tx, 0, g.tz), flip ? 0.03 : -0.03); m.rotation.y = Math.atan2(-g.tx, -g.tz) + (flip ? Math.PI : 0); m.castShadow = !flip; this.group.add(m); }
    };
    const G = c.gates; arch(G[0], c.name.toUpperCase(), '#c43a22'); arch(G[G.length - 1], 'FINISH', '#1f6f4a');
    // Flags: two tall ones at every gate between.
    const flag = keep(new THREE.PlaneGeometry(0.75, 1.9, 1, 1).translate(0.4, 2.2, 0)), poles = this.many(keep(new THREE.CylinderGeometry(0.025, 0.035, 3.3, 6).translate(0, 1.6, 0)), dark, (G.length - 2) * 2), cloth = this.many(flag, keep(new THREE.MeshStandardMaterial({ color: 0xf08a1d, roughness: 0.8, side: THREE.DoubleSide })), (G.length - 2) * 2);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1); let n = 0;
    for (const g of G.slice(1, -1)) for (const d of [-5.4, 5.4]) { m.compose(side(g, d, p), q.setFromAxisAngle(up, Math.atan2(-g.tx, -g.tz) + (d < 0 ? Math.PI : 0)), one); poles.setMatrixAt(n, m); cloth.setMatrixAt(n++, m); }
    // A yellow warning sign on both sides before every jump, and yellow boards where it begins.
    const n2 = c.jumps.length * 2, sign = this.many(keep(new THREE.PlaneGeometry(0.85, 0.85).rotateZ(Math.PI / 4).translate(0, 1.75, 0.03)), keep(new THREE.MeshStandardMaterial({ map: keep(jumpSign()), roughness: 0.6, side: THREE.DoubleSide })), n2), legs = this.many(post, dark, n2), boards = this.many(keep(new THREE.BoxGeometry(0.12, 0.7, 1.6).translate(0, 0.3, 0)), keep(new THREE.MeshStandardMaterial({ color: 0xf2c21a, roughness: 0.7 })), n2);
    c.jumps.forEach((j, i) => [-1, 1].forEach((s, k) => {
      const at = (l: number) => { const a = c.line[Math.max(0, l)]; return { a, p: side({ ...a, at: 0 }, s * (a.half + 1.1), p) }; };
      const far = at(j.from - 24); q.setFromAxisAngle(up, Math.atan2(-far.a.tx, -far.a.tz)); sign.setMatrixAt(i * 2 + k, m.compose(far.p, q, one)); legs.setMatrixAt(i * 2 + k, m.compose(far.p, q, new THREE.Vector3(0.45, 1.75, 0.45)));
      const foot = at(j.from + 4); boards.setMatrixAt(i * 2 + k, m.compose(foot.p, q.setFromAxisAngle(up, Math.atan2(foot.a.tx, foot.a.tz)), one));
    }));
    // Stakes, red on the left and blue on the right, closer together round the bends.
    const at: [number, number][] = []; for (let i = 6; i < c.line.length - 6; ) { const a = c.line[i], b = c.line[Math.min(c.line.length - 1, i + 8)]; at.push([i, -1], [i, 1]); i += Math.abs(a.tx * b.tz - a.tz * b.tx) > 0.12 ? 7 : 16; }
    const stakes = this.many(keep(new THREE.CylinderGeometry(0.03, 0.03, 1.15, 6).translate(0, 0.5, 0)), keep(new THREE.MeshStandardMaterial({ roughness: 0.7 })), at.length), red = new THREE.Color(0xd8361f), blue = new THREE.Color(0x2467c9);
    at.forEach(([i, s], k) => { const a = c.line[i]; stakes.setMatrixAt(k, m.makeTranslation(side({ ...a, at: i }, s * (a.half + 0.7), p))); stakes.setColorAt(k, s < 0 ? red : blue); });
  }
  private many(g: THREE.BufferGeometry, m: THREE.Material, n: number) { const q = new THREE.InstancedMesh(g, m, n); q.frustumCulled = false; q.castShadow = true; this.group.add(q); this.bin.push(q); return q; }
  dispose() { for (const b of this.bin) b.dispose(); this.group.removeFromParent(); }
}
