import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import { createNoise2D, fbm, hash2, type Noise2D } from '../noise';

/**
 * Salt Mirror's plan (pure): an endless salt flat under a film of water that mirrors the sky,
 * with patches of dry crust standing a hand above it; rocky islands of cacti rising out of the
 * salt (a ring of dry salt round each shore); shallow lagoons of red water where the flamingos
 * feed, ringed with white borax; salt works (rows of salt heaps raked up in the shallows); and
 * near the spawn the salt lodge on the home island's shore and, further off, an old train left
 * to rust on the crust. Every query is a pure function of position, shared by the terrain, the
 * scatter, the flight floor and the wisps.
 *
 * Y is up, the spawn faces +z: the home island stands straight ahead, the home lagoon off to
 * the left (+x) and the home salt works to the right (-x).
 */

export interface Island {
  /** Centre of the base, its radius and the dome's height (m). */
  readonly x: number;
  readonly z: number;
  readonly r: number;
  readonly h: number;
  /** Phases of the shore's wobble. */
  readonly a1: number;
  readonly a2: number;
  readonly a3: number;
  readonly home: boolean;
  /** The summit: where the land is highest, and its height. */
  tx: number;
  tz: number;
  top: number;
}

export interface Lagoon {
  readonly x: number;
  readonly z: number;
  /** Half axes (m) along its own x and z, after turning by `yaw`. */
  readonly rx: number;
  readonly rz: number;
  readonly yaw: number;
  readonly home: boolean;
}

/** A salt works: a rectangle of rows of salt heaps raked up in the shallows. */
export interface Works {
  readonly x: number;
  readonly z: number;
  /** Half length along the rows and half depth across them (m). */
  readonly hl: number;
  readonly hd: number;
  readonly yaw: number;
}

/** A placed building or wreck: its centre, the way it faces, its half extents and its top. */
export interface Site {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly hl: number;
  readonly hd: number;
  readonly top: number;
}

/** The lodge's roof (m over the crust it stands on). */
export const LODGE_TOP = 4.6;
/** The train's height over the crust (the locomotive's chimney). */
export const TRAIN_TOP = 4.4;
/** A salt heap's height (m over the water) at its biggest. */
export const MOUND_TOP = 1.3;

const TAU = Math.PI * 2;

export class SaltLayout {
  readonly seed: number;
  readonly spawn = { x: 0, y: 12, z: 0, yaw: 0 };
  readonly lodge: Site;
  readonly train: Site;
  private readonly nDry: Noise2D;
  private readonly nDry2: Noise2D;
  private readonly nRock: Noise2D;
  private readonly nRock2: Noise2D;
  private readonly nCactus: Noise2D;
  private readonly nShore: Noise2D;
  private readonly islands = new Map<number, Island | null>();
  private readonly lagoons = new Map<number, Lagoon | null>();
  private readonly works = new Map<number, Works | null>();

  // Scratch results of the last `islandAt` (read them before the next query).
  /** The island under the point (or null) and the point's distance over its shore radius. */
  iIsland: Island | null = null;
  iS = Infinity;
  // Scratch results of the last `lagoonAt`.
  lLagoon: Lagoon | null = null;
  lS = Infinity;

  constructor(seed: number) {
    this.seed = seed;
    this.nDry = createNoise2D(seed + 501);
    this.nDry2 = createNoise2D(seed + 502);
    this.nRock = createNoise2D(seed + 503);
    this.nRock2 = createNoise2D(seed + 504);
    this.nCactus = createNoise2D(seed + 505);
    this.nShore = createNoise2D(seed + 506);
    const S = Config.salt;
    // The home island: straight ahead, its fullest side toward the spawn.
    const home: Island = {
      x: 0,
      z: S.homeAhead,
      r: S.homeRadius,
      h: S.homeHeight,
      a1: 1.1,
      a2: 4.0,
      a3: 2.2,
      home: true,
      tx: 0,
      tz: S.homeAhead,
      top: 0,
    };
    this.findSummit(home);
    this.islands.set(this.key(0, 0), home);
    // The lodge on the home island's apron, on its front right (the spawn's right is -x).
    const la = Math.atan2(-0.75, -1);
    const lr = this.shoreR(home, la) * (1 + S.apron * 0.55);
    this.lodge = {
      x: home.x + Math.sin(la) * lr,
      z: home.z + Math.cos(la) * lr,
      yaw: la,
      hl: 13,
      hd: 6,
      top: S.crust + LODGE_TOP,
    };
    this.train = this.placeTrain();
  }

  private key(i: number, j: number): number {
    return (i + 4096) * 8192 + (j + 4096);
  }

