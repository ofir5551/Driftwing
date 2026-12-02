import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import { createChunkGeometry, type HeightField } from '../Terrain';
import type { DuneLayout } from './DuneLayout';

/**
 * The Dune Sea's ground: the vertex colour (orange sand, paler and pinker up toward the crests,
 * deeper in the troughs and on the slip faces; the corridors' grey-brown gravel; the oases'
 * mud, wet banks and green gardens; a buried city's pale swept floor) and, in the terrain
 * shader, the wind's ripples: fine asymmetric stripes across the wind (bright on their backs,
 * shaded in their lee) on the windward sand and the floors, none on the slip faces, where the
 * sand pours down in faint streaks instead; gravel speckles; the gardens' rows. Read from a
 * per-vertex `aDune` (ripple share, gravel share, oasis share) and `aSlip` (slip-face share).
 */

const C = {
  trough: new THREE.Color('#d8975a'),
  sand: new THREE.Color('#e7ad6d'),
  crest: new THREE.Color('#f1c690'),
  red: new THREE.Color('#dc8a4f'),
  slip: new THREE.Color('#d9965c'),
  gravel: new THREE.Color('#b38a63'),
  gravelDark: new THREE.Color('#8f6c50'),
  hollow: new THREE.Color('#b08a62'),
  wet: new THREE.Color('#7d6249'),
  garden: new THREE.Color('#6f8a3c'),
  gardenPale: new THREE.Color('#93a457'),
  swept: new THREE.Color('#dcbc8e'),
};
const tmp = new THREE.Color();

export function duneColor(
  L: DuneLayout,
  f: HeightField,
  x: number,
  z: number,
  y: number,
  slope: number,
  out: THREE.Color,
): THREE.Color {
  const t = f.tint(x, z);
  L.height(x, z);
  const dune = L.hDune;
  // Sand: deeper in the troughs, paler toward the crests, the tall dunes redder.
  out.copy(C.trough).lerp(C.sand, smoothstep(1, 14, dune));
  out.lerp(C.red, smoothstep(40, 100, dune) * 0.45 * (0.6 + 0.4 * t));
  out.lerp(C.crest, smoothstep(0.5, 0.95, dune / Math.max(L.rH, 30)) * 0.5);
  out.lerp(C.slip, smoothstep(0.35, 0.6, slope) * 0.4);
  // The corridors' floor: grey-brown gravel where the sand thins out.
  const gravel = 1 - smoothstep(0.6, 2.6, dune + t * 0.8);
  tmp.copy(C.gravel).lerp(C.gravelDark, clamp(0.5 - t, 0, 1) * 0.5);
  out.lerp(tmp, gravel * 0.85);
  const o = L.oasisAt(x, z);
  if (o && L.oE < 1.25) {
    const e = L.oE;
    const d = e * o.grove;
    // The hollow's mud, the gardens among the palms, the dark wet bank at the water.
    const hollow = 1 - smoothstep(0.85, 1.25, e);
    out.lerp(C.hollow, hollow * 0.8);
    const garden =
      smoothstep(o.r * 1.4, o.r * 2, d) *
      (1 - smoothstep(0.6, 0.9, e)) *
      (L.inVillage(o, x, z) ? 0 : 1);
    tmp.copy(C.garden).lerp(C.gardenPale, clamp(0.5 + t, 0, 1));
    out.lerp(tmp, garden * (0.55 + 0.35 * Math.sin(x * 0.13 + z * 0.07 + t * 3)));
    out.lerp(C.wet, 1 - smoothstep(0.1, 1.2, y));
  }
  return out.multiplyScalar(0.97 + 0.04 * t);
}

/** Terrain geometry with the `aDune` attribute (see the module comment) and its own index. */
export function createDuneGeometry(res: number): THREE.BufferGeometry {
  const g = createChunkGeometry(res);
  const n = res + 1;
  g.setAttribute('aDune', new THREE.BufferAttribute(new Float32Array(n * n * 4), 4));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(res * res * 6), 1));
  return g;
}

/**
 * After a chunk's heights: its `aDune`, and its triangles, each quad split along the diagonal
 * whose ends are nearer in height, so the split runs along a crest instead of across it (the
 * shared index alternates the diagonal, which saws a sharp crest into teeth).
 */
