import * as THREE from 'three';
import { Config } from '../../core/Config';
import { expDecay } from '../../core/math';
import { blankPalette, blendPalettes, paletteAt, type DayCycle, type Palette } from '../DayCycle';
import { bakeNoiseTile, TILE } from '../orbit/noiseTile';
import type { Gate } from './GatesLayout';
import { ACCENT, LATER, SKIES, SUN_TURN } from './palettes';
import { beyond, DROWNED, REALMS } from './realms';

/** Rings a pixel may look through at once: the nearest ones in view. */
export const OPEN = 10;

const EMPTY = new THREE.DataTexture(new Uint8Array(4), 1, 1);
const fill = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f);
const four = <T>(f: () => T): T[] => fill(REALMS, f);

/** What everything in the four worlds is drawn by; set each frame. */
export const airUniforms = {
  uTime: { value: 0 },
  tNoise: { value: EMPTY as THREE.DataTexture },
  /** The rings open to the eye: middle and opening squared; the way on and how far the eye is past. */
  uRings: { value: 0 },
  uRingAt: { value: fill(OPEN, () => new THREE.Vector4(0, 0, 0, 0)) },
  uRingWay: { value: fill(OPEN, () => new THREE.Vector4(0, 0, 1, 1)) },
  /** The world the eye is in. */
  uHere: { value: 0 },
  // Each world's air and light.
  uTop: { value: four(() => new THREE.Color()) },
  uLow: { value: four(() => new THREE.Color()) },
  uMist: { value: four(() => new THREE.Color()) },
  uSunTo: { value: four(() => new THREE.Vector3(0, 1, 0)) },
  uSunLight: { value: four(() => new THREE.Color()) },
  uSkyLight: { value: four(() => new THREE.Color()) },
  uLandLight: { value: four(() => new THREE.Color()) },
  uSea: { value: four(() => new THREE.Color()) },
  uDark: { value: [0, 0, 0, 0] },
  uAccent: { value: ACCENT.map((c) => new THREE.Color(c)) },
  /** m from the eye at which the haze begins, and is whole. */
  uHaze: { value: new THREE.Vector2(200, 900) },
  /** m from the eye at which scenery begins to shrink away, and is gone. */
  uRise: { value: new THREE.Vector2(600, 800) },
  /** 0..1: how much of the sun's cast shadows is drawn (none just as a world is entered). */
  uCast: { value: 1 },
  uLamps: { value: 1 },
  uTideClear: { value: 0.5 },
  uFilm: { value: 1 },
};

/** What a line of sight arrives in: `crossing`, summed over the rings on its way. */
export const WAYS = /* glsl */ `
uniform int uRings;
uniform vec4 uRingAt[${OPEN}];
uniform vec4 uRingWay[${OPEN}];
uniform int uHere;
// The world at p as the eye sees it; \`first\` is the share of the way there to the first ring (1: none).
int worldAt(vec3 p, out float first) {
  int k = uHere;
  first = 1.0;
  vec3 v = p - cameraPosition;
  for (int i = 0; i < ${OPEN}; i++) {
    if (i >= uRings) break;
    float da = uRingWay[i].w;
    float dv = dot(v, uRingWay[i].xyz);
    float db = da + dv;
    if ((da < 0.0) != (db < 0.0)) {
      float t = -da / dv;
      vec3 q = cameraPosition + v * t - uRingAt[i].xyz;
      if (dot(q, q) < uRingAt[i].w) {
        k += da < 0.0 ? 1 : 3;
        first = min(first, t);
      }
    }
  }
  return k & 3;
}`;

/** The same hills in each world (`land` in realms.ts, line for line). */
export const LIFT = /* glsl */ `
float landIn(int r, float h) {
  if (r == 1) return h - ${DROWNED.toFixed(1)};
  float up = h - 10.0;
  if (up <= 0.0) return h;
  if (r == 2) return h - up * up * 0.3 * (1.0 / (up + 14.0));
  if (r == 3) return h + min(up * up * 0.011, up * 0.9);
  return h;
}
// Its slope, over the plain land's.
float steeperIn(int r, float h) {
  float up = h - 10.0;
  if (r == 1 || up <= 0.0) return 1.0;
  if (r == 2) return 1.0 - 0.3 * up * (up + 28.0) / ((up + 14.0) * (up + 14.0));
  if (r == 3) return up * 0.011 < 0.9 ? 1.0 + 0.022 * up : 1.9;
  return 1.0;
}`;

