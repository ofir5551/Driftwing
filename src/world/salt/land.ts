import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import { createChunkGeometry, type HeightField } from '../Terrain';
import type { SaltLayout } from './SaltLayout';

/**
 * Salt Mirror's ground: the vertex colour (white crust, the greyer salt under the film, damp
 * edges, the lagoons' red and pink beds and borax rims, the islands' fossil-coral rock with tufts
 * of straw-yellow grass) and, in the terrain shader, the crust's hexagons: the salt cracks into
 * polygons a couple of metres across whose rims push up into low white ridges, sharp on the dry
 * crust and faint under the water. Read from a per-vertex `aSalt` (dry crust share, lagoon
 * share, island share).
 */

const C = {
  crust: new THREE.Color('#f5f2ec'),
  crustWarm: new THREE.Color('#efe5d6'),
  damp: new THREE.Color('#d7d2cb'),
  bed: new THREE.Color('#e2e0dc'),
  borax: new THREE.Color('#fbf8f2'),
  algae: new THREE.Color('#b44a35'),
  algaeDeep: new THREE.Color('#8e3a2e'),
  pink: new THREE.Color('#dc9384'),
  rock: new THREE.Color('#a88368'),
  rockPale: new THREE.Color('#ccb79b'),
  rockDark: new THREE.Color('#7f6152'),
  straw: new THREE.Color('#c4ae64'),
  scree: new THREE.Color('#d6c8b2'),
};
const tmp = new THREE.Color();

export function saltColor(
  L: SaltLayout,
  f: HeightField,
  x: number,
  z: number,
  y: number,
  slope: number,
  out: THREE.Color,
): THREE.Color {
  const t = f.tint(x, z);
  const I = L.islandAt(x, z);
  const s = L.iS;
  if (I && s < 1) {
    // Fossil coral: warm brown rock, paler where the noise lifts, darker on the steep faces,
    // straw-yellow grass in the hollows and pale scree down at the shore.
    out.copy(C.rock).lerp(C.rockPale, clamp(0.5 + t * 0.9, 0, 1) * 0.6);
    out.lerp(C.rockDark, smoothstep(0.35, 0.75, slope) * 0.7);
    const grass =
      smoothstep(0.2, 0.7, 1 - slope) *
      smoothstep(-0.2, 0.5, Math.sin(x * 0.07 + z * 0.05 + t * 4));
    out.lerp(C.straw, grass * 0.55 * (1 - smoothstep(0.85, 0.98, s)));
    out.lerp(C.scree, smoothstep(0.9, 0.995, s));
    return out.multiplyScalar(0.96 + 0.05 * t);
  }
  const lg = L.lagoonAt(x, z);
  if (lg && L.lS < 1.15) {
    const e = L.lS;
    // Red water: the algae's rust in the deep middle, pink in the shallows, then white borax.
    out
      .copy(C.algaeDeep)
      .lerp(C.algae, smoothstep(0.1, 0.6, e))
      .lerp(C.pink, smoothstep(0.6, 0.95, e));
    out.lerp(C.borax, smoothstep(0.96, 1.04, e));
    return out.multiplyScalar(0.97 + 0.04 * t);
  }
  if (y < 0) out.copy(C.bed).lerp(C.crust, smoothstep(-0.25, -0.02, y) * 0.4);
  else {
    tmp.copy(C.crust).lerp(C.crustWarm, clamp(0.5 + t * 0.8, 0, 1) * 0.6);
    // Damp salt at the water's edge.
    out.copy(C.damp).lerp(tmp, smoothstep(0.01, 0.11, y));
  }
  return out.multiplyScalar(0.98 + 0.03 * t);
}

