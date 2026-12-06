import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { hash2 } from '../noise';
import { MIST_PARS, mistUniforms } from '../Mist';
import { swellCount, swellSet, swellUniforms } from '../swell';
import { SURF_STRIDE, type CoastChunk } from './CoastScatter';

/** Most spray puffs alive at once. */
const CAP = 2400;
/** Most shoreline segments watched for crests. */
const SEGS = 6000;
/** Per segment: mid x, z, seaward normal x, z, cliff, length. */
const SEG = 6;

const vert = /* glsl */ `
#include <fog_pars_vertex>
uniform float uTime;
uniform vec2 uWind;
attribute vec4 aP;
attribute vec4 aV;
attribute vec4 aS;
varying vec2 vUv;
varying float vA;
varying float vH;
varying float vSeed;
varying vec3 vPos;
void main() {
  float age = uTime - aP.w;
  float life = aV.w;
  if (age < 0.0 || age > life) {
    gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
    return;
  }
  // Thrown up fast, it hangs and slows (the air holds it), then sinks back; the wind takes
  // it as it hangs. Low puffs (aS.w) are the boil spreading out over the water at the foot.
  float up = 1.0 - exp(-age / 0.55);
  float y = aV.z * up - 0.5 * 2.6 * age * age;
  vec3 c = vec3(aP.x + aV.x * (1.0 - exp(-age / 0.9)), aP.y + max(y, -2.0), aP.z + aV.y * (1.0 - exp(-age / 0.9)));
  c.xz += uWind * age * (0.35 + 0.4 * up);
  float size = mix(aS.x, aS.y, 1.0 - exp(-age / 0.9));
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 upv = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  // Rising spray stretches up; the boil spreads flat.
  vec3 wp = c + (right * position.x * (aS.w > 0.5 ? 1.25 : 0.85) + upv * position.y * (aS.w > 0.5 ? 0.6 : 1.3)) * size;
  vPos = wp;
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float dist = -mvPosition.z;
  vUv = uv;
  vSeed = aS.z;
  vH = clamp(position.y + 0.5, 0.0, 1.0);
  // In quickly, thinning as it spreads, gone by the end; never a sheet over the lens.
  vA = smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(life * 0.45, life, age))
     * smoothstep(size * 0.8, size * 2.5, dist);
  #include <fog_vertex>
}`;

const frag = /* glsl */ `
#include <fog_pars_fragment>
${MIST_PARS}
uniform vec3 uLit;
uniform vec3 uShade;
uniform float uOpacity;
varying vec2 vUv;
varying float vA;
varying float vH;
varying float vSeed;
varying vec3 vPos;
float crHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float crNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(crHash(i), crHash(i + vec2(1.0, 0.0)), u.x),
             mix(crHash(i + vec2(0.0, 1.0)), crHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 c = vUv - 0.5;
  // A billow with a torn edge: noise eats into the disc.
  float n = crNoise(vUv * 4.0 + vSeed * 17.0) * 0.6 + crNoise(vUv * 9.0 - vSeed * 5.0) * 0.4;
  float a = smoothstep(0.5, 0.12, length(c) + (n - 0.5) * 0.35) * vA * uOpacity;
  if (a < 0.01) discard;
  vec3 col = mix(uShade, uLit, smoothstep(0.1, 0.9, vH * 0.6 + n * 0.5));
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
  #include <fog_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistColor, mistAmount(vPos));
}`;

/**
 * The spray a storm's swell throws up the cliffs: when a crest reaches the foot of a wall
 * that faces it, white water erupts up the face along the stretch it hits (the sets' big
 * waves highest, tens of metres up the tallest walls), hangs, blows downwind and falls back,
 * while a boil spreads out over the water at the foot. Puffs are placed on the GPU from their
 * birth; the CPU only watches the shore for crests and writes new puffs into a ring.
 */
export class Crashes {
  readonly mesh: THREE.Mesh;
  private readonly aP = new Float32Array(CAP * 4);
  private readonly aV = new Float32Array(CAP * 4);
  private readonly aS = new Float32Array(CAP * 4);
  private readonly seg = new Float32Array(SEGS * SEG);
  private readonly last = new Float64Array(SEGS);
  private segs = 0;
  private head = 0;
  private lo = CAP;
  private hi = -1;
  private spawned = 0;
  private readonly u: Record<string, THREE.IUniform>;

