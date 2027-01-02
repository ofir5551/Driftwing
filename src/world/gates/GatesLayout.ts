import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { Spawn } from '../../levels/World';
import { createNoise2D, fbm, hash2, type Noise2D } from '../noise';
import { land, offAxis, REALMS, type Ring, TIDE } from './realms';

/** A ring on the land, or lying flat in the air. */
export interface Gate extends Ring {
  readonly id: string;
  /** The ground at its foot (in the first world). */
  readonly foot: number;
  /** Hanging flat over the land: a way up, or down. */
  readonly flat: boolean;
  readonly yaw: number;
}

export interface Stead {
  x: number;
  /** The ground there in the first world. */
  h: number;
  z: number;
  yaw: number;
  s: number;
}

export interface Village {
  x: number;
  z: number;
  houses: Stead[];
  /** Its mill, or what stands for one in the other worlds. */
  tower: Stead | null;
}

export const VILLAGE_R = 56;
/** m, the round terrace a ring stands on, and how high its top is over the ring's foot. */
export const TERRACE = { r: 17, top: 1.4 } as const;
/** How far (m) the first valley runs ahead of the spawn. */
const RUN = 1180;
/** Where the Great Ring stands: in the lake, to the left of the opening. */
const GREAT = { x: 345, z: 905, yaw: -0.36 } as const;
const LAKE = { x: 330, z: 880, r: 170 } as const;
/** The hole in the sky over the far end of the first valley. */
const HOLE = { x: -205, z: 560, up: 92 } as const;

const key = (i: number, j: number): number => (i + 0x8000) * 0x10000 + (j + 0x8000);

/**
 * The land under all four worlds (pure): hills, rivers and lakes on one height field, the rings,
 * villages and woods. Each world lifts or sinks it its own way (`land`), and stands its own
 * things on the same spots. Nothing is solid; a ring's stone only ever eases the bird aside.
 */
export class GatesLayout {
  readonly spawn: Spawn;
  /** The rings of the opening, always there: four in a row, the Great Ring, a hole in the sky. */
  readonly home: readonly Gate[];
  private readonly nBroad: Noise2D;
  private readonly nHill: Noise2D;
  private readonly nRidge: Noise2D;
  private readonly nRiver: Noise2D;
  private readonly nWood: Noise2D;
  private readonly cells = new Map<number, readonly Gate[]>();
  private readonly villages = new Map<number, Village | null>();

  constructor(readonly seed: number) {
    this.nBroad = createNoise2D(seed + 2300);
    this.nHill = createNoise2D(seed + 2301);
    this.nRidge = createNoise2D(seed + 2302);
    this.nRiver = createNoise2D(seed + 2303);
    this.nWood = createNoise2D(seed + 2304);
    const K = Config.gates;
    const home: Gate[] = [];
    for (let k = 0; k < REALMS; k++)
      home.push(this.stand(`home:${k}`, 0, K.homeFirst + k * K.homeGap, 0, K.homeRadius));
    home.push(this.stand('great', GREAT.x, GREAT.z, GREAT.yaw, K.great));
    home.push(this.hang('hole', HOLE.x, HOLE.z, HOLE.up, 36));
    this.home = home;
    this.spawn = { x: 0, y: home[0].y + 3, z: 0, yaw: 0 };
  }

  private stand(id: string, x: number, z: number, yaw: number, r: number): Gate {
    const foot = this.height(x, z);
    // (The Great Ring stands a third under the lake, in every world.)
    const y = r > 60 ? r * 0.42 : foot + TERRACE.top + r - 0.6;
    const nx = Math.sin(yaw);
    return { id, x, y, z, nx, ny: 0, nz: Math.cos(yaw), r, foot, flat: false, yaw };
  }

  private hang(id: string, x: number, z: number, up: number, r: number): Gate {
    const foot = this.height(x, z);
    return {
      id,
      x,
      y: Math.max(foot, 4) + up,
      z,
      nx: 0,
      ny: 1,
      nz: 0,
      r,
      foot,
      flat: true,
      yaw: 0,
    };
  }

  private river(x: number, z: number): number {
    return fbm(this.nRiver, x * 0.0009, z * 0.0009, 2);
  }

