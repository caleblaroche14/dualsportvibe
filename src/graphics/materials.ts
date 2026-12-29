import * as THREE from 'three';
import { artGround, BANDS, lightsPhysical, SOILS } from './art';
import { AIR, DUG, DUG_LOOK, LAST, SWAY, WIND } from './glsl';
import { GFX, level } from './settings';

/** Values every V2 shader shares. `world.ts` fills them in. */
export const G = {
  gSkies: { value: new THREE.Vector4() }, gMove: { value: new THREE.Vector2() }, gFlash: { value: 0 }, gNight: { value: 0 }, gWet: { value: 0 }, gWind: { value: 0 }, gBreeze: { value: new THREE.Vector4(1, 0, 0.3, 0) }, gWindAt: { value: new THREE.Vector4() }, gArt: { value: 0 }, gNext: { value: 0 }, gPuffs: { value: null as THREE.Texture | null },
  gSun: { value: new THREE.Vector3(0, 1, 0) }, gTime: { value: 0 }, gNoise: { value: null as THREE.Texture | null }, gGround: { value: null as THREE.Texture | null },
  gDig: { value: null as THREE.Texture | null }, gDigMap: { value: null as THREE.Texture | null }, gDigFar: { value: 22 },
  gLastColor: { value: null as THREE.Texture | null }, gLastDepth: { value: null as THREE.Texture | null }, gLastVP: { value: new THREE.Matrix4() }, gClip: { value: new THREE.Vector2(0.08, 5600) },
};
type Kind = 'plain' | 'ground' | 'road' | 'leaf' | 'grass' | 'far' | 'building' | 'tree';
interface Code { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }

const live = new Set<THREE.Material>();
const track = (m: THREE.Material) => { live.add(m); m.addEventListener('dispose', () => live.delete(m)); };
/** After the look or a dial changes: have every material built again the next time it's drawn. */
export function retouch() { for (const m of live) { (m.userData.look as (() => void) | undefined)?.(); m.needsUpdate = true; } }

/** Let V2 build on a material. While V1 is on, its shader is exactly what it was without this. */
export function enhance<T extends THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>(m: T, kind: Kind, look?: () => void): T {
  const base = m.onBeforeCompile, id = `${kind}|${base}`;
  m.onBeforeCompile = (s, r) => { base.call(m, s, r); Object.assign(s.uniforms, G); if (GFX.on) patch(s, kind); };
  m.customProgramCacheKey = () => `${id}|${m.userData.key ?? ''}|${GFX.on ? `${GFX.next ? 'v4' : GFX.art ? 'v3' : 'v2'} ${level.ground()}` : 'v1'}`;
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

/** Leaves and blades break up shadows by themselves, so one look at the shadow map is as good as three's five, and far quicker with this many layers. */
const ONE_TAP = THREE.ShaderChunk.shadowmap_pars_fragment.replace(/shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogel[\s\S]*?\) \* 0\.2;/, 'shadow = texture(shadowMap, shadowCoord.xyz);');
/** V4's leaves and grass: soft light round the crown, sky above and warm ground below, and sun shining through toward the eye. */
const SOFT = (leaf: string, through: string) => `#include <lights_fragment_end>
  { vec3 dim_ = gGloam(); float up_ = dot(normal, normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz))*.5 + .5, o_ = gOver();
    vec3 sky_ = mix(vec3(.86,.95,1.02), vec3(.92,1.,1.10)*(1.-.5*gSkies.y), o_), dirt_ = mix(vec3(.46,.40,.20), vec3(.36,.36,.32)*(1.-.5*gSkies.y), o_); dirt_ = mix(vec3(.50,.45,.38), dirt_, ${leaf});
    reflectedLight.indirectDiffuse += diffuseColor.rgb*dim_*mix(dirt_, sky_, up_)*(.62 + .38*${leaf});
    #if NUM_SUN_LIGHTS > 0
      float back_ = max(dot(-geometryViewDir, directLight.direction), 0.); reflectedLight.directDiffuse += ${leaf}*diffuseColor.rgb*vec3(1.15,1.08,.45)*directLight.color*RECIPROCAL_PI*(${through});
    #endif
  }`;
