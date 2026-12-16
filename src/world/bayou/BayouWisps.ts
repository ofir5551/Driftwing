import { Config } from '../../core/Config';
import { angleDelta, clamp } from '../../core/math';
import type { WispCursor, WispPlanner } from '../Wisps';
import { GoalLean } from '../goal';
import type { BayouLayout, Cypress } from './BayouLayout';

type Spawn = (x: number, y: number, z: number) => void;

/** How far (m) a planned path keeps from the forest and crowns sideways. */
const MARGIN = 7;
/** How high (m) a path keeps over the soft ground under it (the canopy, crowns, roofs). */
const LIFT = 4;
/** The low runs' height over the water. */
const LOW = 6;
/** Most a glide turns between wisps (rad), and most a pattern bends off the ribbon's way. */
const TURN_STEP = 0.22;
const MAX_BEND = 1.1;
/** Headings to try for a skim or glide, relative to the trend (radians). */
const TURNS = [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.3, -1.3];
/** Lateral offsets (m) a lake skim tries, to thread a grove. */
const AMPS = [0, 14, -14, 24, -24, 8, -8];

/**
 * Firefly Bayou's wisp patterns. The water is the spine: runs low down the bayous between the
 * walls of forest (following a channel's centre line as it winds), long low skims across the
 * lakes that thread the cypress groves, swings round a tall cypress standing alone in the
 * water, glides over the canopy from one channel to the next, and now and then a climb and a
 * long dive back down to the water. Every pattern is planned whole and checked clear of the
 * canopy and the crowns before anything spawns.
 */
export class BayouPlanner implements WispPlanner {
  private introDone = false;
  private readonly pts: number[] = [];
  private free = 0;
  private sinceDive = 0;
  private lastTree: Cypress | null = null;
  private trendX = 0;
  private trendZ = 1;
  private readonly expect = { x: NaN, z: NaN };
  private readonly cyps: Cypress[] = [];
  private readonly c2 = { x: 0, z: 0 };
  private lean = new GoalLean();

  constructor(private readonly L: BayouLayout) {}

  setGoal(lean: GoalLean): void {
    this.lean = lean;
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
    // Never more than a wide bend off the way the ribbon runs (see `glide`).
    const trend = Math.atan2(this.trendX, this.trendZ);
    const base = c.heading + clamp(angleDelta(c.heading, trend), -MAX_BEND, MAX_BEND);
    if (!this.introDone) {
      this.introDone = true;
      if (this.opening(c, spawn)) return true;
    }
    // The last stretch: straight through the beacon's light.
    if (goal !== null && this.lean.endDist(c.x, c.z) < Config.wisps.goalLineUp) {
      const R = this.lean.route!;
      for (const alt of [9, 15]) {
        this.pts.length = 0;
        this.glide(c, goal, alt, R[R.length - 2], R[R.length - 1]);
        if (this.commit(c, spawn)) return true;
      }
      for (const turn of [0.2, -0.2, 0.45, -0.45]) {
        this.pts.length = 0;
        this.glide(c, goal + turn, 9);
        if (this.commit(c, spawn)) return true;
      }
    }
    // Now and then the generic patterns (they bring the updrafts), but not on the run in to a
    // beacon: a thermal there lifts the bird over the light.
    if (rand() < 0.1 && this.lean.endDist(c.x, c.z) > 2 * Config.wisps.goalLineUp) return false;
    this.sinceDive++;
    const onWay = goal !== null;
    if (this.channelAhead(c, base, onWay) && this.commit(c, spawn)) return true;
    if (!onWay && this.treeAhead(c, base) && this.commit(c, spawn)) return true;
    if (this.sinceDive > 3 && rand() < 0.3) {
      for (const turn of TURNS.slice(0, 5)) {
        this.pts.length = 0;
        this.dive(c, base + turn);
        if (this.commit(c, spawn)) {
          this.sinceDive = 0;
          return true;
        }
      }
    }
    // Over the water: a low skim, threading whatever grove stands in the way.
    const amp0 = (rand() - 0.5) * 2;
    for (const turn of TURNS) {
      for (const a of AMPS) {
        this.pts.length = 0;
        if (!this.skim(c, base + turn * (onWay ? 0.5 : 0.8), 12, a + amp0 * 6, LOW + rand() * 2))
          break;
        if (this.commit(c, spawn)) return true;
      }
    }
    for (const turn of TURNS) {
      this.pts.length = 0;
      this.glide(c, base + turn, 8);
      if (this.commit(c, spawn)) return true;
    }
    return false;
  }

  /** The height a path wants at x,z: `alt` over the soft ground, clear of what stands round. */
  private floor(x: number, z: number, alt: number): number {
    return Math.max(this.L.flightGround(x, z) + alt, this.L.skyline(x, z, MARGIN) + LIFT);
  }

