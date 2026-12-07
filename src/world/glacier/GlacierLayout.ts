import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp, smoothstep } from '../../core/math';
import { softAbs } from '../fjord/FjordLayout';
import { createNoise2D, fbm, hash2, type Noise2D } from '../noise';
import { GlacierSites } from './GlacierSites';

/**
 * The Glacier Shelf's plan as one pure, seeded function of position (no Three.js,
 * unit-tested): a floating ice shelf ~45 m above a dark polar sea, split by rifts of open water
 * (channels along the zero contours of a low-frequency noise, as the fjords) and broken away
 * here and there into open sea (a second noise), every edge a sheer cliff of blue ice. Rock
 * peaks (nunataks) stand through the shelf far from its edges. Ice arches span the rifts (the
 * Blue Gate ahead of the spawn), icebergs drift in the sea and the wider rifts, research
 * stations stand on the shelf near its edges (the home one beside the rift on the bird's
 * right), emperor penguins huddle on the ice, and whales circle out in the open sea. The
 * terrain, collisions, scatter, wisp planner and journeys all read it.
 */

/**
 * An ice arch across a rift. Its opening is half an ellipse `r` wide either side of the centre
 * and `h` high above the springing line `y0` (at the water), facing along `yaw` (the way
 * through it); the ice is the band out to ARCH_OUT_X / ARCH_OUT_Y times that, `d` thick, and
 * its legs reach ARCH_LEG times `h` below the springing line into the sea.
 */
export interface IceArch {
  x: number;
  z: number;
  y0: number;
  yaw: number;
  r: number;
  h: number;
  d: number;
  seed: number;
  /** The Blue Gate, ahead of the spawn. */
  great: boolean;
}

/** Iceberg shapes: a flat-topped table, a peaked spire, a rounded dome. */
export const BERG = { Table: 0, Spire: 1, Dome: 2 } as const;

/** An iceberg: radius `r` at the waterline, `h` above the water, its kind's shape. */
export interface Berg {
  x: number;
  z: number;
  r: number;
  h: number;
  yaw: number;
  seed: number;
  kind: number;
}

/** A hut on stilts: `w` along its station's side, `d` deep, walls `h` tall over its floor `y0`. */
export interface Hut {
  x: number;
  z: number;
  y0: number;
  yaw: number;
  w: number;
  d: number;
  h: number;
  /** Paint index into the huts' colours. */
  paint: number;
}

/** A research station on the shelf: huts in a row facing the water, a radio mast, a radome. */
export interface Station {
  x: number;
  z: number;
  y: number;
  /** Facing the water (the huts' doors and windows look along it). */
  yaw: number;
  seed: number;
  home: boolean;
  huts: Hut[];
  mast: { x: number; z: number; y0: number; h: number; r: number };
  dome: { x: number; z: number; y0: number; r: number } | null;
}

/** An emperor penguin huddle on the ice: `r` across its crowd. */
export interface Colony {
  x: number;
  z: number;
  y: number;
  r: number;
  seed: number;
  home: boolean;
}

/** A whale circling (radius R, way `dir`) round (cx, cz) out in the open sea. */
export interface Whale {
  cx: number;
  cz: number;
  R: number;
  dir: number;
  seed: number;
}

/** Where a whale is at a moment (`whalePose`). */
export interface WhalePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** 0..1: the blow's spray standing over it. */
  blow: number;
}

export const ARCH_OUT_X = 1.5;
export const ARCH_OUT_Y = 1.2;
export const ARCH_LEG = 0.3;
/** How high (share of the opening) a ribbon threads an arch. */
export const ARCH_THREAD = 0.42;
/** A berg's solid core as a share of its drawn radius (its lumps bulge past it a little). */
export const BERG_CORE = 0.94;
/** s a whale's dive takes, and the share of it spent at the surface. */
export const WHALE_CYCLE = 17;
/** m: the longest single step `toCentre` takes toward a rift's centre line. */
const TO_CENTRE_MAX = 80;
const WHALE_UP = 0.34;
/** m/s a whale swims round its circle. */
const WHALE_SPEED = 3.2;

const CELL_CACHE = 6000;
/**
 * hash2 of a grid cell, offset far from the origin: hash2(-x, -z) equals hash2(x, z) when both
 * are odd, which would place identical things in cells mirrored through the spawn.
 */
export const cellHash = (i: number, j: number, seed: number) => hash2(i + 7919, j + 4513, seed);
export const cellKey = (i: number, j: number) => (i + 0x8000) * 0x10000 + (j + 0x8000);

/** Smooth minimum: min(a, b) with the corner rounded over `k`. */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

export class GlacierLayout {
  readonly seed: number;
  readonly spawn = { x: 0, y: 16, z: 0, yaw: 0 };
  readonly gate: IceArch = {
    x: 0,
    z: 0,
    y0: -1,
    yaw: 0,
    r: 40,
    h: 30,
    d: 30,
    seed: 0.5,
    great: true,
  };
  /** The home station beside the rift, and the huddle beyond it. */
  readonly home: Station;
  readonly huddle: Colony;
  /** The last solid a query hit, as a box: x0, y0, z0, x1, y1, z1 (y0 = base, y1 = top). */
  readonly hit = new Float64Array(6);
  /**
   * Scratch results of `rift()`: its noise value, gradient (per metre), the distance from its
   * centre line and the water's half width. `bank()` leaves the rift's and the sea's own
   * banks in rb and sb.
   */
  rv = 0;
  rgx = 0;
  rgz = 0;
  rd = 0;
  rw = 0;
  rb = 0;
  sb = 0;
  private readonly nRift: Noise2D;
  private readonly nWidth: Noise2D;
  private readonly nSea: Noise2D;
  private readonly nTop: Noise2D;
  private readonly nBed: Noise2D;
  private readonly nCrag: Noise2D;
  private readonly nNun: Noise2D;
  private readonly nPeak: Noise2D;
  private readonly nField: Noise2D;
  private readonly nMelt: Noise2D;
  private readonly nStream: Noise2D;
  private readonly nMeander: Noise2D;
  /** Kept dry round the home station and huddle (set as they are placed). */
  private readonly dry: number[] = [];
  /** Seracs, sled tracks, ships and the meltwater falls (pure; reads this layout). */
  readonly sites: GlacierSites;
  private readonly arches = new Map<number, IceArch | null>();
  private readonly bergs = new Map<number, Berg | null>();
  private readonly stations = new Map<number, Station | null>();
  private readonly colonies = new Map<number, Colony | null>();
  private readonly whales = new Map<number, Whale | null>();
  private readonly nearA: IceArch[] = [];
  private readonly nearB: Berg[] = [];
  private readonly nearS: Station[] = [];
  private placing = true;

