import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { Spawn } from '../../levels/World';
import { createNoise2D, fbm, hash2, type Noise2D } from '../noise';

export type SiteKind = 'arch' | 'spire' | 'wreck' | 'house' | 'temple' | 'bones';

/** A landmark standing on the sea floor: `y` is its foot, `yaw` its long axis. */
export interface Site {
  readonly kind: SiteKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  /** Height (m) of a spire; the size of the rest is fixed (see the constants below). */
  readonly h: number;
  /** 0..1, its own number. */
  readonly n: number;
  readonly home: boolean;
}

/** A pod: a mother, her calf and sometimes a third whale, swimming one wide circle. */
export interface Pod {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
  /** +1: the way yaw grows. */
  readonly turn: 1 | -1;
  readonly phase: number;
  readonly count: number;
  readonly i: number;
  readonly j: number;
}

/** A lantern jellyfish: its bell's rim, radius and how it hangs in the water. */
export interface Jelly {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
  readonly n: number;
}

export interface WhalePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Half its length (m). */
  half: number;
}

/** The reef arch: a half ring of rock across its own yaw. */
export const ARCH_R = 34;
export const ARCH_TUBE = 8.5;
/** The galleon's hull (half sizes along, up, across) and how far she leans (rad). */
export const HULL = { a: 33, v: 12, h: 9.5, lean: 0.3 } as const;
/** The undersea house: a dome, three pods round it, joined by passages. */
export const HOUSE = { dome: 13, lift: 15, pod: 8, out: 29, pods: 3 } as const;
/** The drowned temple: two rows of columns with an open nave between them. */
export const TEMPLE = { nave: 13, row: 3.4, half: 36, top: 27 } as const;
/** The great whale's bones: ribs like a vault over the silt. */
export const BONES = { r: 15, half: 34, top: 21 } as const;
/** A grown whale's half length and girth (m), and the calf's share of it. */
export const WHALE = { half: 16.5, girth: 4.4, calf: 0.46 } as const;

/** How far (m) a landmark reaches from its middle, for the queries round it. */
const SITE_REACH = 60;

const boxDist = (x: number, y: number, z: number, hx: number, hy: number, hz: number): number => {
  const dx = Math.abs(x) - hx;
  const dy = Math.abs(y) - hy;
  const dz = Math.abs(z) - hz;
  return (
    Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) +
    Math.min(Math.max(dx, dy, dz), 0)
  );
};

/** Distance from (a, v, h) to the segment along `a` from a0 to a1 at height v0, h 0. */
const rod = (a: number, v: number, h: number, a0: number, a1: number, v0: number): number =>
  Math.hypot(a - clamp(a, a0, a1), v - v0, h);

/** A spire comes in two shapes, by its own number. */
export const spireShape = (n: number): 0 | 1 => (n < 0.5 ? 0 : 1);
const SPIRE_N = [0.21, 0.68] as const;

/** A spire's radius at height v: shelves stacked unevenly, a broad foot, a blunt crown. */
export function spireRadius(v: number, h: number, shape: 0 | 1): number {
  const t = clamp(v / h, 0, 1);
  const n = SPIRE_N[shape];
  const body = lerp(19, 9.5, t ** 0.8) + 9 * (1 - smoothstep(0, 0.22, t));
  const shelf = 2.6 * Math.sin(t * 17 + n * 20) + 1.7 * Math.sin(t * 31 + n * 47);
  return (body + shelf * (1 - t * 0.4)) * (1 - smoothstep(0.93, 1.02, t) * 0.75);
}

