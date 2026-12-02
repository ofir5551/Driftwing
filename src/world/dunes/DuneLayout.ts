import { Config } from '../../core/Config';
import { lerp, smoothstep } from '../../core/math';
import { createNoise2D, hash2, type Noise2D } from '../noise';

/**
 * The Dune Sea's plan (pure): an endless sand sea of great dune ridges (draa) running along z,
 * each with a sharp, wandering crest, a gentle windward flank and a steep slip face (the two
 * swap sides along its length, as a seif's do), smaller transverse dunes rippling across their
 * flanks, and gravel corridors between them; now and then a star dune towering over the ridges
 * with its arms swept round. Oases lie in the corridors: a pool, a ring of date palms and a
 * village of mud brick; buried cities of columns and a gate stand half drowned in the sand; and
 * caravans walk the corridors. Every query is a pure function of position, shared by the
 * terrain, the scatter, the flight floor and the wisps.
 *
 * Y is up, the spawn faces +z down its corridor: the home oasis lies straight ahead, the Mother
 * Dune (the home star dune) behind it on the left (+x), the buried gate off to the right (-x).
 */

export interface StarDune {
  readonly x: number;
  readonly z: number;
  /** Height over the floor (m), the arms' reach (m), how many arms and their turn. */
  readonly h: number;
  readonly R: number;
  readonly arms: number;
  readonly phi: number;
  /** Radians the arms sweep round per metre out (a pinwheel). */
  readonly twist: number;
  readonly home: boolean;
  /** The summit's height (terrain at the centre). */
  top: number;
}

export interface Oasis {
  readonly x: number;
  readonly z: number;
  /** The pool's radius and the palm grove's (m). */
  readonly r: number;
  readonly grove: number;
  /** The way from the pool to its village (a yaw). */
  readonly yaw: number;
  readonly home: boolean;
}

export interface Ruin {
  readonly x: number;
  readonly z: number;
  /** The way the gate faces (a yaw) and the site's half extents along and across it. */
  readonly yaw: number;
  readonly hl: number;
  readonly hd: number;
  readonly home: boolean;
}

export interface Caravan {
  /** The route: x,z every `CARAVAN_STEP` m along the corridor. */
  readonly pts: Float32Array;
  /** Camels in the line, metres walked at time 0, and the route's length (m). */
  readonly camels: number;
  readonly start: number;
  readonly len: number;
  readonly home: boolean;
  /** A stable id (its cell). */
  readonly id: number;
}

/** Metres between a caravan route's points. */
export const CARAVAN_STEP = 20;
/** A caravan route's length (m): ~45 minutes of walking, so nobody sees it start over. */
export const CARAVAN_LEN = 3000;
/** Most metres a caravan's route turns sideways per point. */
const STEER = 7;
/** Metres between camels in a line. */
export const CAMEL_GAP = 4.4;
/** A village roof's height over the oasis floor (m), and the home oasis' tower's. */
export const ROOF_TOP = 5.5;
export const TOWER_TOP = 19;
/** The tallest column of a buried city over the sand (m). */
export const RUIN_TOP = 12;

const TAU = Math.PI * 2;

/** An eased ramp 0..1 with a soft foot (a dune's concave apron) and a sharp top. */
function foot(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return (t < 0.2 ? (t * t) / 0.4 : t - 0.1) / 0.9;
}

/**
 * A polyline (x, z pairs) re-laid with its points `step` metres apart along it, so walking it
 * at a steady pace is steady along the ground, bends included.
 */
function resample(P: Float32Array, step: number): Float32Array {
  const out: number[] = [P[0], P[1]];
  let carry = 0;
  for (let k = 2; k < P.length; k += 2) {
    const x0 = P[k - 2];
    const z0 = P[k - 1];
    const d = Math.hypot(P[k] - x0, P[k + 1] - z0);
    let t = step - carry;
    while (t <= d) {
      out.push(x0 + ((P[k] - x0) * t) / d, z0 + ((P[k + 1] - z0) * t) / d);
      t += step;
    }
    carry = d - (t - step);
  }
  return new Float32Array(out);
}

