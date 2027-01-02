import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { ChunkDecor } from '../ChunkManager';
import { ContactShadows } from '../ContactShadows';
import type { DayCycle } from '../DayCycle';
import { commitInstances } from '../instances';
import { ShadowCasters } from '../ShadowCasters';
import { CAT, type QuiltLayout } from './QuiltLayout';
import { type ChunkScatter, meadow, scatterChunk, THING } from './QuiltScatter';
import {
  boat,
  cat,
  corn,
  cottage,
  cottageWindows,
  fir,
  flower,
  HUB,
  mill,
  orchardTree,
  roundTree,
  sails,
  sheep,
  snowman,
  stook,
  sunflowers,
  tallTree,
  yarnBall,
} from './shapes';
import { woolDepth, woolMaterial, type WoolOptions, yearUniforms } from './wool';

/** m the bird flies before the scenery is refilled round it. */
export const REFILL = 60;
/** m, the squares the meadow's small things are kept in. */
const MEADOW = 32;

const m = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const compose = (x: number, y: number, z: number, yaw: number, k: number): THREE.Matrix4 =>
  m.compose(p.set(x, y, z), q.setFromAxisAngle(UP, yaw), s.set(k, k, k));

/** One instanced shape, refilled whole. */
class Kind {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;

  constructor(name: string, g: THREE.BufferGeometry, mat: THREE.Material, cap: number) {
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = name;
  }

  begin(): void {
    this.n = 0;
  }

  add(mat: THREE.Matrix4): void {
    if (this.n < this.mesh.instanceMatrix.count) this.mesh.setMatrixAt(this.n++, mat);
  }

