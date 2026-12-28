import * as THREE from 'three';

const COUNT = 26;
/** A few loose flocks wheeling overhead, wherever the viewer goes. */
export class Birds {
  readonly mesh: THREE.InstancedMesh;
  private time = 0;
  private home = new THREE.Vector3(1e9, 0, 0);
  private u = { time: { value: 0 } };
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private p = new THREE.Vector3(); private s = new THREE.Vector3();
  constructor() {
    const g = new THREE.BufferGeometry(), mat = new THREE.MeshBasicMaterial({ color: 0x2b2c30, side: THREE.DoubleSide });
    // Body along x, wings out along z.
    g.setAttribute('position', new THREE.Float32BufferAttribute([0.35, 0, 0, -0.35, 0, 0.05, -0.35, 0, -0.05, 0.12, 0, 0, -0.14, 0, 0, -0.1, 0, 0.8, 0.12, 0, 0, -0.1, 0, -0.8, -0.14, 0, 0], 3));
    mat.onBeforeCompile = (s) => {
      s.uniforms.time = this.u.time;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float time;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat id = float(gl_InstanceID); transformed.y += abs(position.z) * sin(time*(8.+mod(id,3.)) + id) * .7 * smoothstep(-.3,.4,sin(time*.5+id));');
    };
    this.mesh = new THREE.InstancedMesh(g, mat, COUNT);
    this.mesh.frustumCulled = false;
  }
  update(eye: THREE.Vector3, dt: number) {
    this.u.time.value = this.time += dt;
    if (Math.hypot(eye.x - this.home.x, eye.z - this.home.z) > 420) this.home.copy(eye);
    this.home.y += (eye.y - this.home.y) * Math.min(1, dt * 0.3);
    for (let i = 0; i < COUNT; i++) {
      const f = i % 3, r = 55 + f * 48 + (i * 7.3) % 17, w = (f % 2 ? -1 : 1) * 9 / r, a = this.time * w + f * 2.1 + ((i * 0.37) % 1) * 0.7;
      this.p.set(this.home.x + Math.cos(a) * r + f * 40 - 40, this.home.y + 34 + f * 13 + Math.sin(this.time * 0.4 + i) * 4, this.home.z + Math.sin(a) * r);
      this.q.setFromEuler(this.e.set(Math.sign(w) * 0.35, -a - (Math.PI / 2) * Math.sign(w), 0, 'YXZ'));
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.setScalar(1 + f * 0.35)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); this.mesh.removeFromParent(); }
}
