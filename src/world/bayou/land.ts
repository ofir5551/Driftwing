import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import type { HeightField } from '../Terrain';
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
