import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import { createChunkGeometry, type HeightField } from '../Terrain';
import { BLOCK, type IvyLayout } from './IvyLayout';

/**
 * Ivy City's ground: the vertex colour (grass and woodland floor on the blocks, the
 * streets' grey given back to green where the city is wildest, the canals' and ponds' dark
 * beds) and, in the terrain shader, the streets themselves, painted per pixel from the same
 * grid the layout uses: cracked asphalt with grass in every crack, pale paving down the
 * kerbs with weeds in its joints, the avenues' faded dashed line and the zebra crossings at
 * each plaza, all fading under moss and grass as the district grows wild (`aIvy`: wild,
 * wet, forest).
 */

const C = {
  grass: new THREE.Color('#8fb865'),
  meadow: new THREE.Color('#b8c875'),
  wood: new THREE.Color('#5f8a48'),
  road: new THREE.Color('#8a877f'),
  roadWild: new THREE.Color('#7f9a5c'),
  bed: new THREE.Color('#4d5f3e'),
  bedDeep: new THREE.Color('#38493a'),
  bank: new THREE.Color('#7d8c5a'),
};
const tmp = new THREE.Color();

export function ivyColor(
  L: IvyLayout,
  f: HeightField,
  x: number,
  z: number,
  y: number,
  _slope: number,
  out: THREE.Color,
): THREE.Color {
  const t = f.tint(x, z);
  if (y < 0)
    return out
      .copy(C.bed)
      .lerp(C.bedDeep, smoothstep(-0.4, -2, y))
      .multiplyScalar(0.96 + 0.05 * t);
  const d = L.kerb(x, z);
  if (d < 0) {
    const wild = L.wild(x, z);
    out.copy(C.road).lerp(C.roadWild, clamp(0.25 + wild * 0.75 + t * 0.2, 0, 1));
    return out.lerp(C.bank, 1 - smoothstep(0.2, 1.2, y));
  }
  const fr = f.forest(x, z);
  tmp.copy(C.grass).lerp(C.meadow, clamp(0.4 + t * 0.8, 0, 1));
  out.copy(tmp).lerp(C.wood, smoothstep(0.2, 0.8, fr));
  const b = L.blockAt(x, z);
  if (b && b.kind === BLOCK.Built && L.inBuilding(b, x, z, 3)) out.lerp(C.road, 0.35);
  out.lerp(C.bank, 1 - smoothstep(0.2, 1.2, y));
  return out.multiplyScalar(0.96 + 0.05 * t);
}

/** Terrain geometry with the `aIvy` attribute (see the module comment). */
export function createIvyGeometry(res: number): THREE.BufferGeometry {
  const g = createChunkGeometry(res);
  const n = res + 1;
  g.setAttribute('aIvy', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
  return g;
}

export function fillIvy(
  L: IvyLayout,
  g: THREE.BufferGeometry,
  ox: number,
  oz: number,
  size: number,
  res: number,
): void {
  const a = g.getAttribute('aIvy') as THREE.BufferAttribute;
  const A = a.array as Float32Array;
  const n = res + 1;
  const step = size / res;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ox + i * step;
      const z = oz + j * step;
      const k = (j * n + i) * 3;
      A[k] = L.wild(x, z);
      A[k + 1] = L.wetness(x, z);
      A[k + 2] = L.inHome(x, z) ? 1 : 0;
    }
  a.needsUpdate = true;
}

const VERT = /* glsl */ `
attribute vec3 aIvy;
varying vec3 vIvy;`;

const FRAG_PARS = /* glsl */ `
uniform vec4 uIvyGrid;
varying vec3 vIvy;`;

