import * as THREE from 'three';
import type { DayCycle } from '../DayCycle';
import { commitInstances } from '../instances';
import { whalePose, type GlacierLayout, type Whale, type WhalePose } from './GlacierLayout';
import { blowGeometry, whaleGeometry } from './geometry';
import { blowMaterial, whaleMaterial } from './materials';

/** Most whales drawn at once (the nearest). */
const MAX = 10;
/** m round the bird within which whales are placed. */
const REACH = 1100;

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'YXZ');
const p = new THREE.Vector3();
const sc = new THREE.Vector3();

/**
 * Whales out in the open sea, placed every frame from the layout's pure `whalePose`: each
 * circles slowly, now and then rolling its back out of the water and blowing a plume of spray
 * as it breaks the surface, then sounding. The whales near the bird are gathered as it moves
 * (a handful at most); a whale under the water is simply drawn there, the sea's veil hides it.
 */
export class Whales {
  readonly group = new THREE.Group();
  private readonly bodies: THREE.InstancedMesh;
  private readonly blows: THREE.InstancedMesh;
  private readonly list: Whale[] = [];
  private readonly pose: WhalePose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, blow: 0 };
  private lx = NaN;
  private lz = NaN;

  constructor(private readonly L: GlacierLayout) {
    this.bodies = new THREE.InstancedMesh(whaleGeometry(), whaleMaterial(), MAX);
    this.bodies.name = 'whales';
    this.blows = new THREE.InstancedMesh(blowGeometry(), blowMaterial(), MAX);
    this.blows.name = 'whale-blows';
    for (const mesh of [this.bodies, this.blows]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
    }
    this.group.add(this.bodies, this.blows);
  }

  /** Gather the whales near (px, pz) when the bird has moved on a way. */
  update(px: number, pz: number): void {
    if (Math.hypot(px - this.lx, pz - this.lz) < 100) return;
    this.lx = px;
    this.lz = pz;
    this.L.whalesNear(px, pz, REACH, this.list);
    if (this.list.length > MAX) this.list.length = MAX;
  }

  frame(time: number, day: DayCycle): void {
    let nb = 0;
    let nw = 0;
    const P = this.pose;
    for (const w of this.list) {
      whalePose(w, time, P);
      if (P.y < -5.5) continue;
      e.set(P.pitch, P.yaw, 0);
      q.setFromEuler(e);
      m.compose(p.set(P.x, P.y, P.z), q, sc.set(1, 1, 1));
      this.bodies.setMatrixAt(nw++, m);
      if (P.blow > 0.01) {
        // The plume stands from the blowhole, a little ahead of the back's middle.
        const s = P.blow;
        m.compose(
          p.set(P.x + Math.sin(P.yaw) * 3.5, 0.4, P.z + Math.cos(P.yaw) * 3.5),
          q.identity(),
          sc.set(1.1 + 0.6 * s, 1.6 * s, 1.1 + 0.6 * s),
        );
        this.blows.setMatrixAt(nb++, m);
      }
    }
    commitInstances(this.bodies, nw);
    commitInstances(this.blows, nb);
    // The spray takes the hour's light.
    (this.blows.material as THREE.MeshBasicMaterial).color
      .copy(day.palette.fog)
      .lerp(day.palette.sun, 0.3)
      .multiplyScalar(1.15);
  }

  dispose(): void {
    for (const mesh of [this.bodies, this.blows]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}
