import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { Fall } from '../fjord/FjordSites';
import { PS, PTS, WALL } from '../fjord/Waterfalls';
import {
  ARCH_OUT_X,
  cellHash,
  cellKey,
  type Berg,
  type Colony,
  type GlacierLayout,
  type Station,
} from './GlacierLayout';

/**
 * What stands on and beside the Glacier Shelf's ice, as pure seeded functions of the layout
 * (no Three.js, unit-tested): seracs (leaning towers of ice along the lips and in the crevasse
 * fields; soft: the bird skims them), the sled tracks between stations (each a gentle curve
 * kept on the shelf, flagged along its length), ships (an icebreaker moored at the ice below
 * some stations, the home one among them; old ships frozen into the rifts, one down the rift
 * from the spawn), and the meltwater falls where a stream reaches a lip. Ships are solids.
 */

export interface Serac {
  x: number;
  z: number;
  /** Its foot, a little sunk into the snow. */
  y0: number;
  w: number;
  d: number;
  h: number;
  yaw: number;
  /** How far it leans (rad), toward the water (lx, lz). */
  lean: number;
  lx: number;
  lz: number;
  seed: number;
}

export const SHIP = { Icebreaker: 0, Wreck: 1 } as const;

/** A ship on the water along the ice: its middle, its bow's heading, its kind. */
export interface Ship {
  x: number;
  z: number;
  yaw: number;
  kind: number;
  seed: number;
  home: boolean;
}

/**
 * Each kind's solid parts in its own frame (u across, v along to the bow, y up from the
 * water): half width, v from, v to, y from, y to. The shapes (shapes.ts) are built to them.
 */
export const SHIP_PARTS: readonly (readonly number[])[][] = [
  [
    [8.5, -36, 36, -6, 8], // hull
    [6.8, 3, 22, 8, 21], // the bridge house
    [3, -7, 1, 8, 25], // funnel
    [0.7, 23, 25, 21, 32], // mast
  ],
  [
    [5, -20, 20, -3, 5.5], // hull, held in the ice
    [0.8, -15, 15, 5.5, 25], // masts and rigging
  ],
];
/** Each kind's length and beam. */
export const SHIP_LEN = [72, 40];
export const SHIP_BEAM = [17, 10];
const SHIP_REACH = 40;

/** Points along a sled track (segments + 1). */
export const TRACK_PTS = 17;

/** A sled track from a station to another or to a camp: a polyline (x, z pairs), its bounds. */
export interface Track {
  pts: Float64Array;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Cumulative length at each point. */
  at: Float64Array;
  seed: number;
  /** It ends at a field camp (tents and a sled) rather than another station. */
  camp: boolean;
}

const CACHE = 6000;

export class GlacierSites {
  /** The old ship frozen into the rift down from the spawn, on the bird's left. */
  readonly wreckHome: Ship | null;
  private readonly seracs = new Map<number, Serac | null>();
  private readonly tracks = new Map<Station, Track[]>();
  private readonly ships = new Map<Station, Ship | null>();
  private readonly wrecks = new Map<number, Ship | null>();
  private readonly bands = new Map<number, PenguinGroup | null>();
  private readonly slides = new Map<Colony, PenguinGroup | null>();
  private readonly pods = new Map<number, Pod | null>();
  private readonly nearS: Station[] = [];
  private readonly nearT: Station[] = [];
  private readonly nearShips: Ship[] = [];
  private readonly nearC: Colony[] = [];
  private readonly nearB: Berg[] = [];
  private readonly fr = { u: 0, v: 0 };
  private readonly o = { x: 0, z: 0, yaw: 0 };
  /** Which part of the ship `shipAt` last found the point in. */
  private part = 0;

  constructor(private readonly L: GlacierLayout) {
    this.wreckHome = this.placeWreckHome();
  }

  // --- Seracs ----------------------------------------------------------------------------------

  /** The serac in grid cell (i, j), if any. Cached; pure per seed. */
  serac(i: number, j: number): Serac | null {
    const key = cellKey(i, j);
    const got = this.seracs.get(key);
    if (got !== undefined) return got;
    if (this.seracs.size > CACHE * 4) this.seracs.clear();
    const s = this.makeSerac(i, j);
    this.seracs.set(key, s);
    return s;
  }

  private makeSerac(i: number, j: number): Serac | null {
    const L = this.L;
    const K = Config.glacier;
    const C = K.seracCell;
    const sd = L.seed;
    if (cellHash(i, j, sd + 1301) > K.seracChance) return null;
    const x = (i + 0.15 + 0.7 * cellHash(i, j, sd + 1302)) * C;
    const z = (j + 0.15 + 0.7 * cellHash(i, j, sd + 1303)) * C;
    const b = L.bank(x, z);
    if (b < 14 || b > K.seracBand) return null;
    // A row along the lips; further back only where the ice is broken into crevasses.
    if (b > 26 && L.crevasses(x, z, b) < 0.35) return null;
    const pk = L.peak(x, z, b);
    if (pk > 0.5 || L.melt(x, z, b, pk) > -7) return null;
    if (L.stationsNear(x, z, 50, this.nearS).length > 0) return null;
    if (L.coloniesNear(x, z, 30, this.nearC).length > 0) return null;
    const e = 3;
    const gx = L.bank(x + e, z) - L.bank(x - e, z);
    const gz = L.bank(x, z + e) - L.bank(x, z - e);
    const g = Math.hypot(gx, gz) || 1;
    const h1 = cellHash(i, j, sd + 1304);
    const h2 = cellHash(i, j, sd + 1305);
    const h3 = cellHash(i, j, sd + 1306);
    // Taller and leaning further nearer the lip, where the ice is breaking away.
    const lip = 1 - smoothstep(14, K.seracBand, b);
    return {
      x,
      z,
      y0: L.height(x, z) - 1.5,
      w: 8 + 7 * h1,
      d: 7 + 5 * h2,
      h: 6 + (5 + 9 * lip) * h3 + 4 * lip,
      yaw: cellHash(i, j, sd + 1307) * Math.PI * 2,
      lean: 0.04 + 0.3 * lip * cellHash(i, j, sd + 1308),
      lx: -gx / g,
      lz: -gz / g,
      seed: cellHash(i, j, sd + 1309),
    };
  }

