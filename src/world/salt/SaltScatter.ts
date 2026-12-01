import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { createNoise2D, hash2, type Noise2D } from '../noise';
import type { Island, Lagoon, SaltLayout, Works } from './SaltLayout';
import { LODGE_WINDOWS } from './shapes';

/** Prop kinds (index into SaltDecor's meshes). */
export const P = {
  Boulder: 0,
  Tussock: 1,
  Mound: 2,
  Flamingo: 3,
  Feeding: 4,
  Pole: 5,
  Jeep: 6,
  Lodge: 7,
  Loco: 8,
  Wagon: 9,
  Rail: 10,
  Lamp: 11,
} as const;
export const KINDS = 12;
/** A prop record: kind, x, y, z, yaw, scale, roll (a tilted wreck), tint 0..1. */
export const PROP_STRIDE = 8;
/** A flag record: x, y, z, yaw, colour index. */
export const FLAG_STRIDE = 5;
/** A glow record (a lit window or lamp globe): x, y, z, yaw, size. */
export const GLOW_STRIDE = 5;
/** Cactus types for `Trees` (by arms: three, two, one). */
export const CACTUS_TYPES = 3;

export interface SaltChunk {
  ox: number;
  oz: number;
  /** Cacti, as `Trees` records (type, x, y, z, scale, yaw, tint). */
  trees: number[];
  /** Big things drawn out to the prop distance: boulders, heaps, the sites. */
  props: number[];
  /** Small things (tussocks, flamingos), scattered lazily within smallPropDistance. */
  small: number[] | null;
  flags: number[];
  glows: number[];
}

/** The lodge's jeeps and lamps, in its own frame (x along the hall, z out from its front). */
const LODGE_JEEPS: readonly (readonly [number, number, number])[] = [
  [-12, 17, 0.4],
  [-7.5, 18, 0.1],
  [9, 16.5, -0.5],
];
const LODGE_LAMPS: readonly number[] = [-14, -8, -3, 3, 8, 14];

export class SaltScatter {
  private readonly nFlock: Noise2D;

  constructor(private readonly L: SaltLayout) {
    this.nFlock = createNoise2D(L.seed + 611);
  }

  chunk(ox: number, oz: number, size: number): SaltChunk {
    const c: SaltChunk = { ox, oz, trees: [], props: [], small: null, flags: [], glows: [] };
    const L = this.L;
    const isles: Island[] = [];
    L.islandsNear(ox + size / 2, oz + size / 2, size * 0.75, isles);
    if (isles.length > 0) this.cacti(c, size);
    const works: Works[] = [];
    L.worksNear(ox + size / 2, oz + size / 2, size * 0.75, works);
    for (const w of works) this.mounds(c, w, size);
    this.sites(c, size, isles);
    return c;
  }

  private inChunk(c: SaltChunk, size: number, x: number, z: number): boolean {
    return x >= c.ox && x < c.ox + size && z >= c.oz && z < c.oz + size;
  }

