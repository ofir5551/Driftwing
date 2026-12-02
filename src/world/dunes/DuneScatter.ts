import { Config } from '../../core/Config';
import { hash2 } from '../noise';
import type { DuneLayout, Oasis, Ruin } from './DuneLayout';

/** Prop kinds (index into DuneDecor's meshes). */
export const P = {
  Tussock: 0,
  Rock: 1,
  House: 2,
  Tower: 3,
  Tent: 4,
  Well: 5,
  Fence: 6,
  Column: 7,
  Stump: 8,
  Gate: 9,
  Wall: 10,
  Drum: 11,
  Hearth: 12,
  Fox: 13,
} as const;
export const KINDS = 14;
/** A prop record: kind, x, y, z, yaw, scale, height scale, tint 0..1. */
export const PROP_STRIDE = 8;
/** A glow record (a window, a fire): x, y, z, yaw, size. */
export const GLOW_STRIDE = 5;
/** Tree types for `Trees`: date palm, acacia. */
export const T = { Palm: 0, Acacia: 1 } as const;

export interface DuneChunk {
  ox: number;
  oz: number;
  /** Palms and acacias, as `Trees` records (type, x, y, z, scale, yaw, tint). */
  trees: number[];
  /** Big things drawn out to the prop distance: the oases' buildings, the ruins, rocks. */
  props: number[];
  /** Small things (tussocks), scattered lazily within smallPropDistance. */
  small: number[] | null;
  /** Windows (lit after dark). */
  panes: number[];
  /** Fires (lit after dark, a glow by day too). */
  flames: number[];
}

/** An oasis' campfire: before the tents, across the pool from the village (pure). */
export function campfire(o: Oasis): { x: number; z: number } {
  const a = o.yaw + Math.PI;
  const d = o.grove * 0.93;
  return { x: o.x + Math.sin(a) * d, z: o.z + Math.cos(a) * d };
}

export class DuneScatter {
  constructor(private readonly L: DuneLayout) {}

  chunk(ox: number, oz: number, size: number): DuneChunk {
    const c: DuneChunk = { ox, oz, trees: [], props: [], small: null, panes: [], flames: [] };
    const L = this.L;
    const cx = ox + size / 2;
    const cz = oz + size / 2;
    for (const o of L.oasesNear(cx, cz, size * 0.75)) this.oasis(c, o, size);
    for (const r of L.ruinsNear(cx, cz, size * 0.75)) this.ruin(c, r, size);
    this.open(c, size);
    return c;
  }

  private inChunk(c: DuneChunk, size: number, x: number, z: number): boolean {
    return x >= c.ox && x < c.ox + size && z >= c.oz && z < c.oz + size;
  }

