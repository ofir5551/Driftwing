import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { nearestInReach, type ChunkDecor } from '../ChunkManager';
import { CONTACT_SHADE, ContactShadows, contactUniforms } from '../ContactShadows';
import type { DayCycle } from '../DayCycle';
import { commitInstances } from '../instances';
import { withMist } from '../Mist';
import { withRise } from '../Rise';
import { ShadowCasters } from '../ShadowCasters';
import { getToonGradient } from '../Terrain';
import { Trees } from '../Trees';
import type { BayouLayout } from './BayouLayout';
import { BayouScatter, GLOW_STRIDE, KINDS, PROP_STRIDE, type BayouChunk } from './BayouScatter';
import {
  cabinGeometry,
  dockGeometry,
  gatorGeometry,
  globeGeometry,
  kneeGeometry,
  lilyGeometry,
  logGeometry,
  paneGeometry,
  pirogueGeometry,
  postGeometry,
  reedGeometry,
  steamerGeometry,
  waderGeometry,
} from './shapes';
import { leafUniforms, withLeaves } from './leaves';
import {
  cypressGeometry,
  giantGeometry,
  mangroveGeometry,
  oakGeometry,
  palmGeometry,
} from './trees';

/**
 * How far each prop kind is drawn: 0 always (the cabins and steamers: a handful in sight, and a
 * lit window coming on in the distance is seen at night), 1 within smallPropDistance, rising
 * out of the ground and the water on the way in.
 */
const RANGE = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1];
/** Per kind: instance capacity. */
const CAP = [60, 60, 60, 60, 8, 2500, 5000, 5000, 400, 200, 200, 200];
/** Per kind: casts a sun shadow (high) through near-only proxies. */
const CASTS = [1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0];
/** Per kind: contact-shadow radius at scale 1 (0 = none). */
const BLOB = [5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

/** Contact shadows on black mud: the shared blue-grey one is lighter than it, a pale halo. */
const MUD_SHADE = new THREE.Color(0.035, 0.045, 0.035);

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'YXZ');
const p = new THREE.Vector3();
const sc = new THREE.Vector3();
const col = new THREE.Color();
const DAY_PANE = new THREE.Color('#4a4238');
const DAY_GLOBE = new THREE.Color('#8a7e66');
// HDR (> 1) so bloom halos the cabins' windows and lanterns after dark: oil-lamp amber.
const NIGHT_PANE = new THREE.Color(4.2, 2.3, 0.85);
const NIGHT_GLOBE = new THREE.Color(6.5, 3.8, 1.3);

/**
 * Firefly Bayou's scenery as global instanced meshes refilled from the live chunks: the forest
 * (cypress, oak, mangrove, palm, in three details through `Trees`) and the cypresses standing
 * in the water, the Old Cypress, the cabins with their docks, boats and lanterns, the sunk
 * steamers, and the small life of the water's edge. Windows and lanterns glow after dark.
 */
export class BayouDecor implements ChunkDecor<BayouChunk> {
  readonly group = new THREE.Group();
  readonly trees: Trees;
  private readonly material: THREE.MeshToonMaterial;
  /** The small things' material: they rise at the edge of their reach. */
  private readonly smallMaterial: THREE.MeshToonMaterial;
  /** Distances from the eye at which trees and small things stand full and are gone (`withRise`). */
  private readonly treeRise = new THREE.Vector2();
  private readonly propRise = new THREE.Vector2();
  private readonly paneMaterial: THREE.MeshBasicMaterial;
  private readonly globeMaterial: THREE.MeshBasicMaterial;
  private readonly scatterer: BayouScatter;
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly casters: (ShadowCasters | null)[] = [];
  private readonly counts = new Array<number>(KINDS).fill(0);
  private readonly panes: THREE.InstancedMesh;
  private readonly globes: THREE.InstancedMesh;
  private readonly contact = new ContactShadows(200);
  private readonly treeLists: number[][] = [];
  private px = 0;
  private pz = 0;
  private readonly range2 = [Infinity, 0];
  private np = 0;
  private ng = 0;

