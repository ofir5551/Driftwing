import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { ContactShadows } from '../ContactShadows';
import type { DayCycle } from '../DayCycle';
import { commitInstances } from '../instances';
import { hash2 } from '../noise';
import { ShadowCasters } from '../ShadowCasters';
import type { Land } from './Land';
import { paintDepth, paintUniforms, paperMaterial, type PaintOptions } from './paint';
import type { House, PaperLayout } from './PaperLayout';
import { meadow, THING } from './PaperScatter';
import {
  bladeShape,
  boatShape,
  cloudShape,
  deerShape,
  firShape,
  globeShape,
  houseShape,
  HUB,
  leafShape,
  sailShape,
  starShape,
  stickShape,
  tulipShape,
  windowShape,
} from './shapes';

/** m the bird flies before the scenery is refilled round it. */
const REFILL = 55;
/** m, the squares the meadow's small things are kept in. */
const MEADOW = 32;
/** m between the threads clouds and stars hang on. */
const THREADS = 235;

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

/** Folded shut until painted: what each kind of thing is before its colour comes. */
const TREE: PaintOptions = { shut: [0.34, 0.9], thin: 0.7 };
const HOUSE: PaintOptions = { shut: [0.86, 0.34] };

/**
 * Everything that stands on the sheet, instanced and refilled round the bird: trees furled
 * like parasols, houses folded low like a shut pop-up book, tulips not up yet, pinwheels
 * standing still, paper boats, deer; clouds and stars hung on threads. The paint map opens
 * each as the colour reaches its foot, in the vertex shader (`withPaint`).
 */