  /** A stable 0..1 hash for cell (i, j); offset so cells mirrored through 0 differ. */
  private cellHash(i: number, j: number, salt: number): number {
    return hash2(i * 3 + 7001, j * 5 - 3001, this.seed * 31 + salt);
  }

  // --- Islands --------------------------------------------------------------------------------

  /** The island of grid cell (i, j), if any. */
  island(i: number, j: number): Island | null {
    const k = this.key(i, j);
    const hit = this.islands.get(k);
    if (hit !== undefined) return hit;
    const S = Config.salt;
    const C = S.islandCell;
    let isle: Island | null = null;
    if (this.cellHash(i, j, 1) < S.islandChance) {
      const t = this.cellHash(i, j, 2);
      const r = lerp(S.islandMin, S.islandMax, t * t);
      const x = (i + (this.cellHash(i, j, 3) - 0.5) * 0.5) * C;
      const z = (j + (this.cellHash(i, j, 4) - 0.5) * 0.5) * C;
      // Keep the cells round the home island (and the spawn) clear of its neighbours.
      const homeIsle = this.island(0, 0)!;
      const far = Math.hypot(x - homeIsle.x, z - homeIsle.z) > homeIsle.r * 1.4 + r * 1.4 + 160;
      const open = Math.hypot(x, z) > r * 1.4 + S.openRun * 0.7;
      if (far && open) {
        isle = {
          x,
          z,
          r,
          h: r * S.islandHeight * (0.7 + 0.55 * this.cellHash(i, j, 5)),
          a1: this.cellHash(i, j, 6) * TAU,
          a2: this.cellHash(i, j, 7) * TAU,
          a3: this.cellHash(i, j, 8) * TAU,
          home: false,
          tx: x,
          tz: z,
          top: 0,
        };
        this.findSummit(isle);
      }
    }
    this.islands.set(k, isle);
    return isle;
  }

  /** The shore's radius round an island at angle `th` (its wobble). */
  shoreR(I: Island, th: number): number {
    return (
      I.r *
      (1 +
        0.16 * Math.sin(2 * th + I.a1) +
        0.09 * Math.sin(3 * th + I.a2) +
        0.05 * Math.sin(5 * th + I.a3))
    );
  }

  /** The farthest an island's land and apron reach from its centre. */
  reach(I: Island): number {
    return I.r * 1.3 * (1 + Config.salt.apron);
  }

