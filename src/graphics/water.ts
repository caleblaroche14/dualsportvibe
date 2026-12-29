import { WATER_PARTS } from './materials';
import { level } from './settings';

/** V2 water: layered waves, sky and land mirrored in it, clearer in the shallows, foam where it meets the shore. */
export const waterV2 = () => ({
  defines: { LEVEL: level.water(), STEPS: level.waterSteps() },
  vertexShader: `attribute vec4 flow; varying vec4 f; varying vec3 w; varying float far;
    void main(){ f = flow; vec4 p = modelMatrix*vec4(position,1.); w = p.xyz; p = viewMatrix*p; far = -p.z; gl_Position = projectionMatrix*p; }`,
  fragmentShader: `varying vec4 f; varying vec3 w; varying float far; uniform vec2 fogRange; ${WATER_PARTS}
    // Where a point was in the last frame: x y on screen, z distance.
    vec3 seen(vec3 p){ vec4 q = gLastVP*vec4(p,1.); return vec3(q.xy/q.w*.5+.5, q.w); }
    void main(){
      bool stream = f.w > .5;
      vec3 to = w - cameraPosition, v = normalize(to); float calm = 1./(1. + far*.012);
      vec2 g;
      if (stream) { vec2 p = vec2(f.x*.34, f.y*.13); g = (texture2D(gNoise, p - vec2(0.,gTime*.42)).ba*.55 + texture2D(gNoise, p*2.3 - vec2(.3,gTime*.95)).ba*.45)*(.5 + min(f.z*2.5,.7)); }
      else g = texture2D(gNoise, w.xz*.021 + gTime*vec2(.008,.004)).ba*.34 + texture2D(gNoise, w.zx*.067 - gTime*vec2(.012,.017)).ba*.30 + texture2D(gNoise, w.xz*.23 + gTime*vec2(.045,-.03)).ba*.22*calm;
      g *= mix(.32, .55, calm)*(stream ? .8 : .42);
      vec3 n = normalize(vec3(-g.x, 1., -g.y));
      float fres = .02 + .98*pow(1. - max(dot(n,-v), 0.), 5.); fres = min(fres, .92);
      vec3 r = reflect(v, n); r.y = abs(r.y) + .015; r = normalize(r);
      vec3 mirror = LEVEL > 0 ? gSky(r) : gAir(r);
      float shade = gShade(w.xz), thick = stream ? .35 : 3.;
      #if LEVEL > 0
        // How much water is in the way, from the ground seen there a frame ago.
        vec3 at = seen(w); float bed = gFar(texture2D(gLastDepth, at.xy).r) - at.z;
        bool known = all(greaterThan(at.xy, vec2(0.))) && all(lessThan(at.xy, vec2(1.))) && bed > -.02;
        if (known) thick = bed;
      #endif
      #if LEVEL > 1
        // Follow the mirrored ray through the last frame until it meets something.
        { float len = .25 + far*.03, dist = len*(.6 + .8*fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))))), was = 0.; bool hit = false; vec3 q;
          for (int i = 0; i < STEPS; i++) {
            q = seen(w + r*dist);
            if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1. || q.z < .1) break;
            float gap = q.z - gFar(texture2D(gLastDepth, q.xy).r);
            if (gap > 0. && gap < len*2.5 + .3) { hit = true; break; }
            was = dist; len *= STEPS > 20 ? 1.17 : 1.36; dist += len;
          }
          if (hit) {
            float a = was, b = dist;
            for (int i = 0; i < 5; i++) { float m = (a+b)*.5; q = seen(w + r*m); if (q.z > gFar(texture2D(gLastDepth, q.xy).r)) b = m; else a = m; }
            vec2 e = smoothstep(vec2(0.), vec2(.10), q.xy)*smoothstep(vec2(0.), vec2(.10), 1.-q.xy);
            mirror = mix(mirror, min(texture2D(gLastColor, q.xy).rgb, vec3(6.)), e.x*e.y);
          } }
      #endif
      if (gSkies.w > .01) { // rain pocks the surface
        float bit = texture2D(gNoise, w.xz*1.9 + fract(gTime*vec2(3.1,2.3))).g; mirror = mix(mirror, mirror*.8 + .06, smoothstep(.55,.7,bit)*gSkies.w*calm); }
      vec3 body = (stream ? vec3(.055,.085,.060) : vec3(.018,.070,.078))*(.45 + .85*shade)*(1. - .6*gSkies.y);
      if (gArt > .5) { body = mix(vec3(.10,.47,.46), vec3(.018,.155,.30), smoothstep(.2,3.,thick))*(.50 + .75*shade)*(1. - .5*gSkies.y); fres *= mix(.72, 1., gNext); if (gNext > .5) body = mix(vec3(.070,.250,.215), vec3(.012,.085,.135), smoothstep(.1,3.2,thick))*(.42 + .80*shade)*(1. - .5*gSkies.y); }
      body *= gGloam();
      float deep = 1. - exp(-thick*(stream ? 1.5 : gArt > .5 ? 1.5 : .95));
      // Foam: white water down steep streams, a broken line along the shore.
      float bits = texture2D(gNoise, (stream ? vec2(f.x*.42, f.y*.10 - gTime*.30) : w.xz*.16 + gTime*.01)).r*.6 + texture2D(gNoise, (stream ? vec2(f.x*1.1, f.y*.30 - gTime*.75) : w.xz*.6 - gTime*.015)).g*.4;
      float foam = stream ? smoothstep(.57,.70, bits + min(f.z*.34,.13))*.5*smoothstep(0.,.02,f.z) : 0.;
      #if LEVEL > 0
        if (known) { float lap = .28 + .10*sin(gTime*.9 + bits*9.); foam = max(foam, (1.-smoothstep(0., lap, bed))*smoothstep(.40,.62,bits)*(stream ? .35 : .6)*(1.-smoothstep(60.,140.,far))); }
      #endif
      if (gArt > .5 && gNext < .5) { foam = smoothstep(.30,.36,foam)*.92; if (!stream) { float ring = texture2D(gNoise, w.xz*.055 + gTime*vec2(.006,.004)).r - texture2D(gNoise, w.zx*.071 - gTime*.005).r; foam = max(foam, smoothstep(.012,.004,abs(ring))*.20*calm); } }
      float cover = 1. - (1.-fres)*(1.-deep);
      vec3 c = (mirror*fres + body*(1.-fres)*deep)/max(cover,.001);
      vec3 h = normalize(gSun - v); float gloss = mix(260., 900., calm);
      vec3 glint = vec3(1.,.86,.62)*pow(max(dot(n,h),0.), gloss)*gloss*.035*shade*fres*6.;
      c = mix(c, vec3(.86,.90,.90)*gGloam()*(.35 + .75*shade)*(1. - .5*gSkies.y), foam); cover = max(cover, foam);
      c += min(glint*mix(vec3(1.), vec3(.05,.08,.14), gNight), vec3(14.));
      gl_FragColor = vec4(gHaze(c, to, fogRange.y), cover);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
