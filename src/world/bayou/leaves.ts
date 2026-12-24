import * as THREE from 'three';

/** Strength of the painted leaf dabs (Config.bayou.leafDetail, set per frame). */
export const leafUniforms = { uLeaf: { value: 1 } };

/**
 * Dabs of light and shade painted over the crowns near the bird: value noise in world metres,
 * so a lobe's big smooth faces break into clumps of leaves at no triangle cost. Past ~150 m the
 * dabs are smaller than a brush stroke; the noise is skipped there (most of the forest), which
 * is what makes it cheap enough for a phone.
 */
export function withLeaves<T extends THREE.Material>(m: T): T {
  const own = m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
  const prev = m.onBeforeCompile.bind(m);
  const prevKey = own ? m.customProgramCacheKey() : '';
  m.onBeforeCompile = (shader, renderer) => {
    if (own) prev(shader, renderer);
    Object.assign(shader.uniforms, leafUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vLeaf;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
#ifdef USE_INSTANCING
  vLeaf.xyz = (instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vLeaf.xyz = transformed;
#endif
  vLeaf.w = 1.0 - smoothstep(90.0, 150.0, distance(vLeaf.xyz, cameraPosition));
  // Shorten the numbers: far from the origin a phone's floats would blur the noise's cells.
  vLeaf.xyz -= floor(cameraPosition / 128.0) * 128.0;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
varying vec4 vLeaf;
uniform float uLeaf;
float leafHash(vec3 p) {
  p = fract(mod(p, 128.0) * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float leafNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(leafHash(i), leafHash(i + vec3(1, 0, 0)), f.x),
        mix(leafHash(i + vec3(0, 1, 0)), leafHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(leafHash(i + vec3(0, 0, 1)), leafHash(i + vec3(1, 0, 1)), f.x),
        mix(leafHash(i + vec3(0, 1, 1)), leafHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
float leafAmt = uLeaf * vLeaf.w;
// Leaves only: bark and moss are not green enough.
leafAmt *= smoothstep(0.02, 0.06, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
if (leafAmt > 0.01) {
  float dab = leafNoise(vLeaf.xyz * vec3(1.0, 2.0, 1.0)) * 0.6 + leafNoise(vLeaf.xyz * 3.0) * 0.4;
  diffuseColor.rgb *= mix(1.0, 0.7 + 0.55 * smoothstep(0.28, 0.72, dab), leafAmt);
}`,
      );
  };
  m.customProgramCacheKey = () => prevKey + '|leaves';
  return m;
}
