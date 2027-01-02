import * as THREE from 'three';
import { Config } from '../../core/Config';
import { ContactShadows } from '../ContactShadows';
import { commitInstances, markUsed } from '../instances';
import { ShadowCasters } from '../ShadowCasters';
import type { HollowLayout, Village } from './HollowLayout';
import { type PieceScatter, scatterPiece, THING, TUFT_CELL, tufts, PIECE } from './HollowScatter';
import { hollowFar, paintUniforms, propMaterial, type PropOptions } from './paint';
import { AROUND, nearest, RADIUS } from './roll';
import {
  bellTower,
  boat,
  bridge,
  cloud,
  cottage,
  type Detail,
  fir,
  flowers,
  fruitTree,
  greatTree,
  HUB,
  kite,
  line,
  mill,
  poplar,
  roundTree,
  sails,
  sheep,
  stook,
  tuft,
} from './shapes';

/** m the bird flies before the scenery is refilled round it. */
export const REFILL = 50;

const m = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const p2 = new THREE.Vector3();
const s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const compose = (x: number, y: number, z: number, yaw: number, k: number): THREE.Matrix4 =>
  m.compose(p.set(x, y, z), q.setFromAxisAngle(UP, yaw), s.set(k, k, k));

/** One instanced shape, refilled whole; each instance has its own hue. */
class Kind {
  readonly mesh: THREE.InstancedMesh;
  private readonly hue: THREE.InstancedBufferAttribute;
  private n = 0;

  constructor(name: string, g: THREE.BufferGeometry, mat: THREE.Material, cap: number) {
    this.hue = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    g.setAttribute('aHue', this.hue);
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = name;
  }

  begin(): void {
    this.n = 0;
  }

  add(mat: THREE.Matrix4, hue: number): void {
    if (this.n >= this.hue.count) return;
    this.hue.setX(this.n, hue);
    this.mesh.setMatrixAt(this.n++, mat);
  }

