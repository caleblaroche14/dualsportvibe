import * as THREE from 'three';
import { AIR, LAST } from './glsl';
import { GFX, level } from './settings';

/** Values every V2 shader shares. `world.ts` fills them in. */
export const G = {
  gSkies: { value: new THREE.Vector4() }, gMove: { value: new THREE.Vector2() }, gFlash: { value: 0 }, gWet: { value: 0 }, gWind: { value: 0 },
  gSun: { value: new THREE.Vector3(0, 1, 0) }, gTime: { value: 0 }, gNoise: { value: null as THREE.Texture | null }, gGround: { value: null as THREE.Texture | null },
  gLastColor: { value: null as THREE.Texture | null }, gLastDepth: { value: null as THREE.Texture | null }, gLastVP: { value: new THREE.Matrix4() }, gClip: { value: new THREE.Vector2(0.08, 5600) },
};
type Kind = 'plain' | 'ground' | 'road' | 'leaf' | 'grass' | 'far' | 'building';
interface Code { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }

const live = new Set<THREE.Material>();
const track = (m: THREE.Material) => { live.add(m); m.addEventListener('dispose', () => live.delete(m)); };
/** After the look or a dial changes: have every material built again the next time it's drawn. */
export function retouch() { for (const m of live) { (m.userData.look as (() => void) | undefined)?.(); m.needsUpdate = true; } }

/** Let V2 build on a material. While V1 is on, its shader is exactly what it was without this. */
export function enhance<T extends THREE.MeshStandardMaterial>(m: T, kind: Kind, look?: () => void): T {
  const base = m.onBeforeCompile, id = `${kind}|${base}`;
  m.onBeforeCompile = (s, r) => { base.call(m, s, r); Object.assign(s.uniforms, G); if (GFX.on) patch(s, kind); };
  m.customProgramCacheKey = () => `${id}|${m.userData.key ?? ''}|${GFX.on ? `v2 ${level.ground()}` : 'v1'}`;
  if (look) { m.userData.look = look; look(); }
  track(m);
  return m;
}
/** Swap a hand-written shader between its V1 and V2 versions. */
export function twoLooks(m: THREE.ShaderMaterial, v2: () => Partial<THREE.ShaderMaterial>) {
  const v1 = { vertexShader: m.vertexShader, fragmentShader: m.fragmentShader, defines: m.defines };
  Object.assign(m.uniforms, G);
  m.userData.look = () => Object.assign(m, v1, GFX.on ? v2() : {}); m.userData.look();
  track(m);
  return m;
}
export const WATER_PARTS = AIR + LAST;

/** The plain grain V1 paints on ground and roads, which V2 replaces. Set by terrainMesh, which owns it. */
export const GRAIN = { code: '' };

