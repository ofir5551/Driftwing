import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import { softAbs } from '../fjord/FjordLayout';
import { createNoise2D, fbm, hash2, mulberry32, type Noise2D } from '../noise';

/**
 * The Storm Coast's plan as one pure, seeded function of position (no Three.js, unit-tested),
 * after the Cliffs of Moher: green land and a wild sea split along the zero contour of a low,
 * smooth noise, so the coast runs in long walls with a gentle headland now and then; the land
 * ends in sheer cliffs of layered shale and sandstone 60-180 m high and rises gently inland as
 * a green plateau of walled fields. A few stacks stand close under the highest cliffs, pieces
 * broken off them (never out in open sea); the Old Man (after Branaunmore) stands off the wall
 * ahead of the spawn with a narrow sound between, a round tower (after O'Brien's) on the cliff
 * top above it, the home lighthouse further on. More lighthouses keep the headlands, and harbour
 * villages sit where the cliffs come down to a beach. The terrain, collisions, wisp planner and
 * scenery all read it.
 */

/** A sea stack: a block of layered rock from the sea floor (`y0`) to its grassy top. */
export interface Stack {
  x: number;
  z: number;
  y0: number;
  /** Half its length (along `yaw`; its foot flares wider, its top narrows: `stackProfile`). */
  r: number;
  /** Its width across as a share of its length: a slab broken off the cliff, not a column. */
  sq: number;
  top: number;
  shape: number;
  yaw: number;
  seed: number;
  /** The Old Man, off the wall ahead of the spawn (a find: ribbons never cross its top). */
  home: boolean;
}

/** A lighthouse on a headland: a tower `h` tall of radius `r` from its base `y0`. */
export interface Light {
  x: number;
  z: number;
  y0: number;
  r: number;
  h: number;
  /** Which way the sea lies (the keeper's cottage stands behind, inland). */
  yaw: number;
  home: boolean;
}

/** A house of a harbour village (its own frame: x across, z along `yaw`, the front to +z). */
export interface House {
  x: number;
  z: number;
  y: number;
  yaw: number;
  /** Half width and half length of the walls. */
  w: number;
  l: number;
  /** Eaves and ridge heights over `y`. */
  eave: number;
  ridge: number;
  /** 0 a whitewashed cottage, 1 a tarred house under turf, 2 the chapel. */
  kind: number;
  tint: number;
}

/** A harbour village in a cove: the shore point, the way out to sea, its pier and houses. */
export interface Village {
  x: number;
  z: number;
  /** Unit vector out to sea. */
  nx: number;
  nz: number;
  id: number;
  /** Built on first use (the houses read the terrain, which reads the village). */
  houses: House[] | null;
}

/** A round stone tower on the cliff top (after O'Brien's Tower), solid. */
export interface Tower {
  x: number;
  z: number;
  y0: number;
  r: number;
  h: number;
}

/** Stack silhouettes: the foot's flare, the top's narrowing (shares of the radius). */
export const STACK_SHAPES = [
  { foot: 1.16, top: 0.9 }, // a sheer block
  { foot: 1.24, top: 0.74 }, // stepped back in tiers toward the top
  { foot: 1.38, top: 0.95 }, // a stout block on a skirt of fallen rock
] as const;
/** m beyond its own grid cell a stack may stand (stacksNear searches that much further). */
const STACK_STRAY = 480;
/** Metres every stack reaches under the sea. */
const STACK_FOOT = -14;
/** Deck height of the piers over the water, their half width and length out to sea. */
export const PIER_Y = 2.4;
export const PIER_W = 2.6;
export const PIER_OUT = 42;
const CELL_CACHE = 5000;
/** hash2 of a cell, offset far from the origin (mirrored cells would otherwise match). */
const cellHash = (i: number, j: number, seed: number) => hash2(i + 7919, j + 4513, seed);

/**
 * Radius of a stack at fraction t of its height, in its radii: the flared foot down in the
 * sea, the column, narrowing toward a flat grassy top whose rim rounds over. The mesh is lathed
 * from this (ledges only ever cut in) and the collisions test against it.
 */
export function stackProfile(shape: number, t: number): number {
  if (t >= 1) return 0;
  const S = STACK_SHAPES[shape];
  let r = lerp(S.foot, 1, smoothstep(0, 0.22, t)) * lerp(1, S.top, smoothstep(0.25, 1, t));
  if (t > 0.985) r *= Math.sqrt(Math.max(0, 1 - ((t - 0.985) / 0.015) ** 2));
  return r;
}