  constructor(seed: number) {
    this.seed = seed;
    this.nRift = createNoise2D(seed + 1101);
    this.nWidth = createNoise2D(seed + 1102);
    this.nSea = createNoise2D(seed + 1103);
    this.nTop = createNoise2D(seed + 1104);
    this.nBed = createNoise2D(seed + 1105);
    this.nCrag = createNoise2D(seed + 1106);
    this.nNun = createNoise2D(seed + 1107);
    this.nPeak = createNoise2D(seed + 1108);
    this.nField = createNoise2D(seed + 1109);
    this.nMelt = createNoise2D(seed + 1110);
    this.nStream = createNoise2D(seed + 1111);
    this.nMeander = createNoise2D(seed + 1112);
    this.findSpawn();
    this.placeGate();
    this.home = this.placeHome();
    this.huddle = this.placeHuddle();
    this.placing = false;
    this.sites = new GlacierSites(this);
  }

  // --- Rifts and the sea -----------------------------------------------------------------------

  private riftNoise(x: number, z: number): number {
    const f = Config.glacier.riftScale;
    return fbm(this.nRift, x * f, z * f, 2);
  }

  /**
   * Signed distance (m) from (x, z) to the nearest rift's water edge: negative on its water.
   * Rifts run along the zero contour of a noise; distance to it is |n| / |grad n| (first
   * order), as with the fjords. Leaves the noise, gradient, distance and half width in rv,
   * rgx/rgz, rd and rw.
   */
  rift(x: number, z: number): number {
    const e = 4;
    const v = this.riftNoise(x, z);
    const gx = (this.riftNoise(x + e, z) - v) / e;
    const gz = (this.riftNoise(x, z + e) - v) / e;
    const g = Math.max(Math.hypot(gx, gz), 1e-7);
    this.rv = v;
    this.rgx = gx;
    this.rgz = gz;
    this.rd = Math.min(Math.abs(v) / g, 4000);
    const K = Config.glacier;
    this.rw = K.riftMin + (K.riftMax - K.riftMin) * (0.5 + 0.5 * this.nWidth(x * 7e-4, z * 7e-4));
    return this.rd - this.rw;
  }

  private seaNoise(x: number, z: number): number {
    const K = Config.glacier;
    const v = fbm(this.nSea, x * K.seaScale, z * K.seaScale, 3) - K.sea;
    // Round the spawn the shelf holds together: the opening runs down a rift, not out to sea.
    const d = Math.hypot(x, z);
    return v - 0.8 * (1 - smoothstep(K.seaClear * 0.55, K.seaClear, d));
  }

  /** Signed distance (m) to the open sea's edge: positive on the shelf, negative at sea. */
  sea(x: number, z: number): number {
    const e = 6;
    const v = this.seaNoise(x, z);
    const gx = (this.seaNoise(x + e, z) - v) / e;
    const gz = (this.seaNoise(x, z + e) - v) / e;
    const g = Math.max(Math.hypot(gx, gz), 1e-7);
    return clamp(-v / g, -4000, 4000);
  }

  /**
   * Signed distance (m) from the nearest water's edge, rift or sea: positive on the ice. The
   * edge wanders a few metres (buttresses and bays in the cliff). Leaves the rift's and the
   * sea's own banks in rb and sb (and the rift's scratch, as `rift`).
   */
  bank(x: number, z: number): number {
    const sb = this.sea(x, z);
    const rb = this.rift(x, z);
    this.rb = rb;
    this.sb = sb;
    return smin(rb, sb, 24) + 2.6 * this.nCrag(x * 0.035, z * 0.035);
  }

  /** Direction along the rift at (x, z), the one closer to `yaw`. */
  heading(x: number, z: number, yaw: number): number {
    this.rift(x, z);
    const a = Math.atan2(-this.rgz, this.rgx); // along the contour: perpendicular to the gradient
    return Math.sin(a) * Math.sin(yaw) + Math.cos(a) * Math.cos(yaw) >= 0 ? a : a + Math.PI;
  }

  /** One Newton step from (x, z) toward the rift's centre line; writes into `out`. */
  toCentre(x: number, z: number, out: { x: number; z: number }): void {
    this.rift(x, z);
    const g2 = Math.max(this.rgx * this.rgx + this.rgz * this.rgz, 1e-14);
    let dx = (this.rv * this.rgx) / g2;
    let dz = (this.rv * this.rgz) / g2;
    // Where the noise flattens (between rifts) a Newton step can leap kilometres to some other
    // rift: cap it, so repeated steps walk to the nearest one.
    const d = Math.hypot(dx, dz);
    if (d > TO_CENTRE_MAX) {
      dx *= TO_CENTRE_MAX / d;
      dz *= TO_CENTRE_MAX / d;
    }
    out.x = x - dx;
    out.z = z - dz;
  }

  /** Direction along the sea's edge (the calving front) at (x, z), the one closer to `yaw`. */
  frontHeading(x: number, z: number, yaw: number): number {
    const e = 6;
    const v = this.seaNoise(x, z);
    const gx = this.seaNoise(x + e, z) - v;
    const gz = this.seaNoise(x, z + e) - v;
    const a = Math.atan2(-gz, gx);
    return Math.sin(a) * Math.sin(yaw) + Math.cos(a) * Math.cos(yaw) >= 0 ? a : a + Math.PI;
  }

  /** Unit direction out to sea (down the sea noise's slope) at (x, z), into `out`. */
  seaward(x: number, z: number, out: { x: number; z: number }): void {
    const e = 6;
    const v = this.seaNoise(x, z);
    const gx = this.seaNoise(x + e, z) - v;
    const gz = this.seaNoise(x, z + e) - v;
    const g = Math.hypot(gx, gz) || 1;
    out.x = gx / g;
    out.z = gz / g;
  }

  /** Walk `dist` m down the rift from (x, z) heading `yaw`; writes the end and heading. */
  walk(
    x: number,
    z: number,
    yaw: number,
    dist: number,
    out: { x: number; z: number; yaw: number },
  ): void {
    const c = { x: 0, z: 0 };
    let h = yaw;
    for (let d = 0; d < dist; d += 10) {
      h = this.heading(x, z, h);
      x += Math.sin(h) * 10;
      z += Math.cos(h) * 10;
      this.toCentre(x, z, c);
      x = lerp(x, c.x, 0.5);
      z = lerp(z, c.z, 0.5);
    }
    out.x = x;
    out.z = z;
    out.yaw = this.heading(x, z, h);
  }

