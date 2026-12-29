import { Config } from '../../core/Config';
import { clamp, smoothstep } from '../../core/math';
import type { Spawn } from '../../levels/World';
import { orbitRadius } from './gravity';
import { createNoise2D, hash2, type Noise2D } from '../noise';

/** A garden ring: a great wheel, open in the middle, its axis level along `yaw`. */
export interface Ring {
  readonly kind: 'ring';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly home: boolean;
}

/** A small moon. `garden`: grass on its crown, a tree and a cabin; else bare cratered rock. */
export interface Moon {
  readonly kind: 'moon';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
  readonly yaw: number;
  readonly garden: boolean;
  readonly home: boolean;
}

/** A small craft: a glass greenhouse, an old satellite, or the far probe, with its wings. */
export interface Craft {
  readonly kind: 'pod' | 'sat' | 'probe';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export type Body = Ring | Moon | Craft;

/** Solid radius of a craft's hull, and the box of its solar wings (half sizes), per kind. */
export const CRAFT = {
  pod: { r: 13, wing: [40, 1, 5] },
  sat: { r: 4.5, wing: [19, 0.8, 3.4] },
  probe: { r: 5, wing: [0, 0, 0] },
} as const;

/** How far (m) the ring's hull stands outside its ground. */
export const HULL = 6;
/** The still dock before a ring's mouth, where a cairn can stand: m out along the axis. */
export const DOCK_OUT = 34;
export const DOCK_R = 9;

/** Where a ring's dock stands: on its axis' near or far side, level with its lowest ground. */
export function dockOf(R: Ring, side: 1 | -1): { x: number; y: number; z: number } {
  const c = Config.orbit;
  const out = (c.ringHalf + DOCK_OUT) * side;
  return {
    x: R.x + Math.sin(R.yaw) * out,
    y: R.y - c.ringR + 22,
    z: R.z + Math.cos(R.yaw) * out,
  };
}

const boxDist = (x: number, y: number, z: number, hx: number, hy: number, hz: number): number => {
  const dx = Math.abs(x) - hx;
  const dy = Math.abs(y) - hy;
  const dz = Math.abs(z) - hz;
  return (
    Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) +
    Math.min(Math.max(dx, dy, dz), 0)
  );
};

/** Signed distance (m) from a point to one body's solid shape (< 0 inside it). */
export function bodyDist(b: Body, x: number, y: number, z: number): number {
  const dx = x - b.x;
  const dy = y - b.y;
  const dz = z - b.z;
  if (b.kind === 'moon') return Math.hypot(dx, dy, dz) - b.r;
  // Along the body's own axes: `a` along its yaw, `h` across it.
  const s = Math.sin(b.yaw);
  const c = Math.cos(b.yaw);
  const a = dx * s + dz * c;
  const h = dx * c - dz * s;
  if (b.kind === 'ring') {
    const O = Config.orbit;
    // The band from the glass over the garden out to the hull, as a flat box turned round.
    const inner = O.ringR - O.ringGlass;
    const outer = O.ringR + HULL;
    const band = boxDist(
      Math.hypot(h, dy) - (inner + outer) / 2,
      a,
      0,
      (outer - inner) / 2,
      O.ringHalf,
      1,
    );
    const q = Math.min(boxDock(b, 1, x, y, z), boxDock(b, -1, x, y, z));
    return Math.min(band, q);
  }
  const C = CRAFT[b.kind];
  const hull = Math.hypot(dx, dy, dz) - C.r;
  return C.wing[0] > 0 ? Math.min(hull, boxDist(h, dy, a, C.wing[0], C.wing[1], C.wing[2])) : hull;
}

function boxDock(R: Ring, side: 1 | -1, x: number, y: number, z: number): number {
  const c = Config.orbit;
  const out = (c.ringHalf + DOCK_OUT) * side;
  const dx = x - R.x - Math.sin(R.yaw) * out;
  const dy = y - (R.y - c.ringR + 22) + 1.5;
  const dz = z - R.z - Math.cos(R.yaw) * out;
  const r = Math.hypot(dx, dz) - DOCK_R;
  const v = Math.abs(dy) - 1.5;
  return Math.hypot(Math.max(r, 0), Math.max(v, 0)) + Math.min(Math.max(r, v), 0);
}

