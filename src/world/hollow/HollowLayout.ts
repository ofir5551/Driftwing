import { Config } from '../../core/Config';
import { lerp, smoothstep } from '../../core/math';
import { hash2, mulberry32 } from '../noise';
import { AROUND, nearest } from './roll';

/** m, a village's reach from its square (its houses stand within). */
export const VILLAGE_R = 50;
/** Villages a ring: one each quarter of the way round, between the rivers that run along. */
const QUARTER = AROUND / 4;

export interface House {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  /** Size (1: a cottage). */
  readonly s: number;
  /** Which kind of roof and wall. */
  readonly hue: number;
}

export interface Village {
  readonly id: string;
  /** Numbers it is named from. */
  readonly n: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly houses: readonly House[];
  /** What it gathers round: a bell tower where rivers meet, else a mill or a great tree. */
  readonly heart: 'tower' | 'mill' | 'tree';
  /** Kites flown from it: where each is tied, how long its line, which colours. */
  readonly kites: readonly { x: number; z: number; len: number; hue: number }[];
}

const mod = (v: number, n: number): number => ((v % n) + n) % n;
const TAU = Math.PI * 2;

/** Directions for the noise's gradients (a table: a height asks for dozens). */
const DIRS = 1024;
const DIR_X = Float64Array.from({ length: DIRS }, (_, i) => Math.cos((i / DIRS) * TAU));
const DIR_Z = Float64Array.from({ length: DIRS }, (_, i) => Math.sin((i / DIRS) * TAU));

/** What the gradient at a lattice point adds at (dx, dz) from it. */
function grad(a: number, b: number, seed: number, dx: number, dz: number): number {
  const k = (hash2(a * 2 + 1, b * 2, seed) * DIRS) & (DIRS - 1);
  return DIR_X[k] * dx + DIR_Z[k] * dz;
}

/**
 * Noise on a cylinder: gradient noise whose lattice closes on itself once round the valley, so
 * the land has no seam anywhere. `cell` must divide the way round.
 */
export function ringNoise(x: number, z: number, cell: number, seed: number): number {
  const n = Math.round(AROUND / cell);
  const u = x / cell;
  const v = z / cell;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fx = u - i;
  const fz = v - j;
  const a = mod(i, n);
  const b = a + 1 === n ? 0 : a + 1;
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const sz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  return (
    lerp(
      lerp(grad(a, j, seed, fx, fz), grad(b, j, seed, fx - 1, fz), sx),
      lerp(grad(a, j + 1, seed, fx, fz - 1), grad(b, j + 1, seed, fx - 1, fz - 1), sx),
      sz,
    ) * 1.45
  );
}

/**
 * The Hollow's country (pure), on the flat: x round the valley, z along it. Two rivers run its
 * length on opposite sides, and others run right round it, so from any bank there is a river
 * arching overhead. Between them hills, woods and little fields; villages by the water.
 * Nothing is solid: woods and roofs are soft ground to skim.
 */
export class HollowLayout {
  readonly spawn = { x: 0, y: 24, z: 0, yaw: 0 };
  /** Scratch of `bank`: which water was nearest (0, 1 along; 2 round). */
  by = 0;
  private readonly ph: number[];
  private readonly cache = new Map<number, Village | null>();

  constructor(readonly seed: number) {
    const r = mulberry32(seed + 9001);
    this.ph = Array.from({ length: 12 }, () => r() * TAU);
  }

  /** Flat x of the middle of a river along the valley (0: the one under the spawn; 1: over it). */
  longX(k: number, z: number): number {
    const p = this.ph;
    const o = k * 2;
    const m = 50 * Math.sin(z / 215 + p[o]) + 24 * Math.sin(z / 103 + p[o + 1]);
    // (Straight on at the start.)
    return k * (AROUND / 2) + m * (k === 0 ? smoothstep(60, 420, Math.abs(z)) : 1);
  }

  /** z of the middle of the j-th river round the valley, at x. */
  hoopZ(j: number, x: number): number {
    const a = (x / AROUND) * TAU;
    const p = this.ph[4 + (mod(j, 4) | 0)];
    return (
      360 + j * Config.hollow.hoopEvery + 42 * Math.sin(a * 2 + p) + 16 * Math.sin(a * 3 + p * 2.3)
    );
  }

  /** Which river round the valley passes nearest z. */
  hoopNear(z: number): number {
    return Math.round((z - 360) / Config.hollow.hoopEvery);
  }

