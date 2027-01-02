import * as THREE from 'three';
import { Config } from '../../core/Config';
import { hash2 } from '../noise';
import { AIR_PARS, YEAR_PARS, yearUniforms } from './wool';

/** m, the box round the eye the air's small things drift in. */
const BOX = [90, 46, 90] as const;
const MOST = 1400;

const vert = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uDrift; // how far the wind has carried them, and how far they have sunk
uniform float uWoolTime;
uniform float uDark;
varying vec2 vAt;
varying float vKind;
varying float vSeason;
varying vec4 vSeed;
varying float vFade;
${YEAR_PARS}
void main() {
  const vec3 B = vec3(${BOX.map((v) => v.toFixed(1)).join(', ')});
  vSeed = aSeed;
  vec3 p = aSeed.xyz * B;
  p.xz += uDrift.xz * (0.8 + 0.4 * aSeed.w);
  p.y -= uDrift.y * (0.7 + 0.6 * aSeed.w);
  p += vec3(sin(uWoolTime * 0.9 + aSeed.w * 40.0), 0.0, cos(uWoolTime * 0.7 + aSeed.w * 60.0)) * 1.6;
  // Wrapped round the eye, so there are always as many.
  p = mod(p - cameraPosition + B * 0.5, B) - B * 0.5 + cameraPosition;
  vSeason = seasonAt(p.xz);
  float t = fract(vSeason + 0.125) * 4.0;
  vKind = floor(t);
  // One season's are gone before the next one's come.
  float here = smoothstep(0.02, 0.16, fract(t)) * smoothstep(0.98, 0.84, fract(t));
  // Summer has few (at night, fireflies); winter the most.
  float share = vKind < 0.5 ? 0.55 : vKind < 1.5 ? 0.16 : vKind < 2.5 ? 0.42 : 1.0;
  here *= step(aSeed.w, share);
  float size = vKind < 0.5 ? 0.24 : vKind < 1.5 ? mix(0.2, 0.3, uDark) : vKind < 2.5 ? 0.36 : 0.2;
  size *= 0.7 + 0.7 * fract(aSeed.w * 17.0);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float d = -mv.z;
  vFade = smoothstep(2.0, 5.0, d) * smoothstep(${(BOX[0] / 2).toFixed(1)}, ${(BOX[0] / 2 - 12).toFixed(1)}, length(p - cameraPosition));
  // Petals and leaves tumble; seeds and snow hang level.
  float spin = uWoolTime * (1.0 + 2.0 * fract(aSeed.w * 9.0)) + aSeed.x * 20.0;
  vec2 q = position.xy;
  if (vKind < 0.5 || (vKind > 1.5 && vKind < 2.5)) {
    q.y *= 0.35 + 0.65 * abs(sin(spin * 0.8));
    float c = cos(spin * 0.6), s = sin(spin * 0.6);
    q = mat2(c, s, -s, c) * q;
  }
  vAt = position.xy * 2.0;
  mv.xy += q * size * 2.0 * here * vFade;
  gl_Position = projectionMatrix * mv;
}`;

const frag = /* glsl */ `
uniform vec3 uSky;
uniform float uWoolTime;
varying vec2 vAt;
varying float vKind;
varying float vSeason;
varying vec4 vSeed;
varying float vFade;
${YEAR_PARS}
${AIR_PARS}
void main() {
  float r = length(vAt);
  vec3 c;
  float a = 1.0;
  float glow = 0.0;
  if (vKind < 0.5) {
    // A petal, notched at the end.
    float w = 0.62 * sqrt(max(0.0, 1.0 - vAt.y * vAt.y));
    if (abs(vAt.x) > w || (vAt.y > 0.72 && abs(vAt.x) < 0.16)) discard;
    c = mix(vec3(0.96, 0.5, 0.64), vec3(1.0, 0.86, 0.9), fract(vSeed.w * 23.0)) * (0.9 + 0.1 * vAt.y);
  } else if (vKind < 1.5) {
    // Dandelion down; after dark, fireflies.
    float ang = atan(vAt.y, vAt.x);
    float down = smoothstep(0.34, 0.1, abs(fract(ang * 1.4324) - 0.5)) * smoothstep(1.0, 0.5, r);
    a = mix(max(down * 0.7, smoothstep(0.28, 0.1, r)), smoothstep(1.0, 0.0, r), uDark);
    float blink = smoothstep(0.1, 0.7, sin(uWoolTime * (0.7 + vSeed.w) + vSeed.x * 50.0));
    a *= mix(1.0, blink, uDark);
    c = vec3(1.0, 0.99, 0.94);
    glow = uDark;
  } else if (vKind < 2.5) {
    // A leaf cut from felt, a stitch down its middle.
    float w = 0.66 * (1.0 - vAt.y * vAt.y) * (1.0 - 0.3 * vAt.y);
    if (abs(vAt.x) > w) discard;
    float h = fract(vSeed.w * 23.0);
    c = h < 0.34 ? vec3(0.72, 0.16, 0.04) : h < 0.7 ? vec3(0.88, 0.4, 0.05) : vec3(0.93, 0.62, 0.12);
    c *= 1.0 - 0.35 * smoothstep(0.12, 0.05, abs(vAt.x)) * step(0.4, fract(vAt.y * 3.0));
  } else {
    // Crocheted snowflakes, and plain fluff.
    float ang = atan(vAt.y, vAt.x) + vSeed.x * 6.0;
    float arm = abs(fract(ang / 1.0472) - 0.5);
    float lace = max(smoothstep(0.24, 0.12, arm * r * 1.8) * step(r, 0.95), smoothstep(0.1, 0.04, abs(r - 0.5)));
    a = mix(smoothstep(1.0, 0.35, r), lace, step(0.72, fract(vSeed.w * 31.0)));
    c = vec3(0.97, 0.985, 1.0);
  }
  if (a < 0.04) discard;
  vec3 col = mix(c * uSky * lightOf(vSeason), vec3(1.5, 1.25, 0.35) * 1.5, glow);
  gl_FragColor = vec4(col, a * vFade);
  #include <colorspace_fragment>
}`;

/**
 * What is in the air round the bird, by season: petals in spring, dandelion down in summer
 * (fireflies after dark), felt leaves in autumn, crocheted snowflakes in winter. One pool, moved
 * and told its season in the shader.
 */
export class Flurry {
  readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly drift = new THREE.Vector3();

  constructor() {
    const g = new THREE.PlaneGeometry(1, 1);
    const seed = new Float32Array(MOST * 4);
    for (let k = 0; k < MOST; k++)
      seed.set([hash2(k, 1, 91), hash2(k, 2, 91), hash2(k, 3, 91), hash2(k, 4, 91)], k * 4);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...yearUniforms,
        uDrift: { value: this.drift },
        uSky: { value: new THREE.Color(1, 1, 1) },
      },
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(g, this.material, MOST);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'quilt-flurry';
  }

  frame(dt: number, light: THREE.Color): void {
    this.drift.x += dt * 3.1;
    this.drift.z += dt * 1.7;
    this.drift.y += dt * 2.3;
    (this.material.uniforms.uSky.value as THREE.Color).copy(light);
    this.mesh.count = Math.min(MOST, Config.quilt.flurry);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}
