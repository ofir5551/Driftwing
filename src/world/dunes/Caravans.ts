import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';
import { commitInstances } from '../instances';
import { SHADOW_LAYER } from '../ShadowCasters';
import type { Caravan, DuneLayout } from './DuneLayout';
import { camelMaterial } from './materials';
import { camelGeometry, flameGeometry } from './shapes';

/** Camels drawn per kind at most, and how far from the camera a camel is drawn (m). */
const CAP = 120;
const RANGE = 700;

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const sc = new THREE.Vector3(1, 1, 1);
const up = new THREE.Vector3(0, 1, 0);
const at = { x: 0, z: 0, yaw: 0 };
const DAY_LAMP = new THREE.Color('#6b5a44');
// HDR (> 1): bloom halos the lead camels' lanterns after dark.
const NIGHT_LAMP = new THREE.Color(5, 3, 1.2);

/**
 * The caravans walking the corridors: every camel near the camera placed each frame along its
 * route on the sand (loaded camels, a herder riding at the head and every fourth), their legs
 * walking in the vertex shader; the lead camel carries a lantern that glows after dark. Cheap:
 * a few dozen camels near the bird, two instanced meshes that cast sun shadows.
 */
export class Caravans {
  readonly group = new THREE.Group();
  private readonly loaded: THREE.InstancedMesh;
  private readonly ridden: THREE.InstancedMesh;
  private readonly lamps: THREE.InstancedMesh;
  private readonly lampMaterial = new THREE.MeshBasicMaterial({ color: DAY_LAMP.clone() });
  private readonly material = camelMaterial();
  private readonly near: Caravan[] = [];

  constructor(private readonly L: DuneLayout) {
    this.loaded = this.make(camelGeometry(false), 'camel', this.material);
    this.ridden = this.make(camelGeometry(true), 'camel-ridden', this.material);
    this.lamps = this.make(flameGeometry(), 'caravan-lantern', this.lampMaterial);
    for (const mesh of [this.loaded, this.ridden]) {
      mesh.castShadow = true;
      mesh.layers.enable(SHADOW_LAYER);
    }
  }

  private make(geo: THREE.BufferGeometry, name: string, mat: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, CAP);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.name = name;
    this.group.add(mesh);
    return mesh;
  }

  /** Place every camel near (px, pz) where its caravan has walked to by `time`. */
  update(px: number, pz: number, time: number, day: DayCycle): void {
    const L = this.L;
    const near = this.near;
    near.length = 0;
    L.caravansNear(px, pz, RANGE, near);
    let nl = 0;
    let nr = 0;
    let nlamp = 0;
    const r2 = RANGE * RANGE;
    for (const cv of near)
      for (let n = 0; n < cv.camels; n++) {
        if (!L.camelAt(cv, n, time, at)) continue;
        if ((at.x - px) ** 2 + (at.z - pz) ** 2 > r2) continue;
        const ride = n % 4 === 0;
        const mesh = ride ? this.ridden : this.loaded;
        const idx = ride ? nr : nl;
        if (idx >= CAP) continue;
        const y = L.height(at.x, at.z) - 0.05;
        q.setFromAxisAngle(up, at.yaw);
        m.compose(p.set(at.x, y, at.z), q, sc);
        mesh.setMatrixAt(idx, m);
        if (ride) nr++;
        else nl++;
        if (n === 0 && nlamp < CAP) {
          // The lantern hangs from the saddle's front.
          m.compose(
            p.set(at.x + Math.sin(at.yaw) * 1.0, y + 2.25, at.z + Math.cos(at.yaw) * 1.0),
            q,
            sc,
          );
          this.lamps.setMatrixAt(nlamp++, m);
        }
      }
    commitInstances(this.loaded, nl);
    commitInstances(this.ridden, nr);
    commitInstances(this.lamps, nlamp);
    const night = smoothstep(0.08, 0.6, day.palette.stars) * Config.dunes.lights;
    this.lampMaterial.color.copy(DAY_LAMP).lerp(NIGHT_LAMP, night);
  }

  dispose(): void {
    for (const mesh of [this.loaded, this.ridden, this.lamps]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
    this.lampMaterial.dispose();
  }
}