  /** m from the nearest water's edge (below 0: in the water). */
  bank(x: number, z: number): number {
    let best = Infinity;
    const w = 17 + 6 * ringNoise(x, z, 200, this.seed + 5);
    for (let k = 0; k < 2; k++) {
      const c = this.longX(k, z);
      const s = (this.longX(k, z + 2) - c) / 2;
      const d = Math.abs(nearest(x, c) - c) / Math.sqrt(1 + s * s);
      if (d - w < best) {
        best = d - w;
        this.by = k;
      }
    }
    const j = this.hoopNear(z);
    const c = this.hoopZ(j, x);
    const s = (this.hoopZ(j, x + 2) - c) / 2;
    const d = Math.abs(z - c) / Math.sqrt(1 + s * s) - 11;
    // (Where two rivers meet, their banks are rounded off.)
    const h = Math.max(26 - Math.abs(d - best), 0) / 26;
    if (d < best) this.by = 2;
    return Math.min(d, best) - h * h * 26 * 0.25;
  }

  /** The land before any village levelled its place. */
  private raw(x: number, z: number): number {
    const b = this.bank(x, z);
    if (b < -8) return -3.6;
    const S = this.seed;
    const up = smoothstep(4, 190, b);
    const a = ringNoise(x, z, 400, S + 1);
    const c = ringNoise(x, z, 160, S + 2);
    const d = ringNoise(x, z, 50, S + 3);
    const knoll = Math.max(0, ringNoise(x, z, 200, S + 4) - 0.12);
    const land = 2.6 + up * Math.max(1.5, 15 + a * 17 + c * 12 + knoll * 62) + d * (0.9 + 2.2 * up);
    return lerp(-3.6, Math.max(land, 1.9), smoothstep(-8, 7, b));
  }

  /** Land of height h, `d` m from the square of a village at height y, levelled for it. */
  private levelled(h: number, y: number, d: number): number {
    const k = 1 - smoothstep(VILLAGE_R - 6, VILLAGE_R + 34, d);
    // (Not into the river.)
    return lerp(h, y, k * smoothstep(0, 4, h));
  }

  height(x: number, z: number): number {
    let h = this.raw(x, z);
    const v = this.villageNear(x, z, VILLAGE_R + 34);
    if (v) {
      const d = Math.hypot(nearest(x, v.x) - v.x, z - v.z);
      h = this.levelled(h, v.y, d);
    }
    return h;
  }

  /** 0..1 how thick the woods stand. */
  wood(x: number, z: number): number {
    const n = ringNoise(x, z, 200, this.seed + 11) + 0.5 * ringNoise(x, z, 80, this.seed + 12);
    return smoothstep(0.08, 0.34, n);
  }

  /** 0..1 how much of it is tilled. */
  field(x: number, z: number): number {
    const n = ringNoise(x, z, 200, this.seed + 21);
    return smoothstep(-0.14, 0.06, n) * (1 - this.wood(x, z));
  }

  // --- Villages --------------------------------------------------------------------------------

  /**
   * The village of cell (i, j): i a quarter of the way round, j along. Where the two kinds of
   * river meet there is always one, with a bell tower.
   */
  village(i: number, j: number): Village | null {
    const q = mod(i, 4);
    const key = (j + 0x4000) * 4 + q;
    let v = this.cache.get(key);
    if (v === undefined) {
      v = this.makeVillage(q, j);
      this.cache.set(key, v);
    }
    return v;
  }