  constructor() {
    this.aP.fill(0);
    for (let i = 0; i < CAP; i++) this.aP[i * 4 + 3] = -1e9;
    const g = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('uv', quad.getAttribute('uv'));
    g.setIndex(quad.getIndex());
    for (const [name, arr] of [
      ['aP', this.aP],
      ['aV', this.aV],
      ['aS', this.aS],
    ] as const)
      g.setAttribute(
        name,
        new THREE.InstancedBufferAttribute(arr, 4).setUsage(THREE.DynamicDrawUsage),
      );
    g.instanceCount = CAP;
    this.u = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uWind: { value: new THREE.Vector2() },
        uLit: { value: new THREE.Color() },
        uShade: { value: new THREE.Color() },
        uOpacity: { value: 0.85 },
      },
    ]);
    Object.assign(this.u, mistUniforms);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: vert,
        fragmentShader: frag,
        transparent: true,
        fog: true,
        depthWrite: false,
      }),
    );
    this.mesh.name = 'crashes';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** Watch the shore of the chunks within reach of (px, pz): the walls a crest can hit. */
  rebuild(items: readonly CoastChunk[], px: number, pz: number, time: number): void {
    const reach = Config.coast.crashRange + Config.world.chunkSize;
    const S = this.seg;
    let n = 0;
    for (const c of items) {
      const dx = c.ox + Config.world.chunkSize / 2 - px;
      const dz = c.oz + Config.world.chunkSize / 2 - pz;
      if (dx * dx + dz * dz > reach * reach) continue;
      const F = c.surf;
      for (let k = 0; k < F.length && n < SEGS; k += SURF_STRIDE) {
        const cliff = F[k + 6];
        if (cliff < 10) continue;
        const o = n * SEG;
        S[o] = (F[k] + F[k + 2]) / 2;
        S[o + 1] = (F[k + 1] + F[k + 3]) / 2;
        S[o + 2] = F[k + 4];
        S[o + 3] = F[k + 5];
        S[o + 4] = cliff;
        S[o + 5] = Math.hypot(F[k + 2] - F[k], F[k + 3] - F[k + 1]);
        // Start counting from the wave now arriving (a refill never fires a backlog).
        this.last[n] = Math.floor(swellCount(S[o], S[o + 1], time));
        n++;
      }
    }
    this.segs = n;
  }

  frame(time: number, camX: number, camZ: number, windX: number, windZ: number): void {
    const K = Config.coast;
    const S = this.seg;
    const dir = swellUniforms.uSwellDir.value;
    const range = Math.min(K.crashRange, Config.render.drawDistance * 0.8);
    const share = Math.max(0.35, Config.render.coverDensity) * K.crash;
    for (let i = 0; i < this.segs; i++) {
      const o = i * SEG;
      const mx = S[o];
      const mz = S[o + 1];
      const n = Math.floor(swellCount(mx, mz, time));
      if (n <= this.last[i]) continue;
      this.last[i] = n;
      const dx = mx - camX;
      const dz = mz - camZ;
      if (dx * dx + dz * dz > range * range || share <= 0) continue;
      // Head on to the swell it throws high; along it, hardly at all.
      const facing = -(S[o + 2] * dir.x + S[o + 3] * dir.y);
      const s = swellSet(n, mx, mz) * smoothstep(0.05, 0.6, facing) * smoothstep(12, 60, S[o + 4]);
      if (s < 0.12) continue;
      const want = s * S[o + 5] * K.crashDensity * share;
      let count = Math.floor(want);
      if (hash2(i, n, 77) < want - count) count++;
      for (let c = 0; c < count; c++) this.puff(i, n, c, s, time);
    }
    this.flush();
    const u = this.u;
    u.uTime.value = time;
    u.uWind.value.set(windX, windZ);
  }

  /** One puff of segment i's crash by wave n. */
  private puff(i: number, n: number, c: number, s: number, time: number): void {
    const K = Config.coast;
    const S = this.seg;
    const o = i * SEG;
    const nx = S[o + 2];
    const nz = S[o + 3];
    const h0 = hash2(i * 7 + c, n, 501);
    const h1 = hash2(i * 7 + c, n, 502);
    const h2 = hash2(i * 7 + c, n, 503);
    const h3 = hash2(i * 7 + c, n, 504);
    const along = (h0 - 0.5) * S[o + 5];
    const low = h3 < 0.3;
    const k = this.head;
    this.head = (k + 1) % CAP;
    this.lo = Math.min(this.lo, k);
    this.hi = Math.max(this.hi, k);
    this.spawned++;
    const P = this.aP;
    const V = this.aV;
    const Z = this.aS;
    const q = k * 4;
    P[q] = S[o] - nz * along + nx * 2;
    P[q + 1] = 0.5;
    P[q + 2] = S[o + 1] + nx * along + nz * 2;
    P[q + 3] = time + h1 * 0.25;
    const out = low ? 8 + 14 * h2 : 2 + 7 * h2;
    V[q] = nx * out;
    V[q + 1] = nz * out;
    const top = Math.min(S[o + 4] * 0.6, K.crashHeight);
    V[q + 2] = low ? 2 + 4 * h1 : top * (0.45 + 0.55 * s) * (0.3 + 0.8 * h2 * h2 + 0.2 * h1);
    V[q + 3] = low ? 3 + 1.5 * h0 : 3.5 + 2 * h0;
    const size = low ? 6 + 5 * h1 : 3.5 + 4 * h1;
    Z[q] = size * 0.6;
    Z[q + 1] = size * (low ? 2.2 : 2.4) * (0.6 + 0.6 * s);
    Z[q + 2] = h3;
    Z[q + 3] = low ? 1 : 0;
  }

  private flush(): void {
    if (this.hi < this.lo) return;
    const g = this.mesh.geometry;
    for (const name of ['aP', 'aV', 'aS']) {
      // Ranges add up until the next upload (which clears them): a frame not drawn loses none.
      const a = g.getAttribute(name) as THREE.InstancedBufferAttribute;
      a.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4);
      a.needsUpdate = true;
    }
    this.lo = CAP;
    this.hi = -1;
  }

  /** The foam's colours in this light (from the surf). */
  light(lit: THREE.Color, shade: THREE.Color): void {
    this.u.uLit.value.copy(lit);
    this.u.uShade.value.copy(shade);
  }

  /** Puffs written so far (tests and the debug read-out). */
  get count(): number {
    return this.spawned;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
