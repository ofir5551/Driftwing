import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { hash2 } from '../noise';

/** A squall at a moment: its rain's centre and radius, how far it has built (0..1). */
export interface Squall {
  x: number;
  z: number;
  r: number;
  strength: number;
  /** Stable for the squall's whole life (its look and its strikes). */
  id: number;
}

/** A lightning strike: where, when, and whether a bolt reaches down (else it flashes in the cloud). */
export interface Strike {
  x: number;
  z: number;
  t: number;
  bolt: boolean;
  seed: number;
  /** Its squall's radius (the cloud that flashes). */
  r: number;
  id: number;
}

/**
 * The Storm Coast's weather (pure): squalls drifting along the coast with the wind on a grid
 * that drifts with them, each building, raining and dying over a few minutes before another
 * forms elsewhere, so the storm keeps passing and the light breaks through between. Where the
 * rain is, how thick; when and where lightning strikes (a squall at its height strikes now and
 * then, the same for a seed and a time; reused objects, read before the next call); and the gusts, stronger round the squalls.
 */
export class StormField {
  /** Unit direction the wind blows (the squalls drift and the rain slants with it). */
  readonly windX: number;
  readonly windZ: number;
  private readonly seed: number;
  private readonly pool: Squall[] = [];

  constructor(seed: number, inlandX: number, inlandZ: number) {
    this.seed = seed;
    // Along the coast, a little onshore: the rain drives in at the cliffs but the weather
    // passes along them, never shoving the bird into the rock.
    const a = Math.atan2(inlandX, inlandZ) + (hash2(2, 9, seed + 870) < 0.5 ? 1 : -1) * 1.25;
    this.windX = Math.sin(a);
    this.windZ = Math.cos(a);
  }

  /** The squall of cell (i, j) of the drifting grid at time t, into `out` (false: none). */
  private squall(ci: number, cj: number, t: number, out: Squall): boolean {
    const K = Config.coast;
    // Offset cells: hash2 matches a cell with its mirror through the origin.
    const i = ci + 1013;
    const j = cj - 2711;
    const life = K.squallLife;
    const h0 = hash2(i, j, this.seed + 871);
    const age = t / life + h0;
    const epoch = Math.floor(age);
    const ph = age - epoch;
    const s = this.seed + 872 + epoch * 131;
    if (hash2(i, j, s) > K.squallChance) return false;
    const strength =
      smoothstep(0, 0.22, ph) * (1 - smoothstep(0.72, 1, ph)) * (0.65 + 0.35 * hash2(i, j, s + 1));
    if (strength <= 0) return false;
    const cell = K.squallCell;
    const drift = K.wind * t;
    out.x = (ci + 0.2 + 0.6 * hash2(i, j, s + 2)) * cell + this.windX * drift;
    out.z = (cj + 0.2 + 0.6 * hash2(i, j, s + 3)) * cell + this.windZ * drift;
    out.r =
      (K.squallMin + (K.squallMax - K.squallMin) * hash2(i, j, s + 4)) * (0.7 + 0.3 * strength);
    out.strength = strength;
    out.id = Math.floor(hash2(i, j, s + 5) * 1e9);
    return true;
  }

  /** The squalls within `range` of x,z at time t (reused objects: read before the next call). */
  squallsNear(x: number, z: number, t: number, range: number, out: Squall[]): Squall[] {
    const K = Config.coast;
    const cell = K.squallCell;
    const drift = K.wind * t;
    const u = (x - this.windX * drift) / cell;
    const v = (z - this.windZ * drift) / cell;
    const R = Math.ceil(range / cell + 0.5);
    out.length = 0;
    let n = 0;
    for (let j = Math.floor(v) - R; j <= Math.floor(v) + R; j++)
      for (let i = Math.floor(u) - R; i <= Math.floor(u) + R; i++) {
        const q = (this.pool[n] ??= { x: 0, z: 0, r: 0, strength: 0, id: 0 });
        if (!this.squall(i, j, t, q)) continue;
        if (Math.hypot(q.x - x, q.z - z) > range + q.r) continue;
        out.push(q);
        n++;
      }
    return out;
  }

  private readonly near: Squall[] = [];
  private readonly strikePool: Strike[] = [];

  /** 0..1: how hard it rains at x,z (thickest in a squall's middle). */
  rainAt(x: number, z: number, t: number): number {
    let rain = 0;
    for (const q of this.squallsNear(x, z, t, 0, this.near)) {
      const d = Math.hypot(x - q.x, z - q.z);
      rain = Math.max(rain, q.strength * (1 - smoothstep(q.r * 0.5, q.r, d)));
    }
    return rain;
  }

  /**
   * 0..1: how gusty the wind is at x,z, now: always some, most round a squall's edge (the cold
   * air pouring out of it), in bursts a few seconds long.
   */
  gustAt(x: number, z: number, t: number): number {
    let storm = 0;
    for (const q of this.squallsNear(x, z, t, 500, this.near)) {
      const d = Math.hypot(x - q.x, z - q.z);
      storm = Math.max(storm, q.strength * (1 - smoothstep(q.r, q.r + 500, d)));
    }
    // Bursts: a slow value noise in time, offset along the wind so a gust sweeps through.
    const w = t * 0.45 - (x * this.windX + z * this.windZ) * 0.004;
    const k = Math.floor(w);
    const f = w - k;
    const e = f * f * (3 - 2 * f);
    const a = hash2(k, 3, this.seed + 880);
    const b = hash2(k + 1, 3, this.seed + 880);
    const burst = smoothstep(0.45, 0.95, a + (b - a) * e);
    return burst * (0.35 + 0.65 * storm);
  }

  /**
   * The strikes within `range` of x,z in the time (t0, t1], into `out`. A squall's strikes come
   * one to a `strikeGap` span at most, more often the stronger it is.
   */
  strikes(x: number, z: number, t0: number, t1: number, range: number, out: Strike[]): Strike[] {
    const K = Config.coast;
    out.length = 0;
    const gap = K.strikeGap;
    for (const q of this.squallsNear(x, z, t1, range, this.near)) {
      const off = (q.id % 997) / 997;
      for (let k = Math.floor(t0 / gap + off); k <= Math.floor(t1 / gap + off); k++) {
        const h = hash2(q.id, k, this.seed + 890);
        if (h > K.strikeChance * smoothstep(0.35, 0.9, q.strength)) continue;
        const ts = (k - off + 0.1 + 0.8 * hash2(q.id, k, this.seed + 891)) * gap;
        if (ts <= t0 || ts > t1) continue;
        const a = hash2(q.id, k, this.seed + 892) * Math.PI * 2;
        const d = Math.sqrt(hash2(q.id, k, this.seed + 893)) * q.r * 0.7;
        const st = (this.strikePool[out.length] ??= {
          x: 0,
          z: 0,
          t: 0,
          bolt: false,
          seed: 0,
          r: 0,
          id: 0,
        });
        st.x = q.x + Math.sin(a) * d;
        st.z = q.z + Math.cos(a) * d;
        st.t = ts;
        st.bolt = hash2(q.id, k, this.seed + 894) < 0.6;
        st.seed = Math.floor(hash2(q.id, k, this.seed + 895) * 1e9);
        st.r = q.r;
        st.id = q.id;
        out.push(st);
      }
    }
    return out;
  }
}