/** Terrain geometry with the `aSalt` attribute (see the module comment). */
export function createSaltGeometry(res: number): THREE.BufferGeometry {
  const g = createChunkGeometry(res);
  const n = res + 1;
  g.setAttribute('aSalt', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
  return g;
}

export function fillSalt(
  L: SaltLayout,
  g: THREE.BufferGeometry,
  ox: number,
  oz: number,
  size: number,
  res: number,
): void {
  const a = g.getAttribute('aSalt') as THREE.BufferAttribute;
  const A = a.array as Float32Array;
  const n = res + 1;
  const step = size / res;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ox + i * step;
      const z = oz + j * step;
      const k = (j * n + i) * 3;
      const I = L.islandAt(x, z);
      A[k + 2] = I ? 1 - smoothstep(0.92, 1.0, L.iS) : 0;
      const lg = L.lagoonAt(x, z);
      A[k + 1] = lg ? 1 - smoothstep(0.92, 1.02, L.lS) : 0;
      A[k] = L.dryness(x, z);
    }
  a.needsUpdate = true;
}

const VERT = /* glsl */ `
attribute vec3 aSalt;
varying vec3 vSalt;`;

const FRAG_PARS = /* glsl */ `
varying vec3 vSalt;`;

// The hexagon cell round a point: hex grid on (1, sqrt 3), the nearer of two offset lattices'
// centres; returns the offset from that centre (its edge is 0.5 away along the flats).
const FRAG = /* glsl */ `
{
  float sNear = 1.0 - smoothstep(50.0, 210.0, distance(vGPos, cameraPosition));
  float sDry = clamp(vSalt.x, 0.0, 1.0);
  float sLag = clamp(vSalt.y, 0.0, 1.0);
  float sIsle = clamp(vSalt.z, 0.0, 1.0);
  float sOn = (1.0 - sIsle) * (1.0 - sLag);
  if (sOn > 0.01 && sNear > 0.0) {
    // A little wander, so the polygons are uneven, as the real crust's are.
    vec2 hp = vGPos.xz / 2.4;
    hp += (vec2(gNoise(vGPos.xz * 0.19), gNoise(vGPos.zx * 0.19 + 7.0)) - 0.5) * 0.9
      + (vec2(gNoise(vGPos.xz * 0.61 + 3.0), gNoise(vGPos.zx * 0.61 - 5.0)) - 0.5) * 0.25;
    vec2 hs = vec2(1.0, 1.7320508);
    vec4 hc = floor(vec4(hp, hp - vec2(0.5, 1.0)) / hs.xyxy) + 0.5;
    vec4 hh = vec4(hp - hc.xy * hs, hp - (hc.zw + 0.5) * hs);
    vec2 hg = dot(hh.xy, hh.xy) < dot(hh.zw, hh.zw) ? hh.xy : hh.zw;
    vec2 ha = abs(hg);
    float edge = 0.5 - max(dot(ha, normalize(hs)), ha.x);
    float ridge = 1.0 - smoothstep(0.0, mix(0.05, 0.09, sDry), edge);
    // Each polygon a slightly different white; the ridges brighter and the rims' feet shaded.
    float cell = gHash(floor((hp - hg) * 3.0 + 0.5));
    vec3 c = diffuseColor.rgb * (0.95 + 0.05 * cell);
    c *= 1.0 - 0.06 * smoothstep(0.03, 0.12, edge) * (1.0 - smoothstep(0.12, 0.3, edge));
    c = mix(c, vec3(1.0), ridge * 0.38);
    float k = sOn * sNear * mix(0.4, 1.0, sDry);
    diffuseColor.rgb = mix(diffuseColor.rgb, c, k);
  }
  if (sLag > 0.01) {
    // Streaks in the red water's bed: the algae drifts in bands.
    float st = gNoise(vec2(dot(vGPos.xz, vec2(0.05, 0.02)), dot(vGPos.xz, vec2(-0.02, 0.05))) * 2.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 0.84, 0.8), st * sLag * 0.6);
  }
}`;

/**
 * Paints the crust's hexagons and the lagoons' streaks on Salt Mirror's terrain material.
 * Apply after withGroundDetail (it uses that patch's noise and position).
 */
export function withSaltLand<T extends THREE.Material>(m: T): T {
  const prev = m.onBeforeCompile.bind(m);
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT}`)
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vSalt = aSalt;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG}`);
  };
  m.customProgramCacheKey = () => `${prevKey()}|saltland`;
  return m;
}