  /** Top of a serac over (x, z), or -Infinity (soft: the bird skims them). */
  seracTop(x: number, z: number): number {
    const C = Config.glacier.seracCell;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    let y = -Infinity;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const s = this.serac(i, j);
        if (!s) continue;
        // It leans: its middle stands half its lean out from its foot.
        const off = s.h * Math.sin(s.lean) * 0.5;
        const dx = x - (s.x + s.lx * off);
        const dz = z - (s.z + s.lz * off);
        const c = Math.cos(s.yaw);
        const sn = Math.sin(s.yaw);
        if (
          Math.abs(dx * c - dz * sn) < s.w / 2 + 0.6 &&
          Math.abs(dx * sn + dz * c) < s.d / 2 + 0.6
        )
          y = Math.max(y, s.y0 + s.h);
      }
    return y;
  }

  /** Every serac standing in the square [x0, x0 + size) x [z0, z0 + size), into `out`. */
  seracsIn(x0: number, z0: number, size: number, out: Serac[]): Serac[] {
    out.length = 0;
    const C = Config.glacier.seracCell;
    for (let j = Math.floor(z0 / C); j <= Math.floor((z0 + size) / C); j++)
      for (let i = Math.floor(x0 / C); i <= Math.floor((x0 + size) / C); i++) {
        const s = this.serac(i, j);
        if (s && s.x >= x0 && s.x < x0 + size && s.z >= z0 && s.z < z0 + size) out.push(s);
      }
    return out;
  }

  // --- Sled tracks -----------------------------------------------------------------------------

  /**
   * A station's sled tracks (cached): one out to a field camp inland, and one on to the
   * nearest station east of it (each pair once) if a gentle curve between them stays on the
   * shelf.
   */
  tracksOf(st: Station): Track[] {
    const got = this.tracks.get(st);
    if (got) return got;
    if (this.tracks.size > CACHE) this.tracks.clear();
    const L = this.L;
    const list: Track[] = [];
    const sd = Math.round(st.seed * 1e4);
    const ax = st.x - Math.sin(st.yaw) * 28;
    const az = st.z - Math.cos(st.yaw) * 28;
    // The camp: inland, a few hundred metres off, somewhere flat and dry.
    for (let k = 0; k < 4; k++) {
      const h = cellHash(sd, k, L.seed + 1311);
      const yaw = st.yaw + Math.PI + (h - 0.5) * 1.6;
      const d = 360 + 320 * cellHash(sd, k, L.seed + 1312);
      const bx = ax + Math.sin(yaw) * d;
      const bz = az + Math.cos(yaw) * d;
      const b = L.bank(bx, bz);
      if (b < 60 || L.peak(bx, bz, b) > 0.3 || L.meltAt(bx, bz) > -6) continue;
      const t = this.makeTrack(ax, az, bx, bz, h, true);
      if (t) {
        list.push(t);
        break;
      }
    }
    let best: Station | null = null;
    let bd = 2600;
    for (const o of L.stationsNear(st.x, st.z, 2600, this.nearS)) {
      const d = Math.hypot(o.x - st.x, o.z - st.z);
      if (o.x > st.x && d < bd) {
        bd = d;
        best = o;
      }
    }
    if (best) {
      const bx = best.x - Math.sin(best.yaw) * 28;
      const bz = best.z - Math.cos(best.yaw) * 28;
      const t = this.makeTrack(ax, az, bx, bz, cellHash(sd, 9, L.seed + 1313), false);
      if (t) list.push(t);
    }
    this.tracks.set(st, list);
    return list;
  }

  /**
   * A track from (ax, az) to (bx, bz): a quadratic curve bowed to one side (or the other, or
   * none) so long as every point stays well back on the shelf.
   */
  private makeTrack(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    seed: number,
    camp: boolean,
  ): Track | null {
    const L = this.L;
    const len = Math.hypot(bx - ax, bz - az);
    if (len > 2700 || len < 100) return null;
    const px = -(bz - az) / len;
    const pz = (bx - ax) / len;
    const bow = (seed - 0.5) * 0.4 * len;
    for (const k of [bow, -bow, 0]) {
      const cx = (ax + bx) / 2 + px * k;
      const cz = (az + bz) / 2 + pz * k;
      let ok = true;
      const n = Math.ceil(len / 15);
      for (let q = 1; q < n && ok; q++) {
        const t = q / n;
        const x = (1 - t) * (1 - t) * ax + 2 * (1 - t) * t * cx + t * t * bx;
        const z = (1 - t) * (1 - t) * az + 2 * (1 - t) * t * cz + t * t * bz;
        const bk = L.bank(x, z);
        if (bk < 24 || L.peak(x, z, bk) > 1) ok = false;
      }
      if (!ok) continue;
      const pts = new Float64Array(TRACK_PTS * 2);
      const at = new Float64Array(TRACK_PTS);
      let x0 = Infinity;
      let z0 = Infinity;
      let x1 = -Infinity;
      let z1 = -Infinity;
      for (let q = 0; q < TRACK_PTS; q++) {
        const t = q / (TRACK_PTS - 1);
        const x = (1 - t) * (1 - t) * ax + 2 * (1 - t) * t * cx + t * t * bx;
        const z = (1 - t) * (1 - t) * az + 2 * (1 - t) * t * cz + t * t * bz;
        pts[q * 2] = x;
        pts[q * 2 + 1] = z;
        if (q > 0) at[q] = at[q - 1] + Math.hypot(x - pts[q * 2 - 2], z - pts[q * 2 - 1]);
        x0 = Math.min(x0, x);
        z0 = Math.min(z0, z);
        x1 = Math.max(x1, x);
        z1 = Math.max(z1, z);
      }
      return { pts, at, x0, z0, x1, z1, seed, camp };
    }
    return null;
  }

  /** Every track passing within `margin` of the box [x0, x1] x [z0, z1], into `out`. */
  tracksIn(x0: number, z0: number, x1: number, z1: number, margin: number, out: Track[]): Track[] {
    out.length = 0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const r = Math.hypot(x1 - x0, z1 - z0) / 2 + margin + 2700;
    for (const st of this.L.stationsNear(cx, cz, r, this.nearT))
      for (const t of this.tracksOf(st)) {
        if (t.x1 < x0 - margin || t.x0 > x1 + margin) continue;
        if (t.z1 < z0 - margin || t.z0 > z1 + margin) continue;
        out.push(t);
      }
    return out;
  }

  // --- Ships -----------------------------------------------------------------------------------

  /** The icebreaker moored below a station, if it has one. Cached. */
  shipOf(st: Station): Ship | null {
    const got = this.ships.get(st);
    if (got !== undefined) return got;
    if (this.ships.size > CACHE) this.ships.clear();
    let s: Ship | null = null;
    if (
      st.home ||
      cellHash(Math.round(st.x), Math.round(st.z), this.L.seed + 1321) < Config.glacier.shipChance
    ) {
      // Out from the station the way it faces, to the water just past the ice's foot.
      const fx = Math.sin(st.yaw);
      const fz = Math.cos(st.yaw);
      let x = st.x;
      let z = st.z;
      for (let k = 0; k < 90 && this.L.bank(x, z) > -1.5; k++) {
        x += fx * 3;
        z += fz * 3;
      }
      if (this.L.bank(x, z) <= -1.5) s = this.moor(x, z, SHIP.Icebreaker, st.seed, st.home);
    }
    this.ships.set(st, s);
    return s;
  }

  /** The ship frozen into a rift in wreck cell (i, j), if any. Cached. */
  wreck(i: number, j: number): Ship | null {
    const key = cellKey(i, j);
    const got = this.wrecks.get(key);
    if (got !== undefined) return got;
    if (this.wrecks.size > CACHE) this.wrecks.clear();
    const L = this.L;
    const K = Config.glacier;
    const sd = L.seed;
    let s: Ship | null = null;
    if (cellHash(i, j, sd + 1331) < K.wreckChance) {
      let x = (i + 0.25 + 0.5 * cellHash(i, j, sd + 1332)) * K.wreckCell;
      let z = (j + 0.25 + 0.5 * cellHash(i, j, sd + 1333)) * K.wreckCell;
      const c = { x: 0, z: 0 };
      for (let k = 0; k < 10; k++) {
        L.toCentre(x, z, c);
        x = c.x;
        z = c.z;
      }
      const S = L.spawn;
      if (L.rift(x, z) < -L.rw * 0.7 && L.sea(x, z) > 300 && Math.hypot(x - S.x, z - S.z) > 1500)
        s = this.wreckBeside(x, z, L.heading(x, z, 0), cellHash(i, j, sd + 1334), false);
    }
    this.wrecks.set(key, s);
    return s;
  }

  private placeWreckHome(): Ship | null {
    const L = this.L;
    const S = L.spawn;
    L.walk(S.x, S.z, S.yaw, Config.glacier.wreckAhead, this.o);
    // The bird's left (facing +z it is +x).
    return this.wreckBeside(this.o.x, this.o.z, this.o.yaw, 0.29, true, 1);
  }

  /** A wreck frozen in against one wall of the rift at (x, z) (on the side `side`, or by seed). */
  private wreckBeside(
    x: number,
    z: number,
    yaw: number,
    seed: number,
    home: boolean,
    side = seed < 0.5 ? 1 : -1,
  ): Ship | null {
    const L = this.L;
    const sx = Math.cos(yaw) * side;
    const sz = -Math.sin(yaw) * side;
    for (let k = 0; k < 40 && L.bank(x, z) < -2; k++) {
      x += sx * 2;
      z += sz * 2;
    }
    if (L.bank(x, z) < -2.5) return null;
    x -= sx * 2;
    z -= sz * 2;
    return this.moor(x, z, SHIP.Wreck, seed, home);
  }

  /**
   * Lay a ship of `kind` along the ice's foot near the water point (x, z): turned along the
   * edge, its near side a few metres off the ice; slid along the edge to a straight enough reach
   * with open water beside it (room to fly past), clear of arches and bergs. Null if none.
   */
  private moor(x: number, z: number, kind: number, seed: number, home: boolean): Ship | null {
    const L = this.L;
    const e = 3;
    const gx = L.bank(x + e, z) - L.bank(x - e, z);
    const gz = L.bank(x, z + e) - L.bank(x, z - e);
    const g = Math.hypot(gx, gz) || 1;
    // Out from the ice, and along the edge.
    const ox = -gx / g;
    const oz = -gz / g;
    const tx = seed < 0.5 ? oz : -oz;
    const tz = seed < 0.5 ? -ox : ox;
    const len = SHIP_LEN[kind];
    const beam = SHIP_BEAM[kind];
    // The wall bends: try the hull turned a little either way, and stood further off.
    for (const slide of [0, -30, 30, -60, 60])
      for (const turn of [0, 0.09, -0.09, 0.18, -0.18])
        for (const off of [2, 4.5, 7, 10]) {
          const c = Math.cos(turn);
          const sn = Math.sin(turn);
          const rox = ox * c + oz * sn;
          const roz = -ox * sn + oz * c;
          const rtx = tx * c + tz * sn;
          const rtz = -tx * sn + tz * c;
          const qx = x + tx * slide;
          const qz = z + tz * slide;
          const d = L.bank(qx, qz) + beam / 2 + off;
          const cx = qx + rox * d;
          const cz = qz + roz * d;
          if (this.berths(cx, cz, rox, roz, rtx, rtz, len, beam))
            return { x: cx, z: cz, yaw: Math.atan2(rtx, rtz), kind, seed, home };
        }
    return null;
  }

  private berths(
    cx: number,
    cz: number,
    ox: number,
    oz: number,
    tx: number,
    tz: number,
    len: number,
    beam: number,
  ): boolean {
    const L = this.L;
    for (let s = -len / 2; s <= len / 2 + 0.1; s += 8) {
      const x = cx + tx * s;
      const z = cz + tz * s;
      // The near side clear of the ice, and open water beyond the far side.
      if (L.bank(x - ox * (beam / 2 + 1), z - oz * (beam / 2 + 1)) > -0.3) return false;
      if (L.bank(x + ox * (beam / 2 + 30), z + oz * (beam / 2 + 30)) > -3) return false;
    }
    for (const a of L.nearArches(cx, cz)) {
      L.archFrame(a, cx, cz, this.fr);
      if (
        Math.abs(this.fr.v) < a.d / 2 + len / 2 + 12 &&
        Math.abs(this.fr.u) < a.r * ARCH_OUT_X + 12
      )
        return false;
    }
    return L.bergsNear(cx, cz, len / 2 + 20, this.nearB).length === 0;
  }

  /** Every ship within `radius` of (x, z), into `out` (cleared). */
  shipsNear(x: number, z: number, radius: number, out: Ship[]): Ship[] {
    out.length = 0;
    const r = radius + SHIP_REACH;
    for (const st of this.L.stationsNear(x, z, r + 260, this.nearS)) {
      const s = this.shipOf(st);
      if (s && Math.hypot(x - s.x, z - s.z) < r) out.push(s);
    }
    const W = this.wreckHome;
    if (W && Math.hypot(x - W.x, z - W.z) < r) out.push(W);
    const C = Config.glacier.wreckCell;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    const n = Math.ceil(r / C);
    for (let j = cj - n; j <= cj + n; j++)
      for (let i = ci - n; i <= ci + n; i++) {
        const s = this.wreck(i, j);
        if (s && Math.hypot(x - s.x, z - s.z) < r) out.push(s);
      }
    return out;
  }

  /**
   * The ship whose solid (a part grown by `margin`) contains the point, or null. Writes its
   * bounds into the layout's `hit` (an axis box round the part).
   */
  shipAt(x: number, y: number, z: number, margin: number): Ship | null {
    if (y > 33 + margin || y < -7) return null;
    for (const s of this.shipsNear(x, z, 0, this.nearShips)) {
      const c = Math.cos(s.yaw);
      const sn = Math.sin(s.yaw);
      const dx = x - s.x;
      const dz = z - s.z;
      // u across (the ship's right), v along to the bow.
      const u = dx * c - dz * sn;
      const v = dx * sn + dz * c;
      const parts = SHIP_PARTS[s.kind];
      for (let k = 0; k < parts.length; k++) {
        const P = parts[k];
        if (Math.abs(u) > P[0] + margin || v < P[1] - margin || v > P[2] + margin) continue;
        if (y < P[3] - margin || y > P[4] + margin) continue;
        this.part = k;
        const H = this.L.hit;
        const ext = Math.abs(c) * P[0] + Math.abs(sn) * Math.max(-P[1], P[2]);
        const exz = Math.abs(sn) * P[0] + Math.abs(c) * Math.max(-P[1], P[2]);
        H[0] = s.x - ext;
        H[1] = P[3];
        H[2] = s.z - exz;
        H[3] = s.x + ext;
        H[4] = P[4];
        H[5] = s.z + exz;
        return s;
      }
    }
    return null;
  }

  /** Push a point out of the ship part `shipAt` found it in, the shortest way (never down). */
  pushShip(
    s: Ship,
    p: { x: number; y: number; z: number },
    margin: number,
    n: { x: number; y: number; z: number },
  ): number {
    const P = SHIP_PARTS[s.kind][this.part];
    const c = Math.cos(s.yaw);
    const sn = Math.sin(s.yaw);
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    const u = dx * c - dz * sn;
    const v = dx * sn + dz * c;
    let best = P[4] + margin - p.y;
    let nu = 0;
    let nv = 0;
    let ny = 1;
    const side = P[0] + margin - Math.abs(u);
    if (side < best) {
      best = side;
      nu = u >= 0 ? 1 : -1;
      nv = 0;
      ny = 0;
    }
    const fore = P[2] + margin - v;
    if (fore < best) {
      best = fore;
      nu = 0;
      nv = 1;
      ny = 0;
    }
    const aft = v - (P[1] - margin);
    if (aft < best) {
      best = aft;
      nu = 0;
      nv = -1;
      ny = 0;
    }
    if (!(best > 0)) return 0;
    // Back from the ship's frame: u = dx c - dz s, v = dx s + dz c.
    n.x = nu * c + nv * sn;
    n.y = ny;
    n.z = -nu * sn + nv * c;
    p.x += n.x * best;
    p.y += n.y * best;
    p.z += n.z * best;
    return best;
  }

  // --- Life on the move ------------------------------------------------------------------------

  /** The swimming band of penguins in grid cell (i, j), if any. Cached; pure per seed. */
  penguins(i: number, j: number): PenguinGroup | null {
    const key = cellKey(i, j);
    const got = this.bands.get(key);
    if (got !== undefined) return got;
    if (this.bands.size > CACHE) this.bands.clear();
    const L = this.L;
    const K = Config.glacier;
    const sd = L.seed;
    let g: PenguinGroup | null = null;
    if (cellHash(i, j, sd + 1351) < K.penguinChance) {
      let x = (i + 0.2 + 0.6 * cellHash(i, j, sd + 1352)) * K.penguinCell;
      let z = (j + 0.2 + 0.6 * cellHash(i, j, sd + 1353)) * K.penguinCell;
      const seed = cellHash(i, j, sd + 1354);
      const grp: PenguinGroup = {
        pts: new Float32Array(PENGUIN_PTS * 3),
        at: new Float32Array(PENGUIN_PTS),
        len: 0,
        n: 6 + Math.floor(7 * cellHash(i, j, sd + 1355)),
        swim: true,
        seed,
      };
      if (L.sea(x, z) < -60) {
        // Out at sea: a straight run, open water all along it.
        const yaw = seed * Math.PI * 2;
        const ok = walkPath(grp, 12, (k, pt) => {
          pt.x = x + Math.sin(yaw) * k * 12;
          pt.z = z + Math.cos(yaw) * k * 12;
          pt.y = 0;
          return L.bank(pt.x, pt.z) < -14 && !this.shipAt(pt.x, 0, pt.z, 6);
        });
        if (ok) g = grp;
      } else {
        // Up a rift: down its middle from the nearest reach.
        const c = { x: 0, z: 0 };
        for (let k = 0; k < 8; k++) {
          L.toCentre(x, z, c);
          x = c.x;
          z = c.z;
        }
        // Snapped into its own cell, so two cells never send bands down the same reach.
        const own = Math.floor(x / K.penguinCell) === i && Math.floor(z / K.penguinCell) === j;
        if (own && L.rift(x, z) < -L.rw * 0.6 && L.sea(x, z) > 40) {
          let yaw = L.heading(x, z, seed * 6.28);
          const o = this.o;
          const ok = walkPath(grp, 12, (k, pt) => {
            if (k > 0) {
              L.walk(x, z, yaw, 12, o);
              x = o.x;
              z = o.z;
              yaw = o.yaw;
            }
            pt.x = x;
            pt.y = 0;
            pt.z = z;
            return L.bank(x, z) < -12 && !this.shipAt(x, 0, z, 6);
          });
          if (ok) g = grp;
        }
      }
    }
    this.bands.set(key, g);
    return g;
  }

  /** Every swimming band within `radius` of (x, z), and the sliders of the huddles there. */
  penguinsNear(x: number, z: number, radius: number, out: PenguinGroup[]): PenguinGroup[] {
    out.length = 0;
    const C = Config.glacier.penguinCell;
    const n = Math.ceil(radius / C) + 1;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    for (let j = cj - n; j <= cj + n; j++)
      for (let i = ci - n; i <= ci + n; i++) {
        const g = this.penguins(i, j);
        if (g && Math.hypot(g.pts[0] - x, g.pts[2] - z) < radius + 260) out.push(g);
      }
    for (const c of this.L.coloniesNear(x, z, radius, this.nearC)) {
      const g = this.sliders(c);
      if (g) out.push(g);
    }
    return out;
  }

  /** A huddle's tobogganers: a line from its edge down the slope of the bank to near the lip. */
  sliders(c: Colony): PenguinGroup | null {
    const got = this.slides.get(c);
    if (got !== undefined) return got;
    if (this.slides.size > CACHE) this.slides.clear();
    const L = this.L;
    const grp: PenguinGroup = {
      pts: new Float32Array(PENGUIN_PTS * 3),
      at: new Float32Array(PENGUIN_PTS),
      len: 0,
      n: 4 + Math.floor(c.seed * 4),
      swim: false,
      seed: c.seed,
    };
    let x = c.x;
    let z = c.z;
    // Off round the huddle's side (the plodding line leaves straight down the slope).
    const side = c.seed * 6.28;
    x += Math.sin(side) * (c.r + 3);
    z += Math.cos(side) * (c.r + 3);
    const ok = walkPath(grp, 3, (k, pt) => {
      if (k > 0) {
        const e = 3;
        const gx = L.bank(x + e, z) - L.bank(x - e, z);
        const gz = L.bank(x, z + e) - L.bank(x, z - e);
        const g = Math.hypot(gx, gz) || 1;
        const step = L.bank(x, z) > 11 ? 3 : 0;
        x -= (gx / g) * step;
        z -= (gz / g) * step;
      }
      pt.x = x;
      pt.y = L.height(x, z) + 0.02;
      pt.z = z;
      return true;
    });
    const g = ok ? grp : null;
    this.slides.set(c, g);
    return g;
  }

  /** The orca pod circling in grid cell (i, j) of the open sea, if any. Cached. */
  pod(i: number, j: number): Pod | null {
    const key = cellKey(i, j);
    const got = this.pods.get(key);
    if (got !== undefined) return got;
    if (this.pods.size > CACHE) this.pods.clear();
    const L = this.L;
    const K = Config.glacier;
    const sd = L.seed;
    let p: Pod | null = null;
    if (cellHash(i, j, sd + 1361) < K.orcaChance) {
      const cx = (i + 0.25 + 0.5 * cellHash(i, j, sd + 1362)) * K.orcaCell;
      const cz = (j + 0.25 + 0.5 * cellHash(i, j, sd + 1363)) * K.orcaCell;
      const R = 45 + 55 * cellHash(i, j, sd + 1364);
      if (L.sea(cx, cz) < -(R + 50) && L.bergsNear(cx, cz, R + 10, this.nearB).length === 0)
        p = {
          cx,
          cz,
          R,
          dir: cellHash(i, j, sd + 1365) < 0.5 ? -1 : 1,
          n: 3 + Math.floor(3 * cellHash(i, j, sd + 1366)),
          seed: cellHash(i, j, sd + 1367),
        };
    }
    this.pods.set(key, p);
    return p;
  }

  /** Every orca pod within `radius` of (x, z), into `out` (cleared). */
  podsNear(x: number, z: number, radius: number, out: Pod[]): Pod[] {
    out.length = 0;
    const C = Config.glacier.orcaCell;
    const n = Math.ceil(radius / C) + 1;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    for (let j = cj - n; j <= cj + n; j++)
      for (let i = ci - n; i <= ci + n; i++) {
        const p = this.pod(i, j);
        if (p && Math.hypot(x - p.cx, z - p.cz) < radius + p.R) out.push(p);
      }
    return out;
  }

  // --- Meltwater falls -------------------------------------------------------------------------

  /**
   * The falls in the chunk at (ox, oz): wherever a stream's water reaches a lip (found on a
   * 3 m grid, the stream checked first as it is cheap; one fall per 40 m cell), dropping from
   * the lip down the cliff to the sea. Into `out`.
   */
  falls(ox: number, oz: number, size: number, out: Fall[]): void {
    const L = this.L;
    const K = Config.glacier;
    const step = 3;
    const cell = 40;
    const n = Math.round(size / step);
    let lastCell = -1;
    const seen: number[] = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = ox + (i + 0.5) * step;
        const z = oz + (j + 0.5) * step;
        if (L.stream(x, z) < 0.5) continue;
        const key = Math.floor(x / cell) * 4099 + Math.floor(z / cell);
        if (key === lastCell || seen.includes(key)) continue;
        const b = L.bank(x, z);
        if (b < 8.6 || b > 13) continue;
        if (L.peak(x, z, b) > 0.5 || L.melt(x, z, b, 0) < 0) continue;
        const e = 2;
        const gx = L.bank(x + e, z) - L.bank(x - e, z);
        const gz = L.bank(x, z + e) - L.bank(x, z - e);
        const g = Math.hypot(gx, gz) || 1;
        const nx = gx / g;
        const nz = gz / g;
        // The cliff's foot (bank ~ distance), and a little out on the water.
        const fx = x - nx * b;
        const fz = z - nz * b;
        if (L.bank(fx - nx * 3, fz - nz * 3) > -1 || L.top(x, z) < 28) continue;
        seen.push(key);
        lastCell = key;
        out.push({
          x0: x,
          z0: z,
          x1: fx,
          z1: fz,
          x2: fx - nx * 5,
          z2: fz - nz * 5,
          w: K.streamWidth * 2.4,
          strands: 1,
          nx,
          nz,
          seed: cellHash(Math.floor(x / cell), Math.floor(z / cell), L.seed + 1341),
        });
      }
  }

  /**
   * A fall's ribbon (the fjords' Waterfalls format: x, y, z, half width, way, across x, z per
   * point): the water leaving the lip and dropping clear of the face, a little further out the
   * further it has fallen (as a jet does), held off the ice at every height by finding the
   * face there along the line out from the foot; then spreading as foam on the sea.
   */
  fallPath(f: Fall, strand: number, out: Float32Array): void {
    const L = this.L;
    const ux = -f.nz;
    const uz = f.nx;
    const shift = strand * f.w * 0.55;
    const top = L.height(f.x0, f.z0);
    const face = Config.glacier.face;
    let s = Infinity;
    for (let k = 0; k < PTS; k++) {
      const o = k * PS;
      let y: number;
      let hw: number;
      let way: number;
      if (k <= WALL) {
        const tau = k / WALL;
        y = lerp(top + 0.3, 0.25, tau * tau);
        // The face at this height: in along the line from the sea to the first ice above it
        // (from the sea side, so a dip inland, the stream's own bed, never fools it).
        let sf = -4;
        while (sf < face + 3 && this.lineHeight(f, sf) <= y) sf += 0.5;
        s = Math.min(s, sf - (1.0 + 2.6 * Math.sqrt(tau)));
        hw = f.w * 0.5 * (0.75 + 0.8 * tau);
        way = tau * 0.86;
      } else {
        const t = (k - WALL) / (PTS - 1 - WALL);
        s -= 1;
        y = 0.18;
        hw = f.w * 0.5 * (1.55 + 0.6 * t);
        way = 0.86 + t * 0.14;
      }
      out[o] = f.x1 + f.nx * s + ux * shift;
      out[o + 1] = y;
      out[o + 2] = f.z1 + f.nz * s + uz * shift;
      out[o + 3] = hw;
      out[o + 4] = way;
      out[o + 5] = ux;
      out[o + 6] = uz;
    }
  }

  /** The ground's height on the line in from a fall's foot, `s` metres along it. */
  private lineHeight(f: Fall, s: number): number {
    return this.L.height(f.x1 + f.nx * s, f.z1 + f.nz * s);
  }
}

