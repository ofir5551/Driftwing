import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import { createNoise2D, fbm, hash2, type Noise2D } from '../noise';

/**
 * Firefly Bayou's plan (pure): a swamp of black still water and low wooded hammocks. Bayous
 * (channels) wind through the forest on two crossing families of a noise's zero contours, the
 * second fading out in places so creeks narrow and end; open lakes lie where a slow noise
 * rises. On the land a forest of bald cypress and live oak hung with moss, a low fringe of
 * mangrove along the water, and open sawgrass marsh between. Bald cypresses also stand out in
 * the water, gathered into groves in the lakes. Stilt cabins with a lit porch sit on the banks,
 * and now and then an old paddle steamer lies sunk in a lake.
 *
 * Near the spawn, by design: the home channel runs straight-ish ahead (+z) between walls of
 * forest and opens onto Moon Lake, with the Old Cypress on its islet a little right of centre,
 * the home cabin on the channel's left bank, and the home steamer on the lake's right.
 *
 * Every query is a pure function of position, shared by the terrain, the scatter, the flight
 * floor and the wisps. Nothing here is hard: the forest, the cypresses' crowns and the roofs
 * are soft ground the bird glides over.
 */

/** A bald cypress standing in the water: its foot, crown top (m over the water), crown radius. */
export interface Cypress {
  readonly x: number;
  readonly z: number;
  readonly h: number;
  readonly r: number;
  /** 0..1, its tint and lean. */
  readonly t: number;
}

/** A stilt cabin on a bank: its middle, the way its porch faces (toward the water). */
export interface Cabin {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly home: boolean;
}

/** An old paddle steamer sunk in a lake: its middle, heading (bow), list. */
export interface Steamer {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly roll: number;
  readonly home: boolean;
}

/** The Old Cypress on its islet in Moon Lake. */
export interface Giant {
  readonly x: number;
  readonly z: number;
  /** Crown top over the water, crown radius, the islet's radius. */
  readonly top: number;
  readonly r: number;
  readonly islet: number;
}

/** A cabin's roof ridge over the water. */
export const CABIN_TOP = 6.6;
/** Half the cabin's footprint, porch and stilts included (m). */
export const CABIN_HALF = 4.6;
/** Metres a cabin's dock runs out over the water from its porch. */
export const DOCK_LEN = 12;
/** A steamer's half length and half beam (m), its deck house top and its stacks' top. */
export const STEAMER_HL = 17;
export const STEAMER_HD = 6;
export const STEAMER_TOP = 9.5;
export const STACK_TOP = 15;
/** Where the stacks stand along the steamer (m forward of its middle) and apart (m). */
export const STACK_AT = 6.5;
export const STACK_APART = 2.2;

const TAU = Math.PI * 2;

export class BayouLayout {
  readonly seed: number;
  readonly spawn = { x: 0, y: 9, z: 0, yaw: 0 };
  readonly giant: Giant;
  readonly homeCabin: Cabin;
  readonly homeSteamer: Steamer;
  private readonly nChan: Noise2D;
  private readonly nChan2: Noise2D;
  private readonly nMask: Noise2D;
  private readonly nWidth: Noise2D;
  private readonly nLake: Noise2D;
  private readonly nLand: Noise2D;
  private readonly nForest: Noise2D;
  private readonly nGrove: Noise2D;
  private readonly nShore: Noise2D;
  private readonly cypresses = new Map<number, Cypress | null>();
  private readonly cabins = new Map<number, Cabin | null>();
  private readonly steamers = new Map<number, Steamer | null>();
  private ready = false;

  // Scratch of the last `water()` (read before the next query).
  /** Signed distance to the nearest lake's shore (negative in a lake; Infinity far off). */
  wLake = Infinity;
  /** Signed distance to the nearest channel's bank (negative in it). */
  wChan = Infinity;
  /** The first channel family's noise and gradient there (for running along it). */
  cv = 0;
  cgx = 0;
  cgz = 0;
  /** As cv/cgx/cgz for the second family, and which family is the nearer channel (0 or 1). */
  cv2 = 0;
  cgx2 = 0;
  cgz2 = 0;
  cFam = 0;

