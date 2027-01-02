import * as THREE from 'three';
import { Config } from '../../core/Config';
import { satinMaterial } from './wool';

const CELL = 40;
const SIDE = 60;

/** Rivers and lakes: one sheet of satin that follows the bird. */
export class QuiltWater {
  readonly mesh: THREE.Mesh;

  constructor() {
    const g = new THREE.PlaneGeometry(CELL * SIDE, CELL * SIDE, SIDE, SIDE).rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, satinMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.name = 'quilt-water';
  }

  update(x: number, z: number): void {
    this.mesh.position.set(
      Math.round(x / CELL) * CELL,
      Config.world.waterLevel,
      Math.round(z / CELL) * CELL,
    );
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
