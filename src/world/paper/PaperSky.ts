import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';
import { PAINT_PARS, paintUniforms } from './paint';

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * viewMatrix * vec4(position * 10.0 + cameraPosition, 1.0);
  gl_Position = p.xyww;
}`;

const frag = /* glsl */ `
${PAINT_PARS}
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uFog;
uniform vec3 uSunCol;
uniform vec3 uSunDir;
uniform float uNight;
uniform vec3 uEye;
varying vec3 vDir;

float tri(float x) { return abs(fract(x) - 0.5) * 2.0; }

// A sheet's torn upper edge at azimuth a (whole turns only, so it closes on itself).
float edge(float a, float k) {
  return 0.55 * sin(a * (2.0 + k) + k * 2.7) + 0.3 * sin(a * (5.0 + 2.0 * k) + k * 5.1)
    + 0.15 * sin(a * (13.0 + k) + k * 1.3);
}
// A pleated ridge: how high it stands at azimuth a, and which way the pleat there faces.
float ridge(float a, float k, out float side) {
  float t = a / 6.28318;
  float n = 71.0 + k * 26.0;
  float c = floor(t * n);
  // Peaks and dips of uneven height, by a cell's own hash, wrapped round the sky.
  float h0 = fract(sin((mod(c, n) + k * 17.0) * 12.9898) * 43758.5453);
  float h1 = fract(sin((mod(c + 1.0, n) + k * 17.0) * 12.9898) * 43758.5453);
  float f = fract(t * n);
  float big = 0.45 + 0.55 * sin(a * (2.0 + k) + k * 2.0) * sin(a * 3.0 + k);
  side = h1 > h0 ? 1.0 : 0.0;
  return mix(h0, h1, f) * (0.45 + 0.55 * max(big, 0.0));
}

void main() {
  vec3 d = normalize(vDir);
  float e = d.y;
  float a = atan(d.x, d.z);
  // The sky is sheets of paper laid one behind another, each a step nearer the zenith's blue,
  // each throwing a soft shadow on the one behind it.
  vec3 c = uTop;
  float fib = texture2D(tFibre, vec2(a * 1.9, e * 2.6)).r - 0.5;
  for (int i = 5; i >= 1; i--) {
    float k = float(i);
    float at = 0.055 + 0.105 * (k - 1.0) + 0.012 * k * k + edge(a, k) * (0.018 + 0.009 * k);
    float w = fwidth(e) + 0.0015;
    float shade = exp(-max(e - at, 0.0) / (0.012 + 0.006 * k));
    c *= 1.0 - 0.1 * shade * step(at, e) * (1.0 - 0.6 * uNight);
    vec3 sheet = mix(uHorizon, uTop, pow((k - 0.6) / 5.0, 0.85));
    // The torn lip is paler.
    sheet *= 1.0 + 0.06 * exp(-max(at - e, 0.0) / 0.006);
    c = mix(c, sheet, smoothstep(at + w, at - w, e));
  }
  c *= 1.0 + fib * 0.06;

  // The sun (after dark the moon): a disc cut from bright paper, two rings of vellum round it.
  float s = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
  float aw = fwidth(s) + 0.0012;
  c = mix(c, mix(c, uSunCol, 0.3), smoothstep(0.235 + aw, 0.235 - aw, s));
  c = mix(c, mix(c, uSunCol, 0.45), smoothstep(0.145 + aw, 0.145 - aw, s));
  c *= 1.0 - 0.1 * exp(-max(s - 0.072, 0.0) / 0.01) * step(0.072, s);
  c = mix(c, uSunCol * mix(1.35, 1.15, uNight) + 0.12, smoothstep(0.072 + aw, 0.072 - aw, s));

  // Where the land under a part of the sky is painted, the colour soaks up into it.
  vec2 h = normalize(d.xz + 1e-4);
  float far = mix(640.0, 150.0, smoothstep(0.0, 0.75, e));
  vec4 lay = paintMap(uEye.xz + h * far) * 0.4;
  lay += paintMap(uEye.xz + h * far * 0.72 + h.yx * vec2(70.0, -70.0)) * 0.3;
  lay += paintMap(uEye.xz + h * far * 0.72 - h.yx * vec2(70.0, -70.0)) * 0.3;
  vec3 pig = lay.rgb / max(lay.a, 0.004);
  float wet = lay.a * smoothstep(0.95, 0.1, e);
  c = mix(c, c * (0.42 + 1.0 * pig * pig), wet * 0.5);

  // Pleated ranges on the horizon.
  for (int i = 2; i >= 1; i--) {
    float k = float(i);
    float side;
    float r = 0.02 + 0.062 * k * ridge(a, k, side);
    float w = fwidth(e) + 0.0008;
    vec3 rock = mix(uFog, uTop, 0.07 + 0.09 * (3.0 - k)) * (0.965 + 0.05 * side);
    rock = mix(rock, rock * (0.42 + 1.0 * pig * pig), lay.a * 0.6);
    rock = mix(rock, uFog, smoothstep(0.05, -0.07, e));
    c = mix(c, rock, smoothstep(r + w, r - w, e));
  }
  // Below them only the haze the land fades into (never seen but from high up).
  vec3 air = uFog * mix(vec3(1.0), 0.55 + 0.75 * pig * pig, lay.a * 0.6);
  c = mix(c, air, smoothstep(-0.04, -0.08, e));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/** The paper sky: torn sheets, a cut-out sun, pleated ranges, and colour soaking up from below. */
export class PaperSky {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...paintUniforms,
        uTop: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uFog: { value: new THREE.Color() },
        uSunCol: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uNight: { value: 0 },
        uEye: { value: new THREE.Vector3() },
      },
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), this.material);
    this.mesh.frustumCulled = false;
    // After the solid scenery, so the paint only runs where there is sky left to fill.
    this.mesh.renderOrder = 1;
    this.mesh.name = 'paper-sky';
  }

  frame(day: DayCycle, x: number, z: number): void {
    const u = this.material.uniforms;
    const pal = day.palette;
    u.uTop.value.copy(pal.skyTop);
    u.uHorizon.value.copy(pal.skyHorizon);
    u.uFog.value.copy(pal.fog);
    u.uSunCol.value.copy(pal.sun);
    u.uSunDir.value.copy(day.sunDir);
    u.uNight.value = smoothstep(0.4, 1, pal.stars);
    u.uEye.value.set(x, 0, z);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