/** Signed distance (m) from a point to a landmark's solid parts (< 0 inside). */
export function siteDist(s: Site, x: number, y: number, z: number): number {
  const dx = x - s.x;
  const dz = z - s.z;
  const v = y - s.y;
  const sn = Math.sin(s.yaw);
  const cs = Math.cos(s.yaw);
  const a = dx * sn + dz * cs;
  const h = dx * cs - dz * sn;
  switch (s.kind) {
    case 'arch':
      return Math.hypot(Math.hypot(h, v) - ARCH_R, a) - ARCH_TUBE;
    case 'spire': {
      const side = (Math.hypot(dx, dz) - spireRadius(v, s.h, spireShape(s.n))) * 0.85;
      return Math.max(side, v - s.h);
    }
    case 'wreck': {
      // Leaning over on her side, half sunk in the silt.
      const c = Math.cos(HULL.lean);
      const n = Math.sin(HULL.lean);
      const vv = (v - 6) * c - h * n;
      const hh = (v - 6) * n + h * c;
      const k = Math.hypot(a / HULL.a, vv / HULL.v, hh / HULL.h);
      return (k - 1) * HULL.h;
    }
    case 'house': {
      let d = Math.hypot(a, v - HOUSE.lift, h) - HOUSE.dome;
      for (let k = 0; k < HOUSE.pods; k++) {
        const t = (k / HOUSE.pods) * Math.PI * 2;
        const u = a * Math.cos(t) + h * Math.sin(t);
        const w = h * Math.cos(t) - a * Math.sin(t);
        d = Math.min(
          d,
          Math.hypot(u - HOUSE.out, v - HOUSE.lift + 2, w) - HOUSE.pod,
          rod(u, v, w, 0, HOUSE.out, HOUSE.lift - 2) - 3,
        );
      }
      return d;
    }
    case 'temple': {
      const row = TEMPLE.nave + TEMPLE.row;
      return boxDist(
        a,
        v - TEMPLE.top / 2,
        Math.abs(h) - row,
        TEMPLE.half,
        TEMPLE.top / 2,
        TEMPLE.row,
      );
    }
    case 'bones':
      // Only the spine and the skull are solid: the ribs are a vault to fly through.
      return Math.min(
        rod(a, v, h, -BONES.half, BONES.half, BONES.top) - 1.6,
        Math.hypot(a - BONES.half - 9, (v - 8) * 1.2, h) - 8.5,
      );
  }
}

/** What stands on each step of the land: each kind and the share of the landmarks it takes. */
type Mix = readonly (readonly [SiteKind, number])[];
const ON_REEF: Mix = [
  ['arch', 0.55],
  ['spire', 0.45],
];
const ON_TERRACE: Mix = [
  ['house', 0.4],
  ['wreck', 0.28],
  ['spire', 0.16],
  ['temple', 0.16],
];
const IN_DEEP: Mix = [
  ['temple', 0.28],
  ['wreck', 0.24],
  ['bones', 0.2],
  ['house', 0.14],
  ['spire', 0.14],
];
const pick = (mix: Mix, roll: number): SiteKind => {
  let left = roll;
  for (const [kind, share] of mix) if ((left -= share) < 0) return kind;
  return mix[0][0];
};

const KEY = 1 << 20;
const cellKey = (i: number, j: number): number => (i + KEY / 2) * KEY + (j + KEY / 2);

/** A small cache of per-cell plans, emptied when it has grown large. */
export class Cells<T> {
  private readonly map = new Map<number, T>();
  constructor(private readonly make: (i: number, j: number) => T) {}
  get(i: number, j: number): T {
    const k = cellKey(i, j);
    let v = this.map.get(k);
    if (v === undefined) {
      if (this.map.size > 3000) this.map.clear();
      this.map.set(k, (v = this.make(i, j)));
    }
    return v;
  }
}

/**
 * Whalesong Deep's plan (pure). The whole flight is under water: the sea's surface lies at
 * `Config.deep.surface`, and the land under it stands in three steps, sunlit reef tops, a
 * terrace of kelp half way down, and the abyss, with walls between them. On it stand landmarks
 * (at most one per cell), over it swim pods of whales on wide circles, and in the deep water
 * hang jellyfish. All that is solid is one signed distance (`solid`), the ground included, so
 * steering, glances, the camera and the wisps ask one question in every direction.
 */
