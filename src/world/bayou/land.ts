import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import { createChunkGeometry, type HeightField } from '../Terrain';
import type { BayouLayout } from './BayouLayout';

/**
 * Firefly Bayou's ground colour: black mud on the beds under the water, wet dark banks, the
 * forest floor's moss and leaf litter under the trees, and the open marsh's sawgrass, golden
 * green, paler where the noise lifts. The islet round the Old Cypress is thick with moss.
 */
const C = {
  bed: new THREE.Color('#33312a'),
  bank: new THREE.Color('#4e4534'),
  floor: new THREE.Color('#465034'),
  litter: new THREE.Color('#5e5638'),
  moss: new THREE.Color('#56703a'),
  marsh: new THREE.Color('#8c9450'),
  marshPale: new THREE.Color('#aaa765'),
  marshRust: new THREE.Color('#9a7f4c'),
};
const tmp = new THREE.Color();

export function bayouColor(
  L: BayouLayout,
  f: HeightField,
  x: number,
  z: number,
  y: number,
  _slope: number,
  out: THREE.Color,
): THREE.Color {
  const t = f.tint(x, z);
  if (y < -0.2) return out.copy(C.bed).multiplyScalar(0.95 + 0.08 * t);
  const d = L.water(x, z);
  const m = L.marsh(x, z);
  // The forest floor: moss and leaf litter in patches.
  out.copy(C.floor).lerp(C.litter, clamp(0.5 + t * 1.2, 0, 1) * 0.6);
  // The marsh: sawgrass, golden green, a rusty cast in places.
  tmp.copy(C.marsh).lerp(C.marshPale, clamp(0.5 + t, 0, 1) * 0.55);
  tmp.lerp(C.marshRust, smoothstep(0.2, 0.6, Math.sin(x * 0.013 + z * 0.009 + t * 3)) * 0.35);
  out.lerp(tmp, m);
  const G = L.giant;
  const gd = Math.hypot(x - G.x, z - G.z);
  if (gd < G.islet) out.lerp(C.moss, smoothstep(G.islet, G.islet * 0.5, gd));
  // Wet mud at the water's edge.
  out.lerp(C.bank, 1 - smoothstep(0.5, 3.5, d));
  return out.multiplyScalar(0.97 + 0.05 * t);
}

/** The terrain's `aBayou`: water distance (m, clipped), marsh, forest; read by the cover. */
export function createBayouGeometry(res: number): THREE.BufferGeometry {
  const g = createChunkGeometry(res);
  const n = res + 1;
  g.setAttribute('aBayou', new THREE.BufferAttribute(new Float32Array(n * n * 3), 3));
  return g;
}

export function fillBayou(
  L: BayouLayout,
  g: THREE.BufferGeometry,
  ox: number,
  oz: number,
  size: number,
  res: number,
): void {
  const a = g.getAttribute('aBayou') as THREE.BufferAttribute;
  const A = a.array as Float32Array;
  const n = res + 1;
  const step = size / res;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = ox + i * step;
      const z = oz + j * step;
      const k = (j * n + i) * 3;
      A[k] = clamp(L.water(x, z), -20, 40);
      A[k + 1] = L.marsh(x, z);
      A[k + 2] = L.forest(x, z);
    }
  a.needsUpdate = true;
}