const FRAG = /* glsl */ `
{
  float iNear = 1.0 - smoothstep(60.0, 420.0, distance(vGPos, cameraPosition));
  vec2 p = vGPos.xz;
  // Distances from the avenue's and the street's centre lines (the layout's grid).
  float ca = p.x - floor(p.x / uIvyGrid.x + 0.5) * uIvyGrid.x;
  float cs = p.y - floor(p.y / uIvyGrid.y + 0.5) * uIvyGrid.y;
  float ka = abs(ca) - uIvyGrid.z;
  float ks = abs(cs) - uIvyGrid.w;
  float inStreet = (1.0 - step(0.0, min(ka, ks))) * (1.0 - step(0.5, vIvy.z));
  float above = smoothstep(-0.25, 0.15, vGPos.y);
  if (inStreet > 0.5 && above > 0.0 && iNear > 0.0) {
    float wild = clamp(vIvy.x, 0.0, 1.0);
    vec3 base = diffuseColor.rgb;
    // The pavement down each kerb (3.5 m) and the road between.
    float kerbD = -max(ka < 0.0 ? ka : -99.0, ks < 0.0 ? ks : -99.0);
    float walk = 1.0 - step(3.5, kerbD);
    vec3 road = base * 0.92;
    // Paving slabs with weeds in the joints.
    vec2 tile = fract(p / 1.6);
    float joint = 1.0 - step(0.08, min(tile.x, tile.y)) * step(min(tile.x, tile.y), 1.0);
    vec3 pave = mix(base * 1.18 + vec3(0.03), vec3(0.36, 0.48, 0.24), joint * 0.8);
    vec3 c = mix(road, pave, walk);
    // The kerb's edge stone.
    c = mix(c, base * 1.3 + vec3(0.04), (1.0 - smoothstep(0.0, 0.35, abs(kerbD - 3.5))) * 0.7);
    // Faded markings: the avenue's dashed centre line, a zebra at each crossing's plaza.
    float dash = (1.0 - step(0.18, abs(ca))) * step(0.5, fract(p.y / 9.0)) * step(0.0, ks);
    float zebra = step(0.5, fract(p.x / 1.4)) * (1.0 - step(2.2, abs(abs(cs) - uIvyGrid.w - 5.5)))
      * step(ka, 0.0) * step(0.0, ks - 3.0);
    float fade = (0.55 - 0.45 * wild) * (0.4 + 0.6 * gNoise(p * 0.35));
    c = mix(c, vec3(0.86, 0.84, 0.74), clamp(dash + zebra, 0.0, 1.0) * fade * (1.0 - walk));
    // Cracks with grass in them, more and wider the wilder the district.
    float cr = abs(gNoise(p * 0.21) - 0.5) + abs(gNoise(p * 0.53 + 4.1) - 0.5) * 0.5;
    float crack = 1.0 - smoothstep(0.012, 0.03 + 0.05 * wild, cr);
    vec3 green = mix(vec3(0.33, 0.47, 0.22), vec3(0.52, 0.62, 0.3), gNoise(p * 0.9));
    c = mix(c, green, crack * 0.85);
    // Moss and grass reclaiming the road in drifts.
    float claim = smoothstep(0.62 - 0.45 * wild, 0.8 - 0.3 * wild, gNoise(p * 0.06 + 3.0) * 0.7 + gNoise(p * 0.3) * 0.3);
    c = mix(c, green * 1.05, claim * 0.9);
    // Puddles from the night's rain on the dry roads: a sheen of the sky.
    float pud = smoothstep(0.72, 0.78, gNoise(p * 0.11 + 9.0)) * (1.0 - walk) * (1.0 - wild);
    c = mix(c, c * 0.7 + vec3(0.06, 0.08, 0.1), pud * 0.8);
    diffuseColor.rgb = mix(diffuseColor.rgb, c, iNear * above);
  }
}`;

/**
 * Paints the streets on Ivy City's terrain material from the layout's grid. Apply after
 * withGroundDetail (it uses that patch's noise and position).
 */
export function withIvyLand<T extends THREE.Material>(m: T, L: IvyLayout): T {
  const grid = new THREE.Vector4(L.PA, L.PS, L.hA, L.hS);
  const prev = m.onBeforeCompile.bind(m);
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uIvyGrid = { value: grid };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT}`)
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vIvy = aIvy;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG}`);
  };
  m.customProgramCacheKey = () => `${prevKey()}|ivyland`;
  return m;
}
