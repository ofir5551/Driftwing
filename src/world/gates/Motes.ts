import * as THREE from 'three';
import { Config } from '../../core/Config';
import { commitInstances } from '../instances';
import { hash2 } from '../noise';
import { AIR, airUniforms, WAYS } from './air';

/** m, the box round the eye the air's small things drift in. */
const BOX = [96, 50, 96] as const;
const MOST = 1400;

const vert = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uDrift; // how far the wind has carried them, and how far they have sunk
varying vec2 vOn;
varying vec4 vSeed;
varying float vFade;
flat varying int vWorld;
${WAYS}
uniform float uTime;
uniform float uDark[4];
void main() {
  const vec3 B = vec3(${BOX.map((v) => v.toFixed(1)).join(', ')});
  vSeed = aSeed;
  vec3 p = aSeed.xyz * B;
  p.xz += uDrift.xz * (0.8 + 0.4 * aSeed.w);
  p += vec3(sin(uTime * 0.9 + aSeed.w * 40.0), 0.0, cos(uTime * 0.7 + aSeed.w * 60.0)) * 1.6;
  // Whichever way they drift up or down, they are as many in every world.
  float sink = uDrift.y * (0.7 + 0.6 * aSeed.w);
  vec3 q = p;
  q.y -= sink;
  q = mod(q - cameraPosition + B * 0.5, B) - B * 0.5 + cameraPosition;
  float first;
  int w = worldAt(q, first);
  if (w == 2) {
    // Spores rise.
    vec3 up = p;
    up.y += sink * 0.6;
    up = mod(up - cameraPosition + B * 0.5, B) - B * 0.5 + cameraPosition;
    if (worldAt(up, first) == 2) q = up;
  }
  vWorld = w;
  float share = w == 0 ? 0.34 : w == 1 ? 0.14 : w == 2 ? 0.6 : 1.0;
  float size = w == 0 ? 0.17 : w == 1 ? 0.12 : w == 2 ? 0.2 : 0.15;
  size *= (0.7 + 0.7 * fract(aSeed.w * 17.0)) * step(aSeed.w, share);
  vec4 mv = viewMatrix * vec4(q, 1.0);
  vFade = smoothstep(2.0, 6.0, -mv.z) * smoothstep(${(BOX[0] / 2).toFixed(1)}, ${(BOX[0] / 2 - 12).toFixed(1)}, length(q - cameraPosition));
  vec2 o = position.xy;
  if (w == 0) {
    float spin = uTime * (1.0 + 2.0 * fract(aSeed.w * 9.0)) + aSeed.x * 20.0;
    o.y *= 0.35 + 0.65 * abs(sin(spin * 0.8));
    float c = cos(spin * 0.6), s = sin(spin * 0.6);
    o = mat2(c, s, -s, c) * o;
  }
  vOn = position.xy * 2.0;
  mv.xy += o * size * 2.0 * vFade;
  gl_Position = projectionMatrix * mv;
}`;

const frag = /* glsl */ `
varying vec2 vOn;
varying vec4 vSeed;
varying float vFade;
flat varying int vWorld;
${WAYS}
${AIR}
void main() {
  float r = length(vOn);
  float pick = fract(vSeed.w * 23.0);
  vec3 up = lightIn(vWorld, vec3(0.0, 1.0, 0.0), 1.0);
  vec3 c;
  float a = smoothstep(1.0, 0.4, r);
  if (vWorld == 0) {
    // Petals off the meadow; after dark, fireflies.
    float w = 0.62 * sqrt(max(0.0, 1.0 - vOn.y * vOn.y));
    float petal = step(abs(vOn.x), w);
    c = mix(vec3(1.0, 0.92, 0.94), vec3(1.0, 0.56, 0.62), pick) * up;
    float blink = smoothstep(0.1, 0.7, sin(uTime * (0.7 + vSeed.w) + vSeed.x * 50.0));
    c = mix(c, vec3(1.6, 1.4, 0.4), uDark[0]);
    a = mix(petal, a * blink, uDark[0]);
  } else if (vWorld == 1) {
    c = vec3(1.0) * up;
    a *= 0.5;
  } else if (vWorld == 2) {
    c = (pick < 0.5 ? vec3(0.3, 1.0, 1.1) : pick < 0.8 ? vec3(1.2, 0.45, 1.0) : vec3(1.2, 0.95, 0.5)) * 1.5;
    a = smoothstep(1.0, 0.0, r) * (0.55 + 0.45 * sin(uTime * (0.8 + pick) + vSeed.x * 40.0));
  } else {
    c = vec3(0.96, 0.98, 1.0) * up;
  }
  if (a < 0.03) discard;
  gl_FragColor = vec4(c, a * vFade);
  #include <colorspace_fragment>
}`;

/**
 * What drifts in the air round the eye: petals, spray, glowing spores, snow. One pool for all
 * four worlds, each mote dressed for the world it is seen in, so that before a ring snowflakes
 * blow about beyond its opening and petals on this side of it.
 */
export class Motes {
  readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly drift = new THREE.Vector3();

  constructor() {
    const g = new THREE.PlaneGeometry(1, 1);
    const seed = new Float32Array(MOST * 4);
    for (let k = 0; k < MOST; k++)
      seed.set([hash2(k, 1, 93), hash2(k, 2, 93), hash2(k, 3, 93), hash2(k, 4, 93)], k * 4);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...airUniforms, uDrift: { value: this.drift } },
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(g, this.material, MOST);
    commitInstances(this.mesh, MOST);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'gates-motes';
  }

  frame(dt: number): void {
    this.drift.x += dt * 2.9;
    this.drift.z += dt * 1.6;
    this.drift.y += dt * 2.2;
    const q = Math.min(1, Config.render.drawDistance / 1150);
    this.mesh.count = Math.min(MOST, Math.round(Config.gates.motes * q));
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}
