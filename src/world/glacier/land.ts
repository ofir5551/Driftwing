import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import { createChunkGeometry, type HeightField } from '../Terrain';
import type { GlacierLayout } from './GlacierLayout';
import { trackDist, type Track } from './GlacierSites';
import { ICE_PARS, iceUniforms } from './materials';

/**
 * The Glacier Shelf's ground: the vertex colour (the dark sea floor, the shelf's snow with a
 * cold tint in its hollows, a nunatak's dark rock) and, in the terrain shader, the ice cliffs
 * painted blue and deepening toward the water (strata, flutes down the face, a wave-cut notch
 * at the waterline, light glowing through the ice), the snow's wind ripples, the crevasse
 * fields running parallel to the edge, the meltwater (turquoise pools and blue streams cut a
 * little into the snow, glassy, holding the sky and the sun's glitter, a slushy rim round
 * them), the sled tracks (two treads, the snow packed between), and glints. Read from a
 * per-vertex `aGlacier` (distance from the water's edge, rock share, crevasse field, signed
 * metres into meltwater) and `aFace` (the cliff's smooth facing, signed metres across a track).
 */

const C = {
  bed: new THREE.Color('#14303f'),
  shallows: new THREE.Color('#2f6680'),
  snow: new THREE.Color('#eef3f8'),
  cold: new THREE.Color('#d4e2ee'),
  warm: new THREE.Color('#f6f2ee'),
  cliff: new THREE.Color('#a9d0e6'),
  rock: new THREE.Color('#4a4d57'),
  rockLight: new THREE.Color('#6b6a70'),
};
const tmp = new THREE.Color();

export function glacierColor(
  L: GlacierLayout,
  f: HeightField,
  x: number,
  z: number,
  y: number,
  slope: number,
  out: THREE.Color,
): THREE.Color {
  const t = f.tint(x, z);
  if (y < -0.3) return out.copy(C.shallows).lerp(C.bed, smoothstep(-0.5, -16, y));
  const b = L.bank(x, z);
  // Snow, cold in the swell's hollows, warmer on its crests.
  out
    .copy(C.snow)
    .lerp(C.cold, smoothstep(0.1, 0.7, t) * 0.6)
    .lerp(C.warm, smoothstep(-0.2, -0.7, t) * 0.5);
  // The cliffs (the shader paints them; this is their blue under it).
  out.lerp(C.cliff, smoothstep(0.45, 0.7, slope) * (1 - smoothstep(14, 24, b)));
  // A nunatak's rock: dark where steep, the snow holding on its flatter ground.
  const pk = b > 80 ? L.peak(x, z, b) : 0;
  if (pk > 2) {
    tmp.copy(C.rock).lerp(C.rockLight, smoothstep(-0.4, 0.6, t));
    out.lerp(tmp, smoothstep(3, 16, pk) * smoothstep(0.25, 0.5, slope));
  }
  return out;
}

/** Terrain geometry with `aGlacier`, `aFace` and its own index (see `fillGlacier`). */
export function createGlacierGeometry(res: number): THREE.BufferGeometry {
  const geo = createChunkGeometry(res);
  const n = res + 1;
  geo.setAttribute('aGlacier', new THREE.BufferAttribute(new Float32Array(n * n * 4), 4));
  geo.setAttribute('aFace', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(res * res * 6), 1));
  return geo;
}

/**
 * After a chunk's heights: its `aGlacier`, the cliffs' smooth facing (down the bank's slope,
 * near an edge), and its triangles, each quad split along the diagonal whose ends are nearer
 * in height, so the split runs along the cliff's foot or lip rather than across it (as the
 * fjords and the coast).
 */
const trackScratch: Track[] = [];

