import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { reflectInMirror } from '../../fx/Mirror';
import { nearestInReach, type ChunkDecor } from '../ChunkManager';
import { ContactShadows } from '../ContactShadows';
import type { DayCycle } from '../DayCycle';
import { commitInstances } from '../instances';
import { withMist } from '../Mist';
import { ShadowCasters } from '../ShadowCasters';
import { getToonGradient } from '../Terrain';
import { Trees } from '../Trees';
import { flagMaterial } from './materials';
import type { SaltLayout } from './SaltLayout';
import {
  FLAG_STRIDE,
  GLOW_STRIDE,
  KINDS,
  P,
  PROP_STRIDE,
  SaltScatter,
  type SaltChunk,
} from './SaltScatter';
import {
  boulderGeometry,
  cactusGeometry,
  flagGeometry,
  flamingoGeometry,
  jeepGeometry,
  lampGeometry,
  locoGeometry,
  lodgeGeometry,
  moundGeometry,
  paneGeometry,
  poleGeometry,
  railGeometry,
  tussockGeometry,
  wagonGeometry,
} from './shapes';

/**
 * How far each prop kind is drawn: 0 always (the lodge, the train), 1 within propDistance,
 * 2 within smallPropDistance.
 */
const RANGE = [1, 2, 1, 2, 2, 1, 1, 0, 0, 0, 1, 1];
/** Per kind: instance capacity. */
const CAP = [1500, 6000, 4000, 3000, 2000, 40, 120, 2, 2, 8, 12, 12];
/** Per kind: casts a sun shadow (high) through near-only proxies. */
const CASTS = [1, 0, 1, 0, 0, 0, 1, 1, 1, 1, 0, 0];
/** Per kind: contact-shadow radius at scale 1 (0 = none). */
const BLOB = [1.4, 0, 0, 0, 0, 0, 2.6, 0, 3.2, 3, 0, 0];
/** Per kind: reflected in the mirror (the flats' big shapes; not the islands' small stuff). */
const MIRRORED = [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1];

/** The flags' colours, in the order of the arc. */
const FLAG_COLORS = [
  '#d23b3b',
  '#f2f2f2',
  '#3a5fc8',
  '#f2c33a',
  '#2e9a56',
  '#d23b3b',
  '#f3f3f3',
  '#6a3fa0',
  '#f08a2e',
  '#3a9ad9',
  '#e2e2e2',
].map((h) => new THREE.Color(h));

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'YXZ');
const p = new THREE.Vector3();
const sc = new THREE.Vector3();
const col = new THREE.Color();
const DAY_PANE = new THREE.Color('#5b554c');
// HDR (> 1) so bloom halos the lodge's windows and lamps after dark.
const NIGHT_PANE = new THREE.Color(4.4, 2.6, 1.1);

/**
 * Salt Mirror's scenery as global instanced meshes refilled from the live chunks: the islands'
 * cacti (three shapes in three details, through `Trees`), boulders and tussocks, the works'
 * salt heaps, flamingos wading, and the sites (the lodge with its flags, lamps and jeeps; the
 * old train). Windows and lamps glow after dark. The big shapes on the flats are reflected in
 * the mirror; the islands' cacti are too, through their trees' meshes.
 */
export class SaltDecor implements ChunkDecor<SaltChunk> {
  readonly group = new THREE.Group();
  readonly trees: Trees;
  private readonly material: THREE.MeshToonMaterial;
  private readonly paneMaterial: THREE.MeshBasicMaterial;
  private readonly scatterer: SaltScatter;
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly casters: (ShadowCasters | null)[] = [];
  private readonly counts = new Array<number>(KINDS).fill(0);
  private readonly flags: THREE.InstancedMesh;
  private readonly panes: THREE.InstancedMesh;
  private readonly contact = new ContactShadows(1500);
  private readonly treeLists: number[][] = [];
  private px = 0;
  private pz = 0;
  private readonly range2 = [Infinity, 0, 0];
  private nf = 0;
  private np = 0;

