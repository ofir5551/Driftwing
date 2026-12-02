import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp } from '../../core/math';
import type { WispCursor, WispPlanner } from '../Wisps';
import { GoalLean } from '../goal';
import { ROOF_TOP, type DuneLayout, type Oasis, type StarDune } from './DuneLayout';
import { ENVELOPE, type Balloon, type DuneLife } from './life';

type Spawn = (x: number, y: number, z: number) => void;

/** How far (m) a planned path keeps from the sand sideways (a crest bulges between samples). */
const MARGIN = 9;
/** How high (m) a path keeps over the soft ground under it (sand, palms, roofs). */
const LIFT = 4.5;
/**
 * Most metres a path drops per wisp: the steepest descent the bird can follow (~19 degrees,
 * `flight.maxDive`), so down a slip face the ribbon carves across it low, where the bird surfs.
 */
const DROP = 5;
/**
 * Metres a path keeps from a balloon's envelope middle: its radius, the bird's clearance, and
 * room for the half minute it drifts (~0.35 m/s) before the bird gets there.
 */
const BALLOON_CLEAR = ENVELOPE + 16;
/** Headings to try, relative to the trend (radians). */
const TURNS = [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.15, -1.15];

/**
 * The Dune Sea's wisp patterns. The swell is the spine: ribbons draped over the sand a few
 * metres up, rising over each crest and pouring down each slip face, so following them is
 * surfing. Now and then a run along a great ridge's knife-edge crest; a star dune ahead is
 * swung round among its arms (never over its summit); an oasis ahead is crossed low over the
 * palms and the pool. Every path is planned whole, its heights set back to front so a dune
 * ahead is climbed early enough, and checked clear of the sand before anything spawns.
 */
export class DunePlanner implements WispPlanner {
  private introDone = false;
  private readonly pts: number[] = [];
  private free = 0;
  private sinceCrest = 0;
  private lastStar: StarDune | null = null;
  private lastOasis: Oasis | null = null;
  private trendX = 0;
  private trendZ = 1;
  private readonly expect = { x: NaN, z: NaN };
  private readonly stars: StarDune[] = [];
  private readonly oases: Oasis[] = [];
  private readonly balloons: Balloon[] = [];
  private lastBalloon: Balloon | null = null;
  private readonly at = { x: 0, y: 0, z: 0 };
  /** The level's clock (s), set each frame: where the balloons are now. */
  time = 0;
  private lean = new GoalLean();

  constructor(
    private readonly L: DuneLayout,
    private readonly life: DuneLife,
  ) {}

  setGoal(lean: GoalLean): void {
    this.lean = lean;
  }

  newFlight(): void {
    this.introDone = false;
  }

  pattern(c: WispCursor, rand: () => number, spawn: Spawn, free: number): boolean {
    this.free = free;
    if (Math.abs(c.x - this.expect.x) + Math.abs(c.z - this.expect.z) > 1) {
      this.trendX = Math.sin(c.heading);
      this.trendZ = Math.cos(c.heading);
    }
    const goal = this.lean.heading(c.x, c.z);
    if (goal !== null) {
      this.trendX = Math.sin(goal);
      this.trendZ = Math.cos(goal);
    }
    const base = Math.atan2(this.trendX, this.trendZ);
    if (!this.introDone) {
      // The opening: low down the corridor toward the home oasis, then across it.
      this.introDone = true;
      const o = this.L.home.oasis;
      const h = Math.atan2(o.x - c.x, o.z - c.z);
      this.pts.length = 0;
      this.surf(c, h, 16, 9);
      if (this.commit(c, spawn)) return true;
    }
    // The last stretch: straight through the beacon's light (at its foot, not along the route
    // past it), climbing steeply if a dune stands in the way rather than missing it.
    const R = this.lean.route;
    if (goal !== null && R && this.lean.endDist(c.x, c.z) < Config.wisps.goalLineUp) {
      const n = R.length;
      const at = Math.atan2(R[n - 2] - c.x, R[n - 1] - c.z);
      for (const steep of [1, 2])
        for (const turn of [0, 0.12, -0.12]) {
          this.pts.length = 0;
          if (this.surf(c, at + turn, 10, 10, 0, steep) && this.commit(c, spawn)) return true;
        }
    }
    // Now and then the generic patterns (they bring the updrafts).
    if (rand() < 0.1) return false;
    this.sinceCrest++;
    const onWay = goal !== null;
    if (this.oasisAhead(c, base) && this.commit(c, spawn)) return true;
    if (!onWay && this.starAhead(c, base) && this.commit(c, spawn)) return true;
    if (!onWay && rand() < 0.7 && this.balloonAhead(c, base) && this.commit(c, spawn)) return true;
    // Off a crest (just run, or now and then from anywhere high on the sand), carve down across
    // the slip face low, where the bird surfs.
    if (
      (this.sinceCrest === 1 || rand() < 0.15) &&
      this.carve(c, base, onWay) &&
      this.commit(c, spawn)
    )
      return true;
    if (this.sinceCrest > 2 && rand() < 0.45) {
      this.pts.length = 0;
      if (this.crest(c, base, onWay) && this.commit(c, spawn)) {
        this.sinceCrest = 0;
        return true;
      }
    }
    // The swell: surf over the dunes, swaying a little either side of the trend. Where every
    // way is too steep to climb at a wisp's rise (low in a corridor, a ridge ahead), a steeper
    // pull-up over it: giving up there handed the ribbon to the generic patterns, which climbed
    // off and left it behind the bird, and it started over again and again.
    const alt = 6 + rand() * 4;
    const bend = (rand() - 0.5) * (onWay ? 0.03 : 0.08);
    for (const steep of [1, 2])
      for (const turn of TURNS) {
        this.pts.length = 0;
        if (!this.surf(c, base + turn * (onWay ? 0.5 : 1), 12, alt, bend, steep)) continue;
        if (this.commit(c, spawn)) return true;
      }
    return false;
  }