export class DuneLayout {
  readonly seed: number;
  readonly spawn = { x: 0, y: 20, z: 0, yaw: 0 };
  private readonly nMeander: Noise2D;
  private readonly nHeight: Noise2D;
  private readonly nCrest: Noise2D;
  private readonly nSide: Noise2D;
  private readonly nTrans: Noise2D;
  private readonly nTrans2: Noise2D;
  private readonly nFloor: Noise2D;
  private readonly nPalm: Noise2D;
  private readonly nErg: Noise2D;
  private readonly stars = new Map<number, StarDune | null>();
  private readonly oases = new Map<number, Oasis | null>();
  private readonly ruins = new Map<number, Ruin | null>();
  private readonly caravans = new Map<number, Caravan | null>();
  private readonly homeStar: StarDune;
  private readonly homeOasis: Oasis;
  private readonly homeRuin: Ruin;

  // Scratch results of the last `ridges` (read them before the next query).
  /** The tallest ridge's height at the point over the floor, its crest height, and its index. */
  rY = 0;
  rH = 0;
  rI = 0;
  /** Signed metres from that ridge's crest (+ toward +x), and 0..1 how slip-faced its side is. */
  rD = 0;
  rSlip = 0;
  // Scratch results of the last `oasisAt`: the oasis and the point's distance over its grove.
  oOasis: Oasis | null = null;
  oE = Infinity;
  // Scratch results of the last `height`: the dunes' share (0 on the floor) and the ripple.
  hDune = 0;
  hTrans = 0;

  constructor(seed: number) {
    this.seed = seed;
    this.nMeander = createNoise2D(seed + 701);
    this.nHeight = createNoise2D(seed + 702);
    this.nCrest = createNoise2D(seed + 703);
    this.nSide = createNoise2D(seed + 704);
    this.nTrans = createNoise2D(seed + 705);
    this.nTrans2 = createNoise2D(seed + 706);
    this.nFloor = createNoise2D(seed + 707);
    this.nPalm = createNoise2D(seed + 708);
    this.nErg = createNoise2D(seed + 709);
    const D = Config.dunes;
    // The home oasis: straight down the spawn's corridor.
    const oz = D.homeAhead;
    this.homeOasis = {
      x: this.corridorX(0, oz),
      z: oz,
      r: 34,
      grove: 118,
      yaw: -0.9, // the village on the right of the pool as the bird comes in
      home: true,
    };
    this.oases.set(this.key(0, 0), this.homeOasis);
    // The spawn: in the middle of its corridor, looking at the oasis.
    this.spawn.x = this.corridorX(0, 0);
    this.spawn.yaw = Math.atan2(this.homeOasis.x - this.spawn.x, this.homeOasis.z);
    // The Mother Dune: on the left-hand ridge behind the oasis, its arms reaching down to it.
    const sz = oz + 560;
    const sx = this.crestX(0, sz) + 40;
    this.homeStar = {
      x: sx,
      z: sz,
      h: D.homeStar,
      R: D.homeStar * 3.1,
      arms: 4,
      phi: 0.5,
      twist: 0.0024,
      home: true,
      top: 0,
    };
    this.stars.set(this.key(0, 0), this.homeStar);
    // The buried gate: off to the right of the corridor, in sight from the spawn.
    const rz = 400;
    this.homeRuin = {
      x: this.corridorX(0, rz) - 105,
      z: rz,
      yaw: 0.35,
      hl: 34,
      hd: 22,
      home: true,
    };
    this.ruins.set(this.key(0, 0), this.homeRuin);
    this.homeStar.top = this.height(sx, sz);
  }

  private key(i: number, j: number): number {
    return (i + 4096) * 8192 + (j + 4096);
  }

  /** A stable 0..1 hash for cell (i, j); offset so cells mirrored through 0 differ. */
  private cellHash(i: number, j: number, salt: number): number {
    return hash2(i * 3 + 7001, j * 5 - 3001, this.seed * 31 + salt);
  }

  // --- Ridges ---------------------------------------------------------------------------------

  /** Ridge i's centre line at z (it wanders). */
  ridgeCentre(i: number, z: number): number {
    const D = Config.dunes;
    const M = D.meander;
    return (
      (i + 0.5) * D.ridgeSpacing +
      M * this.nMeander(i * 7.31 + 3.3, z * 0.0011) +
      0.3 * M * this.nMeander(i * 3.7 - 9.1, z * 0.0043)
    );
  }

