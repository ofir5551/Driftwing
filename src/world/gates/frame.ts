import * as THREE from 'three';
import type { Gate } from './GatesLayout';

const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);
const ACROSS = new THREE.Vector3(1, 0, 0);

/** A ring's own frame, unscaled: its way on is +z. */
export function frameOf(g: Gate, out: THREE.Matrix4): void {
  if (g.flat) q.setFromAxisAngle(ACROSS, -Math.PI / 2);
  else q.setFromAxisAngle(UP, g.yaw);
  out.compose(p.set(g.x, g.y, g.z), q, ONE);
}