export class CoastLayout {
  readonly seed: number;
  readonly spawn = { x: 0, y: 14, z: 0, yaw: 0 };
  /** The Old Man: the great stack off the wall ahead of the spawn, the sound between. */
  readonly oldMan: Stack = {
    x: 0,
    z: 0,
    y0: STACK_FOOT,
    r: 20,
    sq: 0.72,
    top: 68,
    shape: 1,
    yaw: 0,
    seed: 0.71,
    home: true,
  };
  /** The round tower on the cliff top over the Old Man. */
  readonly tower: Tower = { x: 0, z: 0, y0: 0, r: 3.8, h: 12 };
  /** The lighthouse on the cliffs further along from the Old Man. */
  readonly homeLight: Light;
  /** The last solid a query hit, as a box: x0, y0, z0, x1, y1, z1 (y0 = base, y1 = top). */
  readonly hit = new Float64Array(6);
  /** Scratch results of `coast()`: the noise, its gradient (per metre). */
  cv = 0;
  cgx = 0;
  cgz = 0;
  private readonly nCoast: Noise2D;
  private readonly nWig: Noise2D;
  private readonly nCliff: Noise2D;
  private readonly nCrag: Noise2D;
  private readonly nMoor: Noise2D;
  private readonly nBed: Noise2D;
  private readonly nField: Noise2D;
  private readonly nGorse: Noise2D;
  private readonly stacks = new Map<number, Stack | null>();
  private readonly lights = new Map<number, Light | null>();
  private readonly villages = new Map<number, Village | null>();
  private readonly gVillages: Village[] = [];
  private readonly gStacks: Stack[] = [];
  private readonly gLights: Light[] = [];
  /** The opening run, from the spawn along the wall through the sound and on past it. */
  private readonly run = { x0: 0, z0: 0, x1: 0, z1: 0 };
  private readonly fieldAngle: number;
  /** The way inland, across the coast as a whole (the ocean lies the other way). */
  private readonly oceanX: number;
  private readonly oceanZ: number;

  constructor(seed: number) {
    this.seed = seed;
    this.nCoast = createNoise2D(seed + 801);
    this.nWig = createNoise2D(seed + 802);
    this.nCliff = createNoise2D(seed + 803);
    this.nCrag = createNoise2D(seed + 804);
    this.nMoor = createNoise2D(seed + 805);
    this.nBed = createNoise2D(seed + 806);
    this.nField = createNoise2D(seed + 807);
    this.nGorse = createNoise2D(seed + 808);
    this.fieldAngle = hash2(3, 5, seed + 810) * Math.PI;
    const ocean = hash2(7, 11, seed + 811) * Math.PI * 2;
    this.oceanX = Math.sin(ocean);
    this.oceanZ = Math.cos(ocean);
    this.placeOpening();
    // The lighthouse on the cliff top further along (inland of the lip).
    const lx = this.lx;
    const lz = this.lz;
    this.coast(lx, lz);
    this.homeLight = {
      x: lx,
      z: lz,
      y0: 0,
      r: 3.3,
      h: 19,
      yaw: Math.atan2(-this.cgx, -this.cgz),
      home: true,
    };
    this.homeLight.y0 = this.height(lx, lz) - 0.4;
    const T = this.tower;
    T.y0 = this.height(T.x, T.z) - 0.3;
  }

  private lx = 0;
  private lz = 0;

  /** The way inland across the coast as a whole (unit x, z): the swell and the storm come in on it. */
  get inlandX(): number {
    return this.oceanX;
  }

  get inlandZ(): number {
    return this.oceanZ;
  }

  // --- The coast -------------------------------------------------------------------------------

  private coastNoise(x: number, z: number): number {
    const K = Config.coast;
    const s = K.coastScale;
    // One endless coast, the ocean to one side: a gentle tilt across the land-and-sea noise,
    // so its zero contour meanders in headlands and bays but never closes round on itself.
    // Without it the sea came in enclosed bays a few kilometres round, and a journey walking
    // the shore of the one the bird started in found nothing further to fly to.
    const across = (x * this.oceanX + z * this.oceanZ) * K.tilt;
    const base =
      fbm(this.nCoast, x * s, z * s, 3) +
      K.wiggle * 0.5 * this.nWig(x * s * 3.7, z * s * 3.7) +
      K.landBias +
      across;
    // Bays and buttresses tens of metres across in the wall's line (a smooth line read as a
    // dam), too slight to turn the coast's direction, and only near the shore: out on the
    // plateau, where the noise lies near zero over a flat, they raised little pits ringed with
    // cliff and spires among the fields.
    const near = 1 - smoothstep(0.012, 0.03, Math.abs(base));
    if (near <= 0) return base;
    return (
      base +
      near *
        K.jag *
        (this.nWig(x * 0.009 + 31.7, z * 0.009 - 12.3) + 0.5 * this.nCrag(x * 0.024, z * 0.024))
    );
  }

  /**
   * Signed distance (m) from (x, z) to the shoreline, positive on land: the noise over the
   * length of its gradient (first order, as Aurora Fjords' fjords). Leaves the noise and its
   * gradient in cv and cgx/cgz.
   */
  coast(x: number, z: number): number {
    const e = 3;
    const v = this.coastNoise(x, z);
    const gx = (this.coastNoise(x + e, z) - v) / e;
    const gz = (this.coastNoise(x, z + e) - v) / e;
    this.cv = v;
    this.cgx = gx;
    this.cgz = gz;
    return clamp(v / Math.max(Math.hypot(gx, gz), 1e-6), -600, 600);
  }

  /** One Newton step from (x, z) toward the shoreline; writes into `out`. */
  toShore(x: number, z: number, out: { x: number; z: number }): void {
    this.coast(x, z);
    const g2 = Math.max(this.cgx * this.cgx + this.cgz * this.cgz, 1e-12);
    out.x = x - (this.cv * this.cgx) / g2;
    out.z = z - (this.cv * this.cgz) / g2;
  }

  /** The way along the coast at (x, z) with the land on the left, or the other way (nearer yaw). */
  along(x: number, z: number, yaw: number): number {
    this.coast(x, z);
    const a = Math.atan2(-this.cgz, this.cgx);
    return Math.sin(a) * Math.sin(yaw) + Math.cos(a) * Math.cos(yaw) >= 0 ? a : a + Math.PI;
  }