function patch(s: Code, kind: Kind) {
  const f = (a: string, b: string) => { s.fragmentShader = s.fragmentShader.replace(a, () => b); }, v = (a: string, b: string) => { s.vertexShader = s.vertexShader.replace(a, () => b); };
  const land = kind === 'ground' || kind === 'road', leafy = kind === 'leaf' || kind === 'grass' || kind === 'far', D = level.ground();
  f('#include <common>', `#include <common>\n${AIR}\nvec3 gWp; float gGloss = 0.;${land ? `\nprecision highp sampler2DArray;\nuniform sampler2DArray gGround; varying vec3 vNw; vec3 gBump = vec3(0.); float gRough = .95;` : ''}${kind === 'ground' ? '\nvarying vec4 vKind; varying vec3 vLane;' : ''}`);
  f('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity );\n gWp = cameraPosition - transpose(mat3(viewMatrix))*vViewPosition;');
  // Clouds dim the sun.
  f('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getSunLightInfo( sunLight, directLight );', 'getSunLightInfo( sunLight, directLight ); directLight.color *= gShade(gWp.xz);'));
  // Haze goes on before tone mapping, like light really adds up.
  f('#include <tonemapping_fragment>', 'gl_FragColor.rgb += diffuseColor.rgb*vec3(.5,.6,.9)*gFlash;\n#ifdef USE_FOG\n gl_FragColor.rgb = gHaze(gl_FragColor.rgb, gWp - cameraPosition, fogFar);\n#endif\n#include <tonemapping_fragment>');
  f('#include <fog_fragment>', '');
  // Sun shining through leaves toward the eye.
  if (leafy) f('#include <lights_fragment_end>', `#include <lights_fragment_end>
    #if NUM_SUN_LIGHTS > 0
    { float through = pow(max(dot(-geometryViewDir, directLight.direction), 0.), 3.)*.9 + .10;
      reflectedLight.directDiffuse += ${kind === 'leaf' ? 'step(.334, vMapUv.x)*' : ''}diffuseColor.rgb*vec3(1.05,1.05,.6)*directLight.color*through*RECIPROCAL_PI*${kind === 'far' ? '.5' : '1.'}; }
    #endif`);
  if (kind === 'leaf') v('#include <begin_vertex>', `#include <begin_vertex>
    #ifdef USE_INSTANCING
    { vec2 o = instanceMatrix[3].xz; float up = max(position.y, 0.), g = sin(gTime*.9 + o.x*.07 + o.y*.05)*.6 + sin(gTime*2.1 + o.x*.6)*.4;
      transformed.xz += vec2(1.,.5)*g*up*up*.0011*(1. + 2.6*gWind) / (1. + up*.03);
      transformed += step(.334, uv.x)*.035*vec3(sin(gTime*4.3 + position.x*2.+o.x), sin(gTime*5.1 + position.z*2.3+o.y), cos(gTime*3.7 + position.y*2.)); }
    #endif`);
  // Small copies of a picture lose their thin parts, so leaves are firmed up with distance, or far trees go bare.
  if (kind === 'leaf') f('#include <map_fragment>', `#include <map_fragment>
    { vec2 t = vMapUv*vec2(textureSize(map, 0)); float d = max(dot(dFdx(t),dFdx(t)), dot(dFdy(t),dFdy(t))); if (vMapUv.x > .334) diffuseColor.a *= 1. + clamp(.5*log2(max(d,1.)), 0., 5.)*.30; }`);
  if (kind === 'leaf') v('#include <common>', '#include <common>\nuniform float gTime, gWind;');
  if (kind === 'leaf') f('#include <color_fragment>', `#include <color_fragment>
    if (vMapUv.x < .334) { // bark: long cracks up the trunk, blotches of lichen
      vec2 p = vec2(gWp.x + gWp.z, gWp.y); float n = texture2D(gNoise, p*vec2(.55,.07)).g*.6 + texture2D(gNoise, p*vec2(1.7,.28)).r*.4;
      float pale = smoothstep(.35,.55, diffuseColor.r);
      diffuseColor.rgb *= mix(.30 + 1.35*smoothstep(.28,.70,n), .80 + .3*n, pale);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.035,.03,.028), pale*smoothstep(.60,.68, texture2D(gNoise, p*vec2(.10,.75)).r*.6 + texture2D(gNoise, p*vec2(.35,1.9)).g*.4)); /* birch marks run around the trunk */ diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.24,.27,.17), .5*smoothstep(.56,.70,texture2D(gNoise, p*.13).r));
    }`);
  if (kind === 'far') f('#include <color_fragment>', `#include <color_fragment>
    { vec2 p = gWp.xz + gWp.y*vec2(.71,.43); float n = texture2D(gNoise, p*.045).r*.5 + texture2D(gNoise, p*.19).g*.5;
      diffuseColor.rgb *= .35 + 1.3*smoothstep(.25,.75,n);
      // Ragged outlines instead of clean facets, until they're too small to matter.
      if (dot(normalize(vNormal), normalize(vViewPosition)) < (.62 - n)*2.6*(1. - smoothstep(350., 800., length(vViewPosition)))) discard; }`);
  if (kind === 'grass') {
    // Each clump takes the same lush or dry tint as the ground it stands on, and blades catch the light their own way.
    v('#include <common>', '#include <common>\nuniform sampler2D gNoise; varying vec3 vTint;');
    v('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(position.x*1.5, 1., position.z*1.5));');
    v('#include <begin_vertex>', `#include <begin_vertex>
      { vec2 o = (modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xz; float macro = texture2D(gNoise, o*.0023).r*.55 + texture2D(gNoise, o*.019).r*.45, m = clamp((macro-.5)*3. + .5, 0., 1.), own = texture2D(gNoise, o*.37).g;
        vTint = mix(vec3(.62,.80,.56), vec3(1.16,1.02,.78), m)*(.80 + .4*own);
        transformed.y *= .72 + .62*texture2D(gNoise, o*.05).g; }`);
    f('#include <common>', '#include <common>\nvarying vec3 vTint;');
    f('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vTint; diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3,.6,.1))), diffuseColor.rgb, .82);');
  }
  if (kind === 'far') v('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(position.x, (position.y-.45)*1.4 + .25, position.z));'); // rounded, not faceted
  if (kind === 'building') {
    f('diffuseColor.rgb *= .93', 'gGloss = glass*has;\n        diffuseColor.rgb *= .93');
    f('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, .06, gGloss);');
  }
  if (!land) { // rain darkens things and gives them a sheen
    f('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n diffuseColor.rgb *= 1. - .24*gWet; roughnessFactor *= 1. - ${leafy ? '.30' : '.45'}*gWet;`);
    return;
  }
  // Wet ground: darker, shinier, and standing water in the low spots.
  const soak = (dips: string, sink: string) => `if (gWet > .01) {
      float flat_ = smoothstep(.975,.995, normalize(vNw).y), dip = ${dips}, pool = flat_*smoothstep(.0,.07, dip - (.74 - .22*gWet))*smoothstep(.25,.6,gWet);
      diffuseColor.rgb *= 1. - ${sink}*gWet; gRough = mix(gRough, gRough*.55, gWet);
      // Rings from the drops, close up.
      vec2 c = vWp.xz*5., cell = floor(c); float r1 = fract(sin(dot(cell, vec2(12.9898,78.233)))*43758.5453), age = fract(gTime*1.3 + r1);
      vec2 o = fract(c) - .5 - (vec2(r1, fract(r1*17.))-.5)*.4; float l = length(o), ring = sin((l - age*.45)*60.)*smoothstep(.09,0.,abs(l - age*.45))*(1.-age)*gSkies.w*smoothstep(18.,4.,length(vViewPosition));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*.42, pool); gRough = mix(gRough, .045, pool);
      gBump = mix(gBump*(1. - .35*gWet), vec3(o.x, 0., o.y)/max(l,.01)*ring*.22, pool);
    }`;
  v('#include <common>', `#include <common>\nvarying vec3 vNw;${kind === 'ground' ? '\nattribute vec4 kind; varying vec4 vKind; attribute vec4 lane; varying vec3 vLane;' : ''}`);
  v('#include <begin_vertex>', `#include <begin_vertex>\nvNw = mat3(modelMatrix)*normal;${kind === 'ground' ? ' vKind = kind; vLane = vec3(lane.xy/256., lane.z);' : ''}`);
  f('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(normal + mat3(viewMatrix)*gBump);');
  f('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;');
  const spin = 'mat2(.82,.57,-.57,.82)';
  if (kind === 'road') {
    f(GRAIN.code, `{
      vec2 p = vWp.xz; float big = texture2D(gNoise, p*.013).r, patchy = texture2D(gNoise, p*.06).g;
      diffuseColor.rgb *= .72 + .62*(big*.6 + patchy*.4);
      ${D ? `vec4 t = texture(gGround, vec3(p*1.3, 5.));${D > 1 ? ` t = mix(t, texture(gGround, vec3(${spin}*p*.31, 5.)), .4);` : ''}
      diffuseColor.rgb *= .60 + .95*t.r; ${D > 1 ? 'gBump = vec3(.5-t.g, 0., .5-t.b)*.6;' : ''}` : ''}
      gRough = .80 + .12*patchy;
      ${soak('patchy*.55 + big*.45', '.42')}
    }`);
    return;
  }
  f(GRAIN.code, `{
    vec2 p = vWp.xz; float dist = length(vViewPosition), up = normalize(vNw).y;
    float macro = texture2D(gNoise, p*.0023).r*.55 + texture2D(gNoise, p*.019).r*.45, m = clamp((macro-.5)*3. + .5, 0., 1.);
    vec4 w = vKind; float cliff = smoothstep(.80,.60, up + (texture2D(gNoise, p*.05).g-.5)*.12)*(1. - .7*w.z);
    // A dirt road: s is metres from its middle, wandering a little like real wheel tracks do.
    float half_ = vLane.y, dirtRoad = 0., rut = 0., crown = 0., damp = 0., loose = 0., s = vLane.x;
    if (half_ > .3) {
      float n1 = texture2D(gNoise, p*.045).g, n2 = texture2D(gNoise, p*.31).r;
      s += (texture2D(gNoise, p*.011).r-.5)*1.1;
      dirtRoad = vLane.z*smoothstep(half_+.45, half_-.25, abs(s) + (n1-.5)*1.1 + (n2-.5)*.9)*smoothstep(1., .7, w.x);
      if (half_ > 2.3) s = abs(s) - half_*.44; // room for two: a pair of lines each side
      float wide = smoothstep(1., 1.5, half_), track = mix(0., .74, wide), e = abs(abs(s) - track);
      rut = (1. - smoothstep(.10, .42, e + (n2-.5)*.22));
      crown = (half_ > 2.3 ? 0. : wide)*(1. - smoothstep(.12, .42, abs(s)));
      loose = clamp(1. - rut, 0., 1.)*smoothstep(.40,.62, n1*.6+n2*.4);
      damp = smoothstep(.56,.66, texture2D(gNoise, p*.017+.4).g)*(.35 + .65*rut);
      w = mix(w, vec4(0.,1.,0.,0.), dirtRoad);
      float weeds = dirtRoad*crown*smoothstep(.44,.66, n1*.7+n2*.3)*.62; w.x += weeds; w.y -= weeds; // grass left between the wheels
    }
    ${D ? `// Only the two strongest kinds of ground are looked up. Where they meet, whichever stands taller wins.
    int a = 0, b = 1; float wa = w.x, wb = w.y; if (wb > wa) { a = 1; b = 0; wa = w.y; wb = w.x; }
    if (w.z > wa) { b = a; wb = wa; a = 2; wa = w.z; } else if (w.z > wb) { b = 2; wb = w.z; }
    if (w.w > wa) { b = a; wb = wa; a = 3; wa = w.w; } else if (w.w > wb) { b = 3; wb = w.w; }
    vec2 u = p*.85, q = ${spin}*p*.23; float near = 1. - smoothstep(14., 70., dist);
    vec4 ta = texture(gGround, vec3(q, a)), tb = texture(gGround, vec3(q, b));
    ${D > 1 ? 'ta = mix(ta, texture(gGround, vec3(u, a)), .30 + .45*near); tb = mix(tb, texture(gGround, vec3(u, b)), .30 + .45*near);' : 'ta = mix(ta, texture(gGround, vec3(u, a)), .7*near); tb = mix(tb, texture(gGround, vec3(u, b)), .7*near);'}
    float ha = wa + ta.a*.35, hb = wb + tb.a*.35, k = wb < .02 ? 0. : smoothstep(-.12, .12, hb - ha);
    vec4 t = mix(ta, tb, k);
    float green = (a == 0 ? 1.-k : 0.) + (b == 0 ? k : 0.);` : 'vec4 t = vec4(.45,.5,.5,.5); float green = w.x;'}
    // Earth, not orange paint: brown underneath, pale dust where wheels have packed it.
    { float bare = w.y*(1.-green), dusty = clamp(m*.55 + rut*.45 - loose*.25, 0., 1.);
      vec3 earth = mix(vec3(.235,.180,.125), vec3(.46,.385,.295), dusty);
      diffuseColor.rgb = mix(diffuseColor.rgb, earth*mix(vec3(1.), diffuseColor.rgb/max(dot(diffuseColor.rgb, vec3(.333)), .02), .22), bare*mix(.6,.88,dirtRoad)); }
    // Broad drifts of colour: lush to dry in grass, damp to dusty on bare ground.
    diffuseColor.rgb *= mix(mix(vec3(.80,.80,.82), vec3(1.16,1.10,1.02), m), mix(vec3(.66,.86,.62), vec3(1.28,1.10,.84), m), green);
    ${D ? `diffuseColor.rgb *= mix(1., .28 + 1.6*t.r, .92);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.33))), .35*smoothstep(.6,.9,t.a)*(1.-green)); // bare stones are greyer
    gBump = vec3(.5-t.g, 0., .5-t.b)*${D > 1 ? '1.5' : '.8'};
    float wet = 0.;
    vec2 g1 = dFdx(vWp.zy)*.16, g2 = dFdy(vWp.zy)*.16, g3 = dFdx(vWp.xy)*.16, g4 = dFdy(vWp.xy)*.16;
    if (dirtRoad > .01) {
      // Fine lines dragged along by tyres, a few loose stones off the wheel line, damp hollows.
      float drag = texture2D(gNoise, vec2(s*.55, (p.x+p.y)*.012)).g, bare = dirtRoad*(1.-green);
      diffuseColor.rgb *= 1. + (drag-.5)*.9*rut*bare*near;
      vec4 st = texture(gGround, vec3(p*.55, 3.)); float pebble = smoothstep(.62,.80,st.a)*step(.60, texture2D(gNoise, p*.9).r + loose*.12)*loose*bare*near;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.27,.235,.195)*(.5+st.r), pebble*.6); gBump = mix(gBump, vec3(.5-st.g, 0., .5-st.b)*1.6, pebble);
      diffuseColor.rgb *= 1. - .42*damp*bare; wet = damp*bare;
      gBump *= mix(1., .55, rut*bare);
      // Ruts are pressed in: shade their sides. dh is how the profile slopes, side is which way 'across' points.
      vec3 dx = dFdx(vWp), dz = dFdy(vWp); float ax = dFdx(vLane.x), az = dFdy(vLane.x), det = dx.x*dz.z - dx.z*dz.x;
      if (abs(det) > 1e-9) { vec2 side = clamp(vec2(ax*dz.z - az*dx.z, az*dx.x - ax*dz.x)/det, -1.2, 1.2);
        float w0 = smoothstep(1., 1.5, half_)*.74, d0 = abs(s) - w0, dh = d0*exp(-d0*d0*14.)*2.6*sign(s); gBump.xz -= side*dh*bare*near*.55; }
    }
    if (cliff > .01) { // rock, laid on from the sides so it doesn't smear down steep faces
      vec3 n = abs(normalize(vNw)); float sx = n.x/(n.x+n.z+.001); vec2 x1 = vWp.zy*.16, x2 = vWp.xy*.16;
      vec4 r1 = textureGrad(gGround, vec3(x1, 4.), g1, g2), r2 = textureGrad(gGround, vec3(x2, 4.), g3, g4), r = mix(r2, r1, sx);
      vec3 stone = mix(diffuseColor.rgb, vec3(.34,.31,.28), .6)*(.35 + 1.75*r.r);
      float c = smoothstep(.25,.75, cliff + (r.a-.5)*.5);
      diffuseColor.rgb = mix(diffuseColor.rgb, stone, c); gBump = mix(gBump, vec3((.5-r2.g)*(1.-sx), .5-r.b, (.5-r1.g)*sx)*1.7, c);
    }` : ''}
    gRough = .96 - .10*(1.-green)*(1.-m)${D ? ' - .30*wet' : ''};
    ${soak('texture2D(gNoise, p*.09).r*.6 + texture2D(gNoise, p*.021).g*.4 + rut*.10*dirtRoad - .3*w.x', '(.40 - .18*w.x)')}
  }`);
}
