import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp } from '../../core/math';
import { GoalLean } from '../goal';
import type { WispCursor, WispPlanner } from '../Wisps';
import { CAT, type QuiltLayout, type Spool, VILLAGE_R, type Village } from './QuiltLayout';
import type { Winder } from './Winder';

type Spawn = (x: number, y: number, z: number) => void;

/** How high (m) a path keeps over the soft ground under it. */
const LIFT = 4.5;
/** Headings to try, relative to the trend (rad), the way the year runs first. */
const TURNS = [-0.15, 0.1, -0.45, 0.4, -0.8, 0.75, -1.15, 1.1, -1.6, 1.6];
/** m from a bare spool's axis the other ribbons keep, so its thread only catches on purpose. */
const CLEAR = 96;
/** Spools it has just been round, and doesn't lead back to for a while. */
const KEEP = 4;

/**
 * The Patchwork Year's wisps show what turning does. Their long curves swing well to either
 * side, so the year breathes forward and back along every ribbon; and wherever a spool still
 * stands bare ahead they lead onto its circle, once round it to the right (one whole year), and
 * up over the new tree with the toss. They never go round one to the left, nor round the cat:
 * those are for the curious.
 */
export class QuiltPlanner implements WispPlanner {
  readonly loops = true;
  private readonly pts: number[] = [];
  /** rad turned round the spool at each planned wisp (a lap the pool cut short goes on). */
  private readonly rounds: number[] = [];
  private free = 0;
  private trendX = 0;
  private trendZ = 1;
  private readonly expect = { x: NaN, z: NaN };
  private readonly near: Spool[] = [];
  private readonly been: Spool[] = [];
  /** The spool the ribbon is on its way to, or round. */
  private target: Spool | null = null;
  private round = 0;
  private lastVillage: Village | null = null;
  private lean: GoalLean = new GoalLean();

  constructor(
    private readonly L: QuiltLayout,
    private readonly winder: Winder,
    /** Play was pressed: the World unwinds every spool. */
    private readonly fresh: () => void = () => {},
  ) {}

  setGoal(lean: GoalLean): void {
    this.lean = lean;
  }

  newFlight(): void {
    this.been.length = 0;
    this.target = null;
    this.lastVillage = null;
    this.fresh();
  }

  pattern(c: WispCursor, rand: () => number, spawn: Spawn, free: number): boolean {
    this.free = free;
    if (Math.abs(c.x - this.expect.x) + Math.abs(c.z - this.expect.z) > 1) {
      this.trendX = Math.sin(c.heading);
      this.trendZ = Math.cos(c.heading);
      this.target = null;
      // The bird may have let go of it half wound.
      this.been.length = 0;
    }
    const goal = this.lean.heading(c.x, c.z);
    if (goal !== null) {
      this.trendX = Math.sin(goal);
      this.trendZ = Math.cos(goal);
    }
    const base = Math.atan2(this.trendX, this.trendZ);
    const f = this.target ?? this.spoolAhead(c, base, goal !== null, rand);
    if (f) {
      if (this.target !== f) this.round = 0;
      this.target = null;
      if (this.toSpool(c, f, base) && this.commit(c, spawn, f)) return true;
      this.been.push(f);
      if (this.been.length > KEEP) this.been.shift();
    }
    // Now and then the generic patterns (they bring the updrafts).
    if (rand() < 0.08) return false;
    if (goal === null && rand() < 0.6 && this.villageAhead(c, base) && this.commit(c, spawn))
      return true;
    const way = goal !== null ? 0.5 : 1;
    const high = c.y - this.L.flightGround(c.x, c.z) > 45;
    const swing = (0.55 + rand() * 0.55) * (goal !== null ? 0.5 : 1) * (rand() < 0.7 ? -1 : 1);
    const alt = high ? 12 : 7 + rand() * 9;
    for (const turn of TURNS) {
      for (const k of [1, -1, 0]) {
        this.pts.length = 0;
        this.curve(c, base + turn * way, 15, swing * k, alt);
        if (this.commit(c, spawn)) return true;
      }
    }
    return false;
  }