  /** Spawn on the rift nearest the origin, mid-channel on a straight reach, facing along it. */
  private findSpawn(): void {
    const c = { x: 0, z: 0 };
    let bx = 0;
    let bz = 0;
    let best = Infinity;
    for (let r = 0; r < 3000 && best === Infinity; r += 40)
      for (let a = 0; a < 16; a++) {
        let x = Math.sin((a / 16) * Math.PI * 2) * r;
        let z = Math.cos((a / 16) * Math.PI * 2) * r;
        for (let i = 0; i < 8; i++) {
          this.toCentre(x, z, c);
          x = c.x;
          z = c.z;
        }
        if (this.rift(x, z) > -this.rw * 0.85 || this.sea(x, z) < 300) continue;
        // A reach straight enough to see down: the heading 120 m on turns but a little.
        const h0 = this.heading(x, z, 0);
        const o = { x: 0, z: 0, yaw: 0 };
        this.walk(x, z, h0, 120, o);
        if (Math.abs(angleDelta(h0, o.yaw)) > 0.45) continue;
        if (Math.hypot(x, z) < best) {
          best = Math.hypot(x, z);
          bx = x;
          bz = z;
        }
      }
    this.spawn.x = bx;
    this.spawn.z = bz;
    this.spawn.yaw = this.heading(bx, bz, 0);
  }

  /** The Blue Gate, down the rift ahead of the spawn: a thick span of ice over the water. */
  private placeGate(): void {
    const S = this.spawn;
    const o = { x: 0, z: 0, yaw: 0 };
    this.walk(S.x, S.z, S.yaw, Config.glacier.gateAhead, o);
    this.fitArch(this.gate, o.x, o.z, o.yaw, 34, 0.37);
  }

  /** Size an arch to the rift at (x, z): the opening spans the water, the crown the shelf. */
  private fitArch(a: IceArch, x: number, z: number, yaw: number, d: number, seed: number): void {
    this.rift(x, z);
    const rw = this.rw;
    const cx = Math.cos(yaw);
    const sx = -Math.sin(yaw);
    // The shelf's top either side, past the cliffs' lip; the crown sits a little above it.
    const reach = rw + Config.glacier.face + 14;
    const top = Math.min(
      this.top(x + cx * reach, z + sx * reach),
      this.top(x - cx * reach, z - sx * reach),
    );
    a.x = x;
    a.z = z;
    a.yaw = yaw;
    a.y0 = -1;
    a.r = rw + 4;
    a.h = (top + 2 - a.y0) / ARCH_OUT_Y;
    a.d = d;
    a.seed = seed;
  }

  /** The home station: down the rift from the spawn, back from the cliff on the bird's right. */
  private placeHome(): Station {
    const S = this.spawn;
    const o = { x: 0, z: 0, yaw: 0 };
    this.walk(S.x, S.z, S.yaw, Config.glacier.stationAhead, o);
    // The bird's right (facing +z it is -x).
    const rx = -Math.cos(o.yaw);
    const rz = Math.sin(o.yaw);
    let x = o.x;
    let z = o.z;
    for (let k = 0; k < 80 && this.bank(x, z) < 34; k++) {
      x += rx * 3;
      z += rz * 3;
    }
    this.dry.push(x - rx * 20, z - rz * 20, 95);
    return this.makeStation(x, z, Math.atan2(-rx, -rz), 0.61, true);
  }

  /** The huddle down the rift past the home station, on the same side. */
  private placeHuddle(): Colony {
    const S = this.spawn;
    const o = { x: 0, z: 0, yaw: 0 };
    this.walk(S.x, S.z, S.yaw, Config.glacier.stationAhead + 150, o);
    const rx = -Math.cos(o.yaw);
    const rz = Math.sin(o.yaw);
    let x = o.x;
    let z = o.z;
    for (let k = 0; k < 80 && this.bank(x, z) < 30; k++) {
      x += rx * 3;
      z += rz * 3;
    }
    this.dry.push(x, z, 40);
    return { x, z, y: this.height(x, z), r: 11, seed: 0.42, home: true };
  }

  // --- Ground ----------------------------------------------------------------------------------

  /** The shelf's top at (x, z): a slow swell with a gentle ripple. */
  top(x: number, z: number): number {
    const K = Config.glacier;
    return (
      K.shelf +
      K.shelfVar * fbm(this.nTop, x * 0.0011, z * 0.0011, 3) +
      1.1 * this.nTop(x * 0.017 + 3, z * 0.017)
    );
  }

  /** Height a nunatak rises above the shelf at (x, z) (0 off one), given the bank there. */
  peak(x: number, z: number, bank: number): number {
    const K = Config.glacier;
    const n = fbm(this.nNun, x * 0.0009, z * 0.0009, 2);
    const m = smoothstep(K.nunatakShare, K.nunatakShare + 0.22, n) * smoothstep(90, 280, bank);
    if (m <= 0) return 0;
    const r = 1 - softAbs(this.nPeak(x * 0.0032, z * 0.0032), 0.03);
    const r2 = 1 - softAbs(this.nPeak(x * 0.009 + 5, z * 0.009), 0.03);
    return m * (K.nunatak * r * r * r * (0.72 + 0.28 * r2) + 10 * m);
  }

  /**
   * Terrain: the sea bed under the water, the ice foot shelving off from the cliffs; the cliff
   * itself sheer from the water and rounding over at the lip (1 - (1 - t)^3 over `face` m);
   * the shelf's swell; and the nunataks standing through it.
   */
  height(x: number, z: number): number {
    const K = Config.glacier;
    const b = this.bank(x, z);
    if (b <= 0) {
      const bed = -24 + 6 * this.nBed(x * 0.004, z * 0.004);
      return lerp(0.6, bed, smoothstep(0, 26, -b));
    }
    const top = this.top(x, z);
    const t = Math.min(b / K.face, 1);
    const u = 1 - (1 - t) * (1 - t) * (1 - t);
    const pk = this.peak(x, z, b);
    const y = lerp(0.6, top, u) + pk;
    if (b < 7) return y;
    // Meltwater lies a little below the snow, its banks rounding down into it.
    const m = this.melt(x, z, b, pk);
    return m > -1.5 ? y - K.meltDepth * smoothstep(-1.5, 2, m) : y;
  }

  // --- Meltwater -------------------------------------------------------------------------------

