import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp } from '../../core/math';
import type { GoalLean } from '../goal';
import { GoalLean as Lean } from '../goal';
import type { WispCursor, WispPlanner } from '../Wisps';
import type { Flowers } from './Flowers';
import type { Flower, PaperLayout, Village } from './PaperLayout';

type Spawn = (x: number, y: number, z: number) => void;

/** How high (m) a path keeps over the soft ground under it. */
const LIFT = 4.5;
/** Headings to try, relative to the trend (radians). */
const TURNS = [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.2, -1.2];
/** Most a run in to a flower turns per wisp (rad): a wide, easy curve. */
const CURVE = 0.17;

/**
 * The Unpainted Valley's wisps lead from flower to flower. A sleeping one ahead is flown to in
 * one long curve, over the crown of its bud as it opens, and on up through the burst's lift.
 * Between them: long glides down over the folds, swaying runs low over the meadows and rivers
 * (every one of them a brush stroke), and round a village's pinwheels. On a journey the ribbon
 * keeps to the way, but a sleeping flower near it is still worth the bend.
 */
export class PaperPlanner implements WispPlanner {
  private readonly pts: number[] = [];
  private free = 0;
  private trendX = 0;
  private trendZ = 1;
  private readonly expect = { x: NaN, z: NaN };
  private readonly near: Flower[] = [];
  private readonly visited = new Set<string>();
  /** The flower a ribbon cut short was on its way to. */
  private target: Flower | null = null;
  private lastVillage: Village | null = null;
  private lean: GoalLean = new Lean();

  constructor(
    private readonly L: PaperLayout,
    private readonly flowers: Flowers,
    /** Play was pressed: the World lays out a fresh sheet. */
    private readonly fresh: () => void = () => {},
  ) {}

  setGoal(lean: GoalLean): void {
    this.lean = lean;
  }

