import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { Spawn } from '../../levels/World';
import { createNoise2D, fbm, hash2, type Noise2D } from '../noise';
import { PIGMENTS } from './pigments';

/** A sleeping flower: where it stands, and the pigment it holds. */
export interface Flower {
  /** Its grid cell (0, 0 is the home flower, ahead of the spawn). */
  i: number;
  j: number;
  id: string;
  x: number;
  z: number;
  /** The ground at its foot, and its heart's height. */
  y: number;
  heart: number;
  yaw: number;
  /** Index into PIGMENTS. */
  pigment: number;
}

export interface House {
  x: number;
  y: number;
  z: number;
  yaw: number;
  s: number;
}

export interface Village {
  x: number;
  z: number;
  /** m, everything of it stands within this. */
  r: number;
  houses: House[];
  /** Tall pinwheels, turning once there is colour. */
  wheels: House[];
}

/** Corners per side of a cached block of the lattice. */
const BLOCK = 16;
/** Blocks kept (each a 370 m square) before the cache starts over. */
const MAX_BLOCKS = 900;
/** Where a fold's facets are looked for: its own cell first, then those round it. */
const AROUND = [
  [0, 0],
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;
const VILLAGE_R = 62;

/** The great crane's lake, to the left of the home flower. */
const LAKE = { x: -178, z: 395, r: 104 };
/** The peaks behind the first view, either side of an open pass: x, z, radius, height. */
const PEAKS = [
  [-420, 1010, 330, 165],
  [430, 960, 300, 140],
  [-760, 700, 300, 120],
  [760, 1180, 340, 185],
  [-230, 1340, 270, 120],
] as const;

/**
 * The Unpainted Valley's plan (pure): land folded from one sheet. A smooth height (`land`) is
 * read at the corners of a jittered lattice and creased flat between them, two facets a cell;
 * `height` is that folded surface exactly, so the mesh, the bird's floor and everything that
 * stands on it agree. Sleeping flowers, one per grid cell where a hill suits; villages; groves.
 * Nothing here is solid: groves, roofs and hearts are soft ground.
 */
export class PaperLayout {
  readonly spawn: Spawn;
  /** Where the great crane sleeps. */
  readonly nest = { x: LAKE.x + 12, y: Config.world.waterLevel, z: LAKE.z - 6, yaw: 2.1 };
  private readonly nBroad: Noise2D;
  private readonly nHill: Noise2D;
  private readonly nRidge: Noise2D;
  private readonly nRiver: Noise2D;
  private readonly nGrove: Noise2D;
  private readonly blocks = new Map<number, Float32Array>();
  private lastBlock: Float32Array | null = null;
  private lastKey = NaN;
  private readonly flowerCache = new Map<number, Flower | null>();
  private readonly villageCache = new Map<number, Village | null>();
  /** The facet `facet` last found: its corners as x, y, z triples. */
  readonly tri = new Float64Array(9);

  constructor(readonly seed: number) {
    this.nBroad = createNoise2D(seed + 1900);
    this.nHill = createNoise2D(seed + 1901);
    this.nRidge = createNoise2D(seed + 1902);
    this.nRiver = createNoise2D(seed + 1903);
    this.nGrove = createNoise2D(seed + 1904);
    this.spawn = { x: 0, y: Math.max(this.height(0, 0), 0) + 34, z: 0, yaw: 0 };
  }

  /** The smooth land the sheet is folded over (m). */
  private land(x: number, z: number): number {
    const c = fbm(this.nBroad, x * 0.00105, z * 0.00105, 3);
    const h = fbm(this.nHill, x * 0.0045, z * 0.0045, 3);
    const r = 1 - Math.abs(this.nRidge(x * 0.0023, z * 0.0023));
    // Ridges stand well back from the opening, so nothing sheer crowds the first view.
    const back = smoothstep(330, 760, Math.hypot(x, z - 250));
    let y = 17 + c * 26 + h * 17 + smoothstep(0.08, 0.5, c) * r * r * 125 * back;
    // Rivers run down a slow noise's zero contour: a flat meadow, then a bed under the water.
    const rv = (a: number, b: number): number => fbm(this.nRiver, a * 0.00092, b * 0.00092, 2);
    const v = rv(x, z);
    const gx = (rv(x + 4, z) - v) / 4;
    const gz = (rv(x, z + 4) - v) / 4;
    const d = Math.abs(v) / Math.max(Math.hypot(gx, gz), 0.0003);
    const meadow = 1 - smoothstep(60, 210, d);
    y = lerp(y, Math.min(y, 7 + h * 5), meadow);
    y = lerp(Math.min(y, -5), y, smoothstep(24, 58, d));
    // The opening: open meadows from behind the spawn to the home flower on its knoll, the
    // lake beside it and peaks behind.
    const F = Config.paper.flowerAhead;
    const cz = clamp(z, -80, F + 260);
    const open = 1 - smoothstep(110, 330, Math.hypot(x, z - cz));
    y = lerp(y, 9 + h * 7 + smoothstep(80, 230, Math.abs(x)) * 9, open);
    y += 13 * (1 - smoothstep(12, 92, Math.hypot(x, z - F)));
    const l = Math.hypot((x - LAKE.x) * 0.92, z - LAKE.z) + h * 14;
    y = lerp(Math.min(y, -7), y, smoothstep(LAKE.r * 0.62, LAKE.r * 1.12, l));
    for (const [px, pz, pr, ph] of PEAKS) {
      const q = Math.hypot(x - px, z - pz) / pr;
      if (q < 1) y += (1 - q) ** 1.35 * ph * (0.72 + 0.4 * r);
    }
    return y;
  }

  /** The lattice corner (i, j): reads into the block it lies in, returns its offset there. */
  private corner(i: number, j: number): number {
    const bi = i >> 4;
    const bj = j >> 4;
    const k = (bi + 0x80000) * 0x100000 + (bj + 0x80000);
    if (k !== this.lastKey) {
      let b = this.blocks.get(k);
      if (!b) {
        if (this.blocks.size > MAX_BLOCKS) this.blocks.clear();
        b = this.fold(bi, bj);
        this.blocks.set(k, b);
      }
      this.lastBlock = b;
      this.lastKey = k;
    }
    return ((j & (BLOCK - 1)) * BLOCK + (i & (BLOCK - 1))) * 3;
  }

  private fold(bi: number, bj: number): Float32Array {
    const K = Config.paper;
    const out = new Float32Array(BLOCK * BLOCK * 3);
    for (let j = 0; j < BLOCK; j++)
      for (let i = 0; i < BLOCK; i++) {
        const ci = bi * BLOCK + i;
        const cj = bj * BLOCK + j;
        // Offset, as hash2 mirrors through the origin.
        const x = (ci + (hash2(ci + 5003, cj, this.seed + 1) - 0.5) * 2 * K.foldJitter) * K.fold;
        const z = (cj + (hash2(ci, cj + 7001, this.seed + 2) - 0.5) * 2 * K.foldJitter) * K.fold;
        const o = (j * BLOCK + i) * 3;
        out[o] = x;
        out[o + 1] = this.land(x, z);
        out[o + 2] = z;
      }
    return out;
  }

  /** Copies facet `k` (0 or 1) of cell (i, j) into `tri`, wound to face up. */
  facet(i: number, j: number, k: number): void {
    // Which way the cell is creased.
    const flip = hash2(i + 911, j + 377, this.seed + 3) < 0.5;
    const c = flip
      ? k === 0
        ? [0, 0, 0, 1, 1, 0]
        : [1, 0, 0, 1, 1, 1]
      : k === 0
        ? [0, 0, 0, 1, 1, 1]
        : [0, 0, 1, 1, 1, 0];
    for (let n = 0; n < 3; n++) {
      const o = this.corner(i + c[n * 2], j + c[n * 2 + 1]);
      const b = this.lastBlock!;
      this.tri[n * 3] = b[o];
      this.tri[n * 3 + 1] = b[o + 1];
      this.tri[n * 3 + 2] = b[o + 2];
    }
  }

  /** The folded ground at x,z (m). */
  height(x: number, z: number): number {
    const G = Config.paper.fold;
    const ci = Math.floor(x / G);
    const cj = Math.floor(z / G);
    const t = this.tri;
    for (const [di, dj] of AROUND)
      for (let k = 0; k < 2; k++) {
        this.facet(ci + di, cj + dj, k);
        const ax = t[3] - t[0];
        const az = t[5] - t[2];
        const bx = t[6] - t[0];
        const bz = t[8] - t[2];
        const det = ax * bz - bx * az;
        const px = x - t[0];
        const pz = z - t[2];
        const u = (px * bz - bx * pz) / det;
        const v = (ax * pz - px * az) / det;
        if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
        return t[1] + (t[4] - t[1]) * u + (t[7] - t[1]) * v;
      }
    return this.land(x, z);
  }

  /** The steepest the land rises over `r` m round x,z (rise per metre). */
  private slope(x: number, z: number, r: number): number {
    const h = this.height(x, z);
    let s = 0;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      s = Math.max(s, Math.abs(this.height(x + Math.sin(a) * r, z + Math.cos(a) * r) - h) / r);
    }
    return s;
  }

  /** The flower of grid cell (i, j), if its land suits one. */
  flower(i: number, j: number): Flower | null {
    const k = (i + 0x8000) * 0x10000 + (j + 0x8000);
    let f = this.flowerCache.get(k);
    if (f === undefined) {
      f = this.plant(i, j);
      this.flowerCache.set(k, f);
    }
    return f;
  }

  private plant(i: number, j: number): Flower | null {
    const K = Config.paper;
    let bx = i * K.flowerCell;
    let bz = j * K.flowerCell + K.flowerAhead;
    let by = this.height(bx, bz);
    if (i !== 0 || j !== 0) {
      // The highest of a few spots, so it stands where it can be seen, but not on a peak.
      let best = -Infinity;
      for (let n = 0; n < 9; n++) {
        const x =
          i * K.flowerCell + (hash2(i * 9 + n + 41, j, this.seed + 20) - 0.5) * K.flowerCell * 0.46;
        const z =
          j * K.flowerCell +
          K.flowerAhead +
          (hash2(i, j * 9 + n + 77, this.seed + 21) - 0.5) * K.flowerCell * 0.46;
        const y = this.height(x, z);
        if (y < 4 || y > 78) continue;
        const score = y - this.slope(x, z, 26) * 60;
        if (score > best) {
          best = score;
          bx = x;
          bz = z;
          by = y;
        }
      }
      if (best === -Infinity) return null;
    }
    const n = PIGMENTS.length;
    return {
      i,
      j,
      id: `flower:${i},${j}`,
      x: bx,
      z: bz,
      y: by,
      heart: by + K.stem,
      yaw: hash2(i + 13, j + 29, this.seed + 22) * Math.PI * 2,
      // Every flower differs from the eight round it, and flying straight on meets all six.
      pigment: (((2 * i - j) % n) + n) % n,
    };
  }

  /** Flowers within `R` of x,z, pushed into `out`. */
  flowersNear(x: number, z: number, R: number, out: Flower[]): void {
    const C = Config.paper.flowerCell;
    const F = Config.paper.flowerAhead;
    for (let j = Math.round((z - F - R) / C); j <= Math.round((z - F + R) / C); j++)
      for (let i = Math.round((x - R) / C); i <= Math.round((x + R) / C); i++) {
        const f = this.flower(i, j);
        if (f && (f.x - x) ** 2 + (f.z - z) ** 2 < R * R) out.push(f);
      }
  }

  /** The village of grid cell (i, j), if there is one. */
  village(i: number, j: number): Village | null {
    const k = (i + 0x8000) * 0x10000 + (j + 0x8000);
    let v = this.villageCache.get(k);
    if (v === undefined) {
      v = this.settle(i, j);
      this.villageCache.set(k, v);
    }
    return v;
  }

  private settle(i: number, j: number): Village | null {
    const K = Config.paper;
    const C = K.villageCell;
    const s = this.seed;
    const home = i === 0 && j === 0;
    if (!home && hash2(i + 61, j + 17, s + 30) > K.villages) return null;
    let x = 150;
    let z = 372;
    if (!home) {
      let best = 0.3;
      let ok = false;
      for (let n = 0; n < 6; n++) {
        const px = i * C + (hash2(i * 7 + n + 5, j + 91, s + 31) - 0.5) * C * 0.6;
        const pz = j * C + (hash2(i + 83, j * 7 + n + 3, s + 32) - 0.5) * C * 0.6;
        const y = this.height(px, pz);
        if (y < 5 || y > 48) continue;
        const sl = this.slope(px, pz, 40);
        if (sl < best && this.flowerDist(px, pz) > VILLAGE_R + 40) {
          best = sl;
          x = px;
          z = pz;
          ok = true;
        }
      }
      if (!ok || Math.hypot(x, z - 150) < 190) return null;
    }
    const v: Village = { x, z, r: VILLAGE_R, houses: [], wheels: [] };
    const n = 8 + Math.floor(hash2(i + 7, j + 5, s + 33) * 6);
    const turn = hash2(i, j + 3, s + 34) * 6;
    for (let k = 0; k < n * 2 && v.houses.length < n; k++) {
      // A sunflower's spiral, loosened: close together, never touching.
      const r = 9 + Math.sqrt(k / (n * 2)) * (VILLAGE_R - 16);
      const a = turn + k * 2.4 + (hash2(k, i * 31 + j, s + 35) - 0.5) * 0.5;
      const hx = x + Math.sin(a) * r;
      const hz = z + Math.cos(a) * r;
      const y = this.height(hx, hz);
      if (y < 2 || this.slope(hx, hz, 6) > 0.4) continue;
      if (v.houses.some((h) => Math.hypot(h.x - hx, h.z - hz) < 15)) continue;
      const sz = 0.85 + hash2(k, i * 17 + j * 5, s + 36) * 0.5;
      v.houses.push({
        x: hx,
        y: y - 0.7,
        z: hz,
        yaw: a + (hash2(k + 9, i + j * 13, s + 37) - 0.5) * 0.9,
        s: sz,
      });
    }
    if (v.houses.length < 3) return null;
    for (let k = 0; k < 3; k++) {
      const a = turn + 1.1 + k * 2.1;
      const wx = x + Math.sin(a) * (VILLAGE_R - 6);
      const wz = z + Math.cos(a) * (VILLAGE_R - 6);
      const y = this.height(wx, wz);
      if (y > 2) v.wheels.push({ x: wx, y: y - 0.3, z: wz, yaw: a * 1.7, s: 0.85 + (k % 2) * 0.3 });
    }
    return v;
  }

  /** The nearest village within `R` of x,z, or null. */
  villageNear(x: number, z: number, R: number): Village | null {
    const C = Config.paper.villageCell;
    const ci = Math.round(x / C);
    const cj = Math.round(z / C);
    let best: Village | null = null;
    let bd = R;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const v = this.village(i, j);
        if (!v) continue;
        const d = Math.hypot(v.x - x, v.z - z);
        if (d < bd) {
          bd = d;
          best = v;
        }
      }
    return best;
  }

  /** m from x,z to the nearest flower's stem (large when none is near). */
  flowerDist(x: number, z: number): number {
    const C = Config.paper.flowerCell;
    const ci = Math.round(x / C);
    const cj = Math.round((z - Config.paper.flowerAhead) / C);
    let d = 1e6;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const f = this.flower(i, j);
        if (f) d = Math.min(d, Math.hypot(f.x - x, f.z - z));
      }
    return d;
  }

  /** 0..1: how wooded the land is at x,z. */
  grove(x: number, z: number): number {
    const g = smoothstep(-0.04, 0.3, fbm(this.nGrove, x * 0.0052, z * 0.0052, 2));
    if (g <= 0) return 0;
    const y = this.height(x, z);
    if (y < 1.5 || y > 105) return 0;
    let k = g * smoothstep(1.5, 4, y) * (1 - smoothstep(80, 105, y));
    k *= smoothstep(20, 44, this.flowerDist(x, z));
    // The first run is over open meadow.
    k *= smoothstep(26, 60, Math.hypot(x, z - clamp(z, -40, 260)));
    const v = this.villageNear(x, z, VILLAGE_R + 24);
    if (v) k *= smoothstep(VILLAGE_R - 4, VILLAGE_R + 22, Math.hypot(v.x - x, v.z - z));
    return k;
  }

  /** What the bird's shadow falls on: the land (or water), and a grove's crowns. */
  surface(x: number, z: number): number {
    const y = this.height(x, z);
    if (y <= 0) return 0;
    return y + Config.paper.canopy * smoothstep(0.15, 0.55, this.grove(x, z));
  }

  /** The ground the bird's floor follows: land, groves, roofs and the flowers' hearts. */
  flightGround(x: number, z: number): number {
    const K = Config.paper;
    let y = this.height(x, z);
    if (y > 0) y += K.canopy * smoothstep(0.15, 0.55, this.grove(x, z));
    const v = this.villageNear(x, z, VILLAGE_R + 26);
    if (v) {
      const d = Math.hypot(v.x - x, v.z - z);
      y += K.roofs * (1 - smoothstep(VILLAGE_R, VILLAGE_R + 26, d));
    }
    const d = this.flowerDist(x, z);
    if (d < 46) {
      const top = this.heartNear(x, z);
      y = Math.max(y, lerp(top, y, smoothstep(9, 46, d)));
    }
    return y;
  }

  private heartNear(x: number, z: number): number {
    const C = Config.paper.flowerCell;
    const ci = Math.round(x / C);
    const cj = Math.round((z - Config.paper.flowerAhead) / C);
    let top = -Infinity;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const f = this.flower(i, j);
        if (f && Math.hypot(f.x - x, f.z - z) < 46) top = Math.max(top, f.heart + 3);
      }
    return top;
  }
}
