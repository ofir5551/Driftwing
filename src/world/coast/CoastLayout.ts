import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import { ARCH_LEG, ARCH_OUT_X, ARCH_OUT_Y, type Arch } from '../canyon/CanyonLayout';
import { softAbs } from '../fjord/FjordLayout';
import { createNoise2D, fbm, hash2, mulberry32, type Noise2D } from '../noise';

/**
 * The Storm Coast's plan as one pure, seeded function of position (no Three.js, unit-tested):
 * green land and a wild sea split along the zero contour of a low noise, the land ending in
 * sheer cliffs of layered basalt (their height wandering along the coast from low rocks to
 * 100 m walls) and rolling up inland into moor, with walled fields on the lower ground. Sea
 * stacks stand off the cliffs; the Great Arch stands in the sea ahead of the spawn, the Old Man
 * (the tallest stack) beyond it and a lighthouse on the headland above; more lighthouses keep
 * the headlands and harbour villages fill the coves (the cliffs fall to a beach there). The
 * terrain, collisions, wisp planner and scenery all read it.
 */

/** A sea stack: a column of layered rock from the sea floor (`y0`) to its grassy top. */
export interface Stack {
  x: number;
  z: number;
  y0: number;
  /** Radius of the column (its foot flares wider, its top narrows: see `stackProfile`). */
  r: number;
  top: number;
  shape: number;
  yaw: number;
  seed: number;
  /** The Old Man, beyond the Great Arch (a find: ribbons never cross its top). */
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

/** Stack silhouettes: the foot's flare, the top's narrowing (shares of the radius). */
export const STACK_SHAPES = [
  { foot: 1.22, top: 0.86 }, // a straight column
  { foot: 1.3, top: 0.58 }, // a tapering needle
  { foot: 1.42, top: 0.94 }, // a stout block on a skirt of fallen rock
] as const;
/** Metres every stack reaches under the sea. */
const STACK_FOOT = -14;
/** Deck height of the piers over the water, their half width and length out to sea. */
/** Least distance (m) of the Old Man to the seaward side of the opening run's line. */
const OLD_MAN_SIDE = 55;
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
  let r = lerp(S.foot, 1, smoothstep(0, 0.28, t)) * lerp(1, S.top, smoothstep(0.25, 1, t));
  if (t > 0.965) r *= Math.sqrt(Math.max(0, 1 - ((t - 0.965) / 0.035) ** 2));
  return r;
}

