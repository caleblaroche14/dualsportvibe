import * as THREE from 'three';
import { GARAGE } from '../garage/setup';
import type { Dress, Peer } from '../net/group';
import { BIKES } from '../physics/specs';
import { PHONE } from '../phone';
import { dressed } from './models';

/** Bright, and easy to tell apart. */
const COLOURS = [0xe8543f, 0x3f8fe8, 0x4fb84f, 0xb65fd6, 0xf08a1d, 0x25b5b0, 0xe05a9c, 0xd8c22e];
export const colourOf = (id: number) => COLOURS[id % COLOURS.length];
export const cssOf = (id: number) => `#${colourOf(id).toString(16).padStart(6, '0')}`;

/** A name to float over someone. */
export function tag(name: string, colour: string) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!, font = "700 44px 'Avenir Next Condensed', 'Roboto Condensed', sans-serif";
  g.font = font; const w = Math.ceil(g.measureText(name).width) + 44; c.width = w; c.height = 68;
  g.fillStyle = 'rgb(20 18 14 / 0.72)'; g.beginPath(); g.roundRect(0, 0, w, 68, 12); g.fill(); g.fillStyle = colour; g.fillRect(12, 56, w - 24, 5);
  g.font = font; g.fillStyle = '#f6f2e8'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, w / 2, 31);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  s.userData.wide = w / 68; return s;
}
type Drawn = ReturnType<typeof dressed> & { tag: THREE.Sprite; kind: number; dress: Dress; models: string }

/** Everyone else's bike, body and name. */
export class Riders {
  readonly group = new THREE.Group();
  private drawn = new Map<Peer, Drawn>();
  update(peers: Iterable<Peer>, eye: THREE.Vector3, at: number, dt: number) {
    const here = new Set<Peer>();
    for (const p of peers) {
      if (!p.play(at) || !p.now) continue;
      here.add(p);
      let d = this.drawn.get(p); const m = p.now;
      if (d && (d.kind !== m.bike || d.dress !== p.dress || d.models !== GARAGE.models)) { this.drop(p); d = undefined; }
      if (!d) {
        // Bikes left in standard paint get a colour each, so they can be told apart.
        const { bike, rider } = p.dress, own = bike.colours.main === undefined ? { ...bike, colours: { ...bike.colours, main: colourOf(p.id) } } : bike;
        d = { ...dressed(BIKES[m.bike], own, rider, PHONE ? 0.35 : 0.5), tag: tag(p.name, cssOf(p.id)), kind: m.bike, dress: p.dress, models: GARAGE.models };
        this.group.add(d.bike.root, d.rider.root, d.tag); this.drawn.set(p, d);
      }
      const far = eye.distanceTo(p.pose.pos), seen = far < 1500;
      d.bike.root.visible = d.rider.root.visible = seen; d.tag.visible = far < 700 && far > 1.5;
      if (!seen) continue;
      d.bike.update(p.pose, m.braking);
      d.rider.update(p.pose, d.bike, { attached: m.attached, feet: m.feet, push: m.push, steer: p.pose.steer, dt });
      const over = m.attached ? p.pose.rider : (p.pose.doll[1]?.x ?? p.pose.pos), size = 0.16 + far * 0.022;
      d.tag.position.set(over.x, over.y + 0.75 + size * 0.5, over.z); d.tag.scale.set(size * (d.tag.userData.wide as number), size, 1);
    }
    for (const p of [...this.drawn.keys()]) if (!here.has(p)) this.drop(p);
  }
  private drop(p: Peer) {
    const d = this.drawn.get(p)!; this.drawn.delete(p); this.group.remove(d.tag); d.bike.dispose(); d.rider.dispose();
    d.tag.material.map!.dispose(); d.tag.material.dispose();
  }
}
