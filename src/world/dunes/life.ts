import { Config } from '../../core/Config';
import { lerp } from '../../core/math';
import { hash2 } from '../noise';
import type { DuneLayout } from './DuneLayout';

/**
 * The Dune Sea's moving life, placed as pure functions of position and time so the decor, the
 * collisions, the wisps and the tests agree: hot-air balloons hanging over the dunes (each
 * drifting slowly round its own spot and rising and sinking a little), and herds of gazelles
 * bounding round long loops on the corridors' gravel floors, slowing to a walk now and then.
 */

export interface Balloon {
  /** The spot it drifts round, the height of its envelope's middle, and its design (0..2). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly design: number;
  /** Phase (radians), and seconds for one slow round of its drift. */
  readonly phase: number;
  readonly period: number;
  readonly home: boolean;
}

export interface Herd {
  /** The loop's centre on the floor, its half axes (m, along x and along z), how many. */
  readonly x: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
  readonly n: number;
  readonly phase: number;
  /** +1 runs the loop one way, -1 the other. */
  readonly dir: number;
}

/** A balloon envelope's radius (m) and where its basket hangs (m under the envelope's middle). */
export const ENVELOPE = 9;
export const BASKET_DROP = 15;
/** Metres a balloon drifts round its spot, and how far it rises and sinks. */
const DRIFT = 22;
const BOB = 7;
/** A gazelle bound's length (m): the hop's phase advances one turn per bound. */
export const BOUND = 3.6;

const TAU = Math.PI * 2;

export class DuneLife {
  private readonly balloons = new Map<number, Balloon | null>();
  private readonly herds = new Map<number, Herd | null>();
  private readonly homeBalloons: Balloon[];

  constructor(private readonly L: DuneLayout) {
    // Two over the opening: one ahead and to the left over the ridge, one far beyond the oasis.
    const o = L.home.oasis;
    this.homeBalloons = [
      this.make(o.x + 170, 380, 62, 0, 0.4, true),
      this.make(o.x - 90, o.z + 420, 95, 1, 2.1, true),
    ];
  }

  private key(i: number, j: number): number {
    return (i + 4096) * 8192 + (j + 4096);
  }

  private h(i: number, j: number, salt: number): number {
    return hash2(i * 3 + 811, j * 5 - 211, this.L.seed * 17 + salt);
  }

  /** A balloon at x,z, `alt` m over the highest sand round it. */
  private make(x: number, z: number, alt: number, design: number, phase: number, home: boolean) {
    const top = this.L.skyline(x, z, DRIFT + ENVELOPE + 20);
    return { x, z, y: top + alt, design, phase, period: 320 + 160 * ((phase * 7) % 1), home };
  }

  /** The balloon of grid cell (i, j), if any. */
  balloon(i: number, j: number): Balloon | null {
    const k = this.key(i, j);
    const hit = this.balloons.get(k);
    if (hit !== undefined) return hit;
    const D = Config.dunes;
    let b: Balloon | null = null;
    if (this.h(i, j, 1) < D.balloonChance) {
      const C = D.balloonCell;
      const x = (i + 0.5 + (this.h(i, j, 2) - 0.5) * 0.6) * C;
      const z = (j + 0.5 + (this.h(i, j, 3) - 0.5) * 0.6) * C;
      const far = Math.hypot(x - this.L.spawn.x, z - this.L.spawn.z) > 700;
      if (far)
        b = this.make(
          x,
          z,
          lerp(45, 160, this.h(i, j, 4)),
          Math.floor(this.h(i, j, 5) * 3),
          this.h(i, j, 6) * TAU,
          false,
        );
    }
    this.balloons.set(k, b);
    return b;
  }