/** A lump of the ice river. */
export interface Ice {
  x: number;
  y: number;
  z: number;
  r: number;
  /** 0..1, its own number (turn, shape, tint). */
  n: number;
}

/**
 * Quiet Orbit's plan (pure). There is no ground: the bird flies over the airglow at the top of
 * the Earth's air (`deck`, soft: it can dip in), among bodies that hang at every height, at
 * most one per grid cell: garden rings, small moons, greenhouses, old satellites. Between them
 * runs the river of ice, along a noise's zero contour. All solids are one signed distance
 * (`dist`), so steering, collisions, the camera and the wisps share a single question.
 */
export class OrbitLayout {
  readonly spawn: Spawn = { x: 0, y: 176, z: 0, yaw: 0 };
  readonly homeRing: Ring;
  readonly homeMoon: Moon;
  readonly probe: Craft;
  private readonly cells = new Map<number, Body | null>();
  private readonly ice = new Map<number, readonly Ice[]>();
  private readonly river: Noise2D;
  private readonly swell: Noise2D;
  private readonly near: Body[] = [];

  constructor(readonly seed: number) {
    const O = Config.orbit;
    this.river = createNoise2D(seed + 910);
    this.swell = createNoise2D(seed + 911);
    // Placed by hand: the ring stands ahead of the spawn, a garden moon beyond it to the left,
    // and the old probe far off to the right, high up, where no ribbon leads.
    this.homeRing = {
      kind: 'ring',
      x: 0,
      y: 192,
      z: O.cell,
      yaw: 0.1,
      home: true,
    };
    this.homeMoon = {
      kind: 'moon',
      x: 110,
      y: 158,
      z: O.cell * 2,
      r: 62,
      yaw: 2.6,
      garden: true,
      home: true,
    };
    this.probe = { kind: 'probe', x: -O.cell, y: 372, z: O.cell * 1.15, yaw: 0.7 };
  }

  /** What hangs in a grid cell, or null. */
  body(i: number, j: number): Body | null {
    const key = cellKey(i, j);
    let b = this.cells.get(key);
    if (b === undefined) {
      if (this.cells.size > 4000) this.cells.clear();
      this.cells.set(key, (b = this.place(i, j)));
    }
    return b;
  }

  private place(i: number, j: number): Body | null {
    if (i === 0 && j === 0) return null; // the spawn's own sky
    if (i === 0 && j === 1) return this.homeRing;
    if (i === 0 && j === 2) return this.homeMoon;
    if (i === -1 && j === 1) return this.probe;
    const O = Config.orbit;
    const h = (n: number): number => hash2(i + 91, j - 57, this.seed + 920 + n);
    const roll = h(0);
    const jitter = (room: number, n: number): number => (h(n) - 0.5) * 2 * room;
    const at = (room: number) => ({
      x: i * O.cell + jitter(room, 1),
      z: j * O.cell + jitter(room, 2),
    });
    const yaw = h(3) * Math.PI * 2;
    // Rings keep two cells apart, so each stands alone against the sky.
    let k = i % 2 === 0 && j % 2 !== 0 ? O.ringShare : 0;
    if (roll < k) {
      const p = at(30);
      return { kind: 'ring', ...p, y: 178 + 50 * h(4), yaw, home: false };
    }
    if (roll < (k += O.moonShare)) {
      // Mostly small ones, the odd large one.
      const r = O.moonMin + (O.moonMax - O.moonMin) * h(5) ** 1.5;
      const p = at(150);
      return {
        kind: 'moon',
        ...p,
        y: O.deck + r + 50 + 190 * h(4),
        r,
        yaw,
        garden: h(6) < O.gardenMoons,
        home: false,
      };
    }
    if (roll < (k += O.podShare)) return { kind: 'pod', ...at(170), y: 80 + 220 * h(4), yaw };
    if (roll < k + O.satShare) return { kind: 'sat', ...at(200), y: 70 + 260 * h(4), yaw };
    return null;
  }