  /**
   * The spawn, the Old Man and the run between: a long, near-straight stretch of wall near the
   * origin where the bird starts out low over the sea with the cliffs on its left and flies
   * along them, through the sound between the wall and the Old Man. Candidates round the
   * origin, the nearest whose lane stays a stone's throw off the foot the whole way.
   */
  private placeOpening(): void {
    const K = Config.coast;
    const p = { x: 0, z: 0 };
    const O = this.oldMan;
    const lane = K.openingLane;
    const foot = O.r * STACK_SHAPES[O.shape].foot;
    for (let r = 0; r < 9000; r += 70)
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + r * 0.01;
        p.x = Math.sin(a) * r;
        p.z = Math.cos(a) * r;
        for (let i = 0; i < 8; i++) this.toShore(p.x, p.z, p);
        if (Math.abs(this.coast(p.x, p.z)) > 2) continue;
        const sx0 = p.x;
        const sz0 = p.z;
        // Walk along the coast (land on the left) to the Old Man, and on to the lighthouse.
        this.coast(sx0, sz0);
        let h = Math.atan2(-this.cgz, this.cgx);
        const h0 = h;
        let x = sx0;
        let z = sz0;
        let qx = 0;
        let qz = 0;
        for (let d = 0; d < K.oldManAhead + K.lightAhead; d += 10) {
          h = this.along(x, z, h);
          x += Math.sin(h) * 10;
          z += Math.cos(h) * 10;
          for (let i = 0; i < 2; i++) this.toShore(x, z, p);
          x = p.x;
          z = p.z;
          if (d + 10 >= K.oldManAhead && qx === 0 && qz === 0) {
            qx = x;
            qz = z;
          }
        }
        // The lane: `lane` out from the foot at the spawn and at the Old Man.
        this.coast(sx0, sz0);
        let g = Math.hypot(this.cgx, this.cgz) || 1;
        const sx = sx0 - (this.cgx / g) * lane;
        const sz = sz0 - (this.cgz / g) * lane;
        this.coast(qx, qz);
        g = Math.hypot(this.cgx, this.cgz) || 1;
        const nx = -this.cgx / g;
        const nz = -this.cgz / g;
        const gx = qx + nx * lane;
        const gz = qz + nz * lane;
        const yaw = Math.atan2(gx - sx, gz - sz);
        if (Math.abs(Math.atan2(Math.sin(yaw - h0), Math.cos(yaw - h0))) > 0.5) continue;
        // The Old Man beyond the lane: the sound between it and the wall is the way.
        // Its length runs out to sea (its broad face to the bird coming along the wall).
        const ox = qx + nx * (lane + K.oldManGap + foot);
        const oz = qz + nz * (lane + K.oldManGap + foot);
        if (!this.openRun(sx, sz, yaw, Math.hypot(gx - sx, gz - sz), ox, oz, foot)) continue;
        this.spawn.x = sx;
        this.spawn.z = sz;
        this.spawn.yaw = yaw;
        O.x = ox;
        O.z = oz;
        O.yaw = Math.atan2(nx, nz);
        this.run.x0 = sx;
        this.run.z0 = sz;
        this.run.x1 = gx + Math.sin(yaw) * 160;
        this.run.z1 = gz + Math.cos(yaw) * 160;
        // The tower on the cliff top just short of the Old Man, back from the lip.
        const T = this.tower;
        T.x = qx - Math.sin(yaw) * 55 - nx * 24;
        T.z = qz - Math.cos(yaw) * 55 - nz * 24;
        // The lighthouse on along the wall.
        this.coast(x, z);
        g = Math.hypot(this.cgx, this.cgz) || 1;
        this.lx = x + (this.cgx / g) * 26;
        this.lz = z + (this.cgz / g) * 26;
        return;
      }
  }

  /**
   * Whether the lane from the spawn along `yaw` for `len` m and on past the Old Man keeps over
   * water a stone's throw off the wall (never into a bay that would leave the cliffs far off,
   * never across a point), and the Old Man stands in the sea clear of the lane.
   */
  private openRun(
    sx: number,
    sz: number,
    yaw: number,
    len: number,
    ox: number,
    oz: number,
    foot: number,
  ): boolean {
    if (len < 300 || len > 700) return false;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    let near = 0;
    let n = 0;
    for (let s = 0; s < len + 160; s += 8) {
      const d = this.coast(sx + fx * s, sz + fz * s);
      if (d > -12) return false;
      n++;
      if (d > -60) near++;
    }
    if (near < n * 0.8) return false;
    if (this.coast(ox, oz) > -(foot + 10)) return false;
    // Clear of the lane's line by its whole width and a margin.
    const side = Math.abs((ox - sx) * -fz + (oz - sz) * fx);
    return side > foot + 22;
  }

  /** Whether (x, z) is within `pad` of the opening run (spawn, the sound and on past it). */
  nearRun(x: number, z: number, pad: number): boolean {
    const R = this.run;
    const ex = R.x1 - R.x0;
    const ez = R.z1 - R.z0;
    const L2 = ex * ex + ez * ez || 1;
    const t = clamp(((x - R.x0) * ex + (z - R.z0) * ez) / L2, 0, 1);
    return Math.hypot(x - R.x0 - ex * t, z - R.z0 - ez * t) < pad;
  }

  // --- Ground ----------------------------------------------------------------------------------

  /**
   * The cliffs' height at (x, z): wandering slowly along the coast, from 60 m to great walls,
   * at their highest along the opening, coming down to a beach in a village's cove.
   */
  cliffH(x: number, z: number): number {
    const K = Config.coast;
    const n = fbm(this.nCliff, x * K.cliffScale, z * K.cliffScale, 2);
    let h = K.cliffMin + (K.cliffMax - K.cliffMin) * smoothstep(-0.5, 0.5, n);
    const O = this.oldMan;
    const dq = Math.hypot(x - O.x, z - O.z);
    if (dq < 900) h = Math.max(h, lerp(K.openingCliff, h, smoothstep(500, 900, dq)));
    return Math.min(h, lerp(3.2, h, this.cove(x, z)));
  }

  /** 0 in a village's cove (the cliffs fall away to its beach), 1 away from any. */
  cove(x: number, z: number): number {
    const reach = Config.coast.villageReach;
    const list = this.villagesNear(x, z, reach * 3.5, this.gVillages);
    let f = 1;
    for (const v of list) {
      const d = Math.hypot(x - v.x, z - v.z);
      // The land comes down to the beach over a few hundred metres: a valley, not a ravine.
      f = Math.min(f, smoothstep(reach * 0.6, reach * 3.4, d));
    }
    return f;
  }

  /** How far the plateau rises inland (before its ramp up from the cliff tops): long swells. */
  private moor(x: number, z: number): number {
    const n = 0.5 + 0.5 * fbm(this.nMoor, x * 0.0009, z * 0.0009, 2);
    return Config.coast.moor * n;
  }

  /**
   * Terrain: the sea floor shelving up to the cliff foot, the cliff face (sheer from the foot,
   * rounding over only at the lip, scored by shallow buttresses and gullies), then the plateau
   * rising gently inland. Where the cliff is low (a cove) the face lies back into a beach.
   */
  height(x: number, z: number): number {
    const K = Config.coast;
    const d = this.coast(x, z);
    // Read now: cliffH's cove lookup can run coast() again and overwrite it.
    const v = this.cv;
    const bed = K.bed + 6 * this.nBed(x * 0.004, z * 0.004);
    const foot = -2.2;
    if (d <= 0) return lerp(foot, bed, smoothstep(0, -90, d));
    const top = this.cliffH(x, z);
    const W = K.wall + top * 0.05 + Math.max(0, 18 - top) * 2.6;
    // Ribs and gullies down the face, a few metres in and out every couple of dozen metres
    // along it: the wall's line pushed back and forth (on a face this steep a change in height
    // would move it by a hand's breadth), so the face is broken rock and not a smooth panel.
    const t = clamp((d + this.rib(x, z)) / W, 0, 1);
    const u = 1 - (1 - t) * (1 - t);
    const crag =
      (1 - softAbs(this.nCrag(x * 0.05, z * 0.05), 0.02)) * K.crag * top * Math.sin(Math.PI * t);
    let y = foot + (top - foot) * u + crag * smoothstep(20, 40, top);
    if (d > W) {
      // The distance is the noise over its gradient, which leaps where the gradient vanishes
      // (a hollow or a saddle in the noise inland): capped by the noise itself, smooth there,
      // or the rise turned on at single points and stood needles of rock on the plateau.
      const ramp = Math.min(smoothstep(W, W + 700, d), smoothstep(0, 0.32, v));
      y += this.moor(x, z) * ramp * (0.25 + 0.75 * this.cove(x, z));
    }
    return y;
  }

  /** m the face's ribs and gullies push the wall's line out (+) or in (-) at (x, z). */
  rib(x: number, z: number): number {
    return (
      Config.coast.rib *
      (this.nCrag(x * 0.045 + 13.1, z * 0.045 - 7.7) +
        0.45 * this.nCrag(x * 0.11 - 3.3, z * 0.11 + 9.9))
    );
  }

  /** 0..1: walled fields, on the lower moor away from the cliff edge and round the villages. */
  field(x: number, z: number, y: number): number {
    const d = this.coast(x, z);
    const n = fbm(this.nField, x * 0.0028, z * 0.0028, 2);
    const village = 1 - this.cove(x, z);
    return (
      smoothstep(28, 55, d) *
      Math.max(smoothstep(-0.15, 0.2, n), village * 0.9) *
      (1 - smoothstep(45, 75, y))
    );
  }

  /** The fields' grid: (u, v) in walls' cells, along the region's angle. */
  fieldGrid(x: number, z: number, out: { u: number; v: number }): void {
    const c = Math.cos(this.fieldAngle);
    const s = Math.sin(this.fieldAngle);
    const C = Config.coast.fieldCell;
    out.u = (x * c - z * s) / C;
    out.v = (x * s + z * c) / C;
  }

  get fieldYaw(): number {
    return this.fieldAngle;
  }

  /** 0..1 gorse and bracken on the rough ground: off the fields, the cliff lip and the cove. */
  gorse(x: number, z: number): number {
    const d = this.coast(x, z);
    const n = fbm(this.nGorse, x * 0.006, z * 0.006, 2);
    const y = this.height(x, z);
    return (
      smoothstep(0.05, 0.4, n) *
      smoothstep(14, 30, d) *
      smoothstep(6, 12, y) *
      (1 - this.field(x, z, y)) *
      this.cove(x, z)
    );
  }

  /**
   * The terrain's painted-ground attribute at a vertex (land.ts): distance from the shore (m,
   * clamped), the fields' share and the cliff's height here. Written into `out` at `o`.
   */
  landAt(x: number, z: number, y: number, out: Float32Array, o: number): void {
    const d = this.coast(x, z);
    out[o] = clamp(d, -60, 200);
    out[o + 1] = d > 20 ? this.field(x, z, y) : 0;
    out[o + 2] = d > -40 && d < 60 ? this.cliffH(x, z) : 0;
  }

  // --- Villages --------------------------------------------------------------------------------

  /** The harbour village in grid cell (i, j), if any. Cached; pure per seed. */
  village(i: number, j: number): Village | null {
    const key = (i + 0x8000) * 0x10000 + (j + 0x8000);
    const got = this.villages.get(key);
    if (got !== undefined) return got;
    if (this.villages.size > CELL_CACHE) this.villages.clear();
    const K = Config.coast;
    const C = K.villageCell;
    const s = this.seed;
    let v: Village | null = null;
    if (cellHash(i, j, s + 820) < K.villageChance) {
      const p = {
        x: (i + 0.25 + 0.5 * cellHash(i, j, s + 821)) * C,
        z: (j + 0.25 + 0.5 * cellHash(i, j, s + 822)) * C,
      };
      const cx = p.x;
      const cz = p.z;
      for (let k = 0; k < 10; k++) this.toShore(p.x, p.z, p);
      const ok =
        Math.abs(this.coast(p.x, p.z)) < 2 &&
        Math.hypot(p.x - cx, p.z - cz) < C * 0.45 &&
        Math.hypot(p.x - this.oldMan.x, p.z - this.oldMan.z) > 1100 &&
        Math.hypot(p.x - this.spawn.x, p.z - this.spawn.z) > 700;
      if (ok) {
        this.coast(p.x, p.z);
        const g = Math.hypot(this.cgx, this.cgz) || 1;
        // A cove wants open water in front: the sea a pier's length out, and beyond.
        const nx = -this.cgx / g;
        const nz = -this.cgz / g;
        if (this.coast(p.x + nx * 90, p.z + nz * 90) < -60)
          v = {
            x: p.x,
            z: p.z,
            nx,
            nz,
            id: Math.round(cellHash(i, j, s + 823) * 1e6),
            houses: null,
          };
      }
    }
    this.villages.set(key, v);
    return v;
  }

  /** Villages whose harbour lies within `r` of (x, z), into `out` (cleared first). */
  villagesNear(x: number, z: number, r: number, out: Village[]): Village[] {
    out.length = 0;
    const C = Config.coast.villageCell;
    const i0 = Math.floor((x - r) / C);
    const i1 = Math.floor((x + r) / C);
    const j0 = Math.floor((z - r) / C);
    const j1 = Math.floor((z + r) / C);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const v = this.village(i, j);
        if (v && Math.hypot(v.x - x, v.z - z) < r) out.push(v);
      }
    return out;
  }

  /**
   * A village's houses (built on first use): cottages and turf-roofed houses scattered up the
   * cove's slopes facing the sea, and one chapel, on ground that is not too steep.
   */
  houses(v: Village): House[] {
    if (v.houses) return v.houses;
    const list: House[] = (v.houses = []);
    const rand = mulberry32(v.id + 17);
    const reach = Config.coast.villageReach;
    const tx = v.nz;
    const tz = -v.nx;
    const want = 13 + Math.floor(rand() * 8);
    for (let k = 0; k < 140 && list.length < want; k++) {
      const a = (rand() * 2 - 1) * reach * 0.9;
      const b = 14 + rand() * reach * 0.75;
      const x = v.x + tx * a - v.nx * b;
      const z = v.z + tz * a - v.nz * b;
      // Off the pier's line up the beach, and apart.
      if (Math.abs(a) < 9 && b < 30) continue;
      if (this.coast(x, z) < 10) continue;
      const y = this.height(x, z);
      const sl =
        Math.abs(this.height(x + 4, z) - this.height(x - 4, z)) +
        Math.abs(this.height(x, z + 4) - this.height(x, z - 4));
      if (sl > 3.6 || y < 2) continue;
      let crowd = false;
      for (const h of list) if (Math.hypot(h.x - x, h.z - z) < 13) crowd = true;
      if (crowd) continue;
      const chapel = list.length === 4;
      const kind = chapel ? 2 : rand() < 0.4 ? 1 : 0;
      list.push({
        x,
        z,
        y: y - 0.4,
        yaw: Math.atan2(v.nx, v.nz) + (rand() - 0.5) * 0.5,
        w: chapel ? 3.4 : 2.5 + rand() * 0.5,
        l: chapel ? 6 : 3.4 + rand() * 1.2,
        eave: chapel ? 4.2 : 2.9,
        ridge: chapel ? 7.4 : 5.4,
        kind,
        tint: rand(),
      });
    }
    return list;
  }

  /**
   * What is built over (x, z) for the flight floor: a house's roof (soft, the bird skims it)
   * or a pier's deck; -Infinity elsewhere.
   */
  built(x: number, z: number): number {
    const list = this.villagesNear(x, z, Config.coast.villageReach * 1.2, this.gVillages);
    let y = -Infinity;
    for (const v of list) {
      // The pier: from the beach straight out to sea.
      const a = (x - v.x) * v.nx + (z - v.z) * v.nz;
      const b = (x - v.x) * v.nz - (z - v.z) * v.nx;
      if (a > -6 && a < PIER_OUT && Math.abs(b) < PIER_W) y = Math.max(y, PIER_Y);
      for (const h of this.houses(v)) {
        const dx = x - h.x;
        const dz = z - h.z;
        if (dx * dx + dz * dz > 50) continue;
        const c = Math.cos(h.yaw);
        const s = Math.sin(h.yaw);
        // Its length runs across the way it faces (the long side to the sea), the ridge along it.
        const u = Math.abs(dx * c - dz * s);
        const w = Math.abs(dx * s + dz * c);
        if (u > h.l + 0.4 || w > h.w + 0.4) continue;
        y = Math.max(y, h.y + h.eave + (h.ridge - h.eave) * (1 - w / (h.w + 0.4)));
      }
    }
    return y;
  }

  // --- Lighthouses -----------------------------------------------------------------------------

  /** The lighthouse in grid cell (i, j), if any (the home one is separate). Cached. */
  light(i: number, j: number): Light | null {
    const key = (i + 0x8000) * 0x10000 + (j + 0x8000);
    const got = this.lights.get(key);
    if (got !== undefined) return got;
    if (this.lights.size > CELL_CACHE) this.lights.clear();
    const K = Config.coast;
    const C = K.lightCell;
    const s = this.seed;
    let L: Light | null = null;
    if (cellHash(i, j, s + 830) < K.lightChance) {
      const p = {
        x: (i + 0.2 + 0.6 * cellHash(i, j, s + 831)) * C,
        z: (j + 0.2 + 0.6 * cellHash(i, j, s + 832)) * C,
      };
      for (let k = 0; k < 10; k++) this.toShore(p.x, p.z, p);
      if (Math.abs(this.coast(p.x, p.z)) < 2) {
        const g = Math.hypot(this.cgx, this.cgz) || 1;
        const nx = -this.cgx / g;
        const nz = -this.cgz / g;
        const x = p.x - nx * 24;
        const z = p.z - nz * 24;
        const far =
          Math.hypot(x - this.lx, z - this.lz) > 900 &&
          this.villagesNear(x, z, 450, this.gVillages).length === 0;
        if (far && this.cliffH(x, z) > 30 && this.coast(x, z) > 16) {
          L = {
            x,
            z,
            y0: 0,
            r: 3.1,
            h: 15 + 6 * cellHash(i, j, s + 833),
            yaw: Math.atan2(nx, nz),
            home: false,
          };
          L.y0 = this.height(x, z) - 0.4;
        }
      }
    }
    this.lights.set(key, L);
    return L;
  }

  /** Lighthouses within `r` of (x, z) (the home one included), into `out` (cleared first). */
  lightsNear(x: number, z: number, r: number, out: Light[]): Light[] {
    out.length = 0;
    const H = this.homeLight;
    if (H && Math.hypot(H.x - x, H.z - z) < r) out.push(H);
    const C = Config.coast.lightCell;
    for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++)
      for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) {
        const L = this.light(i, j);
        if (L && Math.hypot(L.x - x, L.z - z) < r) out.push(L);
      }
    return out;
  }

  // --- Stacks ----------------------------------------------------------------------------------

  /** The sea stack in grid cell (i, j), if any (the Old Man is separate). Cached. */
  stack(i: number, j: number): Stack | null {
    const key = (i + 0x8000) * 0x10000 + (j + 0x8000);
    const got = this.stacks.get(key);
    if (got !== undefined) return got;
    if (this.stacks.size > CELL_CACHE * 3) this.stacks.clear();
    const st = this.makeStack(i, j);
    this.stacks.set(key, st);
    return st;
  }

  private makeStack(i: number, j: number): Stack | null {
    const K = Config.coast;
    const C = K.stackCell;
    const s = this.seed;
    if (cellHash(i, j, s + 843) > K.stackChance) return null;
    const x0 = (i + 0.15 + 0.7 * cellHash(i, j, s + 840)) * C;
    const z0 = (j + 0.15 + 0.7 * cellHash(i, j, s + 841)) * C;
    // Only under the high walls: a stack is a piece of the cliff the sea cut off, so it stands
    // close in front of one, never out in open water.
    const p = { x: x0, z: z0 };
    for (let k = 0; k < 6; k++) this.toShore(p.x, p.z, p);
    if (Math.abs(this.coast(p.x, p.z)) > 3) return null;
    const cliff = this.cliffH(p.x, p.z);
    if (cliff < K.stackCliff) return null;
    const g = Math.hypot(this.cgx, this.cgz) || 1;
    const nx = -this.cgx / g;
    const nz = -this.cgz / g;
    const r = K.stackMin + (K.stackMax - K.stackMin) * cellHash(i, j, s + 842);
    const sq = 0.55 + 0.35 * cellHash(i, j, s + 849);
    const shape = cellHash(i, j, s + 846) < 0.45 ? 1 : cellHash(i, j, s + 845) < 0.4 ? 2 : 0;
    const across = r * STACK_SHAPES[shape].foot * sq;
    const out = K.stackNear + across + (K.stackFar - K.stackNear) * cellHash(i, j, s + 844);
    const x = p.x + nx * out;
    const z = p.z + nz * out;
    // Near its own cell (the walk to the shore can carry it far off): stacksNear finds a stack
    // by its cell, and one beyond the cells it searched had no rock to glance off.
    const M = STACK_STRAY;
    if (x < i * C - M || x > (i + 1) * C + M || z < j * C - M || z > (j + 1) * C + M) return null;
    // Water all round it (a stack in a bay's mouth could otherwise stand in the shallows).
    if (this.coast(x, z) > -(K.stackNear + across * 0.8)) return null;
    // Off the opening run, the Old Man and the harbours' water.
    if (this.nearRun(x, z, 50 + r * 1.4)) return null;
    const O = this.oldMan;
    if (Math.hypot(x - O.x, z - O.z) < 260) return null;
    if (this.villagesNear(x, z, Config.coast.villageReach + 160 + r, this.gVillages).length > 0)
      return null;
    // Lower than the wall it broke from, its long side along it.
    const top = clamp(cliff * (0.45 + 0.3 * cellHash(i, j, s + 847)), 30, 120);
    return {
      x,
      z,
      y0: STACK_FOOT,
      r,
      sq,
      top,
      shape,
      yaw: Math.atan2(nz, -nx) + (cellHash(i, j, s + 848) - 0.5) * 0.5,
      seed: cellHash(i, j, s + 848),
      home: false,
    };
  }

  /** Stacks that could reach within `pad` of (x, z) (the Old Man included), into `out`. */
  stacksNear(x: number, z: number, pad: number, out: Stack[]): Stack[] {
    out.length = 0;
    const O = this.oldMan;
    if (Math.hypot(O.x - x, O.z - z) < O.r * 1.5 + pad) out.push(O);
    const K = Config.coast;
    const C = K.stackCell;
    // Every stack stands within STACK_STRAY of its own cell.
    const R = K.stackMax * 1.5 + STACK_STRAY + pad;
    for (let j = Math.floor((z - R) / C); j <= Math.floor((z + R) / C); j++)
      for (let i = Math.floor((x - R) / C); i <= Math.floor((x + R) / C); i++) {
        const st = this.stack(i, j);
        if (!st) continue;
        const reach = st.r * STACK_SHAPES[st.shape].foot + pad;
        if ((st.x - x) ** 2 + (st.z - z) ** 2 < reach * reach) out.push(st);
      }
    return out;
  }

  /** A stack's radius at height y (its profile), or -1 above or below it. */
  stackR(st: Stack, y: number): number {
    const t = (y - st.y0) / (st.top - st.y0);
    if (t < 0 || t >= 1) return -1;
    return st.r * stackProfile(st.shape, t);
  }

  // --- Solids ----------------------------------------------------------------------------------

  private inLight(L: Light | Tower, x: number, y: number, z: number, margin: number): boolean {
    if (y < L.y0 - margin || y > L.y0 + L.h + 2 + margin) return false;
    if (Math.hypot(x - L.x, z - L.z) > L.r + 0.6 + margin) return false;
    const H = this.hit;
    H[0] = L.x - L.r;
    H[1] = L.y0;
    H[2] = L.z - L.r;
    H[3] = L.x + L.r;
    H[4] = L.y0 + L.h + 2;
    H[5] = L.z + L.r;
    return true;
  }

  /**
   * Distance from a stack's axis in its own plan, the across axis stretched by 1/sq so the slab
   * is a circle of its length's radius (`margin` is spread the same way, a little generous on
   * the narrow sides).
   */
  private stackD(st: Stack, x: number, z: number): number {
    const dx = x - st.x;
    const dz = z - st.z;
    const c = Math.cos(st.yaw);
    const s = Math.sin(st.yaw);
    return Math.hypot((dx * c - dz * s) / st.sq, dx * s + dz * c);
  }

  private inStack(st: Stack, x: number, y: number, z: number, margin: number): boolean {
    if (y < st.y0 - margin || y > st.top + margin) return false;
    const d = this.stackD(st, x, z);
    const rr = Math.max(this.stackR(st, Math.min(y, st.top - 0.01)), st.r * 0.5);
    if (d > rr + margin / st.sq) return false;
    const H = this.hit;
    H[0] = st.x - st.r;
    H[1] = st.y0;
    H[2] = st.z - st.r;
    H[3] = st.x + st.r;
    H[4] = st.top;
    H[5] = st.z + st.r;
    return true;
  }

  /**
   * Top of whatever solid contains the point grown by `margin`, or -Infinity: a lighthouse, the
   * tower, a stack, or the cliffs (terrain above the beach, no underside), so the city's
   * look-ahead steers along the coast.
   */
  solidTop(x: number, y: number, z: number, margin: number): number {
    const t = this.standingTop(x, y, z, margin);
    if (t !== -Infinity) return t;
    const g = this.height(x, z);
    if (g < 4 || y > g + margin) return -Infinity;
    const H = this.hit;
    H[0] = x - 1;
    H[1] = -Infinity;
    H[2] = z - 1;
    H[3] = x + 1;
    H[4] = g;
    H[5] = z + 1;
    return g;
  }

  /** Top of the lighthouse, tower or stack containing the point grown by `margin`, or -Infinity. */
  private standingTop(x: number, y: number, z: number, margin: number): number {
    const ls = this.lightsNear(x, z, 40, this.gLights);
    for (const L of ls) if (this.inLight(L, x, y, z, margin)) return this.hit[4];
    if (this.inLight(this.tower, x, y, z, margin)) return this.hit[4];
    const ss = this.stacksNear(x, z, margin, this.gStacks);
    for (const st of ss) if (this.inStack(st, x, y, z, margin)) return st.top;
    return -Infinity;
  }

  /**
   * Push a point out of a lighthouse, the tower or a stack (grown by margin), the shortest way:
   * out from its axis or up over its top. Terrain is the flight model's floor. Returns the
   * distance moved; the normal goes in `n`.
   */
  pushPoint(
    p: { x: number; y: number; z: number },
    margin: number,
    n: { x: number; y: number; z: number },
  ): number {
    let moved = 0;
    for (const L of this.lightsNear(p.x, p.z, 40, this.gLights))
      if (this.inLight(L, p.x, p.y, p.z, margin - 0.6))
        moved += this.pushColumn(p, L.x, L.z, L.r + 0.6, L.y0 + L.h + 2, margin, n);
    const T = this.tower;
    if (this.inLight(T, p.x, p.y, p.z, margin - 0.6))
      moved += this.pushColumn(p, T.x, T.z, T.r + 0.6, T.y0 + T.h + 2, margin, n);
    for (const st of this.stacksNear(p.x, p.z, margin, this.gStacks))
      if (this.inStack(st, p.x, p.y, p.z, margin)) moved += this.pushStack(p, st, margin, n);
    return moved;
  }

  private pushColumn(
    p: { x: number; y: number; z: number },
    cx: number,
    cz: number,
    r: number,
    top: number,
    margin: number,
    n: { x: number; y: number; z: number },
  ): number {
    let dx = p.x - cx;
    let dz = p.z - cz;
    let d = Math.hypot(dx, dz);
    if (d < 1e-3) {
      dx = 1;
      dz = 0;
      d = 1;
    }
    const side = r + margin - d;
    const up = top + margin - p.y;
    if (up < side || side <= 0) {
      if (up <= 0) return 0;
      p.y += up + 1e-3;
      n.x = n.z = 0;
      n.y = 1;
      return up;
    }
    p.x += (dx / d) * (side + 1e-3);
    p.z += (dz / d) * (side + 1e-3);
    n.x = dx / d;
    n.y = 0;
    n.z = dz / d;
    return side;
  }

  /**
   * Out of a stack the shortest way: up over its top, or out from its axis in its own plan
   * (stretched to a circle by 1/sq, so the push and its normal are squeezed back after).
   */
  private pushStack(
    p: { x: number; y: number; z: number },
    st: Stack,
    margin: number,
    n: { x: number; y: number; z: number },
  ): number {
    const c = Math.cos(st.yaw);
    const s = Math.sin(st.yaw);
    const dx = p.x - st.x;
    const dz = p.z - st.z;
    let u = (dx * c - dz * s) / st.sq;
    let v = dx * s + dz * c;
    let d = Math.hypot(u, v);
    if (d < 1e-3) {
      u = 1;
      v = 0;
      d = 1;
    }
    const rr = Math.max(this.stackR(st, Math.min(p.y, st.top - 0.01)), st.r * 0.5);
    // The way out sideways: along the ray in the stretched plan (as inStack measures it), then
    // squeezed back to metres.
    const e = rr + margin / st.sq - d;
    const mu = (u / d) * e * st.sq;
    const mv = (v / d) * e;
    const side = Math.hypot(mu, mv);
    const up = st.top + margin - p.y;
    if (up < side || e <= 0) {
      if (up <= 0) return 0;
      p.y += up + 1e-3;
      n.x = n.z = 0;
      n.y = 1;
      return up;
    }
    p.x += mu * c + mv * s;
    p.z += -mu * s + mv * c;
    // The ellipse's normal: (u / sq, v) in its frame, back to the world.
    let nu = u / st.sq;
    let nv = v;
    const nl = Math.hypot(nu, nv) || 1;
    nu /= nl;
    nv /= nl;
    n.x = nu * c + nv * s;
    n.y = 0;
    n.z = -nu * s + nv * c;
    return side;
  }

  /** What the bird flies over: terrain with its gorse, or a roof or a pier, whichever is higher. */
  ground(x: number, z: number): number {
    const g = this.height(x, z);
    const gorse = g > 6 ? this.gorse(x, z) * Config.coast.canopy : 0;
    return Math.max(g + gorse, this.built(x, z));
  }

  /** Highest thing standing within `r` of (x, z): stacks, the tower, lighthouses, the land. */
  skyline(x: number, z: number, r: number): number {
    let y = this.height(x, z);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      y = Math.max(y, this.height(x + Math.sin(a) * r, z + Math.cos(a) * r));
    }
    for (const st of this.stacksNear(x, z, r, this.gStacks)) y = Math.max(y, st.top);
    for (const L of this.lightsNear(x, z, r + 4, this.gLights)) y = Math.max(y, L.y0 + L.h + 2);
    const T = this.tower;
    if (Math.hypot(x - T.x, z - T.z) < T.r + r) y = Math.max(y, T.y0 + T.h + 2);
    return y;
  }

  /**
   * Clearance for planning: `above` over ground and sea, `margin` from every solid, and the land
   * round it (a cliff face beside the path) below it.
   */
  clear(x: number, y: number, z: number, margin: number, above: number): boolean {
    if (y < Math.max(this.ground(x, z), Config.world.waterLevel) + above) return false;
    // The land only `above` under the path (a skim over the turf is fine), `margin` round it.
    if (this.standingTop(x, y, z, margin) !== -Infinity) return false;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      if (this.height(x + Math.sin(a) * margin, z + Math.cos(a) * margin) > y - 2) return false;
    }
    return true;
  }
}