  /** Every balloon whose spot is within `r` of x,z, pushed into `out`. */
  balloonsNear(x: number, z: number, r: number, out: Balloon[]): void {
    const C = Config.dunes.balloonCell;
    for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++)
      for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) {
        const b = this.balloon(i, j);
        if (b && Math.hypot(b.x - x, b.z - z) < r + DRIFT) out.push(b);
      }
    for (const b of this.homeBalloons) if (Math.hypot(b.x - x, b.z - z) < r + DRIFT) out.push(b);
  }

  /** Where a balloon's envelope middle is at time `t` (s), into out. */
  balloonAt(b: Balloon, t: number, out: { x: number; y: number; z: number }): void {
    const a = b.phase + (t / b.period) * TAU;
    out.x = b.x + Math.sin(a) * DRIFT;
    out.z = b.z + Math.cos(a) * DRIFT * 0.6;
    out.y = b.y + Math.sin(a * 3.7 + b.phase) * BOB;
  }

  /** The gazelle herd of grid cell (i, j), if any: a loop on an open corridor floor. */
  herd(i: number, j: number): Herd | null {
    const k = this.key(i, j);
    const hit = this.herds.get(k);
    if (hit !== undefined) return hit;
    const D = Config.dunes;
    const L = this.L;
    let hd: Herd | null = null;
    const home = i === 0 && j === 0;
    if (home || this.h(i, j, 11) < D.herdChance) {
      const C = D.herdCell;
      let z = (j + 0.5 + (this.h(i, j, 12) - 0.5) * 0.5) * C;
      let x0 = (i + 0.5) * C;
      if (home) {
        // Across the corridor from the caravan, ahead of the spawn on the right.
        z = 320;
        x0 = L.spawn.x;
      }
      const x = L.corridorX(L.corridorOf(x0, z), z) - (home ? 45 : 0);
      const rx = home ? 40 : 30 + 25 * this.h(i, j, 13);
      const rz = home ? 120 : 90 + 80 * this.h(i, j, 14);
      // Only where the whole loop stays on the floor, clear of the oases.
      let open = L.oasesNear(x, z, Math.max(rx, rz) + 40).length === 0;
      for (let a = 0; open && a < 12; a++) {
        const th = (a / 12) * TAU;
        L.height(x + Math.sin(th) * rx, z + Math.cos(th) * rz);
        if (L.hDune > 8) open = false;
      }
      if (open)
        hd = {
          x,
          z,
          rx,
          rz,
          n: home ? 7 : 4 + Math.floor(this.h(i, j, 15) * 6),
          phase: this.h(i, j, 16) * TAU,
          dir: this.h(i, j, 17) < 0.5 ? 1 : -1,
        };
    }
    this.herds.set(k, hd);
    return hd;
  }

  /** Every herd whose loop comes within `r` of x,z, pushed into `out`. */
  herdsNear(x: number, z: number, r: number, out: Herd[]): void {
    const C = Config.dunes.herdCell;
    for (let j = Math.floor((z - r) / C) - 1; j <= Math.floor((z + r) / C) + 1; j++)
      for (let i = Math.floor((x - r) / C) - 1; i <= Math.floor((x + r) / C) + 1; i++) {
        const hd = this.herd(i, j);
        if (hd && Math.hypot(hd.x - x, hd.z - z) < r + Math.max(hd.rx, hd.rz)) out.push(hd);
      }
  }

  /**
   * Where gazelle `n` of a herd is at time `t`: x, z, the way it faces, and how far through its
   * bound (radians) and how fast it runs (0..1, for the hop's height). The herd runs its loop
   * at a speed that swells and fades (`herdSpeed` on average, almost stopping every `herdRest`
   * s): the distance run is that speed's integral, so it never jumps.
   */
  gazelleAt(
    hd: Herd,
    n: number,
    t: number,
    out: { x: number; z: number; yaw: number; bound: number; run: number },
  ): void {
    const D = Config.dunes;
    const P = D.herdRest;
    const w = (TAU * t) / P + hd.phase;
    // v(t) = V (1 - cos w): from a near stop up to twice the average and back.
    const s = D.herdSpeed * (t - (P / TAU) * (Math.sin(w) - Math.sin(hd.phase)));
    out.run = 0.5 - 0.5 * Math.cos(w);
    // Each gazelle a little behind and to the side of the one before, its own place in the herd.
    const lag = n * 3.2 + this.h(n, 7, Math.round(hd.x)) * 2;
    const side = (this.h(n, 9, Math.round(hd.z)) - 0.5) * 9;
    const perim = Math.PI * (hd.rx + hd.rz);
    const a = hd.dir * ((s - lag) / perim) * TAU + hd.phase;
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    // The tangent (the way it runs) and the outward normal, for its place to the side.
    const tx = hd.dir * ca * hd.rx;
    const tz = -hd.dir * sa * hd.rz;
    const tl = Math.hypot(tx, tz) || 1;
    out.x = hd.x + sa * hd.rx + (tz / tl) * side;
    out.z = hd.z + ca * hd.rz - (tx / tl) * side;
    out.yaw = Math.atan2(tx, tz);
    out.bound = ((s - lag) / BOUND) * TAU + n * 1.7;
  }
}