  /** The bodies whose cells come within `radius` of (x, z), into `out` (cleared first). */
  bodiesNear(x: number, z: number, radius: number, out: Body[]): Body[] {
    out.length = 0;
    const S = Config.orbit.cell;
    // Cells are centred on their grid points; no body reaches out of its own cell.
    const i0 = Math.floor((x - radius) / S + 0.5);
    const i1 = Math.floor((x + radius) / S + 0.5);
    const j0 = Math.floor((z - radius) / S + 0.5);
    const j1 = Math.floor((z + radius) / S + 0.5);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const b = this.body(i, j);
        if (b) out.push(b);
      }
    return out;
  }

  /** Signed distance (m) to the nearest body, for points up to `reach` m from one (else more). */
  dist(x: number, y: number, z: number, reach = 60): number {
    let d = Infinity;
    for (const b of this.bodiesNear(x, z, reach, this.near)) d = Math.min(d, bodyDist(b, x, y, z));
    return d;
  }

  /** The nearest moon that would catch a bird at (x, y, z), or null. */
  moonAt(x: number, y: number, z: number): Moon | null {
    const reach = Config.orbit.catchReach;
    let best: Moon | null = null;
    let bd = Infinity;
    for (const b of this.bodiesNear(x, z, Config.orbit.moonMax * reach, this.near)) {
      if (b.kind !== 'moon') continue;
      const d = Math.hypot(x - b.x, y - b.y, z - b.z) / b.r;
      if (d < reach && d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }

  // --- The river of ice ---------------------------------------------------------------------

  /** From the last `lane`: the river's own direction there (either way along it). */
  laneYaw = 0;
  /** From the last `lane`: unit vector toward higher `lane` values. */
  gx = 0;
  gz = 0;

  /** Signed distance (m, near enough) from the river's middle line; also sets its direction. */
  lane(x: number, z: number): number {
    const f = Config.orbit.iceScale;
    // Shifted so the middle line doesn't pass through the spawn (the noise is 0 at its origin).
    const at = (px: number, pz: number): number => this.river(px * f + 7.3, pz * f - 3.1);
    const e = 6;
    const n = at(x, z);
    const gx = (at(x + e, z) - at(x - e, z)) / (2 * e);
    const gz = (at(x, z + e) - at(x, z - e)) / (2 * e);
    const g = Math.hypot(gx, gz);
    this.gx = g > 0 ? gx / g : 1;
    this.gz = g > 0 ? gz / g : 0;
    this.laneYaw = Math.atan2(this.gz, -this.gx);
    // Where the noise is nearly flat its contour is far off, not close: keep the slope a floor.
    return n / Math.max(g, f * 0.35);
  }

  /** Height (m) the river flows at. */
  laneY(x: number, z: number): number {
    return 118 + 46 * this.swell(x * 0.0011, z * 0.0011);
  }

  /** The ice in one small cell (cached; none near a body, so the lane past it stays open). */
  iceCell(i: number, j: number): readonly Ice[] {
    const key = cellKey(i, j);
    let list = this.ice.get(key);
    if (!list) {
      if (this.ice.size > 9000) this.ice.clear();
      this.ice.set(key, (list = this.placeIce(i, j)));
    }
    return list;
  }

  private placeIce(i: number, j: number): readonly Ice[] {
    const O = Config.orbit;
    const S = O.iceCell;
    if (Math.abs(this.lane((i + 0.5) * S, (j + 0.5) * S)) > O.iceBank + S) return NO_ICE;
    const out: Ice[] = [];
    for (let k = 0; k < 4; k++) {
      const h = (n: number): number => hash2(i * 4 + k, j, this.seed + 950 + n);
      const x = (i + h(0)) * S;
      const z = (j + h(1)) * S;
      const d = Math.abs(this.lane(x, z));
      if (d > O.iceBank) continue;
      // Thick beside the lane, thinning out to the banks' ends.
      if (h(2) > 0.95 - 0.65 * smoothstep(O.iceLane, O.iceBank, d)) continue;
      const big = h(3) ** 4;
      const r = 0.7 + 1.6 * h(4) + 4.2 * big * smoothstep(O.iceLane, O.iceLane + 14, d);
      const y0 = this.laneY(x, z);
      // The banks: a sheet that rises away from the lane, chunks scattered through its depth.
      // In the lane itself only a floor of small ice, well under the way through.
      let y = y0 + (d - O.iceLane) * 0.22 + (h(5) - 0.5) * (12 + d * 0.45);
      if (d < O.iceLane + r) y = y0 - 14 - 12 * h(5);
      if (y < O.deck + 14 || !this.open(x, y, z)) continue;
      out.push({ x, y, z, r, n: h(6) });
    }
    return out;
  }

  /** Whether a lump of ice may float here: well off every body, and off a moon's orbit. */
  private open(x: number, y: number, z: number): boolean {
    for (const b of this.bodiesNear(x, z, 60, this.near))
      if (bodyDist(b, x, y, z) < (b.kind === 'moon' ? orbitRadius(b.r) - b.r + 18 : 24))
        return false;
    return true;
  }

  /** Signed distance (m) to the nearest solid lump of ice near a point (Infinity: none). */
  iceDist(x: number, y: number, z: number): number {
    const S = Config.orbit.iceCell;
    const i0 = Math.floor(x / S);
    const j0 = Math.floor(z / S);
    let d = Infinity;
    for (let j = j0 - 1; j <= j0 + 1; j++)
      for (let i = i0 - 1; i <= i0 + 1; i++)
        for (const c of this.iceCell(i, j)) {
          if (c.r < 2.4) continue; // the small ones are only sparkle
          d = Math.min(d, Math.hypot(x - c.x, y - c.y, z - c.z) - c.r);
        }
    return d;
  }

  /** Distance to anything solid, ice included. */
  solid(x: number, y: number, z: number): number {
    return Math.min(this.dist(x, y, z), this.iceDist(x, y, z));
  }

  /**
   * Outward direction from the nearest solid at a point (the distance's gradient), into `n`.
   * Returns the distance.
   */
  normal(x: number, y: number, z: number, n: { x: number; y: number; z: number }): number {
    const e = 0.25;
    const d = this.solid(x, y, z);
    if (d === Infinity) {
      n.x = n.z = 0;
      n.y = 1;
      return d;
    }
    const gx = this.solid(x + e, y, z) - this.solid(x - e, y, z);
    const gy = this.solid(x, y + e, z) - this.solid(x, y - e, z);
    const gz = this.solid(x, y, z + e) - this.solid(x, y, z - e);
    const g = Math.hypot(gx, gy, gz);
    // At a shape's very middle every way out is as good: up.
    const ok = g > 1e-9 && Number.isFinite(g);
    n.x = ok ? gx / g : 0;
    n.y = ok ? gy / g : 1;
    n.z = ok ? gz / g : 0;
    return d;
  }

  /** Push a point out of the solids to `margin` m from them; returns how far it moved. */
  push(
    p: { x: number; y: number; z: number },
    margin: number,
    n: { x: number; y: number; z: number },
  ): number {
    let moved = 0;
    for (let k = 0; k < 3; k++) {
      const d = this.solid(p.x, p.y, p.z);
      if (d >= margin) break;
      this.normal(p.x, p.y, p.z, n);
      const m = clamp(margin - d, 0, 30);
      p.x += n.x * m;
      p.y += n.y * m;
      p.z += n.z * m;
      moved += m;
    }
    return moved;
  }
}

const NO_ICE: readonly Ice[] = [];

/** One number per grid cell (the flight's queries must not build strings). */
function cellKey(i: number, j: number): number {
  return (i + 0x80000) * 0x100000 + (j + 0x80000);
}
