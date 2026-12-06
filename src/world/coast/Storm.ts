import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { Weather } from '../../levels/World';
import type { DayCycle } from '../DayCycle';
import { hash2, mulberry32 } from '../noise';
import { StormField, type Squall, type Strike } from './weather';

/** Most squalls drawn at once (the nearest). */
const SLOTS = 14;
/** Cloud puffs per squall. */
const PUFFS = 16;
/** Rain streaks round the bird. */
const STREAKS = 1400;
/** Bolts lit at once. */
const BOLTS = 3;
/** Points down a bolt's main channel, its forks and their points. */
const MAIN = 32;
const FORKS = 3;
const FORK = 8;
const BOLT_SEGS = MAIN + FORKS * FORK;
/** Seconds a strike lights the sky. */
const STRIKE_LIFE = 0.6;
/** Thunder waiting to arrive (sound is slow). */
const THUNDER = 6;
const SOUND = 343;

const INK = new THREE.Color('#1f242e');
const FLASH = new THREE.Color(2.4, 2.5, 3.3);

// The squall's cloud: billboard puffs, dark underneath, a little light on top, lit from inside
// when lightning flashes in it.
const cloudVert = /* glsl */ `
#include <fog_pars_vertex>
attribute vec4 aC;
attribute vec2 aF;
varying vec2 vUv;
varying float vShade;
varying float vFlash;
varying float vFade;
void main() {
  vUv = uv;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = aC.xyz + (right * position.x + up * position.y * 0.62) * aC.w;
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  vShade = clamp(position.y + 0.5, 0.0, 1.0);
  vFlash = aF.x;
  vFade = aF.y * smoothstep(aC.w * 0.25, aC.w * 1.1, -mvPosition.z);
  #include <fog_vertex>
}`;

const cloudFrag = /* glsl */ `
#include <fog_pars_fragment>
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec3 uFlashCol;
varying vec2 vUv;
varying float vShade;
varying float vFlash;
varying float vFade;
void main() {
  vec2 c = vUv - 0.5;
  float a = atan(c.y, c.x);
  float wob = 0.03 * sin(a * 5.0 + vUv.x * 3.0) + 0.015 * sin(a * 9.0 + vUv.y * 4.0);
  float alpha = smoothstep(0.5, 0.1, length(c) + wob) * vFade * 0.95;
  if (alpha < 0.01) discard;
  vec3 col = mix(uShade, uLit, smoothstep(0.25, 1.0, vShade));
  col += uFlashCol * vFlash * (0.5 + 0.5 * smoothstep(0.5, 0.0, length(c)));
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
#ifdef USE_FOG
  // Big weather stands out of the haze (as the far squalls painted on the sky do).
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(fogNear, fogFar, vFogDepth) * 0.5);
#endif
}`;