  /**
   * The island whose shore (and apron) covers x,z, if any: `iIsland`, with `iS` the distance
   * over the shore radius in that direction (< 1 on land, < 1 + apron on its salt ring).
   */
  islandAt(x: number, z: number): Island | null {
    const C = Config.salt.islandCell;
    const ci = Math.round(x / C);
    const cj = Math.round(z / C);
    this.iIsland = null;
    this.iS = Infinity;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const I = this.island(i, j);
        if (!I) continue;
        const dx = x - I.x;
        const dz = z - I.z;
        const d2 = dx * dx + dz * dz;
        const R = this.reach(I);
        if (d2 > R * R) continue;
        const s = Math.sqrt(d2) / this.shoreR(I, Math.atan2(dx, dz));
        if (s < this.iS) {
          this.iS = s;
          this.iIsland = I;
        }
      }
    return this.iIsland;
  }

  /** Whether x,z is on an island's land or its ring of salt (not just within its reach). */
  onIsland(x: number, z: number): boolean {
    return this.islandAt(x, z) !== null && this.iS < 1 + Config.salt.apron;
  }

  /** Every island whose reach comes within `r` of x,z, pushed into `out`. */
  islandsNear(x: number, z: number, r: number, out: Island[]): void {
    const C = Config.salt.islandCell;
    for (let j = Math.round((z - r) / C) - 1; j <= Math.round((z + r) / C) + 1; j++)
      for (let i = Math.round((x - r) / C) - 1; i <= Math.round((x + r) / C) + 1; i++) {
        const I = this.island(i, j);
        if (I && Math.hypot(I.x - x, I.z - z) < this.reach(I) + r) out.push(I);
      }
  }

  /**
   * The island's land at distance `s` (over the shore radius) and x,z: a rough dome of
   * fossil-coral rock, knobbed and ridged, easing into the salt at the shore.
   */
  private islandLand(I: Island, s: number, x: number, z: number): number {
    if (s >= 1) return -Infinity;
    const dome = Math.pow(1 - s * s, 1.35);
    const r1 = 1 - Math.abs(this.nRock(x * 0.017, z * 0.017));
    const r2 = this.nRock2(x * 0.045, z * 0.045);
    const knobs = (r1 * r1 * 0.2 + r2 * 0.06) * (1 - smoothstep(0.6, 1, s));
    return I.h * (dome * 0.88 + knobs) + Config.salt.crust * (1 - dome);
  }

  private findSummit(I: Island): void {
    let best = -Infinity;
    const R = I.r * 0.35;
    for (let b = -6; b <= 6; b++)
      for (let a = -6; a <= 6; a++) {
        const x = I.x + (a / 6) * R;
        const z = I.z + (b / 6) * R;
        const s = Math.hypot(x - I.x, z - I.z) / this.shoreR(I, Math.atan2(x - I.x, z - I.z));
        const y = this.islandLand(I, s, x, z);
        if (y > best) {
          best = y;
          I.tx = x;
          I.tz = z;
        }
      }
    I.top = best;
  }

  // --- Lagoons --------------------------------------------------------------------------------

  /** The flamingo lagoon of grid cell (i, j), if any (the grid is offset from the islands'). */
  lagoon(i: number, j: number): Lagoon | null {
    const k = this.key(i, j);
    const hit = this.lagoons.get(k);
    if (hit !== undefined) return hit;
    let lg: Lagoon | null = null;
    if (i === 0 && j === 0) {
      // The home lagoon: ahead on the left, flamingos in sight from the spawn.
      lg = { x: 380, z: 170, rx: 150, rz: 92, yaw: 0.45, home: true };
    } else if (this.cellHash(i, j, 21) < Config.salt.lagoonChance) {
      const C = Config.salt.lagoonCell;
      const t = this.cellHash(i, j, 22);
      const rx = 90 + 110 * t;
      const rz = rx * (0.5 + 0.3 * this.cellHash(i, j, 23));
      const x = (i + 0.5 + (this.cellHash(i, j, 24) - 0.5) * 0.4) * C;
      const z = (j + 0.5 + (this.cellHash(i, j, 25) - 0.5) * 0.4) * C;
      const cand: Lagoon = { x, z, rx, rz, yaw: this.cellHash(i, j, 26) * Math.PI, home: false };
      if (this.roomFor(x, z, rx * 1.25 + 60, true)) lg = cand;
    }
    this.lagoons.set(k, lg);
    return lg;
  }

  /** Nothing else (an island, the home lagoon, the spawn's open run) within `r` of x,z. */
  private roomFor(x: number, z: number, r: number, spawnToo: boolean): boolean {
    const near: Island[] = [];
    this.islandsNear(x, z, r, near);
    if (near.length > 0) return false;
    if (spawnToo && this.homeRun(x, z) < r) return false;
    return true;
  }

  /** Metres from x,z to the opening run: the segment from the spawn to the home island. */
  homeRun(x: number, z: number): number {
    const zz = clamp(z, 0, Config.salt.homeAhead);
    return Math.hypot(x, z - zz);
  }

  /**
   * The lagoon over x,z (to its borax rim), if any: `lLagoon`, with `lS` the point's elliptic
   * distance (< 1 on the water).
   */
  lagoonAt(x: number, z: number): Lagoon | null {
    const C = Config.salt.lagoonCell;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    this.lLagoon = null;
    this.lS = Infinity;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const L = this.lagoon(i, j);
        if (!L) continue;
        const s = this.ellipse(L, x, z);
        if (s < this.lS && s < 1.3) {
          this.lS = s;
          this.lLagoon = L;
        }
      }
    // The home lagoon sits in cell (0, 0) whatever its position.
    const H = this.lagoon(0, 0)!;
    if (this.lLagoon !== H) {
      const s = this.ellipse(H, x, z);
      if (s < this.lS && s < 1.3) {
        this.lS = s;
        this.lLagoon = H;
      }
    }
    return this.lLagoon;
  }

  /** Elliptic distance of x,z from a lagoon's centre (1 on its waterline), shore wobbling. */
  ellipse(L: Lagoon, x: number, z: number): number {
    const dx = x - L.x;
    const dz = z - L.z;
    const c = Math.cos(L.yaw);
    const s = Math.sin(L.yaw);
    const u = (dx * c - dz * s) / L.rx;
    const v = (dx * s + dz * c) / L.rz;
    const e = Math.sqrt(u * u + v * v);
    if (e > 1.6) return e;
    return e * (1 + 0.07 * this.nShore(x * 0.012, z * 0.012));
  }

  /** Every lagoon within `r` of x,z, pushed into `out`. */
  lagoonsNear(x: number, z: number, r: number, out: Lagoon[]): void {
    const C = Config.salt.lagoonCell;
    for (let j = Math.floor((z - r) / C) - 1; j <= Math.floor((z + r) / C) + 1; j++)
      for (let i = Math.floor((x - r) / C) - 1; i <= Math.floor((x + r) / C) + 1; i++) {
        const L = this.lagoon(i, j);
        if (L && !L.home && Math.hypot(L.x - x, L.z - z) < Math.max(L.rx, L.rz) * 1.3 + r)
          out.push(L);
      }
    const H = this.lagoon(0, 0)!;
    if (Math.hypot(H.x - x, H.z - z) < H.rx * 1.3 + r) out.push(H);
  }

  // --- Salt works -----------------------------------------------------------------------------

  /** The salt works of grid cell (i, j), if any. */
  saltWorks(i: number, j: number): Works | null {
    const k = this.key(i, j);
    const hit = this.works.get(k);
    if (hit !== undefined) return hit;
    let w: Works | null = null;
    if (i === 0 && j === 0) {
      // The home works: ahead on the right, in the shallows.
      w = { x: -250, z: 230, hl: 52, hd: 30, yaw: 0.35 };
    } else if (this.cellHash(i, j, 41) < Config.salt.worksChance) {
      const C = Config.salt.worksCell;
      const x = (i + 0.5 + (this.cellHash(i, j, 42) - 0.5) * 0.5) * C;
      const z = (j + 0.5 + (this.cellHash(i, j, 43) - 0.5) * 0.5) * C;
      const hl = 35 + 35 * this.cellHash(i, j, 44);
      const hd = 22 + 18 * this.cellHash(i, j, 45);
      const r = Math.hypot(hl, hd);
      const lg: Lagoon[] = [];
      this.lagoonsNear(x, z, r + 40, lg);
      if (this.roomFor(x, z, r + 50, true) && lg.length === 0)
        w = { x, z, hl, hd, yaw: this.cellHash(i, j, 46) * Math.PI };
    }
    this.works.set(k, w);
    return w;
  }

  /** The works covering x,z (inside its rectangle plus `pad` m), if any. */
  worksAt(x: number, z: number, pad = 0): Works | null {
    const C = Config.salt.worksCell;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const W = this.saltWorks(i, j);
        if (W && this.inRect(W.x, W.z, W.yaw, W.hl + pad, W.hd + pad, x, z)) return W;
      }
    const H = this.saltWorks(0, 0)!;
    return this.inRect(H.x, H.z, H.yaw, H.hl + pad, H.hd + pad, x, z) ? H : null;
  }

  /** Every works within `r` of x,z. */
  worksNear(x: number, z: number, r: number, out: Works[]): void {
    const C = Config.salt.worksCell;
    for (let j = Math.floor((z - r) / C) - 1; j <= Math.floor((z + r) / C) + 1; j++)
      for (let i = Math.floor((x - r) / C) - 1; i <= Math.floor((x + r) / C) + 1; i++) {
        const W = this.saltWorks(i, j);
        if (W && !(i === 0 && j === 0) && Math.hypot(W.x - x, W.z - z) < W.hl + W.hd + r)
          out.push(W);
      }
    const H = this.saltWorks(0, 0)!;
    if (Math.hypot(H.x - x, H.z - z) < H.hl + H.hd + r) out.push(H);
  }

  /** Whether x,z lies in the rectangle centred at cx,cz turned by `yaw` (half extents hl, hd). */
  inRect(
    cx: number,
    cz: number,
    yaw: number,
    hl: number,
    hd: number,
    x: number,
    z: number,
  ): boolean {
    const dx = x - cx;
    const dz = z - cz;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    // Local axes: along = (cos yaw, -sin yaw), across = (sin yaw, cos yaw) in x,z.
    const a = dx * c - dz * s;
    const b = dx * s + dz * c;
    return Math.abs(a) <= hl && Math.abs(b) <= hd;
  }

  // --- The old train --------------------------------------------------------------------------

  /** The train: on open crust off to the right, clear of islands, lagoons and works. */
  private placeTrain(): Site {
    const want = { x: -640, z: 900 };
    for (let k = 0; k < 400; k++) {
      // A widening spiral out from the wanted spot.
      const a = k * 2.39996;
      const d = Math.sqrt(k) * 40;
      const x = want.x + Math.sin(a) * d;
      const z = want.z + Math.cos(a) * d;
      const lg: Lagoon[] = [];
      this.lagoonsNear(x, z, 140, lg);
      const wk: Works[] = [];
      this.worksNear(x, z, 120, wk);
      if (this.roomFor(x, z, 180, true) && lg.length === 0 && wk.length === 0)
        return { x, z, yaw: 1.15, hl: 34, hd: 3, top: Config.salt.crust + TRAIN_TOP };
    }
    return { x: want.x, z: want.z, yaw: 1.15, hl: 34, hd: 3, top: Config.salt.crust + TRAIN_TOP };
  }

  // --- The ground -----------------------------------------------------------------------------

  /** 0 (flooded) .. 1 (dry crust) at x,z, before the islands and lagoons. */
  dryness(x: number, z: number): number {
    const S = Config.salt;
    const n =
      fbm(this.nDry, x * S.dryScale, z * S.dryScale, 3) + 0.22 * this.nDry2(x * 0.009, z * 0.009);
    const t = lerp(0.5, -0.3, S.dry);
    let d = smoothstep(t, t + 0.07, n);
    // The opening run stays flooded: the first view is all mirror.
    d *= smoothstep(S.openRun * 0.55, S.openRun, this.homeRun(x, z));
    // Salt works rake their heaps up in the shallows.
    if (d > 0 && this.worksAt(x, z, 30)) d = 0;
    // The train stands on its own crust.
    const tr = Math.hypot(x - this.train.x, z - this.train.z);
    d = Math.max(d, 1 - smoothstep(90, 150, tr));
    return d;
  }

  /** The flats (salt under water or dry crust) with the lagoons cut into them. */
  private flats(x: number, z: number): number {
    const S = Config.salt;
    const d = this.dryness(x, z);
    let y = lerp(-S.film, S.crust, d);
    const L = this.lagoonAt(x, z);
    if (L) {
      const s = this.lS;
      // The bed deepens toward the middle; a white borax rim stands round the waterline.
      const bed = s < 1 ? -S.film - S.lagoonDepth * Math.pow(1 - s * s, 0.7) : -S.film;
      // The rim rises from the waterline to the crust and falls back to the flats. Eased from
      // the flats' own level, never from 0: a rim of 0 lifted the wet flats just past it to the
      // water's exact height, and the two planes flickered against each other.
      const rise = smoothstep(0.98, 1.04, s) * (1 - smoothstep(1.09, 1.17, s));
      y = s < 1 ? bed : Math.max(y, lerp(-S.film, S.crust, rise));
    }
    return y;
  }

  /** The terrain: flats, lagoons and the islands. */
  height(x: number, z: number): number {
    const f = this.flats(x, z);
    const I = this.islandAt(x, z);
    if (!I) return f;
    const s = this.iS;
    if (s < 1) return Math.max(f, this.islandLand(I, s, x, z));
    // The island's ring of dry salt.
    const S = Config.salt;
    const ring = 1 - smoothstep(1 + S.apron * 0.6, 1 + S.apron, s);
    return Math.max(f, lerp(f, S.crust, ring));
  }

  /** 0..1: how thickly cacti stand at x,z (only on an island's land, thinning at the shore). */
  cactus(x: number, z: number): number {
    const I = this.islandAt(x, z);
    if (!I) return 0;
    const s = this.iS;
    if (s >= 0.95) return 0;
    const n = this.nCactus(x * 0.025, z * 0.025) * 0.7 + this.nCactus(x * 0.08, z * 0.08) * 0.3;
    return smoothstep(-0.35, 0.45, n) * (1 - smoothstep(0.75, 0.95, s)) * Config.salt.cactus;
  }

  /** Soft ground over cacti, salt heaps, the lodge's roof and the train. */
  flightGround(x: number, z: number): number {
    const h = this.height(x, z);
    let g = h;
    if (this.iIsland && this.iS < 1) g = h + Config.salt.canopy * this.cactus(x, z);
    if (this.worksAt(x, z, 2)) g = Math.max(g, MOUND_TOP);
    const Lo = this.lodge;
    if (this.inRect(Lo.x, Lo.z, Lo.yaw, Lo.hl + 3, Lo.hd + 3, x, z)) g = Math.max(g, Lo.top);
    const T = this.train;
    if (this.inRect(T.x, T.z, T.yaw, T.hl + 2, T.hd + 2, x, z)) g = Math.max(g, T.top);
    return g;
  }

  /**
   * Highest soft ground within `r` of x,z (sampled on a ring and the centre): what a ribbon
   * passing there must clear.
   */
  skyline(x: number, z: number, r: number): number {
    let top = this.flightGround(x, z);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      top = Math.max(top, this.flightGround(x + Math.sin(a) * r, z + Math.cos(a) * r));
    }
    return Math.max(top, Config.world.waterLevel);
  }
}