/** Points along a penguin group's path. */
export const PENGUIN_PTS = 21;

/**
 * Penguins on the move: a band porpoising up and down a rift or out at sea (`swim`), or a
 * line tobogganing on their bellies from a huddle to the edge and plodding back. Their path
 * is a polyline of x, y, z triples, `len` metres long.
 */
export interface PenguinGroup {
  pts: Float32Array;
  at: Float32Array;
  len: number;
  n: number;
  swim: boolean;
  seed: number;
}

/** A pose for a penguin of a group: where, which way, nose up (pitch), and lying (0..1). */
export interface PenguinPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  lie: number;
}

/** A pod of orcas circling (radius R, way `dir`) round (cx, cz), `n` of them. */
export interface Pod {
  cx: number;
  cz: number;
  R: number;
  dir: number;
  n: number;
  seed: number;
}

/** m/s a swimming band of penguins makes; sliding; plodding back. */
const SWIM = 4.2;
const SLIDE = 2.6;
const PLOD = 0.5;
/** s an orca's surfacing takes (it is up for ORCA_UP of it); m/s they swim. */
const ORCA_CYCLE = 6.5;
const ORCA_UP = 0.42;
const ORCA_SPEED = 5;

/** Fill a group's path by walking `step` m at a time with `next`; false if it gave up. */
function walkPath(
  g: PenguinGroup,
  step: number,
  next: (k: number, out: { x: number; y: number; z: number }) => boolean,
): boolean {
  const pt = { x: 0, y: 0, z: 0 };
  for (let k = 0; k < PENGUIN_PTS; k++) {
    if (!next(k, pt)) return false;
    g.pts[k * 3] = pt.x;
    g.pts[k * 3 + 1] = pt.y;
    g.pts[k * 3 + 2] = pt.z;
    if (k > 0) g.at[k] = g.at[k - 1] + Math.hypot(pt.x - g.pts[k * 3 - 3], pt.z - g.pts[k * 3 - 1]);
  }
  g.len = g.at[PENGUIN_PTS - 1];
  return g.len > step * 4;
}