  end(): void {
    commitInstances(this.mesh, this.n);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

/** When each thing of the year is there (its height, and how far either side). */
const WINTERLY: WoolOptions = { when: [0.75, 0.15] };
const AUTUMNAL: WoolOptions = { when: [0.5, 0.16] };
const SUMMERY: WoolOptions = { when: [0.25, 0.16] };
/** Boats: all year but winter. */
const AFLOAT: WoolOptions = { when: [0.25, 0.37], float: true };
const SAIL: WoolOptions = { spin: 0.9 };
const BREATHING: WoolOptions = { breathe: 0.018 };

/**
 * Everything that stands on the quilt, instanced and refilled round the bird. Nothing here
 * knows the season: each shape asks, in its vertex shader, what time of year it is where it
 * stands, and blossoms, drops its leaves, comes or goes accordingly.
 */
export class QuiltDecor implements ChunkDecor<ChunkScatter> {
  readonly group = new THREE.Group();
  private readonly near: Kind[];
  private readonly far: Kind[];
  private readonly casters: ShadowCasters[] = [];
  private readonly blobs = new ContactShadows(2600);
  private readonly houses: Kind;
  private readonly windows: Kind;
  private readonly mills: Kind;
  private readonly sails: Kind;
  private readonly sheep: Kind;
  private readonly boats: Kind;
  private readonly snowmen: Kind;
  private readonly stooks: Kind;
  private readonly sunflowers: Kind;
  private readonly flowers: Kind;
  private readonly corn: Kind;
  private readonly cat: THREE.Mesh;
  private readonly ball: THREE.Mesh;
  private readonly glass = new THREE.MeshBasicMaterial({ color: '#000' });
  private readonly materials: THREE.Material[] = [];
  private readonly meadows = new Map<number, [number[], number[]]>();

  constructor(private readonly L: QuiltLayout) {
    const mat = (o: WoolOptions, two = false): THREE.MeshLambertMaterial => {
      const x = woolMaterial(o, two);
      this.materials.push(x);
      return x;
    };
    const shapes = [roundTree, tallTree, orchardTree, fir];
    const opts: WoolOptions[] = [0, 1, 2].map((tree) => ({ tree, fuzzy: true }));
    opts.push({});
    this.near = shapes.map((f, k) => new Kind(`quilt-tree-${k}`, f(true), mat(opts[k]), 900));
    this.far = shapes.map(
      (f, k) =>
        new Kind(
          `quilt-tree-far-${k}`,
          f(false),
          this.near[k].mesh.material as THREE.Material,
          4200,
        ),
    );
    const plain = mat({});
    this.houses = new Kind('quilt-house', cottage(), plain, 420);
    this.windows = new Kind('quilt-window', cottageWindows(), this.glass, 420);
    this.mills = new Kind('quilt-mill', mill(), plain, 40);
    this.sails = new Kind('quilt-sails', sails(), mat(SAIL, true), 40);
    this.sheep = new Kind('quilt-sheep', sheep(), mat({ fuzzy: true }), 700);
    this.boats = new Kind('quilt-boat', boat(), mat(AFLOAT, true), 300);
    this.snowmen = new Kind('quilt-snowman', snowman(), mat(WINTERLY), 260);
    this.stooks = new Kind('quilt-stook', stook(), mat(AUTUMNAL, true), 500);
    this.sunflowers = new Kind('quilt-sunflower', sunflowers(), mat(SUMMERY), 900);
    this.flowers = new Kind('quilt-flower', flower(), plain, 6500);
    this.corn = new Kind('quilt-corn', corn(), mat({}, true), 6500);
    this.cat = new THREE.Mesh(cat(), mat(BREATHING, true));
    this.cat.position.set(CAT.x, L.height(CAT.x, CAT.z) - 0.6, CAT.z);
    this.cat.rotation.y = CAT.yaw;
    this.cat.name = 'quilt-cat';
    this.ball = new THREE.Mesh(yarnBall(), mat({ fuzzy: true }));
    const bx = CAT.x - 42;
    const bz = CAT.z + 22;
    this.ball.position.set(bx, L.height(bx, bz) - 0.4, bz);
    this.ball.rotation.y = 2;
    this.ball.name = 'quilt-yarn-ball';
    for (const x of [this.cat, this.ball]) {
      x.castShadow = true;
      x.customDepthMaterial = woolDepth(x === this.cat ? BREATHING : {});
      this.group.add(x);
    }
    // (Trees cast from their distant shapes: a shadow shows no more.)
    for (const [k, o] of [
      ...this.far.map((x, n) => [x, opts[n]] as const),
      [this.houses, {}] as const,
      [this.mills, {}] as const,
      [this.sails, SAIL] as const,
    ]) {
      const c = new ShadowCasters(k.mesh.geometry, k.mesh.material as THREE.Material, 900);
      c.mesh.customDepthMaterial = woolDepth(o);
      this.casters.push(c);
      this.group.add(c.mesh);
    }
    this.group.add(...this.kinds().map((k) => k.mesh), this.blobs.mesh);
  }

  private kinds(): Kind[] {
    return [
      ...this.near,
      ...this.far,
      this.houses,
      this.windows,
      this.mills,
      this.sails,
      this.sheep,
      this.boats,
      this.snowmen,
      this.stooks,
      this.sunflowers,
      this.flowers,
      this.corn,
    ];
  }

  scatter(ox: number, oz: number, size: number): ChunkScatter {
    return scatterChunk(this.L, ox, oz, size);
  }

  rebuild(items: ChunkScatter[], x: number, z: number): void {
    const R = Config.render;
    const reach = Config.quilt.reach * R.drawDistance;
    const near2 = (Config.quilt.detail * (R.treeDetail / 280)) ** 2;
    // Gone by `reach` less a refill's flight, so nothing appears at the edge of the fill.
    yearUniforms.uWoolRise.value.set((reach - REFILL) * 0.84, reach - REFILL);
    for (const k of this.kinds()) k.begin();
    for (const c of this.casters) c.begin(x, z, REFILL);
    this.blobs.begin(x, z);
    const ground = (a: number, b: number): number => this.L.height(a, b);
    const S = Config.world.chunkSize;
    for (const sc of items) {
      const d = Math.hypot(sc.ox + S / 2 - x, sc.oz + S / 2 - z);
      if (d > reach + S * 0.75) continue;
      for (let k = 0; k < 4; k++) {
        const t = sc.trees[k];
        for (let o = 0; o < t.length; o += THING) {
          const d2 = (t[o] - x) ** 2 + (t[o + 2] - z) ** 2;
          if (d2 > reach * reach) continue;
          compose(t[o], t[o + 1], t[o + 2], t[o + 3], t[o + 4]);
          if (d2 < near2) {
            this.near[k].add(m);
            this.casters[k].add(t[o], t[o + 2], m);
            this.blobs.add(t[o], t[o + 1], t[o + 2], (k === 2 ? 3 : 3.8) * t[o + 4], ground);
          } else this.far[k].add(m);
        }
      }
      const small = R.smallPropDistance;
      this.put(this.sheep, sc.sheep, x, z, small + 90, 1.5);
      this.put(this.snowmen, sc.snowmen, x, z, small + 90, 1.9);
      this.put(this.stooks, sc.stooks, x, z, small + 60, 1.9);
      this.put(this.sunflowers, sc.sunflowers, x, z, small, 0);
      this.put(this.boats, sc.boats, x, z, reach, 0);
    }
    const C = Config.quilt.villageCell;
    const n = Math.ceil(reach / C);
    const ci = Math.round(x / C);
    const cj = Math.round(z / C);
    for (let j = cj - n; j <= cj + n; j++)
      for (let i = ci - n; i <= ci + n; i++) {
        const v = this.L.village(i, j);
        if (!v || Math.hypot(v.x - x, v.z - z) > reach + 70) continue;
        for (const h of v.houses) {
          compose(h.x, h.y, h.z, h.yaw, h.s);
          this.houses.add(m);
          this.windows.add(m);
          this.casters[4].add(h.x, h.z, m);
          this.blobs.add(h.x, h.y, h.z, 6.4 * h.s, ground);
        }
        if (v.mill) {
          const w = v.mill;
          compose(w.x, w.y, w.z, w.yaw, w.s);
          this.mills.add(m);
          this.casters[5].add(w.x, w.z, m);
          m.multiply(m2.makeTranslation(0, HUB.y, HUB.z));
          this.sails.add(m);
          this.casters[6].add(w.x, w.z, m);
        }
      }
    if (R.smallPropDistance > 0) this.meadow(x, z);
    for (const k of this.kinds()) k.end();
    for (const c of this.casters) c.end();
    this.blobs.end();
  }

  private put(k: Kind, t: number[], x: number, z: number, r: number, blob: number): void {
    for (let o = 0; o < t.length; o += THING) {
      if ((t[o] - x) ** 2 + (t[o + 2] - z) ** 2 > r * r) continue;
      k.add(compose(t[o], t[o + 1], t[o + 2], t[o + 3], t[o + 4]));
      // (Those of one season only have none: it would be there without them.)
      if (blob > 0 && k === this.sheep) this.blobs.add(t[o], t[o + 1], t[o + 2], blob, null);
    }
  }

  /** Flowers and corn, close round the bird only. */
  private meadow(x: number, z: number): void {
    const R = Math.min(Config.render.smallPropDistance * 0.5, 160);
    if (this.meadows.size > 700) this.meadows.clear();
    for (let j = Math.floor((z - R) / MEADOW); j <= Math.floor((z + R) / MEADOW); j++)
      for (let i = Math.floor((x - R) / MEADOW); i <= Math.floor((x + R) / MEADOW); i++) {
        const k = (i + 0x8000) * 0x10000 + (j + 0x8000);
        let c = this.meadows.get(k);
        if (!c) {
          c = [[], []];
          meadow(this.L, i, j, MEADOW, c[0], c[1]);
          this.meadows.set(k, c);
        }
        this.put(this.flowers, c[0], x, z, R, 0);
        this.put(this.corn, c[1], x, z, R, 0);
      }
  }

  frame(day: DayCycle): void {
    const dark = smoothstep(0.25, 0.9, day.palette.stars);
    const K = Config.quilt.lamps;
    // By day the panes are buttons of pale blue; after dark there is a lamp behind each.
    this.glass.color.setRGB(0.36 + 2.1 * dark * K, 0.5 + 0.9 * dark * K, 0.62 - 0.16 * dark * K);
  }

  dispose(): void {
    for (const k of this.kinds()) k.dispose();
    for (const c of this.casters) {
      c.mesh.customDepthMaterial?.dispose();
      c.dispose();
    }
    for (const x of [this.cat, this.ball]) {
      x.geometry.dispose();
      x.customDepthMaterial?.dispose();
    }
    this.blobs.dispose();
    for (const x of this.materials) x.dispose();
    this.glass.dispose();
  }
}