  /**
   * The opening: low down the home channel between its walls of forest, out onto Moon Lake,
   * and on past the Old Cypress on its left, swinging a little round it.
   */
  private opening(c: WispCursor, spawn: Spawn): boolean {
    const L = this.L;
    const sp = Config.wisps.spacing;
    this.pts.length = 0;
    let z = c.z;
    let y = c.y;
    for (let i = 0; i < 22 && z < 330; i++) {
      z += sp * 0.98;
      const x = L.homeX(z);
      y += clamp(this.floor(x, z, LOW) - y, -2.5, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
    if (!this.commit(c, spawn)) return false;
    this.pts.length = 0;
    if (this.swing(c, L.giant.x, L.giant.z, L.giant.r + 14, 16, -1, Math.PI * 0.45))
      this.commit(c, spawn);
    return true;
  }

  /**
   * A channel ahead: a lead-in to it, then down it along its centre line as it winds, low
   * between the walls (whichever way along is nearer the trend).
   */
  private channelAhead(c: WispCursor, base: number, onWay: boolean): boolean {
    const L = this.L;
    const sp = Config.wisps.spacing;
    // Look for channel water ahead: the cursor's own, or the nearest across the trend's cone.
    let sx = NaN;
    let sz = NaN;
    for (const dist of [0, 45, 90, 140, 190]) {
      for (const off of dist === 0 ? [0] : [0, 0.35, -0.35, 0.7, -0.7]) {
        const x = c.x + Math.sin(base + off) * dist;
        const z = c.z + Math.cos(base + off) * dist;
        L.water(x, z);
        if (L.wChan < -6 && L.wLake > 10) {
          L.toCentre(x, z, this.c2);
          sx = this.c2.x;
          sz = this.c2.z;
          break;
        }
      }
      if (!Number.isNaN(sx)) break;
    }
    if (Number.isNaN(sx)) return false;
    let h = L.chanHeading(sx, sz, base);
    if (Math.abs(angleDelta(base, h)) > (onWay ? 0.7 : 1.1)) return false;
    this.pts.length = 0;
    let y = c.y;
    // The lead-in: straight to the channel's centre line.
    const lead = Math.min(10, Math.floor(Math.hypot(sx - c.x, sz - c.z) / sp));
    for (let i = 1; i <= lead; i++) {
      const f = i / lead;
      const x = c.x + (sx - c.x) * f;
      const z = c.z + (sz - c.z) * f;
      y += clamp(this.floor(x, z, LOW) - y, -4.2, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
    // Down the channel: a step along it, then a nudge back onto its centre line.
    let x = sx;
    let z = sz;
    const n = 16 - Math.min(lead, 6);
    for (let i = 0; i < n; i++) {
      const nh = L.chanHeading(x, z, h);
      // A bend tighter than a glide can follow ends the run.
      if (Math.abs(angleDelta(h, nh)) > 0.5) break;
      h = nh;
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      L.toCentre(x, z, this.c2);
      if (Math.hypot(this.c2.x - x, this.c2.z - z) < 12) {
        x = this.c2.x;
        z = this.c2.z;
      }
      L.water(x, z);
      if (L.wChan > -4 || L.wLake < 0) break;
      y += clamp(this.floor(x, z, LOW) - y, -4, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
    return this.pts.length >= 3 * (lead + 5);
  }

  /** A tall cypress standing in the water ahead (not the last one): swing round it. */
  private treeAhead(c: WispCursor, base: number): boolean {
    const cs = this.cyps;
    cs.length = 0;
    this.L.cypressesNear(c.x + Math.sin(base) * 170, c.z + Math.cos(base) * 170, 130, cs);
    let best: Cypress | null = null;
    let bd = Infinity;
    for (const t of cs) {
      if (t === this.lastTree || t.h < 19) continue;
      const d = Math.hypot(t.x - c.x, t.z - c.z);
      const off = Math.abs(angleDelta(base, Math.atan2(t.x - c.x, t.z - c.z)));
      if (off > 0.6 || d < 50 || d > 320) continue;
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    if (!best) return false;
    this.pts.length = 0;
    const side = angleDelta(base, Math.atan2(best.x - c.x, best.z - c.z)) > 0 ? -1 : 1;
    if (!this.swing(c, best.x, best.z, best.r + MARGIN + 6, LOW + 3, side, Math.PI * 0.6))
      return false;
    this.lastTree = best;
    return true;
  }

  /**
   * Round a centre at radius R0 (pushed out past whatever stands too high), at height Y over
   * the ground: approaching on the tangent, turning up to `maxTurn`.
   */
  private swing(
    c: WispCursor,
    cx: number,
    cz: number,
    R0: number,
    Y: number,
    side: number,
    maxTurn: number,
  ): boolean {
    const sp = Config.wisps.spacing;
    let x = c.x;
    let y = c.y;
    let z = c.z;
    let h = c.heading;
    let turned = 0;
    for (let i = 0; i < 24 && turned < maxTurn; i++) {
      const dx = x - cx;
      const dz = z - cz;
      const d = Math.hypot(dx, dz);
      const tang = Math.atan2(dx, dz) + (side * Math.PI) / 2;
      const want = tang + clamp((d - R0) / 50, -0.9, 0.9) * side;
      const turn = clamp(angleDelta(h, want), -0.24, 0.24);
      h += turn;
      if (d < R0 * 1.8) turned += Math.abs(turn);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y += clamp(this.floor(x, z, Y) - y, -4, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
    return turned > 0.6;
  }

  /**
   * A low run over the water along `heading`, offset `amp` m to one side midway (a gentle bow,
   * to pass a grove's trees on the open side). False if it starts over the land.
   */
  private skim(c: WispCursor, heading: number, n: number, amp: number, alt: number): boolean {
    const L = this.L;
    const sp = Config.wisps.spacing;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    if (L.water(c.x + fx * sp * 2, c.z + fz * sp * 2) > -2) return false;
    let x = c.x;
    let y = c.y;
    let z = c.z;
    for (let i = 0; i < n; i++) {
      x += fx * sp;
      z += fz * sp;
      const lat = amp * Math.sin((i / n) * Math.PI);
      const wx = x + fz * lat;
      const wz = z - fx * lat;
      const want = this.floor(wx, wz, alt + Math.sin(i * 0.7) * 1.2);
      y += clamp(want - y, -3.5, Config.wisps.maxRise);
      this.pts.push(wx, y, wz);
    }
    return true;
  }

  /** Up into a climb over the canopy, and a long dive back down toward the water. */
  private dive(c: WispCursor, heading: number): void {
    const sp = Config.wisps.spacing;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    let x = c.x;
    let y = c.y;
    let z = c.z;
    const top = Math.max(c.y + 20, 42);
    for (let i = 0; i < 15; i++) {
      x += fx * sp;
      z += fz * sp;
      const want = i < 5 ? top : i < 7 ? top - 2 : this.floor(x, z, LOW + 2);
      y += clamp(want - y, -4.2, Config.wisps.maxRise);
      y = Math.max(y, this.floor(x, z, LOW));
      this.pts.push(x, y, z);
    }
  }

  /**
   * A glide at `alt` over whatever is under it, rising only to clear it, toward `heading` or
   * the point (tx, tz).
   */
  private glide(c: WispCursor, heading: number, alt: number, tx = NaN, tz = NaN): void {
    const sp = Config.wisps.spacing;
    let x = c.x;
    let y = c.y;
    let z = c.z;
    let px = x;
    let pz = z;
    // Curve round onto the heading rather than snap to it: after a re-anchor the beacon can
    // lie behind the bird, and a hairpin is a ribbon it loses.
    let h = c.heading;
    for (let i = 0; i < 9; i++) {
      // With a target (the beacon), home in on it: a fixed heading curved onto would pass it by.
      const aim = tx === tx ? Math.atan2(tx - x, tz - z) : heading;
      h += clamp(angleDelta(h, aim), -TURN_STEP, TURN_STEP);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      const want = this.floor(x, z, alt);
      y += clamp(want - y, -4, Config.wisps.maxRise);
      // Clear what stands here, half a step back and up to a step ahead: the ribbon runs
      // straight between wisps, and rising (or falling) only at the crown's own wisp would cut
      // through its edge.
      const ax = x + Math.sin(h) * sp;
      const az = z + Math.cos(h) * sp;
      const L = this.L;
      y = Math.max(
        y,
        L.skyline(x, z, MARGIN) + LIFT,
        L.skyline((x + px) / 2, (z + pz) / 2, MARGIN) + LIFT,
        L.skyline((x + ax) / 2, (z + az) / 2, MARGIN) + LIFT,
        L.skyline(ax, az, MARGIN) + LIFT,
      );
      this.pts.push(x, y, z);
      px = x;
      pz = z;
    }
  }

  /** Whether the whole planned polyline keeps clear of the canopy, crowns and roofs. */
  private pathClear(c: WispCursor): boolean {
    const P = this.pts;
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    const n = Math.min(P.length, this.free * 3);
    for (let k = 0; k < n; k += 3) {
      const d = Math.hypot(P[k] - px, P[k + 2] - pz);
      const steps = Math.max(1, Math.ceil(d / 6));
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        const x = px + (P[k] - px) * f;
        const z = pz + (P[k + 2] - pz) * f;
        const y = py + (P[k + 1] - py) * f;
        if (y < this.L.skyline(x, z, MARGIN) + LIFT - 0.5) return false;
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
