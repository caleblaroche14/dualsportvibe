import * as THREE from 'three';
import { GFX } from '../../graphics/settings';
import { HerdView, Wildlife, type Threat } from './herds';
import { LIFE, loadLife } from './load';
import { Planting, Undergrowth, type Setting } from './undergrowth';

/** Animals, undergrowth and fallen logs for whatever world is loaded. Appears once it has been fetched, in Graphics V2 and later. */
export class Life {
  readonly group = new THREE.Group();
  private plants?: Undergrowth; private herds?: Wildlife; private view?: HerdView; private slid = 0; private off: () => void; private undo?: () => void;
  /** `farms`: a real place, with fields. */
  constructor(private s: Setting, private farms: boolean) { this.off = s.terrain.onChange(() => this.reset()); void loadLife(); }
  private start() {
    const stock = LIFE.stock; if (!stock) return false; const t = this.s.terrain, plan = new Planting(this.s, stock, (k) => stock.things[k].length);
    this.plants = new Undergrowth(stock, plan, t); this.herds = new Wildlife(this.s, stock, this.farms); this.view = new HerdView(stock, this.herds); this.group.add(this.plants.group, this.view.group);
    // Logs join whatever else there is to hit. The demo track and the endless road have no woods, so no logs.
    const was = t.findObstacles; if (was) { const all = (x: number, z: number) => { const more = GFX.on ? plan.solid(x, z) : []; return more.length ? [...was(x, z), ...more] : was(x, z); }; t.findObstacles = all; this.undo = () => { if (t.findObstacles === all) t.findObstacles = was; }; }
    return true;
  }
  /** Look at the ground again, after an edit. */
  reset() { this.plants?.planting.reset(); this.plants?.reset(); }
  /** `mown`: the player would rather have no undergrowth. `slid`: how far the endless road has moved everything; `eye` and `bike` are measured from there. */
  update(eye: THREE.Vector3, bike: Threat | undefined, dt: number, mown = false, slid = 0) {
    if (!(this.group.visible = GFX.on) || (!this.plants && !this.start())) return;
    if (slid !== this.slid) { this.herds!.shift(this.slid - slid, 0); this.slid = slid; this.group.position.x = slid; }
    this.plants!.group.visible = !mown; if (!mown) this.plants!.update(eye, dt); this.herds!.update(eye, bike, Math.min(dt, 0.1)); this.view!.update(eye);
  }
  dispose() { this.undo?.(); this.off(); this.plants?.dispose(); this.view?.dispose(); this.group.removeFromParent(); }
}