// A curtain of rain under a squall: a slanted open cylinder, shaded by how much rain the eye
// looks through (the chord across it), streaked and falling.
const curtainVert = /* glsl */ `
#include <fog_pars_vertex>
uniform vec2 uSlant;
attribute vec4 aQ;
attribute vec4 aR;
varying vec3 vWorld;
varying vec4 vQ;
varying vec4 vR;
void main() {
  vec3 wp = vec3(aQ.x + position.x * aQ.z, position.y * aQ.w, aQ.y + position.z * aQ.z);
  wp.xz += uSlant * (aQ.w - wp.y);
  vWorld = wp;
  vQ = aQ;
  vR = aR;
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const curtainFrag = /* glsl */ `
#include <fog_pars_fragment>
uniform vec2 uSlant;
uniform float uTime;
uniform float uDensity;
uniform vec3 uRain;
uniform vec3 uGlow;
uniform vec3 uSunDir;
uniform vec3 uFlashCol;
varying vec3 vWorld;
varying vec4 vQ;
varying vec4 vR;
float ctHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float ctNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(ctHash(i), ctHash(i + vec2(1.0, 0.0)), u.x),
             mix(ctHash(i + vec2(0.0, 1.0)), ctHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec3 o = cameraPosition;
  vec3 d = normalize(vWorld - o);
  float top = vQ.w;
  float R = vQ.z;
  // Undo the slant: in that frame the curtain is upright and the eye's ray still a line.
  vec2 oq = o.xz - uSlant * (top - o.y) - vQ.xy;
  vec2 dq = d.xz + uSlant * d.y;
  float A = max(dot(dq, dq), 1e-6);
  float B = dot(oq, dq);
  float C = dot(oq, oq) - R * R;
  float disc = B * B - A * C;
  if (disc <= 0.0) discard;
  float sq = sqrt(disc);
  float tA = (-B - sq) / A;
  float tB = (-B + sq) / A;
  float ty0 = -1e6;
  float ty1 = 1e6;
  if (abs(d.y) > 1e-4) {
    float y0 = (0.0 - o.y) / d.y;
    float y1 = (top - o.y) / d.y;
    ty0 = min(y0, y1);
    ty1 = max(y0, y1);
  }
  // Drawn once: by the outside face where the ray comes in through the side, otherwise (the
  // eye inside the rain, or looking in from above or below) by the inside face.
  bool side = tA > 0.0 && tA >= ty0 && tA <= ty1;
  if (gl_FrontFacing != side) discard;
  float t0 = max(max(tA, ty0), 0.0);
  float t1 = min(tB, ty1);
  float chord = max(t1 - t0, 0.0);
  if (chord <= 0.0) discard;
  vec3 m = o + d * (t0 + t1) * 0.5;
  vec2 q = vWorld.xz - uSlant * (top - vWorld.y) - vQ.xy;
  float ang = atan(q.y, q.x);
  // Combed into streaks that fall, thicker in shafts, frayed under the cloud base.
  float streak = 0.6 + 0.4 * ctNoise(vec2(ang * R * 0.09, vWorld.y * 0.012 + uTime * 0.9 + vR.z * 7.0));
  float shafts = 0.5 + 0.5 * ctNoise(vec2(ang * 2.2 + vR.z * 13.0, uTime * 0.04));
  // From inside, a grey veil all round rather than shafts (they read as sunbeams).
  float inside = tA < 0.0 ? 0.75 : 0.0;
  streak = mix(streak, 0.85, inside);
  shafts = mix(shafts, 0.8, inside);
  float under = 1.0 - smoothstep(top - 45.0, top, m.y) * 0.6;
  float a = (1.0 - exp(-chord * uDensity / R)) * vR.x * streak * shafts * under;
  // Rain between the eye and a low sun glows.
  float back = pow(max(dot(d, uSunDir), 0.0), 3.0) * smoothstep(-0.05, 0.15, uSunDir.y);
  vec3 col = mix(uRain, uGlow, back * 0.6) + uFlashCol * vR.y * 0.35;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.88));
  #include <colorspace_fragment>
#ifdef USE_FOG
  // Big weather stands out of the haze (as the far squalls painted on the sky do).
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(fogNear, fogFar, vFogDepth) * 0.45);
#endif
}`;

// The rain round the bird: streaks in a box that wraps round the eye, stretched along the way
// the rain moves past it (its fall and the wind, less the bird's own speed).
const streakVert = /* glsl */ `
uniform vec3 uCam;
uniform float uTime;
uniform float uRange;
uniform vec3 uFall;
uniform vec3 uPast;
uniform float uLen;
attribute vec4 aSeed;
attribute vec2 aCorner;
varying float vA;
varying float vX;
void main() {
  vec3 base = aSeed.xyz * uRange + uFall * uTime * (0.85 + 0.3 * aSeed.w);
  vec3 rel = mod(base - uCam + 0.5 * uRange, uRange) - 0.5 * uRange;
  vec3 c = uCam + rel;
  vec3 dir = normalize(uPast + vec3(0.0, -1e-3, 0.0));
  vec3 toCam = normalize(uCam - c);
  vec3 side = normalize(cross(dir, toCam) + vec3(1e-4, 0.0, 0.0));
  float dist = length(rel);
  vec3 wp = c + dir * aCorner.y * uLen + side * aCorner.x * (0.012 + dist * 0.0012);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  vA = (1.0 - smoothstep(0.3 * uRange, 0.5 * uRange, dist)) * smoothstep(2.5, 7.0, dist);
  vX = aCorner.x;
}`;

const streakFrag = /* glsl */ `
uniform vec3 uLight;
uniform float uRain;
varying float vA;
varying float vX;
void main() {
  float a = vA * uRain * (1.0 - vX * vX) * 0.42;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uLight, a);
  #include <colorspace_fragment>
}`;

// A bolt: each segment a ribbon turned to the eye, white-violet past 1 so bloom takes it,
// widened with distance so a far one still reads.
const boltVert = /* glsl */ `
attribute vec3 aA;
attribute vec3 aB;
attribute vec3 aC;
varying float vX;
void main() {
  vec3 p = mix(aA, aB, aC.x);
  vec3 toCam = normalize(cameraPosition - p);
  vec3 side = normalize(cross(aB - aA + vec3(0.0, 1e-4, 0.0), toCam));
  float dist = length(cameraPosition - p);
  vec3 wp = p + side * aC.y * aC.z * max(1.4, dist * 0.0028);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  vX = aC.y;
}`;

const boltFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uBright;
varying float vX;
void main() {
  float a = (1.0 - vX * vX) * uBright;
  if (a < 0.005) discard;
  gl_FragColor = vec4(uColor * a, a);
}`;

