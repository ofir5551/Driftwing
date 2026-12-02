import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { nearestInReach, type ChunkDecor } from '../ChunkManager';
import { ContactShadows } from '../ContactShadows';
import type { DayCycle } from '../DayCycle';
import { commitInstances } from '../instances';
import { withMist } from '../Mist';
import { ShadowCasters } from '../ShadowCasters';
import { getToonGradient } from '../Terrain';
import { Trees } from '../Trees';
import { palmDetailGeometry, palmDistantGeometry, palmGeometry } from '../jerusalem/geometry';
import type { DuneLayout } from './DuneLayout';
import { DuneScatter, GLOW_STRIDE, KINDS, PROP_STRIDE, type DuneChunk } from './DuneScatter';
import {
  acaciaGeometry,
  columnGeometry,
  drumGeometry,
  fenceGeometry,
  flameGeometry,
  gateGeometry,
  foxGeometry,
  hearthGeometry,
  houseGeometry,
  paneGeometry,
  rockGeometry,
  tentGeometry,
  towerGeometry,
  tussockGeometry,
  wallGeometry,
  wellGeometry,
} from './shapes';

/**
 * How far each prop kind is drawn: 0 always (the tower, the gates), 1 within propDistance,
 * 2 within smallPropDistance.
 */
const RANGE = [2, 1, 1, 0, 1, 2, 2, 1, 1, 0, 1, 2, 2, 2];
/** Per kind: instance capacity. */
const CAP = [6000, 1500, 1200, 2, 120, 40, 300, 600, 600, 12, 400, 600, 60, 120];
/** Per kind: casts a sun shadow (high) through near-only proxies. */
const CASTS = [0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 0];
/** Per kind: contact-shadow radius at scale 1 (0 = none). */
const BLOB = [0, 1.3, 0, 0, 0, 0, 0, 0.9, 0.9, 0, 0, 0, 0, 0.35];

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'YXZ');
const p = new THREE.Vector3();
const sc = new THREE.Vector3();
const col = new THREE.Color();
const DAY_PANE = new THREE.Color('#4a3527');
// HDR (> 1) so bloom halos the windows and the fires after dark.
const NIGHT_PANE = new THREE.Color(4.2, 2.4, 0.9);
const DAY_FLAME = new THREE.Color(1.6, 0.8, 0.3);
const NIGHT_FLAME = new THREE.Color(7, 3.2, 0.9);

/**
 * The Dune Sea's scenery as global instanced meshes refilled from the live chunks: palms
 * round the oases and acacias out on the floors (through `Trees`), dry grass and dark rocks,
 * the oases' villages (houses, the home tower, tents, wells, frond fences, hearths) and the
 * buried cities (gates, columns and stumps, walls, fallen drums). Windows glow warm after
 * dark and the hearths' fires flicker, brighter at night.
 */
export class DuneDecor implements ChunkDecor<DuneChunk> {
  readonly group = new THREE.Group();
  readonly trees: Trees;
  private readonly material: THREE.MeshToonMaterial;
  private readonly paneMaterial: THREE.MeshBasicMaterial;
  private readonly flameMaterial: THREE.MeshBasicMaterial;
  private readonly scatterer: DuneScatter;
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly casters: (ShadowCasters | null)[] = [];
  private readonly counts = new Array<number>(KINDS).fill(0);
  private readonly panes: THREE.InstancedMesh;
  private readonly flames: THREE.InstancedMesh;
  private readonly contact = new ContactShadows(1500);
  private readonly treeLists: number[][] = [];
  private px = 0;
  private pz = 0;
  private readonly range2 = [Infinity, 0, 0];
  private np = 0;
  private nf = 0;

  constructor(layout: DuneLayout) {
    this.scatterer = new DuneScatter(layout);
    this.material = withMist(
      new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
    );
    this.trees = new Trees(
      9000,
      [palmGeometry(), acaciaGeometry(1)],
      [palmDetailGeometry(), acaciaGeometry(2)],
      [palmDistantGeometry(), acaciaGeometry(0)],
    );
    this.trees.ground = (x, z) => layout.height(x, z);
    withMist(this.trees.material);
    const geos: THREE.BufferGeometry[] = [
      tussockGeometry(),
      rockGeometry(5),
      houseGeometry(),
      towerGeometry(),
      tentGeometry(),
      wellGeometry(),
      fenceGeometry(),
      columnGeometry(false),
      columnGeometry(true),
      gateGeometry(),
      wallGeometry(),
      drumGeometry(),
      hearthGeometry(),
      foxGeometry(),
    ];
    const names = [
      'tussock',
      'rock',
      'house',
      'tower',
      'tent',
      'well',
      'fence',
      'column',
      'stump',
      'gate',
      'wall',
      'drum',
      'hearth',
      'fennec',
    ];
    for (let k = 0; k < KINDS; k++) {
      this.meshes.push(this.make(geos[k], CAP[k], names[k], this.material));
      const caster = CASTS[k] ? new ShadowCasters(geos[k], this.material, CAP[k]) : null;
      this.casters.push(caster);
      if (caster) this.group.add(caster.mesh);
    }
    this.paneMaterial = new THREE.MeshBasicMaterial({ color: DAY_PANE.clone() });
    this.panes = this.make(paneGeometry(), 1500, 'window', this.paneMaterial);
    this.flameMaterial = new THREE.MeshBasicMaterial({ color: DAY_FLAME.clone() });
    this.flames = this.make(flameGeometry(), 80, 'fire', this.flameMaterial);
    this.group.add(this.trees.group, this.contact.mesh);
  }

