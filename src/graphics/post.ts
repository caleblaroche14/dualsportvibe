import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FLUID, FLUID_LOOK } from './fluid';
import { AIR } from './glsl';
import { G } from './materials';
import { GFX, level } from './settings';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }';
const LINEAR = 'float far(float d){ return 2.*clip.x*clip.y / (clip.y + clip.x - (d*2.-1.)*(clip.y - clip.x)); }';
const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...more });
const half = (w = 1, h = 1) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
const GLOWS = 5;

/** Draws the scene in high range, then adds soft contact shadows and glow. Keeps the last frame for the water to mirror. */
export class Post {
  private quad = new FullScreenQuad();
  private frames: THREE.WebGLRenderTarget[] = [];
  private turn = 0;
  private ao = [half(), half()];
  private glow = Array.from({ length: GLOWS }, () => half());
  private size = new THREE.Vector2(); private made = '';
  /** Share of the screen's pixels to draw, each way. The last pass stretches and sharpens it to fit. */
  scale = 1;
  private vp = new THREE.Matrix4();
  private aoMat = pass(`varying vec2 vUv; uniform sampler2D depth; uniform mat4 unproject; uniform vec2 px, clip, lens; ${LINEAR}
    vec3 at(vec2 uv){ float z = far(texture2D(depth, uv).r); return vec3((uv*2.-1.)*lens*z, -z); }
    void main(){
      float d = texture2D(depth, vUv).r; vec3 p = at(vUv);
      if (d >= 1. || -p.z > 130.) { gl_FragColor = vec4(1., -p.z, 0., 1.); return; }
      // Slope from whichever neighbour is on the same surface.
      vec3 r = at(vUv+vec2(px.x,0.))-p, l = p-at(vUv-vec2(px.x,0.)), u = at(vUv+vec2(0.,px.y))-p, b = p-at(vUv-vec2(0.,px.y));
      vec3 n = normalize(cross(abs(r.z)<abs(l.z)?r:l, abs(u.z)<abs(b.z)?u:b));
      float reach = clamp(-p.z*.05 + .45, .45, 2.2), wide = min(reach/(-p.z*lens.y*2.), .16), turn = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))))*6.283, sum = 0.;
      for (int i = 0; i < SAMPLES; i++) {
        float k = (float(i)+.5)/float(SAMPLES), t = turn + float(i)*2.399963; vec2 o = vec2(cos(t)*px.x/px.y, sin(t))*k*wide;
        vec3 v = at(vUv+o)-p; float m = dot(v,v);
        sum += max(dot(v,n) - .015 - .002*-p.z, 0.)/(m+.02)*sqrt(m)*max(0., 1.-m/(reach*reach*1.6));
      }
      gl_FragColor = vec4(mix(clamp(1. - 2.1*sum/float(SAMPLES), 0., 1.), 1., smoothstep(60.,130.,-p.z)), -p.z, 0., 1.); }`,
    { depth: { value: null }, px: { value: new THREE.Vector2() }, clip: G.gClip, lens: { value: new THREE.Vector2() }, unproject: { value: null } }, { defines: { SAMPLES: 10 } });
  private blurMat = pass(`varying vec2 vUv; uniform sampler2D src; uniform vec2 px;
    void main(){ vec2 c = texture2D(src, vUv).rg; float s = 0., t = 0.;
      for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec2 q = texture2D(src, vUv + (vec2(x,y)-1.5)*px).rg; float w = max(.0001, 1. - abs(q.g-c.g)/(.06*c.g+.05)); s += q.r*w; t += w; }
      gl_FragColor = vec4(s/t, c.g, 0., 1.); }`, { src: { value: null }, px: { value: new THREE.Vector2() } });
  private downMat = pass(`varying vec2 vUv; uniform sampler2D src; uniform vec2 px; uniform float cut;
    void main(){ vec3 c = vec3(0.); float t = 0.;
      for (int i = 0; i < 4; i++) { vec3 q = min(texture2D(src, vUv + (vec2(i&1, i>>1)*2.-1.)*px).rgb, vec3(24.)); float w = cut > 0. ? 1./(1.+max(q.r,max(q.g,q.b))) : 1.; c += q*w; t += w; }
      c /= t; if (cut > 0.) { float m = max(c.r,max(c.g,c.b)); c *= max(m-cut,0.)/max(m,.001); }
      gl_FragColor = vec4(c, 1.); }`, { src: { value: null }, px: { value: new THREE.Vector2() }, cut: { value: 0 } });
  private upMat = pass(`varying vec2 vUv; uniform sampler2D src; uniform vec2 px;
    void main(){ vec3 c = texture2D(src, vUv).rgb*4.; for (int i = 0; i < 4; i++) c += texture2D(src, vUv + (vec2(i&1, i>>1)*2.-1.)*px).rgb*2.; gl_FragColor = vec4(c/12., 1.); }`,
    { src: { value: null }, px: { value: new THREE.Vector2() } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  /** Shafts: open sky smeared away from the sun, so trees and hills cut dark lines through the haze. */
  private rays = half();
  private rayMat = pass(`varying vec2 vUv; uniform sampler2D color, depth; uniform vec2 sun;
    void main(){ vec2 d = (sun - vUv)/28.*.9, p = vUv + d*fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715)))); vec3 s = vec3(0.); float w = 1., t = 0.;
      for (int i = 0; i < 28; i++) { vec2 q = clamp(p, 0., 1.); if (texture2D(depth, q).r >= 1.) { vec2 a = (q-sun)*vec2(1.6,1.); s += min(texture2D(color, q).rgb, vec3(3.))*w*exp(-dot(a,a)*5.); } t += w; w *= .955; p += d; }
      gl_FragColor = vec4(s/t, 1.); }`, { color: { value: null }, depth: { value: null }, sun: { value: new THREE.Vector2() } });
  /** Splashing water, summed up. */
  private wet = half();
  private toSun = new THREE.Vector3();
  private endMat = pass(`varying vec2 vUv; uniform sampler2D color, depth, ao, glow, rays; uniform vec2 aoPx, clip; uniform float aoOn, glowOn, raysOn, art, crisp; uniform vec2 one; ${LINEAR} ${AIR} ${FLUID_LOOK}
    void main(){
      vec3 c = texture2D(color, vUv).rgb;
      if (gNext > .5) { // bring back the edges lost to stretching, less where there's already contrast
        vec3 a = texture2D(color, vUv+vec2(one.x,0.)).rgb, b = texture2D(color, vUv-vec2(one.x,0.)).rgb, d = texture2D(color, vUv+vec2(0.,one.y)).rgb, e = texture2D(color, vUv-vec2(0.,one.y)).rgb;
        vec3 lo = min(c, min(min(a,b),min(d,e))), hi = max(c, max(max(a,b),max(d,e))), room = sqrt(clamp(min(lo, 2.-min(hi,vec3(2.)))/max(hi,vec3(.001)), 0., 1.));
        vec3 k = -room*crisp; c = clamp((c + (a+b+d+e)*k)/(1. + 4.*k), lo, hi);
      }
      if (aoOn > 0.) { // half-size shading, matched back up to edges by depth
        float z = far(texture2D(depth, vUv).r), s = 0., t = 0.;
        for (int i = 0; i < 4; i++) { vec2 q = texture2D(ao, vUv + (vec2(i&1, i>>1)-.5)*aoPx).rg; float w = 1./(.001 + abs(q.g-z)/z); s += q.r*w; t += w; }
        float k = mix(1., s/t, aoOn); c *= mix(art > .5 ? mix(vec3(.34,.38,.62), vec3(1.), k) : vec3(k), vec3(1.), clamp(dot(c, vec3(.2,.3,.1)) - .5, 0., .6));
      }
      if (fluidOn > 0.) c = splash(c, color);
      c += texture2D(glow, vUv).rgb*glowOn;
      if (raysOn > 0.) c += texture2D(rays, vUv).rgb*vec3(1.,.84,.60)*raysOn;
      float g = dot(c, vec3(.2126,.7152,.0722)); c = max(mix(vec3(g), c, 1.08), 0.);
      c *= mix(vec3(.93,.98,1.08), vec3(1.03,1.,.95), smoothstep(.02,.7,g)); // cool shade, warm light
      if (gNext > .5) { float l = dot(c, vec3(.2126,.7152,.0722)); c = max(mix(vec3(l), c, 1.04), 0.)*mix(vec3(.95,.98,1.09), vec3(1.04,1.01,.95), smoothstep(.04,.8,l)); }
      else if (art > .5) { float l = dot(c, vec3(.2126,.7152,.0722)); c = max(mix(vec3(l), c, 1.10), 0.)*mix(vec3(.94,.97,1.13), vec3(1.05,1.01,.93), smoothstep(.05,.8,l)); }
      vec2 e = vUv-.5; c *= 1. - (art > .5 ? .16 : .38)*dot(e,e);
      gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor.rgb += (fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))))-.5)/255.; // no bands in the sky
    }`, { ...G, fluid: { value: null }, fluidOn: { value: 0 }, fluidPx: { value: new THREE.Vector2() }, view: { value: new THREE.Vector2() }, toWorld: { value: new THREE.Matrix3() }, color: { value: null }, depth: { value: null }, ao: { value: null }, glow: { value: null }, aoPx: { value: new THREE.Vector2() }, clip: G.gClip, aoOn: { value: 0 }, glowOn: { value: 0 }, rays: { value: null }, raysOn: { value: 0 }, art: G.gArt, gNext: G.gNext, one: { value: new THREE.Vector2() }, crisp: { value: 0.1 } });

  constructor(private gl: THREE.WebGLRenderer) {}

  private fit() {
    this.gl.getDrawingBufferSize(this.size);
    const w = Math.max(1, Math.round(this.size.x * this.scale)), h = Math.max(1, Math.round(this.size.y * this.scale)), two = level.water() > 0, samples = this.gl.getPixelRatio() > 1.3 || (GFX.next && this.size.x * this.size.y > 2.6e6) ? 2 : 4, key = `${w} ${h} ${two} ${samples}`;
    if (key === this.made) return;
    this.made = key; this.free(); this.turn = 0;
    this.frames = Array.from({ length: two ? 2 : 1 }, () => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(w, h) }));
    const s = (k: number) => [Math.max(1, Math.ceil(w / k)), Math.max(1, Math.ceil(h / k))] as const;
    for (const t of this.ao) t.setSize(...s(2));
    this.wet.setSize(...s(w * h > 1.6e6 ? 2 : 1));
    this.rays.setSize(...s(4));
    this.glow.forEach((t, i) => t.setSize(...s(2 ** (i + 1))));
    G.gLastColor.value = G.gLastDepth.value = null;
  }
  private draw(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) { this.gl.setRenderTarget(to); this.quad.material = m; this.quad.render(this.gl); }

  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    if (!level.post()) { this.rest(); this.gl.render(scene, cam); return; } // nothing to add, so straight to the screen
    this.fit();
    const { gl } = this, now = this.frames[this.turn], auto = gl.autoClear;
    G.gClip.value.set(cam.near, cam.far);
    gl.setRenderTarget(now); gl.render(scene, cam);
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    gl.autoClear = false; gl.shadowMap.autoUpdate = false;
    const n = level.aoSamples(), end = this.endMat.uniforms;
    if (n) {
      const a = this.aoMat, u = a.uniforms, tan = Math.tan((cam.fov * Math.PI) / 360) / cam.zoom;
      if (a.defines.SAMPLES !== n) { a.defines.SAMPLES = n; a.needsUpdate = true; }
      u.depth.value = now.depthTexture; u.px.value.set(1 / this.ao[0].width, 1 / this.ao[0].height); u.lens.value.set(tan * cam.aspect, tan);
      this.draw(a, this.ao[0]);
      this.blurMat.uniforms.src.value = this.ao[0].texture; this.blurMat.uniforms.px.value.copy(u.px.value);
      this.draw(this.blurMat, this.ao[1]);
      end.aoPx.value.copy(u.px.value);
    }
    if (GFX.dials.glow > 0) {
      const d = this.downMat.uniforms, u = this.upMat.uniforms;
      this.glow.forEach((t, i) => {
        const from = i ? this.glow[i - 1] : now;
        d.src.value = from.texture; d.px.value.set(i ? 1 / from.width : 0.5 / t.width, i ? 1 / from.height : 0.5 / t.height); d.cut.value = i ? 0 : 1.1;
        this.draw(this.downMat, t);
      });
      for (let i = GLOWS - 1; i > 0; i--) { const t = this.glow[i]; u.src.value = t.texture; u.px.value.set(1 / t.width, 1 / t.height); this.draw(this.upMat, this.glow[i - 1]); }
    }
    // Only while looking roughly toward the sun, fading in from the edge of view.
    const s = this.toSun.copy(G.gSun.value).transformDirection(cam.matrixWorldInverse), ahead = -s.z;
    let shafts = 0;
    if (GFX.dials.glow > 0 && ahead > 0.15) {
      const p = s.applyMatrix4(cam.projectionMatrix), off = Math.max(Math.abs(p.x), Math.abs(p.y));
      shafts = Math.max(0, Math.min(1, (1.9 - off) / 0.8)) * Math.min(1, (ahead - 0.15) * 4) * GFX.dials.glow * 0.85 * Math.max(0, 1 - G.gSkies.value.x * 1.6 - G.gSkies.value.z - G.gNight.value * 2.5);
      if (shafts > 0) { const u = this.rayMat.uniforms; u.color.value = now.texture; u.depth.value = now.depthTexture; u.sun.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5); this.draw(this.rayMat, this.rays); }
    }
    end.fluidOn.value = +(FLUID.count > 0);
    if (FLUID.count) {
      const tan = Math.tan((cam.fov * Math.PI) / 360) / cam.zoom; FLUID.draw(gl, cam, now.depthTexture!, this.wet);
      end.fluid.value = this.wet.texture; end.fluidPx.value.set(1 / this.wet.width, 1 / this.wet.height); end.view.value.set(tan * cam.aspect, tan); end.toWorld.value.setFromMatrix4(cam.matrixWorld);
    }
    end.one.value.set(1 / now.width, 1 / now.height); end.crisp.value = 0.09 + 0.10 * Math.min(1, (1 - this.scale) * 2.5);
    end.rays.value = this.rays.texture; end.raysOn.value = shafts;
    end.color.value = now.texture; end.depth.value = now.depthTexture; end.ao.value = this.ao[1].texture; end.glow.value = this.glow[0].texture;
    end.aoOn.value = n ? 0.55 + 0.45 * GFX.dials.ao : 0; end.glowOn.value = GFX.dials.glow * (GFX.art ? 0.3 : GFX.next ? 0.26 : 0.22);
    this.draw(this.endMat, null);
    gl.autoClear = auto; gl.shadowMap.autoUpdate = true;
    if (this.frames.length > 1) { G.gLastColor.value = now.texture; G.gLastDepth.value = now.depthTexture; G.gLastVP.value.copy(this.vp); this.turn = 1 - this.turn; }
  }
  /** Give the memory back, when V1 is on. */
  free() { for (const t of this.frames) { t.depthTexture?.dispose(); t.dispose(); } this.frames = []; }
  rest() { if (!this.made) return; this.free(); this.made = ''; for (const t of [...this.ao, ...this.glow, this.rays, this.wet]) t.dispose(); G.gLastColor.value = G.gLastDepth.value = null; }
}
