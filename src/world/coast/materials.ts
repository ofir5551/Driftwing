import * as THREE from 'three';
import { Config } from '../../core/Config';
import { withMist } from '../Mist';
import { getToonGradient } from '../Terrain';

/** Seconds, shared by the Storm Coast's moving things (set in CoastWorld.frame). */
export const coastTime = { value: 0 };

/** The rock's colours and how far its detail is drawn (shared by the cliffs, stacks and arch). */
export const rockUniforms = {
  uCtBasalt: { value: new THREE.Color('#3b3a3e') },
  uCtBasaltLight: { value: new THREE.Color('#6a6562') },
  uCtScoria: { value: new THREE.Color('#6b4a3c') },
  uCtTurf: { value: new THREE.Color('#5e8a3a') },
  uCtTurfLight: { value: new THREE.Color('#86a64e') },
  uCtGuano: { value: new THREE.Color('#e9e6dc') },
  uCtFar: {
    get value() {
      return Config.render.rockDetail > 0 ? 420 : 1e-3;
    },
  },
};

/**
 * The cliffs' paint, in world space, for the terrain, the stacks and the arch alike, so a stack
 * reads as a piece broken off the cliff beside it. Flood basalt: lava flows stacked in layers a
 * few metres thick (each its own shade, faintly jointed into columns, a rusty scoria band at its
 * top), grassy ledges where one flow meets the next, the whitewash of the seabirds streaking
 * down from the ledges, black wet rock in the spray band at the foot. Turf on anything flat
 * enough. `al` is the distance along the face (its horizontal tangent), so nothing streaks.
 */
export const ROCK_PARS = /* glsl */ `
uniform vec3 uCtBasalt;
uniform vec3 uCtBasaltLight;
uniform vec3 uCtScoria;
uniform vec3 uCtTurf;
uniform vec3 uCtTurfLight;
uniform vec3 uCtGuano;
uniform float uCtFar;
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
// A horizontal coordinate along a face with normal n: x on faces looking along z, z on those
// looking along x, blended by the normal (continuous: one taken from the per-pixel tangent
// flips with every ripple of the normal and saws the joints into zigzags).
float ctAlong(vec3 p, vec3 n) {
  float wx = n.z * n.z;
  float wz = n.x * n.x;
  float s = n.x * n.z > 0.0 ? -1.0 : 1.0;
  return (p.x * wx + s * p.z * wz) / max(wx + wz, 1e-4);
}
// The layer a point lies in (its id) and how far up it (0 at the flow's foot .. 1 at its top).
float ctBand(float al, float y, out float id) {
  // Flows of uneven thickness (a second, slower set of layers warps the first) that thin and
  // thicken along the face, so the cliff never reads as a ruled sheet.
  float w = y + ctNoise(vec2(al * 0.012, y * 0.015)) * 6.0 + 5.0 * sin(y * 0.071 + ctNoise(vec2(al * 0.004, 2.0)) * 3.0);
  float b = w / 9.0;
  id = floor(b);
  return fract(b);
}
// Relief of the face: each flow a step standing out over the softer band at its top.
float ctRelief(float al, float y) {
  float id;
  float f = ctBand(al, y, id);
  return smoothstep(0.7, 0.95, f) * -0.5 + 0.25 * ctNoise(vec2(al * 0.25, y * 0.25));
}
// The rock's colour at world point p with world normal n (turf where it is flat enough).
vec3 ctRock(vec3 p, vec3 n, float near, out float turf) {
  float al = ctAlong(p, n);
  float id;
  float f = ctBand(al, p.y, id);
  float tone = ctHash(vec2(id, 3.7));
  vec3 c = mix(uCtBasalt, uCtBasaltLight, 0.3 + 0.4 * tone);
  c *= 0.9 + 0.2 * ctNoise(vec2(al * 0.05, p.y * 0.08) + id);
  // Columnar jointing in some flows: soft, darker gullies down the face (broad: the face's
  // coordinate bends with the normal, and fine lines would saw into zigzags).
  float joint = smoothstep(0.55, 0.9, ctNoise(vec2(al * 0.12, id * 5.3))) * step(0.45, tone);
  c *= 1.0 - 0.18 * joint * near;
  // The scoria at each flow's top, rusty.
  c = mix(c, uCtScoria, smoothstep(0.8, 0.95, f) * (0.15 + 0.4 * ctNoise(vec2(al * 0.03, id))));
  // Grassy ledges where the flows meet, in patches; whitewash streaks hang below them.
  float patchy = smoothstep(0.4, 0.7, ctNoise(vec2(al * 0.05, id * 1.31)));
  float ledge = (1.0 - smoothstep(0.02, 0.09, f)) * patchy;
  vec3 tc = mix(uCtTurf, uCtTurfLight, ctNoise(vec2(al * 0.2, p.y * 0.3)));
  c = mix(c, tc * 0.85, ledge * smoothstep(5.0, 10.0, p.y));
  float streak = smoothstep(0.68, 0.9, ctNoise(vec2(al * 0.12, id * 3.7)))
    * smoothstep(0.3, 0.98, f) * patchy * smoothstep(8.0, 20.0, p.y) * (1.0 - smoothstep(70.0, 110.0, p.y));
  c = mix(c, uCtGuano, streak * 0.45 * (0.5 + 0.5 * near));
  // The spray band: black, wet rock at the foot, with a green weed line at the waterline.
  float wet = 1.0 - smoothstep(0.5, 5.0 + 2.0 * ctNoise(vec2(al * 0.1, 1.0)), p.y);
  c *= 1.0 - 0.55 * wet;
  c = mix(c, vec3(0.16, 0.22, 0.12), (1.0 - smoothstep(0.0, 0.9, abs(p.y - 0.6))) * 0.5);
  // Far off the paint calms to its mean.
  c = mix(mix(uCtBasalt, uCtBasaltLight, 0.45), c, 0.4 + 0.6 * near);
  turf = smoothstep(0.62, 0.82, n.y + 0.18 * (ctNoise(p.xz * 0.15) - 0.5)) * smoothstep(3.0, 7.0, p.y);
  return mix(c, tc, turf);
}`;