  constructor(seed: number) {
    this.seed = seed;
    this.nChan = createNoise2D(seed + 701);
    this.nChan2 = createNoise2D(seed + 702);
    this.nMask = createNoise2D(seed + 703);
    this.nWidth = createNoise2D(seed + 704);
    this.nLake = createNoise2D(seed + 705);
    this.nLand = createNoise2D(seed + 706);
    this.nForest = createNoise2D(seed + 707);
    this.nGrove = createNoise2D(seed + 708);
    this.nShore = createNoise2D(seed + 709);
    const B = Config.bayou;
    // The Old Cypress: a little right of the lake's middle (the spawn's right is -x), so the
    // opening ribbon passes it on the left with the moon beyond.
    this.giant = {
      x: -34,
      z: B.homeAhead + 10,
      top: B.giant,
      r: B.giant * 0.36,
      islet: B.islet,
    };
    // The home cabin on the channel's left bank (+x), its porch facing the water, lit.
    const cz = 190;
    this.homeCabin = {
      x: this.homeX(cz) + this.homeHalf(cz) + 1.5,
      z: cz,
      yaw: this.homeHeading(cz) - Math.PI / 2,
      home: true,
    };
    // The home steamer, sunk in the lake's right side, her bow toward the islet.
    this.homeSteamer = {
      x: -170,
      z: B.homeAhead + 70,
      yaw: 1.2,
      roll: 0.07,
      home: true,
    };
    this.ready = true;
  }

  private key(i: number, j: number): number {
    return (i + 32768) * 65536 + (j + 32768);
  }

  /** A stable 0..1 hash for cell (i, j); offset so cells mirrored through 0 differ. */
  private cellHash(i: number, j: number, salt: number): number {
    return hash2(i * 3 + 7001, j * 5 - 3001, this.seed * 31 + salt);
  }

  // --- Water -----------------------------------------------------------------------------------

  /**
   * The home channel's centre line (x) at z: it leaves the spawn straight ahead, then meanders,
   * a long bend and shorter wiggles on it (they grow in from the spawn, so the first view runs
   * true).
   */
  homeX(z: number): number {
    const w = (z * z) / (z * z + 6400);
    return 24 * (1 - Math.cos(z * 0.0072)) - 8 * Math.sin(z * 0.019) * w;
  }

  /** The home channel's half width at z: it breathes, wide pools and narrows. */
  homeHalf(z: number): number {
    const B = Config.bayou;
    return B.homeChannel * (1 + 0.2 * Math.sin(z * 0.023 + 1.3) + 0.09 * Math.sin(z * 0.061 + 0.4));
  }

  /** The home channel's heading (yaw) at z. */
  homeHeading(z: number): number {
    return Math.atan2(this.homeX(z + 1) - this.homeX(z - 1), 2);
  }

  /** Signed distance to the home channel's banks (negative in it), from behind the spawn to the lake. */
  private homeChannel(x: number, z: number): number {
    const B = Config.bayou;
    const z0 = -900;
    const z1 = B.homeAhead - B.homeRadius * 0.6;
    const zz = clamp(z, z0, z1);
    // Across the channel: the horizontal offset, foreshortened by the bend's slope. A ragged
    // edge (roots, fallen limbs, little bays) on top.
    const slope = (this.homeX(zz + 1) - this.homeX(zz - 1)) / 2;
    const dx = (x - this.homeX(zz)) / Math.sqrt(1 + slope * slope);
    const rag = 1.6 * Math.sin(z * 0.13 + x * 0.05) * Math.sin(z * 0.047 - x * 0.11);
    return Math.hypot(dx, z - zz) - this.homeHalf(zz) + rag;
  }

  /** Signed distance to Moon Lake's shore (negative on the water), the islet left out. */
  private homeLake(x: number, z: number): number {
    const B = Config.bayou;
    const R = B.homeRadius;
    const dx = x;
    const dz = z - B.homeAhead;
    const d = Math.hypot(dx, dz);
    if (d > R * 2.2) return d - R * 1.3;
    const a = dx / (R * 1.2);
    const b = dz / R;
    const th = Math.atan2(a, b);
    const f =
      1 + 0.1 * Math.sin(2 * th + 0.9) + 0.06 * Math.sin(3 * th + 2.1) + 0.04 * Math.sin(5 * th);
    return (Math.hypot(a, b) - f) * R;
  }

