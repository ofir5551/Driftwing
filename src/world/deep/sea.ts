import * as THREE from 'three';
import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { Undersea } from '../../levels/World';
import type { DayCycle } from '../DayCycle';

/**
 * The sea's light, shared by everything in Whalesong Deep: one set of uniforms and one set of
 * shader functions, so the water between the eye and a rock is the very colour the open water
 * behind it is, and shapes sink into the blue rather than into a flat fog.
 */
export const seaUniforms = {
  uSurf: { value: 240 },
  uFade: { value: 82 },
  uDark: { value: 0.13 },
  /** m seen through clear water, by the eye's depth. */
  uSight: { value: 285 },
  /** The water where the light is full, half way down, and where none is left. */
  uShallow: { value: new THREE.Color() },
  uDeep: { value: new THREE.Color() },
  uAbyss: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  /** The sun's (or moon's) colour times its strength. */
  uGlint: { value: new THREE.Color() },
  /** 0..1: how bright the day is over the surface (night: a tenth). */
  uDaylight: { value: 1 },
  uSeaTime: { value: 0 },
  uCaustics: { value: 1 },
  /** Undo what the scene's lights lose at the bird's depth: here each point dims by its own. */
  uUnSun: { value: 1 },
  uUnSky: { value: 1 },
  /** 1 while the eye is over the surface; then the day's own haze (colour, near, far). */
  uOut: { value: 0 },
  uHaze: { value: new THREE.Color() },
  uHazeAt: { value: new THREE.Vector2(200, 1000) },
  /** The bird, the way it looks, and the light its marks throw round it. */
  uBird: { value: new THREE.Vector3() },
  uShineDir: { value: new THREE.Vector3(0, 0, 1) },
  uShine: { value: new THREE.Color() },
  uShineReach: { value: 95 },
  /** Living light: its strength, and how far round the bird it wakes. */
  uGlow: { value: 1 },
  uWake: { value: 34 },
};

export const SEA_PARS = /* glsl */ `
uniform float uSurf;
uniform float uFade;
uniform float uDark;
uniform float uSight;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uAbyss;
uniform vec3 uSunDir;
uniform vec3 uGlint;
uniform float uDaylight;
uniform float uSeaTime;
uniform float uCaustics;
uniform float uUnSun;
uniform float uUnSky;
uniform float uOut;
uniform vec3 uHaze;
uniform vec2 uHazeAt;
uniform vec3 uBird;
uniform vec3 uShineDir;
uniform vec3 uShine;
uniform float uShineReach;
uniform float uGlow;
uniform float uWake;
// The share of the light over the sea that is left at height y.
float seaLight(float y) { return exp(-max(uSurf - y, 0.0) / uFade); }
// The water's own colour where that share is left.
vec3 seaBody(float l) {
  vec3 c = mix(uAbyss, uDeep, smoothstep(0.03, 0.34, l));
  return mix(c, uShallow, smoothstep(0.26, 1.0, l));
}
// Open water seen along dir: brighter up toward the surface and round the sun, dark below.
vec3 seaColor(vec3 dir) {
  float l = seaLight(cameraPosition.y + dir.y * uSight * 0.62);
  vec3 c = seaBody(l);
  float s = max(dot(dir, uSunDir), 0.0);
  return c + uGlint * l * (0.10 * s * s * s + 0.22 * pow(s, 12.0));
}
// How much of what lies d metres off the water between has taken.
float seaVeil(float d) { float k = d / uSight; return 1.0 - exp(-k * (0.35 + k)); }
// The bird's glow is strongest the way it looks (dir: from the bird), and faint behind it.
float shineAhead(vec3 dir) { return 0.3 + 0.7 * smoothstep(-0.1, 0.95, dot(dir, uShineDir)); }
vec3 seaFog(vec3 col, vec3 w) {
  vec3 to = w - cameraPosition;
  float d = length(to);
  if (uOut > 0.5) return mix(col, uHaze, smoothstep(uHazeAt.x, uHazeAt.y, d));
  return mix(col, seaColor(to / d), seaVeil(d));
}
// The net of light the ripples overhead throw on whatever lies under them.
float caustic(vec2 p) {
  // Tiled (every ~50 m) far from zero, where the net is even.
  vec2 q = mod(p * 0.125, 6.28318) - 250.0;
  vec2 i = q;
  float c = 1.0;
  float t = uSeaTime * 0.42 + 23.0;
  for (int n = 0; n < 3; n++) {
    float f = t * (1.0 - 1.9 / float(n + 1));
    i = q + vec2(cos(f - i.x) + sin(f + i.y), sin(f - i.y) + cos(f + i.x));
    c += 1.0 / length(vec2(q.x / (sin(i.x + f) / 0.005), q.y / (cos(i.y + f) / 0.005)));
  }
  c = 1.17 - pow(c / 3.0, 1.4);
  return clamp(pow(abs(c), 8.0), 0.0, 1.6);
}
`;