/** Point `s` metres along a group's path into `out` (with the heading there). */
function alongPath(g: PenguinGroup, s: number, out: PenguinPose): void {
  let q = 0;
  while (q < PENGUIN_PTS - 2 && g.at[q + 1] < s) q++;
  const h = clamp((s - g.at[q]) / Math.max(g.at[q + 1] - g.at[q], 1e-6), 0, 1);
  const P = g.pts;
  const o = q * 3;
  out.x = P[o] + (P[o + 3] - P[o]) * h;
  out.y = P[o + 1] + (P[o + 4] - P[o + 1]) * h;
  out.z = P[o + 2] + (P[o + 5] - P[o + 2]) * h;
  out.yaw = Math.atan2(P[o + 3] - P[o], P[o + 5] - P[o + 2]);
}

/**
 * Where penguin k of a group is at time t (pure). A swimming band follows its leader up and
 * down the path, spread a little across it, each bird leaping clear of the water in a low arc
 * every second or so and running under between. A tobogganing line slides out on their
 * bellies, quick, then plods back upright, slow.
 */
export function penguinPose(g: PenguinGroup, k: number, t: number, out: PenguinPose): PenguinPose {
  const L = g.len;
  if (g.swim) {
    const cyc = 2 * L;
    let s = (((t * SWIM - k * 1.8 + g.seed * 500) % cyc) + cyc) % cyc;
    const back = s > L;
    if (back) s = cyc - s;
    alongPath(g, s, out);
    if (back) out.yaw += Math.PI;
    const off = (((k * 0.618) % 1) - 0.5) * 6;
    out.x += Math.cos(out.yaw) * off;
    out.z -= Math.sin(out.yaw) * off;
    const ph = t * 1.2 + k * 0.29 + g.seed * 7;
    const u = ph - Math.floor(ph);
    if (u < 0.36) {
      const a = u / 0.36;
      out.y = Math.sin(Math.PI * a) * 0.95 - 0.2;
      out.pitch = Math.cos(Math.PI * a) * 0.75;
    } else {
      out.y = -2;
      out.pitch = 0;
    }
    out.lie = 1;
    return out;
  }
  const tOut = L / SLIDE;
  const cyc = tOut + L / PLOD;
  const c = (((t + k * 1.4 + g.seed * 300) % cyc) + cyc) % cyc;
  if (c < tOut) {
    alongPath(g, c * SLIDE, out);
    out.lie = 1;
    out.pitch = 0.06;
  } else {
    alongPath(g, L - (c - tOut) * PLOD, out);
    out.yaw += Math.PI;
    out.lie = 0;
    out.pitch = 0;
  }
  return out;
}