export class DeepLayout {
  readonly spawn: Spawn = { x: 0, y: 200, z: 0, yaw: 0 };
  readonly homeArch: Site;
  /** The first thing met in the deep, its lamps lit in the dark under the drop-off. */
  readonly homeHouse: Site;
  readonly homePod: Pod;
  /** Seconds: where the pods are on their circles (set by the World each frame). */
  time = 0;
  private readonly plan: Noise2D;
  private readonly roll: Noise2D;
  private readonly kelpN: Noise2D;
  private readonly sites: Cells<Site | null>;
  private readonly pods: Cells<Pod | null>;
  private readonly blooms: Cells<readonly Jelly[]>;
  private readonly nearSites: Site[] = [];
  private readonly nearPods: Pod[] = [];
  private readonly nearJellies: Jelly[] = [];
  private readonly pose: WhalePose = { x: 0, y: 0, z: 0, yaw: 0, half: 0 };

  constructor(readonly seed: number) {
    this.plan = createNoise2D(seed + 960);
    this.roll = createNoise2D(seed + 961);
    this.kelpN = createNoise2D(seed + 962);
    this.homeArch = {
      kind: 'arch',
      x: 0,
      y: this.height(0, 300) - 3,
      z: 300,
      yaw: 0.06,
      h: 0,
      n: 0.4,
      home: true,
    };
    const hx = -48;
    const hz = 850;
    const hy = this.height(hx, hz) - 1;
    this.homeHouse = { kind: 'house', x: hx, y: hy, z: hz, yaw: 2.4, h: 0, n: 0.4, home: false };
    // The opening's whales swim over the reef just under the surface, dark against its light.
    this.homePod = { x: 52, y: 219, z: 178, r: 112, turn: 1, phase: -1.05, count: 2, i: 0, j: 0 };
    this.sites = new Cells((i, j) => this.placeSite(i, j));
    this.pods = new Cells((i, j) => this.placePod(i, j));
    this.blooms = new Cells((i, j) => this.placeBloom(i, j));
  }

  // --- The land -----------------------------------------------------------------------------

  /** The noise that lays the land out: high over reef, low over the abyss. */
  lay(x: number, z: number): number {
    const S = Config.deep.scale;
    const n = fbm(this.plan, x * S + 3.7, z * S - 1.9, 3, 0.36);
    // Home by hand: reef from behind the spawn to the arch, then the drop-off into the deep.
    const w = 1 - smoothstep(420, 760, Math.hypot(x, (z - 260) * 0.82));
    if (w <= 0) return n;
    const edge = z + 34 * Math.sin(x / 71) + 17 * Math.sin(x / 29 + 1) - 352;
    const home = 0.42 - 0.95 * smoothstep(-34, 250, edge) + this.roll(x / 90, z / 90) * 0.03;
    return lerp(n, home, w);
  }

  /** Height of the sea floor. */
  height(x: number, z: number): number {
    const D = Config.deep;
    const n = this.lay(x, z);
    const low = smoothstep(D.lowerWall[0], D.lowerWall[1], n);
    const high = smoothstep(D.upperWall[0], D.upperWall[1], n);
    const roll = fbm(this.roll, x / 150, z / 150, 2);
    // The reef's crown is knobbed with coral heads; the abyss is swept into long low swells.
    // The opening's own lane over the reef is left smooth.
    const lane = smoothstep(46, 20, Math.abs(x)) * smoothstep(400, 340, Math.abs(z));
    const knobs = smoothstep(0.12, 0.8, this.roll(x / 44 + 9, z / 44)) * (1 - lane);
    return (
      D.abyss +
      (D.terrace - D.abyss) * low +
      (D.reef - D.terrace) * high +
      roll * (6 + 3 * low) +
      knobs * 9 * high
    );
  }

  /** 0..1: how thickly kelp stands at x,z (on the terrace only). */
  kelp(x: number, z: number, h = this.height(x, z)): number {
    const D = Config.deep;
    const band =
      smoothstep(D.terrace - 26, D.terrace - 8, h) *
      (1 - smoothstep(D.terrace + 16, D.terrace + 34, h));
    if (band <= 0) return 0;
    return band * smoothstep(-0.12, 0.3, this.kelpN(x / 210, z / 210));
  }

  /** 0..1: how thickly things grow at x,z, in patches (coral gardens, groves in the dark). */
  garden(x: number, z: number): number {
    return smoothstep(-0.15, 0.4, fbm(this.kelpN, x / 74 + 40, z / 74 - 13, 2));
  }

