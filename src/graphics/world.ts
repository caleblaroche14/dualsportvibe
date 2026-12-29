import * as THREE from 'three';
import { PHONE } from '../phone';
import { bakeGround, bakeNoise, bakePuffs } from './bake';
import { AIR } from './glsl';
import { G, retouch } from './materials';
import { Post } from './post';
import { Rain } from './rain';
import { GFX, level } from './settings';
import { Steady } from './v4/steady';
import { WEATHER } from './weather';
import { TIME } from './time';
import { prepare4 } from '../world/trees';

/** Runs the chosen look: makes what V2 needs the first time it's switched on, and hands everything back in V1. */
export class Graphics {
  private post: Post;
  private baked = false;
  private light?: THREE.WebGLRenderTarget;
  private pm?: THREE.PMREMGenerator; private dome?: THREE.Scene;
  /** The weather the sky light was made for, and how long ago. */
  private litBy = new THREE.Vector4(); private litAt = 0; private since = 0;
  private rain?: Rain;
  /** V4's share of full sharpness, moved up and down to hold the frame rate. */
  readonly steady = new Steady(); private shown = '';
  /** Height of the ground, for rain to land on. */
  ground?: (x: number, z: number) => number;
  /** Thunder: called when lightning strikes, with how far off it was (m) and its bearing, from +x toward +z. */
  thunder?: (away: number, way: number) => void;
  private calm = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private gl: THREE.WebGLRenderer, private scene: THREE.Scene, sun: THREE.Vector3) { G.gSun.value.copy(sun); this.post = new Post(gl); }

  /** Call after the look or a dial changes. */
  apply() {
    const { gl, scene } = this, full = Math.min(devicePixelRatio, PHONE ? 1.4 : 2);
    if (GFX.on && !this.baked) { this.baked = true; G.gNoise.value = bakeNoise(gl).texture; G.gPuffs.value = bakePuffs(gl).texture; G.gGround.value = bakeGround(gl).texture; }
    if (GFX.next) prepare4(gl);
    G.gArt.value = +(GFX.art || GFX.next); G.gNext.value = +GFX.next; if (this.shown !== `${GFX.next}`) { this.shown = `${GFX.next}`; this.steady.reset(); } gl.toneMapping = GFX.art || GFX.next ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    if (GFX.on) { this.read(); this.skylight(); }
    gl.setPixelRatio(GFX.on ? level.res(full) : full);
    if (!GFX.on) scene.environment = null;
    if (this.rain) this.rain.group.visible = GFX.on;
    scene.environmentIntensity = 0.62; // shade is much darker than sun outdoors
    this.exposure = GFX.next ? 0.92 : GFX.art ? 0.8 : GFX.on ? 0.98 : 0.95;
    if (!GFX.on) this.post.rest();
    retouch();
  }
  /** Light from the whole sky, and a little bounced off the ground, for shade and reflections. Made again as the weather turns. */
  private skylight() {
    const flash = G.gFlash.value, pm = (this.pm ??= new THREE.PMREMGenerator(this.gl)); G.gFlash.value = 0;
    if (!this.dome) {
      const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: G,
        vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `varying vec3 d; ${AIR} void main(){ vec3 v = normalize(d); gl_FragColor = vec4(v.y > 0. ? gSky(v) : mix(gAir(vec3(v.x,0.,v.z)), vec3(.20,.18,.11)*gGloam()*(1.-.6*gOver()), smoothstep(0.,.12,-v.y)), 1.); }` });
      this.dome = new THREE.Scene(); this.dome.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), m));
    }
    const old = this.light;
    this.light = pm.fromScene(this.dome, 0.01, 0.1, 100); old?.dispose();
    this.scene.environment = this.light.texture; this.litBy.copy(G.gSkies.value); this.litAt = G.gNight.value; this.since = 0;
    G.gFlash.value = flash;
  }
  private exposure = 0.95;
  private read() { const w = WEATHER, n = w.now; G.gSkies.value.set(n.cloud, n.dark, n.fog, n.rain); G.gWet.value = w.wet; G.gFlash.value = w.flash; G.gWind.value = n.wind; const b = G.gBreeze.value; b.x = w.wx; b.y = w.wz; b.z = 0.1 + 1.4 * n.wind; G.gNight.value = TIME.now; }
  private stood = new THREE.Vector3(1e9, 0, 0);
  /** Move the clouds and the gusts along. Gusts are counted from the eye, so the wind can turn without far-off ones sweeping sideways. */
  private blow(eye: THREE.Vector3, dt: number) {
    const { wx, wz, now } = WEATHER, drift = 0.0065 * (1 + 2.5 * now.wind) * dt, m = G.gMove.value, at = G.gWindAt.value, s = this.stood; m.x -= wx * drift; m.y -= wz * drift;
    let dx = eye.x - s.x, dz = eye.z - s.z; if (dx * dx + dz * dz > 2500) dx = dz = 0; s.copy(eye);
    at.set(eye.x, eye.z, at.z + dx * wx + dz * wz - dt * (2.5 + 15 * now.wind), at.w - dx * wz + dz * wx); G.gBreeze.value.w += dt;
  }
  /** `other`: draw this instead of the world being ridden, in the same light. */
  render(camera: THREE.PerspectiveCamera, dt: number, other?: THREE.Scene) {
    TIME.update(dt); G.gNight.value = TIME.now; this.gl.toneMappingExposure = this.exposure * (1 + 0.75 * TIME.now); // eyes get used to the dark
    if (other) { other.environment = this.scene.environment; other.environmentIntensity = this.scene.environmentIntensity; }
    if (!GFX.on) { this.gl.render(other ?? this.scene, camera); return; }
    G.gTime.value += dt; this.since += dt;
    WEATHER.onStrike = (away) => { const way = this.calm.matches ? Math.random() * 6.28 : this.rain!.strike(camera); this.thunder?.(away, way); };
    if (!this.rain) this.scene.add((this.rain = new Rain()).group);
    WEATHER.update(dt); if (this.calm.matches) WEATHER.flash = 0; // no flashing for people who've asked for less
    this.blow(camera.position, dt);
    this.read(); this.scene.environmentIntensity = 0.62 + 0.4 * WEATHER.now.cloud;
    const a = this.litBy, b = G.gSkies.value, off = Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) + Math.abs(this.litAt - TIME.now) * 1.5;
    if (off > 0.12 && this.since > 0.7 || off > 0.01 && this.since > 8) this.skylight();
    this.rain.update(WEATHER, camera, dt, this.gl, this.ground);
    if (GFX.next && GFX.steady) this.steady.frame(dt); this.post.scale = GFX.next && GFX.steady ? this.steady.scale : 1;
    this.post.render(other ?? this.scene, camera);
  }
}