/**
 * Where orca k of a pod is at time t (pure): round the pod's circle one behind another, the
 * odd ones a little outside, each surfacing in a rolling arc every few seconds (the fin first),
 * a quick blow as it breaks the water. Writes the whales' pose.
 */
export function orcaPose(
  pod: Pod,
  k: number,
  t: number,
  out: { x: number; y: number; z: number; yaw: number; pitch: number; blow: number },
): void {
  const a = pod.seed * 40 + (pod.dir * (t * ORCA_SPEED - k * 9)) / pod.R;
  const r = pod.R + (k % 2 === 1 ? 3.5 : 0);
  out.x = pod.cx + Math.sin(a) * r;
  out.z = pod.cz + Math.cos(a) * r;
  out.yaw = a + (Math.PI / 2) * pod.dir;
  const c = (((t / ORCA_CYCLE + pod.seed * 3.1 + k * 0.11) % 1) + 1) % 1;
  if (c < ORCA_UP) {
    const s = c / ORCA_UP;
    out.y = -1.7 + 1.95 * Math.sin(Math.PI * s);
    out.pitch = -0.3 * Math.cos(Math.PI * s);
    out.blow = smoothstep(0.15, 0.22, s) * (1 - smoothstep(0.3, 0.45, s)) * 0.45;
  } else {
    out.y = -6;
    out.pitch = 0;
    out.blow = 0;
  }
}