  /** Cacti and boulders on the islands' land. */
  private cacti(c: SaltChunk, size: number): void {
    const L = this.L;
    const cell = 7 / Math.sqrt(Math.max(Config.salt.cactus, 0.05));
    const n = Math.ceil(size / cell);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(c.ox / cell) + i;
        const gz = Math.floor(c.oz / cell) + j;
        const x = (gx + 0.15 + hash2(gx, gz, 71) * 0.7) * cell;
        const z = (gz + 0.15 + hash2(gx, gz, 72) * 0.7) * cell;
        if (!this.inChunk(c, size, x, z)) continue;
        const d = L.cactus(x, z);
        if (d <= 0 || hash2(gx, gz, 73) > d * 0.6) continue;
        const y = L.height(x, z);
        // Not on the steepest knobs (they would float on one side).
        if (Math.abs(L.height(x + 1.5, z) - y) + Math.abs(L.height(x, z + 1.5) - y) > 2.2) continue;
        const t = hash2(gx, gz, 74);
        const type = t < 0.45 ? 0 : t < 0.8 ? 1 : 2;
        const s = 0.65 + hash2(gx, gz, 75) * 0.7;
        c.trees.push(type, x, y - 0.1, z, s, hash2(gx, gz, 76) * Math.PI * 2, hash2(gx, gz, 77));
      }
    // Boulders: fewer, bigger, on the whole island including its shore.
    const bc = 13;
    const bn = Math.ceil(size / bc);
    for (let j = 0; j < bn; j++)
      for (let i = 0; i < bn; i++) {
        const gx = Math.floor(c.ox / bc) + i;
        const gz = Math.floor(c.oz / bc) + j;
        const x = (gx + hash2(gx, gz, 81)) * bc;
        const z = (gz + hash2(gx, gz, 82)) * bc;
        if (!this.inChunk(c, size, x, z)) continue;
        if (!L.islandAt(x, z) || L.iS > 0.97 || hash2(gx, gz, 83) > 0.16) continue;
        const s = 0.6 + hash2(gx, gz, 84) * 1.6;
        this.prop(
          c.props,
          P.Boulder,
          x,
          L.height(x, z) - 0.25 * s,
          z,
          hash2(gx, gz, 85) * 6.28,
          s,
          0,
          hash2(gx, gz, 86),
        );
      }
  }

  /** The heaps of a salt works that stand in this chunk: rows across the rectangle. */
  private mounds(c: SaltChunk, w: Works, size: number): void {
    const S = Config.salt;
    const ca = Math.cos(w.yaw);
    const sa = Math.sin(w.yaw);
    const rows = Math.floor((w.hd * 2) / S.moundRow);
    const cols = Math.floor((w.hl * 2) / S.moundStep);
    for (let r = 0; r <= rows; r++)
      for (let k = 0; k <= cols; k++) {
        // A heap now and then is missing (raked away, or never raised).
        if (hash2(r + Math.round(w.x), k + Math.round(w.z), 91) < 0.08) continue;
        const a = -w.hl + k * S.moundStep + (hash2(r, k, 92) - 0.5) * 0.8;
        const b = -w.hd + r * S.moundRow + (hash2(r, k, 93) - 0.5) * 0.6;
        // Local (along, across) to world: along = (cos, -sin), across = (sin, cos).
        const x = w.x + a * ca + b * sa;
        const z = w.z - a * sa + b * ca;
        if (!this.inChunk(c, size, x, z)) continue;
        const s = 0.75 + hash2(r, k, 94) * 0.3;
        this.prop(c.props, P.Mound, x, -S.film, z, hash2(r, k, 95) * 6.28, s, 0, hash2(r, k, 96));
      }
  }

  /** The lodge (with its flags, jeeps and lamps), the train, and jeeps parked by islands. */
  private sites(c: SaltChunk, size: number, isles: Island[]): void {
    const L = this.L;
    const S = Config.salt;
    const Lo = L.lodge;
    // The lodge's frame: its front (+z local) faces out from the island.
    const fx = Math.sin(Lo.yaw);
    const fz = Math.cos(Lo.yaw);
    const rx = Math.cos(Lo.yaw);
    const rz = -Math.sin(Lo.yaw);
    const at = (a: number, b: number): [number, number] => [
      Lo.x + rx * a + fx * b,
      Lo.z + rz * a + fz * b,
    ];
    if (this.inChunk(c, size, Lo.x, Lo.z)) {
      this.prop(c.props, P.Lodge, Lo.x, S.crust, Lo.z, Lo.yaw, 1, 0, 0.5);
      for (const [wx, wz] of LODGE_WINDOWS) {
        const [x, z] = at(wx, wz);
        c.glows.push(x, S.crust + 2, z, Lo.yaw, 1);
      }
    }
    // Flags in an arc before the terrace.
    for (let k = 0; k < 11; k++) {
      const a = (k - 5) * 0.16;
      const [x, z] = at(Math.sin(a) * 22, 6 + Math.cos(a) * 16);
      if (!this.inChunk(c, size, x, z)) continue;
      this.prop(c.props, P.Pole, x, S.crust, z, 0, 1, 0, 0);
      c.flags.push(x, S.crust, z, Lo.yaw + Math.PI / 2 + 0.6, k);
    }
    for (const [a, b, turn] of LODGE_JEEPS) {
      const [x, z] = at(a, b);
      if (this.inChunk(c, size, x, z))
        this.prop(c.props, P.Jeep, x, S.crust, z, Lo.yaw + turn, 1, 0, 0.3);
    }
    for (const a of LODGE_LAMPS) {
      const [x, z] = at(a, 12.2);
      if (!this.inChunk(c, size, x, z)) continue;
      this.prop(c.props, P.Lamp, x, S.crust, z, 0, 1, 0, 0);
      c.glows.push(x, S.crust + 3.1, z, 0, 0.35);
    }
    this.train(c, size);
    // Jeeps parked on the salt by the other islands' shores, a tour stopped for the view.
    for (const I of isles) {
      if (I.home) continue;
      const n = 1 + Math.floor(hash2(Math.round(I.x), Math.round(I.z), 97) * 3);
      const base = hash2(Math.round(I.x), Math.round(I.z), 98) * Math.PI * 2;
      for (let k = 0; k < n; k++) {
        const a = base + k * 0.05;
        const r = L.shoreR(I, a) * (1 + S.apron * 0.5) + k * 2;
        const x = I.x + Math.sin(a) * r;
        const z = I.z + Math.cos(a) * r;
        if (this.inChunk(c, size, x, z))
          this.prop(c.props, P.Jeep, x, S.crust, z, a + 1.4 + k * 0.3, 1, 0, 0.3);
      }
    }
  }

  /** The old train: a locomotive and three wagons on a stretch of rail, some sunk and tilted. */
  private train(c: SaltChunk, size: number): void {
    const T = this.L.train;
    const S = Config.salt;
    const ax = Math.sin(T.yaw);
    const az = Math.cos(T.yaw);
    const cars: [number, number, number, number][] = [
      // (metres along, kind, yaw offset, roll)
      [24, P.Loco, 0, 0.04],
      [13, P.Wagon, 0.03, -0.06],
      [3.5, P.Wagon, -0.05, 0.12],
      [-6.5, P.Wagon, 0.18, -0.03],
    ];
    for (const [d, kind, turn, roll] of cars) {
      const x = T.x + ax * d;
      const z = T.z + az * d;
      if (this.inChunk(c, size, x, z))
        this.prop(c.props, kind, x, S.crust - 0.15, z, T.yaw + turn, 1, roll, 0.5);
    }
    for (let d = -30; d <= 30; d += 12) {
      const x = T.x + ax * d;
      const z = T.z + az * d;
      if (this.inChunk(c, size, x, z))
        this.prop(c.props, P.Rail, x, S.crust - 0.08, z, T.yaw, 1, 0, 0);
    }
    for (const [a, b, turn] of [
      [12, 9, 2.6],
      [-4, -10, 0.9],
    ] as const) {
      const x = T.x + ax * a + az * b;
      const z = T.z + az * a - ax * b;
      if (this.inChunk(c, size, x, z))
        this.prop(c.props, P.Jeep, x, S.crust, z, T.yaw + turn, 1, 0, 0.3);
    }
  }

  /** Small things, the first time their chunk comes within reach: tussocks and flamingos. */
  props(c: SaltChunk, size: number): void {
    const L = this.L;
    const list: number[] = [];
    const isles: Island[] = [];
    L.islandsNear(c.ox + size / 2, c.oz + size / 2, size * 0.75, isles);
    if (isles.length > 0) {
      const cell = 5;
      const n = size / cell;
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const gx = Math.floor(c.ox / cell) + i;
          const gz = Math.floor(c.oz / cell) + j;
          const x = (gx + hash2(gx, gz, 101)) * cell;
          const z = (gz + hash2(gx, gz, 102)) * cell;
          if (!L.islandAt(x, z) || L.iS > 0.96) continue;
          if (hash2(gx, gz, 103) > 0.3 - L.cactus(x, z) * 0.15) continue;
          const s = 0.7 + hash2(gx, gz, 104) * 0.8;
          this.prop(
            list,
            P.Tussock,
            x,
            L.height(x, z) - 0.05,
            z,
            hash2(gx, gz, 105) * 6.28,
            s,
            0,
            hash2(gx, gz, 106),
          );
        }
    }
    const lgs: Lagoon[] = [];
    L.lagoonsNear(c.ox + size / 2, c.oz + size / 2, size * 0.75, lgs);
    for (const lg of lgs) this.flamingos(c, lg, size, list);
    c.small = list;
  }

  /** Flamingos wading in a lagoon's shallows, in loose flocks, mostly facing the same way. */
  private flamingos(c: SaltChunk, lg: Lagoon, size: number, out: number[]): void {
    const L = this.L;
    const S = Config.salt;
    const cell = 3.2 / Math.sqrt(Math.max(S.flamingos, 0.05));
    const n = Math.ceil(size / cell);
    const face = lg.yaw + hash2(Math.round(lg.x), Math.round(lg.z), 111) * 2;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(c.ox / cell) + i;
        const gz = Math.floor(c.oz / cell) + j;
        const x = (gx + hash2(gx, gz, 112)) * cell;
        const z = (gz + hash2(gx, gz, 113)) * cell;
        if (!this.inChunk(c, size, x, z)) continue;
        const e = L.ellipse(lg, x, z);
        if (e < 0.4 || e > 0.93) continue;
        const flock = smoothstep(0.15, 0.55, this.nFlock(x * 0.022, z * 0.022));
        if (flock <= 0 || hash2(gx, gz, 114) > flock * 0.5) continue;
        const kind = hash2(gx, gz, 115) < 0.4 ? P.Feeding : P.Flamingo;
        const s = 0.85 + hash2(gx, gz, 116) * 0.3;
        this.prop(
          out,
          kind,
          x,
          -S.film - 0.2,
          z,
          face + (hash2(gx, gz, 117) - 0.5) * 1.6,
          s,
          0,
          hash2(gx, gz, 118),
        );
      }
  }

  private prop(
    out: number[],
    kind: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    s: number,
    roll: number,
    tint: number,
  ): void {
    out.push(kind, x, y, z, yaw, s, roll, tint);
  }
}
