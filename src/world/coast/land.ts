import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import { hash2 } from '../noise';
import { createChunkGeometry, type HeightField } from '../Terrain';
import type { CoastLayout } from './CoastLayout';
import { ROCK_PARS, rockUniforms } from './materials';

/**
 * The Storm Coast's ground: the vertex colour (the dark sea floor, the cove's pebbles, turf
 * kept vivid by the salt spray along the cliff tops, the moor's olive and heather inland, the
 * fields each their own green or hay) and, in the terrain shader, the cliffs painted as the
 * layered basalt of the stacks (materials.ts), the cove's beach, the swash at the water's edge,
 * and the fields' mown stripes. Read from a per-vertex `aCoast` (shore distance, field share,
 * cliff height).
 */

const C = {
  bed: new THREE.Color('#1f3434'),
  shallows: new THREE.Color('#3d5752'),
  pebble: new THREE.Color('#8f8a80'),
  sand: new THREE.Color('#b8ab90'),
  spray: new THREE.Color('#5d9440'),
  turf: new THREE.Color('#6c9a45'),
  moor: new THREE.Color('#7f8248'),
  heather: new THREE.Color('#735a55'),
  bracken: new THREE.Color('#9a7a45'),
  field: [
    new THREE.Color('#79a845'),
    new THREE.Color('#8fb552'),
    new THREE.Color('#6a9a40'),
    new THREE.Color('#b9b468'),
  ],
  rock: new THREE.Color('#57544f'),
};
const g = { u: 0, v: 0 };

export function coastColor(
  L: CoastLayout,
  f: HeightField,
  x: number,
  z: number,
  y: number,
  slope: number,
  out: THREE.Color,
): THREE.Color {
  const t = f.tint(x, z);
  const d = L.coast(x, z);
  if (d < 0 || y < -0.4) {
    return out.copy(C.shallows).lerp(C.bed, smoothstep(-0.5, -14, y));
  }
  // Turf, greenest along the cliff tops where the spray keeps it short; the moor's olive and
  // heather inland and higher; rust-brown bracken in drifts.
  out.copy(C.spray).lerp(C.turf, smoothstep(10, 60, d));
  const up = smoothstep(40, 90, y) * smoothstep(60, 160, d);
  out.lerp(C.moor, up * (0.6 + 0.4 * t));
  out.lerp(C.heather, up * smoothstep(0.1, 0.6, t) * 0.6);
  out.lerp(C.bracken, L.gorse(x, z) * 0.45);
  // The fields: each its own colour, hay now and then.
  const fl = d > 20 ? L.field(x, z, y) : 0;
  if (fl > 0) {
    L.fieldGrid(x, z, g);
    const h = hash2(Math.floor(g.u), Math.floor(g.v), L.seed + 812);
    out.lerp(C.field[Math.floor(h * C.field.length)], fl * 0.85);
  }
  // The cove's beach: pebbles high, sand toward the water.
  const beach = (1 - smoothstep(1.5, 3.2, y)) * smoothstep(-0.2, 0.6, 1 - slope);
  out.lerp(C.pebble, beach).lerp(C.sand, beach * (1 - smoothstep(0.2, 1.2, y)) * 0.6);
  out.lerp(C.rock, smoothstep(0.45, 0.8, slope));
  return out.multiplyScalar(0.95 + 0.06 * t);
}