/** Where a calving breaks off: the cliff's foot, the way in, the slab's size. */
export interface CalveSpot {
  x: number;
  z: number;
  /** Unit vector into the ice (the face looks the other way). */
  nx: number;
  nz: number;
  w: number;
  h: number;
  d: number;
}

/**
 * A cliff to calve near the bird (pure but for `rand`): a face somewhere ahead within
 * `Config.glacier.calveNear..calveFar`, turned toward the bird so the fall is seen, tall,
 * with open water before it (no ship, berg or arch in the way). False if none was found.
 */
export function calveSpot(
  L: GlacierLayout,
  x: number,
  z: number,
  yaw: number,
  rand: () => number,
  out: CalveSpot,
): boolean {
  const K = Config.glacier;
  for (let k = 0; k < 12; k++) {
    const a = yaw + (rand() - 0.5) * 1.7;
    const d = K.calveNear + (K.calveFar - K.calveNear) * rand();
    let px = x + Math.sin(a) * d;
    let pz = z + Math.cos(a) * d;
    let nx = 0;
    let nz = 0;
    // To the nearest edge: the bank is about the distance to it, down its slope.
    for (let s = 0; s < 4; s++) {
      const b = L.bank(px, pz);
      const e = 2;
      const gx = L.bank(px + e, pz) - L.bank(px - e, pz);
      const gz = L.bank(px, pz + e) - L.bank(px, pz - e);
      const g = Math.hypot(gx, gz) || 1;
      nx = gx / g;
      nz = gz / g;
      px -= nx * b;
      pz -= nz * b;
    }
    if (Math.abs(L.bank(px, pz)) > 2) continue;
    // Facing the bird, tall, open water out in front of it.
    if ((x - px) * -nx + (z - pz) * -nz < 40) continue;
    const top = L.top(px + nx * 14, pz + nz * 14);
    if (top < 32 || L.peak(px + nx * 14, pz + nz * 14, 14) > 0.5) continue;
    if (L.bank(px - nx * 30, pz - nz * 30) > -12) continue;
    if (L.sites.shipAt(px - nx * 8, 0, pz - nz * 8, 30)) continue;
    if (
      L.solidTop(px - nx * 12, 8, pz - nz * 12, 12) > 0 &&
      L.height(px - nx * 12, pz - nz * 12) < 0
    )
      continue;
    out.x = px;
    out.z = pz;
    out.nx = nx;
    out.nz = nz;
    out.w = 11 + 9 * rand();
    out.d = 4 + 3 * rand();
    out.h = top * (0.62 + 0.25 * rand());
    return true;
  }
  return false;
}