  /** Distance from x,z to the opening's line (the spawn down the channel to the islet). */
  openingDist(x: number, z: number): number {
    const zz = clamp(z, -60, this.giant.z);
    return (
      Math.abs(
        x -
          (zz < 330
            ? this.homeX(zz)
            : lerp(this.homeX(330), this.giant.x + 40, (zz - 330) / (this.giant.z - 330))),
      ) + Math.abs(z - zz)
    );
  }

  private chanNoise(x: number, z: number): number {
    const f = Config.bayou.chanScale;
    return fbm(this.nChan, x * f, z * f, 2);
  }

  private chanNoise2(x: number, z: number): number {
    const f = Config.bayou.chanScale2;
    return fbm(this.nChan2, x * f + 31.7, z * f - 12.3, 2);
  }

  private lakeNoise(x: number, z: number): number {
    const f = Config.bayou.lakeScale;
    // Sunk round the home channel, so its two walls of forest frame the first view.
    const keep =
      (1 - smoothstep(90, 230, Math.abs(x - this.homeX(clamp(z, -600, 330))))) *
      smoothstep(-700, -450, z) *
      (1 - smoothstep(300, 380, z));
    return fbm(this.nLake, x * f, z * f, 2) + 0.06 * this.nShore(x * 0.006, z * 0.006) - 0.7 * keep;
  }

  /**
   * Signed distance (m) from x,z to the nearest water's edge, negative on the water: the
   * channels (|n| / |grad n| to each family's zero contour, less its half width), the lakes
   * (the lake noise over its threshold, likewise), Moon Lake and the home channel, with the
   * Old Cypress's islet left as land. Leaves `wLake`, `wChan` and the channels' noise.
   */
  water(x: number, z: number): number {
    const B = Config.bayou;
    const e = 4;
    // First family.
    const v = this.chanNoise(x, z);
    const gx = (this.chanNoise(x + e, z) - v) / e;
    const gz = (this.chanNoise(x, z + e) - v) / e;
    const g = Math.max(Math.hypot(gx, gz), 1e-6);
    const w = lerp(B.chanMin, B.chanMax, 0.5 + 0.5 * this.nWidth(x * 6e-4, z * 6e-4));
    const d1 = Math.abs(v) / g - w;
    // Second family, fading out where its mask drops (a creek narrowing to nothing).
    const v2 = this.chanNoise2(x, z);
    const gx2 = (this.chanNoise2(x + e, z) - v2) / e;
    const gz2 = (this.chanNoise2(x, z + e) - v2) / e;
    const g2 = Math.max(Math.hypot(gx2, gz2), 1e-6);
    const mask = smoothstep(-0.35, 0.05, this.nMask(x * 4e-4, z * 4e-4));
    const d2 = Math.abs(v2) / g2 - B.chanMin * 0.85 * mask + (1 - mask) * 12;
    this.cv = v;
    this.cgx = gx;
    this.cgz = gz;
    this.cv2 = v2;
    this.cgx2 = gx2;
    this.cgz2 = gz2;
    this.cFam = d2 < d1 ? 1 : 0;
    let gen = Math.min(d1, d2);
    // The opening keeps clear of other channels: only the home channel crosses the first view.
    if (z > -300 && z < 360) {
      const keep =
        (1 - smoothstep(60, 140, Math.abs(x - this.homeX(z)))) * (1 - smoothstep(300, 360, z));
      if (keep > 0) gen = lerp(gen, Math.max(gen, 30), keep);
    }
    const chan = Math.min(gen, this.homeChannel(x, z));
    // Lakes.
    const lv = this.lakeNoise(x, z) - B.lake;
    let lake: number;
    if (lv < -0.25) lake = 400;
    else {
      const lgx = (this.lakeNoise(x + 8, z) - this.lakeNoise(x - 8, z)) / 16;
      const lgz = (this.lakeNoise(x, z + 8) - this.lakeNoise(x, z - 8)) / 16;
      lake = -lv / Math.max(Math.hypot(lgx, lgz), 1e-5);
    }
    lake = Math.min(lake, this.homeLake(x, z));
    this.wChan = chan;
    this.wLake = lake;
    let d = Math.min(chan, lake);
    // The Old Cypress's islet.
    const G = this.giant;
    const gi = G.islet - Math.hypot(x - G.x, z - G.z);
    if (gi > -40) d = Math.max(d, gi);
    return d;
  }