export function fillGlacier(
  L: GlacierLayout,
  geo: THREE.BufferGeometry,
  ox: number,
  oz: number,
  size: number,
  res: number,
): void {
  const n = res + 1;
  const step = size / res;
  const P = geo.getAttribute('position').array as Float32Array;
  const attr = geo.getAttribute('aGlacier') as THREE.BufferAttribute;
  const a4 = attr.array as Float32Array;
  const faceAttr = geo.getAttribute('aFace') as THREE.BufferAttribute;
  const f3 = faceAttr.array as Float32Array;
  const tracks = L.sites.tracksIn(ox, oz, ox + size, oz + size, 10, trackScratch);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = ox + i * step;
      const z = oz + j * step;
      L.landAt(x, z, a4, k * 4);
      const b = a4[k * 4];
      if (b > -6 && b < 30) {
        const e = 2;
        const gx = L.bank(x + e, z) - L.bank(x - e, z);
        const gz = L.bank(x, z + e) - L.bank(x, z - e);
        const g = Math.hypot(gx, gz) || 1;
        f3[k * 3] = -gx / g;
        f3[k * 3 + 1] = -gz / g;
      } else {
        f3[k * 3] = 0;
        f3[k * 3 + 1] = 0;
      }
      f3[k * 3 + 2] = tracks.length > 0 ? trackDist(tracks, x, z) : 8;
    }
  attr.needsUpdate = true;
  faceAttr.needsUpdate = true;
  const index = geo.getIndex()!;
  const idx = index.array as Uint32Array;
  let w = 0;
  for (let j = 0; j < res; j++)
    for (let i = 0; i < res; i++) {
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      if (Math.abs(P[b * 3 + 1] - P[c * 3 + 1]) < Math.abs(P[a * 3 + 1] - P[d * 3 + 1])) {
        idx[w++] = a;
        idx[w++] = c;
        idx[w++] = b;
        idx[w++] = b;
        idx[w++] = c;
        idx[w++] = d;
      } else {
        idx[w++] = a;
        idx[w++] = c;
        idx[w++] = d;
        idx[w++] = a;
        idx[w++] = d;
        idx[w++] = b;
      }
    }
  index.needsUpdate = true;
}

const PARS = /* glsl */ `
${ICE_PARS}
varying vec4 vGlacier;
varying vec3 vFace;`;

/** Colour pass: after GroundDetail's paint (anchored before alphamap_fragment). */
const COLOR = /* glsl */ `
vec3 glN = normalize(vGNrm);
float glDist = distance(vGPos, cameraPosition);
float glNear = 1.0 - smoothstep(260.0, 650.0, glDist);
float glFaceLen = length(vFace.xy);
// Wall or snow: a ramp broken by noise, so the lattice never shows as a zigzag.
float glSteep = smoothstep(0.32, 0.6, 1.0 - glN.y + 0.16 * (iceNoise(vGPos.xz * 0.12) - 0.5));
float glRock = vGlacier.y;
float glWall = glSteep * step(0.3, vGPos.y) * (1.0 - glRock) * smoothstep(0.3, 0.6, glFaceLen);
// The face as the edge faces it, smooth: the lattice's own normals on a wall this steep facet
// into rows of glints under the toon ramp.
vec3 glWallN = normalize(vec3(vFace.x, 0.1, vFace.y) + 1e-5);
float glWet = 0.0;
vec2 glTg = vec2(-glWallN.z, glWallN.x);
float glAlong = dot(vGPos.xz, glTg);
if (glWall > 0.0) {
  // Deep blue at the waterline, paling up the face to the snow at the lip.
  vec3 ice = mix(vec3(0.2, 0.5, 0.74), vec3(0.74, 0.89, 0.96), smoothstep(1.0, 36.0, vGPos.y));
  // The wave-cut notch: a darker turquoise band the sea has hollowed.
  ice = mix(ice, vec3(0.12, 0.5, 0.6), (1.0 - smoothstep(0.5, 3.4, vGPos.y)) * 0.75);
  // Flutes down the face, and slabs where it calved.
  float flute = iceNoise(vec2(glAlong * 0.32, vGPos.y * 0.025));
  float slab = iceNoise(vec2(glAlong * 0.045, vGPos.y * 0.06) + 4.0);
  ice *= 0.88 + 0.18 * flute + 0.1 * smoothstep(0.55, 0.8, slab);
  ice *= iceStrata(vGPos, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, ice, glWall);
}
float glTop = (1.0 - glSteep) * step(0.8, vGPos.y) * (1.0 - glRock);
if (glTop > 0.0 && glNear > 0.0) {
  // Sastrugi: wind ripples across the prevailing wind, in drifts.
  vec2 wd = vec2(0.8, 0.6);
  float rip = iceNoise(vec2(dot(vGPos.xz, wd) * 0.85, dot(vGPos.xz, vec2(-wd.y, wd.x)) * 0.07));
  float drift = smoothstep(0.35, 0.7, iceNoise(vGPos.xz * 0.035));
  diffuseColor.rgb *= 1.0 - 0.07 * glNear * glTop * rip * drift;
}
// Crevasses: dark blue lines running parallel to the edge where the ice flexes, broken into
// lengths, a paler lip either side.
if (vGlacier.z > 0.01 && glTop > 0.0) {
  float cb = vGlacier.x * 0.15 + iceNoise(vGPos.xz * 0.018) * 2.4;
  float d = abs(fract(cb) - 0.5);
  float len = smoothstep(0.38, 0.62, iceNoise(vec2(glAlong * 0.03, floor(cb) * 3.1)));
  float core = (1.0 - smoothstep(0.012, 0.035, d)) * len * vGlacier.z;
  float lip = (1.0 - smoothstep(0.03, 0.07, d)) * len * vGlacier.z;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.8, 0.93), lip * 0.6 * glTop);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.32, 0.58), core * glTop);
}
// Sled tracks: two treads a snowcat packed, the snow between them smoothed, fading far off.
float glTr = abs(vFace.z);
if (glTr < 3.2 && glTop > 0.0) {
  float tread = (1.0 - smoothstep(0.45, 0.75, abs(glTr - 1.6))) * glNear;
  float ribs = 0.75 + 0.25 * step(0.5, fract(dot(vGPos.xz, vec2(0.7, 0.7)) * 1.8));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.8, 0.88) * ribs, tread * 0.55 * glTop);
  diffuseColor.rgb *= 1.0 + 0.05 * (1.0 - smoothstep(0.6, 1.0, glTr)) * glTop;
}
// Meltwater: a slushy pale rim, then turquoise deepening to blue toward the middle; glassy,
// taking the sky at a low angle (the glitter is in the emissive pass).
float glM = vGlacier.w;
if (glM > -2.2 && glRock < 0.5) {
  glWet = smoothstep(-0.25, 0.35, glM) * (1.0 - glRock * 2.0);
  float rim = smoothstep(-2.2, -0.7, glM) * (1.0 - glWet);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.9, 0.95), rim * 0.7);
  vec3 water = mix(vec3(0.42, 0.9, 0.92), vec3(0.08, 0.45, 0.85), smoothstep(0.3, 4.5, glM));
  // Ripples drifting across it.
  water *= 0.94 + 0.08 * iceNoise(vGPos.xz * 0.6 + vec2(uIceTime * 0.3, 0.0));
  vec3 vv = normalize(cameraPosition - vGPos);
  float fres = pow(1.0 - clamp(vv.y, 0.0, 1.0), 4.0);
  water = mix(water, uIceSky * 1.1, fres * 0.35);
  diffuseColor.rgb = mix(diffuseColor.rgb, water, glWet);
}`;