  /** The land (m) of the first world; the others' are `land(realm, height)`. */
  height(x: number, z: number): number {
    const c = fbm(this.nBroad, x * 0.00105, z * 0.00105, 2);
    const h = fbm(this.nHill, x * 0.0042, z * 0.0042, 2);
    const side = Math.hypot(x, z - clamp(z, -100, RUN));
    const r = 1 - Math.abs(this.nRidge(x * 0.0019, z * 0.0019));
    let y = 15 + c * 20 + h * 11;
    y += smoothstep(0.02, 0.42, c) * r * r * 74 * smoothstep(240, 620, side);
    // Rivers along a slow noise's zero contour: a broad meadow, then a bed under the water.
    const v = this.river(x, z);
    const gx = (this.river(x + 4, z) - v) / 4;
    const gz = (this.river(x, z + 4) - v) / 4;
    const d = Math.abs(v) / Math.max(Math.hypot(gx, gz), 0.0003);
    y = lerp(y, Math.min(y, 6 + h * 3), 1 - smoothstep(45, 190, d));
    y = lerp(Math.min(y, -4), y, smoothstep(15, 46, d));
    // The first valley, straight ahead: low meadow where the rings stand, hills on either hand.
    const in_ = 1 - smoothstep(60, 330, side);
    const valley = 5.2 + h * 3.5 + smoothstep(60, 300, side) * (30 + h * 26);
    y = lerp(y, valley, in_);
    const l = Math.hypot(x - LAKE.x, (z - LAKE.z) * 0.9) + h * 22;
    y = lerp(Math.min(y, -6), y, smoothstep(LAKE.r * 0.72, LAKE.r * 1.25, l));
    // Level ground, in every world, under the four rings.
    const g = Config.gates;
    const k = clamp(Math.round((z - g.homeFirst) / g.homeGap), 0, REALMS - 1);
    const foot = Math.hypot(x, z - g.homeFirst - k * g.homeGap);
    return lerp(5.5, y, smoothstep(18, 62, foot));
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

  /** The rings of grid cell (i, j): none, one, or three in a row. */
  cell(i: number, j: number): readonly Gate[] {
    const k = key(i, j);
    let c = this.cells.get(k);
    if (c === undefined) {
      c = this.raise(i, j);
      this.cells.set(k, c);
    }
    return c;
  }

  private raise(i: number, j: number): readonly Gate[] {
    const K = Config.gates;
    const C = K.cell;
    const s = this.seed;
    if (hash2(i + 31, j + 47, s + 320) > K.share) return [];
    const kind = hash2(i + 5, j + 13, s + 321);
    const flat = kind < K.flat;
    const row = !flat && kind < K.flat + K.row;
    let best = -Infinity;
    let x = 0;
    let z = 0;
    let yaw = 0;
    for (let n = 0; n < 10; n++) {
      const px = (i + 0.5 + (hash2(i * 10 + n + 3, j + 7, s + 322) - 0.5) * 0.62) * C;
      const pz = (j + 0.5 + (hash2(i + 11, j * 10 + n + 9, s + 323) - 0.5) * 0.62) * C;
      // The opening is laid by hand.
      if (px > -330 && px < 560 && pz > -260 && pz < RUN + 40) continue;
      const h = this.height(px, pz);
      // (Low ground: there it is the same height, give or take, in every world but the drowned.)
      if (h < 3.2 || h > (flat ? 50 : 17)) continue;
      const turn = hash2(i * 3 + n, j * 5 + 1, s + 324) * Math.PI * 2;
      let sl = this.slope(px, pz, 24);
      if (row)
        for (const e of [-1, 1]) {
          const qx = px + Math.sin(turn) * K.rowGap * e;
          const qz = pz + Math.cos(turn) * K.rowGap * e;
          const q = this.height(qx, qz);
          if (q < 3.2 || q > 20) sl += 9;
          else sl = Math.max(sl, this.slope(qx, qz, 20));
        }
      // An open way in and out of it.
      for (const e of [-120, -60, 60, 120])
        sl +=
          Math.max(0, this.height(px + Math.sin(turn) * e, pz + Math.cos(turn) * e) - h - 14) / 30;
      if (!flat && sl > 0.5) continue;
      if (-sl > best) {
        best = -sl;
        x = px;
        z = pz;
        yaw = turn;
      }
    }
    if (best === -Infinity) return [];
    const r = K.radius + hash2(i + 71, j + 3, s + 325) * K.radiusMore;
    if (flat) return [this.hang(`gate:${i},${j}`, x, z, 72 + (r - K.radius) * 4, r + 6)];
    if (!row) return [this.stand(`gate:${i},${j}`, x, z, yaw, r)];
    return [-1, 0, 1].map((e) =>
      this.stand(
        `gate:${i},${j},${e}`,
        x + Math.sin(yaw) * K.rowGap * e,
        z + Math.cos(yaw) * K.rowGap * e,
        yaw,
        r,
      ),
    );
  }

  /** Rings within `R` of x,z, pushed into `out`. */
  gatesNear(x: number, z: number, R: number, out: Gate[]): void {
    const R2 = R * R;
    for (const g of this.home) if ((g.x - x) ** 2 + (g.z - z) ** 2 < R2) out.push(g);
    const C = Config.gates.cell;
    const M = R + Config.gates.rowGap;
    for (let j = Math.floor((z - M) / C); j <= Math.floor((z + M) / C); j++)
      for (let i = Math.floor((x - M) / C); i <= Math.floor((x + M) / C); i++)
        for (const g of this.cell(i, j)) if ((g.x - x) ** 2 + (g.z - z) ** 2 < R2) out.push(g);
  }

  private readonly found: Gate[] = [];

  /** m from x,z to the nearest standing ring's foot (Infinity: none within `R`). */
  gateDist(x: number, z: number, R: number): number {
    this.found.length = 0;
    this.gatesNear(x, z, R, this.found);
    let d = Infinity;
    for (const g of this.found) if (!g.flat) d = Math.min(d, Math.hypot(g.x - x, g.z - z));
    return d;
  }

  /** The village of grid cell (i, j), if there is one. */
  village(i: number, j: number): Village | null {
    const k = key(i, j);
    let v = this.villages.get(k);
    if (v === undefined) {
      v = this.settle(i, j);
      this.villages.set(k, v);
    }
    return v;
  }

  private settle(i: number, j: number): Village | null {
    const K = Config.gates;
    const C = K.villageCell;
    const s = this.seed;
    const home = i === 0 && j === 0;
    if (!home && hash2(i + 61, j + 17, s + 330) > K.villages) return null;
    let x = -120;
    let z = 322;
    if (!home) {
      let best = 0.3;
      let ok = false;
      for (let n = 0; n < 6; n++) {
        const px = i * C + (hash2(i * 7 + n + 5, j + 91, s + 331) - 0.5) * C * 0.6;
        const pz = j * C + (hash2(i + 83, j * 7 + n + 3, s + 332) - 0.5) * C * 0.6;
        const y = this.height(px, pz);
        if (y < 8 || y > 40) continue;
        const sl = this.slope(px, pz, 40);
        if (sl >= best || this.gateDist(px, pz, 200) < VILLAGE_R + 40) continue;
        best = sl;
        x = px;
        z = pz;
        ok = true;
      }
      if (!ok || Math.hypot(x, z - clamp(z, -60, RUN)) < 120 || Math.hypot(x + 120, z - 322) < 170)
        return null;
    }
    const v: Village = { x, z, houses: [], tower: null };
    const n = 7 + Math.floor(hash2(i + 7, j + 5, s + 333) * 6);
    const turn = hash2(i, j + 3, s + 334) * 6;
    for (let k = 0; k < n * 2 && v.houses.length < n; k++) {
      // A sunflower's spiral, loosened: close together, never touching.
      const r = 10 + Math.sqrt(k / (n * 2)) * (VILLAGE_R - 18);
      const a = turn + k * 2.4 + (hash2(k, i * 31 + j, s + 335) - 0.5) * 0.5;
      const hx = x + Math.sin(a) * r;
      const hz = z + Math.cos(a) * r;
      const h = this.height(hx, hz);
      if (h < 5 || this.slope(hx, hz, 6) > 0.45) continue;
      if (v.houses.some((o) => Math.hypot(o.x - hx, o.z - hz) < 16)) continue;
      v.houses.push({
        x: hx,
        h: h - 0.5,
        z: hz,
        yaw: a + (hash2(k + 9, i + j * 13, s + 337) - 0.5) * 0.9,
        s: 0.95 + hash2(k, i * 17 + j * 5, s + 336) * 0.4,
      });
    }
    if (v.houses.length < 3) return null;
    for (let k = 0; k < 5 && !v.tower; k++) {
      const a = turn + 1.1 + k * 1.3;
      const mx = x + Math.sin(a) * (VILLAGE_R + 5);
      const mz = z + Math.cos(a) * (VILLAGE_R + 5);
      const h = this.height(mx, mz);
      if (h > 6 && !v.houses.some((o) => Math.hypot(o.x - mx, o.z - mz) < 18))
        v.tower = { x: mx, h: h - 0.4, z: mz, yaw: a, s: 1 };
    }
    return v;
  }

  /** The nearest village within `R` of x,z, or null. */
  villageNear(x: number, z: number, R: number): Village | null {
    const C = Config.gates.villageCell;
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

  /** 0..1: how wooded the land is at x,z (in every world: only the trees differ). */
  grove(x: number, z: number): number {
    const g = smoothstep(0.0, 0.32, fbm(this.nWood, x * 0.005, z * 0.005, 2));
    if (g <= 0) return 0;
    const y = this.height(x, z);
    if (y < 1.8) return 0;
    return g * smoothstep(1.8, 4.5, y) * this.clearing(x, z);
  }

  /** 0..1: how far trees may stand here: not before a ring, in a village or on the first run. */
  clearing(x: number, z: number): number {
    let k = smoothstep(30, 64, Math.hypot(x, z - clamp(z, -60, RUN)));
    if (k <= 0) return 0;
    this.found.length = 0;
    this.gatesNear(x, z, 130, this.found);
    for (const g of this.found) {
      if (g.flat) continue;
      // Open along the way through it, closer in on either side.
      const d = Math.abs((x - g.x) * g.nx + (z - g.z) * g.nz);
      const o = offAxis(g, x, g.y, z);
      k *= smoothstep(0.8, 1.25, Math.hypot(d / 84, o / (g.r + 6)));
    }
    if (k <= 0) return 0;
    const v = this.villageNear(x, z, VILLAGE_R + 24);
    if (v) k *= smoothstep(VILLAGE_R - 4, VILLAGE_R + 20, Math.hypot(v.x - x, v.z - z));
    return k;
  }

  /** What is under the bird in one world: the land or the water, and a wood's crowns. */
  surface(realm: number, x: number, z: number): number {
    const y = land(realm, this.height(x, z));
    if (y <= 0) return 0;
    return y + Config.gates.canopy[realm] * smoothstep(0.15, 0.55, this.grove(x, z));
  }

  /** The ground the bird's floor follows in one world: land, woods, roofs and terraces. */
  ground(realm: number, x: number, z: number): number {
    const K = Config.gates;
    const h = this.height(x, z);
    let y = land(realm, h);
    if (y > 0) y += K.canopy[realm] * smoothstep(0.15, 0.55, this.grove(x, z));
    const v = this.villageNear(x, z, VILLAGE_R + 30);
    if (v) {
      const d = Math.hypot(v.x - x, v.z - z);
      // (In the drowned world the lowest houses stand on stilts.)
      const foot = realm === TIDE ? Math.max(y, 0.5) : y;
      y = Math.max(y, foot + K.roofs * (1 - smoothstep(VILLAGE_R, VILLAGE_R + 30, d)));
    }
    this.found.length = 0;
    this.gatesNear(x, z, TERRACE.r + 24, this.found);
    for (const g of this.found) {
      if (g.flat || g.r > 60) continue;
      const d = Math.hypot(g.x - x, g.z - z);
      y = Math.max(y, lerp(g.foot + TERRACE.top, y, smoothstep(TERRACE.r, TERRACE.r + 24, d)));
    }
    return y;
  }

  /** The highest the ground is at x,z in any world: what is clear there is clear in all. */
  highest(x: number, z: number): number {
    let y = -Infinity;
    for (let r = 0; r < REALMS; r++) y = Math.max(y, this.ground(r, x, z));
    return y;
  }
}
