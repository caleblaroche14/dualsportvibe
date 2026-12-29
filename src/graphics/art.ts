import * as THREE from 'three';

/** Graphics V3's own shader pieces: soft bands of light, clean colour and a painted sky. V2's machinery does the rest. */

/** Light falls off in two soft steps instead of a smooth ramp, and shade leans blue-violet. */
export const BANDS = `
  float gBand(float x){ return smoothstep(.0,.20,x)*.66 + smoothstep(.40,.60,x)*.34; }
  vec3 gRich(vec3 c, float k){ float l = dot(c, vec3(.3,.59,.11)); return max(mix(vec3(l), c, k), 0.); }`;
export const lightsPhysical = () => THREE.ShaderChunk.lights_physical_pars_fragment.replace('vec3 irradiance = dotNL * directLight.color;', 'vec3 irradiance = gBand(dotNL) * directLight.color;');

/** Uses gNoise and gPuffs. Everything is looked up at full sharpness, so the seam behind the viewer never shows. */
export const PAINTED_SKY = `
  uniform sampler2D gPuffs; uniform float gNext;
  vec3 gArtAir(vec3 v){
    float y = max(v.y, 0.), s = max(dot(v, gSun), 0.);
    vec3 c = mix(vec3(.60,.83,.93), vec3(.17,.50,.90), smoothstep(.0,.34,y)); c = mix(c, vec3(.045,.22,.66), smoothstep(.22,.95,y));
    c = mix(c, vec3(.90,.93,.88), exp(-y*13.)*.75); if (gNext > .5) c = mix(vec3(dot(c, vec3(.3,.59,.11))), c, .76)*mix(vec3(.80,.86,.96), vec3(1.), smoothstep(0.,.35,y));
    c += vec3(1.,.72,.38)*(pow(s,4.)*.16 + pow(s,24.)*.28)*(1.-.4*y);
    vec3 dull = mix(vec3(.64,.72,.79), vec3(.36,.46,.60), smoothstep(0.,.5,y))*(1. - .66*gSkies.y);
    return mix(c, dull, max(gOver(), gSkies.z*.9)) + vec3(.55,.62,.85)*gFlash*(1.-.5*y);
  }
  // A heap of cloud: x how solid, y how much sun it catches.
  vec2 gBank(float az, float y, float n, float seed, float low, float high){
    float shape = textureLod(gNoise, vec2(az*n + seed + gMove.x*.12, seed*.7), 0.).r, big = textureLod(gNoise, vec2(az*2. + seed*.31 + gMove.x*.05, .3 + seed), 0.).r;
    float top = low + high*smoothstep(.40,.72,shape)*smoothstep(.36,.60,big + gSkies.x*.25);
    vec2 uv = vec2(az*n*2., y*n*.32) + seed + vec2(gMove.x*.24, 0.);
    float p = textureLod(gPuffs, uv, 0.).r*.62 + textureLod(gPuffs, uv*2. + .3, 0.).r*.26 + textureLod(gPuffs, uv*5. + .7, 0.).r*.12;
    float d = (top - y)/max(high*.42,.001) + (p-.5)*2.1;
    vec2 L = vec2(sign(gSun.x*.0 + 1.)*.035, .055);
    float q = textureLod(gPuffs, uv + L, 0.).r*.62 + textureLod(gPuffs, uv*2. + .3 + L*2., 0.).r*.26 + textureLod(gPuffs, uv*5. + .7 + L*3., 0.).r*.12;
    return vec2(smoothstep(.0, mix(.10,.42,gNext), d)*step(low + .012, top), clamp(.46 + (p-q)*3.6 + (y/max(top,.02) - .45)*.55, 0., 1.));
  }
  vec3 gArtSky(vec3 v){
    vec3 c = gArtAir(v); float y = max(v.y, 0.), s = max(dot(v, gSun), 0.), az = atan(v.z, v.x)/6.2831853, sunAz = atan(gSun.z, gSun.x)/6.2831853;
    float toSun = .5 + .5*cos((az - sunAz)*6.2831853);
    vec3 lit = mix(vec3(1.02,1.02,1.03), vec3(1.25,1.12,.93), toSun*.7), dim = mix(vec3(.50,.62,.84), vec3(.60,.62,.80), toSun);
    // High, combed-out streaks.
    vec2 hi = v.xz/(y+.35); float streak = smoothstep(.54,.70, textureLod(gNoise, hi*vec2(.05,.22) + gTime*.0003, 0.).g)*smoothstep(.16,.5,y)*.5; c = mix(c, vec3(.96,.98,1.02), streak);
    // Drifting heaps overhead.
    vec2 lo = v.xz/(y+.16)*.36 + gMove*.5; float cover = textureLod(gNoise, lo*.42, 0.).r, p = textureLod(gPuffs, lo, 0.).r*.65 + textureLod(gPuffs, lo*2.7+.4, 0.).r*.35, k = (cover - .56 + gSkies.x*.22)*5.5 + (p-.5)*1.7;
    vec2 o = normalize(gSun.xz)*.03; float k2 = textureLod(gPuffs, lo + o, 0.).r*.65 + textureLod(gPuffs, lo*2.7+.4 + o*2., 0.).r*.35;
    float a = smoothstep(.0, mix(.16,.85,gNext), k)*smoothstep(.20,.42,y); c = mix(c, mix(dim*1.06, lit, smoothstep(.25-.15*gNext,.75+.2*gNext, .62 + (p-k2)*3.2 - max(k-.5,0.)*.35)), a*.96);
    // Two rows of tall cloud standing on the horizon, the further one paler.
    vec2 b = gBank(az, y, 3., .21, .02, .30); c = mix(c, mix(gArtAir(vec3(v.x,.05,v.z)), mix(dim, lit, smoothstep(.30-.18*gNext,.66+.22*gNext,b.y)), .74), b.x*smoothstep(.0,.05,y));
    b = gBank(az, y, 4., .63, .0, .17); c = mix(c, mix(dim, lit, smoothstep(.32-.20*gNext,.64+.24*gNext,b.y)), b.x*smoothstep(-.005,.07,y)*.97);
    return mix(c, gArtAir(vec3(v.x, 0., v.z))*(1. + .25*y), smoothstep(0.,.8,gSkies.z)*(1. - .35*smoothstep(.2,1.,y)));
  }`;