  private make(
    geo: THREE.BufferGeometry,
    cap: number,
    name: string,
    mat: THREE.Material,
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.name = name;
    this.group.add(mesh);
    return mesh;
  }

  scatter(ox: number, oz: number, size: number): DuneChunk {
    return this.scatterer.chunk(ox, oz, size);
  }

  private readonly bare = (c: DuneChunk): boolean => !c.small;

  prepare(items: DuneChunk[], px: number, pz: number, budget: number): boolean {
    const R = Config.render;
    if (R.smallPropDistance <= 0) return false;
    const size = Config.world.chunkSize;
    for (;;) {
      const c = nearestInReach(items, px, pz, R.smallPropDistance + size, this.bare);
      if (!c) return false;
      if (budget-- <= 0) return true;
      this.scatterer.props(c, size);
    }
  }

  rebuild(items: DuneChunk[], px: number, pz: number): void {
    const R = Config.render;
    const size = Config.world.chunkSize;
    const reach = R.smallPropDistance + size;
    const lists = this.treeLists;
    lists.length = 0;
    for (const c of items) {
      lists.push(c.trees);
      if (!c.small && R.smallPropDistance > 0) {
        const dx = Math.max(0, Math.abs(c.ox + size / 2 - px) - size / 2);
        const dz = Math.max(0, Math.abs(c.oz + size / 2 - pz) - size / 2);
        if (dx * dx + dz * dz < reach * reach) this.scatterer.props(c, size);
      }
    }
    this.trees.rebuild(lists, px, pz, R.treeDistance);
    this.px = px;
    this.pz = pz;
    this.range2[1] = R.propDistance ** 2;
    this.range2[2] = R.smallPropDistance ** 2;
    this.counts.fill(0);
    this.np = 0;
    this.nf = 0;
    for (const c of this.casters) c?.begin(px, pz, size);
    this.contact.begin(px, pz);
    for (const c of items) {
      this.place(c.props);
      if (c.small) this.place(c.small);
      this.np = this.glows(c.panes, this.panes, this.np);
      this.nf = this.glows(c.flames, this.flames, this.nf);
    }
    for (let k = 0; k < KINDS; k++) {
      commitInstances(this.meshes[k], this.counts[k]);
      this.casters[k]?.end();
    }
    commitInstances(this.panes, this.np);
    commitInstances(this.flames, this.nf);
    this.contact.end();
  }

  private place(list: readonly number[]): void {
    for (let k = 0; k < list.length; k += PROP_STRIDE) {
      const kind = list[k];
      const x = list[k + 1];
      const y = list[k + 2];
      const z = list[k + 3];
      const d2 = (x - this.px) ** 2 + (z - this.pz) ** 2;
      if (d2 > this.range2[RANGE[kind]]) continue;
      const mesh = this.meshes[kind];
      const idx = this.counts[kind];
      if (idx >= mesh.instanceMatrix.count) continue;
      e.set(0, list[k + 4], 0);
      q.setFromEuler(e);
      const s = list[k + 5];
      m.compose(p.set(x, y, z), q, sc.set(s, s * list[k + 6], s));
      mesh.setMatrixAt(idx, m);
      const t = list[k + 7];
      // Each a slightly different shade: mud walls and stone weather unevenly.
      mesh.setColorAt(idx, col.setRGB(0.94 + t * 0.1, 0.94 + t * 0.07, 0.93 + (1 - t) * 0.08));
      this.counts[kind] = idx + 1;
      this.casters[kind]?.add(x, z, m);
      if (BLOB[kind] > 0) this.contact.add(x, y, z, BLOB[kind] * s, null);
    }
  }

  private glows(list: readonly number[], mesh: THREE.InstancedMesh, n: number): number {
    const max2 = this.range2[1];
    const cap = mesh.instanceMatrix.count;
    for (let k = 0; k < list.length; k += GLOW_STRIDE) {
      const x = list[k];
      const z = list[k + 2];
      if ((x - this.px) ** 2 + (z - this.pz) ** 2 > max2 || n >= cap) continue;
      const s = list[k + 4];
      q.setFromAxisAngle(p.set(0, 1, 0), list[k + 3]);
      m.compose(p.set(x, list[k + 1], z), q, sc.set(s, s, s));
      mesh.setMatrixAt(n++, m);
    }
    return n;
  }

  /** Windows dark by day and glowing warm as the light goes; the fires flicker. */
  frame(day: DayCycle, time: number): void {
    const night = smoothstep(0.08, 0.6, day.palette.stars) * Config.dunes.lights;
    this.paneMaterial.color.copy(DAY_PANE).lerp(NIGHT_PANE, night);
    const flicker = 0.85 + 0.1 * Math.sin(time * 11.3) + 0.05 * Math.sin(time * 23.7 + 1.3);
    this.flameMaterial.color.copy(DAY_FLAME).lerp(NIGHT_FLAME, night).multiplyScalar(flicker);
  }

  dispose(): void {
    for (const mesh of [...this.meshes, this.panes, this.flames]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const c of this.casters) c?.dispose();
    this.contact.dispose();
    this.material.dispose();
    this.paneMaterial.dispose();
    this.flameMaterial.dispose();
    this.trees.dispose();
  }
}