/**
 * Put a built-in material under the sea: its light fades and blues with its own depth, ripples
 * of light run over what faces up near the surface, the bird's own glow reaches it, and the water
 * veils it with distance. Composes with the material's earlier patches; returns the same one.
 */
export function withSea<T extends THREE.Material>(m: T): T {
  if (m.userData.sea) return m;
  m.userData.sea = true;
  const prev = m.onBeforeCompile.bind(m);
  const own = m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
  const prevKey = own ? m.customProgramCacheKey() : '';
  m.onBeforeCompile = (shader, renderer) => {
    if (own) prev(shader, renderer);
    Object.assign(shader.uniforms, seaUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSea;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
#ifdef USE_INSTANCING
  vSea = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vSea = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSea;\n${SEA_PARS}`)
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `#include <lights_fragment_end>
{
  float seaL = seaLight(vSea.y);
  vec3 seaN = inverseTransformDirection(normal, viewMatrix);
  // Water keeps the reds: what is left of the light down here turns blue-green.
  vec3 left = vec3(pow(seaL, 1.35), pow(seaL, 0.86), pow(seaL, 0.7));
  float net = 0.0;
  if (seaN.y > 0.05 && seaL > 0.2 && uCaustics > 0.0) {
    net = caustic(vSea.xz + vSea.y * 0.35) * smoothstep(0.05, 0.6, seaN.y) * smoothstep(0.2, 0.65, seaL);
    net *= 1.0 - smoothstep(90.0, 260.0, distance(vSea, cameraPosition));
  }
  reflectedLight.directDiffuse *= uUnSun * left * (1.3 + net * uCaustics * 4.5);
  reflectedLight.indirectDiffuse *= uUnSky * mix(vec3(uDark * 0.55, uDark * 0.9, uDark * 1.25), vec3(1.0), left);
  // The bird's own glow: a soft pool all round it, reaching farther ahead.
  vec3 toBird = uBird - vSea;
  float birdD = length(toBird);
  toBird /= max(birdD, 0.01);
  float cone = shineAhead(-toBird);
  float fall = (1.0 - smoothstep(0.25, 1.0, birdD / uShineReach)) / (1.0 + birdD * birdD * 0.0011);
  float faced = 0.35 + 0.65 * max(dot(seaN, toBird), 0.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * uShine * cone * fall * faced;
}`,
      )
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = seaFog(gl_FragColor.rgb, vSea);');
  };
  m.customProgramCacheKey = () => `${prevKey}|sea`;
  return m;
}

const ABYSS_DAY = new THREE.Color('#0a2c55');
const ABYSS_NIGHT = new THREE.Color('#071636');
/** Pale enough that what it falls on keeps its own colours. */
const SHINE = new THREE.Color('#b9f2ea');
const white = new THREE.Color('#ffffff');

/**
 * The sea round the bird each frame: writes the shared uniforms from the time of day and the
 * bird's depth, and what `Game` needs for everything drawn with the usual materials (the bird,
 * its flock, the lanterns): the fog, and how much of the sun and sky is left here.
 */
export class Sea implements Undersea {
  readonly color = new THREE.Color();
  near = 20;
  far = 600;
  sun = 1;
  sky = 1;
  eyeOut = false;
  /** 0..1: how dark it is where the bird swims (depth or night): the glow follows. */
  gloom = 0;
  private shine = 0;
  private readonly tmp = new THREE.Color();
  private readonly dir = new THREE.Vector3(0, 0, 1);

  get surface(): number {
    return Config.deep.surface;
  }

  /** 0..1: how far the bird's marks are lit. */
  get lit(): number {
    return this.shine;
  }

  frame(dt: number, time: number, day: DayCycle, bird: THREE.Vector3, dir: THREE.Vector3): void {
    const D = Config.deep;
    const u = seaUniforms;
    const p = day.palette;
    const depth = Math.max(D.surface - bird.y, 0);
    const left = Math.exp(-depth / D.fade);
    const night = smoothstep(0.35, 0.95, p.stars);
    const daylight = lerp(1, 0.16, night);
    u.uSurf.value = D.surface;
    u.uFade.value = D.fade;
    u.uDark.value = D.dark;
    u.uSight.value = lerp(D.sightDeep, D.sight, smoothstep(0.08, 0.6, left));
    u.uShallow.value.copy(p.water);
    u.uDeep.value.copy(p.skyBottom);
    u.uAbyss.value.copy(ABYSS_DAY).lerp(ABYSS_NIGHT, night);
    u.uSunDir.value.copy(day.sunDir);
    // Refracted: under water the sun never looks lower than half way up.
    u.uSunDir.value.y = Math.max(u.uSunDir.value.y, 0.05) + 0.9;
    u.uSunDir.value.normalize();
    u.uGlint.value.copy(p.sun).multiplyScalar(p.sunIntensity * 0.5);
    u.uDaylight.value = daylight;
    u.uSeaTime.value = time;
    u.uCaustics.value = D.caustics * lerp(1, 0.45, night) * smoothstep(0, 0.25, day.sunDir.y);
    u.uOut.value = this.eyeOut ? 1 : 0;
    u.uHaze.value.copy(p.fog);
    const far = Config.render.drawDistance * 0.95;
    u.uHazeAt.value.set(far * Config.render.fogStart, far);

    // The bird's own surroundings.
    this.gloom = clamp(1 - left * daylight * 1.55, 0, 1);
    this.sun = Math.max(left, 0.3);
    // (The bird stays easy to see: what the shaders dim is the scenery.)
    this.sky = lerp(0.85, 1, left) + 0.75 * this.gloom;
    u.uUnSun.value = 1 / this.sun;
    u.uUnSky.value = 1 / this.sky;
    // The colour of the water straight ahead: seaBody(), here, for the shared fog.
    this.color.copy(u.uAbyss.value).lerp(u.uDeep.value, smoothstep(0.03, 0.34, left));
    this.color.lerp(u.uShallow.value, smoothstep(0.26, 1, left));
    this.near = u.uSight.value * 0.08;
    this.far = u.uSight.value * 2.1;

    const want = depth > 0 ? smoothstep(0.45, 0.8, this.gloom) : 0;
    // (Time stands still: paused, or set down here. Then it is as lit as it will be.)
    this.shine += (want - this.shine) * (dt > 0 ? 1 - Math.exp(-1.6 * dt) : 1);
    // Tipped down a little, so it finds the ground the bird flies over.
    this.dir.copy(dir);
    this.dir.y -= 0.24;
    this.dir.normalize();
    u.uBird.value.copy(bird);
    u.uShineDir.value.copy(this.dir);
    u.uShine.value.copy(SHINE).multiplyScalar(D.shine * this.shine);
    u.uShineReach.value = D.shineReach;
    u.uGlow.value = D.glow;
    u.uWake.value = D.wake;
  }

  /** A colour of light turned to this water (for particles and glows). */
  tint(out: THREE.Color, k: number): THREE.Color {
    return out.lerp(this.tmp.copy(this.color).lerp(white, 0.4), k);
  }
}