  /** Ridge i's crest line at z: off its centre in a slow sinuous swing. */
  crestX(i: number, z: number): number {
    return this.ridgeCentre(i, z) + 24 * this.nCrest(i * 4.9 + 1.7, z * 0.006);
  }

  /**
   * The erg's scale at x,z (0.35..1.7 of the usual): the sand sea runs in regions, fields of
   * low dunes giving way over a few kilometres to mountains of sand. About 1 at the spawn.
   */
  erg(x: number, z: number): number {
    const D = Config.dunes;
    const n =
      this.nErg(x * D.ergScale, z * D.ergScale) +
      0.35 * this.nErg(x * D.ergScale * 2.7 + 9, z * D.ergScale * 2.7);
    const e = lerp(D.ergMin, D.ergMax, smoothstep(-0.6, 0.6, n));
    // Middling round the opening, so the first corridor is open and its ridges in proportion.
    const home = Math.hypot(x, z - D.homeAhead * 0.6);
    return lerp(0.9, e, smoothstep(700, 1900, home));
  }

  /**
   * Ridge i's crest height over the floor at z: its own size, the erg's around it, a slow swell
   * and sag along its length, and peaks rising out of its crest every few hundred metres (a
   * draa's summits), so no two stretches of ridge are alike. Past 100 m it grows half as fast.
   */
  ridgeHeight(i: number, z: number): number {
    const D = Config.dunes;
    const base = lerp(D.ridgeMin, D.ridgeMax, Math.pow(hash2(i + 211, 17, this.seed), 0.8));
    const swell = 0.55 + 0.45 * (0.5 + 0.5 * this.nHeight(i * 5.1 + 0.4, z * 0.0009));
    const detail = 0.86 + 0.14 * this.nHeight(i * 2.3 - 4.4, z * 0.004);
    const peak = 1 + D.peaks * smoothstep(0.2, 0.85, this.nHeight(i * 7.7 + 13, z * 0.0032));
    const H = base * swell * detail * peak * this.erg((i + 0.5) * D.ridgeSpacing, z);
    return H > 100 ? 100 + (H - 100) * 0.5 : H;
  }

  /** 0 (slip face toward +x) .. 1 (slip face toward -x) for ridge i at z: swaps along it. */
  private side(i: number, z: number): number {
    return smoothstep(-0.25, 0.25, this.nSide(i * 9.7 + 2.2, z * 0.0021));
  }

  /** The widths of ridge i's two flanks at z, toward -x and +x, for height H. */
  flanks(i: number, z: number, H: number): [number, number] {
    const D = Config.dunes;
    const s = this.side(i, z);
    return [H * lerp(D.slip, D.windward, s), H * lerp(D.windward, D.slip, s)];
  }

  /**
   * The ridges' height over the floor at x,z (the tallest of the near ones), leaving the
   * dominant ridge in `rY`, `rH`, `rI`, `rD` and `rSlip`.
   */
  ridges(x: number, z: number): number {
    const D = Config.dunes;
    const S = D.ridgeSpacing;
    const i0 = Math.floor(x / S - 0.5);
    this.rY = 0;
    this.rH = 0;
    this.rI = i0;
    this.rD = Infinity;
    this.rSlip = 0;
    const reach = 160 * D.windward + D.meander * 1.4 + 30;
    for (let i = i0 - 1; i <= i0 + 2; i++) {
      const c = this.ridgeCentre(i, z);
      if (Math.abs(x - c) > reach) continue;
      const cx = c + 24 * this.nCrest(i * 4.9 + 1.7, z * 0.006);
      const H = this.ridgeHeight(i, z);
      const s = this.side(i, z);
      const d = x - cx;
      const W = H * (d < 0 ? lerp(D.slip, D.windward, s) : lerp(D.windward, D.slip, s));
      // A crest rounded over a few metres (a knife edge would alias into a sawtooth).
      const a = Math.sqrt(d * d + 9) - 3;
      const y = H * foot(1 - a / W);
      if (y > this.rY || (this.rY === 0 && Math.abs(d) < Math.abs(this.rD))) {
        this.rY = y;
        this.rH = H;
        this.rI = i;
        this.rD = d;
        this.rSlip = d < 0 ? 1 - s : s;
      }
    }
    return this.rY;
  }

