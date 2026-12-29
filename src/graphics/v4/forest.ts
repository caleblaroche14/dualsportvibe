import * as THREE from 'three';
import { SWAY, WIND } from '../glsl';
import { enhance, G } from '../materials';
import { level } from '../settings';
import { CARDS, MOST, TINTS, TREES, VIEWS } from './trees';

export interface Stand4 { set: { data: Float32Array; count: number; near(x: number, z: number, r: number, f: (i: number) => void): void }; heights: Float32Array; far: Block4[] }
export interface Block4 { list: number[]; x: number; z: number; card?: THREE.Mesh }
interface Kind4 { name: string; /** Too small to be seen from far off. */ low: boolean }

/** How trees fade from one kind of drawing to the next: each covers for the other over this many metres. */
const BLEND = 7, STEP = 5;
/** Where detailed trees end, and where whole ones do. */
const rings = () => [level.detail(), Math.max(level.detail() + 25, Math.min(level.trees() * 0.27, 64))] as const;
const shared = { gRing: { value: new THREE.Vector4() }, gEye4: { value: new THREE.Vector3() } };
const NOISE = 'float gGrain(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056,.00583715)))); }';

/** Whole trees: photographed bark and leaves on grown shapes. */
function woodMaterial() {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaTest: 0.4 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { gPics: { value: TREES.pictures } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 paint; varying vec4 vPaint; varying vec3 vPic; varying float vAway;${SWAY}`).replace('#include <color_vertex>', 'vColor = vec4(1.);') // the leaves take the tint, not the bark
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { float l = floor(paint.a+.5); bool own = l > 7.5; if (own) l -= 8.; bool leaf = l > 2.5 && l < 6.5; vPic = vec3(uv, l); vPaint.a = leaf ? 1. : 0.;
          vPaint.rgb = own ? pow(paint.rgb/255., vec3(2.2)) : leaf ? paint.rgb/255.*instanceColor : paint.rgb/255.*.95;
          vAway = distance((modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xz, cameraPosition.xz)/clamp(length(instanceMatrix[1].xyz)*1.7, .3, 1.); // small ones simplify sooner
          // Leaves turn over in a gust and show their paler backs.
          if (leaf && !own) { float g_ = gGust((modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xz); vPaint.rgb *= 1. + min(1., gBreeze.z)*g_*(.10 + .16*sin(gBreeze.w*6. + position.x*2.7 + position.y*1.9 + position.z*2.3)); }
          transformed += gSway(position, leaf ? 1. : 0., .35 + .65*uv.y); }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray gPics; uniform vec4 gRing; uniform float gInner; varying vec4 vPaint; varying vec3 vPic; varying float vAway; ${NOISE}`)
      .replace('#include <map_fragment>', `vec4 pic = texture(gPics, vPic); { vec2 t = vPic.xy*vec2(textureSize(gPics,0).xy); float d = max(dot(dFdx(t),dFdx(t)), dot(dFdy(t),dFdy(t))); pic.a *= 1. + clamp(.5*log2(max(d,1.)),0.,5.)*.28; if (vPaint.a < .5) pic.a = 1.; }
        { float n = gGrain(gl_FragCoord.xy), a = gInner > .5 ? gRing.x : gRing.y; float over = smoothstep(a-gRing.z, a, vAway); if (gInner > .5 ? over > n : over > n) discard; if (gInner < .5 && smoothstep(gRing.x-gRing.z, gRing.x, vAway) <= n) discard;
          if (vPaint.a > .5 && length(vViewPosition) < 1.2 + 2.*n) discard; } // leaves right in front of the camera never blind the rider
        diffuseColor = vec4(vPaint.rgb*pic.rgb*(vPaint.a > .5 ? vec3(1.75,1.58,1.55) : vec3(1.)), pic.a);`)
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float gLeaf = vPaint.a;');
  };
  return m;
}
/** Trees as pictures, turned to face the eye, or the sun when they cast shadows. */
function cardVertex(shadow: boolean) {
  return `{ vec3 at = (modelMatrix*vec4(a0.xyz,1.)).xyz; bool flat_ = projectionMatrix[3][3] > .5; vec2 f = flat_ ? vec2(viewMatrix[0][2], viewMatrix[2][2]) : cameraPosition.xz - at.xz; float away = length(f); f /= max(away,.001);
      vec3 right = vec3(f.y, 0., -f.x); int l = int(a1.y+.5); vec2 size = gSize[l]*a0.w; ${shadow ? '' : 'float seem = away/clamp(a0.w*1.7, .3, 1.); if (seem < gRing.y - gRing.z - 1.) size = vec2(0.);'}
      transformed = a0.xyz + right*position.x*size.x + vec3(0.,1.,0.)*position.y*size.y; { float up_ = position.y*size.y, hard_ = gBreeze.z, gust_ = gGust(at.xz), own_ = fract(at.x*.173 + at.z*.317)*6.283; transformed.xz += gBreeze.xy*(hard_*(.25 + 1.25*gust_) + (.10 + .42*hard_)*(.35 + .65*gust_)*sin(gBreeze.w*(1.9 - min(up_,30.)*.02) + own_))*up_*up_*.0030/(1. + up_*.055); } objectNormal = vec3(0.,1.,0.);
      vCard = vec4(position.x*.5+.5, position.y, (atan(f.y, f.x) + a1.x)/6.2831853*${VIEWS}., a1.y); ${shadow ? '' : 'vRight = right; vFace = vec3(f.x,0.,f.y); vTintC = a2; vAway = seem;'} }`;
}
const CARD_HEAD = `attribute vec4 a0; attribute vec2 a1; attribute vec3 a2; uniform vec2 gSize[${MOST}]; varying vec4 vCard; uniform vec4 gRing;`;
const PICK = (n: string) => `float v_ = floor(vCard.z + ${n}); v_ -= floor(v_/${VIEWS}.)*${VIEWS}.; vec3 at_ = vec3((v_ + clamp(vCard.x,.01,.99))/${VIEWS}., vCard.y, vCard.w);`;
function cardMaterial() {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaTest: 0.4 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { gSize: CARDS.size, gCards: CARDS.color, gCardN: CARDS.normal });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${CARD_HEAD} varying vec3 vRight, vFace, vTintC; varying float vAway;`).replace('#include <begin_vertex>', `vec3 transformed;\n${cardVertex(false)}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray gCards, gCardN; uniform vec4 gRing; varying vec4 vCard; varying vec3 vRight, vFace, vTintC; varying float vAway; ${NOISE}`)
      .replace('#include <map_fragment>', `float n_ = gGrain(gl_FragCoord.xy); if (smoothstep(gRing.y-gRing.z, gRing.y, vAway) <= n_) discard;
        ${PICK('gGrain(gl_FragCoord.yx + 17.)')} vec2 dx_ = dFdx(vCard.xy)*vec2(1./${VIEWS}., 1.), dy_ = dFdy(vCard.xy)*vec2(1./${VIEWS}., 1.); vec4 pic = textureGrad(gCards, at_, dx_, dy_), way = textureGrad(gCardN, at_, dx_, dy_); { float d = max(dot(dFdx(vCard.xy),dFdx(vCard.xy)), dot(dFdy(vCard.xy),dFdy(vCard.xy)))*float(textureSize(gCards,0).y*textureSize(gCards,0).y); float f_ = clamp(.5*log2(max(d,1.)),0.,5.); vec3 c_ = pic.rgb/max(pic.a,.02); diffuseColor.a = pic.a*(1.+f_*.22); way.xyz /= max(pic.a,.02);
          float gLeaf_ = way.z; diffuseColor.rgb = c_*c_*mix(vec3(1.), vTintC*vec3(1.75,1.58,1.55), clamp(gLeaf_,0.,1.)); }`)
      .replace('#include <normal_fragment_begin>', `vec2 q_ = clamp(way.xy*2.-1., -1., 1.); vec3 normal = normalize(mat3(viewMatrix)*(vRight*q_.x + vec3(0.,1.,0.)*q_.y + vFace*sqrt(max(0.05, 1.-dot(q_,q_))))); vec3 nonPerturbedNormal = normal; float gLeaf = clamp(way.z,0.,1.);`);
  };
  return m;
}
/** Shadows are cast by the pictures too, facing the sun: two triangles a tree instead of thousands. */
function shadeMaterial() {
  const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { gSize: CARDS.size, gCards: CARDS.color, gBreeze: G.gBreeze, gWindAt: G.gWindAt });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${CARD_HEAD}${WIND}`).replace('#include <begin_vertex>', `vec3 transformed; vec3 objectNormal;\n${cardVertex(true)}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray gCards; varying vec4 vCard;').replace('#include <map_fragment>', `${PICK('.5')} if (texture(gCards, at_).a < .38) discard;`);
  };
  return m;
}
const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]); return g; };

/** Draws a world's trees in Graphics V4. The stands belong to `Forest`, which hands over here while V4 is on. */
export class Forest4 {
  readonly group = new THREE.Group();
  private inner: (THREE.InstancedMesh | undefined)[][] = []; private outer: (THREE.InstancedMesh | undefined)[][] = [];
  private near = woodMaterial(); private mid = woodMaterial(); private card = cardMaterial(); private depth = shadeMaterial();
  private casters: THREE.Mesh; private room = 4096;
  private at = new THREE.Vector3(1e9, 0, 1e9); private c = new THREE.Color(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3();
  constructor(private kinds: Kind4[], private stands: Map<string, Stand4>) {
    const own = (m: THREE.MeshLambertMaterial, inner: number) => { const was = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { was.call(m, s, r); s.uniforms.gInner = { value: inner }; }; m.userData.key = `inner${inner}`; enhance(m, 'tree'); };
    own(this.near, 1); own(this.mid, 0); this.card.userData.key = 'card'; enhance(this.card, 'tree');
    for (const m of [this.near, this.mid, this.card]) m.userData.look = () => { m.alphaToCoverage = level.post(); }, m.alphaToCoverage = level.post();
    const make = (map: Map<string, THREE.BufferGeometry[]>, mat: THREE.Material, count: number) => kinds.map((k) => (map.get(k.name) ?? []).map((g) => { const mesh = new THREE.InstancedMesh(g, mat, count); mesh.setColorAt(0, this.c.set(1, 1, 1)); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.receiveShadow = true; this.group.add(mesh); return mesh; }));
    this.inner = make(TREES.near, this.near, 400); this.outer = make(TREES.mid, this.mid, 1600);
    for (const m of this.inner.flat()) if (m) m.renderOrder = -3; for (const m of this.outer.flat()) if (m) m.renderOrder = -2;
    // Drawn into the shadows only: on screen its corners all land in one place.
    const hidden = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, fog: false }); hidden.onBeforeCompile = (s) => { s.vertexShader = 'void main(){ gl_Position = vec4(2.,2.,2.,1.); }'; }; hidden.customProgramCacheKey = () => 'nowhere';
    this.casters = new THREE.Mesh(this.cards(this.room), hidden); this.casters.castShadow = true; this.casters.customDepthMaterial = this.depth; this.casters.frustumCulled = false; this.group.add(this.casters);
  }
  private cards(n: number) { const g = quad(); for (const [k, size] of [['a0', 4], ['a1', 2], ['a2', 3]] as const) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(n * size), size)); g.instanceCount = 0; return g; }
  private put(g: THREE.InstancedBufferGeometry, a: number, d: Float32Array, i: number, y: number) {
    const o = i * 5, k = this.kinds[d[o + 4]], first = CARDS.first.get(k.name); if (first === undefined) return false;
    const n = TREES.mid.get(k.name)!.length; (g.attributes.a0 as THREE.BufferAttribute).setXYZW(a, d[o], y - 0.12, d[o + 1], d[o + 2]); (g.attributes.a1 as THREE.BufferAttribute).setXY(a, d[o + 3], first + (i % n)); this.tint(k.name, d[o + 3], this.c); (g.attributes.a2 as THREE.BufferAttribute).setXYZ(a, this.c.r, this.c.g, this.c.b); return true;
  }
  /** Every tree its own colour, between two of its kind's. */
  private tint(name: string, t: number, c: THREE.Color) { const list = TINTS[name]; if (!list) return c.set(1, 1, 1); const a = (t * 7.13) % 1, b = (t * 3.71) % 1, k = (t * 13.7) % 1; c.set(list[Math.floor(a * list.length)]).lerp(_c.set(list[Math.floor(b * list.length)]), k * 0.5); return c.multiplyScalar(0.84 + 0.32 * ((t * 5.3) % 1)); }
  /** Seat one block of far trees, making its picture cards the first time. */
  seat(st: Stand4, b: Block4) {
    if (!b.card) { b.card = new THREE.Mesh(this.cards(b.list.length), this.card); b.card.matrixAutoUpdate = false; this.group.add(b.card); }
    const g = b.card.geometry as THREE.InstancedBufferGeometry, d = st.set.data; let n = 0, lo = 1e9, hi = -1e9; for (const i of b.list) { const y = st.heights[i]; if (this.put(g, n, d, i, y)) { n++; lo = Math.min(lo, y); hi = Math.max(hi, y); } }
    g.instanceCount = n; for (const k of ['a0', 'a1', 'a2']) g.attributes[k].needsUpdate = true; b.card.visible = n > 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(b.x, (lo + hi) / 2 + 12, b.z), 190 + (hi - lo) / 2 + 45); g.boundingBox = new THREE.Box3();
  }
  drop(b: Block4) { if (!b.card) return; this.group.remove(b.card); b.card.geometry.dispose(); b.card = undefined; }
  refresh() { this.at.x = 1e9; }
  update(cam: THREE.Vector3, see: number) {
    const [r0, r1] = rings(); shared.gRing.value.set(r0, r1, BLEND, 0);
    for (const st of this.stands.values()) for (const b of st.far) { if (!b.card) this.seat(st, b); const d = Math.hypot(b.x - cam.x, b.z - cam.z); b.card!.renderOrder = -1 + Math.min(0.9, d * 1e-5); b.card!.visible = d < see + 180 && (b.card!.geometry as THREE.InstancedBufferGeometry).instanceCount > 0; }
    if (Math.hypot(this.at.x - cam.x, this.at.z - cam.z) < STEP) return; this.at.copy(cam);
    const used: THREE.InstancedMesh[] = [], shade = level.shadowFar() + 25, casters = this.casters.geometry as THREE.InstancedBufferGeometry; let n = 0;
    for (const m of [...this.inner.flat(), ...this.outer.flat()]) if (m) m.count = 0;
    const add = (list: (THREE.InstancedMesh | undefined)[], d: Float32Array, i: number, y: number, name: string) => { if (!list.length) return; const o = i * 5, mesh = list[i % list.length]!; if (mesh.count >= mesh.instanceMatrix.count) return; if (!mesh.count) used.push(mesh);
      const a = mesh.count++; mesh.setMatrixAt(a, this.m.compose(this.p.set(d[o], y, d[o + 1]), this.q.setFromAxisAngle(UP, d[o + 3]), this.s.setScalar(d[o + 2]))); mesh.setColorAt(a, this.tint(name, d[o + 3], this.c)); };
    // Nearest first, and before the ground: whatever a tree hides then never needs lighting.
    const list: { set: Stand4['set']; heights: Float32Array; i: number; away: number }[] = [];
    for (const { set, heights } of this.stands.values()) set.near(cam.x, cam.z, Math.max(shade, r1 + STEP), (i) => { list.push({ set, heights, i, away: Math.hypot(set.data[i * 5] - cam.x, set.data[i * 5 + 1] - cam.z) }); });
    list.sort((a, b) => a.away - b.away);
    for (const { set, heights, i, away } of list) {
      const d = set.data, o = i * 5, k = d[o + 4], { name, low } = this.kinds[k];
      const f = Math.min(1, Math.max(0.3, d[o + 2] * 1.7)); // the same sum as in the shader
      if (away < r0 * f + STEP) add(this.inner[k], d, i, heights[i], name);
      if (away < r1 * f + STEP && away > (r0 - BLEND) * f - STEP) add(this.outer[k], d, i, heights[i], name);
      if (away < shade && n < this.room && !((low || f < 0.7) && away > 40) && this.put(casters, n, d, i, heights[i])) n++;
    }
    casters.instanceCount = n; for (const k of ['a0', 'a1']) { const a = casters.attributes[k] as THREE.BufferAttribute; a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    for (const m of [...this.inner.flat(), ...this.outer.flat()]) if (m) m.visible = m.count > 0;
    for (const m of used) { for (const a of [m.instanceMatrix, m.instanceColor!]) { a.clearUpdateRanges(); a.addUpdateRange(0, m.count * a.itemSize); a.needsUpdate = true; } }
  }
  dispose() {
    for (const st of this.stands.values()) for (const b of st.far) this.drop(b);
    for (const m of [...this.inner.flat(), ...this.outer.flat()]) m?.dispose(); this.casters.geometry.dispose(); (this.casters.material as THREE.Material).dispose();
    for (const m of [this.near, this.mid, this.card, this.depth]) m.dispose(); this.group.removeFromParent();
  }
}
const UP = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();
