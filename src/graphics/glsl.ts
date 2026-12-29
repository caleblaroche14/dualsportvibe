import { PAINTED_SKY } from './art';

/** Shader pieces shared by everything Graphics V2 draws. */

/** The sky, the haze and the clouds: one description, used by the dome, the fog, cloud shadows and water reflections, so they always agree. */
export const AIR = `
  uniform vec3 gSun; uniform float gTime, gFlash, gWet, gNight; uniform sampler2D gNoise; uniform vec2 gMove;
  uniform vec4 gSkies; // cloud, darkness, fog, rain
  uniform float gArt; // 1 in Graphics V3
  /** How far the cloud has closed over. */
  float gOver(){ return smoothstep(.12, 1., gSkies.x); }
  ${PAINTED_SKY}
  /** What's left of light that was worked out for full sun: orange-grey at dusk, dim blue by night. */
  vec3 gGloam(){ return gNight < .5 ? mix(vec3(1.), vec3(.30,.25,.30), gNight*2.) : mix(vec3(.30,.25,.30), vec3(.019,.029,.055), gNight*2.-1.); }
  /** Turns the day's sky into dusk's or the night's. c: that bit of sky by day, clouds and all. */
  vec3 gEvening(vec3 c, vec3 v){
    if (gNight < .004) return c;
    float y = max(v.y, 0.), l = dot(c, vec3(.3,.59,.11)), over = max(gOver(), gSkies.z*.9), west = pow(max(dot(normalize(v.xz + 1e-5), normalize(gSun.xz)), 0.), 2.);
    vec3 low = mix(vec3(.21,.15,.24), vec3(1.05,.40,.13), west), dusk = mix(low, vec3(.035,.065,.19), smoothstep(0.,.55,y)); dusk = mix(dusk, vec3(.12,.12,.16)*(1.-.6*gSkies.y), over);
    dusk += mix(vec3(.10,.07,.11), vec3(.55,.20,.10), west)*smoothstep(.45,1.1,l)*smoothstep(.0,.15,y);
    vec3 night = mix(vec3(.0135,.0215,.043), vec3(.0022,.0042,.0125), smoothstep(0.,.5,y)) + vec3(.012,.018,.032)*smoothstep(.45,1.2,l)*(1.-.6*over) + vec3(.02,.03,.05)*pow(max(dot(v,gSun),0.),20.)*(1.-over);
    night = mix(night, vec3(.007,.010,.018), over*.7) + vec3(.35,.4,.55)*gFlash*(1.-.5*y);
    return gNight < .5 ? mix(c, dusk, gNight*2.) : mix(dusk, night, gNight*2.-1.);
  }
  /** Clear sky by day in a direction. */
  vec3 gDayAir(vec3 v){
    if (gArt > .5) return gArtAir(v);
    float y = max(v.y, 0.), s = max(dot(v, gSun), 0.);
    vec3 c = mix(vec3(.50,.66,.86), vec3(.085,.22,.55), 1. - exp(-y*2.6));
    c = mix(c, vec3(.66,.74,.80), exp(-y*9.)*.85);
    c += vec3(1.,.70,.40)*(pow(s,5.)*.10 + pow(s,32.)*.20)*(1. - .5*y);
    vec3 dull = mix(vec3(.66,.71,.75), vec3(.44,.49,.55), smoothstep(0.,.5,y))*(1. - .72*gSkies.y);
    return mix(c, dull, max(gOver(), gSkies.z*.9)) + vec3(.55,.62,.85)*gFlash*(1.-.5*y);
  }
  vec3 gAir(vec3 v){ return gEvening(gDayAir(v), v); }
  float gPuff(vec2 p){ return texture2D(gNoise, p*.125).r*.60 + texture2D(gNoise, p*.41+.37).r*.27 + texture2D(gNoise, p*1.37+.11).r*.13; }
  float gHeap(vec2 p){ return smoothstep(.485-.36*gSkies.x, .60-.32*gSkies.x, gPuff(p)); }
  vec2 gDrift(){ return gMove; }
  /** Clear sky, high streaks and lit clouds. */
  vec3 gDaySky(vec3 v){
    if (gArt > .5 && gOver() < .01) return gArtSky(v);
    vec3 c = gDayAir(v); float y = max(v.y, 0.), s = max(dot(v, gSun), 0.);
    vec2 hi = v.xz/(y+.22), lo = v.xz/(y+.12)*1.15 + gDrift();
    float thin = smoothstep(.46,.80, texture2D(gNoise, hi*vec2(.075,.15) + gTime*.0004).g) * smoothstep(.10,.5,y)*.22;
    c = mix(c, vec3(1.02,1.02,1.04), thin);
    float a = gHeap(lo);
    if (a > .001) {
      float here = gPuff(lo), deep = smoothstep(.47,.74, gPuff(lo + gSun.xz*.10))*.6 + smoothstep(.47,.74, gPuff(lo + gSun.xz*.26))*.4;
      deep = clamp(deep + (gPuff(lo + gSun.xz*.05) - here)*5., 0., 1.);
      vec3 lit = mix(vec3(.42,.49,.60), vec3(1.75,1.64,1.48), exp(-2.1*deep));
      lit += vec3(1.,.78,.5)*pow(s,10.)*(1.-a)*1.3*(1.-gOver());                 // bright rims near the sun
      // A closed sky is lit from above: pale where it's thin, dark in the bellies.
      vec3 grey = vec3(.70,.74,.79)*(1. - .74*gSkies.y)*(1.55 - 1.5*smoothstep(.32,.72,here)*(.55+.45*gSkies.y)) + vec3(.6,.7,1.)*gFlash*(1.6-1.4*here);
      lit = mix(lit, grey, gOver());
      c = mix(c, mix(gDayAir(v), lit, smoothstep(.0,.26,y)), a*smoothstep(.01,.14,y)*.97);
    }
    if (gArt > .5) c = mix(gArtSky(v), c, gOver());
    return mix(c, gDayAir(vec3(v.x, 0., v.z))*(1. + .25*y), smoothstep(0.,.8,gSkies.z)*(1. - .35*smoothstep(.2,1.,y)));
  }
  vec3 gSky(vec3 v){ return gEvening(gDaySky(v), v); }
  /** Sunlight left after the clouds overhead, at a spot on the ground. */
  float gShade(vec2 p){ return (1. - .62*smoothstep(.25,.95, gHeap(p*.0021 + gDrift()*1.4 + 3.3)))*(1. - .95*gOver()); }
  /** Air between the eye and something: blue-grey, warmer toward the sun, thinner higher up. */
  vec3 gHaze(vec3 c, vec3 to, float far){
    float l = length(to), x = l/far; vec3 v = to/max(l,.001);
    float f = max(1. - exp(-1.25*pow(x,1.25)), smoothstep(.72,.98,x));
    f = 1. - (1.-f)*exp(-pow(l*gSkies.z*gSkies.z/75., 1.15)); // mist and rain close in
    // Middle distances go blue, and only the far edge takes the pale colour of the horizon.
    return mix(c, gAir(vec3(v.x, max(v.y,0.)*.5, v.z))*mix(vec3(.62,.78,1.), vec3(1.), max(smoothstep(.25,.95,x), max(gOver(), min(1., gSkies.z*3.)))), f);
  }`;