/** Signed metres across the nearest of `tracks` from (x, z), clamped to +-8 (8: none near). */
export function trackDist(tracks: readonly Track[], x: number, z: number): number {
  let best = 8;
  let sign = 1;
  for (const t of tracks) {
    if (x < t.x0 - 8 || x > t.x1 + 8 || z < t.z0 - 8 || z > t.z1 + 8) continue;
    const P = t.pts;
    for (let q = 0; q < TRACK_PTS - 1; q++) {
      const ax = P[q * 2];
      const az = P[q * 2 + 1];
      const bx = P[q * 2 + 2];
      const bz = P[q * 2 + 3];
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz || 1;
      const h = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
      const d = Math.hypot(x - ax - dx * h, z - az - dz * h);
      if (d < best) {
        best = d;
        sign = dx * (z - az) - dz * (x - ax) >= 0 ? 1 : -1;
      }
    }
  }
  return best * sign;
}

/**
 * Points every `every` metres along a track (by its own length, so a chunk boundary never
 * shifts them), with the heading there: calls fn(x, z, yaw, k) for those in the box.
 */
export function alongTrack(
  t: Track,
  every: number,
  x0: number,
  z0: number,
  size: number,
  fn: (x: number, z: number, yaw: number, k: number) => void,
): void {
  const P = t.pts;
  const total = t.at[TRACK_PTS - 1];
  let q = 0;
  for (let k = 1; k * every < total - every * 0.5; k++) {
    const d = k * every;
    while (q < TRACK_PTS - 2 && t.at[q + 1] < d) q++;
    const h = (d - t.at[q]) / Math.max(t.at[q + 1] - t.at[q], 1e-6);
    const ax = P[q * 2];
    const az = P[q * 2 + 1];
    const dx = P[q * 2 + 2] - ax;
    const dz = P[q * 2 + 3] - az;
    const x = ax + dx * h;
    const z = az + dz * h;
    if (x >= x0 && x < x0 + size && z >= z0 && z < z0 + size) fn(x, z, Math.atan2(dx, dz), k);
  }
}