function patch(s: Code, kind: Kind) {
  const f = (a: string, b: string) => { s.fragmentShader = s.fragmentShader.replace(a, () => b); }, v = (a: string, b: string) => { s.vertexShader = s.vertexShader.replace(a, () => b); };
  const land = kind === 'ground' || kind === 'road', leafy = kind === 'leaf' || kind === 'grass' || kind === 'far', D = level.ground(), art = GFX.art, next = GFX.next, soft = kind === 'tree' || (next && kind === 'grass');
  if (kind === 'road') s.fragmentShader = `#define FULL_ROADS\n${s.fragmentShader}`;
  f('#include <common>', `#include <common>\n${AIR}\n${SOILS}${BANDS}\nvec3 gWp; float gGloss = 0.;${land ? `\nprecision highp sampler2DArray;\nuniform sampler2DArray gGround; varying vec3 vNw; vec3 gBump = vec3(0.); float gRough = .95;` : ''}${kind === 'ground' ? `\nvarying vec4 vKind; varying vec4 vLane;${DUG}${DUG_LOOK}` : ''}`);
  f('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity );\n gWp = cameraPosition - transpose(mat3(viewMatrix))*vViewPosition;');
  if (art) {
    f('#include <lights_physical_pars_fragment>', lightsPhysical());
    // Shade is lifted and cool; edges facing away from the eye catch a thin line of sky.
    f('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.indirectDiffuse *= vec3(.98,1.04,1.30)*1.22;
      { vec3 upV = normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); float rim = pow(1. - max(dot(normal, geometryViewDir), 0.), 3.)*smoothstep(-.2,.7,dot(normal, upV)); reflectedLight.indirectDiffuse += diffuseColor.rgb*gGloam()*vec3(.75,.95,1.25)*rim*${kind === 'plain' ? '.55' : land ? '0.' : '.22'}*(1.-.6*gOver()); }`);
  }
  // Clouds dim the sun.
  f('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getSunLightInfo( sunLight, directLight );', `getSunLightInfo( sunLight, directLight ); directLight.color *= gShade(gWp.xz)${kind === 'ground' ? '*gDugSun' : ''};`));
  // Haze goes on before tone mapping, like light really adds up.
  f('#include <tonemapping_fragment>', 'gl_FragColor.rgb += diffuseColor.rgb*vec3(.5,.6,.9)*gFlash;\n#ifdef USE_FOG\n gl_FragColor.rgb = gHaze(gl_FragColor.rgb, gWp - cameraPosition, fogFar);\n#endif\n#include <tonemapping_fragment>');
  f('#include <fog_fragment>', '');
  if (soft) f('#include <shadowmap_pars_fragment>', ONE_TAP);
  if (soft) f('#include <lights_fragment_end>', SOFT(kind === 'tree' ? 'gLeaf' : '1.', kind === 'tree' ? '.10 + .75*back_*back_*back_' : '.12 + .60*back_*back_*back_'));
  if (kind === 'tree') { v('#include <common>', `#include <common>\nuniform float gTime, gWind;${WIND}`); f('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 1. - .24*gWet;'); return; }
  if (next && !soft) f('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= vec3(1.30,1.30,1.36);'); // shade you can see into
  if (next && kind === 'plain') f('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = gRich(diffuseColor.rgb, 1.10);');
  // Sun shining through leaves toward the eye.
  if (leafy && !soft) f('#include <lights_fragment_end>', `#include <lights_fragment_end>
    #if NUM_SUN_LIGHTS > 0
    { float through = pow(max(dot(-geometryViewDir, directLight.direction), 0.), 3.)*.9 + .10;
      reflectedLight.directDiffuse += ${kind === 'leaf' ? 'step(.334, vMapUv.x)*' : ''}diffuseColor.rgb*vec3(1.05,1.05,.6)*directLight.color*through*RECIPROCAL_PI*${kind === 'far' ? '.5' : '1.'}; }
    #endif`);
  if (kind === 'leaf') v('#include <begin_vertex>', `#include <begin_vertex>
    #ifdef USE_INSTANCING
    transformed += gSway(position, step(.334, uv.x), .6);
    #endif`);
  // Small copies of a picture lose their thin parts, so leaves are firmed up with distance, or far trees go bare.
  if (kind === 'leaf') f('#include <map_fragment>', `#include <map_fragment>
    { vec2 t = vMapUv*vec2(textureSize(map, 0)); float d = max(dot(dFdx(t),dFdx(t)), dot(dFdy(t),dFdy(t))); if (vMapUv.x > .334) diffuseColor.a *= 1. + clamp(.5*log2(max(d,1.)), 0., 5.)*.30; }`);
  if (kind === 'leaf') v('#include <common>', `#include <common>\nuniform float gTime, gWind;\n#ifdef USE_INSTANCING\n${WIND}${SWAY}\n#endif`);
  if (art && leafy && kind !== 'grass') f('#include <color_fragment>', `#include <color_fragment>
    ${kind === 'leaf' ? 'if (vMapUv.x > .334)' : ''} { // crowns run from cool, deep undersides to warm tops
      float t = dot(normalize(vNormal), normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz)); diffuseColor.rgb = gRich(diffuseColor.rgb, 1.32)*mix(vec3(.50,.74,.86), vec3(1.38,1.26,.82), smoothstep(-.45,.85,t)); }`);
  if (art && kind === 'plain') f('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = gRich(diffuseColor.rgb, 1.18);');
  if (art && kind === 'building') f('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = gRich(diffuseColor.rgb, 1.30)*1.08;');
  if (kind === 'leaf' && art) f('#include <color_fragment>', `#include <color_fragment>
    if (vMapUv.x < .334) { vec2 p = vec2(gWp.x + gWp.z, gWp.y); float n = texture2D(gNoise, p*vec2(.42,.06)).g, pale = smoothstep(.35,.55, diffuseColor.r);
      diffuseColor.rgb = gRich(diffuseColor.rgb, 1.25)*mix(.62 + .55*smoothstep(.46,.54,n), 1., pale); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.06,.055,.07), pale*smoothstep(.62,.64, texture2D(gNoise, p*vec2(.10,.75)).r*.6 + texture2D(gNoise, p*vec2(.35,1.9)).g*.4)); }`);
  if (kind === 'leaf' && !art) f('#include <color_fragment>', `#include <color_fragment>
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
    v('#include <common>', `#include <common>\nuniform sampler2D gNoise; varying vec3 vTint;${WIND}`);
    v('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(position.x*1.5, 1., position.z*1.5));');
    v('#include <begin_vertex>', `#include <begin_vertex>
      { vec2 o = (modelMatrix*vec4(instanceMatrix[3].xyz,1.)).xz; float macro = texture2D(gNoise, o*.0023).r*.55 + texture2D(gNoise, o*.019).r*.45, m = clamp((macro-.5)*3. + .5, 0., 1.), own = texture2D(gNoise, o*.37).g;
        vTint = mix(vec3(.62,.80,.56), vec3(1.16,1.02,.78), m)*(.80 + .4*own);
        transformed.y *= .72 + .62*texture2D(gNoise, o*.05).g; }`);
    f('#include <common>', '#include <common>\nvarying vec3 vTint;');
    f('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vTint; diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3,.6,.1))), diffuseColor.rgb, .82);');
    if (art || next) { // gusts roll over the grass as bands of light
      v('transformed.y *= .72', '{ vTint *= mix(vec3(.90,.96,.92), vec3(1.36,1.30,1.02), smoothstep(.45,.95,gGust(o))*min(1., .35 + gBreeze.z)*clamp(position.y*2.4,0.,1.)); }\n        transformed.y *= .72'); 
      f('#include <color_fragment>', `#include <color_fragment>\n diffuseColor.rgb = ${art ? 'gRich(diffuseColor.rgb, 1.42)*vec3(1.04,1.12,.92)' : 'gRich(diffuseColor.rgb, 1.15)*vec3(1.12,1.08,.86)'};`);
    }
  }
  if (kind === 'far') v('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(position.x, (position.y-.45)*1.4 + .25, position.z));'); // rounded, not faceted
  if (kind === 'building') {
    f('diffuseColor.rgb *= .93', 'gGloss = glass*has;\n        diffuseColor.rgb *= .93');
    f('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, .06, gGloss);');
    // After dark, somebody's home in some of the rooms.
    f('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec3 room = floor(gWp*vec3(.31,.36,.31)); float home = fract(sin(dot(room, vec3(12.99,78.23,37.72)))*43758.5453); totalEmissiveRadiance += gGloss*step(.62, home)*mix(vec3(1.,.62,.26), vec3(1.,.80,.52), fract(home*17.))*smoothstep(.35,.8,gNight)*.9; }`);
  }
  if (!land) { // rain darkens things and gives them a sheen
    f('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n diffuseColor.rgb *= 1. - .24*gWet; roughnessFactor *= 1. - ${leafy ? '.30' : '.45'}*gWet;`);
    return;
  }
  // Wet ground: darker, shinier, and standing water in the low spots.
  const soak = (dips: string, sink: string) => `if (gWet > .01) {
      float flat_ = smoothstep(.975,.995, normalize(vNw).y), dip = ${dips}${kind === 'ground' ? ' + gDugDip*.5 - max(gDugHigh,0.)*4.' : ''}, pool = flat_*smoothstep(.0,.07, dip - (.74 - .22*gWet))*smoothstep(.25,.6,gWet);
      diffuseColor.rgb *= 1. - ${sink}*gWet; gRough = mix(gRough, gRough*.55, gWet);
      // Rings from the drops, close up.
      vec2 c = vWp.xz*5., cell = floor(c); float r1 = fract(sin(dot(cell, vec2(12.9898,78.233)))*43758.5453), age = fract(gTime*1.3 + r1);
      vec2 o = fract(c) - .5 - (vec2(r1, fract(r1*17.))-.5)*.4; float l = length(o), ring = sin((l - age*.45)*60.)*smoothstep(.09,0.,abs(l - age*.45))*(1.-age)*gSkies.w*smoothstep(18.,4.,length(vViewPosition));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*.42, pool); gRough = mix(gRough, .045, pool);
      gBump = mix(gBump*(1. - .35*gWet), vec3(o.x, 0., o.y)/max(l,.01)*ring*.22, pool);
    }`;
  v('#include <common>', `#include <common>\nvarying vec3 vNw;${kind === 'ground' ? '\nattribute vec4 kind; varying vec4 vKind; attribute vec4 lane; varying vec4 vLane;' : ''}${kind === 'ground' ? DUG : ''}`);
  v('#include <begin_vertex>', `#include <begin_vertex>\nvNw = mat3(modelMatrix)*normal;${kind === 'ground' ? ` vKind = kind; vLane = vec4(lane.xy/256., lane.z, lane.w/256.);
    #ifdef DUG
      { vec2 at_ = (modelMatrix*vec4(position,1.)).xz; int l_ = gDugLayer(at_); if (l_ >= 0) transformed.y += gDugIn(at_, l_).x*gDugShape(at_); }
    #endif` : ''}`);
  f('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(normal + mat3(viewMatrix)*gBump);');
  f('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;');
  const spin = 'mat2(.82,.57,-.57,.82)';
  if (kind === 'road') {
    f(GRAIN.code, `{
      vec2 p = vWp.xz; float big = texture2D(gNoise, p*.013).r, patchy = texture2D(gNoise, p*.06).g, fine = texture2D(gNoise, p*.42).r, dist = length(vViewPosition), close = 1. - smoothstep(35., 120., dist);
      float s = vRoad.x, l = vRoad.y, h = vRoad.z, a = abs(s), tone = vStyle.x, wear = vStyle.y, kindOf = vStyle.z, soil = vStyle.w;
      // Roads get resurfaced a stretch at a time, so the shade changes along the way, with a seam across.
      float len = 130. + 260.*kindOf, part = floor(l/len), in_ = l - part*len, r = h21(vec2(part, floor(kindOf*977.))), r2 = h21(vec2(part + 7.3, floor(tone*811.)));
      tone = clamp(tone + (r-.5)*.62, 0., 1.); wear = clamp(wear + (r2-.5)*.45 - (1.-tone)*.18, 0., 1.);
      vec3 stone = mix(vec3(1.), gSoil(soil, true)*2.6, .42); // the local stone tints old pavement
      vec3 c = mix(vec3(.034,.036,.041), vec3(.235,.230,.222)*stone, smoothstep(0.,1.,tone));
      c *= .84 + .34*(big*.6 + patchy*.4);
      ${D ? `vec4 t = texture(gGround, vec3(p*1.3, 5.));${D > 1 ? ` t = mix(t, texture(gGround, vec3(${spin}*p*.31, 5.)), .4);` : ''}
      c *= ${art ? '.92 + .16*smoothstep(.35,.55,t.r)' : '.60 + .95*t.r'}; ${D > 1 ? `gBump = vec3(.5-t.g, 0., .5-t.b)*(${art ? '.15' : '.45 + .5*tone'});` : ''}` : ''}
      // Tyres polish two paths a lane and drip oil between them.
      float lane = h > 2.2 ? abs(a - h*.5) : a, path = 1. - smoothstep(.18,.50, abs(lane - .72) + (patchy-.5)*.2); c *= 1. + path*mix(.16,-.13,tone) - .13*(1. - smoothstep(.0,.42,lane + (big-.5)*.3))*tone;
      // Patches: squares cut out and filled with newer tar.
      vec2 cell = vec2(floor((s+h)/1.55), floor(l/6.5)), at = vec2(fract((s+h)/1.55)*1.55, fract(l/6.5)*6.5); float pick = h21(cell + floor(kindOf*97.)), on = step(1. - .20*wear*wear - .02, pick)*step(cell.x*1.55+1.4, 2.*h);
      vec2 size = vec2(1.45, 1.6 + 4.4*fract(pick*57.)); float inside = on*step(at.x, size.x)*step(at.y, size.y); vec2 e2 = min(at, size - at); c = mix(c, vec3(.045,.047,.052)*(1. + 1.4*tone*fract(pick*91.)), inside*.85); c *= 1. - .55*inside*(1.-smoothstep(.02,.07,min(e2.x,e2.y)))*close;
      // Cracks, many sealed with black tar.
      float web = abs(texture2D(gNoise, p*.083).r - .5), hair = abs(texture2D(gNoise, p*.27+.3).g - .5), sealed = smoothstep(.35,.6,r2);
      float crack = (1.-smoothstep(.0,.0045+.004*sealed,web))*smoothstep(.15,.55,wear) + .8*(1.-smoothstep(0.,.007,hair))*smoothstep(.45,.9,wear)*smoothstep(.45,.62,patchy);
      float gap = 7. + 9.*fract(kindOf*13.), cross_ = abs(fract(l/gap + (texture2D(gNoise, vec2(p.x+p.y, floor(l/gap))*.03).r-.5)*.09) - .5)*gap; crack = max(crack, (1.-smoothstep(.015,.045,cross_))*smoothstep(.25,.6,wear)*step(.35, h21(vec2(floor(l/gap+.5), 3.))));
      crack = max(crack, (1.-smoothstep(.02,.06,in_))*.9); crack *= close; c = mix(c, vec3(.022,.022,.025), crack*.85); 
      // Broken edges, with grit and soil washed over them.
      float rim = h - a + (fine-.5)*.55*wear + (patchy-.5)*.7*wear; float dirt = (1.-smoothstep(.0,.10+.35*wear,rim))*(.35+.65*wear) + smoothstep(.60,.72,patchy*.7+fine*.3)*smoothstep(1.3,.2,rim)*.5*wear;
      c = mix(c, gSoil(soil, true)*(.60+.45*fine), clamp(dirt,0.,1.)*.85);
      // Paint: what kind depends on the road, how much is left on its age.
      { float aa = fwidth(s) + .004, kind_ = vRoad.w, left = smoothstep(wear*.62, wear*.62+.16, fine*.55 + patchy*.45 + .12) * (1.-crack*.8)*(1.-inside*.9), dash = step(.62, fract(l/12.)), solid = 0., w0 = .055;
        if (kind_ > .5 && kind_ < 2.5) { float two = 1.-smoothstep(w0, w0+aa, abs(a-.115)), one = 1.-smoothstep(w0+.01, w0+.01+aa, a); solid = kindOf < .34 ? one*dash : kindOf < .74 ? two : mix(two*step(0.,s), 0., 0.) + two*step(s,0.)*dash; if (kindOf > .93) solid = 0.; }
        float edge = kind_ > 1.5 || (kind_ > .5 && fract(kindOf*31.) > .45) ? 1.-smoothstep(.05, .05+aa, abs(a - h + .28)) : 0.;
        c = mix(c, YELLOW == 1 ? vec3(.74,.44,.035) : vec3(.74), solid*left*.92); c = mix(c, vec3(.74,.74,.71), edge*left*.88); }
      diffuseColor.rgb = c; gRough = .80 + .12*patchy - .22*crack*sealed;
      ${soak('patchy*.55 + big*.45 + path*.05*tone', '.42')}
    }`);
    return;
  }
  // Dug ground: where a tile is drawn instead, this isn't. A pixel is kept all round, so no gap can open along the edge.
  f(GRAIN.code, `
    #ifdef CUT
      { vec2 e = fwidth(gWp.xz) + .001; if (distance(gWp.xz, cameraPosition.xz) < gDigFar && gDugLayer(gWp.xz) >= 0 && gDugLayer(gWp.xz + e) >= 0 && gDugLayer(gWp.xz - e) >= 0 && gDugLayer(gWp.xz + vec2(e.x,-e.y)) >= 0 && gDugLayer(gWp.xz + vec2(-e.x,e.y)) >= 0) discard; }
    #endif
    gDigLook(vWp.xz, length(vViewPosition));
    ${GRAIN.code}`);
  const turned = `if (gDugFresh > .004 || gDugHigh != 0.) { float f_ = gDugFresh, lump_ = texture2D(gNoise, p*2.1).r*.6 + texture2D(gNoise, p*6.3).g*.4;
      diffuseColor.rgb *= mix(vec3(1.), mix(vec3(.50,.45,.42), vec3(.86,.82,.78), smoothstep(.40,.62,lump_)), f_*.85*(1. - .6*mud)); // damp from underneath, drying on top
      diffuseColor.rgb *= 1. - clamp(gDugDip, 0., .45)*.75; diffuseColor.rgb *= 1. + clamp(gDugHigh*3., 0., .16)*(1.-gWet); diffuseColor.rgb *= 1. - .22*gDugTread;
      vec2 g_ = vec2(texture2D(gNoise, (p+vec2(.02,0.))*2.1).r - texture2D(gNoise, (p-vec2(.02,0.))*2.1).r, texture2D(gNoise, (p+vec2(0.,.02))*2.1).r - texture2D(gNoise, (p-vec2(0.,.02))*2.1).r);
      gBump = gBump*(1. + .5*f_) - vec3(g_.x,0.,g_.y)*3.2*f_*(1. - smoothstep(10.,40.,dist)) + gDugTilt; }`;
  if (art) { f(GRAIN.code, artGround(D).replace('vec4 w = vKind;', 'vec4 w = vKind; w = mix(w, vec4(0., w.x + w.y, w.zw), gDugFresh);').replace('SOAK', () => `${turned}\n    SOAK`).replace('SOAK', () => soak('texture2D(gNoise, p*.09).r*.6 + texture2D(gNoise, p*.021).g*.4 + rut*.10*road + .16*mud - .3*w.x', '(.34 - .16*w.x)'))); return; }
  f(GRAIN.code, `{
    vec2 p = vWp.xz; float dist = length(vViewPosition), up = normalize(vNw).y;
    float macro = texture2D(gNoise, p*.0023).r*.55 + texture2D(gNoise, p*.019).r*.45, m = clamp((macro-.5)*3. + .5, 0., 1.);
    vec4 w = vKind; w = mix(w, vec4(0., w.x + w.y, w.zw), gDugFresh); float cliff = smoothstep(.80,.60, up + (texture2D(gNoise, p*.05).g-.5)*.12)*(1. - .7*w.z);
    // A dirt road: s is metres from its middle, wandering a little like real wheel tracks do.
    float half_ = vLane.y, dirtRoad = 0., rut = 0., crown = 0., damp = 0., loose = 0., s = vLane.x, stony = 0., soil = clamp(max(abs(vLane.z),1.) - 1. + (texture2D(gNoise, p*.0011+.3).g-.5)*.35, 0., 1.);
    if (abs(vLane.z) < .5) soil = clamp(.05 + texture2D(gNoise, p*.0011+.3).g*.7, 0., 1.);
    ${next ? 'float fray = (texture2D(gNoise, p*1.3).g - .5)*.9 + (texture2D(gNoise, p*4.1).r - .5)*.7; w = max(w + vec4(fray, -fray, -fray*.6, fray*.6)*4.*w*(1.-w), 0.); w /= max(dot(w, vec4(1.)), .001);' : ''} // borders fray
    { float worn = smoothstep(.62,.72, texture2D(gNoise, p*.031+.6).g*.7 + texture2D(gNoise, p*.23).r*.3)*w.x*(1.-vKind.y)*.75; w.x -= worn; w.y += worn; } // bare patches in the grass
    if (half_ > .3) {
      float n1 = texture2D(gNoise, p*.045).g, n2 = texture2D(gNoise, p*.31).r;
      s += (texture2D(gNoise, p*.011).r-.5)*1.1;
      dirtRoad = min(abs(vLane.z),1.)*${next ? 'smoothstep(half_+.65, half_-.45, abs(s) + (n1-.5)*1.4 + (n2-.5)*1.1 + fray*.8)' : 'smoothstep(half_+.45, half_-.25, abs(s) + (n1-.5)*1.1 + (n2-.5)*.9)'}*smoothstep(1., .7, w.x);
      if (half_ > 2.3) s = abs(s) - half_*.44; // room for two: a pair of lines each side
      float wide = smoothstep(1., 1.5, half_), track = mix(0., .74, wide), e = abs(abs(s) - track);
      rut = (1. - smoothstep(.10, .42, e + (n2-.5)*.22));
      crown = (half_ > 2.3 ? 0. : wide)*(1. - smoothstep(.12, .42, abs(s)));
      loose = clamp(1. - rut, 0., 1.)*smoothstep(.40,.62, n1*.6+n2*.4);
      damp = smoothstep(.56,.66, texture2D(gNoise, p*.017+.4).g)*(.35 + .65*rut);
      stony = step(vLane.z, 0.)*dirtRoad; w = mix(w, stony > 0. ? vec4(0., .22+.5*rut, 0., .78-.5*rut) : vec4(0.,1.,0.,0.), dirtRoad);
      float weeds = dirtRoad*crown*${next ? 'smoothstep(.40,.78, n1*.6+n2*.4 + fray*.45)*.8' : 'smoothstep(.44,.66, n1*.7+n2*.3)'}*(.15 + 1.1*smoothstep(.38,.62, texture2D(gNoise, p*.0057).r))*(1.-.6*step(.01,stony)); w.x += weeds; w.y -= weeds; // grass left between the wheels
    }
    ${D ? `// Only the two strongest kinds of ground are looked up. Where they meet, whichever stands taller wins.
    int a = 0, b = 1; float wa = w.x, wb = w.y; if (wb > wa) { a = 1; b = 0; wa = w.y; wb = w.x; }
    if (w.z > wa) { b = a; wb = wa; a = 2; wa = w.z; } else if (w.z > wb) { b = 2; wb = w.z; }
    if (w.w > wa) { b = a; wb = wa; a = 3; wa = w.w; } else if (w.w > wb) { b = 3; wb = w.w; }
    vec2 u = p*.85, q = ${spin}*p*.23; float near = 1. - smoothstep(14., 70., dist);
    vec4 ta = texture(gGround, vec3(q, a)), tb = texture(gGround, vec3(q, b));
    ${D > 1 ? 'ta = mix(ta, texture(gGround, vec3(u, a)), .30 + .45*near); tb = mix(tb, texture(gGround, vec3(u, b)), .30 + .45*near);' : 'ta = mix(ta, texture(gGround, vec3(u, a)), .7*near); tb = mix(tb, texture(gGround, vec3(u, b)), .7*near);'}
    float ha = wa + ta.a*.35, hb = wb + tb.a*.35, k = wb < .02 ? 0. : smoothstep(${next ? '-.30, .30' : '-.12, .12'}, hb - ha)${next ? '*smoothstep(.02, .12, wb)' : ''};
    vec4 t = mix(ta, tb, k);
    float green = (a == 0 ? 1.-k : 0.) + (b == 0 ? k : 0.);` : 'vec4 t = vec4(.45,.5,.5,.5); float green = w.x;'}
    // Earth, not orange paint: brown underneath, pale dust where wheels have packed it.
    { float bare = w.y*(1.-green), dusty = clamp(m*.55 + rut*.45 - loose*.25, 0., 1.);
      vec3 earth = mix(gSoil(soil,false), gSoil(soil,true), dusty); if (stony > 0.) earth = mix(earth, gSoil(mix(soil,1.,.6), true), .6);
      diffuseColor.rgb = mix(diffuseColor.rgb, earth*mix(vec3(1.), diffuseColor.rgb/max(dot(diffuseColor.rgb, vec3(.333)), .02), .22), bare*mix(.6,.88,dirtRoad));
      if (stony > .01) diffuseColor.rgb = mix(diffuseColor.rgb, gSoil(mix(soil,1.,.55), true)*(.82+.3*rut), stony*.7*w.w); }
    ${next ? 'diffuseColor.rgb = mix(gRich(diffuseColor.rgb, 1.25)*vec3(1.20,1.06,.86), gRich(diffuseColor.rgb, 1.15)*vec3(.92,1.06,.88), green);' : ''}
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
    ${next ? '{ float l_ = dot(diffuseColor.rgb, vec3(.3,.59,.11)), cap_ = mix(.26, .135, green*(1.-cliff)); diffuseColor.rgb *= cap_*(1.-exp(-l_/cap_))/max(l_,.001); } // sunlit fields keep their colour instead of washing out' : ''}
    gRough = .96 - .10*(1.-green)*(1.-m)${D ? ' - .30*wet' : ''};
    // Mud: dark, lumpy, churned into ruts, and glistening once it's rained on. Ragged where it meets firm ground.
    float mud = 0.;
    if (vLane.w > .02) {
      float r1 = texture2D(gNoise, p*.23).r, r2 = texture2D(gNoise, p*.9).g; mud = smoothstep(.10,.46, vLane.w*1.35 + (r1-.5)*.55 + (r2-.5)*.25)*min(1., vLane.w*2.6 + .35);
      float lump = texture2D(gNoise, p*1.7).r*.55 + texture2D(gNoise, p*4.3).g*.45, slop = .45 + .55*gWet;
      vec3 muck = mix(vec3(.115,.074,.043), vec3(.058,.036,.021), clamp(slop*.7 + (.5-lump)*.9, 0., 1.))*(.75 + .55*lump);
      diffuseColor.rgb = mix(diffuseColor.rgb, muck, mud*(.72 + .24*slop));
      vec2 e = vec2(.05,0.); vec2 d = vec2(texture2D(gNoise, (p+e.xy)*1.7).r - texture2D(gNoise, (p-e.xy)*1.7).r, texture2D(gNoise, (p+e.yx)*1.7).r - texture2D(gNoise, (p-e.yx)*1.7).r);
      gBump = mix(gBump, gBump*.8 - vec3(d.x,0.,d.y)*2.6*(1. - smoothstep(18.,60.,dist)), mud);
      gRough = mix(gRough, mix(.72, .30 + .25*lump, slop), mud);
    }
    ${turned}
    ${soak('texture2D(gNoise, p*.09).r*.6 + texture2D(gNoise, p*.021).g*.4 + rut*.10*dirtRoad + .16*mud - .3*w.x', '(.40 - .18*w.x)')}
  }`);
}
