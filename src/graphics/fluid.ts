import * as THREE from 'three';
import { PHONE } from '../phone';
import { AIR } from './glsl';
import { G } from './materials';

const MAX = PHONE ? 420 : 2400, SIZE = 8;

/**
 * Splashing water. Every drop is a sphere, but they aren't drawn one by one: each adds a soft
 * hump to a picture of how much water is where, and wherever the humps run together so does the
 * water. The last pass (post.ts) reads that picture as one smooth surface that bends light and mirrors the sky.
 */
export class Fluid {
  /** Drops to draw this frame: x, y, z, radius, then velocity and how muddy (0 to 1). */
  readonly data = new Float32Array(MAX * SIZE); count = 0;
  readonly max = MAX;
  /** For the simplest settings, which have no last pass: the drops as plain blobs. */
  readonly plain: THREE.Mesh;
  private buf = new THREE.InstancedInterleavedBuffer(this.data, SIZE); private geo = new THREE.InstancedBufferGeometry(); private scene = new THREE.Scene();
  private mat: THREE.ShaderMaterial;

  constructor() {
    const g = this.geo; g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf.setUsage(THREE.DynamicDrawUsage); g.setAttribute('at', new THREE.InterleavedBufferAttribute(this.buf, 4, 0)); g.setAttribute('go', new THREE.InterleavedBufferAttribute(this.buf, 4, 4));
    // Drops stretch the way they're flying. Ones too small to see are drawn bigger but fainter.
    const vertexShader = `attribute vec4 at, go; uniform float px; varying vec2 q; varying vec3 v; varying float z;
      void main(){ vec4 c = viewMatrix*vec4(at.xyz,1.); vec2 d = (viewMatrix*vec4(go.xyz,0.)).xy; float sp = length(d); vec2 a = sp > .01 ? d/sp : vec2(1.,0.), b = vec2(-a.y, a.x);
        float r = at.w*1.7, least = -c.z*px*1.3, big = max(r, least); z = -c.z - at.w; q = position.xy; v = vec3(min(1., (r*r)/(big*big)), go.w, z);
        c.xy += a*q.x*(big + min(sp*.012, r*4.)) + b*q.y*big; gl_Position = c.z > -.12 ? vec4(0.,0.,2.,1.) : projectionMatrix*c; }`;
    this.mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: { px: { value: 0.001 }, depth: { value: null }, clip: G.gClip, size: { value: new THREE.Vector2() } }, vertexShader,
      fragmentShader: `varying vec2 q; varying vec3 v; varying float z; uniform sampler2D depth; uniform vec2 clip, size;
        void main(){ float k = 1. - dot(q,q); if (k <= 0.) discard; k *= k*v.x; float d = texture2D(depth, gl_FragCoord.xy/size).r; d = 2.*clip.x*clip.y/(clip.y + clip.x - (d*2.-1.)*(clip.y - clip.x));
          k *= smoothstep(-.02, .03, d - z); gl_FragColor = vec4(k, k*v.y, k*z, k*k); }` });
    const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false; this.scene.add(m);
    this.plain = new THREE.Mesh(g, new THREE.ShaderMaterial({ depthWrite: false, transparent: true, uniforms: { ...G, px: this.mat.uniforms.px }, vertexShader,
      fragmentShader: `varying vec2 q; varying vec3 v; varying float z; ${AIR} void main(){ float k = 1. - dot(q,q); if (k <= 0.) discard; vec3 n = vec3(q, sqrt(k)); gl_FragColor = vec4(mix(gAir(vec3(0.,.5,.8))*(.45 + .5*max(n.y,0.)), vec3(.42,.30,.19)*gGloam()*(.6 + .6*n.y), v.y*.75), k*v.x*.7);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
    this.plain.frustumCulled = false; this.plain.renderOrder = 6;
  }
  /** After filling in `data` and `count`. */
  send() { this.geo.instanceCount = this.count; this.buf.clearUpdateRanges(); if (this.count) { this.buf.addUpdateRange(0, this.count * SIZE); this.buf.needsUpdate = true; } }
  /** Size of a pixel at 1 m, for keeping far drops visible. */
  private fit(cam: THREE.PerspectiveCamera, h: number) { this.mat.uniforms.px.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / cam.zoom / h; }
  /** Add up all the drops into `to`. */
  draw(gl: THREE.WebGLRenderer, cam: THREE.PerspectiveCamera, depth: THREE.Texture, to: THREE.WebGLRenderTarget) {
    const u = this.mat.uniforms; this.fit(cam, to.height); u.depth.value = depth; u.size.value.set(to.width, to.height);
    gl.getClearColor(OLD); const a = gl.getClearAlpha(); gl.setRenderTarget(to); gl.setClearColor(0, 0); gl.clear(true, false, false); gl.render(this.scene, cam); gl.setClearColor(OLD, a);
  }
}
const OLD = new THREE.Color();
export const FLUID = new Fluid();

/** The last pass's half of it: turns the summed drops into water. Needs AIR, `color`, `vUv`. */
export const FLUID_LOOK = `
  uniform sampler2D fluid; uniform float fluidOn; uniform vec2 fluidPx, view; uniform mat3 toWorld;
  vec3 splash(vec3 c, sampler2D under){
    vec4 f = texture2D(fluid, vUv); if (f.r < .012) return c;
    float x0 = texture2D(fluid, vUv - vec2(fluidPx.x,0.)).r, x1 = texture2D(fluid, vUv + vec2(fluidPx.x,0.)).r, y0 = texture2D(fluid, vUv - vec2(0.,fluidPx.y)).r, y1 = texture2D(fluid, vUv + vec2(0.,fluidPx.y)).r;
    float much = f.r, mud = f.g/much, z = f.b/much; vec2 g = vec2(x1 - x0, y1 - y0);
    // The surface of the blob: steep where the sum changes quickly, facing the eye where it's level.
    vec3 n = normalize(vec3(-g*mix(1.4,1.05,mud)/(.25 + min(much,1.6)), 1.)); vec3 look = normalize(vec3((vUv*2.-1.)*view, -1.)), nw = normalize(toWorld*n), v = normalize(toWorld*look);
    vec3 r = reflect(v, nw); float fres = .03 + .60*pow(1. - max(dot(nw,-v), 0.), 5.);
    vec3 sky = gAir(vec3(r.x, abs(r.y), r.z)), sun = vec3(1.,.90,.72)*gGloam()*(1. - .95*gOver());
    vec3 behind = texture2D(under, vUv + n.xy*vec2(.030,.045)*min(much,1.)).rgb;
    float thick = min(much, 2.5); vec3 day = gAir(vec3(0.,1.,.0))*.55 + sun*(.35 + .45*max(dot(nw, gSun), 0.));
    // Thick with mud it's brown and hides what's behind it. Clean, it's clear, and white where it breaks up.
    vec3 body = mix(vec3(.50,.58,.60), mix(vec3(.54,.385,.24), vec3(.33,.215,.125), min(thick*.55,1.)), mud)*day; float hide = mix(.16 + .20*(1. - smoothstep(.2,1.,much)), 1. - exp(-3.4*thick), mud);
    vec3 w = mix(behind*mix(vec3(1.), vec3(.86,.72,.56), mud*.7), body, hide); w = mix(w, sky, fres*mix(1.,.22,mud));
    w += sun*(pow(max(dot(r, gSun), 0.), 90.)*mix(5.,1.8,mud) + pow(max(dot(v, gSun), 0.), 6.)*.35*(1.-mud*.6)); // glints, and light through it
    return mix(c, gHaze(w, v*z, 4000.), smoothstep(.02, .42, much)*(.55 + .45*smoothstep(.3,1.2,much))*smoothstep(.25,1.0,z)); }`;
