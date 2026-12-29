import * as THREE from 'three';
import { twoLooks } from '../graphics/materials';
import { waterV2 } from '../graphics/water';
import { HAZE } from '../graphics/settings';
import { DEPTH, LAKE, type Stream } from './mountain';

/** Rippling, reflecting water. Shared by the mountain and real places. */
export function waterMaterial(fog: THREE.Fog, sun: THREE.Vector3) {
  return twoLooks(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 }, sun: { value: sun }, fogColor: { value: fog.color }, fogRange: { value: HAZE } },
      // flow = metres across, metres down the stream, steepness, 1 for a stream or 0 for the lake
      vertexShader: `attribute vec4 flow; varying vec4 f; varying vec3 w; varying float far;
        void main(){ f = flow; vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; p = viewMatrix*p; far = -p.z; gl_Position = projectionMatrix*p; }`,
      fragmentShader: `varying vec4 f; varying vec3 w; varying float far; uniform float time, gNight; uniform vec3 sun, fogColor; uniform vec2 fogRange;
        float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
        float n(vec2 p){ vec2 i=floor(p),u=fract(p); u=u*u*(3.-2.*u); return mix(mix(h(i),h(i+vec2(1,0)),u.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),u.x),u.y); }
        float wave(vec2 p){ return n(p)*.6 + n(p*2.3+7.)*.4; }
        void main(){
          vec2 p = f.w > .5 ? vec2(f.x*1.6, f.y*.7 - time*1.9) : w.xz*.35 + time*.25;
          float e = .15, a = wave(p), soft = 1./(1. + far*.03);
          vec2 g = vec2(wave(p+vec2(e,0.))-a, wave(p+vec2(0.,e))-a)/e*.22*soft;
          vec3 nor = normalize(vec3(-g.x,1.,-g.y)), v = normalize(cameraPosition-w);
          float fres = .04+.96*pow(1.-max(dot(nor,v),0.),5.);
          vec3 r = reflect(-v,nor);
          vec3 sky = mix(vec3(.55,.64,.68), vec3(.10,.25,.48), smoothstep(0.,.7,r.y));
          vec3 c = mix(f.w > .5 ? vec3(.055,.10,.085) : vec3(.02,.065,.085), sky, fres);
          c += vec3(1.,.85,.6)*pow(max(dot(r,normalize(sun)),0.),220.)*1.6;
          float foam = f.w*smoothstep(.66,.95, n(vec2(f.x*2.4, f.y*.9-time*2.6))*.65+n(vec2(f.x*6.,f.y*3.-time*4.))*.35 + min(f.z*1.1,.3));
          c = mix(c, vec3(.75,.8,.8), foam*.45);
          float alpha = f.w > .5 ? clamp(.42+fres*.58+foam*.4,0.,1.) : .94;
          c *= 1. - .95*smoothstep(0.,.8,gNight);
          gl_FragColor = vec4(mix(c,fogColor,smoothstep(fogRange.x,fogRange.y,far)),alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), waterV2);
}

/** Moving water: a ribbon down every stream, and the lake. */
export class Water {
  readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial;

  constructor(streams: Stream[], fog: THREE.Fog, sun: THREE.Vector3, /** A pond instead of the big lake. */ pond?: { x: number; z: number; r: number }) {
    this.mat = waterMaterial(fog, sun);
    for (const s of streams) for (let i = 0; i < s.x.length - 1; i += 60) this.ribbon(s, i, Math.min(s.x.length - 1, i + 60));
    const lake = pond ? new THREE.CircleGeometry(pond.r * 1.9, 40).rotateX(-Math.PI / 2).translate(pond.x, LAKE, pond.z) : new THREE.PlaneGeometry(9000, 5000).rotateX(-Math.PI / 2).translate(0, LAKE, 1000 + 2500);
    lake.setAttribute('flow', new THREE.BufferAttribute(new Float32Array(lake.attributes.position.count * 4), 4));
    this.group.add(new THREE.Mesh(lake, this.mat));
  }

  private ribbon(s: Stream, from: number, to: number) {
    const COLS = 5, pos: number[] = [], flow: number[] = [], idx: number[] = [];
    for (let i = from; i <= to; i++) {
      const a = Math.max(0, i - 1), b = Math.min(s.x.length - 1, i + 1), dx = s.x[b] - s.x[a], dz = s.z[b] - s.z[a], l = Math.hypot(dx, dz) || 1;
      for (let c = 0; c < COLS; c++) {
        const o = ((c / (COLS - 1)) * 2 - 1) * s.wide[i];
        pos.push(s.x[i] - (dz / l) * o, s.bed[i] + DEPTH, s.z[i] + (dx / l) * o);
        flow.push(o, i * 3, (s.bed[a] - s.bed[b]) / l, 1);
        if (i > from && c) { const d = (i - from) * COLS + c, f = d - COLS; idx.push(f - 1, f, d - 1, f, d, d - 1); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 4));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, this.mat);
    m.renderOrder = 2; // over the road's paint and tyre tracks
    this.group.add(m);
  }
  update(dt: number) { this.mat.uniforms.time.value += dt; }
  dispose() { for (const m of this.group.children) { const q = m as THREE.Mesh; q.geometry.dispose(); if (q.material !== this.mat) (q.material as THREE.Material).dispose(); } this.mat.dispose(); this.group.removeFromParent(); }
}