  /** A bare spool the ribbon can bend to. */
  private spoolAhead(
    c: WispCursor,
    base: number,
    onWay: boolean,
    rand: () => number,
  ): Spool | null {
    this.near.length = 0;
    this.L.spoolsNear(c.x, c.z, onWay ? 480 : 820, this.near);
    let best: Spool | null = null;
    let bs = Infinity;
    for (const f of this.near) {
      if (!this.winder.bare(f) || this.been.includes(f)) continue;
      // On a journey only the one it leads to.
      if (onWay && this.lean.endDist(f.x, f.z) > 90) continue;
      const d = Math.hypot(f.x - c.x, f.z - c.z);
      const off = Math.abs(angleDelta(base, Math.atan2(f.x - c.x, f.z - c.z)));
      if (d < 110 || off > (d < 260 ? 0.7 : 1.3)) continue;
      const score = d + off * 160 + rand() * 120;
      if (score < bs) {
        bs = score;
        best = f;
      }
    }
    return best;
  }

  /** The height a path wants at x,z: `alt` over the soft ground. */
  private floor(x: number, z: number, alt: number): number {
    return Math.max(this.winder.ground(x, z), Config.world.waterLevel) + alt;
  }

  /**
   * Onto the circle round a spool with it on the right, once round, and off along the trend,
   * rising on the toss. Cut short by the pool, `round` remembers how far round it had come.
   */
  private toSpool(c: WispCursor, f: Spool, base: number): boolean {
    this.pts.length = 0;
    this.rounds.length = 0;
    const K = Config.quilt;
    const sp = Config.wisps.spacing;
    let { x, y, z } = c;
    let h = c.heading;
    let round = this.round;
    let b = Math.atan2(x - f.x, z - f.z);
    let after = -1;
    for (let i = 0; i < 90; i++) {
      // The year wound, it curls on up and out round the tree that has just come of it.
      const up = clamp((round - Math.PI * 2 + 0.1) / 1.5, 0, 1);
      const R = lerp(K.ring, K.ring + 20, up);
      const dx = x - f.x;
      const dz = z - f.z;
      const d = Math.hypot(dx, dz);
      const to = Math.atan2(-dx, -dz);
      if (after < 0) {
        // Along the line that grazes the circle, then round it.
        const want =
          round === 0 && d > R * 1.25
            ? to + Math.asin(R / d)
            : to + Math.PI / 2 - clamp((d - R) / 40, -0.8, 0.8);
        h += clamp(angleDelta(h, want), -0.36, 0.36);
        // (The thread catches well before the circle, so a year is up a little before a lap is.)
        const off = Math.abs(angleDelta(h, base));
        if (round > Math.PI * 2 + 1.7 && (off < 0.6 || round > Math.PI * 2 + 2.6)) after = 0;
      } else if (++after > 3) return true;
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      const n = Math.atan2(x - f.x, z - f.z);
      if (d < R * 1.45 && after < 0) round += Math.max(0, angleDelta(n, b));
      b = n;
      let want: number;
      if (up > 0) want = f.y + K.ringHigh + up * 24;
      else if (round > 0) want = lerp(f.y + 19, f.y + K.ringHigh - 5, round / (Math.PI * 2));
      else {
        const e = d - R;
        want = Math.max(f.y + 19 - Math.max(0, e - 30) * 0.2, this.floor(x, z, 8));
      }
      if (after < 0) want = Math.max(want, this.floor(x, z, 6));
      y += clamp(want - y, -4, up > 0 ? 6 : Config.wisps.maxRise);
      this.pts.push(x, y, z);
      this.rounds.push(round);
    }
    return false;
  }

  /** A long curve: `swing` rad to one side and back through to the other. */
  private curve(c: WispCursor, heading: number, n: number, swing: number, alt: number): void {
    const sp = Config.wisps.spacing;
    let { x, y, z } = c;
    let h = c.heading;
    for (let i = 1; i <= n; i++) {
      const want = heading + swing * Math.sin((i / n) * Math.PI * 2);
      h += clamp(angleDelta(h, want), -0.2, 0.2);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y = this.ease(x, z, Math.sin(h), Math.cos(h), y, alt);
      this.pts.push(x, y, z);
    }
  }

