import * as THREE from 'three';
import { Config } from '../../core/Config';
import { clamp, smoothstep } from '../../core/math';
import { mulberry32 } from '../noise';
import type { HollowLayout } from './HollowLayout';
import { HAZE_PARS, paintUniforms } from './paint';
import type { Pearls, Shower } from './Pearls';
import { AROUND, RADIUS } from './roll';

/** Pearls drawn at once, and showers still falling or arched over. */
const PEARLS = 7;
const SHOWERS_SEEN = 3;
const DROPS = 3000;

const u = {
  /** Day's light on the land, for what is seen in a pearl. */
  uLight: { value: new THREE.Color(1, 1, 1) },
};

/**
 * Everything on the axis is drawn where it is, in plain space: nothing there needs rolling.
 * So these must never be given the land's bend.
 */
const plain = <T extends THREE.Material>(m: T): T => {
  m.userData.unrolled = true;
  return m;
};

const pearlVert = /* glsl */ `
uniform float uTime;
uniform float uSeed;
varying vec3 vN;
varying vec3 vP;
void main() {
  vec3 n = normalize(position);
  // It trembles, slowly, as a great drop does that nothing holds.
  float w = sin(n.x * 2.6 + uTime * 1.1 + uSeed) * sin(n.y * 2.2 - uTime * 0.9) * 0.6
    + sin(n.z * 3.4 + uTime * 1.5 + uSeed * 2.0) * 0.4 + sin(n.y * 5.0 + n.x * 4.0 + uTime * 2.1) * 0.22;
  vec3 p = position * (1.0 + 0.045 * w);
  vN = normalize(n - 0.07 * vec3(cos(n.x * 2.6 + uTime * 1.1 + uSeed), cos(n.y * 5.0 + uTime * 2.1), cos(n.z * 3.4 + uTime * 1.5)));
  vec4 q = modelMatrix * vec4(p, 1.0);
  vP = q.xyz;
  gl_Position = projectionMatrix * viewMatrix * q;
}`;

