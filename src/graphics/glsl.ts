import { PAINTED_SKY } from './art';

/** Shader pieces shared by everything Graphics V2 draws. */

/** The sky, the haze and the clouds: one description, used by the dome, the fog, cloud shadows and water reflections, so they always agree. */
export const AIR = `
  uniform vec3 gSun; uniform float gTime, gFlash, gWet; uniform sampler2D gNoise; uniform vec2 gMove;
  uniform vec4 gSkies; // cloud, darkness, fog, rain
  uniform float gArt; // 1 in Graphics V3
  /** How far the cloud has closed over. */
  float gOver(){ return smoothstep(.12, 1., gSkies.x); }
  ${PAINTED_SKY}
  /** Clear sky in a direction. */
  vec3 gAir(vec3 v){
    if (gArt > .5) return gArtAir(v);
    float y = max(v.y, 0.), s = max(dot(v, gSun), 0.);
    vec3 c = mix(vec3(.50,.66,.86), vec3(.085,.22,.55), 1. - exp(-y*2.6));
    c = mix(c, vec3(.66,.74,.80), exp(-y*9.)*.85);
    c += vec3(1.,.70,.40)*(pow(s,5.)*.10 + pow(s,32.)*.20)*(1. - .5*y);
    vec3 dull = mix(vec3(.66,.71,.75), vec3(.44,.49,.55), smoothstep(0.,.5,y))*(1. - .72*gSkies.y);
    return mix(c, dull, max(gOver(), gSkies.z*.9)) + vec3(.55,.62,.85)*gFlash*(1.-.5*y);
  }
  float gPuff(vec2 p){ return texture2D(gNoise, p*.125).r*.60 + texture2D(gNoise, p*.41+.37).r*.27 + texture2D(gNoise, p*1.37+.11).r*.13; }
  float gHeap(vec2 p){ return smoothstep(.485-.36*gSkies.x, .60-.32*gSkies.x, gPuff(p)); }
  vec2 gDrift(){ return gMove; }
  /** Clear sky, high streaks and lit clouds. */
  vec3 gSky(vec3 v){
    if (gArt > .5 && gOver() < .01) return gArtSky(v);
    vec3 c = gAir(v); float y = max(v.y, 0.), s = max(dot(v, gSun), 0.);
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
      c = mix(c, mix(gAir(v), lit, smoothstep(.0,.26,y)), a*smoothstep(.01,.14,y)*.97);
    }
    if (gArt > .5) c = mix(gArtSky(v), c, gOver());
    return mix(c, gAir(vec3(v.x, 0., v.z))*(1. + .25*y), smoothstep(0.,.8,gSkies.z)*(1. - .35*smoothstep(.2,1.,y)));
  }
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