  /** 0 in the abyss, 1 on the reef tops. */
  shallow(h: number): number {
    const D = Config.deep;
    return clamp((h - D.abyss) / (D.reef - D.abyss), 0, 1);
  }

  // --- Landmarks ----------------------------------------------------------------------------

  private placeSite(i: number, j: number): Site | null {
    const D = Config.deep;
    if (Math.abs(i) <= 0 && j <= 0 && j >= -1) return null; // the spawn's own water
    if (i === 0 && j === 1) return this.homeArch;
    if (i === 0 && j === 2) return this.homeHouse;
    const h = (n: number): number => hash2(i + 83, j - 61, this.seed + 970 + n);
    if (h(0) > D.landmarks) return null;
    // Try a few spots in the cell for level ground (an arch or a spire minds less).
    for (let k = 0; k < 6; k++) {
      const x = (i + (h(10 + k) - 0.5) * 0.62) * D.cell;
      const z = (j + (h(20 + k) - 0.5) * 0.62) * D.cell;
      const y = this.height(x, z);
      const e = 26;
      const tilt = Math.max(
        Math.abs(this.height(x + e, z) - y),
        Math.abs(this.height(x - e, z) - y),
        Math.abs(this.height(x, z + e) - y),
        Math.abs(this.height(x, z - e) - y),
      );
      if (tilt > (k < 4 ? 7 : 11)) continue;
      const s = this.shallow(y);
      const roll = h(1);
      const kind = pick(s > 0.75 ? ON_REEF : s > 0.3 ? ON_TERRACE : IN_DEEP, roll);
      const top = D.surface - 17 - 14 * h(4);
      return {
        kind,
        x,
        y: y - (kind === 'arch' ? 3 : kind === 'spire' ? 4 : 1),
        z,
        yaw: h(3) * Math.PI * 2,
        // Off the reef a spire nearly reaches the light; in the abyss it stands lower.
        h: s > 0.3 ? top - y : 90 + 50 * h(4),
        n: h(5),
        home: false,
      };
    }
    return null;
  }

  /** The landmark of a grid cell, if it has one. */
  siteAt(i: number, j: number): Site | null {
    return this.sites.get(i, j);
  }

  /** The landmarks within `radius` of (x, z), into `out` (cleared first). */
  sitesNear(x: number, z: number, radius: number, out: Site[]): Site[] {
    out.length = 0;
    const S = Config.deep.cell;
    const i1 = Math.round((x + radius) / S);
    const j1 = Math.round((z + radius) / S);
    for (let j = Math.round((z - radius) / S); j <= j1; j++)
      for (let i = Math.round((x - radius) / S); i <= i1; i++) {
        const s = this.sites.get(i, j);
        if (s && Math.hypot(s.x - x, s.z - z) < radius) out.push(s);
      }
    return out;
  }

  // --- Whales -------------------------------------------------------------------------------