  /** An oasis: palms round the pool, the village, its tents and fires, the well, gardens. */
  private oasis(c: DuneChunk, o: Oasis, size: number): void {
    const L = this.L;
    const seed = Math.round(o.x) * 7 + Math.round(o.z);
    // Palms on a jittered grid over the grove.
    const cell = 6.2 / Math.sqrt(Math.max(Config.dunes.palms, 0.05));
    const n = Math.ceil(size / cell);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(c.ox / cell) + i;
        const gz = Math.floor(c.oz / cell) + j;
        const x = (gx + 0.15 + hash2(gx, gz, 211) * 0.7) * cell;
        const z = (gz + 0.15 + hash2(gx, gz, 212) * 0.7) * cell;
        if (!this.inChunk(c, size, x, z)) continue;
        const d = L.palms(x, z);
        if (d <= 0 || hash2(gx, gz, 213) > d * 0.85) continue;
        const s = 0.7 + hash2(gx, gz, 214) * 0.55;
        c.trees.push(
          T.Palm,
          x,
          L.height(x, z) - 0.1,
          z,
          s,
          hash2(gx, gz, 215) * 6.28,
          hash2(gx, gz, 216),
        );
      }
    // The village: rows of houses along arcs beside the pool, facing it.
    for (let row = 0; row < 4; row++) {
      const r = o.r * 1.45 + 6 + row * 10;
      const span = 0.55 - row * 0.05;
      const step = 9 / r;
      for (let a = -span; a <= span + 1e-6; a += step) {
        const k = row * 31 + Math.round(a * 100);
        if (hash2(seed, k, 221) < 0.18) continue;
        const th = o.yaw + a + (hash2(seed, k, 222) - 0.5) * 0.04;
        const rr = r + (hash2(seed, k, 223) - 0.5) * 2;
        const x = o.x + Math.sin(th) * rr;
        const z = o.z + Math.cos(th) * rr;
        if (o.home && Math.hypot(x - L.tower().x, z - L.tower().z) < 9) continue;
        if (!this.inChunk(c, size, x, z)) continue;
        const yaw = th + Math.PI;
        const s = 0.75 + hash2(seed, k, 224) * 0.35;
        const sy = 0.8 + hash2(seed, k, 225) * 0.45;
        const y = L.height(x, z) - 0.2;
        this.prop(c.props, P.House, x, y, z, yaw, s, sy, hash2(seed, k, 226));
        // A lit window or two on the face toward the pool.
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);
        for (const side of [-1.5, 1.6]) {
          if (hash2(seed, k + Math.round(side * 10), 227) < 0.35) continue;
          c.panes.push(
            x + (rx * side + fx * 3.05) * s,
            y + 2.9 * s * sy,
            z + (rz * side + fz * 3.05) * s,
            yaw,
            0.8 * s,
          );
        }
      }
    }
    if (o.home) {
      const t = L.tower();
      if (this.inChunk(c, size, t.x, t.z)) {
        const y = L.height(t.x, t.z) - 0.3;
        const yaw = Math.atan2(o.x - t.x, o.z - t.z);
        this.prop(c.props, P.Tower, t.x, y, t.z, yaw, 1, 1, 0.5);
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        for (const [h, w] of [
          [7.5, 3.25],
          [12.5, 2.95],
        ] as const)
          c.panes.push(t.x + fx * w, y + h, t.z + fz * w, yaw, 0.85);
      }
    }
    // The well on the pool's bank, by the village.
    const wa = o.yaw + 0.75;
    const wx = o.x + Math.sin(wa) * o.r * 1.5;
    const wz = o.z + Math.cos(wa) * o.r * 1.5;
    if (this.inChunk(c, size, wx, wz))
      this.prop(c.props, P.Well, wx, L.height(wx, wz), wz, wa, 1, 1, 0.5);
    // Tents and their fires at the grove's edge, across the pool from the village.
    const tents = o.home ? 3 : 1 + Math.floor(hash2(seed, 1, 231) * 3);
    for (let k = 0; k < tents; k++) {
      const a = o.yaw + Math.PI + (k - (tents - 1) / 2) * 0.32;
      const d = o.grove * 1.02;
      const x = o.x + Math.sin(a) * d;
      const z = o.z + Math.cos(a) * d;
      if (this.inChunk(c, size, x, z))
        this.prop(
          c.props,
          P.Tent,
          x,
          L.height(x, z) - 0.05,
          z,
          a + Math.PI,
          1,
          1,
          hash2(seed, k, 232),
        );
    }
    const f = campfire(o);
    if (this.inChunk(c, size, f.x, f.z)) {
      const y = L.height(f.x, f.z);
      this.prop(c.props, P.Hearth, f.x, y, f.z, 0, 1, 1, 0.5);
      c.flames.push(f.x, y + 0.1, f.z, 0, 1.6);
    }
    // Garden plots fenced with palm fronds, out among the palms.
    for (let k = 0; k < 6; k++) {
      const a = o.yaw + 1.3 + k * 0.62 + hash2(seed, k, 241) * 0.3;
      const d = o.r * 1.9 + hash2(seed, k, 242) * (o.grove * 0.6 - o.r);
      const x = o.x + Math.sin(a) * d;
      const z = o.z + Math.cos(a) * d;
      if (!this.inChunk(c, size, x, z) || L.inVillage(o, x, z)) continue;
      this.prop(c.props, P.Fence, x, L.height(x, z), z, a + Math.PI / 2, 1, 1, hash2(seed, k, 243));
    }
  }

  /** A buried city: the gate, a colonnade of standing columns and stumps, walls and drums. */
  private ruin(c: DuneChunk, R: Ruin, size: number): void {
    const L = this.L;
    const seed = Math.round(R.x) * 13 + Math.round(R.z);
    const fx = Math.sin(R.yaw);
    const fz = Math.cos(R.yaw);
    const rx = Math.cos(R.yaw);
    const rz = -Math.sin(R.yaw);
    const at = (a: number, b: number): [number, number] => [
      R.x + fx * a + rx * b,
      R.z + fz * a + rz * b,
    ];
    // The gate at the front of the site, facing out along its axis.
    const [gx, gz] = at(R.hl - 2, 0);
    if (this.inChunk(c, size, gx, gz))
      this.prop(c.props, P.Gate, gx, L.height(gx, gz) - 2, gz, R.yaw, 1.35, 1, 0.5);
    // Four rows of columns running back from the gate: a hall's colonnade.
    let k = 0;
    for (let a = R.hl - 13; a > -R.hl + 2; a -= 7)
      for (const side of [-1.1, -0.45, 0.45, 1.1]) {
        k++;
        const h = hash2(seed, k, 251);
        if (h < 0.12) continue;
        const [x, z] = at(a, side * R.hd * 0.62);
        if (!this.inChunk(c, size, x, z)) continue;
        // Half drowned: each sunk to its own depth.
        const y = L.height(x, z) - hash2(seed, k, 252) * 2.6;
        if (h < 0.55) this.prop(c.props, P.Column, x, y, z, hash2(seed, k, 253) * 6.28, 1.35, 1, h);
        else
          this.prop(
            c.props,
            P.Stump,
            x,
            y,
            z,
            hash2(seed, k, 253) * 6.28,
            1.35,
            1 + hash2(seed, k, 254) * 5,
            h,
          );
      }
    // Walls round the site's back and sides, broken into stretches.
    for (let m = 0; m < 14; m++) {
      if (hash2(seed, m, 261) < 0.45) continue;
      const u = m / 14;
      let a: number;
      let b: number;
      let yaw: number;
      if (u < 0.3) {
        a = -R.hl;
        b = (u / 0.3 - 0.5) * 2 * R.hd;
        yaw = R.yaw + Math.PI / 2;
      } else {
        const v = (u - 0.3) / 0.7;
        a = R.hl - 8 - v * (R.hl * 2 - 8);
        b = (m % 2 ? 1 : -1) * R.hd;
        yaw = R.yaw;
      }
      const [x, z] = at(a, b);
      if (this.inChunk(c, size, x, z))
        this.prop(
          c.props,
          P.Wall,
          x,
          L.height(x, z) - 0.8,
          z,
          yaw + (hash2(seed, m, 262) - 0.5) * 0.2,
          1,
          0.7 + hash2(seed, m, 263) * 0.6,
          0.5,
        );
    }
    for (let m = 0; m < 9; m++) {
      const [x, z] = at(
        (hash2(seed, m, 271) - 0.5) * R.hl * 1.8,
        (hash2(seed, m, 272) - 0.5) * R.hd * 2,
      );
      if (this.inChunk(c, size, x, z))
        this.prop(
          c.props,
          P.Drum,
          x,
          L.height(x, z) - 0.25,
          z,
          hash2(seed, m, 273) * 6.28,
          1,
          1,
          0.5,
        );
    }
  }

  /** Out on the open sand: acacias and dark rocks on the corridors' floors. */
  private open(c: DuneChunk, size: number): void {
    const L = this.L;
    const cell = 34;
    const n = Math.ceil(size / cell);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(c.ox / cell) + i;
        const gz = Math.floor(c.oz / cell) + j;
        const x = (gx + hash2(gx, gz, 281)) * cell;
        const z = (gz + hash2(gx, gz, 282)) * cell;
        if (!this.inChunk(c, size, x, z)) continue;
        const h = hash2(gx, gz, 283);
        if (h > 0.16) continue;
        const y = L.height(x, z);
        if (L.hDune > 2.2 || L.oasisAt(x, z)) continue;
        if (h < 0.07)
          c.trees.push(
            T.Acacia,
            x,
            y - 0.1,
            z,
            0.75 + hash2(gx, gz, 284) * 0.5,
            hash2(gx, gz, 285) * 6.28,
            hash2(gx, gz, 286),
          );
        else
          this.prop(
            c.props,
            P.Rock,
            x,
            y - 0.2,
            z,
            hash2(gx, gz, 287) * 6.28,
            0.6 + hash2(gx, gz, 288) * 1.6,
            1,
            hash2(gx, gz, 289),
          );
      }
  }

  /** Small things, the first time their chunk comes within reach: dry grass on the floors. */
  props(c: DuneChunk, size: number): void {
    const L = this.L;
    const list: number[] = [];
    const cell = 7;
    const n = size / cell;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(c.ox / cell) + i;
        const gz = Math.floor(c.oz / cell) + j;
        if (hash2(gx, gz, 291) > 0.14) continue;
        const x = (gx + hash2(gx, gz, 292)) * cell;
        const z = (gz + hash2(gx, gz, 293)) * cell;
        const y = L.height(x, z);
        if (L.hDune > 4) continue;
        const o = L.oasisAt(x, z);
        if (o && L.oE * o.grove < o.r * 1.6) continue;
        this.prop(
          list,
          P.Tussock,
          x,
          y - 0.05,
          z,
          hash2(gx, gz, 294) * 6.28,
          0.7 + hash2(gx, gz, 295) * 0.7,
          1,
          hash2(gx, gz, 296),
        );
      }
    // Fennec foxes by the tents of each oasis, sitting up with their great ears, watching.
    for (const o of L.oasesNear(c.ox + size / 2, c.oz + size / 2, size * 0.75)) {
      const seed = Math.round(o.x) * 5 + Math.round(o.z);
      const n = 2 + Math.floor(hash2(seed, 3, 301) * 3);
      for (let k = 0; k < n; k++) {
        const a = o.yaw + Math.PI + (hash2(seed, k, 302) - 0.5) * 1.6;
        const d = o.grove * (1.05 + hash2(seed, k, 303) * 0.25);
        const x = o.x + Math.sin(a) * d;
        const z = o.z + Math.cos(a) * d;
        if (x < c.ox || x >= c.ox + size || z < c.oz || z >= c.oz + size) continue;
        // Facing the pool, or off to one side.
        const yaw = a + Math.PI + (hash2(seed, k, 304) - 0.5) * 2;
        this.prop(list, P.Fox, x, L.height(x, z), z, yaw, 0.9 + hash2(seed, k, 305) * 0.25, 1, 0.5);
      }
    }
    c.small = list;
  }

  private prop(
    out: number[],
    kind: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    s: number,
    sy: number,
    tint: number,
  ): void {
    out.push(kind, x, y, z, yaw, s, sy, tint);
  }
}