/**
 * The material of the stacks and the Great Arch: the shared rock paint over their (shaded,
 * grey) vertex colours, in world space whether instanced (stacks) or not (the arch), with the
 * face's relief bent into the normal near the camera.
 */
export function rockMaterial(): THREE.MeshToonMaterial {
  const m = withMist(
    new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
  );
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    Object.assign(shader.uniforms, rockUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCtPos;')
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
{
  vec4 cwp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  cwp = instanceMatrix * cwp;
#endif
  vCtPos = (modelMatrix * cwp).xyz;
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCtPos;\n${ROCK_PARS}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 ctN = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
float ctNear = 1.0 - smoothstep(uCtFar * 0.45, uCtFar, distance(vCtPos, cameraPosition));
float ctTurf;
diffuseColor.rgb *= ctRock(vCtPos, ctN, ctNear, ctTurf) * 1.15;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `if (ctNear > 0.0 && ctTurf < 0.5) {
  vec2 tg = normalize(vec2(-ctN.z, ctN.x) + 1e-5);
  float al = ctAlong(vCtPos, ctN);
  float r0 = ctRelief(al, vCtPos.y);
  float dA = (ctRelief(al + 0.7, vCtPos.y) - r0) / 0.7;
  float dY = (ctRelief(al, vCtPos.y + 0.7) - r0) / 0.7;
  vec3 wn = normalize(ctN - (vec3(tg.x, 0.0, tg.y) * dA + vec3(0.0, 1.0, 0.0) * dY) * 0.6 * ctNear);
  normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
}
#include <emissivemap_fragment>`,
      );
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}|coastrock`;
  return m;
}

/**
 * Whitecaps' and spray's colour: lit by the hour (sun and sky), set per frame by the world.
 */
export const foamUniforms = {
  uFoamLit: { value: new THREE.Color('#ffffff') },
  uFoamShade: { value: new THREE.Color('#c8d2da') },
};

/**
 * The lighthouses' beams: additive light, brightest at the lamp (the geometry's vertex colour)
 * and faint at the cone's rim, where the eye looks through the least of it. A plain material
 * gave the cone a hard edge that read as a sheet laid over the land seen along a beam.
 */
export function beamMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color }, uOpacity: { value: 0 } },
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
varying float vI;
varying vec3 vN;
varying vec3 vV;
void main() {
  mat4 mm = modelMatrix;
#ifdef USE_INSTANCING
  mm = mm * instanceMatrix;
#endif
  vec4 wp = mm * vec4(position, 1.0);
  vN = mat3(mm) * normal;
  vV = cameraPosition - wp.xyz;
  vI = color.r;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vI;
varying vec3 vN;
varying vec3 vV;
void main() {
  float face = abs(dot(normalize(vN), normalize(vV)));
  gl_FragColor = vec4(uColor * vI * uOpacity * face * face, 1.0);
  #include <colorspace_fragment>
}`,
  });
}
