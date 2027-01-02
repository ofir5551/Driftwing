import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import { type HollowLayout, VILLAGE_R } from './HollowLayout';
import { PIECE } from './HollowScatter';
import { hollowFar, landMaterial } from './paint';
import { nearest, RADIUS } from './roll';
import { riverMaterial } from './River';

/** Squares along a piece's side, in its finest drawing. */
const N = 40;
const CELL = PIECE / N;
/** How coarse each drawing is, and the distance (m) from the eye it is used to. */
const STEPS = [1, 2, 4] as const;
const USED_TO = [250, 760, Infinity] as const;
/** m the edges hang down, so no gap shows between a fine piece and a coarse one. */
const SKIRT = 5;

/** The land's squares at each coarseness, and its hems: the same for every piece. */
function indices(): THREE.BufferAttribute[] {
  const top = V * V;
  return STEPS.map((s) => {
    const ix: number[] = [];
    for (let j = 0; j < N; j += s)
      for (let i = 0; i < N; i += s) {
        const a = j * V + i;
        const b = a + s;
        const c = a + s * V;
        const d = c + s;
        // (The diagonal turns about from square to square, so slopes don't comb one way.)
        if (((i + j) / s) % 2) ix.push(a, c, b, b, c, d);
        else ix.push(a, c, d, a, d, b);
      }
    const hem = (at: (k: number) => number, side: number, flip: boolean): void => {
      for (let k = 0; k < N; k += s) {
        const a = at(k);
        const b = at(k + s);
        const c = top + side * V + k;
        const d = c + s;
        if (flip) ix.push(a, b, c, b, d, c);
        else ix.push(a, c, b, b, c, d);
      }
    };
    hem((k) => k, 0, true);
    hem((k) => N * V + k, 1, false);
    hem((k) => k * V, 2, false);
    hem((k) => k * V + N, 3, true);
    return new THREE.BufferAttribute(new Uint16Array(ix), 1);
  });
}

const V = N + 1;
const W = V + 2;
/** Rows of work in a piece: its heights, its paint, and the last of it. */
const ROWS = W + V + 1;

/** One piece of land, worked out a row at a time so that no frame waits for the whole of it. */
class Piece {
  land: THREE.Mesh | null = null;
  water: THREE.Mesh | null = null;
  lod = -1;
  private row = 0;
  // One row more on every side, for the slopes at the edge.
  private h = new Float32Array(W * W);
  private pos = new Float32Array((V * V + V * 4) * 3);
  private nor = new Float32Array((V * V + V * 4) * 3);
  private own = new Float32Array((V * V + V * 4) * 4);

  constructor(
    private readonly L: HollowLayout,
    readonly i: number,
    readonly j: number,
    private readonly index: readonly THREE.BufferAttribute[],
    private readonly landMat: THREE.Material,
    private readonly waterMat: THREE.Material,
  ) {}

  /** Another row of it; true once it stands. */
  work(): boolean {
    const n = this.row++;
    if (n < W) this.heights(n);
    else if (n < W + V) this.paint(n - W);
    else if (n === ROWS - 1) this.finish();
    return this.row >= ROWS;
  }

  private heights(b: number): void {
    const ox = this.i * PIECE;
    const z = this.j * PIECE + (b - 1) * CELL;
    for (let a = 0; a < W; a++) this.h[b * W + a] = this.L.height(ox + (a - 1) * CELL, z);
  }

  private paint(b: number): void {
    const { L, h, pos, nor, own } = this;
    const z = this.j * PIECE + b * CELL;
    for (let a = 0; a < V; a++) {
      const k = b * V + a;
      const w = (b + 1) * W + a + 1;
      const x = this.i * PIECE + a * CELL;
      pos.set([a * CELL, h[w], b * CELL], k * 3);
      const gx = (h[w + 1] - h[w - 1]) / (2 * CELL);
      const gz = (h[w + W] - h[w - W]) / (2 * CELL);
      const l = Math.hypot(gx, 1, gz);
      nor.set([-gx / l, 1 / l, -gz / l], k * 3);
      const v = L.villageNear(x, z, VILLAGE_R + 20);
      const d = v ? Math.hypot(nearest(x, v.x) - v.x, z - v.z) : Infinity;
      own.set(
        [
          L.bank(x, z),
          L.wood(x, z),
          L.field(x, z) * smoothstep(40, 62, d),
          1 - smoothstep(20, VILLAGE_R + 8, d),
        ],
        k * 4,
      );
    }
  }