export function fillDunes(
  L: DuneLayout,
  g: THREE.BufferGeometry,
  ox: number,
  oz: number,
  size: number,
  res: number,
): void {
  const a = g.getAttribute('aDune') as THREE.BufferAttribute;
  const A = a.array as Float32Array;
  const P = g.getAttribute('position').array as Float32Array;
  const n = res + 1;
  const step = size / res;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ox + i * step;
      const z = oz + j * step;
      const k = (j * n + i) * 4;
      L.height(x, z);
      const dune = L.hDune;
      const slip = L.rY > 2 && L.rY >= dune - L.hTrans - 0.5 ? L.rSlip : 0;
      const o = L.oasisAt(x, z);
      const oasis = o ? 1 - smoothstep(0.75, 1.1, L.oE) : 0;
      const gravel = 1 - smoothstep(0.6, 2.6, dune);
      A[k] = (1 - oasis) * (1 - slip * 0.85);
      A[k + 1] = gravel * (1 - oasis);
      A[k + 2] = oasis;
      A[k + 3] = slip;
    }
  a.needsUpdate = true;
  const index = g.getIndex()!;
  const idx = index.array as Uint32Array;
  let w = 0;
  for (let j = 0; j < res; j++)
    for (let i = 0; i < res; i++) {
      const p0 = j * n + i;
      const p1 = p0 + 1;
      const p2 = p0 + n;
      const p3 = p2 + 1;
      const ad = Math.abs(P[p0 * 3 + 1] - P[p3 * 3 + 1]);
      const bc = Math.abs(P[p1 * 3 + 1] - P[p2 * 3 + 1]);
      if (bc < ad) {
        idx[w++] = p0;
        idx[w++] = p2;
        idx[w++] = p1;
        idx[w++] = p1;
        idx[w++] = p2;
        idx[w++] = p3;
      } else {
        idx[w++] = p0;
        idx[w++] = p2;
        idx[w++] = p3;
        idx[w++] = p0;
        idx[w++] = p3;
        idx[w++] = p1;
      }
    }
  index.needsUpdate = true;
}

const VERT = /* glsl */ `
attribute vec4 aDune;
varying vec4 vDune;`;

const FRAG_PARS = /* glsl */ `
varying vec4 vDune;`;

const FRAG = /* glsl */ `
{
  float dDist = distance(vGPos, cameraPosition);
  float dRip = clamp(vDune.x, 0.0, 1.0);
  float dGrav = clamp(vDune.y, 0.0, 1.0);
  float dOasis = clamp(vDune.z, 0.0, 1.0);
  float dSlip = clamp(vDune.w, 0.0, 1.0);
  // The wind's ripples: across the wind (it blows along +z), wandering, a gentle back and a
  // short shaded lee. Two scales: fine ones near the bird, broader ones that hold from altitude.
  vec2 dp = vGPos.xz;
  float dWarp = gNoise(dp * 0.045) * 3.0 + gNoise(dp * 0.17 + 4.0) * 0.6;
  float dS1 = fract((dp.y + dp.x * 0.18 + dWarp) / 1.3);
  float dS2 = fract((dp.y - dp.x * 0.12 + dWarp * 2.2) / 4.2);
  float dR1 = smoothstep(0.0, 0.78, dS1) - smoothstep(0.78, 1.0, dS1) * 1.4;
  float dR2 = smoothstep(0.0, 0.78, dS2) - smoothstep(0.78, 1.0, dS2) * 1.4;
  float dNear1 = 1.0 - smoothstep(25.0, 120.0, dDist);
  float dNear2 = 1.0 - smoothstep(90.0, 420.0, dDist);
  float dRipple = (dR1 * 0.09 * dNear1 + dR2 * 0.07 * dNear2) * dRip;
  diffuseColor.rgb *= 1.0 + dRipple;
  // Slip faces: sand poured down in faint streaks straight down the slope.
  if (dSlip > 0.01) {
    float dSt = gNoise(vec2(dp.y * 0.9, dp.x * 0.05)) + gNoise(vec2(dp.x * 0.9, dp.y * 0.05));
    diffuseColor.rgb *= 1.0 + (dSt - 1.0) * 0.08 * dSlip * (1.0 - smoothstep(60.0, 260.0, dDist));
  }
  // Gravel: dark pebbles and paler grit.
  if (dGrav > 0.01) {
    // Round pebbles, each a dab in its own cell (square cells read as pixels up close).
    vec2 dpc = dp * 3.4;
    float dPeb = gHash(floor(dpc));
    float dRound = smoothstep(0.42, 0.22, length(fract(dpc) - 0.5 + (gHash(floor(dpc) + 3.1) - 0.5) * 0.3));
    float dGrit = (step(0.82, dPeb) * 0.2 - step(dPeb, 0.1) * 0.08) * dRound;
    diffuseColor.rgb *= 1.0 - dGrit * dGrav * (1.0 - smoothstep(40.0, 160.0, dDist));
  }
  // The gardens' furrows among the palms.
  if (dOasis > 0.01) {
    float dRow = sin(dot(dp, vec2(0.83, 0.55)) * 2.2 + gNoise(dp * 0.05) * 4.0);
    diffuseColor.rgb *= 1.0 + smoothstep(0.3, 1.0, dRow) * 0.08 * dOasis * (1.0 - smoothstep(40.0, 200.0, dDist));
  }
}`;

/**
 * Paints the wind's ripples, the slip faces' streaks, the gravel and the gardens on the Dune
 * Sea's terrain material. Apply after withGroundDetail (it uses that patch's noise and position).
 */
export function withDuneLand<T extends THREE.Material>(m: T): T {
  const prev = m.onBeforeCompile.bind(m);
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT}`)
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vDune = aDune;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG}`);
  };
  m.customProgramCacheKey = () => `${prevKey()}|duneland`;
  return m;
}