  /**
   * The middle of corridor k (between ridges k-1 and k) at z: halfway between the feet of the
   * two ridges' facing flanks (or their crests, where they meet).
   */
  corridorX(k: number, z: number): number {
    const a = this.crestX(k - 1, z);
    const b = this.crestX(k, z);
    const ha = this.ridgeHeight(k - 1, z);
    const hb = this.ridgeHeight(k, z);
    const fa = a + this.flanks(k - 1, z, ha)[1];
    const fb = b - this.flanks(k, z, hb)[0];
    return fa < fb ? (fa + fb) / 2 : (a + b) / 2;
  }

  /** Which corridor x,z lies in (the one whose middle is nearest). */
  corridorOf(x: number, z: number): number {
    const S = Config.dunes.ridgeSpacing;
    const k = Math.round(x / S);
    let best = k;
    let bd = Infinity;
    for (let kk = k - 1; kk <= k + 1; kk++) {
      const d = Math.abs(this.corridorX(kk, z) - x);
      if (d < bd) {
        bd = d;
        best = kk;
      }
    }
    return best;
  }

  /** The small transverse dunes rippling across the flanks: 0..1 of their height at x,z. */
  private transverse(x: number, z: number): number {
    const lam = Config.dunes.ripple;
    const p0 =
      z / lam +
      0.9 * this.nTrans(x * 0.0035, z * 0.0014) +
      0.15 * this.nTrans2(x * 0.012, z * 0.006);
    const p = p0 - Math.floor(p0);
    // A gentle back toward the wind (-z) and a steep lee face (+z): the wind blows along +z.
    return p < 0.74 ? foot(p / 0.74) : foot((1 - p) / 0.26);
  }

  // --- Star dunes -----------------------------------------------------------------------------

  /** The star dune of grid cell (i, j), if any. */
  starDune(i: number, j: number): StarDune | null {
    const k = this.key(i, j);
    const hit = this.stars.get(k);
    if (hit !== undefined) return hit;
    const D = Config.dunes;
    let sd: StarDune | null = null;
    if (this.cellHash(i, j, 1) < D.starChance) {
      const C = D.starCell;
      const x = (i + 0.5 + (this.cellHash(i, j, 2) - 0.5) * 0.6) * C;
      const z = (j + 0.5 + (this.cellHash(i, j, 3) - 0.5) * 0.6) * C;
      // Mostly middling, now and then a giant; bigger where the erg is.
      const h = lerp(55, 165, Math.pow(this.cellHash(i, j, 4), 1.6)) * Math.sqrt(this.erg(x, z));
      const R = h * 3.1;
      // Clear of the opening's corridor, the home dune and the oases.
      const home = this.homeStar;
      const open = Math.hypot(x, z - D.homeAhead * 0.5) > R + D.homeAhead;
      const apart = Math.hypot(x - home.x, z - home.z) > R + home.R + 300;
      if (open && apart && this.oasesNear(x, z, R + 150).length === 0) {
        sd = {
          x,
          z,
          h,
          R,
          arms: 3 + Math.floor(this.cellHash(i, j, 5) * 3),
          phi: this.cellHash(i, j, 6) * TAU,
          twist: (this.cellHash(i, j, 7) - 0.5) * 0.006,
          home: false,
          top: 0,
        };
        this.stars.set(k, sd);
        sd.top = this.height(x, z);
        return sd;
      }
    }
    this.stars.set(k, sd);
    return sd;
  }

  /** Every star dune whose arms reach within `r` of x,z, pushed into `out`. */
  starsNear(x: number, z: number, r: number, out: StarDune[]): void {
    const C = Config.dunes.starCell;
    for (let j = Math.floor((z - r) / C) - 1; j <= Math.floor((z + r) / C) + 1; j++)
      for (let i = Math.floor((x - r) / C) - 1; i <= Math.floor((x + r) / C) + 1; i++) {
        if (i === 0 && j === 0) continue;
        const s = this.starDune(i, j);
        if (s && Math.hypot(s.x - x, s.z - z) < s.R + r) out.push(s);
      }
    const H = this.homeStar;
    if (Math.hypot(H.x - x, H.z - z) < H.R + r) out.push(H);
  }