/** The last drawn frame, for water: what is under it and what it mirrors. */
export const LAST = `
  uniform sampler2D gLastColor, gLastDepth; uniform mat4 gLastVP; uniform vec2 gClip;
  float gFar(float d){ return 2.*gClip.x*gClip.y / (gClip.y + gClip.x - (d*2.-1.)*(gClip.y - gClip.x)); }`;

/** Dug ground is kept in square tiles this wide (m), with so many cells to a metre. A layer is one tile and two cells of each neighbour. The map says which layer covers a place, and comes round again after DIG_MAP tiles. */
export const DIG_TILE = 2, DIG_FINE = 32, DIG_LAYER = DIG_TILE * DIG_FINE + 5, DIG_MAP = 256;
/** What tyres have done to the ground: x height (m), y how freshly turned, z how far across the tyre, w how far along its tread. */
export const DUG = `
  precision highp sampler2DArray; uniform sampler2DArray gDig; uniform highp sampler2D gDigMap; uniform float gDigFar;
  int gDugLayer(vec2 p){ return int(texelFetch(gDigMap, ivec2(floor(p/${DIG_TILE}.)) & ${DIG_MAP - 1}, 0).r*255. + .5) - 1; }
  vec4 gDugIn(vec2 p, int l){ return textureLod(gDig, vec3((fract(p/${DIG_TILE}.)*${DIG_TILE * DIG_FINE}. + 2.5)/${DIG_LAYER}., float(l)), 0.); }
  /** The ground only changes shape near the eye. */
  float gDugShape(vec2 p){ return 1. - smoothstep(gDigFar*.55, gDigFar - .5, distance(p, cameraPosition.xz)); }`;