  /**
   * Signed metres into a meltwater stream at (x, z) (positive in its water), from the streams'
   * noise alone: they run along its zero contour, meandering (the line is warped by a finer
   * noise), right across the shelf and over the lip wherever they meet an edge.
   */
  stream(x: number, z: number): number {
    const K = Config.glacier;
    const f = K.streamScale;
    const wx = x + 38 * this.nMeander(x * 0.0055, z * 0.0055);
    const wz = z + 38 * this.nMeander(x * 0.0055 + 9.1, z * 0.0055 - 3.7);
    const e = 3;
    const v = this.nStream(wx * f, wz * f);
    const gx = (this.nStream((wx + e) * f, wz * f) - v) / e;
    const gz = (this.nStream(wx * f, (wz + e) * f) - v) / e;
    // The width breathes along the stream.
    const w = K.streamWidth * (0.75 + 0.5 * this.nMeander(x * 0.012 + 4, z * 0.012));
    return w - Math.abs(v) / Math.max(Math.hypot(gx, gz), 1e-7);
  }

  /** Signed metres into a meltwater pool at (x, z) (positive in its water), from its noise. */
  private pool(x: number, z: number): number {
    const K = Config.glacier;
    const f = K.poolScale;
    const e = 4;
    const v = this.nMelt(x * f, z * f) - K.pools;
    const gx = (this.nMelt((x + e) * f, z * f) - v - K.pools) / e;
    const gz = (this.nMelt(x * f, (z + e) * f) - v - K.pools) / e;
    return v / Math.max(Math.hypot(gx, gz), 1e-7);
  }

  /**
   * Signed metres into the meltwater at (x, z), given its bank and nunatak height (positive
   * in the water of a pool or stream; -8 far from any): turquoise pools back from the edges,
   * streams running off the lip. None on the rock, round the home station and huddle, or
   * within a few metres of the edge (a stream stops at the lip, where it falls).
   */
  melt(x: number, z: number, b: number, pk: number): number {
    if (b < 7 || pk > 3) return -8;
    const K = Config.glacier;
    let m = Math.min(this.stream(x, z), b - 8.5);
    if (b > K.poolBack) m = Math.max(m, Math.min(this.pool(x, z), b - K.poolBack));
    m = Math.min(m, 2 - pk);
    const D = this.dry;
    for (let k = 0; k < D.length; k += 3)
      m = Math.min(m, Math.hypot(x - D[k], z - D[k + 1]) - D[k + 2]);
    return clamp(m, -8, 8);
  }

  /** The meltwater at (x, z) (see `melt`), its bank and peak found. */
  meltAt(x: number, z: number): number {
    const b = this.bank(x, z);
    return this.melt(x, z, b, b > 7 ? this.peak(x, z, b) : 0);
  }

  /** What the bird flies over: the terrain, or a hut's roof or a radome. */
  ground(x: number, z: number): number {
    return Math.max(this.height(x, z), this.built(x, z));
  }

  /** Top of a station's hut or radome over (x, z), or -Infinity (soft: the bird skims them). */
  built(x: number, z: number): number {
    let y = -Infinity;
    for (const s of this.stationsNear(x, z, 90, this.nearS)) {
      for (const h of s.huts) {
        const dx = x - h.x;
        const dz = z - h.z;
        const c = Math.cos(h.yaw);
        const sn = Math.sin(h.yaw);
        const u = dx * c - dz * sn;
        const v = dx * sn + dz * c;
        if (Math.abs(u) < h.w / 2 + 0.6 && Math.abs(v) < h.d / 2 + 0.6) y = Math.max(y, h.y0 + h.h);
      }
      const d = s.dome;
      if (d) {
        const q = Math.hypot(x - d.x, z - d.z);
        if (q < d.r) y = Math.max(y, d.y0 + Math.sqrt(d.r * d.r - q * q));
      }
    }
    return this.placing ? y : Math.max(y, this.sites.seracTop(x, z));
  }

  /** 0..1: a field of crevasses here (in bands near the edges, where the ice flexes). */
  crevasses(x: number, z: number, bank: number): number {
    const n = fbm(this.nField, x * 0.003, z * 0.003, 2);
    return smoothstep(0.0, 0.3, n) * smoothstep(10, 22, bank) * (1 - smoothstep(110, 170, bank));
  }

  /**
   * The terrain's painted-ground attribute at a vertex (land.ts): distance from the water's
   * edge (m, clamped), the share of bare rock (a nunatak's flank), the crevasse field, and
   * the meltwater (signed metres into it).
   */
  landAt(x: number, z: number, out: Float32Array, o: number): void {
    const b = this.bank(x, z);
    out[o] = clamp(b, -40, 250);
    const pk = b > 7 ? this.peak(x, z, b) : 0;
    out[o + 1] = smoothstep(3, 18, pk);
    out[o + 2] = b > 8 ? this.crevasses(x, z, b) : 0;
    out[o + 3] = this.melt(x, z, b, pk);
  }

  // --- Arches ----------------------------------------------------------------------------------

  /** The arch in grid cell (i, j), if any (the Blue Gate is separate). Cached; pure per seed. */
  arch(i: number, j: number): IceArch | null {
    const key = cellKey(i, j);
    const got = this.arches.get(key);
    if (got !== undefined) return got;
    if (this.arches.size > CELL_CACHE) this.arches.clear();
    const a = this.makeArch(i, j);
    this.arches.set(key, a);
    return a;
  }

  private makeArch(i: number, j: number): IceArch | null {
    const K = Config.glacier;
    const C = K.archCell;
    const s = this.seed;
    if (cellHash(i, j, s + 1121) > K.archChance) return null;
    let x = (i + 0.2 + 0.6 * cellHash(i, j, s + 1122)) * C;
    let z = (j + 0.2 + 0.6 * cellHash(i, j, s + 1123)) * C;
    const c = { x: 0, z: 0 };
    for (let k = 0; k < 8; k++) {
      this.toCentre(x, z, c);
      x = c.x;
      z = c.z;
    }
    // On a rift's water, in its own cell, well clear of the sea and of the opening.
    if (Math.floor(x / C) !== i || Math.floor(z / C) !== j) return null;
    if (this.rift(x, z) > -this.rw * 0.85 || this.sea(x, z) < 220) return null;
    const S = this.spawn;
    const G = this.gate;
    if (Math.hypot(x - S.x, z - S.z) < K.gateAhead + 200 || Math.hypot(x - G.x, z - G.z) < 400)
      return null;
    // A straight reach, with shelf (not a nunatak) either side.
    const h0 = this.heading(x, z, 0);
    const o = { x: 0, z: 0, yaw: 0 };
    this.walk(x, z, h0, 70, o);
    if (Math.abs(angleDelta(h0, o.yaw)) > 0.3) return null;
    this.walk(x, z, h0 + Math.PI, 70, o);
    if (Math.abs(angleDelta(h0 + Math.PI, o.yaw)) > 0.3) return null;
    this.rift(x, z);
    const reach = this.rw + K.face + 20;
    for (const side of [1, -1]) {
      const px = x + Math.cos(h0) * reach * side;
      const pz = z - Math.sin(h0) * reach * side;
      if (this.bank(px, pz) < 12 || this.peak(px, pz, this.bank(px, pz)) > 1) return null;
    }
    const a: IceArch = { x, z, y0: -1, yaw: h0, r: 1, h: 1, d: 1, seed: 0, great: false };
    this.fitArch(a, x, z, h0, 12 + 14 * cellHash(i, j, s + 1124), cellHash(i, j, s + 1125));
    return a;
  }