  newFlight(): void {
    this.visited.clear();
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
    }
    const goal = this.lean.heading(c.x, c.z);
    if (goal !== null) {
      this.trendX = Math.sin(goal);
      this.trendZ = Math.cos(goal);
    }
    const base = Math.atan2(this.trendX, this.trendZ);
    const end = this.lean.endDist(c.x, c.z);
    // The run in to the journey's flower wins over any other on the way.
    if (
      goal === null &&
      !this.target &&
      rand() < 0.4 &&
      this.villageAhead(c, base) &&
      this.commit(c, spawn)
    )
      return true;
    if (goal === null || end > 420) {
      const f = this.target ?? this.flowerAhead(c, base, goal !== null, rand);
      this.target = null;
      if (f && this.toFlower(c, f)) {
        // The pool may run out before the ribbon gets there: then the next one goes on to it.
        const whole = this.pts.length <= this.free * 3;
        if (this.commit(c, spawn)) {
          if (whole) this.visited.add(f.id);
          else this.target = f;
          return true;
        }
      }
    }
    if (goal !== null && end < Config.wisps.goalLineUp) {
      for (const turn of [0, 0.2, -0.2, 0.45, -0.45]) {
        this.pts.length = 0;
        this.glide(c, goal + turn, 9, 10);
        if (this.commit(c, spawn)) return true;
      }
    }
    // Now and then the generic patterns (they bring the updrafts).
    if (rand() < 0.1) return false;
    if (goal === null && this.villageAhead(c, base) && this.commit(c, spawn)) return true;
    const way = goal !== null ? 0.5 : 0.9;
    // From on high (a burst's toss), a long glide down over the colours.
    const high = c.y - this.L.flightGround(c.x, c.z) > 40;
    if (!high) {
      const amp = (10 + rand() * 18) * (goal !== null ? 0.4 : 1);
      const phase = rand() < 0.5 ? 0 : Math.PI;
      const alt = 6 + rand() * 7;
      for (const turn of TURNS) {
        this.pts.length = 0;
        this.sway(c, base + turn * way, 11, amp, phase, alt);
        if (this.commit(c, spawn)) return true;
      }
    }
    for (const turn of TURNS) {
      this.pts.length = 0;
      this.glide(c, base + turn * way, 10, 12);
      if (this.commit(c, spawn)) return true;
    }
    return false;
  }

  /** The nearest flower still asleep that the ribbon can bend to. */
  private flowerAhead(
    c: WispCursor,
    base: number,
    onWay: boolean,
    rand: () => number,
  ): Flower | null {
    this.near.length = 0;
    const R = onWay ? 560 : 900;
    this.L.flowersNear(c.x, c.z, R, this.near);
    let best: Flower | null = null;
    let bs = Infinity;
    for (const f of this.near) {
      if (this.visited.has(f.id) || !this.flowers.asleep(f)) continue;
      const d = Math.hypot(f.x - c.x, f.z - c.z);
      const off = Math.abs(angleDelta(base, Math.atan2(f.x - c.x, f.z - c.z)));
      if (d < 130 || off > (onWay ? 0.42 : d < 300 ? 0.6 : 1.15)) continue;
      // Not always the nearest, so the ribbon wanders over the country.
      const score = d + off * 200 + (onWay ? 0 : rand() * 260);
      if (score < bs) {
        bs = score;
        best = f;
      }
    }
    return best;
  }

  /** The height a path wants at x,z: `alt` over the soft ground. */
  private floor(x: number, z: number, alt: number): number {
    return Math.max(this.L.flightGround(x, z), Config.world.waterLevel) + alt;
  }

  /** Curve to a flower, pass over its heart, and rise on the burst. */
  private toFlower(c: WispCursor, f: Flower): boolean {
    this.pts.length = 0;
    const sp = Config.wisps.spacing;
    const top = f.heart + 13;
    let x = c.x;
    let y = c.y;
    let z = c.z;
    let h = c.heading;
    let after = -1;
    for (let i = 0; i < 70; i++) {
      const d = Math.hypot(f.x - x, f.z - z);
      if (after < 0) {
        const off = angleDelta(h, Math.atan2(f.x - x, f.z - z));
        // Over it, or already abeam of it: on past, never round for another try.
        if (d < sp * 1.2 || (d < 120 && Math.abs(off) > 1.1)) after = 0;
        // Swaying a little while there is room, it paints a brushstroke, not a line.
        else h += clamp(off + (d > 190 ? 0.3 * Math.sin(i * 0.45) : 0), -CURVE, CURVE);
      } else if (++after > 5) return true;
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      let want: number;
      if (after >= 0)
        want = top + after * 5.5; // the toss carries the bird up
      else {
        // Low over the meadow until the climb to its crown has to begin.
        const climb = top - Math.max(0, d - 40) * 0.2;
        want = Math.max(Math.min(top, climb), this.floor(x, z, 9));
      }
      y += clamp(want - y, -4, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
    return false;
  }

  /** A run low over the land, swaying `amp` m either side in one slow S. */
  private sway(
    c: WispCursor,
    heading: number,
    n: number,
    amp: number,
    phase: number,
    alt: number,
  ): void {
    const sp = Config.wisps.spacing;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    let y = c.y;
    for (let i = 1; i <= n; i++) {
      const lat = amp * Math.sin((i / n) * Math.PI * 2 + phase) * Math.min(1, i / 3);
      const x = c.x + fx * sp * i + fz * lat;
      const z = c.z + fz * sp * i - fx * lat;
      y = this.ease(x, z, fx, fz, y, alt);
      this.pts.push(x, y, z);
    }
  }

  private glide(c: WispCursor, heading: number, n: number, alt: number): void {
    const sp = Config.wisps.spacing;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    let y = c.y;
    for (let i = 1; i <= n; i++) {
      const x = c.x + fx * sp * i;
      const z = c.z + fz * sp * i;
      y = this.ease(x, z, fx, fz, y, alt);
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

  /** A village ahead: round it, over its outer roofs, about half a turn past the pinwheels. */
  private villageAhead(c: WispCursor, base: number): boolean {
    const v = this.L.villageNear(c.x + Math.sin(base) * 210, c.z + Math.cos(base) * 210, 150);
    if (!v || v === this.lastVillage) return false;
    const to = Math.atan2(v.x - c.x, v.z - c.z);
    if (Math.abs(angleDelta(base, to)) > 0.7) return false;
    this.pts.length = 0;
    const side = angleDelta(base, to) > 0 ? -1 : 1;
    const sp = Config.wisps.spacing;
    const R0 = v.r + 14;
    let x = c.x;
    let y = c.y;
    let z = c.z;
    let h = c.heading;
    let turned = 0;
    for (let i = 0; i < 28 && turned < 2.5; i++) {
      const dx = x - v.x;
      const dz = z - v.z;
      const d = Math.hypot(dx, dz);
      const want =
        Math.atan2(dx, dz) + (side * Math.PI) / 2 + clamp((d - R0) / 60, -0.9, 0.9) * side;
      const turn = clamp(angleDelta(h, want), -0.2, 0.2);
      h += turn;
      if (d < R0 * 1.5) turned += Math.abs(turn);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y = this.ease(x, z, Math.sin(h), Math.cos(h), y, 11);
      this.pts.push(x, y, z);
    }
    if (turned < 1) return false;
    this.lastVillage = v;
    return true;
  }

  /** Whether the whole planned path keeps over the soft ground. */
  private pathClear(c: WispCursor): boolean {
    const P = this.pts;
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    const n = Math.min(P.length, this.free * 3);
    for (let k = 0; k < n; k += 3) {
      for (let s = 1; s <= 2; s++) {
        const f = s / 2;
        const x = lerp(px, P[k], f);
        const z = lerp(pz, P[k + 2], f);
        if (lerp(py, P[k + 1], f) < this.floor(x, z, LIFT)) return false;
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
    const tx = this.trendX * 0.7 + (mx / ml) * 0.3;
    const tz = this.trendZ * 0.7 + (mz / ml) * 0.3;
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