/** Normal pass: the cliffs' facing and flutes (anchored before emissivemap_fragment). */
const NORMAL = /* glsl */ `
vec3 glWn = glN;
// Meltwater lies flat and still.
if (glWet > 0.0) normal = normalize(mix(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, glWet));
if (glWall > 0.0) {
  glWn = glWallN;
  if (glNear > 0.0) {
    float r0 = iceNoise(vec2(glAlong * 0.32, vGPos.y * 0.025));
    float dA = (iceNoise(vec2((glAlong + 0.8) * 0.32, vGPos.y * 0.025)) - r0) / 0.8;
    glWn = normalize(glWallN - vec3(glTg.x, 0.0, glTg.y) * dA * 2.2 * glNear);
  }
  normal = normalize(mix(normal, (viewMatrix * vec4(glWn, 0.0)).xyz, glWall));
}`;

/** Emissive pass: light through the cliffs, glints on the snow. */
const GLOW = /* glsl */ `
totalEmissiveRadiance += iceGlow(vGPos, glWn, 0.9) * glWall;
totalEmissiveRadiance += uIceSunColor * iceGlint(vGPos, glN) * 3.0 * glTop * (1.0 - glWet);
// The sun's glitter on the meltwater, and its glow through the shallow water by day.
if (glWet > 0.0) {
  vec3 glV = normalize(cameraPosition - vGPos);
  vec3 glR = reflect(-glV, vec3(0.0, 1.0, 0.0));
  float glSpec = pow(max(dot(glR, uIceSun), 0.0), 180.0) * (0.6 + 0.8 * iceNoise(vGPos.xz * 1.3 + uIceTime));
  totalEmissiveRadiance += uIceSunColor * glSpec * 2.5 * glWet;
  totalEmissiveRadiance += vec3(0.05, 0.22, 0.26) * glWet * max(uIceSun.y, 0.0) * uIceGlow;
}`;

/** The glacier terrain's paint (see the file comment). Needs `withGroundDetail` applied first. */
export function withGlacierLand<T extends THREE.Material>(m: T): T {
  const prev = m.onBeforeCompile.bind(m);
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    Object.assign(shader.uniforms, iceUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aGlacier;\nattribute vec3 aFace;\nvarying vec4 vGlacier;\nvarying vec3 vFace;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGlacier = aGlacier;\nvFace = aFace;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('float gBumpAt(', `${PARS}\nfloat gBumpAt(`)
      .replace('#include <alphamap_fragment>', `${COLOR}\n#include <alphamap_fragment>`)
      .replace(
        '#include <emissivemap_fragment>',
        `${NORMAL}\n#include <emissivemap_fragment>\n${GLOW}`,
      );
  };
  m.customProgramCacheKey = () => `${prevKey()}|glacier-land`;
  return m;
}
