import * as THREE from 'three';
import { Config } from '../../core/Config';
import { nearestInReach, type ChunkDecor } from '../ChunkManager';
import { ContactShadows } from '../ContactShadows';
import { markUsed, commitInstances } from '../instances';
import { withMist } from '../Mist';
import { ShadowCasters } from '../ShadowCasters';
import { getToonGradient } from '../Terrain';
import {
  pineDetailGeometry,
  pineGeometry,
  roundTreeDetailGeometry,
  roundTreeGeometry,
  Trees,
} from '../Trees';
import type { IvyLayout } from './IvyLayout';
import { BOX_STRIDE, IvyScatter, KINDS, P, PROP_STRIDE, type IvyChunk } from './IvyScatter';
import { createFacadeMaterial } from './materials';
import {
  bushGeometry,
  busGeometry,
  carGeometry,
  columnGeometry,
  deckGeometry,
  deerGeometry,
  distantTreeGeometries,
  lampGeometry,
  lilyGeometry,
  poplarGeometry,
  rubbleGeometry,
  tankGeometry,
  vineGeometry,
} from './shapes';

/**
 * How far each prop kind is drawn: 0 always (the highways), 1 out to the prop distance (tanks,
 * ivy curtains), 2 within smallPropDistance (cars, lamps, rubble, lilies, deer).
 */
const RANGE = [0, 0, 0, 2, 2, 2, 2, 2, 2, 2, 1, 1];
/** Per kind: instance capacity. */
const CAP = [1400, 1500, 200, 2500, 300, 3000, 1500, 1500, 600, 900, 600, 6000];
/** Per kind: casts a sun shadow (high) through near-only proxies. */
const CASTS = [1, 1, 1, 1, 1, 0, 1, 0, 0, 0, 1, 0];
/** Per kind: contact-shadow radius at scale 1 (0 = none). */
const BLOB = [0, 0, 0, 2.4, 4, 0, 2.2, 0, 0.9, 0.9, 0, 0];
const NAMES = [
  'deck',
  'column',
  'slab',
  'car',
  'bus',
  'lamp',
  'rubble',
  'lily',
  'deer',
  'deer-grazing',
  'tank',
  'ivy-curtain',
];
/** Faded paint for the cars and buses (multiplied into their pale bodies). */
const RUST = ['#b0563d', '#7f8f9a', '#c9b48a', '#6f7f5a', '#a87a55', '#d9d2c4', '#5e6f86'].map(
  (h) => new THREE.Color(h),
);

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'YZX');
const p = new THREE.Vector3();
const sc = new THREE.Vector3();
const col = new THREE.Color();

/**
 * Ivy City's scenery as global instanced meshes refilled from the live chunks: every building
 * and wall stub as one box mesh in the facade material (out to the draw distance), the trees
 * (round, poplar, bush, pine; detailed near), the highways' spans and columns, and the small
 * things near the bird. Buildings, decks and trees cast sun shadows on high (near-only
 * proxies); cars, rubble and deer get contact shadows. Refills write into preallocated
 * instance buffers.
 */
export class IvyDecor implements ChunkDecor<IvyChunk> {
  readonly group = new THREE.Group();
  readonly facade: THREE.MeshToonMaterial;
  private readonly material: THREE.MeshToonMaterial;
  private readonly vineMaterial: THREE.MeshToonMaterial;
  private readonly scatterer: IvyScatter;
  private readonly boxes: THREE.InstancedMesh;
  private readonly boxAttr: THREE.InstancedBufferAttribute;
  private readonly boxCasters: ShadowCasters;
  private nb = 0;
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly casters: (ShadowCasters | null)[] = [];
  private readonly counts = new Array<number>(KINDS).fill(0);
  private readonly contact = new ContactShadows(2500);
  private readonly distantTrees = distantTreeGeometries();
  // The woods are dense: they cast their sun shadows from the distant shapes (a crown's
  // silhouette is all a painted shadow needs).
  readonly trees = new Trees(
    14000,
    [roundTreeGeometry(), poplarGeometry(false), bushGeometry(false), pineGeometry()],
    [roundTreeDetailGeometry(), poplarGeometry(true), bushGeometry(true), pineDetailGeometry()],
    this.distantTrees,
    this.distantTrees,
  );
  private readonly treeLists: number[][] = [];
  /** The Crown Tower's own boxes (always drawn). */
  readonly crownBoxes: number[];
  private px = 0;
  private pz = 0;
  private range2 = [0, 0, 0];