  /** The height a path wants at x,z: `alt` over the soft ground, and clear of the sand round. */
  private want(x: number, z: number, alt: number): number {
    return Math.max(this.L.flightGround(x, z) + alt, this.L.skyline(x, z, MARGIN) + LIFT);
  }

  /**
   * Set the heights of the planned points (their y holds what each wants) so the ribbon can be
   * flown: back to front, no climb steeper than a wisp's rise times `steep` (a dune ahead is
   * climbed in time); front to back, no drop steeper than DROP. False when even so the first
   * wisp would rise too far above the cursor to follow.
   */
  private drape(c: WispCursor, steep = 1): boolean {
    const P = this.pts;
    const rise = Config.wisps.maxRise * steep;
    for (let k = P.length - 6; k >= 0; k -= 3) P[k + 1] = Math.max(P[k + 1], P[k + 4] - rise);
    let prev = c.y;
    for (let k = 0; k < P.length; k += 3) {
      P[k + 1] = Math.max(P[k + 1], prev - DROP);
      prev = P[k + 1];
    }
    return P.length >= 3 && P[1] - c.y <= rise + 1;
  }

  /**
   * Over the swell along `heading`, turning `bend` radians a wisp: draped `alt` over the sand,
   * up each crest and down each slip face.
   */
  private surf(
    c: WispCursor,
    heading: number,
    n: number,
    alt: number,
    bend = 0,
    steep = 1,
  ): boolean {
    const sp = Config.wisps.spacing;
    let h = heading;
    let x = c.x;
    let z = c.z;
    for (let i = 0; i < n; i++) {
      h += bend;
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      this.pts.push(x, this.want(x, z, alt + 1.2 * Math.sin(i * 0.7)), z);
    }
    return this.drape(c, steep);
  }