/** Works out how dug ground looks at p: how far to tilt it, how fresh and how deep it is, and whether its own lumps are in the sun's way. */
export const DUG_LOOK = `
  float gDugFresh = 0., gDugDip = 0., gDugHigh = 0., gDugSun = 1., gDugTread = 0.; vec3 gDugTilt = vec3(0.);
  float gLug(vec2 q){ float r = fract(q.y/.064), a = abs(q.x); vec2 m = smoothstep(vec2(.36,.27), vec2(.27,.19), vec2(a, abs(r - .27))), s = smoothstep(vec2(.27,.27), vec2(.19,.19), vec2(abs(a - .72), abs(r - .75))); return max(m.x*m.y, s.x*s.y); }
  void gDigLook(vec2 p, float dist){
    if (dist > 95.) return; int l = gDugLayer(p); if (l < 0) return;
    const float e = 1./${DIG_FINE}.; vec4 c = gDugIn(p, l); vec2 f = fract(p/${DIG_TILE}.)*${DIG_TILE}.;
    float fade = 1. - smoothstep(60., 95., dist), near = 1. - smoothstep(30., 65., dist);
    gDugFresh = clamp(c.y, 0., 1.)*fade; gDugDip = clamp(-c.x*5., 0., .4)*fade; gDugHigh = c.x*fade;
    if (near < .01) return;
    // The layer reaches two cells past the tile, so these never leave it.
    vec4 x0 = gDugIn(p, l), x1, z0, z1; vec2 k = (f*${DIG_FINE}. + 2.5)/${DIG_LAYER}.; float o = 1./${DIG_LAYER}.;
    x0 = textureLod(gDig, vec3(k - vec2(o,0.), l), 0.); x1 = textureLod(gDig, vec3(k + vec2(o,0.), l), 0.); z0 = textureLod(gDig, vec3(k - vec2(0.,o), l), 0.); z1 = textureLod(gDig, vec3(k + vec2(0.,o), l), 0.);
    gDugTilt = -vec3(x1.x - x0.x, 0., z1.x - z0.x)/(2.*e)*near;
    gDugDip += clamp(((x0.x + x1.x + z0.x + z1.x)*.25 - c.x)*14., -.12, .3)*near;
    // The print of the tread, where the tyre rolled without slipping.
    if (dist < 11. && abs(c.z) < 1.05) {
      float on = (1. - smoothstep(5., 11., dist))*smoothstep(.02,.2,c.y)*step(abs(x1.z - x0.z) + abs(z1.z - z0.z), 3.5); vec2 q = c.zw, da = vec2(x1.z - x0.z, z1.z - z0.z)/(2.*e), ds = vec2(x1.w - x0.w, z1.w - z0.w)/(2.*e);
      float at = gLug(q), a = (gLug(q + vec2(.05,0.)) - gLug(q - vec2(.05,0.)))/.1, s = (gLug(q + vec2(0.,.003)) - gLug(q - vec2(0.,.003)))/.006;
      vec2 g = clamp((a*da + s*ds)*.0045, -1.1, 1.1); gDugTilt += vec3(g.x, 0., g.y)*on; gDugTread = at*on;
    }
    // Lumps and lips throw small shadows of their own.
    if (dist < 16.) { vec2 d = normalize(gSun.xz + 1e-5); float up = max(gSun.y, .12)/max(length(gSun.xz), .05), over = 0.;
      for (int i = 1; i <= 5; i++) { float t = float(i)*float(i)*.0085 + .012; int m = gDugLayer(p + d*t); if (m < 0) break; over = max(over, (gDugIn(p + d*t, m).x - c.x - t*up)/(.006 + t*.12)); }
      gDugSun = 1. - clamp(over, 0., 1.)*.85*(1. - smoothstep(10., 16., dist)); }
  }`;