/** Each world's light on things, and the haze it ends in. */
export const AIR = /* glsl */ `
uniform float uTime;
uniform sampler2D tNoise;
uniform vec3 uTop[4];
uniform vec3 uLow[4];
uniform vec3 uMist[4];
uniform vec3 uSunTo[4];
uniform vec3 uSunLight[4];
uniform vec3 uSkyLight[4];
uniform vec3 uLandLight[4];
uniform vec3 uSea[4];
uniform float uDark[4];
uniform vec3 uAccent[4];
uniform vec2 uHaze;
uniform float uCast;
uniform float uLamps;
vec3 mistIn(int r, vec3 dir) {
  float s = max(dot(dir, uSunTo[r]), 0.0);
  return uMist[r] + uSunLight[r] * (0.1 * pow(s, 6.0) + 0.16 * pow(s, 40.0)) * (1.0 - 0.8 * uDark[r]);
}
vec3 skyIn(int r, vec3 dir) {
  float y = max(dir.y, 0.0);
  vec3 c = mix(uLow[r], uTop[r], 1.0 - exp(-y * 3.4));
  float s = max(dot(dir, uSunTo[r]), 0.0);
  c += uSunLight[r] * (0.1 * pow(s, 6.0) + 0.16 * pow(s, 40.0)) * (1.0 - 0.8 * uDark[r]);
  return mix(mistIn(r, dir), c, smoothstep(-0.01, 0.13, dir.y));
}
float hazeOver(float d) {
  float t = smoothstep(uHaze.x, uHaze.y, d);
  return t * (0.35 + 0.65 * t);
}
// A thing at p (in world r, \`first\` of the way there to the first ring) through the air between.
vec3 through(vec3 c, int r, vec3 p, float first) {
  vec3 v = p - cameraPosition;
  float d = length(v);
  vec3 dir = v / max(d, 1e-3);
  c = mix(c, mistIn(r, dir), hazeOver(d));
  if (first < 1.0) c = mix(c, mistIn(uHere, dir), hazeOver(d * first));
  return c;
}
vec3 lightIn(int r, vec3 n, float shade) {
  float d = dot(n, uSunTo[r]);
  return uSunLight[r] * max(d * 0.86 + 0.14, 0.0) * shade
    + mix(uLandLight[r], uSkyLight[r], n.y * 0.5 + 0.5);
}`;

/** The one texture all four worlds are painted with. */
export function bakeAir(seed: number): THREE.DataTexture {
  const t = new THREE.DataTexture(bakeNoiseTile(seed + 2390), TILE, TILE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  airUniforms.tNoise.value = t;
  return t;
}

export function clearAir(): void {
  airUniforms.tNoise.value = EMPTY;
  airUniforms.uRings.value = 0;
  airUniforms.uHere.value = 0;
}

/**
 * The four skies at this hour, and the light on the bird: its own world's, turning to the next
 * one's over a breath as it goes through. Written over the day's palette, so the fog, the bird,
 * the sparks and the grade of the picture all follow.
 */
export class Airs {
  readonly skies: readonly Palette[] = four(blankPalette);
  readonly suns: readonly THREE.Vector3[] = four(() => new THREE.Vector3(0, 1, 0));
  private readonly mix = blankPalette();
  private readonly sun = new THREE.Vector3(0, 1, 0);
  private fresh = true;

  /** Start on the bird's own world at once (a new level, a jump). */
  snap(): void {
    this.fresh = true;
  }

  frame(dt: number, realm: number, day: DayCycle): void {
    const u = airUniforms;
    for (let r = 0; r < REALMS; r++) {
      const P = this.skies[r];
      const phase = (day.phase + LATER[r]) % 1;
      paletteAt(SKIES[r], phase, P);
      const az = 0.6 + phase * Math.PI * 1.2 + SUN_TURN[r];
      const el = P.sunElevation;
      const S = this.suns[r];
      S.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
      u.uTop.value[r].copy(P.skyTop);
      u.uLow.value[r].copy(P.skyHorizon);
      u.uMist.value[r].copy(P.fog);
      u.uSunTo.value[r].copy(S);
      u.uSunLight.value[r].copy(P.sun).multiplyScalar(P.sunIntensity / Math.PI);
      u.uSkyLight.value[r].copy(P.hemiSky).multiplyScalar(P.hemiIntensity / Math.PI);
      u.uLandLight.value[r].copy(P.hemiGround).multiplyScalar(P.hemiIntensity / Math.PI);
      u.uSea.value[r].copy(P.water);
      u.uDark.value[r] = P.stars;
    }
    const k = this.fresh ? 1 : expDecay(Config.gates.lightEase, dt);
    this.fresh = false;
    blendPalettes(this.mix, this.skies[realm], k, this.mix);
    this.sun.lerp(this.suns[realm], k);
    // (Two suns right across from each other: never quite through nothing.)
    if (this.sun.lengthSq() < 1e-4) this.sun.copy(this.suns[realm]);
    blendPalettes(this.mix, this.mix, 0, day.palette);
    day.sunDir.copy(this.sun).normalize();
  }
}

/** Sets which rings the eye sees through: the nearest `OPEN` of those in front of it. */
export function openRings(gates: readonly Gate[], n: number, eye: THREE.Vector3): void {
  const u = airUniforms;
  u.uRings.value = n;
  for (let i = 0; i < n; i++) {
    const g = gates[i];
    u.uRingAt.value[i].set(g.x, g.y, g.z, g.r * g.r);
    u.uRingWay.value[i].set(g.nx, g.ny, g.nz, beyond(g, eye.x, eye.y, eye.z));
  }
}