const pearlFrag = /* glsl */ `
uniform sampler2D tNoise;
uniform float uTime;
uniform float uDark;
uniform vec3 uLight;
varying vec3 vN;
varying vec3 vP;
${HAZE_PARS}
// The valley seen from its middle, in direction d: bright at the ends, green all round.
vec3 valley(vec3 d) {
  float a = atan(d.x, -d.y) / 6.2831853;
  float l = d.z / max(length(d.xy), 0.08);
  vec4 t = texture2D(tNoise, vec2(a * 4.0, l * 0.64));
  vec3 c = mix(vec3(0.16, 0.42, 0.12), vec3(0.62, 0.56, 0.18), smoothstep(0.35, 0.7, t.r));
  c = mix(c, vec3(0.06, 0.26, 0.55), smoothstep(0.045, 0.02, min(abs(a), 0.5 - abs(a))));
  c *= uLight;
  c += vec3(1.0, 0.55, 0.2) * step(0.9, t.a) * uDark;
  return mix(c, hazeAt(d), smoothstep(0.5, 0.93, abs(d.z)));
}
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(vP - cameraPosition);
  if (dot(n, v) > 0.0) n = -n;
  float f = 1.0 - max(dot(-v, n), 0.0);
  // Through the water everything is upside down, and a little of each colour bent its own way.
  vec3 c;
  vec3 off = n - dot(n, v) * v;
  c.r = valley(normalize(v * 0.6 - off * 1.5)).r;
  c.g = valley(normalize(v * 0.6 - off * 1.62)).g;
  c.b = valley(normalize(v * 0.6 - off * 1.74)).b;
  c = c * vec3(0.82, 0.98, 1.08) + vec3(0.015, 0.05, 0.08);
  vec3 r = reflect(v, n);
  c = mix(c, valley(r) * 1.1 + uGlow * 0.05, 0.06 + 0.85 * pow(f, 3.0));
  c += uGlow * (pow(max(dot(r, uSunAt), 0.0), 60.0) * 2.4 + pow(f, 2.2) * 0.34);
  // A second gleam, off the other end.
  c += vec3(0.8, 0.9, 1.0) * pow(max(dot(r, normalize(vec3(0.3, 0.5, -0.8))), 0.0), 90.0) * (0.9 - 0.5 * uDark);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

const rainVert = /* glsl */ `
attribute vec4 aDrop;
uniform float uAxis;
uniform float uSince;
uniform float uZ;
uniform float uOn;
uniform float uThick;
varying float vFade;
varying vec2 vUv;
void main() {
  const float R = ${RADIUS.toFixed(3)};
  vUv = position.xy;
  // aDrop: where round the valley, where along, when it starts, how fast it falls.
  float since = uSince - aDrop.z * 4.6;
  float v = 46.0 + 60.0 * aDrop.w;
  float r = 14.0 + since * v + 9.0 * since * since;
  float a = (aDrop.x * ${AROUND.toFixed(1)} - uAxis) / R;
  float z = uZ + (uOn + aDrop.y * 290.0) * smoothstep(0.0, R * 0.8, r);
  vec3 out_ = vec3(sin(a), -cos(a), 0.0);
  vec3 p = vec3(uAxis, R, z) + out_ * (r + position.y * (2.4 + 0.05 * v));
  vec3 to = p - cameraPosition;
  float d = length(to);
  vec3 side = normalize(cross(out_, to));
  // (Never thinner than a hair on the screen: it would only flicker.)
  float w = max(0.06, d * 0.0017) * uThick;
  p += side * position.x * w;
  vFade = step(0.0, since) * step(r, R - 2.0) * smoothstep(4.0, 16.0, d) * (1.0 - smoothstep(300.0, 620.0, d));
  gl_Position = vFade > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const rainFrag = /* glsl */ `
uniform vec3 uLight;
uniform vec3 uGlow;
uniform float uDark;
varying float vFade;
varying vec2 vUv;
void main() {
  float a = (1.0 - abs(vUv.x)) * smoothstep(0.5, -0.5, vUv.y) * smoothstep(-0.5, -0.38, vUv.y);
  gl_FragColor = vec4(mix(vec3(0.86, 0.94, 1.0) * (0.5 + uLight * 0.6), vec3(0.5, 0.62, 0.95), uDark) + uGlow * 0.12, a * vFade * 0.7);
  #include <colorspace_fragment>
}`;

const bowVert = /* glsl */ `
varying vec2 vAt;
varying vec3 vP;
void main() {
  vAt = position.xy;
  vec4 q = modelMatrix * vec4(position, 1.0);
  vP = q.xyz;
  gl_Position = projectionMatrix * viewMatrix * q;
}`;

const bowFrag = /* glsl */ `
uniform float uStrength;
uniform float uGrown;
uniform vec3 uGlow;
varying vec2 vAt;
varying vec3 vP;
void main() {
  float t = (length(vAt) - 124.0) / 32.0;
  vec3 c = clamp(vec3(
    smoothstep(0.42, 0.9, t) + 0.55 * smoothstep(0.16, 0.0, t),
    smoothstep(0.16, 0.5, t) * smoothstep(1.0, 0.56, t) * 1.05,
    smoothstep(0.62, 0.2, t)), 0.0, 1.0);
  float band = smoothstep(0.0, 0.16, t) * smoothstep(1.0, 0.8, t);
  // It closes round the valley from below, both ways at once.
  float a = abs(atan(vAt.x, -vAt.y)) / 3.1415927;
  float grown = smoothstep(uGrown, uGrown - 0.12, a);
  // (One flown through thins before the eye.)
  float near_ = smoothstep(14.0, 70.0, distance(vP, cameraPosition));
  gl_FragColor = vec4(c * (0.55 + 0.6 * uGlow), 1.0) * (band * grown * uStrength * near_);
  #include <colorspace_fragment>
}`;

const threadVert = /* glsl */ `
varying float vD;
varying float vAcross;
varying float vZ;
void main() {
  vec4 q = modelMatrix * vec4(0.0, 0.0, position.z, 1.0);
  vec3 to = q.xyz - cameraPosition;
  vec3 side = cross(vec3(0.0, 0.0, 1.0), to);
  side /= max(length(side), 0.01);
  vD = length(to);
  vAcross = position.x;
  vZ = q.z;
  q.xyz += side * position.x * max(0.1, vD * 0.0016);
  gl_Position = projectionMatrix * viewMatrix * q;
}`;

const threadFrag = /* glsl */ `
uniform vec3 uGlow;
uniform float uTime;
uniform float uThread;
uniform float fogFar_;
varying float vD;
varying float vAcross;
varying float vZ;
void main() {
  float run = 0.55 + 0.45 * sin(vZ * 0.045 - uTime * 1.6);
  float a = (1.0 - vAcross * vAcross) * smoothstep(20.0, 80.0, vD) * (1.0 - smoothstep(fogFar_ * 0.3, fogFar_ * 0.9, vD));
  gl_FragColor = vec4((vec3(0.55, 0.62, 0.7) + uGlow) * a * run * uThread * 0.5, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * What hangs in the middle of the valley: the pearls on their thread of light, the rain a burst
 * one lets fall every way at once, and the rainbow it leaves, which here is a whole ring.
 */
export class Middle {
  readonly group = new THREE.Group();
  private readonly globe = new THREE.IcosahedronGeometry(1, 5);
  private readonly pearls: THREE.Mesh[] = [];
  private readonly pearlMats: THREE.ShaderMaterial[] = [];
  private readonly rains: THREE.Mesh[] = [];
  private readonly bows: THREE.Mesh[] = [];
  private readonly thread: THREE.Mesh;
  private readonly drop = new THREE.InstancedBufferGeometry();
  private readonly ring = new THREE.RingGeometry(124, 156, 128, 1);
  private readonly strand = new THREE.PlaneGeometry(2, 1, 1, 64).rotateX(Math.PI / 2);
  private readonly mats: THREE.ShaderMaterial[] = [];

  constructor(
    private readonly L: HollowLayout,
    private readonly P: Pearls,
  ) {
    const shader = (
      vertexShader: string,
      fragmentShader: string,
      own: Record<string, THREE.IUniform>,
      o: Partial<THREE.ShaderMaterialParameters> = {},
    ): THREE.ShaderMaterial => {
      const m = plain(new THREE.ShaderMaterial({ vertexShader, fragmentShader, ...o }));
      Object.assign(m.uniforms, paintUniforms, u, own);
      this.mats.push(m);
      return m;
    };
    for (let k = 0; k < PEARLS; k++) {
      const m = shader(pearlVert, pearlFrag, { uSeed: { value: 0 } });
      const mesh = new THREE.Mesh(this.globe, m);
      mesh.frustumCulled = false;
      mesh.name = 'hollow-pearl';
      this.pearls.push(mesh);
      this.pearlMats.push(m);
    }
    this.drop.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, -1, 0.5, 0], 3),
    );
    this.drop.setIndex([0, 1, 2, 0, 2, 3]);
    const r = mulberry32(77);
    const d = new Float32Array(DROPS * 4);
    for (let k = 0; k < DROPS; k++)
      // (Half of them at the burst itself, the rest drip after.)
      d.set([r(), r() * 2 - 1, k % 2 ? r() * 0.08 : r(), r()], k * 4);
    this.drop.setAttribute('aDrop', new THREE.InstancedBufferAttribute(d, 4));
    this.drop.instanceCount = DROPS;
    const clear = { transparent: true, depthWrite: false, side: THREE.DoubleSide } as const;
    for (let k = 0; k < SHOWERS_SEEN; k++) {
      const rain = new THREE.Mesh(
        this.drop,
        shader(
          rainVert,
          rainFrag,
          { uSince: { value: 0 }, uZ: { value: 0 }, uOn: { value: 0 }, uThick: { value: 1 } },
          clear,
        ),
      );
      rain.name = 'hollow-rain';
      rain.renderOrder = 5;
      const bow = new THREE.Mesh(
        this.ring,
        shader(
          bowVert,
          bowFrag,
          { uStrength: { value: 0 }, uGrown: { value: 0 } },
          { ...clear, blending: THREE.AdditiveBlending },
        ),
      );
      bow.name = 'hollow-rainbow';
      bow.renderOrder = 3;
      this.rains.push(rain);
      this.bows.push(bow);
    }
    this.thread = new THREE.Mesh(
      this.strand,
      shader(
        threadVert,
        threadFrag,
        { uThread: { value: 1 }, fogFar_: { value: 1000 } },
        { ...clear, blending: THREE.AdditiveBlending },
      ),
    );
    this.thread.name = 'hollow-thread';
    this.thread.renderOrder = 3;
    for (const m of [...this.rains, ...this.bows, this.thread]) m.frustumCulled = false;
    this.group.add(...this.pearls, ...this.rains, ...this.bows, this.thread);
  }

  frame(axis: number, z: number, far: number, light: THREE.Color): void {
    const K = Config.hollow;
    u.uLight.value.copy(light);
    const mid = this.L.pearlNear(z);
    for (let i = 0; i < PEARLS; i++) {
      const k = mid + i - (PEARLS >> 1);
      const pz = this.L.pearlZ(k);
      const m = this.pearls[i];
      m.visible = !this.P.has(k) && Math.abs(pz - z) < far * 0.92;
      m.position.set(axis, RADIUS, pz);
      // (Out of the haze they come up small.)
      m.scale.setScalar(K.pearl * (1 - smoothstep(far * 0.75, far * 0.92, Math.abs(pz - z))));
      this.pearlMats[i].uniforms.uSeed.value = k * 1.7;
    }
    const S = this.P.showers;
    for (let i = 0; i < SHOWERS_SEEN; i++) {
      const s: Shower | undefined = S[S.length - 1 - i];
      const rain = this.rains[i];
      const bow = this.bows[i];
      rain.visible = s !== undefined && s.since < 9;
      bow.visible = s !== undefined && s.since < K.hoopTime;
      if (!s) continue;
      const a = (rain.material as THREE.ShaderMaterial).uniforms;
      a.uSince.value = s.since;
      a.uZ.value = s.z;
      a.uOn.value = s.on * K.rainOn;
      a.uThick.value = K.rain;
      bow.position.set(axis, RADIUS, s.z + s.on * K.hoopOn);
      const b = (bow.material as THREE.ShaderMaterial).uniforms;
      b.uGrown.value = clamp((s.since - 0.8) / 3.6, 0, 1) * 1.14;
      b.uStrength.value =
        K.hoopLight *
        (1 - smoothstep(K.hoopTime * 0.6, K.hoopTime, s.since)) *
        (1 - 0.45 * paintUniforms.uDark.value);
    }
    this.thread.position.set(axis, RADIUS, z);
    this.thread.scale.set(1, 1, far * 2);
    const t = (this.thread.material as THREE.ShaderMaterial).uniforms;
    t.uThread.value = K.thread;
    t.fogFar_.value = far;
  }

  dispose(): void {
    for (const g of [this.globe, this.drop, this.ring, this.strand]) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
