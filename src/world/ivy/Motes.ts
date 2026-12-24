import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';
import { mulberry32 } from '../noise';

/** m: the box round the camera the motes wrap in. */
const RANGE = 70;

const vert = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uCam;
uniform float uTime;
uniform float uGround;
uniform vec2 uSlope;
uniform float uNight;
uniform float uSize;
uniform vec4 uSwarm;
varying float vA;
varying vec2 vUv;
varying float vBlink;

void main() {
  float s = aSeed.w * 97.0;
  vec3 pos;
  float fade;
  if (uSwarm.w > 0.5) {
    // Anchored: a swarm round a ring (the home pool), heights low over the water.
    float a = aSeed.x * 6.2831853 + uTime * 0.02 * (aSeed.z - 0.5);
    float r = uSwarm.z * (0.35 + 0.75 * aSeed.y);
    pos = vec3(uSwarm.x + sin(a) * r, 0.6 + aSeed.z * 6.0, uSwarm.y + cos(a) * r);
    fade = 1.0;
  } else {
    vec2 anchor = aSeed.xy * ${RANGE.toFixed(1)};
    vec2 rel = mod(anchor - uCam.xz + ${(RANGE / 2).toFixed(1)}, ${RANGE.toFixed(1)}) - ${(RANGE / 2).toFixed(1)};
    // Seeds ride the breeze high and slow; fireflies hang low over the grass.
    float lift = mix(2.0 + aSeed.z * 16.0, 0.6 + aSeed.z * 5.0, uNight);
    pos = vec3(uCam.x + rel.x, uGround + dot(uSlope, rel) + lift, uCam.z + rel.y);
    fade = 1.0 - smoothstep(${(RANGE * 0.3).toFixed(1)}, ${(RANGE * 0.48).toFixed(1)}, length(rel));
  }
  // Wander: a slow drift (seeds on the wind) or a lazy loop (fireflies).
  pos += vec3(sin(uTime * 0.31 + s), sin(uTime * 0.23 + s * 1.7) * 0.6, cos(uTime * 0.27 + s * 0.6)) * mix(2.2, 1.2, uNight);
  pos.x += mix(mod(uTime * 0.9 + s, 14.0) - 7.0, 0.0, uNight);
  vBlink = mix(0.6 + 0.4 * sin(uTime * 2.0 + s), smoothstep(0.55, 1.0, sin(uTime * (0.7 + aSeed.z) + s)), uNight);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = pos + (right * position.x + up * position.y) * uSize;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  vUv = position.xy;
  vA = fade * smoothstep(2.0, 5.0, distance(wp, cameraPosition));
}`;

const frag = /* glsl */ `
uniform vec3 uColor;
uniform float uShow;
varying float vA;
varying vec2 vUv;
varying float vBlink;
void main() {
  float r = length(vUv);
  float a = vA * uShow * vBlink * smoothstep(1.0, 0.0, r) * smoothstep(1.0, 0.25, r);
  if (a <= 0.004) discard;
  gl_FragColor = vec4(uColor * a, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * What drifts in the air of the empty city: by day seeds and fluff on the breeze, catching
 * the sun; after dark fireflies, low over the grass, blinking (HDR, so they bloom). A few
 * hundred in a box that wraps round the camera, held over the ground under it, fading out as
 * the camera climbs; or, anchored (`swarm`), a cloud of fireflies round the home pool that
 * only comes out at night. One additive draw, all motion in the shader.
 */
export class Motes {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly max: number;
  private height = 0;

  constructor(
    seed: number,
    private readonly ground: (x: number, z: number) => number,
    /** Anchored round a pool: centre and radius (fireflies only, by night). */
    private readonly swarm: { x: number; z: number; r: number } | null = null,
    count = Config.ivy.motes,
    /** Brightness of the fireflies after dark (live: a getter onto the level's Config). */
    private readonly fireflies: () => number = () => Config.ivy.fireflies,
  ) {
    const n = (this.max = count);
    const rand = mulberry32(seed * 31 + (swarm ? 5 : 3));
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
        uGround: { value: 0 },
        uSlope: { value: new THREE.Vector2() },
        uNight: { value: 0 },
        uSize: { value: 0.3 },
        uSwarm: {
          value: new THREE.Vector4(swarm?.x ?? 0, swarm?.z ?? 0, swarm?.r ?? 0, swarm ? 1 : 0),
        },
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
    this.mesh.name = swarm ? 'fireflies-pool' : 'motes';
    const u = this.material.uniforms;
    this.mesh.onBeforeRender = (_r, _s, camera) => {
      const c = camera.position;
      u.uCam.value.copy(c);
      const g0 = this.ground(c.x, c.z);
      const e = 8;
      u.uGround.value = g0;
      u.uSlope.value.set(
        (this.ground(c.x + e, c.z) - g0) / e,
        (this.ground(c.x, c.z + e) - g0) / e,
      );
      this.height = c.y - g0;
    };
  }

  frame(time: number, day: DayCycle): void {
    const u = this.material.uniforms;
    u.uTime.value = time;
    const p = day.palette;
    const night = smoothstep(0.3, 0.8, p.stars);
    u.uNight.value = night;
    const lit = smoothstep(-0.02, 0.25, day.sunDir.y);
    if (this.swarm) {
      // Only fireflies, only after dark.
      u.uShow.value = night * this.fireflies();
      u.uSize.value = 0.32;
      u.uColor.value.setRGB(3.2, 3.6, 1.1);
      return;
    }
    const near = 1 - smoothstep(30, 80, this.height);
    // Day: pale fluff lit by the sun (faint); night: fireflies, HDR so they bloom.
    u.uShow.value = near * Math.max(night * this.fireflies(), (1 - night) * lit * 0.45);
    u.uSize.value = night > 0.5 ? 0.28 : 0.2;
    if (night > 0.5) u.uColor.value.setRGB(2.6, 3.0, 0.9);
    else u.uColor.value.copy(p.sun).multiplyScalar(0.9);
    const share = Math.max(0.3, Config.render.coverDensity);
    this.mesh.geometry.setDrawRange(0, Math.floor(this.max * share) * 6);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