  constructor(layout: SaltLayout) {
    this.scatterer = new SaltScatter(layout);
    this.material = withMist(
      new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
    );
    this.trees = new Trees(
      9000,
      [cactusGeometry(3, 5, 1), cactusGeometry(2, 5, 2), cactusGeometry(1, 5, 3)],
      [cactusGeometry(3, 7, 1), cactusGeometry(2, 7, 2), cactusGeometry(1, 7, 3)],
      [cactusGeometry(1, 4, 1), cactusGeometry(1, 4, 2), cactusGeometry(0, 4, 3)],
    );
    this.trees.ground = (x, z) => layout.height(x, z);
    withMist(this.trees.material);
    const geos: THREE.BufferGeometry[] = [
      boulderGeometry(1, 7),
      tussockGeometry(),
      moundGeometry(),
      flamingoGeometry(false),
      flamingoGeometry(true),
      poleGeometry(),
      jeepGeometry(),
      lodgeGeometry(),
      locoGeometry(),
      wagonGeometry(),
      railGeometry(),
      lampGeometry(),
    ];
    const names = [
      'boulder',
      'tussock',
      'salt-heap',
      'flamingo',
      'flamingo-feeding',
      'flagpole',
      'jeep',
      'lodge',
      'locomotive',
      'wagon',
      'rail',
      'lamp',
    ];
    for (let k = 0; k < KINDS; k++) {
      const mesh = this.make(geos[k], CAP[k], names[k], this.material);
      this.meshes.push(mesh);
      if (MIRRORED[k]) reflectInMirror(mesh);
      const caster = CASTS[k] ? new ShadowCasters(geos[k], this.material, CAP[k]) : null;
      this.casters.push(caster);
      if (caster) this.group.add(caster.mesh);
    }
    this.flags = this.make(flagGeometry(), 40, 'flag', flagMaterial());
    reflectInMirror(this.flags);
    this.paneMaterial = new THREE.MeshBasicMaterial({ color: DAY_PANE.clone() });
    this.panes = this.make(paneGeometry(), 80, 'glow', this.paneMaterial);
    reflectInMirror(this.panes);
    // The cacti stand in the mirror's view too (their island rises out of it).
    reflectInMirror(this.trees.group);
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
    mesh.name = name;
    this.group.add(mesh);
    return mesh;
  }

  scatter(ox: number, oz: number, size: number): SaltChunk {
    return this.scatterer.chunk(ox, oz, size);
  }

  private readonly bare = (c: SaltChunk): boolean => !c.small;

  prepare(items: SaltChunk[], px: number, pz: number, budget: number): boolean {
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

  rebuild(items: SaltChunk[], px: number, pz: number): void {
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
    this.nf = 0;
    this.np = 0;
    for (const c of this.casters) c?.begin(px, pz, size);
    this.contact.begin(px, pz);
    for (const c of items) {
      this.place(c.props);
      if (c.small) this.place(c.small);
      this.placeFlags(c.flags);
      this.placeGlows(c.glows);
    }
    for (let k = 0; k < KINDS; k++) {
      commitInstances(this.meshes[k], this.counts[k]);
      this.casters[k]?.end();
    }
    commitInstances(this.flags, this.nf);
    commitInstances(this.panes, this.np);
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
      e.set(0, list[k + 4], list[k + 6]);
      q.setFromEuler(e);
      const s = list[k + 5];
      m.compose(p.set(x, y, z), q, sc.set(s, s, s));
      mesh.setMatrixAt(idx, m);
      const t = list[k + 7];
      if (kind === P.Flamingo || kind === P.Feeding)
        // Paler young birds and deeper pink adults.
        mesh.setColorAt(idx, col.setRGB(1, 0.92 + t * 0.12, 0.92 + t * 0.12));
      else
        mesh.setColorAt(idx, col.setRGB(0.95 + t * 0.08, 0.95 + t * 0.06, 0.94 + (1 - t) * 0.08));
      this.counts[kind] = idx + 1;
      this.casters[kind]?.add(x, z, m);
      if (BLOB[kind] > 0) this.contact.add(x, y, z, BLOB[kind] * s, null);
    }
  }

  private placeFlags(list: readonly number[]): void {
    const max2 = this.range2[1];
    for (let k = 0; k < list.length; k += FLAG_STRIDE) {
      const x = list[k];
      const z = list[k + 2];
      if ((x - this.px) ** 2 + (z - this.pz) ** 2 > max2 || this.nf >= 40) continue;
      q.setFromAxisAngle(p.set(0, 1, 0), list[k + 3]);
      m.compose(p.set(x, list[k + 1], z), q, sc.set(1, 1, 1));
      this.flags.setMatrixAt(this.nf, m);
      this.flags.setColorAt(this.nf, FLAG_COLORS[list[k + 4] % FLAG_COLORS.length]);
      this.nf++;
    }
  }

  private placeGlows(list: readonly number[]): void {
    const max2 = this.range2[1];
    for (let k = 0; k < list.length; k += GLOW_STRIDE) {
      const x = list[k];
      const z = list[k + 2];
      if ((x - this.px) ** 2 + (z - this.pz) ** 2 > max2 || this.np >= 80) continue;
      const s = list[k + 4];
      q.setFromAxisAngle(p.set(0, 1, 0), list[k + 3]);
      m.compose(p.set(x, list[k + 1], z), q, sc.set(s, s, s));
      this.panes.setMatrixAt(this.np++, m);
    }
  }

  /** Windows and lamps: dark by day, glowing warm as the light goes. */
  frame(day: DayCycle): void {
    const night = smoothstep(0.08, 0.6, day.palette.stars) * Config.salt.lights;
    this.paneMaterial.color.copy(DAY_PANE).lerp(NIGHT_PANE, night);
  }

  dispose(): void {
    for (const mesh of [...this.meshes, this.flags, this.panes]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const c of this.casters) c?.dispose();
    (this.flags.material as THREE.Material).dispose();
    this.contact.dispose();
    this.material.dispose();
    this.paneMaterial.dispose();
    this.trees.dispose();
  }
}
