import * as THREE from 'three';
import { Config } from '../core/Config';
import type { DayCycle } from './DayCycle';
import { MIST_PARS, mistUniforms } from './Mist';
import { mirrorUniforms } from '../fx/Mirror';
import { SWELL_PARS, swellUniforms } from './swell';

const vert = /* glsl */ `
#include <fog_pars_vertex>
${SWELL_PARS}
uniform float uTime;
uniform float uFar;
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  // A rough sea heaves (on the fine ring mesh it gets; a calm one stays a flat plane).
  if (uSwellAmp > 0.0) wp.y += swellLift(wp.xz, uTime, uFar);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

// Painterly water: no reflections, just a palette tint, a fresnel blend toward the sky colour,
// slow interfering sine ripples for the normal and a soft sun glint that bloom picks up.
const frag = /* glsl */ `
#include <fog_pars_fragment>
${MIST_PARS}
${SWELL_PARS}
uniform vec3 uColor;
uniform vec3 uSky;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uClarity;
uniform float uRough;
uniform sampler2D tMirror;
uniform mat4 uMirrorMatrix;
uniform float uMirror;
varying vec3 vWorld;

float wvHash(vec2 q) {
  vec3 q3 = fract(vec3(q.xyx) * 0.1031);
  q3 += dot(q3, q3.yzx + 33.33);
  return fract((q3.x + q3.y) * q3.z);
}
float wvNoise(vec2 q) {
  vec2 i = floor(q);
  vec2 f = fract(q);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wvHash(i), wvHash(i + vec2(1.0, 0.0)), f.x),
             mix(wvHash(i + vec2(0.0, 1.0)), wvHash(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec2 p = vWorld.xz;
  float t = uTime;
  vec2 g = vec2(0.0);
  g += vec2(cos(p.x * 0.11 + t * 0.9), cos(p.y * 0.13 + t * 0.7)) * 0.45;
  g += vec2(cos((p.x + p.y) * 0.21 - t * 1.3), cos((p.x - p.y) * 0.19 + t * 1.1)) * 0.25;
  g += vec2(cos(p.y * 0.53 + t * 2.1), cos(p.x * 0.47 - t * 1.7)) * 0.08;
  // A rough sea (the Storm Coast): the swell rolling in under the ripples (the same swell
  // the surface heaves on and the surf breaks to), whitecaps spilling off its crests and
  // trailing foam behind them, and streaks of foam combed out along the wind.
  float cap = 0.0;
  float hgt = 0.0;
  if (uRough > 0.0) {
    hgt = swellHeight(p, t);
    // Normals exaggerated well past the true slope: the painted look wants the swell's faces
    // to read from the air.
    g += swellSlope(p, t) / uSwellK * 1.3 * uRough;
    float since = fract(swellCount(p, t));
    float n = floor(swellCount(p, t));
    float big = swellSet(n, p);
    float farCap = 1.0 - smoothstep(160.0, 520.0, distance(cameraPosition.xz, p));
    // Foam patches ride with the crests (a frame moving at the swell's speed).
    vec2 wq = vec2(dot(p, uSwellDir) - uSwellW / uSwellK * t, dot(p, vec2(-uSwellDir.y, uSwellDir.x)));
    float patchN = wvNoise(wq * vec2(0.03, 0.07)) * 0.6
      + wvNoise(wq * vec2(0.09, 0.21) - vec2(0.0, t * 0.05)) * 0.4;
    float fleck = wvNoise(wq * vec2(0.21, 0.47) - vec2(t * 0.5, t * 0.15)) * 0.6
      + wvNoise(wq * vec2(0.53, 1.1) + vec2(t * 0.3, 0.0)) * 0.4;
    // Spilling on the crest, a fading lace behind it.
    float spill = smoothstep(0.6, 0.95, hgt) * smoothstep(0.4, 0.75, patchN + big * 0.2);
    float lace = exp(-since * 6.0) * smoothstep(0.0, 0.06, since) * smoothstep(0.42, 0.8, patchN + big * 0.15) * smoothstep(0.3, 0.75, fleck) * 0.4;
    // Streaks along the wind (gale foam): faint, broken, drifting with the swell.
    float streak = smoothstep(0.62, 0.9, wvNoise(wq * vec2(0.02, 0.22) + vec2(t * 0.3, 0.0)))
      * smoothstep(0.45, 0.8, wvNoise(wq * vec2(0.035, 0.06) + 9.1)) * smoothstep(0.25, 0.7, fleck) * 0.22;
    cap = clamp(max(spill * smoothstep(0.25, 0.7, fleck), lace) + streak, 0.0, 1.0) * farCap * uRough;
  }
  vec3 n = normalize(vec3(-g.x * 0.12, 1.0, -g.y * 0.12));
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 col = mix(uColor, uSky * 0.9, 0.1 + fres * 0.55);
  // The swell's shape in its colour: dark slate in the troughs, the crests' thin faces lit
  // through with the sea's own green.
  if (uRough > 0.0) {
    col *= 1.0 + 0.16 * hgt * uRough;
    col = mix(col, uColor * vec3(1.15, 1.55, 1.4) + vec3(0.0, 0.02, 0.015), smoothstep(0.45, 1.0, hgt) * 0.4 * uRough * (1.0 - fres));
  }
  vec3 h = normalize(uSunDir + v);
  float glint = pow(max(dot(n, h), 0.0), 220.0);
  col += uSun * glint * 1.4 * smoothstep(-0.05, 0.1, uSunDir.y);
  // Soft painted streaks: low-frequency brightness bands drifting with the ripples.
  col *= 0.96 + 0.06 * sin(p.x * 0.03 + p.y * 0.02 + g.x * 2.0);
  // The foam is only as bright as the sky over it: under a night sky (the moon counts as the
  // sun here) it is a pale glimmer, not paint.
  float capLight = clamp(dot(uSky, vec3(0.3, 0.59, 0.11)) * 2.0, 0.12, 1.0);
  col = mix(col, mix(uSky, vec3(1.0), 0.6) * capLight * (0.5 + 0.5 * smoothstep(-0.1, 0.3, uSunDir.y)), cap * 0.7);
  // Clear water (a lagoon) lets the seabed's own colours through where the view looks down
  // into it and turns to a mirror of the sky at grazing angles; 0 keeps the usual veil.
  float alpha = max(mix(0.86, mix(0.32, 0.94, fres), uClarity), cap * 0.95 * capLight);
  // A mirror (a flooded salt flat): the reflection pass's picture of the sky and everything
  // standing on the water, nudged by the ripples, strong even looking down (a film of water
  // over white salt) and near total at a grazing look. Mixed in after the fog and mist below:
  // the picture already carries the haze of its whole path, and fogging it again washed the
  // reflected islands out.
  vec3 refl = vec3(0.0);
  float mk = 0.0;
  if (uMirror > 0.0) {
    vec4 rp = uMirrorMatrix * vec4(vWorld.x + n.x * 6.0, vWorld.y, vWorld.z + n.z * 6.0, 1.0);
    refl = texture2DProj(tMirror, rp).rgb + uSun * glint * 1.4 * smoothstep(-0.05, 0.1, uSunDir.y);
    mk = uMirror * (0.62 + 0.38 * fres);
    alpha = mix(alpha, 0.97, mk * smoothstep(0.0, 0.25, fres + 0.1));
  }
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
  #include <fog_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistColor, mistAmount(vWorld));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, refl, mk);
}`;

/** One large plane at water level that follows the camera; lakes are wherever terrain dips below it. */
export class Water {
  readonly mesh: THREE.Mesh;
  private readonly u: Record<string, THREE.IUniform>;
  /** The calm sea: one quad. */
  private readonly flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  /** A heaving sea: rings round the camera, fine near it (made on first need). */
  private rings: THREE.BufferGeometry | null = null;

  constructor() {
    this.u = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uColor: { value: new THREE.Color() },
        uSky: { value: new THREE.Color() },
        uSun: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uClarity: { value: 0 },
        uRough: { value: 0 },
        uFar: { value: 900 },
      },
    ]);
    // Shared (not cloned by merge), so the level's mist and swell reach the water too.
    Object.assign(this.u, mistUniforms, mirrorUniforms, swellUniforms);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      fog: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(this.flat, mat);
    this.mesh.renderOrder = 1; // after terrain so the lakebed shows through near shores
  }

  /** `clarity`: 0 the usual painted veil, 1 glass-clear over the seabed (a level's choice).
   *  `rough`: 0 a calm sea, 1 swells and whitecaps (a level's choice). */
  update(day: DayCycle, cam: THREE.Camera, time: number, clarity = 0, rough = 0): void {
    const p = day.palette;
    this.u.uClarity.value = clarity;
    this.u.uRough.value = rough;
    this.u.uColor.value.copy(p.water);
    this.u.uSky.value.copy(p.skyHorizon);
    this.u.uSun.value.copy(p.sun);
    this.u.uSunDir.value.copy(day.sunDir);
    this.u.uTime.value = time;
    const size = Config.render.drawDistance * 2.2;
    const heave = rough > 0 && swellUniforms.uSwellAmp.value > 0;
    if (heave && !this.rings) this.rings = ringGeometry();
    const geo = heave ? this.rings! : this.flat;
    if (this.mesh.geometry !== geo) this.mesh.geometry = geo;
    this.u.uFar.value = Math.min(900, size * 0.4);
    this.mesh.scale.set(size, 1, size);
    this.mesh.position.set(cam.position.x, Config.world.waterLevel, cam.position.z);
  }
}

/** Rings of the heaving sea: from the centre out to radius 0.5, spaced wider as they go. */
const RINGS = 60;
const SPOKES = 128;
const GROW = 0.058;

function ringGeometry(): THREE.BufferGeometry {
  const pos = new Float32Array((RINGS * SPOKES + 1) * 3);
  const span = Math.exp(RINGS * GROW) - 1;
  let o = 3;
  for (let i = 1; i <= RINGS; i++) {
    const r = (0.5 * (Math.exp(i * GROW) - 1)) / span;
    for (let k = 0; k < SPOKES; k++) {
      const a = (k / SPOKES) * Math.PI * 2;
      pos[o++] = Math.cos(a) * r;
      pos[o++] = 0;
      pos[o++] = Math.sin(a) * r;
    }
  }
  const idx: number[] = [];
  for (let k = 0; k < SPOKES; k++) idx.push(0, 1 + ((k + 1) % SPOKES), 1 + k);
  for (let i = 0; i < RINGS - 1; i++)
    for (let k = 0; k < SPOKES; k++) {
      const a = 1 + i * SPOKES + k;
      const b = 1 + i * SPOKES + ((k + 1) % SPOKES);
      const c = a + SPOKES;
      const d = b + SPOKES;
      idx.push(a, b, c, b, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