  private makeVillage(q: number, j: number): Village | null {
    const S = this.seed;
    const E = Config.hollow.hoopEvery;
    const r = mulberry32((hash2(q * 2 + 1, j * 2 + 7, S + 31) * 2 ** 31) | 0);
    let x = NaN;
    let z = NaN;
    let heart: Village['heart'] = 'tower';
    // Cells come two to each river round: the first holds it.
    const at = mod(j, 2) === 0;
    const jj = Math.floor(j / 2);
    if (q % 2 === 0 && at) {
      const side = r() < 0.5 ? -1 : 1;
      const along = r() < 0.5 ? -1 : 1;
      const k = q / 2;
      z = this.hoopZ(jj, k * (AROUND / 2) + side * 70) + along * 74;
      x = this.longX(k, z) + side * 84;
    } else {
      if (r() < 0.16) return null;
      heart = r() < 0.55 ? 'mill' : 'tree';
      const cz = 360 + jj * E + (at ? 0 : E / 2);
      let best = Infinity;
      for (let t = 0; t < 9; t++) {
        const cx = q * QUARTER + (r() - 0.5) * 240;
        const tz = cz + (r() - 0.5) * 260;
        const b = this.bank(cx, tz);
        if (b < VILLAGE_R + 8) continue;
        let lo = Infinity;
        let hi = -Infinity;
        for (let a = 0; a < 6; a++) {
          const h = this.raw(cx + Math.sin(a) * 42, tz + Math.cos(a) * 42);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
        const score = hi - lo + b * 0.04;
        if (score < best) {
          best = score;
          x = cx;
          z = tz;
        }
      }
      if (!(best < 26)) return null;
    }
    x = mod(x, AROUND);
    const y = Math.max(3.2, this.raw(x, z));
    const houses: House[] = [];
    const big = heart === 'tower';
    // Rings of cottages facing the square.
    for (const [n, R] of [
      [big ? 9 : 7, 23],
      [big ? 14 : 8, 39],
    ] as const) {
      const turn = r() * TAU;
      for (let k = 0; k < n; k++) {
        if (r() < (R > 30 ? 0.3 : 0.12)) continue;
        const a = turn + ((k + (r() - 0.5) * 0.4) / n) * TAU;
        const d = R + (r() - 0.5) * 5;
        const hx = x + Math.sin(a) * d;
        const hz = z + Math.cos(a) * d;
        if (this.bank(hx, hz) < 9) continue;
        houses.push({
          x: hx,
          y: this.levelled(this.raw(hx, hz), y, d),
          z: hz,
          yaw: a + Math.PI + (r() - 0.5) * 0.35,
          s: 0.85 + r() * 0.4,
          hue: r(),
        });
      }
    }
    const kites = Array.from({ length: 1 + Math.floor(r() * 3) }, () => ({
      x: x + (r() - 0.5) * 60,
      z: z + (r() - 0.5) * 60,
      len: 62 + r() * 52,
      hue: r(),
    }));
    return { id: `v${q}.${j}`, n: q * 131 + j * 17, x, y, z, houses, heart, kites };
  }

  /** j of the village cells about z. */
  cellZ(z: number): number {
    return Math.round(((z - 360) / Config.hollow.hoopEvery) * 2);
  }

  /** The nearest village whose square is within r of x,z (or null). */
  villageNear(x: number, z: number, r: number): Village | null {
    const j0 = this.cellZ(z);
    const i0 = Math.round(x / QUARTER);
    let best: Village | null = null;
    let bd = r;
    for (let j = j0 - 1; j <= j0 + 1; j++)
      for (let i = i0 - 1; i <= i0 + 1; i++) {
        const v = this.village(i, j);
        if (!v) continue;
        const d = Math.hypot(nearest(x, v.x) - v.x, z - v.z);
        if (d < bd) {
          bd = d;
          best = v;
        }
      }
    return best;
  }

  /** The stone bridge over the k-th long river, a little beyond the j-th round one. */
  bridge(k: number, j: number): { x: number; z: number; yaw: number } {
    const z = this.hoopZ(j, k * (AROUND / 2)) + (k ? -120 : 130);
    const x = this.longX(k, z);
    return { x, z, yaw: Math.atan2(this.longX(k, z + 2) - x, 2) };
  }

  /** Every village between two z, whichever side of the valley. */
  villagesBetween(z0: number, z1: number, out: Village[]): void {
    for (let j = this.cellZ(z0) - 1; j <= this.cellZ(z1) + 1; j++)
      for (let q = 0; q < 4; q++) {
        const v = this.village(q, j);
        if (v && v.z >= z0 && v.z <= z1) out.push(v);
      }
  }

  /** Soft ground: the land and what grows and stands on it. */
  flightGround(x: number, z: number): number {
    const h = this.height(x, z);
    if (h < 0.5) {
      // (Over the bridges.)
      for (let k = 0; k < 2; k++) {
        const b = this.bridge(
          k,
          Math.round((z + (k ? 120 : -130) - 360) / Config.hollow.hoopEvery),
        );
        const d = Math.abs(z - b.z);
        if (d < 24 && Math.abs(nearest(x, b.x) - b.x) < 40) return 8 * (1 - smoothstep(7, 24, d));
      }
      return h;
    }
    let lift = 8 * smoothstep(0.35, 0.8, this.wood(x, z)) * smoothstep(0, 24, this.bank(x, z));
    const v = this.villageNear(x, z, VILLAGE_R + 14);
    if (v) {
      const d = Math.hypot(nearest(x, v.x) - v.x, z - v.z);
      lift = Math.max(lift, 9 * (1 - smoothstep(VILLAGE_R - 6, VILLAGE_R + 14, d)));
      lift = Math.max(lift, 24 * (1 - smoothstep(6, 26, d)));
    }
    return h + lift;
  }

  // --- Pearls ----------------------------------------------------------------------------------

  /** z of the k-th pearl on the axis. */
  pearlZ(k: number): number {
    return Config.hollow.pearlFirst + k * Config.hollow.pearlEvery;
  }

  pearlNear(z: number): number {
    return Math.round((z - Config.hollow.pearlFirst) / Config.hollow.pearlEvery);
  }
}