  /** Along the nearer channel at x,z (after `water`), the way closer to `yaw`. */
  chanHeading(x: number, z: number, yaw: number): number {
    this.water(x, z);
    if (this.homeChannel(x, z) < Math.min(this.wChan, 0) + 2 && z < this.giant.z - 200) {
      const a = Math.atan2(this.homeX(z + 5) - this.homeX(z - 5), 10);
      return Math.cos(a - yaw) >= 0 ? a : a + Math.PI;
    }
    const gx = this.cFam ? this.cgx2 : this.cgx;
    const gz = this.cFam ? this.cgz2 : this.cgz;
    // The contour runs across the gradient.
    const a = Math.atan2(-gz, gx);
    return Math.sin(a) * Math.sin(yaw) + Math.cos(a) * Math.cos(yaw) >= 0 ? a : a + Math.PI;
  }

  /** One Newton step from x,z toward the nearer channel's centre line, into `out`. */
  toCentre(x: number, z: number, out: { x: number; z: number }): void {
    this.water(x, z);
    if (this.homeChannel(x, z) <= this.wChan + 0.01 && z < this.giant.z - 200) {
      out.x = this.homeX(z);
      out.z = z;
      return;
    }
    const v = this.cFam ? this.cv2 : this.cv;
    const gx = this.cFam ? this.cgx2 : this.cgx;
    const gz = this.cFam ? this.cgz2 : this.cgz;
    const g2 = Math.max(gx * gx + gz * gz, 1e-12);
    out.x = x - (v * gx) / g2;
    out.z = z - (v * gz) / g2;
  }

  /** Whether x,z is in a lake (Moon Lake or another), at least `into` m from its shore. */
  inLake(x: number, z: number, into = 0): boolean {
    this.water(x, z);
    return this.wLake < -into;
  }

  // --- The land ----------------------------------------------------------------------------------

  /** 0..1: open sawgrass marsh (low and treeless) rather than wooded hammock. */
  marsh(x: number, z: number): number {
    const n = fbm(this.nForest, x * 0.0021, z * 0.0021, 2);
    const t = lerp(-0.55, 0.35, Config.bayou.marsh);
    // Never round the home channel: its walls are forest from the first view.
    const home = smoothstep(
      70,
      160,
      Math.abs(x - this.homeX(clamp(z, -400, 300))) + Math.max(0, z - 300),
    );
    return (1 - smoothstep(t - 0.12, t + 0.12, n)) * (z < 340 && z > -500 ? home : 1);
  }

  /** The terrain: the beds of the channels and lakes, banks rising to low hammocks. */
  height(x: number, z: number): number {
    return this.heightAt(x, z, this.water(x, z));
  }

  /** `height` given `d = water(x, z)`, just queried (its scratch still fresh). */
  private heightAt(x: number, z: number, d: number): number {
    const B = Config.bayou;
    if (d < 0) {
      // Shelving from the bank to the bed; the lakes a little deeper.
      const deep = this.wLake < this.wChan ? B.bed * 1.25 : B.bed;
      return -0.35 - (deep - 0.35) * smoothstep(0, 12, -d) + 0.15 * this.nLand(x * 0.05, z * 0.05);
    }
    const m = this.marsh(x, z);
    const n = this.nLand(x * 0.009, z * 0.009) * 0.6 + this.nLand(x * 0.031, z * 0.031) * 0.25;
    const top = lerp(B.hammock * (0.75 + 0.6 * n), 0.55 + 0.12 * n, m);
    let y = lerp(-0.35, top, smoothstep(0, B.bank, d));
    // The islet: a low mound round the Old Cypress's foot.
    const G = this.giant;
    const gd = Math.hypot(x - G.x, z - G.z);
    if (gd < G.islet) y = Math.max(y, lerp(-0.35, 1.6, smoothstep(0, G.islet * 0.6, G.islet - gd)));
    return y;
  }

