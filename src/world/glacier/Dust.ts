import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';
import { mulberry32 } from '../noise';

/** m: the box round the camera the crystals wrap in. */
const RANGE = 64;

const vert = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uCam;
uniform float uTime;
uniform float uSize;
varying float vA;
varying vec2 vUv;

void main() {
  float s = aSeed.w * 97.0;
  // Each crystal drifts down slowly on the air, sliding with the breeze, wrapping round the
  // camera in a box so there are always some about the bird.
  vec3 anchor = aSeed.xyz * ${RANGE.toFixed(1)};
  anchor += vec3(uTime * 0.7, -uTime * (0.25 + 0.3 * aSeed.w), uTime * 0.25);
  anchor += vec3(sin(uTime * 0.3 + s), 0.0, cos(uTime * 0.27 + s * 0.6)) * 1.5;
  vec3 rel = mod(anchor - uCam + ${(RANGE / 2).toFixed(1)}, ${RANGE.toFixed(1)}) - ${(RANGE / 2).toFixed(1)};
  vec3 pos = uCam + rel;
  float fade = 1.0 - smoothstep(${(RANGE * 0.28).toFixed(1)}, ${(RANGE * 0.48).toFixed(1)}, length(rel));
  // A plate of ice turning as it falls: it flashes when its face comes round to the sun and
  // the eye, a brief star, then goes dark.
  float turn = sin(uTime * (0.8 + aSeed.z * 1.6) + s);
  float flash = pow(max(turn, 0.0), 30.0);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float size = uSize * (0.5 + 1.1 * flash);
  vec3 wp = pos + (right * position.x + up * position.y) * size;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  vUv = position.xy;
  vA = fade * (0.12 + flash) * smoothstep(1.5, 4.0, length(rel));
}`;

const frag = /* glsl */ `
uniform vec3 uColor;
uniform float uShow;
varying float vA;
varying vec2 vUv;
void main() {
  // A tiny four-pointed star.
  float r = length(vUv);
  float star = max(1.0 - smoothstep(0.0, 0.1, abs(vUv.x)) , 1.0 - smoothstep(0.0, 0.1, abs(vUv.y)));
  float a = vA * uShow * (smoothstep(1.0, 0.0, r) * 0.6 + star * smoothstep(1.0, 0.3, r) * 0.6);
  if (a <= 0.004) discard;
  gl_FragColor = vec4(uColor * a, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * Diamond dust: tiny plates of ice drifting down through the clear polar air round the bird,
 * each flashing like a star as it turns to the sun (HDR, so bloom catches it). A few hundred
 * in a box that wraps round the camera; brightest with the sun low, faint by moonlight. One
 * additive draw, all motion in the shader.
 */
export class Dust {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly max: number;

  constructor(seed: number, count = Config.glacier.dust) {
    const n = (this.max = count);
    const rand = mulberry32(seed * 37 + 11);
    const quad = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1];
    const pos = new Float32Array(n * 6 * 3);
    const sd = new Float32Array(n * 6 * 4);
    for (let i = 0; i < n; i++) {
      const s = [rand(), rand(), rand(), rand()];
      for (let v = 0; v < 6; v++) {
        pos.set([quad[v * 2], quad[v * 2 + 1], 0], (i * 6 + v) * 3);
        sd.set(s, (i * 6 + v) * 4);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 4));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uCam: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uSize: { value: 0.16 },
        uColor: { value: new THREE.Color() },
        uShow: { value: 1 },
      },
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'diamond-dust';
    const u = this.material.uniforms;
    this.mesh.onBeforeRender = (_r, _s, camera) => {
      u.uCam.value.copy(camera.position);
    };
  }

  frame(time: number, day: DayCycle): void {
    const u = this.material.uniforms;
    u.uTime.value = time;
    const p = day.palette;
    const night = smoothstep(0.3, 0.8, p.stars);
    // Brightest when the sun is low (the dust lights up against it), dimmer by moonlight.
    const low = 1 - smoothstep(0.25, 0.7, day.sunDir.y);
    u.uShow.value = Config.glacier.glints * (night > 0.5 ? 0.45 : 0.6 + 0.4 * low);
    u.uColor.value
      .copy(p.sun)
      .lerp(WHITE, 0.4)
      .multiplyScalar(night > 0.5 ? 1.6 : 3.2);
    const share = Math.max(0.3, Config.render.coverDensity);
    this.mesh.geometry.setDrawRange(0, Math.floor(this.max * share) * 6);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

const WHITE = new THREE.Color('#ffffff');