  end(): void {
    commitInstances(this.mesh, this.n);
    markUsed(this.hue, this.n);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

const SWAY: PropOptions = { sway: 0.0016 };
const SAILS: PropOptions = { spin: 0.7, two: true };

/** Everything that stands on the land, instanced and refilled round the bird. */
export class HollowDecor {
  readonly group = new THREE.Group();
  private readonly pieces = new Map<number, PieceScatter>();
  private readonly tuftCells = new Map<number, [number[], number[]]>();
  private readonly materials: THREE.Material[] = [];
  /** [kind of tree][how finely drawn]. */
  private readonly trees: Kind[][];
  private readonly treeCasters: ShadowCasters[];
  private readonly houses: Kind;
  private readonly towers: Kind;
  private readonly mills: Kind;
  private readonly sails: Kind;
  private readonly greats: Kind;
  private readonly bridges: Kind;
  private readonly kites: Kind;
  private readonly lines: Kind;
  private readonly sheep: Kind;
  private readonly stooks: Kind;
  private readonly boats: Kind;
  private readonly clouds: Kind;
  private readonly grass: Kind;
  private readonly flowers: Kind;
  private readonly buildCasters: [Kind, ShadowCasters][];
  private readonly blobs = new ContactShadows(2600);
  private readonly kinds: Kind[];
  private readonly near: Village[] = [];
  private readonly ground = (x: number, z: number): number => this.L.height(x, z);
  pending = 0;

  constructor(private readonly L: HollowLayout) {
    const mat = (o: PropOptions): THREE.Material => {
      const x = propMaterial(o);
      this.materials.push(x);
      return x;
    };
    const leafy = mat(SWAY);
    const plain = mat({});
    const two = mat({ two: true });
    this.trees = [roundTree, poplar, fruitTree, fir].map((f, k) =>
      ([0, 1, 2] as Detail[]).map(
        (d) => new Kind(`hollow-tree-${k}-${d}`, f(d), d ? plain : leafy, d ? 6000 : 700),
      ),
    );
    this.houses = new Kind('hollow-house', cottage(), plain, 700);
    this.towers = new Kind('hollow-tower', bellTower(), plain, 24);
    this.mills = new Kind('hollow-mill', mill(), plain, 40);
    this.sails = new Kind('hollow-sails', sails(), mat(SAILS), 40);
    this.greats = new Kind('hollow-great-tree', greatTree(), leafy, 40);
    this.bridges = new Kind('hollow-bridge', bridge(), two, 16);
    this.kites = new Kind('hollow-kite', kite(), mat({ sway: 0.02 }), 120);
    this.lines = new Kind('hollow-line', line(), plain, 120);
    this.sheep = new Kind('hollow-sheep', sheep(), plain, 900);
    this.stooks = new Kind('hollow-stook', stook(), plain, 900);
    this.boats = new Kind('hollow-boat', boat(), mat({ float: true, two: true }), 300);
    this.clouds = new Kind('hollow-cloud', cloud(), mat({ parts: true, soft: true }), 90);
    const near = { reach: 110, two: true, sway: 0.06 };
    this.grass = new Kind('hollow-grass', tuft(), mat(near), 5000);
    this.flowers = new Kind('hollow-flowers', flowers(), mat(near), 5000);
    this.kinds = [
      ...this.trees.flat(),
      this.houses,
      this.towers,
      this.mills,
      this.sails,
      this.greats,
      this.bridges,
      this.kites,
      this.lines,
      this.sheep,
      this.stooks,
      this.boats,
      this.clouds,
      this.grass,
      this.flowers,
    ];
    const casters = (k: Kind, cap: number): ShadowCasters =>
      new ShadowCasters(k.mesh.geometry, k.mesh.material as THREE.Material, cap);
    // (Trees cast from their middle shapes: a shadow shows no more.)
    this.treeCasters = this.trees.map((t) => casters(t[1], 700));
    this.buildCasters = [this.houses, this.towers, this.mills, this.greats, this.bridges].map(
      (k) => [k, casters(k, k.mesh.instanceMatrix.count)],
    );
    this.group.add(
      ...this.kinds.map((k) => k.mesh),
      ...this.treeCasters.map((c) => c.mesh),
      ...this.buildCasters.map(([, c]) => c.mesh),
      this.blobs.mesh,
    );
  }

  /** Scatters up to `budget` pieces more; true once every piece in reach has been. */
  prepare(z: number, budget: number): boolean {
    const R = hollowFar();
    const j0 = Math.floor((z - R) / PIECE);
    const j1 = Math.floor((z + R) / PIECE);
    this.pending = 0;
    if (this.pieces.size > (j1 - j0 + 1) * 8 * 2.2)
      for (const k of this.pieces.keys()) {
        const j = Math.floor(k / 8);
        if (j < j0 || j > j1) this.pieces.delete(k);
      }
    const mid = Math.floor(z / PIECE);
    for (let n = 0; n <= (j1 - j0) * 2 + 2; n++) {
      const j = mid + (n % 2 ? 1 : -1) * Math.ceil(n / 2);
      if (j < j0 || j > j1) continue;
      for (let i = 0; i < 8; i++) {
        if (this.pieces.has(j * 8 + i)) continue;
        if (budget-- > 0) this.pieces.set(j * 8 + i, scatterPiece(this.L, i, j));
        else this.pending++;
      }
    }
    return this.pending === 0;
  }

  /** Refills everything round a bird at (x, y, z). */
  fill(x: number, y: number, z: number): void {
    const R = Config.render;
    const reach = hollowFar() * 0.96;
    paintUniforms.uRise.value.set(reach * 0.84, reach);
    for (const k of this.kinds) k.begin();
    for (const c of this.treeCasters) c.begin(x, z, REFILL);
    for (const [, c] of this.buildCasters) c.begin(x, z, REFILL);
    this.blobs.begin(x, z);
    const near = R.treeDetail * 0.72;
    const mid = R.treeDetail * 2.1 + 90;
    const small = R.smallPropDistance;
    const shaded = y < 190;
    for (const [key, sc] of this.pieces) {
      const j = Math.floor(key / 8);
      const dz = (j + 0.5) * PIECE - z;
      if (Math.abs(dz) > reach + PIECE / 2) continue;
      for (let k = 0; k < 4; k++) {
        const t = sc.trees[k];
        const [T0, T1, T2] = this.trees[k];
        for (let o = 0; o < t.length; o += THING) {
          const tx = nearest(t[o], x);
          const d = far(tx - x, t[o + 1], t[o + 2] - z, y);
          if (d > reach) continue;
          compose(tx, t[o + 1], t[o + 2], t[o + 3], t[o + 4]);
          const hue = t[o + 5];
          if (d < near) {
            T0.add(m, hue);
            if (shaded) {
              this.treeCasters[k].add(tx, t[o + 2], m);
              this.blobs.add(
                tx,
                t[o + 1] + 0.3,
                t[o + 2],
                [4.4, 2.2, 3.2, 3][k] * t[o + 4],
                this.ground,
              );
            }
          } else if (d < mid) T1.add(m, hue);
          else T2.add(m, hue);
        }
      }
      this.put(this.sheep, sc.sheep, x, y, z, small + 160, 1.2);
      this.put(this.stooks, sc.stooks, x, y, z, small + 160, 1.5);
      this.put(this.boats, sc.boats, x, y, z, reach * 0.8, 0);
      this.put(this.clouds, sc.clouds, x, y, z, reach, 0);
    }
    this.villages(x, y, z, reach);
    if (small > 0 && y < 150) this.meadow(x, z);
    for (const k of this.kinds) k.end();
    for (const c of this.treeCasters) c.end();
    for (const [, c] of this.buildCasters) c.end();
    this.blobs.end();
  }

  private put(
    k: Kind,
    t: number[],
    x: number,
    y: number,
    z: number,
    r: number,
    blob: number,
  ): void {
    for (let o = 0; o < t.length; o += THING) {
      const tx = nearest(t[o], x);
      if (far(tx - x, t[o + 1], t[o + 2] - z, y) > r) continue;
      k.add(compose(tx, t[o + 1], t[o + 2], t[o + 3], t[o + 4]), t[o + 5]);
      if (blob) this.blobs.add(tx, t[o + 1], t[o + 2], blob, this.ground);
    }
  }

  private villages(x: number, y: number, z: number, reach: number): void {
    this.near.length = 0;
    this.L.villagesBetween(z - reach, z + reach, this.near);
    const cast = (k: Kind, cx: number, cz: number, hue: number): void => {
      k.add(m, hue);
      for (const [b, c] of this.buildCasters) if (b === k) c.add(cx, cz, m);
    };
    for (const v of this.near) {
      const by = nearest(v.x, x) - v.x;
      if (far(v.x + by - x, v.y, v.z - z, y) > reach) continue;
      for (const h of v.houses) {
        compose(h.x + by, h.y, h.z, h.yaw, h.s);
        cast(this.houses, h.x + by, h.z, h.hue);
        this.blobs.add(h.x + by, h.y, h.z, 6 * h.s, this.ground);
      }
      const hue = (v.n * 0.377) % 1;
      const yaw = (v.n * 1.7) % 6.28;
      compose(v.x + by, v.y, v.z, yaw, 1);
      if (v.heart === 'tower') cast(this.towers, v.x + by, v.z, hue);
      else if (v.heart === 'tree') cast(this.greats, v.x + by, v.z, hue);
      else {
        cast(this.mills, v.x + by, v.z, hue);
        m.multiply(m2.makeTranslation(0, HUB.y, HUB.z));
        this.sails.add(m, hue);
      }
      this.blobs.add(v.x + by, v.y, v.z, v.heart === 'tree' ? 9 : 5.5, this.ground);
      for (const k of v.kites) {
        kiteAt(v, k, p2);
        const gx = k.x + by;
        p2.x += by;
        m.compose(p2, q.setFromAxisAngle(UP, 0.5), s.set(1.25, 1.25, 1.25));
        this.kites.add(m, k.hue);
        p.set(p2.x - gx, p2.y - v.y, p2.z - k.z);
        const len = p.length();
        q.setFromUnitVectors(UP, p.normalize());
        m.compose(p.set(gx, v.y, k.z), q, s.set(1, len, 1));
        this.lines.add(m, k.hue);
      }
    }
    const E = Config.hollow.hoopEvery;
    for (let j = Math.floor((z - reach - 360) / E); j <= Math.ceil((z + reach - 360) / E); j++)
      for (let k = 0; k < 2; k++) {
        const b = this.L.bridge(k, j);
        const bx = nearest(b.x, x);
        if (far(bx - x, 0, b.z - z, y) > reach) continue;
        compose(bx, 0, b.z, b.yaw, 1);
        cast(this.bridges, bx, b.z, 0);
      }
  }

  /** Grass and flowers, close round the bird only. */
  private meadow(x: number, z: number): void {
    const R = 120;
    if (this.tuftCells.size > 900) this.tuftCells.clear();
    for (let j = Math.floor((z - R) / TUFT_CELL); j <= Math.floor((z + R) / TUFT_CELL); j++)
      for (let i = Math.floor((x - R) / TUFT_CELL); i <= Math.floor((x + R) / TUFT_CELL); i++) {
        const n = AROUND / TUFT_CELL;
        const a = ((i % n) + n) % n;
        const k = (j + 0x8000) * n + a;
        let c = this.tuftCells.get(k);
        if (!c) {
          c = [[], []];
          tufts(this.L, a, j, c[0], c[1]);
          this.tuftCells.set(k, c);
        }
        this.put(this.grass, c[0], x, 0, z, R, 0);
        this.put(this.flowers, c[1], x, 0, z, R, 0);
      }
  }

  dispose(): void {
    for (const k of this.kinds) k.dispose();
    for (const c of this.treeCasters) c.dispose();
    for (const [, c] of this.buildCasters) c.dispose();
    this.blobs.dispose();
    for (const x of this.materials) x.dispose();
  }
}

/** m from an eye at height y to a place `dx` round the valley and `dz` along it. */
function far(dx: number, h: number, dz: number, y: number): number {
  const a = dx / RADIUS;
  const r = RADIUS - h;
  const u = r * Math.sin(a);
  const v = RADIUS - r * Math.cos(a) - y;
  return Math.sqrt(u * u + v * v + dz * dz);
}

/** Where a village's kite flies. */
export function kiteAt(
  v: Village,
  k: Village['kites'][number],
  out: { x: number; y: number; z: number },
): void {
  out.x = k.x + k.len * 0.3;
  out.y = v.y + k.len * 0.86;
  out.z = k.z + k.len * 0.42;
}
