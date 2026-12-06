import * as THREE from 'three';

/**
 * The swell a rough sea (the Storm Coast) rolls in on: two long trains from about the same
 * quarter, shared by the water's surface (its heave and normals), the surf at the shore and
 * the crashes the coast throws up when a crest meets a cliff, so all three keep the same beat.
 * A level sets the uniforms each frame (direction, wavenumber, frequency, height) and puts
 * them back on dispose; at rest the swell has no height and only shades the water.
 *
 * Deep-water waves: a swell of wavelength 2*pi/k travels at w/k with w = sqrt(g k), so a
 * 180 m swell has an 11 s period and runs in at 17 m/s.
 */
export const swellUniforms = {
  /** Unit direction the swell travels (toward the shore). */
  uSwellDir: { value: new THREE.Vector2(0.877, 0.48) },
  /** Wavenumber of the main train, rad/m. */
  uSwellK: { value: 0.0354 },
  /** Angular frequency of the main train, rad/s. */
  uSwellW: { value: 0.55 },
  /** Metres from crest to trough (0: the surface stays flat). */
  uSwellAmp: { value: 0 },
};

/** The second train, turned off the main one and a little longer (shared by GLSL and TS). */
const TURN_C = Math.cos(0.6);
const TURN_S = Math.sin(0.6);
const K2 = 0.8;
const W2 = 0.9;
/** Every `SET`th wave is the big one of a set. */
const SET = 5;

export const SWELL_PARS = /* glsl */ `
uniform vec2 uSwellDir;
uniform float uSwellK;
uniform float uSwellW;
uniform float uSwellAmp;
vec2 swellDir2() {
  return vec2(uSwellDir.x * ${TURN_C.toFixed(6)} - uSwellDir.y * ${TURN_S.toFixed(6)},
              uSwellDir.x * ${TURN_S.toFixed(6)} + uSwellDir.y * ${TURN_C.toFixed(6)});
}
// Phases of the two trains at p and time t (a crest where sin = 1).
vec2 swellPhases(vec2 p, float t) {
  return vec2(dot(p, uSwellDir) * uSwellK - uSwellW * t,
              dot(p, swellDir2()) * uSwellK * ${K2.toFixed(2)} - uSwellW * ${W2.toFixed(2)} * t + 1.7);
}
// -1..1: the swell's height at p (trough .. crest).
float swellHeight(vec2 p, float t) {
  vec2 s = swellPhases(p, t);
  return 0.65 * sin(s.x) + 0.35 * sin(s.y);
}
// The height's slope per metre (before uSwellAmp).
vec2 swellSlope(vec2 p, float t) {
  vec2 s = swellPhases(p, t);
  return uSwellDir * uSwellK * 0.65 * cos(s.x) + swellDir2() * uSwellK * ${K2.toFixed(2)} * 0.35 * cos(s.y);
}
// The main train's waves counted as they pass p: whole numbers are crests arriving; the
// fraction is the share of a period since the last crest passed.
float swellCount(vec2 p, float t) {
  return (1.5707963 - dot(p, uSwellDir) * uSwellK + uSwellW * t) / 6.2831853;
}
// 0.35..1: how big a wave is, the biggest every few waves in a set; the sets arrive at
// different times along the coast.
float swellSet(float n, vec2 p) {
  float c = 0.5 + 0.5 * cos(n * ${((Math.PI * 2) / SET).toFixed(6)} + p.x * 0.0031 + p.y * 0.0023);
  return 0.35 + 0.65 * smoothstep(0.45, 1.0, c);
}
// Metres the surface heaves at p: never above the still water (a bird skimming the sea is
// never under a crest), fading out far off where the mesh is coarse.
float swellLift(vec2 p, float t, float far) {
  return uSwellAmp * (swellHeight(p, t) - 1.0) * 0.5 * (1.0 - smoothstep(far * 0.55, far, distance(p, cameraPosition.xz)));
}
`;

/** The main train's count at x,z (see `swellCount` in the GLSL). */
export function swellCount(x: number, z: number, t: number): number {
  const u = swellUniforms;
  const d = u.uSwellDir.value;
  return (
    (Math.PI / 2 - (x * d.x + z * d.y) * u.uSwellK.value + u.uSwellW.value * t) / (Math.PI * 2)
  );
}

/** 0.35..1: the size of wave `n` at x,z (see `swellSet` in the GLSL). */
export function swellSet(n: number, x: number, z: number): number {
  const c = 0.5 + 0.5 * Math.cos((n * Math.PI * 2) / SET + x * 0.0031 + z * 0.0023);
  const e = Math.min(Math.max((c - 0.45) / 0.55, 0), 1);
  return 0.35 + 0.65 * e * e * (3 - 2 * e);
}

/** Put the swell back at rest (a level leaving). */
export function resetSwell(): void {
  const u = swellUniforms;
  u.uSwellDir.value.set(0.877, 0.48);
  u.uSwellK.value = 0.0354;
  u.uSwellW.value = 0.55;
  u.uSwellAmp.value = 0;
}
