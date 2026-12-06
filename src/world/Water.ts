import * as THREE from 'three';
import { Config } from '../core/Config';
import type { DayCycle } from './DayCycle';
import { MIST_PARS, mistUniforms } from './Mist';
import { mirrorUniforms } from '../fx/Mirror';

const vert = /* glsl */ `
#include <fog_pars_vertex>
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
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
  // A rough sea (the Storm Coast): long swells rolling in under the ripples, steeper normals,
  // and whitecaps breaking on their crests in short-lived patches, combed by the wind.
  float cap = 0.0;
  if (uRough > 0.0) {
    float sw = p.x * 0.031 + p.y * 0.017 - t * 0.55;
    float sw2 = p.x * 0.012 - p.y * 0.027 - t * 0.37;
    g += vec2(0.031, 0.017) / 0.035 * cos(sw) * 0.9 * uRough;
    g += vec2(0.012, -0.027) / 0.03 * cos(sw2) * 0.6 * uRough;
    float crest = max(sin(sw), 0.0) * 0.6 + max(sin(sw2), 0.0) * 0.4;
    // Caps in small, short-lived patches combed out along the wind, fewer far off (they would
    // shimmer), dim in the dark.
    vec2 wq = vec2(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6);
    float patchN = wvNoise(wq * vec2(0.05, 0.14) + vec2(t * 0.11, -t * 0.07));
    float fleck = wvNoise(wq * vec2(0.22, 0.6) - vec2(t * 0.4, t * 0.2));
    float farCap = 1.0 - smoothstep(120.0, 420.0, distance(cameraPosition.xz, p));
    cap = smoothstep(0.7, 0.95, crest) * smoothstep(0.62, 0.82, patchN) * smoothstep(0.35, 0.7, fleck)
      * farCap * uRough;
  }
  vec3 n = normalize(vec3(-g.x * 0.12, 1.0, -g.y * 0.12));
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 col = mix(uColor, uSky * 0.9, 0.1 + fres * 0.55);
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
      },
    ]);
    // Shared (not cloned by merge), so the level's mist reaches the water too.
    Object.assign(this.u, mistUniforms, mirrorUniforms);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      fog: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat);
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
    this.mesh.scale.set(size, 1, size);
    this.mesh.position.set(cam.position.x, Config.world.waterLevel, cam.position.z);
  }
}