export class PaperDecor {
  readonly group = new THREE.Group();
  private readonly near: Kind[];
  private readonly far: Kind[];
  private readonly casters: ShadowCasters[] = [];
  private readonly blobs = new ContactShadows(2600);
  private readonly houses: Kind;
  private readonly windows: Kind;
  private readonly sticks: Kind;
  private readonly sails: Kind;
  private readonly deer: Kind;
  private readonly boats: Kind;
  private readonly tulips: Kind;
  private readonly blades: Kind;
  private readonly clouds: Kind;
  private readonly stars: Kind;
  private readonly glass = new THREE.MeshBasicMaterial({ color: '#000' });
  private readonly starlight = new THREE.MeshBasicMaterial({
    color: '#000',
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  private readonly materials: THREE.Material[] = [];
  private readonly meadows = new Map<number, [number[], number[]]>();
  private lastX = NaN;
  private lastZ = NaN;
  private lastVersion = -1;
  private lastDraw = 0;

  constructor(private readonly L: PaperLayout) {
    const mat = (o: PaintOptions, two = false): THREE.MeshLambertMaterial => {
      const x = paperMaterial(o, two);
      this.materials.push(x);
      return x;
    };
    const tree = mat(TREE);
    const shapes = [firShape, globeShape, leafShape];
    this.near = shapes.map((f, k) => new Kind(`paper-tree-${k}`, f(true), tree, 1400));
    this.far = shapes.map((f, k) => new Kind(`paper-tree-far-${k}`, f(false), tree, 5200));
    const house = mat(HOUSE);
    this.houses = new Kind('paper-house', houseShape(), house, 420);
    // The windows fold with their house.
    this.windows = new Kind('paper-window', windowShape(), this.glass, 420);
    const plain = mat({ shut: [1, 1] });
    this.sticks = new Kind('paper-stick', stickShape(), plain, 90);
    this.sails = new Kind('paper-sail', sailShape(), mat({ spin: 1.5 }, true), 90);
    this.deer = new Kind('paper-deer', deerShape(), plain, 420);
    this.boats = new Kind('paper-boat', boatShape(), mat({ float: true }, true), 420);
    const bed = mat({ shut: [0.02, 0.02] }, true);
    this.tulips = new Kind('paper-tulip', tulipShape(), bed, 5200);
    this.blades = new Kind('paper-blade', bladeShape(), mat({ shut: [0.7, 0.55] }, true), 5200);
    this.clouds = new Kind('paper-cloud', cloudShape(), mat({ even: true }, true), 90);
    this.stars = new Kind('paper-star', starShape(), this.starlight, 160);
    for (const [k, o] of [
      ...this.near.map((x) => [x, TREE] as const),
      [this.houses, HOUSE] as const,
      [this.sticks, { shut: [1, 1] }] as const,
      [this.sails, { spin: 1.5 }] as const,
    ]) {
      const c = new ShadowCasters(k.mesh.geometry, k.mesh.material as THREE.Material, 900);
      c.mesh.customDepthMaterial = paintDepth(o);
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
      this.sticks,
      this.sails,
      this.deer,
      this.boats,
      this.tulips,
      this.blades,
      this.clouds,
      this.stars,
    ];
  }

  update(x: number, z: number, land: Land, force = false): void {
    const moved = !((x - this.lastX) ** 2 + (z - this.lastZ) ** 2 < REFILL * REFILL);
    // While the land is still coming in, once a refill's flight is often enough.
    const grown = land.version !== this.lastVersion && land.pending === 0;
    if (!force && !moved && !grown && this.lastDraw === Config.render.drawDistance) return;
    this.lastX = x;
    this.lastZ = z;
    this.lastVersion = land.version;
    this.lastDraw = Config.render.drawDistance;
    this.refill(x, z, land);
  }

  private refill(x: number, z: number, land: Land): void {
    const R = Config.render;
    const reach = Config.paper.reach * R.drawDistance;
    const near2 = (Config.paper.detail * (R.treeDetail / 280)) ** 2;
    // Gone by `reach` less a refill's flight, so nothing appears at the edge of the fill.
    paintUniforms.uPaperRise.value.set((reach - REFILL) * 0.8, reach - REFILL);
    for (const k of this.kinds()) k.begin();
    for (const c of this.casters) c.begin(x, z, REFILL);
    this.blobs.begin(x, z);
    const ground = (a: number, b: number): number => this.L.height(a, b);
    const S = Config.paper.fold * Config.paper.chunk;
    for (const piece of land.pieces) {
      const sc = piece.scatter;
      if (!sc) continue;
      const d = Math.hypot((piece.i + 0.5) * S - x, (piece.j + 0.5) * S - z);
      if (d > reach + S * 0.75) continue;
      for (let k = 0; k < 3; k++) {
        const t = sc.trees[k];
        for (let o = 0; o < t.length; o += THING) {
          const d2 = (t[o] - x) ** 2 + (t[o + 2] - z) ** 2;
          if (d2 > reach * reach) continue;
          compose(t[o], t[o + 1], t[o + 2], t[o + 3], t[o + 4]);
          if (d2 < near2) {
            this.near[k].add(m);
            this.casters[k].add(t[o], t[o + 2], m);
            this.blobs.add(t[o], t[o + 1], t[o + 2], 3.6 * t[o + 4], ground);
          } else this.far[k].add(m);
        }
      }
      this.put(this.deer, sc.deer, x, z, R.smallPropDistance + 60);
      this.put(this.boats, sc.boats, x, z, reach);
    }
    const C = Config.paper.villageCell;
    const n = Math.ceil(reach / C);
    const ci = Math.round(x / C);
    const cj = Math.round(z / C);
    for (let j = cj - n; j <= cj + n; j++)
      for (let i = ci - n; i <= ci + n; i++) {
        const v = this.L.village(i, j);
        if (!v || Math.hypot(v.x - x, v.z - z) > reach + v.r) continue;
        for (const h of v.houses) this.house(h, ground);
        for (const w of v.wheels) this.wheel(w);
      }
    if (R.smallPropDistance > 0) this.meadow(x, z);
    this.hang(x, z);
    for (const k of this.kinds()) k.end();
    for (const c of this.casters) c.end();
    this.blobs.end();
  }

  private put(k: Kind, t: number[], x: number, z: number, r: number): void {
    for (let o = 0; o < t.length; o += THING) {
      if ((t[o] - x) ** 2 + (t[o + 2] - z) ** 2 > r * r) continue;
      k.add(compose(t[o], t[o + 1], t[o + 2], t[o + 3], t[o + 4]));
    }
  }

  private house(h: House, ground: (x: number, z: number) => number): void {
    compose(h.x, h.y, h.z, h.yaw, h.s);
    this.houses.add(m);
    this.windows.add(m);
    this.casters[3].add(h.x, h.z, m);
    this.blobs.add(h.x, h.y, h.z, 6.4 * h.s, ground);
  }

  private wheel(w: House): void {
    compose(w.x, w.y, w.z, w.yaw, w.s);
    this.sticks.add(m);
    this.casters[4].add(w.x, w.z, m);
    m2.makeTranslation(0, HUB.y, HUB.z);
    m.multiply(m2);
    this.sails.add(m);
    this.casters[5].add(w.x, w.z, m);
  }

  /** Tulips and grass, close round the bird only. */
  private meadow(x: number, z: number): void {
    const R = Math.min(Config.render.smallPropDistance * 0.62, 200);
    if (this.meadows.size > 700) this.meadows.clear();
    const keep = Config.render.coverDensity;
    for (let j = Math.floor((z - R) / MEADOW); j <= Math.floor((z + R) / MEADOW); j++)
      for (let i = Math.floor((x - R) / MEADOW); i <= Math.floor((x + R) / MEADOW); i++) {
        const k = (i + 0x8000) * 0x10000 + (j + 0x8000);
        let c = this.meadows.get(k);
        if (!c) {
          c = [[], []];
          meadow(this.L, i, j, MEADOW, c[0], c[1]);
          this.meadows.set(k, c);
        }
        if (keep < 1 && hash2(i + 3, j + 5, 9) > 0.3 + 0.7 * keep) continue;
        this.put(this.tulips, c[0], x, z, R);
        this.put(this.blades, c[1], x, z, R * 0.7);
      }
  }

  /** Clouds and stars, each on its own thread. */
  private hang(x: number, z: number): void {
    const R = Config.render.drawDistance * 0.95;
    const share = Config.paper.clouds / 60;
    for (let j = Math.floor((z - R) / THREADS); j <= Math.floor((z + R) / THREADS); j++)
      for (let i = Math.floor((x - R) / THREADS); i <= Math.floor((x + R) / THREADS); i++) {
        const a = hash2(i + 901, j + 11, this.L.seed + 80);
        const b = hash2(i + 13, j + 907, this.L.seed + 81);
        const c = hash2(i + 17, j + 19, this.L.seed + 82);
        const px = (i + 0.15 + a * 0.7) * THREADS;
        const pz = (j + 0.15 + b * 0.7) * THREADS;
        if (Math.hypot(px - x, pz - z) > R) continue;
        const k = 0.9 + b * 1.5;
        if (c < share) this.clouds.add(compose(px, 118 + a * 74 + c * 40, pz, (b - 0.5) * 1.5, k));
        for (let n = 0; n < 2; n++) {
          const e = hash2(i * 2 + n + 31, j + 47, this.L.seed + 83);
          const f = hash2(i + 53, j * 2 + n + 37, this.L.seed + 84);
          const sx = (i + e) * THREADS;
          const sz = (j + f) * THREADS;
          this.stars.add(compose(sx, 152 + e * 55 + f * 28, sz, e * 6, 0.7 + f * 0.8));
        }
      }
  }

  frame(day: DayCycle): void {
    const K = Config.paper;
    const dark = smoothstep(0.25, 0.9, day.palette.stars);
    // By day the panes are only a darker paper; after dark there is a lamp behind each.
    this.glass.color.setRGB(
      0.34 + 2.2 * dark * K.lamps,
      0.36 + 1.15 * dark * K.lamps,
      0.42 + 0.22 * dark * K.lamps,
    );
    this.starlight.color.setRGB(1.5 * dark, 1.32 * dark, 0.86 * dark);
    // The stars are let down on their threads as it grows dark, and drawn up again.
    this.stars.mesh.position.y = (1 - dark) * 260;
    this.stars.mesh.visible = dark > 0.01;
  }

  dispose(): void {
    for (const k of this.kinds()) k.dispose();
    for (const c of this.casters) {
      c.mesh.customDepthMaterial?.dispose();
      c.dispose();
    }
    this.blobs.dispose();
    for (const x of this.materials) x.dispose();
    this.glass.dispose();
    this.starlight.dispose();
  }
}