  private placePod(i: number, j: number): Pod | null {
    const D = Config.deep;
    if (i === 0 && j === 0) return this.homePod;
    const h = (n: number): number => hash2(i + 47, j - 29, this.seed + 1000 + n);
    if (h(0) > D.pods) return null;
    const x = (i + (h(1) - 0.5) * 0.4) * D.podCell;
    const z = (j + (h(2) - 0.5) * 0.4) * D.podCell;
    const r = 105 + 70 * h(3);
    // They swim clear of whatever stands under (or over) their whole way round.
    let top = 0;
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * Math.PI * 2;
      const px = x + Math.sin(a) * r;
      const pz = z + Math.cos(a) * r;
      for (const w of [-14, 0, 14])
        top = Math.max(top, this.height(px + Math.sin(a) * w, pz + Math.cos(a) * w));
      for (const s of this.sitesNear(px, pz, SITE_REACH + 20, this.nearSites)) {
        const tall = s.kind === 'arch' ? ARCH_R + ARCH_TUBE : s.kind === 'spire' ? s.h : HULL.a;
        if (Math.hypot(s.x - px, s.z - pz) < 58) top = Math.max(top, s.y + tall);
      }
    }
    const lowest = top + 19;
    const highest = D.surface - 21;
    if (lowest > highest) return null;
    const y = lerp(lowest, highest, 0.25 + 0.75 * h(4));
    const count = h(5) < 0.4 ? 3 : 2;
    return { x, y, z, r, turn: h(6) < 0.5 ? 1 : -1, phase: h(7) * Math.PI * 2, count, i, j };
  }

  /** The pods whose circles come within `radius` of (x, z), into `out` (cleared first). */
  podsNear(x: number, z: number, radius: number, out: Pod[]): Pod[] {
    out.length = 0;
    const S = Config.deep.podCell;
    const R = radius + 180;
    const i1 = Math.round((x + R) / S);
    const j1 = Math.round((z + R) / S);
    for (let j = Math.round((z - R) / S); j <= j1; j++)
      for (let i = Math.round((x - R) / S); i <= i1; i++) {
        const p = this.pods.get(i, j);
        if (p && Math.hypot(p.x - x, p.z - z) < radius + p.r + 20) out.push(p);
      }
    return out;
  }

  /** Where whale `k` of a pod is now (0: the mother, 1: her calf at her side, 2: another). */
  whale(p: Pod, k: number, out: WhalePose, time = this.time): WhalePose {
    const back = k === 1 ? 5 : k === 2 ? 46 : 0;
    const r = p.r + (k === 1 ? -11 : k === 2 ? 9 : 0);
    const a = p.phase + p.turn * ((time * Config.deep.whaleSpeed - back) / p.r);
    out.x = p.x + Math.sin(a) * r;
    out.z = p.z + Math.cos(a) * r;
    out.y = p.y + 2.2 * Math.sin(time * 0.21 + k * 1.7 + p.phase) + (k === 1 ? 3 : 0);
    out.yaw = a + (p.turn * Math.PI) / 2;
    out.half = WHALE.half * (k === 1 ? WHALE.calf : k === 2 ? 0.86 : 1);
    return out;
  }

  /** Signed distance to the nearest whale now. */
  whaleDist(x: number, y: number, z: number): number {
    let d = Infinity;
    for (const p of this.podsNear(x, z, 40, this.nearPods))
      for (let k = 0; k < p.count; k++) {
        const w = this.whale(p, k, this.pose);
        const dx = x - w.x;
        const dz = z - w.z;
        const a = dx * Math.sin(w.yaw) + dz * Math.cos(w.yaw);
        const h = dx * Math.cos(w.yaw) - dz * Math.sin(w.yaw);
        const g = WHALE.girth * (w.half / WHALE.half);
        d = Math.min(d, rod(a, y - w.y, h, -w.half * 0.8, w.half * 0.86, 0) - g);
      }
    return d;
  }

  /** Distance to the nearest pod's whole way round: a ribbon keeps off it, wherever they are. */
  podPathDist(x: number, y: number, z: number): number {
    let d = Infinity;
    for (const p of this.podsNear(x, z, 40, this.nearPods))
      d = Math.min(d, Math.hypot(Math.hypot(x - p.x, z - p.z) - p.r, y - p.y) - WHALE.girth);
    return d;
  }

  // --- Jellyfish ----------------------------------------------------------------------------

  private placeBloom(i: number, j: number): readonly Jelly[] {
    const D = Config.deep;
    const h = (n: number): number => hash2(i + 71, j - 43, this.seed + 1030 + n);
    const out: Jelly[] = [];
    if (h(0) > D.jellies) return out;
    const n = 3 + Math.floor(h(1) * 5);
    for (let k = 0; k < n; k++) {
      const x = (i + h(10 + k)) * D.jellyCell;
      const z = (j + h(30 + k)) * D.jellyCell;
      if (Math.hypot(x, z - 150) < 330) continue; // the opening belongs to the whales
      const g = this.height(x, z);
      const lo = g + 32;
      const hi = Math.min(D.surface - 62, g + 135);
      if (hi < lo) continue; // too shallow over the reef
      const r = 3.6 + 5.4 * h(50 + k) ** 2;
      out.push({ x, y: lerp(lo, hi, h(70 + k)), z, r, n: h(90 + k) });
    }
    return out;
  }

  /** The jellyfish of the cells within `radius` of (x, z), into `out` (cleared first). */
  jelliesNear(x: number, z: number, radius: number, out: Jelly[]): Jelly[] {
    out.length = 0;
    const S = Config.deep.jellyCell;
    const i1 = Math.floor((x + radius) / S);
    const j1 = Math.floor((z + radius) / S);
    for (let j = Math.floor((z - radius) / S); j <= j1; j++)
      for (let i = Math.floor((x - radius) / S); i <= i1; i++)
        for (const b of this.blooms.get(i, j))
          if (Math.hypot(b.x - x, b.z - z) < radius) out.push(b);
    return out;
  }

  /** The jellyfish whose bell a bird at (x, y, z) has landed on, or null. */
  bellAt(x: number, y: number, z: number): Jelly | null {
    for (const b of this.jelliesNear(x, z, 12, this.nearJellies)) {
      const up = y - b.y;
      const dome = b.r * 0.75 + Config.deep.bellSpring;
      if (up < -1 || up > dome) continue;
      if (Math.hypot(x - b.x, z - b.z) < b.r + 1) return b;
    }
    return null;
  }

  /** Distance to the nearest jellyfish, its trailing arms included. */
  jellyDist(x: number, y: number, z: number): number {
    let d = Infinity;
    for (const b of this.jelliesNear(x, z, 34, this.nearJellies)) {
      const v = y - clamp(y, b.y - b.r * 3, b.y + b.r * 0.6);
      d = Math.min(d, Math.hypot(x - b.x, v, z - b.z) - b.r);
    }
    return d;
  }

  // --- What is solid ------------------------------------------------------------------------

  /** Distance to the ground: the height over it, leaned by its slope (true near a wall). */
  groundDist(x: number, y: number, z: number): number {
    const h = this.height(x, z);
    const up = y - h;
    if (up > 130) return up * 0.5;
    const e = 3;
    const sx = (this.height(x + e, z) - h) / e;
    const sz = (this.height(x, z + e) - h) / e;
    return up / Math.sqrt(1 + sx * sx + sz * sz);
  }

  /** Signed distance (m) to the nearest landmark, for points up to `reach` m from it. */
  siteDist(x: number, y: number, z: number, reach = 30): number {
    let d = Infinity;
    for (const s of this.sitesNear(x, z, SITE_REACH + reach, this.nearSites))
      d = Math.min(d, siteDist(s, x, y, z));
    return d;
  }

  /** Signed distance (m) to anything solid: the ground, the landmarks, the whales. */
  solid(x: number, y: number, z: number): number {
    return Math.min(this.groundDist(x, y, z), this.siteDist(x, y, z), this.whaleDist(x, y, z));
  }

  /** Which way is out: the gradient of `solid`, into `out` (unit; up where it is flat). */
  normal(x: number, y: number, z: number, out: { x: number; y: number; z: number }): void {
    const e = 0.6;
    const nx = this.solid(x + e, y, z) - this.solid(x - e, y, z);
    const ny = this.solid(x, y + e, z) - this.solid(x, y - e, z);
    const nz = this.solid(x, y, z + e) - this.solid(x, y, z - e);
    const l = Math.hypot(nx, ny, nz);
    if (!(l > 1e-6) || l === Infinity) {
      out.x = out.z = 0;
      out.y = 1;
      return;
    }
    out.x = nx / l;
    out.y = ny / l;
    out.z = nz / l;
  }

  /** Move a point out until it is `margin` clear; `out` gets the last way it was pushed. */
  push(
    p: { x: number; y: number; z: number },
    margin: number,
    out: { x: number; y: number; z: number },
  ): void {
    for (let i = 0; i < 5; i++) {
      const d = this.solid(p.x, p.y, p.z);
      if (!(d < margin)) return;
      this.normal(p.x, p.y, p.z, out);
      const k = Math.min(margin - d, 24) + 0.02;
      p.x += out.x * k;
      p.y += out.y * k;
      p.z += out.z * k;
    }
  }
}
