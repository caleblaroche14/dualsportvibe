import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { PHONE } from '../phone';

/** Kinds of ground in the texture stack, in order. The first four match the `kind` numbers stored with the ground. */
export const LAYERS = ['grass', 'dirt', 'sand', 'gravel', 'rock', 'tarmac'];

const NOISE = `
  varying vec2 vUv;
  vec2 h22(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
  float h12(vec2 p){ return h22(p).x; }
  // Everything here repeats every 'per' cells, so the pictures tile.
  float vn(vec2 p, float per){ vec2 i=floor(p), f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
    return mix(mix(h12(mod(i,per)),h12(mod(i+vec2(1,0),per)),f.x), mix(h12(mod(i+vec2(0,1),per)),h12(mod(i+vec2(1,1),per)),f.x), f.y); }
  float fbm(vec2 uv, float per, int n, float seed){ float a=.5, s=0., t=0.; for(int i=0;i<n;i++){ s+=a*vn(uv*per+seed,per); t+=a; a*=.5; per*=2.; seed+=17.; } return s/t; }`;

const quad = new FullScreenQuad();
function paint(gl: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget, layer: number, body: string, uniforms = {}) {
  const m = new THREE.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }', fragmentShader: NOISE + body });
  const was = gl.getRenderTarget();
  gl.setRenderTarget(rt, layer); quad.material = m; quad.render(gl); gl.setRenderTarget(was); m.dispose();
}
const tiled = { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false } as const;

/** Soft noise for clouds and patchiness (r, g) and the slope of small waves (b, a). */
export function bakeNoise(gl: THREE.WebGLRenderer) {
  const rt = new THREE.WebGLRenderTarget(512, 512, { ...tiled, type: THREE.HalfFloatType, format: THREE.RGBAFormat });
  paint(gl, rt, 0, `
    float wave(vec2 u){ float a=.5,s=0.,per=6.; for(int i=0;i<5;i++){ s += a*(1.-abs(vn(u*per+float(i)*9.,per)*2.-1.)); a*=.48; per*=2.; } return s; }
    void main(){ float e = 1./512., w = wave(vUv);
      gl_FragColor = vec4(fbm(vUv,8.,6,3.), fbm(vUv,16.,5,41.), (wave(vUv+vec2(e,0.))-w)*24., (wave(vUv+vec2(0.,e))-w)*24.); }`);
  return rt;
}

/** Round, billowing lumps for V3's painted clouds. */
export function bakePuffs(gl: THREE.WebGLRenderer) {
  const rt = new THREE.WebGLRenderTarget(512, 512, { ...tiled, type: THREE.HalfFloatType, format: THREE.RGBAFormat });
  paint(gl, rt, 0, `
    float lumps(vec2 uv, float per, float seed){ vec2 p=uv*per, i=floor(p), f=p-i; float a=9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y), r=h22(mod(i+g,per)+seed); a=min(a,length(g+.1+.8*r-f)); } return 1.-min(a,1.); }
    void main(){ float v = lumps(vUv,5.,3.)*.50 + lumps(vUv,11.,19.)*.27 + lumps(vUv,23.,37.)*.15 + lumps(vUv,47.,71.)*.08; gl_FragColor = vec4(clamp((v-.30)*2.1,0.,1.),0.,0.,1.); }`);
  return rt;
}