  /** A star dune's height over the floor at x,z: a peak whose arms sweep out like a pinwheel. */
  private starAt(s: StarDune, x: number, z: number): number {
    const dx = x - s.x;
    const dz = z - s.z;
    const r = Math.hypot(dx, dz);
    if (r >= s.R) return 0;
    const th = Math.atan2(dx, dz);
    const arm = Math.pow(0.5 + 0.5 * Math.cos(s.arms * (th - s.phi - r * s.twist)), 3);
    const reach = s.R * (0.42 + 0.58 * arm);
    // Rounded over the summit's last metres, so the very top is a point, not a needle.
    const rr = Math.sqrt(r * r + 16) - 4;
    return s.h * foot(1 - rr / reach);
  }

  private starsHeight(x: number, z: number): number {
    const C = Config.dunes.starCell;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    let y = this.starAt(this.homeStar, x, z);
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        if (i === 0 && j === 0) continue;
        const s = this.starDune(i, j);
        if (s) y = Math.max(y, this.starAt(s, x, z));
      }
    return y;
  }

  // --- Oases ----------------------------------------------------------------------------------

  /** The oasis of grid cell (i, j), if any: in a corridor, clear of the ridges' flanks. */
  oasis(i: number, j: number): Oasis | null {
    const k = this.key(i, j);
    const hit = this.oases.get(k);
    if (hit !== undefined) return hit;
    const D = Config.dunes;
    let o: Oasis | null = null;
    this.oases.set(k, null); // (a guard: placement below asks after neighbours)
    if (this.cellHash(i, j, 11) < D.oasisChance) {
      const C = D.oasisCell;
      const z = (j + 0.5 + (this.cellHash(i, j, 12) - 0.5) * 0.6) * C;
      const x0 = (i + 0.5 + (this.cellHash(i, j, 13) - 0.5) * 0.6) * C;
      const x = this.corridorX(this.corridorOf(x0, z), z);
      const r = lerp(16, 30, this.cellHash(i, j, 14));
      const grove = r * lerp(2.8, 3.6, this.cellHash(i, j, 15));
      const home = this.homeOasis;
      if (this.openFloor(x, z, grove + 30) && Math.hypot(x - home.x, z - home.z) > 900)
        o = { x, z, r, grove, yaw: this.cellHash(i, j, 16) * TAU, home: false };
    }
    this.oases.set(k, o);
    return o;
  }

  /** Whether the ridges leave the floor open (under a few metres) round x,z out to `r`. */
  private openFloor(x: number, z: number, r: number): boolean {
    if (this.ridges(x, z) > 2) return false;
    for (let a = 0; a < 8; a++) {
      const th = (a / 8) * TAU;
      if (this.ridges(x + Math.sin(th) * r, z + Math.cos(th) * r) > 7) return false;
    }
    return true;
  }

  /** The oasis whose grove (and its edge) covers x,z: `oOasis` with `oE` = distance / grove. */
  oasisAt(x: number, z: number): Oasis | null {
    const C = Config.dunes.oasisCell;
    const ci = Math.floor(x / C);
    const cj = Math.floor(z / C);
    this.oOasis = null;
    this.oE = Infinity;
    const H = this.homeOasis;
    const eh = Math.hypot(x - H.x, z - H.z) / H.grove;
    if (eh < 1.7) {
      this.oOasis = H;
      this.oE = eh;
    }
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        if (i === 0 && j === 0) continue;
        const o = this.oasis(i, j);
        if (!o) continue;
        const e = Math.hypot(x - o.x, z - o.z) / o.grove;
        if (e < 1.7 && e < this.oE) {
          this.oE = e;
          this.oOasis = o;
        }
      }
    return this.oOasis;
  }

  /** Every oasis within `r` of x,z (to its grove's edge). */
  oasesNear(x: number, z: number, r: number, out: Oasis[] = []): Oasis[] {
    const C = Config.dunes.oasisCell;
    for (let j = Math.floor((z - r) / C) - 1; j <= Math.floor((z + r) / C) + 1; j++)
      for (let i = Math.floor((x - r) / C) - 1; i <= Math.floor((x + r) / C) + 1; i++) {
        if (i === 0 && j === 0) continue;
        const o = this.oasis(i, j);
        if (o && Math.hypot(o.x - x, o.z - z) < o.grove + r) out.push(o);
      }
    const H = this.homeOasis;
    if (Math.hypot(H.x - x, H.z - z) < H.grove + r) out.push(H);
    return out;
  }

  /** 0..1: how thickly palms stand at x,z (a ring round each pool, thinning at the grove's edge). */
  palms(x: number, z: number): number {
    const o = this.oasisAt(x, z);
    if (!o) return 0;
    const e = this.oE;
    const d = e * o.grove;
    if (e >= 1 || d < o.r * 1.35) return 0;
    if (this.inVillage(o, x, z)) return 0;
    const n = 0.6 + 0.4 * this.nPalm(x * 0.03, z * 0.03);
    return (
      n * smoothstep(o.r * 1.35, o.r * 1.8, d) * (1 - smoothstep(0.72, 1, e)) * Config.dunes.palms
    );
  }

  /** Whether x,z is in an oasis' village (a wedge of houses beside the pool). */
  inVillage(o: Oasis, x: number, z: number): boolean {
    const dx = x - o.x;
    const dz = z - o.z;
    const d = Math.hypot(dx, dz);
    if (d < o.r * 1.45 || d > o.r * 1.45 + 46) return false;
    const off = Math.atan2(dx, dz) - o.yaw;
    const a = Math.atan2(Math.sin(off), Math.cos(off));
    return Math.abs(a) < 0.62;
  }

  /** The home oasis' tower: beside the village, toward the pool. */
  tower(): { x: number; z: number } {
    const o = this.homeOasis;
    const d = o.r * 1.45 + 6;
    return { x: o.x + Math.sin(o.yaw + 0.5) * d, z: o.z + Math.cos(o.yaw + 0.5) * d };
  }

  // --- Buried cities --------------------------------------------------------------------------

  /** The buried city of grid cell (i, j), if any: on a corridor's floor, clear of the oases. */
  ruin(i: number, j: number): Ruin | null {
    const k = this.key(i, j);
    const hit = this.ruins.get(k);
    if (hit !== undefined) return hit;
    const D = Config.dunes;
    let ru: Ruin | null = null;
    if (this.cellHash(i, j, 31) < D.ruinChance) {
      const C = D.ruinCell;
      const z = (j + 0.5 + (this.cellHash(i, j, 32) - 0.5) * 0.5) * C;
      const x0 = (i + 0.5 + (this.cellHash(i, j, 33) - 0.5) * 0.5) * C;
      const x = this.corridorX(this.corridorOf(x0, z), z) + (this.cellHash(i, j, 34) - 0.5) * 80;
      if (this.openFloor(x, z, 60) && this.oasesNear(x, z, 300).length === 0)
        ru = {
          x,
          z,
          yaw: (this.cellHash(i, j, 35) - 0.5) * 1.2,
          hl: 26 + 14 * this.cellHash(i, j, 36),
          hd: 16 + 8 * this.cellHash(i, j, 37),
          home: false,
        };
    }
    this.ruins.set(k, ru);
    return ru;
  }

  /** Every buried city within `r` of x,z. */
  ruinsNear(x: number, z: number, r: number, out: Ruin[] = []): Ruin[] {
    const C = Config.dunes.ruinCell;
    for (let j = Math.floor((z - r) / C) - 1; j <= Math.floor((z + r) / C) + 1; j++)
      for (let i = Math.floor((x - r) / C) - 1; i <= Math.floor((x + r) / C) + 1; i++) {
        if (i === 0 && j === 0) continue;
        const ru = this.ruin(i, j);
        if (ru && Math.hypot(ru.x - x, ru.z - z) < ru.hl + ru.hd + r) out.push(ru);
      }
    const H = this.homeRuin;
    if (Math.hypot(H.x - x, H.z - z) < H.hl + H.hd + r) out.push(H);
    return out;
  }

  /** x,z in the ruin's own frame: metres along its gate's axis and across it. */
  ruinLocal(R: Ruin, x: number, z: number): [number, number] {
    const dx = x - R.x;
    const dz = z - R.z;
    const c = Math.cos(R.yaw);
    const s = Math.sin(R.yaw);
    // Along = (sin yaw, cos yaw) (the way the gate faces), across = (cos yaw, -sin yaw).
    return [dx * s + dz * c, dx * c - dz * s];
  }

  private nearRuin(x: number, z: number): Ruin | null {
    const C = Config.dunes.ruinCell;
    const H = this.homeRuin;
    if (Math.abs(x - H.x) < 80 && Math.abs(z - H.z) < 80) return H;
    const ru = this.ruin(Math.floor(x / C), Math.floor(z / C));
    if (ru && Math.abs(x - ru.x) < 80 && Math.abs(z - ru.z) < 80) return ru;
    return null;
  }

  // --- Caravans -------------------------------------------------------------------------------

  /** The caravan starting in grid cell (i, j), if any. */
  caravan(i: number, j: number): Caravan | null {
    const k = this.key(i, j);
    const hit = this.caravans.get(k);
    if (hit !== undefined) return hit;
    const D = Config.dunes;
    let cv: Caravan | null = null;
    const home = i === 0 && j === 0;
    if (home || this.cellHash(i, j, 41) < D.caravanChance) {
      const C = D.caravanCell;
      let z = (j + 0.5) * C;
      let x = (i + 0.5) * C;
      let dir = this.cellHash(i, j, 42) < 0.5 ? 1 : -1;
      let side = (this.cellHash(i, j, 43) - 0.5) * 70;
      let camels = 7 + Math.floor(this.cellHash(i, j, 44) * 6);
      if (home) {
        // Walking toward the home oasis, on the left of the corridor, ahead of the spawn.
        z = 40;
        x = 0;
        dir = 1;
        side = 42;
        camels = 11;
      }
      const corridor = this.corridorOf(x, z);
      const n = Math.floor(CARAVAN_LEN / CARAVAN_STEP) + 1;
      const pts = new Float32Array(n * 2);
      const sg = side >= 0 ? 1 : -1;
      // The line: the corridor's middle (plus the caravan's side), turning at most STEER m a
      // point: where two ridges merge the middle snaps across, and the camels would teleport.
      let base = this.corridorX(corridor, z) + side;
      for (let p = 0; p < n; p++) {
        const pz = z + dir * p * CARAVAN_STEP;
        const want = this.corridorX(corridor, pz) + side;
        base = p === 0 ? want : base + Math.max(-STEER, Math.min(STEER, want - base));
        pts[p * 2] = base;
        pts[p * 2 + 1] = pz;
      }
      // Round an oasis' pool, always on the caravan's own side (deciding by the nearer side
      // flipped it halfway past and walked the line through the water): how far out each point
      // must swing, then eased in and out at STEER a point both ways.
      const swing = new Float32Array(n);
      for (let p = 0; p < n; p++) {
        const px = pts[p * 2];
        const pz = pts[p * 2 + 1];
        const o = this.oasisAt(px, pz);
        if (!o) continue;
        const clear = o.r * 1.5 + 10;
        const need = Math.sqrt(Math.max(0, clear * clear - (pz - o.z) ** 2));
        swing[p] = Math.max(0, sg * (o.x - px) + need);
      }
      for (let p = 1; p < n; p++) swing[p] = Math.max(swing[p], swing[p - 1] - STEER);
      for (let p = n - 2; p >= 0; p--) swing[p] = Math.max(swing[p], swing[p + 1] - STEER);
      for (let p = 0; p < n; p++) pts[p * 2] += sg * swing[p];
      const route = resample(pts, CARAVAN_STEP);
      cv = {
        pts: route,
        camels,
        start: home ? 140 : this.cellHash(i, j, 45) * CARAVAN_LEN * 0.5,
        len: (route.length / 2 - 1) * CARAVAN_STEP,
        home,
        id: k,
      };
    }
    this.caravans.set(k, cv);
    return cv;
  }

  /** Every caravan whose route starts within `r` of x,z (routes reach 3 km from there). */
  caravansNear(x: number, z: number, r: number, out: Caravan[]): void {
    const C = Config.dunes.caravanCell;
    const R = r + CARAVAN_LEN;
    for (let j = Math.floor((z - R) / C); j <= Math.floor((z + R) / C); j++)
      for (let i = Math.floor((x - r) / C) - 1; i <= Math.floor((x + r) / C) + 1; i++) {
        const cv = this.caravan(i, j);
        if (cv) out.push(cv);
      }
  }

  /**
   * Where a caravan's camel `n` (0 leads) is after `t` s: x, z and the way it faces, into out.
   * Returns false once the line has walked off its route's end.
   */
  camelAt(cv: Caravan, n: number, t: number, out: { x: number; z: number; yaw: number }): boolean {
    const s = cv.start + t * Config.dunes.caravanSpeed - n * CAMEL_GAP;
    if (s < 0 || s >= cv.len) return false;
    const f = s / CARAVAN_STEP;
    const k = Math.floor(f);
    const u = f - k;
    const P = cv.pts;
    const x0 = P[k * 2];
    const z0 = P[k * 2 + 1];
    const x1 = P[k * 2 + 2];
    const z1 = P[k * 2 + 3];
    out.x = lerp(x0, x1, u);
    out.z = lerp(z0, z1, u);
    out.yaw = Math.atan2(x1 - x0, z1 - z0);
    return true;
  }

  // --- The ground -----------------------------------------------------------------------------

  /** The terrain: the floor, the ridges with their transverse dunes, star dunes, oases. */
  height(x: number, z: number): number {
    const D = Config.dunes;
    const floor = D.floor + 1.1 * this.nFloor(x * 0.004, z * 0.004);
    const r = this.ridges(x, z);
    const H = Math.max(this.rH, 1);
    // The transverse dunes: on the flanks, fading over the crest and out on the corridor floor.
    const share = r / H;
    const flank = smoothstep(0.02, 0.22, share) * (1 - smoothstep(0.72, 0.98, share));
    const amp =
      D.rippleHeight *
      Math.sqrt(this.erg(x, z)) *
      (0.5 + 0.5 * flank) *
      (0.55 + 0.45 * this.nTrans2(x * 0.0021 + 5, z * 0.0021));
    let trans = this.transverse(x, z) * amp;
    let dune = Math.max(r + trans, this.starsHeight(x, z));
    // Oases sit in a hollow on an open floor: the dunes ease away round them.
    let y = floor + dune;
    const o = this.oasisAt(x, z);
    if (o) {
      const e = this.oE;
      const b = 1 - smoothstep(1.0, 1.6, e);
      const hollow = floor - 0.8;
      y = lerp(y, hollow, b);
      trans *= 1 - b;
      dune *= 1 - b;
      const d = e * o.grove;
      if (d < o.r * 1.4) {
        // The pool: its bed under the water, its bank rising to the grove's floor.
        y = lerp(-1.6, hollow, smoothstep(o.r * 0.7, o.r * 1.4, d));
      }
    }
    // A buried city's floor is swept almost level (the sand drowned it evenly).
    const ru = this.nearRuin(x, z);
    if (ru) {
      const [a, b] = this.ruinLocal(ru, x, z);
      const e = Math.max(Math.abs(a) / (ru.hl + 25), Math.abs(b) / (ru.hd + 25));
      const k = 1 - smoothstep(0.6, 1, e);
      y = lerp(y, floor + Math.min(dune, 2), k);
      trans *= 1 - k;
      dune = lerp(dune, Math.min(dune, 2), k);
    }
    this.hDune = dune;
    this.hTrans = trans;
    return y;
  }

  /** Soft ground over the palm groves, the villages' roofs, the tower and the ruins' columns. */
  flightGround(x: number, z: number): number {
    const h = this.height(x, z);
    let g = h;
    const o = this.oasisAt(x, z);
    if (o && this.oE < 1.05) {
      g = h + Config.dunes.canopy * this.palms(x, z);
      if (this.inVillage(o, x, z)) g = Math.max(g, h + ROOF_TOP);
      if (o.home) {
        const t = this.tower();
        if (Math.hypot(x - t.x, z - t.z) < 6) g = Math.max(g, h + TOWER_TOP);
      }
    }
    const ru = this.nearRuin(x, z);
    if (ru) {
      const [a, b] = this.ruinLocal(ru, x, z);
      if (Math.abs(a) < ru.hl + 2 && Math.abs(b) < ru.hd + 2) g = Math.max(g, h + RUIN_TOP);
    }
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
    return top;
  }

  /** The home landmarks (the opening's, and the finds'). */
  get home(): { star: StarDune; oasis: Oasis; ruin: Ruin } {
    return { star: this.homeStar, oasis: this.homeOasis, ruin: this.homeRuin };
  }
}