/** The wind, the same everywhere. gBreeze = direction x, z, how hard (0.1 calm to 1.5 gale), clock. Gusts roll downwind across the land as long, uneven fronts. */
export const WIND = `
  uniform vec4 gBreeze, gWindAt;
  float gGust(vec2 at){ at -= gWindAt.xy; float s = dot(at, gBreeze.xy) + gWindAt.z, c = dot(at, vec2(-gBreeze.y, gBreeze.x)) + gWindAt.w;
    float a = sin(s*.095 + 1.7*sin(c*.041 + s*.013)), b = sin(s*.27 + c*.11 + 1.1*sin(c*.19)); return clamp(.46 + .38*a + .20*b, 0., 1.); }`;
/** How far a point on a tree moves, in the tree's own turned and sized frame: the trunk leans downwind, boughs heave, leaves (or needles) shiver. */
export const SWAY = `
  vec3 gSway(vec3 at, float leaf, float flap){
    vec3 o = (modelMatrix*vec4(instanceMatrix[3].xyz, 1.)).xyz; float up = max(at.y, 0.), size2 = dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), own = fract(o.x*.173 + o.z*.317)*6.283, hard = gBreeze.z, gust = gGust(o.xz), t = gBreeze.w;
    float bend = up*up*.0030/(1. + up*.055), reach = length(at.xz), beat = 1.9 - min(up, 30.)*.02;
    // Trunk: a steady lean that deepens with each gust, and a slow swing back and forth on top.
    float lean = hard*(.25 + 1.25*gust) + (.10 + .42*hard)*(.35 + .65*gust)*sin(t*beat + own);
    vec2 push = gBreeze.xy*lean*bend + vec2(-gBreeze.y, gBreeze.x)*bend*(.06 + .22*hard)*sin(t*beat*.73 + own*1.7);
    vec3 d = vec3(push.x, -dot(push, push)*.5/max(up, 1.), push.y);
    // Boughs: the further out, the more they lift and drop, each side in its own time.
    float side = atan(at.z, at.x + .0001), heave = sin(t*2.6 + side*2. + up*.55 + own)*(.25 + .75*gust); d.y += heave*reach*(.010 + .055*hard)*min(1., up*.4); d.xz += gBreeze.xy*reach*reach*.006*hard*gust*(1. + .4*heave);
    // Leaves: a quick shiver that comes and goes with the gust.
    float stir = leaf*flap*(.018 + .10*hard*(.2 + .8*gust)); d += stir*vec3(sin(t*7.3 + at.x*3.1 + at.y*2.3 + own), .8*sin(t*8.9 + at.z*3.7 + at.x*1.9 + own), cos(t*6.7 + at.y*3.3 + at.z*2.1));
    return transpose(mat3(instanceMatrix))*d/size2; }`;