interface Lit {
  t: number;
  x: number;
  z: number;
  id: number;
  r: number;
  bolt: boolean;
  near: number;
}

/** A bolt's brightness `age` s after it struck: the leader, then return strokes flickering. */
export function flicker(age: number): number {
  if (age < 0 || age > STRIKE_LIFE) return 0;
  let b = 0;
  const T = [0, 0.07, 0.16, 0.29];
  const A = [1, 0.55, 0.85, 0.45];
  for (let k = 0; k < 4; k++) if (age >= T[k]) b = Math.max(b, A[k] * Math.exp(-(age - T[k]) * 28));
  return b * (1 - smoothstep(0.42, STRIKE_LIFE, age));
}

/**
 * The storm passing over the Storm Coast: each squall near the bird drawn as a dark cloud with
 * a slanted curtain of rain under it; inside one, rain streaks past the bird and the light
 * dims; lightning strikes in them, a bolt down to the sea or the cliff top (or a flash inside
 * the cloud), lighting the cloud and the scene, its thunder arriving at the speed of sound.
 * Writes the World's `weather` for the light and the sound.
 */
export class Storm {
  readonly group = new THREE.Group();
  readonly field: StormField;
  readonly weather: Weather = { flash: 0, gloom: 0, rain: 0, wind: 0, thunder: 0, thunderNear: 0 };
  private readonly ground: (x: number, z: number) => number;
  private readonly clouds: THREE.Mesh;
  private readonly curtains: THREE.Mesh;
  private readonly streaks: THREE.Mesh;
  private readonly bolts: THREE.Mesh[] = [];
  private readonly aC = new Float32Array(SLOTS * PUFFS * 4);
  private readonly aF = new Float32Array(SLOTS * PUFFS * 2);
  private readonly aQ = new Float32Array(SLOTS * 4);
  private readonly aR = new Float32Array(SLOTS * 4);
  private readonly near: Squall[] = [];
  private readonly found: Strike[] = [];
  private readonly lit: Lit[] = [];
  private readonly thunder = new Float64Array(THUNDER * 3).fill(-1);
  private nextBolt = 0;
  private lastT = NaN;
  private bx = 0;
  private by = 0;
  private bz = 0;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private rain = 0;
  private readonly light = new THREE.Color();
  private readonly tmp = new THREE.Color();