  /**
   * Along the knife-edge crest of the nearest great ridge, the way the trend runs along it
   * (z), easing onto it from the cursor; a few metres over the sand.
   */
  private crest(c: WispCursor, base: number, onWay: boolean): boolean {
    const L = this.L;
    const dir = Math.cos(base) >= 0 ? 1 : -1;
    // Off the way to a goal only a little: a crest more than a few degrees off is no route.
    if (onWay && Math.abs(Math.sin(base)) > 0.35) return false;
    const S = Config.dunes.ridgeSpacing;
    const i0 = Math.floor(c.x / S - 0.5);
    let best = i0;
    let bd = Infinity;
    for (let i = i0 - 1; i <= i0 + 2; i++) {
      const d = Math.abs(L.crestX(i, c.z + dir * 60) - c.x);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (bd > 170) return false;
    const sp = Config.wisps.spacing;
    const lead = 5;
    let z = c.z;
    for (let i = 1; i <= 15; i++) {
      z += dir * sp * 0.97;
      const cx = L.crestX(best, z);
      const x = i <= lead ? lerp(c.x, cx, i / lead) : cx;
      this.pts.push(x, this.want(x, z, 7.5), z);
    }
    return this.drape(c);
  }

  /**
   * Down across the steepest sand face ahead, angled as a surfer carves a wave, a few metres
   * over it (the bird rides it and gathers speed). Only where there is a face to ride: the
   * cursor high on the sand and the ground falling away steeply to one side of the trend.
   */
  private carve(c: WispCursor, base: number, onWay: boolean): boolean {
    const L = this.L;
    const g0 = L.height(c.x, c.z);
    if (c.y - g0 > 30 || L.hDune < 12) return false;
    let best = 0;
    let bestTurn = 0;
    for (const turn of onWay ? [0.35, -0.35] : [0.5, -0.5, 0.8, -0.8]) {
      const h = base + turn;
      const drop = g0 - L.height(c.x + Math.sin(h) * 60, c.z + Math.cos(h) * 60);
      if (drop > best) {
        best = drop;
        bestTurn = turn;
      }
    }
    // A face worth riding falls at least ~15 degrees over those 60 m.
    if (best < 16) return false;
    this.pts.length = 0;
    return this.surf(c, base + bestTurn, 12, 4.5);
  }

  /** A star dune ahead (and not the last one): swing round it among its arms. */
  private starAhead(c: WispCursor, base: number): boolean {
    const st = this.stars;
    st.length = 0;
    this.L.starsNear(c.x + Math.sin(base) * 300, c.z + Math.cos(base) * 300, 250, st);
    let best: StarDune | null = null;
    let bd = Infinity;
    for (const s of st) {
      if (s === this.lastStar) continue;
      const d = Math.hypot(s.x - c.x, s.z - c.z);
      const off = Math.abs(angleDelta(base, Math.atan2(s.x - c.x, s.z - c.z)));
      if (off > 0.7 || d < s.R * 0.9 || d > 700) continue;
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    if (!best) return false;
    this.pts.length = 0;
    // Pass on the side it already lies to, so the swing never cuts back.
    const side = angleDelta(base, Math.atan2(best.x - c.x, best.z - c.z)) > 0 ? -1 : 1;
    return this.swing(c, best, side);
  }

  /**
   * Round a star dune at a height among its arms, about half a turn, as far out as the sand
   * needs: approaching on the tangent, leaving on it.
   */
  private swing(c: WispCursor, s: StarDune, side: number): boolean {
    const L = this.L;
    const sp = Config.wisps.spacing;
    const Y = Config.dunes.floor + clamp(s.h * 0.5, 30, 60);
    let R0 = s.R * 0.25;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      while (
        R0 < s.R * 1.2 &&
        L.height(s.x + Math.sin(a) * R0, s.z + Math.cos(a) * R0) > Y - MARGIN - 4
      )
        R0 += 6;
    }
    R0 += MARGIN + 4;
    let x = c.x;
    let z = c.z;
    let h = c.heading;
    let turned = 0;
    for (let i = 0; i < 34 && turned < Math.PI * 0.95; i++) {
      const dx = x - s.x;
      const dz = z - s.z;
      const d = Math.hypot(dx, dz);
      const tang = Math.atan2(dx, dz) + (side * Math.PI) / 2;
      const aim = tang + clamp((d - R0) / 60, -0.9, 0.9) * side;
      const turn = clamp(angleDelta(h, aim), -0.24, 0.24);
      h += turn;
      if (d < R0 * 1.6) turned += Math.abs(turn);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      this.pts.push(x, Math.max(Y, this.want(x, z, 8)), z);
    }
    if (turned < 1.2 || !this.drape(c)) return false;
    this.lastStar = s;
    return true;
  }

  /** An oasis ahead: low across it, over the palms and the pool. */
  private oasisAhead(c: WispCursor, base: number): boolean {
    const os = this.oases;
    os.length = 0;
    this.L.oasesNear(c.x + Math.sin(base) * 220, c.z + Math.cos(base) * 220, 180, os);
    for (const o of os) {
      if (o === this.lastOasis) continue;
      const h = Math.atan2(o.x - c.x, o.z - c.z);
      if (Math.abs(angleDelta(base, h)) > 0.6) continue;
      const d = Math.hypot(o.x - c.x, o.z - c.z) + o.grove;
      this.pts.length = 0;
      if (!this.surf(c, h, Math.min(24, Math.ceil(d / Config.wisps.spacing)), ROOF_TOP + 4))
        continue;
      this.lastOasis = o;
      return true;
    }
    return false;
  }

  /**
   * A balloon ahead (and not the last one), at a height the ribbon can reach: round it, about
   * half a turn level with its basket, close enough to see the burner's flame.
   */
  private balloonAhead(c: WispCursor, base: number): boolean {
    const bs = this.balloons;
    bs.length = 0;
    this.life.balloonsNear(c.x + Math.sin(base) * 250, c.z + Math.cos(base) * 250, 230, bs);
    for (const b of bs) {
      if (b === this.lastBalloon) continue;
      this.life.balloonAt(b, this.time, this.at);
      const d = Math.hypot(this.at.x - c.x, this.at.z - c.z);
      const h = Math.atan2(this.at.x - c.x, this.at.z - c.z);
      if (d < 90 || d > 480 || Math.abs(angleDelta(base, h)) > 0.6) continue;
      // Level with the basket's rim, a little under the envelope: reachable from the cursor?
      const Y = this.at.y - ENVELOPE - 2;
      if (Y - c.y > (d / Config.wisps.spacing) * Config.wisps.maxRise * 0.8) continue;
      this.pts.length = 0;
      const side = angleDelta(base, h) > 0 ? -1 : 1;
      if (!this.round(c, this.at.x, this.at.z, Y, BALLOON_CLEAR + 8, side)) continue;
      this.lastBalloon = b;
      return true;
    }
    return false;
  }

  /** Half a turn round (cx, cz) at radius R0 and height Y (or over the sand), on the tangent. */
  private round(c: WispCursor, cx: number, cz: number, Y: number, R0: number, side: number) {
    const sp = Config.wisps.spacing;
    let x = c.x;
    let z = c.z;
    let h = c.heading;
    let turned = 0;
    for (let i = 0; i < 30 && turned < Math.PI * 0.95; i++) {
      const dx = x - cx;
      const dz = z - cz;
      const d = Math.hypot(dx, dz);
      const tang = Math.atan2(dx, dz) + (side * Math.PI) / 2;
      const aim = tang + clamp((d - R0) / 60, -0.9, 0.9) * side;
      const turn = clamp(angleDelta(h, aim), -0.24, 0.24);
      h += turn;
      if (d < R0 * 1.6) turned += Math.abs(turn);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      this.pts.push(x, Math.max(Y, this.want(x, z, 8)), z);
    }
    return turned >= 1.2 && this.drape(c);
  }

  /** Whether the whole planned polyline keeps clear of the sand and the balloons. */
  private pathClear(c: WispCursor): boolean {
    const P = this.pts;
    const bs = this.balloons;
    bs.length = 0;
    if (P.length >= 3) {
      const mx = (c.x + P[P.length - 3]) / 2;
      const mz = (c.z + P[P.length - 1]) / 2;
      this.life.balloonsNear(
        mx,
        mz,
        Math.hypot(P[P.length - 3] - c.x, P[P.length - 1] - c.z) / 2 + 60,
        bs,
      );
    }
    for (const b of bs) {
      this.life.balloonAt(b, this.time, this.at);
      for (let k = 0; k < P.length; k += 3) {
        const dx = P[k] - this.at.x;
        const dz = P[k + 2] - this.at.z;
        // The envelope and the basket under it: a column from basket to crown.
        const dy = Math.max(0, Math.abs(P[k + 1] - (this.at.y - 3)) - 12);
        if (Math.hypot(dx, dy, dz) < BALLOON_CLEAR) return false;
      }
    }
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    const n = Math.min(P.length, this.free * 3);
    for (let k = 0; k < n; k += 3) {
      const d = Math.hypot(P[k] - px, P[k + 2] - pz);
      const steps = Math.max(1, Math.ceil(d / 6));
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        const x = lerp(px, P[k], f);
        const z = lerp(pz, P[k + 2], f);
        if (lerp(py, P[k + 1], f) < this.L.skyline(x, z, MARGIN) + LIFT - 0.5) return false;
      }
      px = P[k];
      py = P[k + 1];
      pz = P[k + 2];
    }
    return true;
  }