  constructor(layout: BayouLayout) {
    this.scatterer = new BayouScatter(layout);
    this.material = withMist(
      new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
    );
    this.smallMaterial = withRise(
      withMist(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() })),
      this.propRise,
    );
    const giant = giantGeometry(
      layout.giant.top - layout.height(layout.giant.x, layout.giant.z) + 0.2,
    );
    this.trees = new Trees(
      12000,
      [cypressGeometry(1, 1), oakGeometry(1, 2), mangroveGeometry(1, 3), palmGeometry(1, 4), giant],
      [cypressGeometry(2, 1), oakGeometry(2, 2), mangroveGeometry(2, 3), palmGeometry(2, 4)],
      [cypressGeometry(0, 1), oakGeometry(0, 2), mangroveGeometry(0, 3), palmGeometry(0, 4)],
      [cypressGeometry(0, 1), oakGeometry(0, 2), mangroveGeometry(0, 3), palmGeometry(0, 4), giant],
      { slices: Config.bayou.slices },
    );
    // A shadow lies on the land, not on the water a cypress stands in.
    this.trees.ground = (x, z) => {
      const y = layout.height(x, z);
      return y > Config.world.waterLevel ? y : -Infinity;
    };
    withLeaves(withMist(withRise(this.trees.material, this.treeRise)));
    const geos: THREE.BufferGeometry[] = [
      cabinGeometry(),
      dockGeometry(),
      pirogueGeometry(),
      postGeometry(),
      steamerGeometry(),
      kneeGeometry(),
      lilyGeometry(),
      reedGeometry(),
      waderGeometry(false),
      waderGeometry(true),
      gatorGeometry(),
      logGeometry(),
    ];
    const names = [
      'cabin',
      'dock',
      'pirogue',
      'post',
      'steamer',
      'knee',
      'lily',
      'reeds',
      'egret',
      'heron',
      'gator',
      'log',
    ];
    for (let k = 0; k < KINDS; k++) {
      const mesh = this.make(
        geos[k],
        CAP[k],
        names[k],
        RANGE[k] ? this.smallMaterial : this.material,
      );
      this.meshes.push(mesh);
      const caster = CASTS[k] ? new ShadowCasters(geos[k], this.material, CAP[k]) : null;
      this.casters.push(caster);
      if (caster) this.group.add(caster.mesh);
    }
    this.paneMaterial = new THREE.MeshBasicMaterial({
      color: DAY_PANE.clone(),
      side: THREE.DoubleSide,
    });
    this.panes = this.make(paneGeometry(), 400, 'glow-pane', this.paneMaterial);
    this.globeMaterial = new THREE.MeshBasicMaterial({ color: DAY_GLOBE.clone() });
    this.globes = this.make(globeGeometry(), 200, 'glow-lantern', this.globeMaterial);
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

  scatter(ox: number, oz: number, size: number): BayouChunk {
    return this.scatterer.chunk(ox, oz, size);
  }

  private readonly bare = (c: BayouChunk): boolean => !c.small;

  prepare(items: BayouChunk[], px: number, pz: number, budget: number): boolean {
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

  rebuild(items: BayouChunk[], px: number, pz: number): void {
    const R = Config.render;
    const size = Config.world.chunkSize;
    const lists = this.treeLists;
    lists.length = 0;
    // Past the edge the shader has sunk them away, so hold only what the bird may reach before
    // the next refill (the eye trails it by a few metres).
    this.reach();
    const spare = Config.bayou.refresh + 20;
    const far = this.treeRise.y + spare;
    const near = R.smallPropDistance > 0 ? this.propRise.y + spare : 0;
    for (const c of items) if (this.gap(c, px, pz) < far) lists.push(c.trees);
    const B = Config.bayou;
    this.trees.rebuild(
      lists,
      px,
      pz,
      far,
      R.treeDetail * B.treeDetail,
      R.treeFar > 0 ? R.treeFar * B.treeFar : B.treeFarLow,
    );
    this.px = px;
    this.pz = pz;
    this.range2[1] = near * near;
    this.counts.fill(0);
    this.np = 0;
    this.ng = 0;
    for (const c of this.casters) c?.begin(px, pz, size);
    this.contact.begin(px, pz);
    for (const c of items) {
      this.place(c.props);
      if (this.gap(c, px, pz) < near) {
        if (!c.small) this.scatterer.props(c, size);
        this.place(c.small!);
      }
      this.placeGlows(c.glows);
    }
    for (let k = 0; k < KINDS; k++) {
      commitInstances(this.meshes[k], this.counts[k]);
      this.casters[k]?.end();
    }
    commitInstances(this.panes, this.np);
    commitInstances(this.globes, this.ng);
    this.contact.end();
  }

  /** Metres from (px, pz) to a chunk's nearest point. */
  private gap(c: BayouChunk, px: number, pz: number): number {
    const half = Config.world.chunkSize / 2;
    const dx = Math.max(0, Math.abs(c.ox + half - px) - half);
    const dz = Math.max(0, Math.abs(c.oz + half - pz) - half);
    return Math.hypot(dx, dz);
  }

  /** Where the forest and the small things rise and end, at this quality. */
  private reach(): void {
    const R = Config.render;
    const B = Config.bayou;
    const end = Math.max(100, R.drawDistance - B.treeEdge);
    this.treeRise.set(Math.max(0, end - B.treeRise), end);
    const near = Math.max(1, R.smallPropDistance);
    this.propRise.set(Math.max(0, near - B.propRise), near);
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
      mesh.setColorAt(idx, col.setRGB(0.92 + t * 0.12, 0.93 + t * 0.08, 0.9 + (1 - t) * 0.1));
      this.counts[kind] = idx + 1;
      this.casters[kind]?.add(x, z, m);
      if (BLOB[kind] > 0) this.contact.add(x, Math.max(y, 0.02), z, BLOB[kind] * s, null);
    }
  }

  private placeGlows(list: readonly number[]): void {
    for (let k = 0; k < list.length; k += GLOW_STRIDE) {
      const x = list[k];
      const z = list[k + 2];
      const s = list[k + 4];
      q.setFromAxisAngle(p.set(0, 1, 0), list[k + 3]);
      m.compose(p.set(x, list[k + 1], z), q, sc.set(s, s, s));
      if (list[k + 5] === 0) {
        if (this.np < 400) this.panes.setMatrixAt(this.np++, m);
      } else if (this.ng < 200) this.globes.setMatrixAt(this.ng++, m);
    }
  }

  /** Windows and lanterns: dark by day, glowing warm as the light goes. */
  frame(day: DayCycle, time: number): void {
    leafUniforms.uLeaf.value = Config.bayou.leafDetail;
    contactUniforms.uShade.value.copy(MUD_SHADE);
    const night = smoothstep(0.08, 0.6, day.palette.stars) * Config.bayou.lights;
    this.paneMaterial.color.copy(DAY_PANE).lerp(NIGHT_PANE, night);
    // The lanterns breathe a little, a flame behind glass.
    const flick = 0.92 + 0.08 * Math.sin(time * 7.3) * Math.sin(time * 3.1 + 1.3);
    this.globeMaterial.color
      .copy(DAY_GLOBE)
      .lerp(NIGHT_GLOBE, night)
      .multiplyScalar(night > 0.05 ? flick : 1);
  }

  dispose(): void {
    contactUniforms.uShade.value.copy(CONTACT_SHADE);
    for (const mesh of [...this.meshes, this.panes, this.globes]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const c of this.casters) c?.dispose();
    this.contact.dispose();
    this.material.dispose();
    this.smallMaterial.dispose();
    this.paneMaterial.dispose();
    this.globeMaterial.dispose();
    this.trees.dispose();
  }
}