/** Terrain geometry with `aCoast` and its own index (see `fillCoast`). */
export function createCoastGeometry(res: number): THREE.BufferGeometry {
  const geo = createChunkGeometry(res);
  const n = res + 1;
  geo.setAttribute('aCoast', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
  geo.setAttribute('aSea', new THREE.BufferAttribute(new Float32Array(n * n * 2), 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(res * res * 6), 1));
  return geo;
}

/**
 * After a chunk's heights: its `aCoast` and its triangles, each quad split along the diagonal
 * whose ends are nearer in height, so the split runs along the cliff's foot or lip rather than
 * across it (as Aurora Fjords').
 */
export function fillCoast(
  L: CoastLayout,
  geo: THREE.BufferGeometry,
  ox: number,
  oz: number,
  size: number,
  res: number,
): void {
  const n = res + 1;
  const step = size / res;
  const P = geo.getAttribute('position').array as Float32Array;
  const attr = geo.getAttribute('aCoast') as THREE.BufferAttribute;
  const a3 = attr.array as Float32Array;
  const seaAttr = geo.getAttribute('aSea') as THREE.BufferAttribute;
  const s2 = seaAttr.array as Float32Array;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      L.landAt(ox + i * step, oz + j * step, P[k * 3 + 1], a3, k * 3);
      // The way out to sea (landAt left the shore's gradient): the cliffs' smooth facing,
      // turned by the slope of the face's ribs, so they catch the light as they jut and recede.
      const g = Math.hypot(L.cgx, L.cgz) || 1;
      const sx = ox + i * step;
      const sz = oz + j * step;
      const r0 = L.rib(sx, sz);
      const rx = -L.cgx / g - (L.rib(sx + 1, sz) - r0);
      const rz = -L.cgz / g - (L.rib(sx, sz + 1) - r0);
      const rl = Math.hypot(rx, rz) || 1;
      s2[k * 2] = rx / rl;
      s2[k * 2 + 1] = rz / rl;
    }
  attr.needsUpdate = true;
  seaAttr.needsUpdate = true;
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
${ROCK_PARS}
uniform vec2 uCtField;
varying vec3 vCoast;
varying vec2 vSea;`;

/** Colour pass: after GroundDetail's paint (anchored before alphamap_fragment). */
const COLOR = /* glsl */ `
vec3 ctN = normalize(vGNrm);
float ctNear = 1.0 - smoothstep(uCtFar * 0.45, uCtFar, distance(vGPos, cameraPosition));
float ctN1 = ctNoise(vGPos.xz * 0.09);
// Cliff or turf: a wide ramp broken by noise, so the 4 m lattice never shows as a zigzag.
float ctEdge = (1.0 - ctN.y) + 0.22 * (ctN1 - 0.5);
float ctCliff = smoothstep(0.26, 0.5, ctEdge) * smoothstep(-1.0, 1.5, vGPos.y + 2.0 * ctN1);
// The face as the coast faces it, smooth: the lattice's own normals on a wall this steep
// facet into rows of V-shaped glints under the toon ramp.
vec3 ctWall = normalize(vec3(vSea.x, 0.14, vSea.y) + 1e-5);
if (ctCliff > 0.0) {
  float ctTurf;
  vec3 rc = ctRock(vGPos, ctWall, ctNear, ctTurf);
  diffuseColor.rgb = mix(diffuseColor.rgb, rc, ctCliff);
}
{
  float gentle = 1.0 - ctCliff;
  // The swash: wet stones and broken foam where the sea runs up the beach and the rocks.
  float wy = vGPos.y + 0.15 * sin(vGPos.x * 0.21 + vGPos.z * 0.17) + 0.25 * (ctN1 - 0.5);
  diffuseColor.rgb *= 1.0 - 0.35 * (1.0 - smoothstep(0.1, 1.2, wy)) * step(-0.6, wy);
  float foam = (1.0 - smoothstep(0.0, 0.25, abs(wy - 0.1))) * smoothstep(0.3, 0.6, ctNoise(vGPos.xz * 0.4));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.94, 0.95), foam * 0.8);
  // The cove's beach: rounded stones, darker in the gaps.
  float beach = (1.0 - smoothstep(1.6, 3.2, vGPos.y)) * step(-0.4, vGPos.y) * gentle * (1.0 - smoothstep(14.0, 22.0, vCoast.z));
  if (beach > 0.0 && ctNear > 0.0) {
    vec2 pp = vGPos.xz * 1.4;
    vec2 pc = floor(pp);
    vec2 pf = fract(pp) - 0.5 - (vec2(ctHash(pc), ctHash(pc + 7.1)) - 0.5) * 0.4;
    float pd = length(pf);
    float stone = 1.0 - smoothstep(0.3, 0.42, pd);
    vec3 pcol = mix(vec3(0.42, 0.41, 0.4), vec3(0.74, 0.72, 0.68), ctHash(pc + 1.7));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.22), pcol, stone), beach * ctNear * 0.7);
  }
  // The fields: mown stripes along the walls' grid, and a darker margin under each wall.
  if (vCoast.y > 0.05) {
    vec2 q = vec2(dot(vGPos.xz, uCtField), dot(vGPos.xz, vec2(-uCtField.y, uCtField.x)));
    float stripe = 0.5 + 0.5 * sin(q.x * 0.9);
    diffuseColor.rgb *= 1.0 - 0.06 * stripe * vCoast.y * gentle;
  }
  // The very lip of a high cliff: thrift and short turf paler in the wind.
  float lip = smoothstep(25.0, 40.0, vCoast.z) * (1.0 - smoothstep(0.0, 12.0, vCoast.x - vCoast.z * 0.06 - 8.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.62, 0.34), lip * gentle * 0.35);
}`;

/** Normal pass: the cliffs' relief (anchored before emissivemap_fragment). */
const NORMAL = /* glsl */ `
if (ctCliff > 0.0) {
  vec3 wn = ctWall;
  if (ctNear > 0.0) {
    vec2 tg = normalize(vec2(-ctWall.z, ctWall.x) + 1e-5);
    float r0 = ctRelief(vGPos);
    float dA = (ctRelief(vGPos + vec3(tg.x, 0.0, tg.y) * 0.8) - r0) / 0.8;
    float dY = (ctRelief(vGPos + vec3(0.0, 0.8, 0.0)) - r0) / 0.8;
    vec3 up = normalize(vec3(0.0, 1.0, 0.0) - ctWall * ctWall.y);
    wn = normalize(ctWall - (vec3(tg.x, 0.0, tg.y) * dA + up * dY) * 0.8 * ctNear);
  }
  normal = normalize(mix(normal, (viewMatrix * vec4(wn, 0.0)).xyz, ctCliff));
}`;

/** The coast terrain's paint (see the file comment). Needs `withGroundDetail` applied first. */
export function withCoastLand<T extends THREE.Material>(m: T, fieldYaw: number): T {
  const prev = m.onBeforeCompile.bind(m);
  const prevKey = m.customProgramCacheKey.bind(m);
  const field = { value: new THREE.Vector2(Math.cos(fieldYaw), -Math.sin(fieldYaw)) };
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    Object.assign(shader.uniforms, rockUniforms, { uCtField: field });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 aCoast;\nattribute vec2 aSea;\nvarying vec3 vCoast;\nvarying vec2 vSea;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvCoast = aCoast;\nvSea = aSea;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('float gBumpAt(', `${PARS}\nfloat gBumpAt(`)
      .replace('#include <alphamap_fragment>', `${COLOR}\n#include <alphamap_fragment>`)
      .replace('#include <emissivemap_fragment>', `${NORMAL}\n#include <emissivemap_fragment>`);
  };
  m.customProgramCacheKey = () => `${prevKey()}|coast-land`;
  return m;
}