/** Tiling ground pictures drawn from scratch: r brightness, g b slope, a height. */
export function bakeGround(gl: THREE.WebGLRenderer) {
  const S = PHONE ? 512 : 1024, rt = new THREE.WebGLArrayRenderTarget(S, S, LAYERS.length, { ...tiled, anisotropy: Math.min(8, gl.capabilities.getMaxAnisotropy()) });
  for (let k = 0; k < LAYERS.length; k++) paint(gl, rt, k, `
    uniform int layer;
    // Stones: distance to the nearest centre, to the edge between stones, and a number for each stone.
    vec3 stones(vec2 uv, float per){ vec2 p=uv*per, i=floor(p), f=p-i; float a=9., b=9., id=0.;
      for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y), r=h22(mod(i+g,per)+per); float d=length(g+.15+.7*r-f); if(d<a){ b=a; a=d; id=h12(mod(i+g,per)+7.); } else if(d<b) b=d; }
      return vec3(a, b-a, id); }
    // Blades: short strokes lying every way. x height, y shade of that blade.
    vec2 blades(vec2 uv, float per, float len){ vec2 p=uv*per, i=floor(p), f=p-i, best=vec2(0.);
      for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ vec2 g=vec2(x,y), c=mod(i+g,per), r=h22(c+3.), q=h22(c+per+11.); float t=r.x*6.283; vec2 d=vec2(cos(t),sin(t))*len*(.6+q.y), v=f-g-r.yx;
        float k=clamp(dot(v,d)/dot(d,d),0.,1.), w=.13*(1.-k*.8), e=length(v-d*k); float hgt=(1.-smoothstep(w*.4,w,e))*(.35+.65*k)*(.5+.5*q.x); if(hgt>best.x) best=vec2(hgt,q.x); }
      return best; }
    // x height, y brightness round .5
    vec2 make(vec2 u){
      if (layer==0) { vec2 a=blades(u,46.,1.5), b=blades(u+.31,30.,1.7); float h=max(a.x*.8,b.x), s=a.x*.8>b.x?a.y:b.y; return vec2(h, .22+.36*h+.20*s*step(.05,h)+.10*(fbm(u,8.,3,5.)-.5)); }
      // Packed earth: fine soil, soft clods, hairline cracks. No stones here, or they'd turn to boulders when it's drawn larger.
      if (layer==1) { float l=fbm(u,5.,8,2.), g=fbm(u,96.,3,9.), c=abs(fbm(u,20.,4,31.)*2.-1.), k=fbm(u,40.,4,55.); float lump=smoothstep(.52,.72,k);
        return vec2(l*.42+lump*.13+g*.16+c*.10, .30+.34*l+.20*(g-.5)+.07*lump-.10*(1.-smoothstep(0.,.05,c))); }
      if (layer==2) { float w=fbm(u,5.,4,6.), r=.5+.5*sin((u.y*14.+w*2.2)*6.2832), g=fbm(u,128.,2,3.); return vec2(r*.35+w*.35+g*.15, .40+.10*r+.12*(w-.5)+.18*(g-.5)); }
      if (layer==3) { vec3 a=stones(u,46.), b=stones(u+.23,90.); float ha=smoothstep(0.,.32,a.y)*(1.-a.x*.55), hb=smoothstep(0.,.3,b.y)*(1.-b.x*.5)*.55; float top=step(.38,a.z); float h=mix(hb,max(ha,hb),top), s=ha*top>hb?a.z:b.z; return vec2(h, .14+.40*h+.26*(fract(s*17.)-.35)+.10*(fbm(u,64.,3,8.)-.5)); }
      if (layer==4) { float r=0.,a=.5,per=4.; vec2 q=u+.06*vec2(fbm(u,4.,4,1.),fbm(u,4.,4,21.)); for(int i=0;i<6;i++){ r+=a*(1.-abs(vn(q*per+float(i)*5.,per)*2.-1.)); a*=.5; per*=2.; } vec3 c=stones(q,7.); float crack=smoothstep(0.,.07,c.y); return vec2(r*.7*mix(.7,1.,crack)+.25*c.z, .20+.32*r*mix(.45,1.,crack)+.14*(c.z-.5)+.12*(fbm(u,48.,3,4.)-.5)); }
      vec3 a=stones(u,110.), b=stones(u+.5,60.); float h=(1.-smoothstep(.1,.5,a.x))*.5+(1.-smoothstep(.1,.45,b.x))*.35; return vec2(h, .36+.16*h+.22*(a.z-.5)+.12*(fbm(u,6.,5,12.)-.5));
    }
    void main(){ float e=1./${S}.; vec2 a=make(vUv), x=make(vUv+vec2(e,0.)), y=make(vUv+vec2(0.,e));
      float k = layer==4 ? 26. : layer==5 ? 7. : layer==2 ? 14. : layer==3 ? 8. : 12.;
      gl_FragColor = vec4(clamp(a.y,0.,1.), clamp(.5+.5*(x.x-a.x)*k,0.,1.), clamp(.5+.5*(y.x-a.x)*k,0.,1.), clamp(a.x,0.,1.)); }`, { layer: { value: k } });
  return rt;
}
