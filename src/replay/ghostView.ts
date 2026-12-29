import * as THREE from 'three';
import { G } from '../graphics/materials';
import { PHONE } from '../phone';
import { BIKES } from '../physics/specs';
import { dressed } from '../render/models';
import { tag } from '../render/riders';
import { clock } from '../race/board';
import { GhostRun, type Ghost } from './ghost';

/** Glass lit round its edges. Works on every part of both models, bones and all. */
const glassy = (tint: { value: THREE.Color }, fade: { value: number }) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { tint, fade, gNight: G.gNight },
  vertexShader: `varying vec3 vN, vV;
    #include <common>
    #include <skinning_pars_vertex>
    void main(){
      #include <beginnormal_vertex>
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <defaultnormal_vertex>
      #include <begin_vertex>
      #include <skinning_vertex>
      #include <project_vertex>
      vN = transformedNormal; vV = -mvPosition.xyz; }`,
  fragmentShader: `varying vec3 vN, vV; uniform vec3 tint; uniform float fade, gNight;
    void main(){ float edge = pow(1. - abs(dot(normalize(vN), normalize(vV))), 1.5); gl_FragColor = vec4(tint*(.55 + 1.3*edge)*(1. - .55*gNight), (.26 + .66*edge)*fade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

/** Draws one ghost: a see-through bike and rider, with whose it is over their head. */
export class GhostView {
  readonly group = new THREE.Group();
  run?: GhostRun;
  private made?: ReturnType<typeof dressed>; private name?: THREE.Sprite;
  private tint = { value: new THREE.Color() }; private fade = { value: 1 };
  private glass = glassy(this.tint, this.fade);
  /** Drawn first and only into the depth, so you see the near side of the ghost and not everything inside it. */
  private shell = new THREE.MeshBasicMaterial({ colorWrite: false });

  /** Haunt this run, or nothing. `mine`: blue, or somebody else's in gold. */
  show(g: Ghost | undefined, mine = true) {
    this.clear(); if (!g) return;
    try { this.run = new GhostRun(g); } catch { return; }
    this.tint.value.set(mine ? 0x8fd0ff : 0xffc861);
    const m = (this.made = dressed(BIKES[g.bike], g.look.bike, g.look.rider, PHONE ? 0.35 : 0.5)), parts: THREE.Mesh[] = [];
    for (const r of [m.bike.root, m.rider.root]) r.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts.push(o as THREE.Mesh); });
    for (const p of parts) {
      p.material = this.shell; p.castShadow = p.receiveShadow = false; const over = p.clone(false); p.renderOrder = 6;
      over.material = this.glass; over.position.set(0, 0, 0); over.quaternion.identity(); over.scale.set(1, 1, 1); over.renderOrder = 7; over.frustumCulled = p.frustumCulled; p.add(over);
    }
    this.name = tag(`${mine ? 'Your best' : g.name}  ${clock(g.time)}`, mine ? '#8fd0ff' : '#ffc861'); this.name.renderOrder = 8;
    this.group.add(m.bike.root, m.rider.root, this.name);
  }
  /** `t`: seconds into the run, or nothing to hide it. */
  update(t: number | undefined, eye: THREE.Vector3, dt: number) {
    const r = this.run, m = this.made; this.group.visible = !!r && t !== undefined && t < r.long + 2; if (!r || !m || !this.group.visible) return;
    r.play(t!); const p = r.pose, far = eye.distanceTo(p.pos), k = THREE.MathUtils.smoothstep(far, 1.3, 4.5) * (1 - THREE.MathUtils.smoothstep(t!, r.long, r.long + 2));
    this.fade.value = k; if (!(this.group.visible = k > 0.01 && far < 900)) return;
    m.bike.update(p, false); m.rider.update(p, m.bike, { attached: true, feet: r.now.feet, push: 0, steer: p.steer, dt });
    const n = this.name!, size = 0.13 + far * 0.018; n.visible = far > 5; n.material.opacity = k * 0.85; n.position.set(p.rider.x, p.rider.y + 0.75 + size * 0.5, p.rider.z); n.scale.set(size * (n.userData.wide as number), size, 1);
  }
  clear() {
    const m = this.made; this.run = this.made = undefined; if (!m) return;
    m.bike.dispose(); m.rider.dispose(); this.group.clear(); this.name!.material.map!.dispose(); this.name!.material.dispose();
  }
}