  constructor(layout: IvyLayout) {
    this.scatterer = new IvyScatter(layout);
    this.crownBoxes = this.scatterer.crownBoxes();
    this.trees.ground = (x, z) => layout.height(x, z);
    withMist(this.trees.material);
    this.facade = withMist(createFacadeMaterial());
    this.material = withMist(
      new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
    );
    this.vineMaterial = withMist(
      new THREE.MeshToonMaterial({
        vertexColors: true,
        gradientMap: getToonGradient(),
        side: THREE.DoubleSide,
      }),
    );
    // One box mesh for every building and wall stub: base at y = 0, unit footprint.
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    box.deleteAttribute('uv');
    const cap = 14000;
    this.boxAttr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    box.setAttribute('aBox', this.boxAttr);
    this.boxes = new THREE.InstancedMesh(box, this.facade, cap);
    this.boxes.count = 0;
    this.boxes.frustumCulled = false;
    this.boxes.name = 'buildings';
    this.boxCasters = new ShadowCasters(box, this.facade, 1500);
    this.group.add(this.boxes, this.boxCasters.mesh);
    const geos = [
      deckGeometry(),
      columnGeometry(),
      deckGeometry(),
      carGeometry(),
      busGeometry(),
      lampGeometry(),
      rubbleGeometry(),
      lilyGeometry(),
      deerGeometry(false),
      deerGeometry(true),
      tankGeometry(),
      vineGeometry(true),
    ];
    for (let k = 0; k < KINDS; k++) {
      const mat = k === P.Vine ? this.vineMaterial : this.material;
      const mesh = new THREE.InstancedMesh(geos[k], mat, CAP[k]);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(CAP[k] * 3).fill(1),
        3,
      );
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.name = NAMES[k];
      this.meshes.push(mesh);
      this.group.add(mesh);
      const caster = CASTS[k] ? new ShadowCasters(geos[k], mat, Math.min(CAP[k], 600)) : null;
      this.casters.push(caster);
      if (caster) this.group.add(caster.mesh);
    }
    this.group.add(this.trees.group, this.contact.mesh);
  }

  scatter(ox: number, oz: number, size: number): IvyChunk {
    return this.scatterer.chunk(ox, oz, size);
  }

  private readonly bare = (c: IvyChunk): boolean => !c.props;

  /** Small things scatter lazily, the first time their chunk comes within reach: one a frame. */
  prepare(items: IvyChunk[], px: number, pz: number, budget: number): boolean {
    const R = Config.render;
    const size = Config.world.chunkSize;
    const reach = Math.max(R.smallPropDistance, R.propDistance) + size;
    for (;;) {
      const c = nearestInReach(items, px, pz, reach, this.bare);
      if (!c) return false;
      if (budget-- <= 0) return true;
      this.scatterer.props(c, size);
    }
  }

  rebuild(items: IvyChunk[], px: number, pz: number): void {
    const R = Config.render;
    const size = Config.world.chunkSize;
    const reach = Math.max(R.smallPropDistance, R.propDistance) + size;
    const lists = this.treeLists;
    lists.length = 0;
    for (const c of items) {
      lists.push(c.trees);
      if (!c.props) {
        const dx = Math.max(0, Math.abs(c.ox + size / 2 - px) - size / 2);
        const dz = Math.max(0, Math.abs(c.oz + size / 2 - pz) - size / 2);
        if (dx * dx + dz * dz < reach * reach) this.scatterer.props(c, size);
      }
    }
    this.trees.rebuild(lists, px, pz, R.treeDistance);
    this.px = px;
    this.pz = pz;
    this.range2[0] = Infinity;
    this.range2[1] = R.propDistance ** 2;
    this.range2[2] = R.smallPropDistance ** 2;
    this.counts.fill(0);
    this.nb = 0;
    this.boxCasters.begin(px, pz, size);
    for (const c of this.casters) c?.begin(px, pz, size);
    this.contact.begin(px, pz);
    this.placeBoxes(this.crownBoxes);
    for (const c of items) {
      this.placeBoxes(c.boxes);
      this.place(c.built);
      if (c.props) this.place(c.props);
    }
    commitInstances(this.boxes, this.nb);
    markUsed(this.boxAttr, this.nb);
    this.boxCasters.end();
    for (let k = 0; k < KINDS; k++) {
      commitInstances(this.meshes[k], this.counts[k]);
      this.casters[k]?.end();
    }
    this.contact.end();
  }

  private placeBoxes(list: readonly number[]): void {
    const cap = this.boxes.instanceMatrix.count;
    const A = this.boxAttr.array as Float32Array;
    for (let k = 0; k < list.length && this.nb < cap; k += BOX_STRIDE) {
      const x = list[k];
      const z = list[k + 2];
      m.makeScale(list[k + 3], list[k + 4], list[k + 5]).setPosition(x, list[k + 1], z);
      const i = this.nb++;
      this.boxes.setMatrixAt(i, m);
      A[i * 4] = list[k + 6];
      A[i * 4 + 1] = list[k + 7];
      A[i * 4 + 2] = list[k + 8];
      A[i * 4 + 3] = list[k + 9];
      this.boxCasters.add(x, z, m);
    }
  }

  /** Instance every record of a chunk list that is in range. */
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
      // A fallen span pitches along its length; anything else leans sideways.
      if (kind === P.Slab) e.set(list[k + 5], list[k + 4], 0);
      else e.set(0, list[k + 4], list[k + 5]);
      q.setFromEuler(e);
      m.compose(p.set(x, y, z), q, sc.set(list[k + 6], list[k + 7], list[k + 8]));
      mesh.setMatrixAt(idx, m);
      const t = list[k + 9];
      if (kind === P.Car || kind === P.Bus)
        col.copy(RUST[Math.floor(t * RUST.length) % RUST.length]);
      else col.setRGB(0.92 + t * 0.14, 0.93 + t * 0.1, 0.9 + (1 - t) * 0.12);
      mesh.setColorAt(idx, col);
      this.counts[kind] = idx + 1;
      this.casters[kind]?.add(x, z, m);
      if (BLOB[kind] > 0) this.contact.add(x, y, z, BLOB[kind] * list[k + 6], null);
    }
  }

  dispose(): void {
    this.boxes.geometry.dispose();
    this.boxes.dispose();
    this.boxCasters.dispose();
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const c of this.casters) c?.dispose();
    this.contact.dispose();
    this.facade.dispose();
    this.material.dispose();
    this.vineMaterial.dispose();
    this.trees.dispose();
  }
}