  /** The next height: toward `alt` over the ground, already rising for a hill further on. */
  private ease(x: number, z: number, fx: number, fz: number, y: number, alt: number): number {
    let want = this.floor(x, z, alt);
    for (const a of [30, 60, 100]) {
      const g = this.floor(x + fx * a, z + fz * a, alt);
      want = Math.max(want, g - a * 0.3);
    }
    return y + clamp(want - y, -3.4, Config.wisps.maxRise);
  }

  /** A village ahead: a wide half turn round it to the right, over its outer roofs. */
  private villageAhead(c: WispCursor, base: number): boolean {
    const v = this.L.villageNear(c.x + Math.sin(base) * 210, c.z + Math.cos(base) * 210, 150);
    if (!v || v === this.lastVillage) return false;
    if (Math.abs(angleDelta(base, Math.atan2(v.x - c.x, v.z - c.z))) > 0.7) return false;
    this.pts.length = 0;
    const sp = Config.wisps.spacing;
    const R = VILLAGE_R + 12;
    let { x, y, z } = c;
    let h = c.heading;
    let turned = 0;
    for (let i = 0; i < 28 && turned < 2.6; i++) {
      const d = Math.hypot(x - v.x, z - v.z);
      const to = Math.atan2(v.x - x, v.z - z);
      const want =
        d > R * 1.25 ? to + Math.asin(R / d) : to + Math.PI / 2 - clamp((d - R) / 50, -0.8, 0.8);
      const turn = clamp(angleDelta(h, want), -0.24, 0.24);
      h += turn;
      if (d < R * 1.4) turned += Math.abs(turn);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y = this.ease(x, z, Math.sin(h), Math.cos(h), y, 10);
      this.pts.push(x, y, z);
    }
    if (turned < 1) return false;
    this.lastVillage = v;
    return true;
  }

  /** Whether the planned path keeps over the soft ground, and off every spool but `to`. */
  private pathClear(c: WispCursor, to: Spool | null): boolean {
    const P = this.pts;
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    for (let k = 0; k < P.length; k += 3) {
      for (let s = 1; s <= 2; s++) {
        const u = s / 2;
        const x = lerp(px, P[k], u);
        const z = lerp(pz, P[k + 2], u);
        if (lerp(py, P[k + 1], u) < this.floor(x, z, LIFT)) return false;
      }
      px = P[k];
      py = P[k + 1];
      pz = P[k + 2];
      const f = this.L.spoolNear(px, pz, CLEAR);
      if (f && f !== to && !this.been.includes(f) && this.winder.bare(f)) return false;
      // Over the cat once in a while, never low over its ears.
      if (Math.hypot(px - CAT.x, pz - CAT.z) < CAT.r + 8 && py < CAT.top + 30) return false;
    }
    return true;
  }

  /** Spawn the planned wisps if the whole path is clear and move the cursor to its end. */
  private commit(c: WispCursor, spawn: Spawn, to: Spool | null = null): boolean {
    const P = this.pts;
    const cut = P.length > this.free * 3;
    if (cut) P.length = this.free * 3;
    if (P.length < 6 || !this.pathClear(c, to)) return false;
    if (to) {
      if (cut) {
        this.target = to;
        this.round = this.rounds[P.length / 3 - 1];
      } else {
        this.been.push(to);
        if (this.been.length > KEEP) this.been.shift();
      }
    }
    for (let k = 0; k < P.length; k += 3) spawn(P[k], P[k + 1], P[k + 2]);
    const n = P.length - 3;
    c.heading = Math.atan2(P[n] - P[n - 3], P[n + 2] - P[n - 1]);
    if (!to) {
      const mx = P[n] - c.x;
      const mz = P[n + 2] - c.z;
      const ml = Math.hypot(mx, mz) || 1;
      const tx = this.trendX * 0.75 + (mx / ml) * 0.25;
      const tz = this.trendZ * 0.75 + (mz / ml) * 0.25;
      const tl = Math.hypot(tx, tz) || 1;
      this.trendX = tx / tl;
      this.trendZ = tz / tl;
    }
    this.expect.x = P[n];
    this.expect.z = P[n + 2];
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
