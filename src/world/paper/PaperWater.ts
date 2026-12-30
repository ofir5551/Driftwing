import * as THREE from 'three';
import { Config } from '../../core/Config';
import { paperMaterial, type PaintOptions } from './paint';

/** m a fold of the water, and folds a side. */
const CELL = 27;
const SIDE = 88;

/** The water's folds heave slowly, each corner in its own time. */
const HEAVE: NonNullable<PaintOptions['vertex']> = {
  pars: '',
  body: /* glsl */ `{
  vec2 w = (modelMatrix * vec4(transformed, 1.0)).xz;
  vec2 g = floor(w / ${CELL.toFixed(1)} + 0.5);
  float h = fract(sin(dot(g, vec2(12.9898, 78.233))) * 43758.5453);
  float k = fract(h * 91.7);
  transformed.xz += (vec2(h, k) - 0.5) * ${(CELL * 0.62).toFixed(2)};
  transformed.y += 0.62 * sin(uPaintTime * (0.5 + 0.35 * k) + h * 6.28318) - 0.2;
}`,
};

/** Rivers and lakes: a sheet of tracing paper, creased all over, that never lies quite still. */
export class PaperWater {
  readonly mesh: THREE.Mesh;

  constructor() {
    const g = new THREE.PlaneGeometry(CELL * SIDE, CELL * SIDE, SIDE, SIDE).rotateX(-Math.PI / 2);
    const n = g.getAttribute('position').count;
    const role = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) role.set([0.97, 0.1, 0.2], k * 3);
    g.setAttribute('color', new THREE.BufferAttribute(role, 3));
    this.mesh = new THREE.Mesh(g, paperMaterial({ water: true, vertex: HEAVE }));
    this.mesh.frustumCulled = false;
    this.mesh.name = 'paper-water';
  }

  update(x: number, z: number): void {
    // In whole folds, so its corners never slide over the world.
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