  constructor(
    seed: number,
    inlandX: number,
    inlandZ: number,
    ground: (x: number, z: number) => number,
  ) {
    this.field = new StormField(seed, inlandX, inlandZ);
    this.ground = ground;
    for (let k = 0; k < BOLTS; k++)
      this.lit.push({ t: -1e9, x: 0, z: 0, id: 0, r: 0, bolt: false, near: 0 });

    // Clouds.
    const quad = new THREE.PlaneGeometry(1, 1);
    const cg = new THREE.InstancedBufferGeometry();
    cg.setAttribute('position', quad.getAttribute('position'));
    cg.setAttribute('uv', quad.getAttribute('uv'));
    cg.setIndex(quad.getIndex());
    cg.setAttribute(
      'aC',
      new THREE.InstancedBufferAttribute(this.aC, 4).setUsage(THREE.DynamicDrawUsage),
    );
    cg.setAttribute(
      'aF',
      new THREE.InstancedBufferAttribute(this.aF, 2).setUsage(THREE.DynamicDrawUsage),
    );
    cg.instanceCount = 0;
    this.clouds = new THREE.Mesh(
      cg,
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uLit: { value: new THREE.Color() },
            uShade: { value: new THREE.Color() },
            uFlashCol: { value: FLASH.clone() },
          },
        ]),
        vertexShader: cloudVert,
        fragmentShader: cloudFrag,
        transparent: true,
        depthWrite: false,
        fog: true,
      }),
    );
    this.clouds.name = 'squall-clouds';
    this.clouds.renderOrder = 3;

    // Curtains.
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true).translate(0, 0.5, 0);
    const ug = new THREE.InstancedBufferGeometry();
    ug.setAttribute('position', cyl.getAttribute('position'));
    ug.setIndex(cyl.getIndex());
    ug.setAttribute(
      'aQ',
      new THREE.InstancedBufferAttribute(this.aQ, 4).setUsage(THREE.DynamicDrawUsage),
    );
    ug.setAttribute(
      'aR',
      new THREE.InstancedBufferAttribute(this.aR, 4).setUsage(THREE.DynamicDrawUsage),
    );
    ug.instanceCount = 0;
    this.curtains = new THREE.Mesh(
      ug,
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uSlant: { value: new THREE.Vector2() },
            uTime: { value: 0 },
            uDensity: { value: 1 },
            uRain: { value: new THREE.Color() },
            uGlow: { value: new THREE.Color() },
            uSunDir: { value: new THREE.Vector3() },
            uFlashCol: { value: FLASH.clone() },
          },
        ]),
        vertexShader: curtainVert,
        fragmentShader: curtainFrag,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: true,
      }),
    );
    this.curtains.name = 'rain-curtains';
    this.curtains.renderOrder = 2;

    // Streaks.
    const rand = mulberry32(seed * 7 + 3);
    const seeds = new Float32Array(STREAKS * 4 * 4);
    const corners = new Float32Array(STREAKS * 4 * 2);
    const index = new Uint32Array(STREAKS * 6);
    const C = [-1, -0.5, 1, -0.5, 1, 0.5, -1, 0.5];
    for (let i = 0; i < STREAKS; i++) {
      const s0 = rand();
      const s1 = rand();
      const s2 = rand();
      const s3 = rand();
      for (let v = 0; v < 4; v++) {
        seeds.set([s0, s1, s2, s3], (i * 4 + v) * 4);
        corners[(i * 4 + v) * 2] = C[v * 2];
        corners[(i * 4 + v) * 2 + 1] = C[v * 2 + 1];
      }
      index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STREAKS * 4 * 3), 3));
    sg.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    sg.setAttribute('aCorner', new THREE.BufferAttribute(corners, 2));
    sg.setIndex(new THREE.BufferAttribute(index, 1));
    this.streaks = new THREE.Mesh(
      sg,
      new THREE.ShaderMaterial({
        uniforms: {
          uCam: { value: new THREE.Vector3() },
          uTime: { value: 0 },
          uRange: { value: 46 },
          uFall: { value: new THREE.Vector3() },
          uPast: { value: new THREE.Vector3() },
          uLen: { value: 2 },
          uLight: { value: new THREE.Color() },
          uRain: { value: 0 },
        },
        vertexShader: streakVert,
        fragmentShader: streakFrag,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.streaks.name = 'rain-streaks';
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 4;
    const su = (this.streaks.material as THREE.ShaderMaterial).uniforms;
    this.streaks.onBeforeRender = (_r, _s, camera) => su.uCam.value.copy(camera.position);

    // Bolts.
    for (let b = 0; b < BOLTS; b++) {
      const verts = BOLT_SEGS * 4;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
      for (const name of ['aA', 'aB', 'aC'])
        g.setAttribute(
          name,
          new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(
            THREE.DynamicDrawUsage,
          ),
        );
      const idx = new Uint16Array(BOLT_SEGS * 6);
      for (let s = 0; s < BOLT_SEGS; s++)
        idx.set([s * 4, s * 4 + 1, s * 4 + 2, s * 4 + 2, s * 4 + 1, s * 4 + 3], s * 6);
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      const mesh = new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          uniforms: { uColor: { value: FLASH.clone() }, uBright: { value: 0 } },
          vertexShader: boltVert,
          fragmentShader: boltFrag,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
      );
      mesh.name = 'lightning';
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.bolts.push(mesh);
    }
    for (const mesh of [this.clouds, this.curtains]) mesh.frustumCulled = false;
    this.group.add(this.curtains, this.clouds, this.streaks, ...this.bolts);
  }

  private readonly byDistance = (p: Squall, q: Squall): number =>
    Math.hypot(p.x - this.bx, p.z - this.bz) - Math.hypot(q.x - this.bx, q.z - this.bz);

  /** Each frame: the bird's (drawn) position, for the rain it flies through. */
  bird(x: number, y: number, z: number, dt: number): void {
    if (dt > 0) {
      const k = Math.min(1, dt * 6);
      this.vx += ((x - this.bx) / dt - this.vx) * k;
      this.vy += ((y - this.by) / dt - this.vy) * k;
      this.vz += ((z - this.bz) / dt - this.vz) * k;
      if (Math.abs(this.vx) + Math.abs(this.vz) > 400) this.vx = this.vy = this.vz = 0;
    }
    this.bx = x;
    this.by = y;
    this.bz = z;
  }

  frame(dt: number, time: number, day: DayCycle): void {
    const K = Config.coast;
    const F = this.field;
    const pal = day.palette;
    const W = this.weather;
    const night = smoothstep(0.1, 0.7, pal.stars);
    const sun = smoothstep(-0.05, 0.3, day.sunDir.y);
    // The storm's own grey: the fog's, toward ink, dimmed with the hour.
    const b = Math.min(1, 0.4 + pal.sunIntensity * 0.3) * (1 - 0.55 * night);
    this.light.copy(pal.fog).lerp(INK, 0.68).multiplyScalar(b);

    // Strikes since the last frame light a bolt (or the cloud) and send their thunder.
    const t0 = Number.isNaN(this.lastT) || time - this.lastT > 1 ? time : this.lastT;
    this.lastT = time;
    const range = Config.render.drawDistance + 900;
    if (time > t0 && K.flash > 0)
      for (const st of F.strikes(this.bx, this.bz, t0, time, range, this.found))
        this.strike(st, time);

    // Flashes now.
    let flash = 0;
    for (let k = 0; k < BOLTS; k++) {
      const L = this.lit[k];
      const f = flicker(time - L.t);
      flash = Math.max(flash, f * L.near * (L.bolt ? 1 : 0.55));
      const mesh = this.bolts[k];
      mesh.visible = L.bolt && f > 0.01;
      (mesh.material as THREE.ShaderMaterial).uniforms.uBright.value = f * K.flash;
    }
    W.flash = flash * K.flash;

    // Squalls near the bird, nearest first.
    const list = F.squallsNear(this.bx, this.bz, time, Config.render.drawDistance + 500, this.near);
    list.sort(this.byDistance);
    const n = Math.min(list.length, SLOTS);
    const base = K.squallBase;
    let rainHere = 0;
    for (let s = 0; s < n; s++) {
      const q = list[s];
      let fl = 0;
      for (const L of this.lit) if (L.id === q.id) fl = Math.max(fl, flicker(time - L.t));
      const o = s * 4;
      this.aQ[o] = q.x;
      this.aQ[o + 1] = q.z;
      this.aQ[o + 2] = q.r * 0.85;
      this.aQ[o + 3] = base + 10;
      this.aR[o] = q.strength;
      this.aR[o + 1] = fl;
      this.aR[o + 2] = (q.id % 1000) / 1000;
      const id = q.id % 65521;
      for (let p = 0; p < PUFFS; p++) {
        const a = hash2(id, p, 860) * Math.PI * 2 + time * 0.01 * (hash2(id, p, 865) - 0.5);
        const d = Math.sqrt(hash2(id, p, 861)) * q.r * 1.05;
        const c = (s * PUFFS + p) * 4;
        this.aC[c] = q.x + Math.sin(a) * d;
        this.aC[c + 1] = base + 30 + hash2(id, p, 862) * 55 + (1 - d / (q.r * 1.05)) * 45;
        this.aC[c + 2] = q.z + Math.cos(a) * d;
        this.aC[c + 3] = (0.55 + 0.45 * hash2(id, p, 863)) * q.r * 1.5 * (0.6 + 0.4 * q.strength);
        const f2 = (s * PUFFS + p) * 2;
        this.aF[f2] = fl * K.flash * (0.6 + 0.4 * hash2(id, p, 864));
        this.aF[f2 + 1] = smoothstep(0, 0.35, q.strength);
      }
      const dq = Math.hypot(this.bx - q.x, this.bz - q.z);
      rainHere = Math.max(rainHere, q.strength * (1 - smoothstep(q.r * 0.55, q.r * 0.95, dq)));
    }
    const cg = this.clouds.geometry as THREE.InstancedBufferGeometry;
    cg.instanceCount = n * PUFFS;
    for (const name of ['aC', 'aF'])
      (cg.getAttribute(name) as THREE.InstancedBufferAttribute).needsUpdate = true;
    const ug = this.curtains.geometry as THREE.InstancedBufferGeometry;
    ug.instanceCount = n;
    for (const name of ['aQ', 'aR'])
      (ug.getAttribute(name) as THREE.InstancedBufferAttribute).needsUpdate = true;

    // The rain at the bird (only under the cloud) eases in and out.
    if (this.by > base + 20) rainHere *= 1 - smoothstep(base + 20, base + 60, this.by);
    this.rain += (rainHere - this.rain) * Math.min(1, dt * 1.5);
    W.rain = this.rain;
    W.gloom = this.rain * K.rainGloom;
    W.wind = F.gustAt(this.bx, this.bz, time) * K.gust;

    // Thunder that has arrived.
    for (let k = 0; k < THUNDER; k++) {
      const o = k * 3;
      if (this.thunder[o] < 0 || this.thunder[o] > time) continue;
      if (this.thunder[o + 1] > W.thunder) {
        W.thunder = this.thunder[o + 1];
        W.thunderNear = this.thunder[o + 2];
      }
      this.thunder[o] = -1;
    }

    // Uniforms.
    const cu = (this.clouds.material as THREE.ShaderMaterial).uniforms;
    // Underneath, the storm's grey drawn a little toward the sky's (a low sun lights it from the side).
    cu.uShade.value.copy(this.light).lerp(pal.skyHorizon, 0.18 * (1 - night));
    this.tmp
      .copy(pal.skyHorizon)
      .lerp(pal.sun, 0.25 * sun)
      .multiplyScalar(b * 0.85);
    cu.uLit.value.copy(this.light).lerp(this.tmp, 0.55);
    const wind = K.wind;
    const uu = (this.curtains.material as THREE.ShaderMaterial).uniforms;
    // The rain falls at ~9 m/s and the wind carries it: its foot lands downwind of the cloud.
    const slant = (wind / 9) * 0.55;
    uu.uSlant.value.set(F.windX * slant, F.windZ * slant);
    uu.uTime.value = time;
    uu.uDensity.value = K.rainDensity;
    uu.uRain.value.copy(this.light).lerp(pal.fog, 0.35);
    uu.uGlow.value
      .copy(pal.fog)
      .lerp(pal.sun, 0.35)
      .multiplyScalar(0.9 + 0.3 * sun);
    uu.uSunDir.value.copy(day.sunDir);
    const su = (this.streaks.material as THREE.ShaderMaterial).uniforms;
    su.uTime.value = time;
    su.uFall.value.set(F.windX * wind * 0.8, -9, F.windZ * wind * 0.8);
    su.uPast.value.set(
      F.windX * wind * 0.8 - this.vx,
      -9 - this.vy,
      F.windZ * wind * 0.8 - this.vz,
    );
    su.uLen.value = Math.min(4.5, Math.max(0.8, su.uPast.value.length() * 0.05));
    su.uRain.value = this.rain * K.rainNear;
    su.uLight.value
      .copy(pal.hemiSky)
      .multiplyScalar(pal.hemiIntensity * 0.55 * (1 - 0.6 * night))
      .lerp(FLASH, Math.min(1, W.flash * 0.3));
    this.streaks.visible = this.rain * K.rainNear > 0.01;
  }

  /** A strike: light a bolt (reusing the oldest) and send its thunder on its way. */
  private strike(st: Strike, time: number): void {
    const k = this.nextBolt;
    this.nextBolt = (k + 1) % BOLTS;
    const dist = Math.hypot(st.x - this.bx, st.z - this.bz);
    const L = this.lit[k];
    L.t = st.t;
    L.x = st.x;
    L.z = st.z;
    L.id = st.id;
    L.r = st.r;
    L.bolt = st.bolt;
    L.near = 1 - smoothstep(250, Config.render.drawDistance + 900, dist) * 0.8;
    if (st.bolt) this.buildBolt(k, st);
    // Thunder: the clap's loudness by its distance, arriving at the speed of sound.
    if (dist < 4500) {
      let slot = 0;
      for (let s = 1; s < THUNDER; s++) if (this.thunder[s * 3] < this.thunder[slot * 3]) slot = s;
      this.thunder[slot * 3] = Math.max(time, st.t) + dist / SOUND;
      this.thunder[slot * 3 + 1] = (1 - smoothstep(300, 4500, dist)) * (st.bolt ? 1 : 0.6);
      this.thunder[slot * 3 + 2] = 1 - smoothstep(150, 1400, dist);
    }
  }

  private readonly pts = new Float32Array((MAIN + 1) * 3);

  /** A jagged channel from the cloud base down to the sea or the cliff top, and its forks. */
  private buildBolt(k: number, st: Strike): void {
    const rand = mulberry32(st.seed);
    const P = this.pts;
    const top = Config.coast.squallBase + 15;
    const gx = st.x + (rand() - 0.5) * 60;
    const gz = st.z + (rand() - 0.5) * 60;
    const gy = Math.max(this.ground(gx, gz), 0);
    P[0] = st.x;
    P[1] = top;
    P[2] = st.z;
    P[MAIN * 3] = gx;
    P[MAIN * 3 + 1] = gy;
    P[MAIN * 3 + 2] = gz;
    const len = top - gy;
    for (let step = MAIN / 2; step >= 1; step /= 2)
      for (let i = step; i < MAIN; i += step * 2) {
        const a = (i - step) * 3;
        const b = (i + step) * 3;
        const o = i * 3;
        const j = (len * 0.22 * step) / MAIN;
        P[o] = (P[a] + P[b]) / 2 + (rand() - 0.5) * j * 2;
        P[o + 1] = (P[a + 1] + P[b + 1]) / 2 + (rand() - 0.5) * j * 0.6;
        P[o + 2] = (P[a + 2] + P[b + 2]) / 2 + (rand() - 0.5) * j * 2;
      }
    const g = this.bolts[k].geometry;
    const A = g.getAttribute('aA') as THREE.BufferAttribute;
    const B = g.getAttribute('aB') as THREE.BufferAttribute;
    const C = g.getAttribute('aC') as THREE.BufferAttribute;
    let seg = 0;
    const put = (
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
      w: number,
    ) => {
      for (let v = 0; v < 4; v++) {
        const i = seg * 4 + v;
        A.setXYZ(i, ax, ay, az);
        B.setXYZ(i, bx, by, bz);
        C.setXYZ(i, v >> 1, (v & 1) * 2 - 1, w);
      }
      seg++;
    };
    for (let i = 0; i < MAIN; i++)
      put(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], P[i * 3 + 3], P[i * 3 + 4], P[i * 3 + 5], 1);
    for (let f = 0; f < FORKS; f++) {
      const from = 4 + Math.floor(rand() * (MAIN * 0.55));
      let x = P[from * 3];
      let y = P[from * 3 + 1];
      let z = P[from * 3 + 2];
      const a = rand() * Math.PI * 2;
      const drop = (y - gy) * (0.25 + 0.3 * rand());
      for (let s = 0; s < FORK; s++) {
        const nx = x + Math.sin(a) * drop * 0.09 + (rand() - 0.5) * drop * 0.12;
        const ny = y - drop / FORK;
        const nz = z + Math.cos(a) * drop * 0.09 + (rand() - 0.5) * drop * 0.12;
        put(x, y, z, nx, ny, nz, 0.45 * (1 - s / FORK) + 0.1);
        x = nx;
        y = ny;
        z = nz;
      }
    }
    for (const att of [A, B, C]) att.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.clouds, this.curtains, this.streaks, ...this.bolts]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }
}
