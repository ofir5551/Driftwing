import * as THREE from 'three';
import { withMist } from '../Mist';
import { getToonGradient } from '../Terrain';

/**
 * Shared light for the Glacier Shelf's ice (the terrain's cliffs and snow, the arches and the
 * bergs), set by GlacierWorld each frame: the sun's direction and colour, the blue that light
 * takes through the ice, the sky's, and how strongly the ice glows and the snow glints.
 */
export const iceUniforms = {
  uIceSun: { value: new THREE.Vector3(0, 1, 0) },
  uIceSunColor: { value: new THREE.Color() },
  uIceDeep: { value: new THREE.Color('#2f8fd0') },
  uIceSky: { value: new THREE.Color() },
  uIceGlow: { value: 1 },
  uGlints: { value: 1 },
  uIceTime: { value: 0 },
};

/**
 * GLSL shared by the ice materials and the terrain (land.ts): a hash and value noise, the
 * strata (thin dusty bands and broad blue layers, level, warped a little), the light through
 * thin ice, and the glints: tiny facets of snow catching the sun, each lit only when the eye
 * stands at its angle, so they come and go as the bird moves. HDR, so bloom stars them.
 */
export const ICE_PARS = /* glsl */ `
uniform vec3 uIceSun;
uniform vec3 uIceSunColor;
uniform vec3 uIceDeep;
uniform vec3 uIceSky;
uniform float uIceGlow;
uniform float uGlints;
uniform float uIceTime;
float iceHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float iceHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float iceNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(iceHash2(i), iceHash2(i + vec2(1.0, 0.0)), u.x),
             mix(iceHash2(i + vec2(0.0, 1.0)), iceHash2(i + vec2(1.0, 1.0)), u.x), u.y);
}
// Multiplier for a face of ice at p (steep: how far it is a wall): thin dark dust lines and
// broad layers of bluer and whiter ice, all level, as the snow fell year on year.
vec3 iceStrata(vec3 p, float steep) {
  float w = iceNoise(p.xz * 0.03) * 5.0 + iceNoise(p.xz * 0.11) * 1.2;
  // Only some years left dust, and a line comes and goes along the face: drawn every band, at
  // one strength, they read as ruled paper.
  float years = smoothstep(0.5, 0.78, iceNoise(vec2(p.y * 0.3 + w * 0.1, 3.7)));
  float fade = smoothstep(0.25, 0.65, iceNoise(p.xz * 0.045 + vec2(7.0, p.y * 0.05)));
  float dust = smoothstep(0.9, 0.985, sin(p.y * 1.9 + w)) * years * fade;
  float layer = 0.5 + 0.5 * sin(p.y * 0.42 + w * 0.5);
  vec3 m = mix(vec3(1.0), vec3(0.82, 0.93, 1.06), layer * 0.6);
  m *= 1.0 - 0.2 * dust;
  return mix(vec3(1.0), m, steep);
}
// Light through thin ice: a face turned from the sun glows blue rather than going grey, and
// an edge seen side-on takes the sky's cold light.
vec3 iceGlow(vec3 p, vec3 n, float blue) {
  float l = dot(n, uIceSun);
  float shade = smoothstep(0.25, -0.35, l) * (1.0 - smoothstep(0.55, 0.9, n.y));
  vec3 v = normalize(cameraPosition - p);
  float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0);
  return (uIceDeep * shade * 0.32 * blue + uIceSky * rim * 0.18) * uIceGlow;
}
// A glint of snow at p facing up (n.y), lit by the sun: HDR sparkle that comes and goes.
float iceGlint(vec3 p, vec3 n) {
  if (uGlints <= 0.0 || n.y < 0.6) return 0.0;
  float dist = distance(p, cameraPosition);
  if (dist > 140.0) return 0.0;
  vec3 c = floor(p * 2.4);
  float h = iceHash(c + 3.7);
  if (h < 0.982) return 0.0;
  vec3 f = fract(p * 2.4) - 0.5;
  // Each facet faces its own way: lit when the eye comes round to it.
  float tw = sin(dot(cameraPosition, vec3(0.9, 0.5, 0.7)) * 0.55 + h * 400.0);
  float lit = smoothstep(0.0, 0.25, dot(n, uIceSun));
  return smoothstep(0.82, 1.0, tw) * smoothstep(0.32, 0.0, length(f.xz)) * lit *
    (1.0 - smoothstep(60.0, 140.0, dist)) * uGlints;
}`;

/**
 * The ice's toon material (arches, bergs): the vertex colour's blue-to-snow tint under the
 * strata on the steep faces, the glow of light through it and glints on its snow.
 */
export function iceMaterial(): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, iceUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vIcePos;\nvarying vec3 vIceN;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
#ifdef USE_INSTANCING
  vIcePos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  vIceN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
#else
  vIcePos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vIceN = normalize(mat3(modelMatrix) * objectNormal);
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vIcePos;\nvarying vec3 vIceN;\n${ICE_PARS}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 iN = normalize(vIceN);
diffuseColor.rgb *= iceStrata(vIcePos, 1.0 - smoothstep(0.55, 0.85, iN.y));`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
float iBlue = clamp((diffuseColor.b - diffuseColor.r) * 3.0, 0.0, 1.0);
totalEmissiveRadiance += iceGlow(vIcePos, iN, 0.4 + iBlue);
totalEmissiveRadiance += uIceSunColor * iceGlint(vIcePos, iN) * 3.0;`,
      );
  };
  m.customProgramCacheKey = () => 'glacier-ice';
  return withMist(m);
}

/** The whales' toon material: their dark backs, a touch of gloss from the wet. */
export function whaleMaterial(): THREE.MeshToonMaterial {
  return withMist(
    new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
  );
}

/** A whale's blow: soft white spray, lit by the hour's light (set per frame). */
export function blowMaterial(): THREE.MeshBasicMaterial {
  return withMist(
    new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
}