  /** 0..1: how thickly the forest stands at x,z (0 on the water, the marsh, cabins' clearings). */
  forest(x: number, z: number): number {
    return this.forestAt(x, z, this.water(x, z));
  }

  private forestAt(x: number, z: number, d: number): number {
    if (d < 0) return 0;
    const f = (1 - this.marsh(x, z)) * smoothstep(0.3, 3, d);
    if (f <= 0) return 0;
    return f * this.clearing(x, z);
  }

  /** 0 at a cabin (its clearing), 1 away from any. */
  private clearing(x: number, z: number): number {
    if (!this.ready) return 1;
    const C = this.cabinNear(x, z, 20);
    if (!C) return 1;
    return smoothstep(11, 19, Math.hypot(x - C.x, z - C.z));
  }

  /**
   * How tall the forest's canopy stands at x,z (m over its ground): a low mangrove fringe along
   * the water rising to the cypress and oak inland, thinning with the forest's density.
   */
  canopy(x: number, z: number): number {
    const d = this.water(x, z);
    return this.canopyAt(x, z, d, this.forestAt(x, z, d));
  }

  private canopyAt(x: number, z: number, d: number, f: number): number {
    if (f <= 0) return 0;
    const B = Config.bayou;
    const n = 0.88 + 0.2 * this.nGrove(x * 0.02, z * 0.02);
    return f * lerp(B.fringe, B.canopy * n, smoothstep(8, 30, d)) * smoothstep(0.5, 4.5, d);
  }

  // --- Cypresses in the water ------------------------------------------------------------------

  /** The cypress of grid cell (i, j) standing in the water, if any. Cached. */
  cypress(i: number, j: number): Cypress | null {
    const k = this.key(i, j);
    const hit = this.cypresses.get(k);
    if (hit !== undefined) return hit;
    const B = Config.bayou;
    const C = B.cypressCell;
    let cy: Cypress | null = null;
    const x = (i + 0.2 + 0.6 * this.cellHash(i, j, 11)) * C;
    const z = (j + 0.2 + 0.6 * this.cellHash(i, j, 12)) * C;
    const grove = this.grove(x, z);
    // Groves gather the trees; elsewhere one stands alone now and then (fewer on Moon Lake,
    // whose open water belongs to the opening's view of the Old Cypress).
    const lone = Math.hypot(x / 1.2, z - B.homeAhead) < B.homeRadius ? 0.0025 : 0.008;
    const chance = grove > 0 ? 0.15 + 0.75 * grove : lone;
    if (this.cellHash(i, j, 13) < chance) {
      const d = this.water(x, z);
      const G = this.giant;
      const clear =
        d < -7 &&
        this.openingDist(x, z) > 48 &&
        Math.hypot(x - G.x, z - G.z) > G.islet + 26 &&
        this.steamerNear(x, z, STEAMER_HL + 14) === null &&
        this.cabinNear(x, z, 26) === null;
      if (clear) {
        const t = this.cellHash(i, j, 14);
        const h = 13 + 10 * t * t + 2 * this.cellHash(i, j, 15);
        cy = { x, z, h, r: h * 0.3, t: this.cellHash(i, j, 16) };
      }
    }
    this.cypresses.set(k, cy);
    return cy;
  }

  /** 0..1: how far x,z is inside a grove (cypresses gathered in the open water). */
  grove(x: number, z: number): number {
    const B = Config.bayou;
    let g = smoothstep(B.groves, B.groves + 0.2, this.nGrove(x * B.groveScale, z * B.groveScale));
    // Moon Lake's far right holds a grove in sight of the opening.
    const G = this.giant;
    if (x < G.x - 50 && z > G.z - 40 && z < G.z + 220) g = Math.max(g, 0.7);
    return g;
  }