/** What kind of earth or stone, from 0 to 1: loam, brown, sand, red clay, shale. Shared by V2 and V3. */
export const SOILS = `
  vec3 gSoil(float k, bool pale){
    vec3 a = pale ? vec3(.32,.255,.185) : vec3(.150,.108,.074), b = pale ? vec3(.46,.385,.295) : vec3(.235,.180,.125), c = pale ? vec3(.62,.52,.37) : vec3(.37,.285,.185), d = pale ? vec3(.58,.33,.205) : vec3(.335,.145,.075), e = pale ? vec3(.44,.43,.42) : vec3(.205,.200,.200);
    k = clamp(k, 0., 1.)*4.; return k < 1. ? mix(a,b,k) : k < 2. ? mix(b,c,k-1.) : k < 3. ? mix(c,d,k-2.) : mix(d,e,k-3.); }`;

/** V3's ground. Broad daubs of two or three clean tones instead of photographed grain. Expects p, w, dist, up, vStyle-free. */
export const artGround = (detail: number) => `{
    vec2 p = vWp.xz; float dist = length(vViewPosition), up = normalize(vNw).y, near = 1. - smoothstep(25., 110., dist);
    float n0 = texture2D(gNoise, p*.0023).r*.55 + texture2D(gNoise, p*.019).r*.45, m = clamp((n0-.5)*3. + .5, 0., 1.), n1 = texture2D(gNoise, p*.045).g, n2 = texture2D(gNoise, p*.31).r, n3 = texture2D(gNoise, p*1.1).g;
    vec4 w = vKind; float half_ = vLane.y, lane = abs(vLane.z), soil = clamp(max(lane,1.) - 1. + (texture2D(gNoise, p*.0011+.3).g-.5)*.35, 0., 1.), s = vLane.x, road = 0., rut = 0., mid = 0.;
    // Where two kinds of ground meet, the line is wavy but clean.
    vec4 e = w + vec4(n1-.5, .5-n1, n2-.5, .5-n2)*.35*step(vec4(.01), w); float t0 = max(max(e.x,e.y),max(e.z,e.w)); w = smoothstep(t0-.16, t0-.02, e); w /= max(dot(w, vec4(1.)), .001);
    if (half_ > .3) {
      s += (texture2D(gNoise, p*.011).r-.5)*1.1;
      road = min(lane,1.)*smoothstep(half_+.32, half_+.02, abs(s) + (n1-.5)*1.2 + (n2-.5)*.7)*smoothstep(1.,.7,vKind.x);
      if (half_ > 2.3) s = abs(s) - half_*.44;
      float wide = smoothstep(1.,1.5,half_), q = abs(abs(s) - mix(0.,.74,wide)); rut = 1. - smoothstep(.20,.34, q + (n2-.5)*.24); mid = (half_ > 2.3 ? 0. : wide)*(1. - smoothstep(.20,.36, abs(s) + (n2-.5)*.3));
      float gravel = step(vLane.z, 0.); w = mix(w, gravel > .5 ? vec4(0.,.15,0.,.85) : vec4(0.,1.,0.,0.), road);
      float weeds = road*mid*smoothstep(.40,.52, n1*.6 + texture2D(gNoise, p*.006).r*.4)*(1.-gravel*.6); w = mix(w, vec4(1.,0.,0.,0.), weeds);
    }
    // Colour from the photo, cleaned up: its hue is kept, its murk isn't.
    vec3 seen = gRich(diffuseColor.rgb, 1.35); float lum = dot(seen, vec3(.3,.59,.11));
    vec3 lush = mix(vec3(.085,.215,.055), vec3(.235,.335,.070), m); lush = mix(lush, vec3(.42,.36,.13), smoothstep(.02,.16, seen.r - seen.g + .035)*.75);
    vec3 grass = mix(lush, seen*mix(1.35,1.,smoothstep(.12,.4,lum)), .46);
    float daub = smoothstep(.49,.53, n1*.55 + n2*.45), dab = smoothstep(.55,.58, n3*.6 + n2*.4)*near;
    grass *= .88 + .20*daub + .14*dab; grass = mix(grass, grass*vec3(1.22,1.10,.72), smoothstep(.56,.60, texture2D(gNoise, p*.012+.2).g)*.55);
    vec3 dark = gSoil(soil, false), pale = gSoil(soil, true), dirt = mix(dark, pale, .34 + .28*daub + .30*rut - .10*dab);
    dirt = mix(dirt, dirt*(.72 + .55*seen/max(lum,.03)*.5), .35); dirt = gRich(dirt, 1.22);
    float chip = smoothstep(.66,.70, texture2D(gNoise, p*2.3).g)*near;
    vec3 grit = mix(gSoil(mix(soil, 1., .55), true), gSoil(soil, false), .30 - .22*rut)*(.84 + .16*daub + .30*chip - .10*dab);
    vec3 sand = mix(vec3(.72,.56,.33), seen*1.2, .35)*(.90 + .12*daub + .08*dab);
    diffuseColor.rgb = grass*w.x + dirt*w.y + sand*w.z + grit*w.w;
    // A darker lip where grass overhangs the dirt.
    float rim = smoothstep(.02,.30,w.x)*(1.-smoothstep(.45,.95,w.x))*near; diffuseColor.rgb *= 1. - .30*rim;
    ${detail ? `vec2 g1 = vec2(.12,0.); vec2 h = vec2(texture2D(gNoise,(p+g1.xy)*.31).r - texture2D(gNoise,(p-g1.xy)*.31).r, texture2D(gNoise,(p+g1.yx)*.31).r - texture2D(gNoise,(p-g1.yx)*.31).r); gBump = -vec3(h.x,0.,h.y)*1.5*near*(1.-w.x*.7);
    if (road > .01) { vec3 dx = dFdx(vWp), dz = dFdy(vWp); float ax = dFdx(vLane.x), az = dFdy(vLane.x), det = dx.x*dz.z - dx.z*dz.x;
      if (abs(det) > 1e-9) { vec2 side = clamp(vec2(ax*dz.z - az*dx.z, az*dx.x - ax*dz.x)/det, -1.2, 1.2); float d0 = abs(s) - smoothstep(1.,1.5,half_)*.74, dh = d0*exp(-d0*d0*14.)*2.6*sign(s); gBump.xz -= side*dh*road*near*.8; } }` : ''}
    // Rock in slabs: flat planes of warm and cool grey, with a mossy top.
    float cliff = smoothstep(.80,.66, up + (n1-.5)*.22)*(1.-.7*w.z);
    if (cliff > .01) { vec3 an = abs(normalize(vNw)); vec2 q = mix(vWp.xy, vWp.zy, step(an.z, an.x)); float bed = texture2D(gNoise, q*vec2(.022,.11)).r, block = texture2D(gNoise, q*vec2(.10,.06)+.4).g;
      vec3 stone = mix(vec3(.27,.27,.33), vec3(.58,.51,.43), smoothstep(.42,.50,bed)*.55 + smoothstep(.50,.55,block)*.45); stone = mix(stone, gSoil(soil,true), .28); stone *= 1. - .35*smoothstep(.03,.0,abs(bed-.47)); diffuseColor.rgb = mix(diffuseColor.rgb, stone, smoothstep(.35,.60,cliff)); }
    gRough = .97; float mud = 0.;
    if (vLane.w > .02) { mud = smoothstep(.22,.34, vLane.w*1.3 + (n2-.5)*.5 + (n3-.5)*.18); float blob = smoothstep(.50,.56, texture2D(gNoise, p*1.4).r);
      diffuseColor.rgb = mix(diffuseColor.rgb, gRich(dark, 1.25)*(.34 + .22*blob)*(1.-.25*gWet), mud*.95); gRough = mix(gRough, mix(.55,.22,gWet), mud*blob); }
    SOAK
  }`;