export class CoastLayout {
  readonly seed: number;
  readonly spawn = { x: 0, y: 26, z: 0, yaw: 0 };
  /** The Great Arch, in the sea ahead of the spawn (canyon's arch shape and contract). */
  readonly arch: Arch = {
    x: 0,
    z: 0,
    y0: 3,
    yaw: 0,
    r: 20,
    h: 30,
    d: 16,
    seed: 0.37,
    canyon: true,
  };
  /** The Old Man: the tallest stack, out beyond the arch. */
  readonly oldMan: Stack;
  /** The lighthouse on the headland over the arch. */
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
  private readonly nStack: Noise2D;
  private readonly stacks = new Map<number, Stack | null>();
  private readonly lights = new Map<number, Light | null>();
  private readonly villages = new Map<number, Village | null>();
  private readonly gVillages: Village[] = [];
  private readonly gStacks: Stack[] = [];
  private readonly gLights: Light[] = [];
  /** The opening run, from the spawn through the arch and on past it. */
  private readonly run = { x0: 0, z0: 0, x1: 0, z1: 0 };
  private readonly fieldAngle: number;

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
    this.nStack = createNoise2D(seed + 809);
    this.fieldAngle = hash2(3, 5, seed + 810) * Math.PI;
    this.placeOpening();
    const A = this.arch;
    // The Old Man: on along the way through the arch and further out to sea.
    const fx = Math.sin(A.yaw);
    const fz = Math.cos(A.yaw);
    // Out to sea is to the bird's right (the cliffs are on its left): -left = (-fz, fx).
    let ox = A.x + fx * 170 - fz * 40;
    let oz = A.z + fz * 170 + fx * 40;
    // Out far enough to stand clear of the cliff foot, never far from it.
    for (let k = 0; k < 40 && this.coast(ox, oz) > -45; k++) {
      ox -= fz * 6;
      oz += fx * 6;
    }
    for (let k = 0; k < 40 && this.coast(ox, oz) < -110; k++) {
      ox += fz * 6;
      oz -= fx * 6;
    }
    // Always well to the seaward side of the run's line, never in the bird's way out of the
    // arch (where the coast falls back into a bay, the pull landward would put it there).
    const side = (ox - A.x) * -fz + (oz - A.z) * fx;
    if (side < OLD_MAN_SIDE) {
      ox += -fz * (OLD_MAN_SIDE - side);
      oz += fx * (OLD_MAN_SIDE - side);
    }
    this.oldMan = {
      x: ox,
      z: oz,
      y0: STACK_FOOT,
      r: 10,
      top: 82,
      shape: 0,
      yaw: 0.6,
      seed: 0.71,
      home: true,
    };
    this.run.x1 = A.x + fx * 150;
    this.run.z1 = A.z + fz * 150;
    // The lighthouse on the cliff top beside the arch (inland of it, past the lip).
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
  }

  private lx = 0;
  private lz = 0;

  // --- The coast -------------------------------------------------------------------------------

  private coastNoise(x: number, z: number): number {
    const K = Config.coast;
    const s = K.coastScale;
    return (
      fbm(this.nCoast, x * s, z * s, 3) +
      K.wiggle * 0.5 * this.nWig(x * s * 3.7, z * s * 3.7) +
      K.landBias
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
   * The spawn, the arch and the run between: a stretch of coast near the origin where the bird
   * starts out over the sea with the cliffs on its left and flies straight through the arch,
   * which stands off the cliff foot a few hundred metres on. Candidates round the origin, the
   * nearest that keeps the whole run over open water.
   */
  private placeOpening(): void {
    const K = Config.coast;
    const p = { x: 0, z: 0 };
    const A = this.arch;
    A.r = K.archSpan;
    A.h = K.archHeight;
    const off = A.r * ARCH_OUT_X + 14;
    for (let r = 0; r < 6000; r += 70)
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + r * 0.01;
        p.x = Math.sin(a) * r;
        p.z = Math.cos(a) * r;
        for (let i = 0; i < 8; i++) this.toShore(p.x, p.z, p);
        if (Math.abs(this.coast(p.x, p.z)) > 2) continue;
        const sx0 = p.x;
        const sz0 = p.z;
        // Walk along the coast to where the arch will stand.
        let x = p.x;
        let z = p.z;
        // The way along with the land on the left (the cliffs on the bird's left).
        this.coast(x, z);
        let h = Math.atan2(-this.cgz, this.cgx);
        const h0 = h;
        for (let d = 0; d < K.archAhead; d += 10) {
          h = this.along(x, z, h);
          x += Math.sin(h) * 10;
          z += Math.cos(h) * 10;
          for (let i = 0; i < 2; i++) this.toShore(x, z, p);
          x = p.x;
          z = p.z;
        }
        // Out to sea (against the gradient) from both shore points.
        this.coast(sx0, sz0);
        let g = Math.hypot(this.cgx, this.cgz) || 1;
        const sx = sx0 - (this.cgx / g) * (off + 45);
        const sz = sz0 - (this.cgz / g) * (off + 45);
        this.coast(x, z);
        g = Math.hypot(this.cgx, this.cgz) || 1;
        const nx = -this.cgx / g;
        const nz = -this.cgz / g;
        const ax = x + nx * off;
        const az = z + nz * off;
        const yaw = Math.atan2(ax - sx, az - sz);
        if (Math.abs(Math.atan2(Math.sin(yaw - h0), Math.cos(yaw - h0))) > 0.6) continue;
        if (!this.openRun(sx, sz, ax, az, yaw)) continue;
        this.spawn.x = sx;
        this.spawn.z = sz;
        this.spawn.yaw = yaw;
        A.x = ax;
        A.z = az;
        A.yaw = yaw;
        this.run.x0 = sx;
        this.run.z0 = sz;
        this.lx = x - nx * 26;
        this.lz = z - nz * 26;
        return;
      }
  }

  /** Whether the run from the spawn through the arch and on is open sea, both legs in water. */
  private openRun(sx: number, sz: number, ax: number, az: number, yaw: number): boolean {
    const len = Math.hypot(ax - sx, az - sz);
    if (len < 250 || len > 600) return false;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    for (let s = 0; s < len + 180; s += 8) {
      const x = sx + fx * s;
      const z = sz + fz * s;
      if (this.coast(x, z) > -26) return false;
    }
    // Both legs stand in water (across the way through, either side).
    const u = this.arch.r * 1.15;
    for (const side of [-1, 1])
      for (const dv of [-8, 0, 8]) {
        const x = ax + fz * u * side + fx * dv;
        const z = az - fx * u * side + fz * dv;
        if (this.coast(x, z) > -5) return false;
      }
    return true;
  }

  /** Whether (x, z) is within `pad` of the opening run (spawn, arch and on past it). */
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
   * The cliffs' height at (x, z): wandering along the coast from low rocks to great walls,
   * never under 60 m round the Great Arch, falling to a beach in a village's cove.
   */
  cliffH(x: number, z: number): number {
    const K = Config.coast;
    const n = fbm(this.nCliff, x * K.cliffScale, z * K.cliffScale, 2);
    let h = K.cliffMin + (K.cliffMax - K.cliffMin) * smoothstep(-0.45, 0.55, n);
    const A = this.arch;
    const da = Math.hypot(x - A.x, z - A.z);
    if (da < 520) h = Math.max(h, lerp(62, h, smoothstep(260, 520, da)));
    return Math.min(h, lerp(3.2, h, this.cove(x, z)));
  }

  /** 0 in a village's cove (the cliffs fall away to its beach), 1 away from any. */
  cove(x: number, z: number): number {
    const reach = Config.coast.villageReach;
    const list = this.villagesNear(x, z, reach * 1.8, this.gVillages);
    let f = 1;
    for (const v of list) {
      const d = Math.hypot(x - v.x, z - v.z);
      f = Math.min(f, smoothstep(reach * 0.6, reach * 1.7, d));
    }
    return f;
  }

  /** Height of the moor's hills inland (before their ramp up from the cliff tops). */
  private moor(x: number, z: number): number {
    const n = 0.5 + 0.5 * fbm(this.nMoor, x * 0.0017, z * 0.0017, 3);
    return Config.coast.moor * n * n * 1.6;
  }

  /**
   * Terrain: the sea floor shelving up to a boulder apron at the cliff foot, the cliff face
   * (steep from the foot and rounding over at the lip, scored by buttresses and gullies), then
   * the moor rolling inland. Where the cliff is low (a cove) the face lies back into a beach.
   */
  height(x: number, z: number): number {
    const K = Config.coast;
    const d = this.coast(x, z);
    const bed = K.bed + 6 * this.nBed(x * 0.004, z * 0.004);
    const foot = -2.2;
    if (d <= 0) return lerp(foot, bed, smoothstep(0, -90, d));
    const top = this.cliffH(x, z);
    const W = K.wall + top * 0.05 + Math.max(0, 18 - top) * 2.6;
    const t = Math.min(d / W, 1);
    const u = 1 - (1 - t) * (1 - t);
    const crag =
      (1 - softAbs(this.nCrag(x * 0.05, z * 0.05), 0.02)) * K.crag * top * Math.sin(Math.PI * t);
    let y = foot + (top - foot) * u + crag * smoothstep(20, 40, top);
    if (d > W) {
      const ramp = smoothstep(W, W + 280, d);
      y += this.moor(x, z) * ramp * (0.25 + 0.75 * this.cove(x, z));
    }
    return y;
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
        Math.hypot(p.x - this.arch.x, p.z - this.arch.z) > 900 &&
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
    const x = (i + 0.15 + 0.7 * cellHash(i, j, s + 840)) * C;
    const z = (j + 0.15 + 0.7 * cellHash(i, j, s + 841)) * C;
    const r = K.stackMin + (K.stackMax - K.stackMin) * Math.pow(cellHash(i, j, s + 842), 1.5);
    const d = this.coast(x, z);
    if (d > -(K.stackNear + r * 1.45) || d < -K.stackFar) return null;
    // In clusters, thickest near the cliffs.
    const dense = smoothstep(-0.35, 0.35, this.nStack(x * 0.0022, z * 0.0022));
    const near = smoothstep(-K.stackFar, -K.stackNear - 50, d);
    if (cellHash(i, j, s + 843) > K.stackChance * (0.25 + 0.75 * dense) * (0.35 + 0.65 * near))
      return null;
    // Off the opening run, the Old Man, the arch and the harbours' water.
    if (this.nearRun(x, z, 50 + r)) return null;
    const O = this.oldMan;
    if (O && Math.hypot(x - O.x, z - O.z) < 55 + r) return null;
    if (Math.hypot(x - this.arch.x, z - this.arch.z) < 70 + r) return null;
    if (this.villagesNear(x, z, Config.coast.villageReach + 110 + r, this.gVillages).length > 0)
      return null;
    // About as tall as the cliffs they broke from; the slender ones often the tallest.
    const slim = 1 - (r - K.stackMin) / (K.stackMax - K.stackMin);
    const top = clamp(
      this.cliffH(x, z) * (0.45 + 0.45 * cellHash(i, j, s + 844) + 0.25 * slim),
      18,
      112,
    );
    const shape =
      top > r * 4.5 && cellHash(i, j, s + 845) < 0.5 ? 1 : cellHash(i, j, s + 846) < 0.35 ? 2 : 0;
    return {
      x,
      z,
      y0: STACK_FOOT,
      r,
      top,
      shape,
      yaw: cellHash(i, j, s + 847) * Math.PI * 2,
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
    const R = K.stackMax * 1.5 + pad;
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

  // --- The Great Arch (canyon's arch: see CanyonLayout.inArch) ----------------------------------

  /** Is the point inside the arch's rock grown by `margin`? Writes its top/underside to `hit`. */
  inArch(x: number, y: number, z: number, margin: number): boolean {
    const a = this.arch;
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
    H[1] = open ? a.y0 + iy * Math.sqrt(Math.max(0, 1 - (u / ix) ** 2)) : -Infinity;
    H[2] = a.z - ox;
    H[3] = a.x + ox;
    H[4] = a.y0 + oy * Math.sqrt(Math.max(0, 1 - (u / ox) ** 2));
    H[5] = a.z + ox;
    return true;
  }

  /** The arch's highest point. */
  get archTop(): number {
    return this.arch.y0 + this.arch.h * ARCH_OUT_Y;
  }

  // --- Solids ----------------------------------------------------------------------------------

  private inLight(L: Light, x: number, y: number, z: number, margin: number): boolean {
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

  private inStack(st: Stack, x: number, y: number, z: number, margin: number): boolean {
    if (y < st.y0 - margin || y > st.top + margin) return false;
    const d = Math.hypot(x - st.x, z - st.z);
    const rr = Math.max(this.stackR(st, Math.min(y, st.top - 0.01)), st.r * 0.5);
    if (d > rr + margin) return false;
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
   * Top of whatever solid contains the point grown by `margin`, or -Infinity: a lighthouse, a
   * stack, the Great Arch (its span has an underside the look-ahead eases under), or the cliffs
   * (terrain above the beach, no underside), so the city's look-ahead steers along the coast.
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

  /** Top of the lighthouse, stack or arch containing the point grown by `margin`, or -Infinity. */
  private standingTop(x: number, y: number, z: number, margin: number): number {
    const ls = this.lightsNear(x, z, 40, this.gLights);
    for (const L of ls) if (this.inLight(L, x, y, z, margin)) return this.hit[4];
    const ss = this.stacksNear(x, z, margin, this.gStacks);
    for (const st of ss) if (this.inStack(st, x, y, z, margin)) return st.top;
    if (this.inArch(x, y, z, margin)) return this.hit[4];
    return -Infinity;
  }

  /**
   * Push a point out of a lighthouse, a stack or the arch (grown by margin), the shortest way:
   * out from a tower's axis or up over its top. Terrain is the flight model's floor. Returns the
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
    for (const st of this.stacksNear(p.x, p.z, margin, this.gStacks))
      if (this.inStack(st, p.x, p.y, p.z, margin)) {
        const rr = Math.max(this.stackR(st, Math.min(p.y, st.top - 0.01)), st.r * 0.5);
        moved += this.pushColumn(p, st.x, st.z, rr, st.top, margin, n);
      }
    for (let k = 0; k < 4 && this.inArch(p.x, p.y, p.z, margin); k++)
      moved += this.pushArch(p, margin, n);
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

  /** Out of the arch's rock the shortest way: over its back, under the span, off a face. */
  private pushArch(
    p: { x: number; y: number; z: number },
    margin: number,
    n: { x: number; y: number; z: number },
  ): number {
    const a = this.arch;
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
    // Candidate exits in the arch's frame (across u, up y, along v): off a face first.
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
    if (yy > 0) {
      const q = Math.hypot(u / ox, yy / oy);
      const gu = u / (ox * ox);
      const gy = yy / (oy * oy);
      const gl = Math.max(Math.hypot(gu, gy), 1e-9);
      take(((1 - q) * q) / gl + 0.01, gu / gl, gy / gl);
    } else take(ox - Math.abs(u) + 0.01, Math.sign(u) || 1, 0);
    if (ix > 0 && iy > 0 && yy > 0 && Math.abs(u) < ix) {
      const q = Math.hypot(u / ix, yy / iy);
      const gu = u / (ix * ix);
      const gy = yy / (iy * iy);
      const gl = Math.max(Math.hypot(gu, gy), 1e-9);
      take(((q - 1) * q) / gl + 0.01, -gu / gl, -gy / gl);
    } else if (ix > 0 && Math.abs(u) >= ix && yy < iy)
      take(Math.abs(u) - ix + 0.01, -Math.sign(u), 0);
    // Back to world: across is (c, -s), along is (s, c).
    const wx = nu * c + nv * s;
    const wz = -nu * s + nv * c;
    p.x += wx * best;
    p.y += ny * best;
    p.z += wz * best;
    n.x = wx;
    n.y = ny;
    n.z = wz;
    return best;
  }

  /** What the bird flies over: terrain with its gorse, or a roof or a pier, whichever is higher. */
  ground(x: number, z: number): number {
    const g = this.height(x, z);
    const gorse = g > 6 ? this.gorse(x, z) * Config.coast.canopy : 0;
    return Math.max(g + gorse, this.built(x, z));
  }

  /** Highest thing standing within `r` of (x, z): stacks, the arch, lighthouses, the land. */
  skyline(x: number, z: number, r: number): number {
    let y = this.height(x, z);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      y = Math.max(y, this.height(x + Math.sin(a) * r, z + Math.cos(a) * r));
    }
    for (const st of this.stacksNear(x, z, r, this.gStacks)) y = Math.max(y, st.top);
    for (const L of this.lightsNear(x, z, r + 4, this.gLights)) y = Math.max(y, L.y0 + L.h + 2);
    const A = this.arch;
    if (Math.hypot(x - A.x, z - A.z) < A.r * ARCH_OUT_X + r) y = Math.max(y, this.archTop);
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