  /** Every cypress standing in the water within `r` of x,z, pushed into `out`. */
  cypressesNear(x: number, z: number, r: number, out: Cypress[]): void {
    const C = Config.bayou.cypressCell;
    for (let j = Math.floor((z - r) / C) - 1; j <= Math.floor((z + r) / C); j++)
      for (let i = Math.floor((x - r) / C) - 1; i <= Math.floor((x + r) / C); i++) {
        const c = this.cypress(i, j);
        if (c && Math.hypot(c.x - x, c.z - z) < r + c.r) out.push(c);
      }
  }

  /** The highest cypress crown (or the Old Cypress's) over x,z, or 0. */
  crown(x: number, z: number): number {
    const C = Config.bayou.cypressCell;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    let top = 0;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const c = this.cypress(i, j);
        if (!c) continue;
        const d = Math.hypot(x - c.x, z - c.z);
        if (d < c.r) top = Math.max(top, c.h * (1 - 0.3 * (d / c.r) ** 2));
      }
    const G = this.giant;
    const gd = Math.hypot(x - G.x, z - G.z);
    if (gd < G.r) top = Math.max(top, G.top * (1 - 0.32 * (gd / G.r) ** 2));
    return top;
  }

  // --- Cabins ------------------------------------------------------------------------------------

  /** The stilt cabin of grid cell (i, j), if any: on a bank, its porch to the water. Cached. */
  cabin(i: number, j: number): Cabin | null {
    const k = this.key(i, j);
    const hit = this.cabins.get(k);
    if (hit !== undefined) return hit;
    this.cabins.set(k, null); // guards the search's own queries
    const B = Config.bayou;
    const C = B.cabinCell;
    let cab: Cabin | null = null;
    if (i === 0 && j === 0) cab = this.homeCabin;
    else if (this.cellHash(i, j, 31) < B.cabinChance) {
      const cx = (i + 0.5) * C;
      const cz = (j + 0.5) * C;
      // A widening spiral from the cell's middle to the first bank with room.
      for (let n = 0; n < 60 && !cab; n++) {
        const a = n * 2.39996 + this.cellHash(i, j, 32) * TAU;
        const r = Math.sqrt(n) * 30;
        const x = cx + Math.sin(a) * r;
        const z = cz + Math.cos(a) * r;
        if (Math.floor(x / C) !== i || Math.floor(z / C) !== j) continue;
        const d = this.water(x, z);
        if (d < -1 || d > 2.5) continue;
        if (this.openingDist(x, z) < 90 || Math.hypot(x, z - B.homeAhead) < B.homeRadius * 1.6)
          continue;
        // The water's side: down the distance's gradient.
        const gx = this.water(x + 3, z) - this.water(x - 3, z);
        const gz = this.water(x, z + 3) - this.water(x, z - 3);
        const gl = Math.hypot(gx, gz);
        if (gl < 0.5) continue;
        const yaw = Math.atan2(-gx, -gz);
        // Open water ahead of the porch for the dock and a view.
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        if (this.water(x + fx * (DOCK_LEN + 6), z + fz * (DOCK_LEN + 6)) > -4) continue;
        cab = { x: x + fx * 2, z: z + fz * 2, yaw, home: false };
      }
    }
    this.cabins.set(k, cab);
    return cab;
  }

  /** The cabin within `r` of x,z, if any (the nearest of the cells round it). */
  cabinNear(x: number, z: number, r: number): Cabin | null {
    const C = Config.bayou.cabinCell;
    let best: Cabin | null = null;
    let bd = r;
    for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++)
      for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) {
        const c = this.cabin(i, j);
        if (!c) continue;
        const d = Math.hypot(c.x - x, c.z - z);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
    const H = this.homeCabin;
    const hd = Math.hypot(H.x - x, H.z - z);
    if (hd < bd) best = H;
    return best;
  }

  /** Every cabin within `r` of x,z. */
  cabinsNear(x: number, z: number, r: number, out: Cabin[]): void {
    const C = Config.bayou.cabinCell;
    for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++)
      for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) {
        const c = this.cabin(i, j);
        if (c && Math.hypot(c.x - x, c.z - z) < r) out.push(c);
      }
  }

  // --- Steamers ---------------------------------------------------------------------------------

  /** The steamer sunk in a lake of grid cell (i, j), if any. Cached. */
  steamer(i: number, j: number): Steamer | null {
    const k = this.key(i, j);
    const hit = this.steamers.get(k);
    if (hit !== undefined) return hit;
    this.steamers.set(k, null);
    const B = Config.bayou;
    const C = B.steamerCell;
    let st: Steamer | null = null;
    if (i === 0 && j === 0) st = this.homeSteamer;
    else if (this.cellHash(i, j, 41) < B.steamerChance) {
      const cx = (i + 0.5) * C;
      const cz = (j + 0.5) * C;
      for (let n = 0; n < 120 && !st; n++) {
        const a = n * 2.39996 + this.cellHash(i, j, 42) * TAU;
        const r = Math.sqrt(n) * 60;
        const x = cx + Math.sin(a) * r;
        const z = cz + Math.cos(a) * r;
        if (Math.floor(x / C) !== i || Math.floor(z / C) !== j) continue;
        // In a lake, well clear of its shore all along the hull.
        const yaw = this.cellHash(i, j, 43) * Math.PI * 2;
        const fx = Math.sin(yaw) * STEAMER_HL;
        const fz = Math.cos(yaw) * STEAMER_HL;
        if (!this.inLake(x, z, 30) || !this.inLake(x + fx, z + fz, 18)) continue;
        if (!this.inLake(x - fx, z - fz, 18)) continue;
        if (Math.hypot(x, z - B.homeAhead) < B.homeRadius * 2) continue;
        st = { x, z, yaw, roll: (this.cellHash(i, j, 44) - 0.5) * 0.2, home: false };
      }
    }
    this.steamers.set(k, st);
    return st;
  }

  /** The steamer within `r` of x,z, if any. */
  steamerNear(x: number, z: number, r: number): Steamer | null {
    const C = Config.bayou.steamerCell;
    const H = this.homeSteamer;
    if (Math.hypot(H.x - x, H.z - z) < r) return H;
    for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++)
      for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) {
        if (i === 0 && j === 0) continue;
        const s = this.steamer(i, j);
        if (s && Math.hypot(s.x - x, s.z - z) < r) return s;
      }
    return null;
  }

  /** Every steamer within `r` of x,z (the home one included). */
  steamersNear(x: number, z: number, r: number, out: Steamer[]): void {
    const C = Config.bayou.steamerCell;
    for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++)
      for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) {
        const s = this.steamer(i, j);
        if (s && Math.hypot(s.x - x, s.z - z) < r) out.push(s);
      }
  }

  /** Height of a steamer's soft top over x,z (its deck house, its stacks), or -Infinity. */
  private steamerTop(S: Steamer, x: number, z: number): number {
    const dx = x - S.x;
    const dz = z - S.z;
    const fx = Math.sin(S.yaw);
    const fz = Math.cos(S.yaw);
    const a = dx * fx + dz * fz; // along, toward the bow
    const b = dx * fz - dz * fx; // across
    if (Math.abs(a) > STEAMER_HL + 3 || Math.abs(b) > STEAMER_HD + 3) return -Infinity;
    let top = STEAMER_TOP;
    if (Math.abs(a - STACK_AT) < 1.8 && Math.abs(Math.abs(b) - STACK_APART) < 1.8) top = STACK_TOP;
    return top;
  }

  // --- The flight floor ------------------------------------------------------------------------

  /**
   * Soft ground: the terrain under the forest's canopy, the cypresses' crowns over the water,
   * the cabins' roofs and the steamers.
   */
  flightGround(x: number, z: number): number {
    const d = this.water(x, z);
    const h = this.heightAt(x, z, d);
    let g = h;
    if (d > 0) g = h + this.canopyAt(x, z, d, this.forestAt(x, z, d));
    g = Math.max(g, this.crown(x, z));
    const C = this.cabinNear(x, z, 14);
    if (C) {
      const dx = x - C.x;
      const dz = z - C.z;
      if (Math.abs(dx) < CABIN_HALF + 2 && Math.abs(dz) < CABIN_HALF + 2)
        g = Math.max(g, CABIN_TOP);
    }
    const S = this.steamerNear(x, z, STEAMER_HL + 6);
    if (S) g = Math.max(g, this.steamerTop(S, x, z));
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