  private finish(): void {
    const { pos, nor, own } = this;
    for (let side = 0; side < 4; side++)
      for (let k = 0; k < V; k++) {
        const from = [k, N * V + k, k * V, k * V + N][side];
        const to = V * V + side * V + k;
        for (let c = 0; c < 3; c++) {
          pos[to * 3 + c] = pos[from * 3 + c] - (c === 1 ? SKIRT : 0);
          nor[to * 3 + c] = nor[from * 3 + c];
        }
        for (let c = 0; c < 4; c++) own[to * 4 + c] = own[from * 4 + c];
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aLand', new THREE.BufferAttribute(own, 4));
    this.land = new THREE.Mesh(g, this.landMat);
    this.land.frustumCulled = false;
    this.land.name = 'hollow-land';
    this.water = this.makeWater(pos, own, this.waterMat);
  }

  /** The river over this piece: squares of 10 m wherever the bed is under water. */
  private makeWater(pos: Float32Array, own: Float32Array, mat: THREE.Material): THREE.Mesh | null {
    const ix: number[] = [];
    const s = 2;
    for (let b = 0; b < N; b += s)
      for (let a = 0; a < N; a += s) {
        let low = Infinity;
        for (let q = 0; q <= s; q++)
          for (let p = 0; p <= s; p++) low = Math.min(low, pos[((b + q) * V + a + p) * 3 + 1]);
        if (low > 0.3) continue;
        const k = b * V + a;
        ix.push(k, k + s * V, k + s, k + s, k + s * V, k + s * V + s);
      }
    if (!ix.length) return null;
    const used = new Map<number, number>();
    const P: number[] = [];
    const B: number[] = [];
    const index = ix.map((k) => {
      let n = used.get(k);
      if (n === undefined) {
        used.set(k, (n = used.size));
        P.push(pos[k * 3], 0, pos[k * 3 + 2]);
        B.push(own[k * 4]);
      }
      return n;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aBank', new THREE.Float32BufferAttribute(B, 1));
    g.setIndex(index);
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    m.renderOrder = 1;
    m.name = 'hollow-river';
    return m;
  }

  /** In the copy of the land nearest the bird, where its shadows fall. */
  place(x: number): void {
    if (!this.land) return;
    const cx = nearest((this.i + 0.5) * PIECE, x) - PIECE / 2;
    this.land.position.set(cx, 0, this.j * PIECE);
    this.water?.position.copy(this.land.position);
  }

  /** m from the eye at (x, y, z), as the valley is rolled. */
  dist(x: number, y: number, z: number): number {
    const a = (nearest((this.i + 0.5) * PIECE, x) - x) / RADIUS;
    return Math.hypot(
      RADIUS * Math.sin(a),
      RADIUS * (1 - Math.cos(a)) - y,
      (this.j + 0.5) * PIECE - z,
    );
  }

  detail(d: number): void {
    let k = 0;
    while (d > USED_TO[k]) k++;
    if (k === this.lod || !this.land) return;
    this.lod = k;
    this.land.geometry.setIndex(this.index[k]);
  }

  dispose(): void {
    this.land?.geometry.dispose();
    this.water?.geometry.dispose();
  }
}

/** The ground and the rivers, streamed a ring at a time along the valley. */
export class Land {
  readonly group = new THREE.Group();
  private readonly pieces = new Map<number, Piece>();
  private readonly index = indices();
  private readonly mat = landMaterial();
  private readonly river = riverMaterial();
  /** The piece being worked on. */
  private making: Piece | null = null;
  pending = 0;

  constructor(private readonly L: HollowLayout) {
    this.group.matrixAutoUpdate = false;
  }

  get count(): number {
    return this.pieces.size;
  }

  /**
   * Works on missing pieces, the nearest first, for about `ms` (Infinity: until none is
   * missing), and drops those left behind.
   */
  update(z: number, yaw: number, ms: number): void {
    const R = hollowFar();
    const j0 = Math.floor((z - R) / PIECE);
    const j1 = Math.floor((z + R) / PIECE);
    for (const [k, p] of this.pieces)
      if (p.j < j0 - 1 || p.j > j1 + 1) {
        if (p.land) this.group.remove(p.land);
        if (p.water) this.group.remove(p.water);
        p.dispose();
        this.pieces.delete(k);
      }
    this.pending = (j1 - j0 + 1) * 8;
    for (const p of this.pieces.values()) if (p.j >= j0 && p.j <= j1) this.pending--;
    if (!this.pending) return;
    const end = performance.now() + ms;
    while (this.pending > 0) {
      const p = (this.making ??= this.next(z, yaw, j0, j1));
      if (!p) return;
      while (!p.work()) if (performance.now() > end) return;
      this.making = null;
      if (p.j < j0 - 1 || p.j > j1 + 1) {
        p.dispose();
        continue;
      }
      this.pieces.set(p.j * 8 + p.i, p);
      if (p.land) this.group.add(p.land);
      if (p.water) this.group.add(p.water);
      if (p.j >= j0 && p.j <= j1) this.pending--;
    }
  }

  /** The piece most wanted: row by row outward from the bird, the way it flies first. */
  private next(z: number, yaw: number, j0: number, j1: number): Piece | null {
    const way = Math.cos(yaw) < 0 ? -1 : 1;
    const mid = Math.floor(z / PIECE);
    for (let n = 0; n <= (j1 - j0) * 2 + 2; n++) {
      const j = mid + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * way;
      if (j < j0 || j > j1) continue;
      for (let i = 0; i < 8; i++)
        if (!this.pieces.has(j * 8 + i))
          return new Piece(this.L, i, j, this.index, this.mat, this.river);
    }
    return null;
  }

  /** Each piece where the bird sees it from, as finely as its distance asks. */
  look(x: number, y: number, z: number, yaw: number): void {
    const way = Math.cos(yaw);
    for (const p of this.pieces.values()) {
      p.place(x);
      const d = p.dist(x, y, z);
      p.detail(d);
      // Well behind the bird nothing is seen of it.
      const behind = ((p.j + 0.5) * PIECE - z) * way < -(PIECE * 1.6) && Math.abs(way) > 0.75;
      if (p.land) p.land.visible = !behind;
      if (p.water) p.water.visible = !behind;
    }
  }

  dispose(): void {
    for (const p of this.pieces.values()) p.dispose();
    this.pieces.clear();
    this.mat.dispose();
    this.river.dispose();
  }
}
