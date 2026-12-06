import * as THREE from 'three';
import { Config } from '../../core/Config';
import { getToonGradient } from '../Terrain';

/** Shared per-frame uniforms of Ivy City's materials. */
export const ivyUniforms = {
  uIvySky: { value: new THREE.Color() },
  uIvyNight: { value: 0 },
  uIvyCover: {
    get value() {
      return Config.ivy.ivy;
    },
  },
};

const NOISE = /* glsl */ `
float ivHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float ivNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(ivHash(i), ivHash(i + vec2(1.0, 0.0)), f.x),
    mix(ivHash(i + vec2(0.0, 1.0)), ivHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;

/**
 * The buildings' material: toon light (the painterly light of the rest of the game) and a
 * facade painted per pixel in each box's own metres (every box is axis-aligned, so its unit
 * shape times its scale is metres from its corner): a style's wall colour (concrete, brick,
 * glass curtain, plaster), a grid of dark, empty windows (some broken through, some green with
 * what grows inside), rain streaks, a damp foot; ivy climbing from the ground in a ragged,
 * leafy sheet as far as the building's `ivy` share, and moss over every roof. Far away the
 * window grid fades to its average so it never shimmers. Per instance: `aBox` (style, ivy,
 * seed, wall stub).
 */
export function createFacadeMaterial(): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({ gradientMap: getToonGradient() });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, ivyUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
attribute vec4 aBox;
varying vec4 vBox;
varying vec3 vRel;
varying vec3 vExt;
varying vec3 vN;
varying vec3 vWP;`,
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
{
  vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vRel = vec3((transformed.x + 0.5) * sc.x, transformed.y * sc.y, (transformed.z + 0.5) * sc.z);
  vExt = sc;
  vN = objectNormal;
  vBox = aBox;
  vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
uniform vec3 uIvySky;
uniform float uIvyNight;
uniform float uIvyCover;
varying vec4 vBox;
varying vec3 vRel;
varying vec3 vExt;
varying vec3 vN;
varying vec3 vWP;
${NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
{
  float style = floor(vBox.x + 0.5);
  float seed = vBox.z;
  float far = smoothstep(140.0, 520.0, distance(vWP, cameraPosition));
  vec3 wall = style < 0.5 ? vec3(0.72, 0.70, 0.65)
    : style < 1.5 ? vec3(0.66, 0.42, 0.32)
    : style < 2.5 ? vec3(0.48, 0.58, 0.60)
    : vec3(0.84, 0.77, 0.63);
  wall *= 0.88 + 0.22 * fract(seed * 7.13);
  vec3 c = wall;
  float roof = step(0.5, vN.y);
  float along = abs(vN.x) > 0.5 ? vRel.z : vRel.x;
  float width = abs(vN.x) > 0.5 ? vExt.z : vExt.x;
  float h = vRel.y;
  vec2 q = vec2(along, h);
  float mottle = ivNoise(vWP.xz * 0.08 + vWP.y * 0.05 + seed * 40.0);
  if (roof < 0.5) {
    // Windows: floors of 3.6 m (3.9 for the glass towers), bays of 3.2 m.
    vec2 cell = vec2(style > 1.5 && style < 2.5 ? 2.4 : 3.2, style > 1.5 && style < 2.5 ? 3.9 : 3.6);
    vec2 f = fract(q / cell);
    vec2 id = floor(q / cell);
    float glassy = style > 1.5 && style < 2.5 ? 1.0 : 0.0;
    vec2 lo = mix(vec2(0.2, 0.28), vec2(0.06, 0.12), glassy);
    vec2 hi = mix(vec2(0.8, 0.84), vec2(0.94, 0.95), glassy);
    float win = step(lo.x, f.x) * step(f.x, hi.x) * step(lo.y, f.y) * step(f.y, hi.y);
    float inFace = step(1.0, along) * step(along, width - 1.0) * step(2.5, h) * step(h, vExt.y - 1.2);
    win *= inFace * (1.0 - vBox.w);
    float r = ivHash(id + seed * 91.0);
    // Empty rooms behind the frames: dark, a few broken right through to the sky behind, a
    // few green with what grows inside; glass keeps a cold sheen of the sky.
    vec3 room = vec3(0.13, 0.16, 0.15) * (0.8 + 0.4 * r);
    room = mix(room, vec3(0.25, 0.36, 0.2), step(0.86, r));
    room = mix(room, uIvySky * 0.55, glassy * step(r, 0.55) * (0.5 + 0.5 * f.y));
    vec3 avg = mix(c, room, glassy > 0.5 ? 0.55 : 0.28);
    c = mix(c, mix(room, avg, far), win);
    c = mix(c, avg, far * inFace);
    // A sill's shadow line under each row; streaks of rain-dark below the windows.
    c *= 1.0 - 0.12 * (1.0 - far) * step(f.y, lo.y) * step(lo.y - 0.06, f.y) * inFace;
    float streak = ivNoise(vec2(along * 1.3, h * 0.04 + seed * 13.0));
    c *= 1.0 - 0.14 * smoothstep(0.55, 0.85, streak) * (1.0 - glassy * 0.5);
    // The damp, green-stained foot.
    c = mix(c, c * vec3(0.62, 0.72, 0.55), 1.0 - smoothstep(0.0, 4.0 + 3.0 * mottle, h));
    // Ivy: a ragged sheet climbing from the ground, leafy at its upper edge, with tendrils.
    float reach = vBox.y * uIvyCover * vExt.y * (0.55 + 0.7 * ivNoise(vec2(along * 0.045, seed * 17.0)));
    float edge = reach + (ivNoise(q * 0.18 + seed) - 0.5) * 9.0;
    float sheet = 1.0 - smoothstep(edge - 1.5, edge + 1.5, h);
    // Leaves: two octaves of soft noise, rotated off the facade's grid so no rows show; the
    // fine one fades out with distance before it can shimmer.
    float nearLeaf = 1.0 - smoothstep(25.0, 110.0, distance(vWP, cameraPosition));
    float coarse = ivNoise(mat2(0.8, -0.6, 0.6, 0.8) * q * 0.75 + seed * 3.0);
    float fine = ivNoise(mat2(0.47, 0.88, -0.88, 0.47) * q * 2.3 + seed * 5.0);
    float leaves = mix(coarse, coarse * 0.55 + fine * 0.45, nearLeaf);
    float patches = smoothstep(0.38, 0.62, ivNoise(q * 0.09 + seed * 3.0) + sheet * 0.45);
    float ivy = sheet * patches;
    // Tendrils hanging from the roofline.
    float hang = smoothstep(vExt.y - 6.0 - 14.0 * ivNoise(vec2(along * 0.11, seed * 9.0)), vExt.y, h)
      * step(0.5, ivNoise(vec2(along * 0.35, seed * 2.0))) * step(0.25, vBox.y);
    ivy = max(ivy, hang * smoothstep(0.3, 0.6, leaves));
    vec3 leaf = mix(vec3(0.24, 0.40, 0.18), vec3(0.46, 0.62, 0.28), leaves);
    // Sunlit leaves catching the light here and there, close up.
    leaf = mix(leaf, vec3(0.6, 0.68, 0.32), smoothstep(0.68, 0.84, fine) * nearLeaf * 0.5);
    c = mix(c, mix(leaf, vec3(0.34, 0.48, 0.24), far), ivy * smoothstep(0.0, 0.2, vBox.y));
  } else {
    // Moss and grass over the roofs, bare concrete showing through.
    float m = smoothstep(0.3, 0.7, ivNoise(vWP.xz * 0.12 + seed * 7.0));
    c = mix(wall * 0.9, vec3(0.42, 0.55, 0.28) * (0.85 + 0.3 * mottle), 0.35 + 0.55 * m);
  }
  diffuseColor.rgb = c;
}`,
      );
  };
  mat.customProgramCacheKey = () => 'ivyfacade';
  return mat;
}