  /** Every arch whose ice might lie near (x, z): the Blue Gate and the nearby cells' arches. */
  nearArches(x: number, z: number): IceArch[] {
    const N = this.nearA;
    N.length = 0;
    const G = this.gate;
    if (Math.abs(x - G.x) < 170 && Math.abs(z - G.z) < 170) N.push(G);
    if (this.placing) return N;
    const C = Config.glacier.archCell;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const a = this.arch(i, j);
        if (a && Math.abs(x - a.x) < 170 && Math.abs(z - a.z) < 170) N.push(a);
      }
    return N;
  }

  /**
   * Is the point inside the arch's ice grown by `margin`? Writes the ice's top over the point
   * and its underside (the opening's roof, or the legs' foot) into `hit`.
   */
  inArch(a: IceArch, x: number, y: number, z: number, margin: number): boolean {
    const dx = x - a.x;
    const dz = z - a.z;
    const c = Math.cos(a.yaw);
    const s = Math.sin(a.yaw);
    const u = Math.abs(dx * c - dz * s);
    const v = dx * s + dz * c;
    if (Math.abs(v) > a.d / 2 + margin) return false;
    const ox = a.r * ARCH_OUT_X + margin;
    const oy = a.h * ARCH_OUT_Y + margin;
    const yy = y - a.y0;
    if (u > ox || yy < -a.h * ARCH_LEG - margin || yy > oy) return false;
    if (yy > 0 && (u / ox) ** 2 + (yy / oy) ** 2 > 1) return false;
    const ix = a.r - margin;
    const iy = a.h - margin;
    const open = ix > 0 && iy > 0 && u < ix;
    if (open && (yy < 0 || (u / ix) ** 2 + (yy / iy) ** 2 < 1)) return false;
    const H = this.hit;
    H[0] = a.x - ox;
    H[1] = open ? a.y0 + iy * Math.sqrt(Math.max(0, 1 - (u / ix) ** 2)) : a.y0 - a.h * ARCH_LEG;
    H[2] = a.z - ox;
    H[3] = a.x + ox;
    H[4] = a.y0 + oy * Math.sqrt(Math.max(0, 1 - (u / ox) ** 2));
    H[5] = a.z + ox;
    return true;
  }

  /** Top of the arch's ice over (x, z), or -Infinity if the point is off its footprint. */
  archTop(a: IceArch, x: number, z: number): number {
    const dx = x - a.x;
    const dz = z - a.z;
    const u = Math.abs(dx * Math.cos(a.yaw) - dz * Math.sin(a.yaw));
    const v = dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw);
    const ox = a.r * ARCH_OUT_X;
    if (Math.abs(v) > a.d / 2 || u > ox) return -Infinity;
    return a.y0 + a.h * ARCH_OUT_Y * Math.sqrt(1 - (u / ox) ** 2);
  }

  /** Distance along an arch's way through (signed) and across it, for (x, z). */
  archFrame(a: IceArch, x: number, z: number, out: { u: number; v: number }): void {
    const dx = x - a.x;
    const dz = z - a.z;
    out.u = dx * Math.cos(a.yaw) - dz * Math.sin(a.yaw);
    out.v = dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw);
  }

  // --- Icebergs --------------------------------------------------------------------------------

  /** The iceberg whose centre lies in grid cell (i, j), if any. Cached; pure per seed. */
  berg(i: number, j: number): Berg | null {
    const key = cellKey(i, j);
    const got = this.bergs.get(key);
    if (got !== undefined) return got;
    if (this.bergs.size > CELL_CACHE) this.bergs.clear();
    const b = this.makeBerg(i, j);
    this.bergs.set(key, b);
    return b;
  }

  private makeBerg(i: number, j: number): Berg | null {
    const K = Config.glacier;
    const C = K.bergCell;
    const s = this.seed;
    const x = (i + 0.15 + 0.7 * cellHash(i, j, s + 1131)) * C;
    const z = (j + 0.15 + 0.7 * cellHash(i, j, s + 1132)) * C;
    const sb = this.sea(x, z);
    const rb = this.rift(x, z);
    const rw = this.rw;
    const h1 = cellHash(i, j, s + 1133);
    const h2 = cellHash(i, j, s + 1134);
    const h3 = cellHash(i, j, s + 1135);
    let kind: number = h3 < 0.6 ? BERG.Table : h3 < 0.85 ? BERG.Spire : BERG.Dome;
    let r: number;
    if (sb < -30) {
      if (cellHash(i, j, s + 1136) > 0.5) return null;
      r = kind === BERG.Table ? 16 + 26 * h1 : 10 + 12 * h1;
      if (sb > -(r + 26) || rb < r + 26) return null;
    } else if (rb < 0 && sb > 30) {
      // Small ones drift in the wider rifts, off the middle, leaving the bird a way past.
      if (cellHash(i, j, s + 1136) > 0.22 || rw < 50) return null;
      r = 6 + 4 * h1;
      if (rb > -(r + 12) || this.rd < r + 14) return null;
      if (kind === BERG.Spire) kind = BERG.Dome;
    } else return null;
    const S = this.spawn;
    if (Math.hypot(x - S.x, z - S.z) < K.gateAhead + 260) return null;
    for (const a of this.nearArches(x, z))
      if (Math.hypot(x - a.x, z - a.z) < a.r * 2 + r + 60) return null;
    const h =
      kind === BERG.Table
        ? Math.min(r * (0.42 + 0.3 * h2), 30)
        : kind === BERG.Spire
          ? r * (1.4 + 0.7 * h2)
          : r * (0.5 + 0.25 * h2);
    return { x, z, r, h, yaw: cellHash(i, j, s + 1137) * Math.PI * 2, seed: h2, kind };
  }

  /** Every iceberg within `radius` (plus its own) of (x, z), into `out` (cleared). */
  bergsNear(x: number, z: number, radius: number, out: Berg[]): Berg[] {
    out.length = 0;
    const C = Config.glacier.bergCell;
    const n = Math.ceil((radius + 45) / C);
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    for (let j = cj - n; j <= cj + n; j++)
      for (let i = ci - n; i <= ci + n; i++) {
        const b = this.berg(i, j);
        if (b && Math.hypot(x - b.x, z - b.z) < radius + b.r) out.push(b);
      }
    return out;
  }

  /** Radius of a berg's solid core at height y above the water (0 above its top). */
  bergRadius(b: Berg, y: number): number {
    if (y >= b.h) return 0;
    const R = b.r * BERG_CORE;
    if (y <= 0) return R;
    const t = y / b.h;
    if (b.kind === BERG.Table) return R;
    if (b.kind === BERG.Spire) return R * (1 - t);
    return R * Math.sqrt(1 - t * t);
  }

  /** Top of a berg's core at distance d from its axis, or -Infinity off it. */
  bergTop(b: Berg, d: number): number {
    const R = b.r * BERG_CORE;
    if (d >= R) return -Infinity;
    const q = d / R;
    if (b.kind === BERG.Table) return b.h;
    if (b.kind === BERG.Spire) return b.h * (1 - q);
    return b.h * Math.sqrt(1 - q * q);
  }

  /** The berg whose core contains the point grown by margin, or null. Writes its box to `hit`. */
  private bergAt(x: number, y: number, z: number, margin: number): Berg | null {
    for (const b of this.bergsNear(x, z, margin + 2, this.nearB)) {
      const d = Math.hypot(x - b.x, z - b.z);
      if (y > b.h + margin) continue;
      if (d > this.bergRadius(b, Math.max(y - margin, 0)) + margin) continue;
      const H = this.hit;
      H[0] = b.x - b.r;
      H[1] = -30;
      H[2] = b.z - b.r;
      H[3] = b.x + b.r;
      H[4] = b.h;
      H[5] = b.z + b.r;
      return b;
    }
    return null;
  }

  // --- Stations, huddles, whales ---------------------------------------------------------------

  private makeStation(x: number, z: number, yaw: number, seed: number, home: boolean): Station {
    // The station's frame: f toward the water, s along the edge.
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const sx = fz;
    const sz = -fx;
    const y = this.height(x, z);
    const n = home ? 5 : 3 + Math.floor(seed * 3);
    const huts: Hut[] = [];
    for (let k = 0; k < n; k++) {
      const h = hash2(k, Math.round(seed * 1000), this.seed + 1141);
      const along = (k - (n - 1) / 2) * 15 + (h - 0.5) * 3;
      const back = 6 + 5 * hash2(k, 7, this.seed + 1142) + (k % 2) * 4;
      const hx = x + sx * along - fx * back;
      const hz = z + sz * along - fz * back;
      huts.push({
        x: hx,
        z: hz,
        y0: this.height(hx, hz) + 1.4,
        yaw: yaw + (h - 0.5) * 0.12,
        w: 9 + 4 * h,
        d: 5 + 1.2 * hash2(k, 9, this.seed + 1143),
        h: 3.3,
        paint: Math.floor(hash2(k, 11, this.seed + 1144) * 4) % 4,
      });
    }
    const mx = x - sx * ((n / 2) * 15 + 10) - fx * 18;
    const mz = z - sz * ((n / 2) * 15 + 10) - fz * 18;
    const dome =
      home || seed > 0.55
        ? (() => {
            const dx = x + sx * ((n / 2) * 15 + 12) - fx * 16;
            const dz = z + sz * ((n / 2) * 15 + 12) - fz * 16;
            return { x: dx, z: dz, y0: this.height(dx, dz) + 3.2, r: 5.5 };
          })()
        : null;
    return {
      x,
      z,
      y,
      yaw,
      seed,
      home,
      huts,
      mast: { x: mx, z: mz, y0: this.height(mx, mz) - 0.5, h: 30, r: 1.4 },
      dome,
    };
  }

  /** The station in grid cell (i, j), if any (the home one is separate). Cached; pure. */
  station(i: number, j: number): Station | null {
    const key = cellKey(i, j);
    const got = this.stations.get(key);
    if (got !== undefined) return got;
    if (this.stations.size > CELL_CACHE) this.stations.clear();
    const st = this.makeCellStation(i, j);
    this.stations.set(key, st);
    return st;
  }

  private makeCellStation(i: number, j: number): Station | null {
    const K = Config.glacier;
    const C = K.stationCell;
    const s = this.seed;
    if (cellHash(i, j, s + 1151) > K.stationChance) return null;
    // A few tries round the cell for a site back from an edge, clear of rock and meltwater.
    for (let t = 0; t < 6; t++) {
      const x = (i + 0.15 + 0.7 * cellHash(i, j, s + 1152 + t * 7)) * C;
      const z = (j + 0.15 + 0.7 * cellHash(i, j, s + 1153 + t * 7)) * C;
      const b = this.bank(x, z);
      if (b < 40 || b > 130 || this.peak(x, z, b) > 0.5) continue;
      if (Math.hypot(x - this.home.x, z - this.home.z) < 900) continue;
      // Facing the water: down the bank's slope.
      const e = 4;
      const gx = this.bank(x + e, z) - this.bank(x - e, z);
      const gz = this.bank(x, z + e) - this.bank(x, z - e);
      const st = this.makeStation(x, z, Math.atan2(-gx, -gz), cellHash(i, j, s + 1154), false);
      // Every hut on the shelf's flat top, back from the lip.
      if (st.huts.every((h) => this.bank(h.x, h.z) >= 22 && this.meltAt(h.x, h.z) < -5)) return st;
    }
    return null;
  }

  /** Every station within `radius` (m) of (x, z), the home one included, into `out`. */
  stationsNear(x: number, z: number, radius: number, out: Station[]): Station[] {
    out.length = 0;
    if (this.placing) return out;
    const H = this.home;
    if (Math.hypot(x - H.x, z - H.z) < radius + 80) out.push(H);
    const C = Config.glacier.stationCell;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    const n = Math.ceil((radius + 120) / C);
    for (let j = cj - n; j <= cj + n; j++)
      for (let i = ci - n; i <= ci + n; i++) {
        const st = this.station(i, j);
        if (st && Math.hypot(x - st.x, z - st.z) < radius + 80) out.push(st);
      }
    return out;
  }

  /** The penguin huddle in grid cell (i, j), if any (the home one is separate). Cached. */
  colony(i: number, j: number): Colony | null {
    const key = cellKey(i, j);
    const got = this.colonies.get(key);
    if (got !== undefined) return got;
    if (this.colonies.size > CELL_CACHE) this.colonies.clear();
    const K = Config.glacier;
    const C = K.colonyCell;
    const s = this.seed;
    let col: Colony | null = null;
    if (cellHash(i, j, s + 1161) < K.colonyChance) {
      const x = (i + 0.2 + 0.6 * cellHash(i, j, s + 1162)) * C;
      const z = (j + 0.2 + 0.6 * cellHash(i, j, s + 1163)) * C;
      const b = this.bank(x, z);
      const H = this.huddle;
      if (
        b > 26 &&
        b < 90 &&
        this.peak(x, z, b) < 0.5 &&
        Math.hypot(x - H.x, z - H.z) > 500 &&
        this.stationsNear(x, z, 120, this.nearS).length === 0
      )
        col = {
          x,
          z,
          y: this.height(x, z),
          r: 7 + 7 * cellHash(i, j, s + 1164),
          seed: cellHash(i, j, s + 1165),
          home: false,
        };
    }
    this.colonies.set(key, col);
    return col;
  }

  /** Every huddle within `radius` of (x, z), the home one included, into `out`. */
  coloniesNear(x: number, z: number, radius: number, out: Colony[]): Colony[] {
    out.length = 0;
    const H = this.huddle;
    if (Math.hypot(x - H.x, z - H.z) < radius + H.r) out.push(H);
    const C = Config.glacier.colonyCell;
    const n = Math.ceil(radius / C) + 1;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    for (let j = cj - n; j <= cj + n; j++)
      for (let i = ci - n; i <= ci + n; i++) {
        const c = this.colony(i, j);
        if (c && Math.hypot(x - c.x, z - c.z) < radius + c.r) out.push(c);
      }
    return out;
  }

  /** The whale circling in grid cell (i, j) of the open sea, if any. Cached; pure per seed. */
  whale(i: number, j: number): Whale | null {
    const key = cellKey(i, j);
    const got = this.whales.get(key);
    if (got !== undefined) return got;
    if (this.whales.size > CELL_CACHE) this.whales.clear();
    const K = Config.glacier;
    const C = K.whaleCell;
    const s = this.seed;
    let w: Whale | null = null;
    if (cellHash(i, j, s + 1171) < K.whaleChance) {
      const cx = (i + 0.25 + 0.5 * cellHash(i, j, s + 1172)) * C;
      const cz = (j + 0.25 + 0.5 * cellHash(i, j, s + 1173)) * C;
      const R = 60 + 60 * cellHash(i, j, s + 1174);
      if (this.sea(cx, cz) < -(R + 70))
        w = {
          cx,
          cz,
          R,
          dir: cellHash(i, j, s + 1175) < 0.5 ? -1 : 1,
          seed: cellHash(i, j, s + 1176),
        };
    }
    this.whales.set(key, w);
    return w;
  }

  /** Every whale circling within `radius` of (x, z), into `out` (cleared). */
  whalesNear(x: number, z: number, radius: number, out: Whale[]): Whale[] {
    out.length = 0;
    const C = Config.glacier.whaleCell;
    const n = Math.ceil(radius / C) + 1;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    for (let j = cj - n; j <= cj + n; j++)
      for (let i = ci - n; i <= ci + n; i++) {
        const w = this.whale(i, j);
        if (w && Math.hypot(x - w.cx, z - w.cz) < radius + w.R) out.push(w);
      }
    return out;
  }

  // --- Solids ----------------------------------------------------------------------------------

  /** The station mast containing the point grown by margin, or null. Writes its box. */
  private mastAt(x: number, y: number, z: number, margin: number): Station | null {
    for (const s of this.stationsNear(x, z, 10, this.nearS)) {
      const M = s.mast;
      if (y < M.y0 - margin || y > M.y0 + M.h + margin) continue;
      if (Math.hypot(x - M.x, z - M.z) > M.r + margin) continue;
      const H = this.hit;
      H[0] = M.x - M.r;
      H[1] = M.y0;
      H[2] = M.z - M.r;
      H[3] = M.x + M.r;
      H[4] = M.y0 + M.h;
      H[5] = M.z + M.r;
      return s;
    }
    return null;
  }

  /**
   * Top of whatever solid contains the point grown by `margin`, or -Infinity: an arch, an
   * iceberg, a mast, a ship, or a cliff (terrain above the water), so the city's look-ahead veers
   * along the rift instead of climbing into the ice, and eases under an arch's span. Same
   * contract as the city's boxes.
   */
  solidTop(x: number, y: number, z: number, margin: number): number {
    for (const a of this.nearArches(x, z)) if (this.inArch(a, x, y, z, margin)) return this.hit[4];
    if (y < 80 && this.bergAt(x, y, z, margin)) return this.hit[4];
    if (this.mastAt(x, y, z, margin)) return this.hit[4];
    if (this.sites.shipAt(x, y, z, margin)) return this.hit[4];
    const g = this.height(x, z);
    if (g < 2.5 || y > g + margin) return -Infinity;
    const H = this.hit;
    H[0] = x - 1;
    H[1] = -Infinity; // cliffs have no underside to dip beneath
    H[2] = z - 1;
    H[3] = x + 1;
    H[4] = g;
    H[5] = z + 1;
    return g;
  }

  /**
   * Push a point out of an arch, a berg, a mast or a ship (grown by margin), the shortest way: for an
   * arch up over its back, down under its span, out of its legs or off its faces; for a berg
   * or a mast straight out from its axis or up over its top. Terrain is the flight model's
   * floor, not pushed here. Returns the distance moved; the normal goes in `n`.
   */
  pushPoint(
    p: { x: number; y: number; z: number },
    margin: number,
    n: { x: number; y: number; z: number },
  ): number {
    let moved = 0;
    // An arch's surface is curved, so one step can land just short: settle in a few.
    for (let k = 0; k < 4; k++) {
      let any = false;
      for (const a of this.nearArches(p.x, p.z))
        if (this.inArch(a, p.x, p.y, p.z, margin)) {
          moved += this.pushArch(a, p, margin, n);
          any = true;
          break;
        }
      if (!any) break;
    }
    const b = p.y < 80 ? this.bergAt(p.x, p.y, p.z, margin) : null;
    if (b) moved += this.pushBerg(b, p, margin, n);
    const st = this.mastAt(p.x, p.y, p.z, margin);
    if (st) moved += this.pushMast(st, p, margin, n);
    const ship = this.sites.shipAt(p.x, p.y, p.z, margin);
    if (ship) moved += this.sites.pushShip(ship, p, margin, n);
    return moved;
  }

  private pushArch(
    a: IceArch,
    p: { x: number; y: number; z: number },
    margin: number,
    n: { x: number; y: number; z: number },
  ): number {
    const c = Math.cos(a.yaw);
    const s = Math.sin(a.yaw);
    const dx = p.x - a.x;
    const dz = p.z - a.z;
    const u = dx * c - dz * s;
    const v = dx * s + dz * c;
    const yy = p.y - a.y0;
    const ox = a.r * ARCH_OUT_X + margin;
    const oy = a.h * ARCH_OUT_Y + margin;
    const ix = a.r - margin;
    const iy = a.h - margin;
    // Candidate exits, each as a distance and a direction (u, y, v) in the arch's frame.
    let best = a.d / 2 + margin - Math.abs(v) + 0.01;
    let nu = 0;
    let ny = 0;
    let nv = v >= 0 ? 1 : -1;
    const take = (d: number, du: number, dy: number) => {
      if (d < best) {
        best = d;
        nu = du;
        ny = dy;
        nv = 0;
      }
    };
    // Out over the back (or out of a leg's outer side, below the springing line).
    if (yy > 0) {
      const q = Math.hypot(u / ox, yy / oy);
      const gu = u / (ox * ox);
      const gy = yy / (oy * oy);
      const gl = Math.max(Math.hypot(gu, gy), 1e-9);
      take(((1 - q) * q) / gl + 0.01, gu / gl, gy / gl);
    } else take(ox - Math.abs(u) + 0.01, Math.sign(u) || 1, 0);
    // In under the span (or into the opening between the legs).
    if (ix > 0 && iy > 0) {
      if (yy > 0) {
        const q = Math.hypot(u / ix, yy / iy);
        const gu = u / (ix * ix);
        const gy = yy / (iy * iy);
        const gl = Math.max(Math.hypot(gu, gy), 1e-9);
        take(((q - 1) * q) / gl + 0.01, -gu / gl, -gy / gl);
      } else take(Math.abs(u) - ix + 0.01, -(Math.sign(u) || 1), 0);
    }
    if (!(best > 0) || !Number.isFinite(best)) return 0;
    p.x += (nu * c + nv * s) * best;
    p.y += ny * best;
    p.z += (-nu * s + nv * c) * best;
    n.x = nu * c + nv * s;
    n.y = ny;
    n.z = -nu * s + nv * c;
    return best;
  }

  private pushBerg(
    b: Berg,
    p: { x: number; y: number; z: number },
    margin: number,
    n: { x: number; y: number; z: number },
  ): number {
    let dx = p.x - b.x;
    let dz = p.z - b.z;
    let d = Math.hypot(dx, dz);
    if (d < 1e-3) {
      dx = 1;
      dz = 0;
      d = 1;
    }
    const side = this.bergRadius(b, Math.max(p.y - margin, 0)) + margin - d;
    const top = this.bergTop(b, Math.max(d - margin, 0));
    const up = (top === -Infinity ? b.h : top) + margin - p.y;
    if (up < side && up > 0) {
      p.y += up;
      n.x = n.z = 0;
      n.y = 1;
      return up;
    }
    if (!(side > 0)) return 0;
    p.x += (dx / d) * side;
    p.z += (dz / d) * side;
    n.x = dx / d;
    n.y = 0;
    n.z = dz / d;
    return side;
  }

  private pushMast(
    st: Station,
    p: { x: number; y: number; z: number },
    margin: number,
    n: { x: number; y: number; z: number },
  ): number {
    const M = st.mast;
    let dx = p.x - M.x;
    let dz = p.z - M.z;
    let d = Math.hypot(dx, dz);
    if (d < 1e-3) {
      dx = 1;
      dz = 0;
      d = 1;
    }
    const side = M.r + margin - d;
    const up = M.y0 + M.h + margin - p.y;
    if (up < side) {
      p.y += up;
      n.x = n.z = 0;
      n.y = 1;
      return up;
    }
    p.x += (dx / d) * side;
    p.z += (dz / d) * side;
    n.x = dx / d;
    n.y = 0;
    n.z = dz / d;
    return side;
  }

  /**
   * Clearance check for planning: is the point at least `margin` above ground and water, as
   * far from any cliff (sampled round it), and clear of arches, bergs and masts by as much?
   */
  clear(x: number, y: number, z: number, margin: number): boolean {
    if (y < Math.max(this.ground(x, z), Config.world.waterLevel) + margin) return false;
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      if (this.ground(x + Math.sin(a) * margin, z + Math.cos(a) * margin) > y - 2) return false;
    }
    for (const a of this.nearArches(x, z)) if (this.inArch(a, x, y, z, margin)) return false;
    if (y < 80 && this.bergAt(x, y, z, margin)) return false;
    if (this.sites.shipAt(x, y, z, margin)) return false;
    return !this.mastAt(x, y, z, margin);
  }
}

/**
 * Where a whale is at time t (pure): round its circle at a steady pace; every WHALE_CYCLE s it
 * rises, its back rolling out of the water for a third of the cycle, blowing as it breaks the
 * surface, then sounds. Each whale keeps its own phase.
 */
export function whalePose(w: Whale, t: number, out: WhalePose): WhalePose {
  const a = (t * WHALE_SPEED * w.dir) / w.R + w.seed * 40;
  out.x = w.cx + Math.sin(a) * w.R;
  out.z = w.cz + Math.cos(a) * w.R;
  out.yaw = a + (Math.PI / 2) * w.dir;
  const c = (((t / WHALE_CYCLE + w.seed * 7.3) % 1) + 1) % 1;
  if (c < WHALE_UP) {
    const s = c / WHALE_UP;
    out.y = -3.2 + 3.9 * Math.sin(Math.PI * s);
    // Nose up as it rises, down as it rolls under.
    out.pitch = -0.32 * Math.cos(Math.PI * s);
    out.blow = smoothstep(0.08, 0.16, s) * (1 - smoothstep(0.24, 0.5, s));
  } else {
    out.y = -6;
    out.pitch = 0;
    out.blow = 0;
  }
  return out;
}
