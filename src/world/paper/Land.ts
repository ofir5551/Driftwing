import * as THREE from 'three';
import { Config } from '../../core/Config';
import { paperMaterial } from './paint';
import type { PaperLayout } from './PaperLayout';
import { scatterPiece, type PieceScatter } from './PaperScatter';
import { LandRoles } from './roles';

/** A streamed piece of the folded sheet and what stands on it. */
export interface Piece {
  readonly i: number;
  readonly j: number;
  /** m to its middle from the bird, as of the last plan. */
  d: number;
  mesh: THREE.Mesh | null;
  scatter: PieceScatter | null;
}

const key = (i: number, j: number): number => (i + 0x8000) * 0x10000 + (j + 0x8000);

/**
 * The land, streamed in square pieces of the folded lattice round the bird. It is so coarse
 * (two facets a fold) that no far version is needed: the horizon keeps the very folds it will
 * have up close. Every facet is its own flat triangle, with the metres to each of its three
 * folds for the shader to crease.
 */
export class Land {
  readonly group = new THREE.Group();
  readonly pieces: Piece[] = [];
  /** Counts up whenever a piece comes or goes (the scenery refills on it). */
  version = 0;
  private readonly live = new Map<number, Piece>();
  private readonly pool: THREE.Mesh[] = [];
  private readonly queue: Piece[] = [];
  private readonly material = paperMaterial({ land: true });
  private readonly roles: LandRoles;
  private lastI = NaN;
  private lastJ = NaN;
  private lastDraw = 0;

  constructor(private readonly L: PaperLayout) {
    this.roles = new LandRoles(L);
  }

  private get size(): number {
    return Config.paper.fold * Config.paper.chunk;
  }

  update(x: number, z: number, all = false): void {
    const S = this.size;
    const i = Math.floor(x / S);
    const j = Math.floor(z / S);
    if (i !== this.lastI || j !== this.lastJ || Config.render.drawDistance !== this.lastDraw) {
      this.lastI = i;
      this.lastJ = j;
      this.lastDraw = Config.render.drawDistance;
      this.plan(x, z);
    }
    const t0 = performance.now();
    while (this.queue.length > 0) {
      this.make(this.queue.pop()!);
      if (!all && performance.now() - t0 > Config.world.buildBudgetMs) break;
    }
  }

  private plan(x: number, z: number): void {
    const S = this.size;
    // A piece's own half diagonal further, so no edge shows inside the haze.
    const R = Config.render.drawDistance + S * 0.75;
    const n = Math.ceil(R / S);
    this.queue.length = 0;
    const wanted = new Set<number>();
    for (let b = this.lastJ - n; b <= this.lastJ + n; b++)
      for (let a = this.lastI - n; a <= this.lastI + n; a++) {
        const d = Math.hypot((a + 0.5) * S - x, (b + 0.5) * S - z);
        if (d > R) continue;
        const k = key(a, b);
        wanted.add(k);
        let p = this.live.get(k);
        if (!p) {
          p = { i: a, j: b, d, mesh: null, scatter: null };
          this.live.set(k, p);
        }
        p.d = d;
        if (!p.mesh) this.queue.push(p);
      }
    this.queue.sort((p, q) => q.d - p.d);
    for (const [k, p] of this.live)
      if (!wanted.has(k)) {
        this.live.delete(k);
        if (p.mesh) {
          this.group.remove(p.mesh);
          this.pool.push(p.mesh);
        }
      }
    this.list();
  }

  private list(): void {
    this.pieces.length = 0;
    for (const p of this.live.values()) if (p.mesh) this.pieces.push(p);
    this.version++;
  }

  private make(p: Piece): void {
    const n = Config.paper.chunk;
    const mesh = this.pool.pop() ?? this.blank(n);
    const g = mesh.geometry;
    const pos = g.getAttribute('position').array as Float32Array;
    const col = g.getAttribute('color').array as Float32Array;
    const fold = g.getAttribute('aFold').array as Float32Array;
    const L = this.L;
    const R = this.roles;
    const t = L.tri;
    const S = this.size;
    const ox = p.i * S;
    const oz = p.j * S;
    let o = 0;
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++)
        for (let k = 0; k < 2; k++) {
          const ci = p.i * n + a;
          const cj = p.j * n + b;
          L.facet(ci, cj, k);
          // Plan area doubled, its length over each side: the height to that side.
          const ax = t[3] - t[0];
          const ay = t[4] - t[1];
          const az = t[5] - t[2];
          const bx = t[6] - t[0];
          const by = t[7] - t[1];
          const bz = t[8] - t[2];
          const nx = ay * bz - az * by;
          const ny = az * bx - ax * bz;
          const nz = ax * by - ay * bx;
          const area = Math.hypot(nx, ny, nz);
          const up = Math.abs(ny) / area;
          const y = (t[1] + t[4] + t[7]) / 3;
          R.read(ci, cj, k, up, y);
          for (let c = 0; c < 3; c++) {
            pos[o] = t[c * 3] - ox;
            pos[o + 1] = t[c * 3 + 1];
            pos[o + 2] = t[c * 3 + 2] - oz;
            col[o] = R.bright;
            col[o + 1] = R.hue;
            col[o + 2] = R.white;
            const d = (c + 1) % 3;
            const e = (c + 2) % 3;
            const side = Math.hypot(
              t[d * 3] - t[e * 3],
              t[d * 3 + 1] - t[e * 3 + 1],
              t[d * 3 + 2] - t[e * 3 + 2],
            );
            fold[o] = fold[o + 1] = fold[o + 2] = 0;
            fold[o + c] = area / side;
            o += 3;
          }
        }
    for (const name of ['position', 'color', 'aFold']) g.getAttribute(name).needsUpdate = true;
    g.computeBoundingSphere();
    mesh.position.set(ox, 0, oz);
    mesh.updateMatrix();
    p.mesh = mesh;
    p.scatter ??= scatterPiece(L, ox, oz, S);
    this.group.add(mesh);
    this.list();
  }

  private blank(n: number): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    for (const name of ['position', 'color', 'aFold'])
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * n * 2 * 9), 3));
    // Flat shading works the normals out; the shadow lookup only wants one to lean on.
    const up = new Float32Array(n * n * 2 * 9);
    for (let k = 1; k < up.length; k += 3) up[k] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(up, 3));
    const m = new THREE.Mesh(g, this.material);
    m.matrixAutoUpdate = false;
    m.name = 'paper-land';
    return m;
  }

  get pending(): number {
    return this.queue.length;
  }

  dispose(): void {
    for (const p of this.live.values()) p.mesh?.geometry.dispose();
    for (const m of this.pool) m.geometry.dispose();
    this.material.dispose();
  }
}