  /** Spawn the planned wisps if the whole path is clear and move the cursor to its end. */
  private commit(c: WispCursor, spawn: Spawn): boolean {
    const P = this.pts;
    if (P.length > this.free * 3) P.length = this.free * 3;
    if (P.length < 6 || !this.pathClear(c)) return false;
    for (let k = 0; k < P.length; k += 3) spawn(P[k], P[k + 1], P[k + 2]);
    const n = P.length - 3;
    const mx = P[n] - c.x;
    const mz = P[n + 2] - c.z;
    const ml = Math.hypot(mx, mz) || 1;
    const tx = this.trendX * 0.75 + (mx / ml) * 0.25;
    const tz = this.trendZ * 0.75 + (mz / ml) * 0.25;
    const tl = Math.hypot(tx, tz) || 1;
    this.trendX = tx / tl;
    this.trendZ = tz / tl;
    this.expect.x = P[n];
    this.expect.z = P[n + 2];
    c.heading = Math.atan2(P[n] - P[n - 3], P[n + 2] - P[n - 1]);
    // Wisps adds a gap along the heading after each pattern: step back by it so the next
    // pattern starts exactly at this one's last wisp.
    c.x = P[n] - Math.sin(c.heading) * Config.wisps.gap;
    c.y = P[n + 1];
    c.z = P[n + 2] - Math.cos(c.heading) * Config.wisps.gap;
    const g = Math.max(this.L.flightGround(c.x, c.z), Config.world.waterLevel);
    c.clear = clamp(c.y - g, Config.wisps.cruiseClearance, Config.wisps.maxClearance);
    return true;
  }
}
