import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp } from '../../core/math';
import { GoalLean } from '../goal';
import type { WispCursor, WispPlanner } from '../Wisps';
import { ARCH_THREAD, type Berg, type GlacierLayout, type IceArch } from './GlacierLayout';

type Spawn = (x: number, y: number, z: number) => void;

/** How far a planned path keeps from ice, rock and water (the bird cuts the inside of bends). */
const MARGIN = 9;
/** m along a rift either side of an arch within which a ribbon lines up to thread it. */
const ARCH_REACH = 75;
/** Glide headings to try, relative to the trend heading (radians). */
const GLIDE_TURNS = [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3];
/**
 * Ways to turn the ribbon round in a rift, tried in order: [which way (1: the shorter turn, -1:
 * the longer), wisps easing out to the far side first (-1: up over the ice instead)].
 */
const WHEELS: readonly (readonly [number, number])[] = [
  [1, 2],
  [1, 0],
  [-1, 0],
  [-1, 2],
  [1, -1],
];
/** Last resort: wheel round. */
const WIDE_TURNS = [1.9, -1.9, 2.5, -2.5, Math.PI];

/**
 * The Glacier Shelf's wisp patterns. The rifts are the spine: low ribbons down the channels
 * between the ice cliffs, swinging from side to side over the dark water and lining up to
 * thread every arch (the Blue Gate first). Out at sea a ribbon runs along the calving front
 * or swings round an iceberg's flank; over the shelf it glides on, rising over a nunatak. Every
 * pattern is planned whole and checked clear before anything spawns, and a slowly updated
 * trend heading keeps the ribbon from doubling back (as in Aurora Fjords).
 */
export class GlacierPlanner implements WispPlanner {
  private introDone = false;
  private readonly pts: number[] = [];
  private free = 0;
  private readonly c2 = { x: 0, z: 0 };
  private readonly fr = { u: 0, v: 0 };
  private readonly sea = { x: 0, z: 0 };
  private readonly bergs: Berg[] = [];
  private trendX = 0;
  private trendZ = 0;
  private trendReset = false;
  private readonly at = { x: 0, y: 0, z: 0 };
  private readonly expect = { x: NaN, z: NaN };
  /** The way to the current destination (down the rift to it), if a journey is on. */
  private lean = new GoalLean();

  constructor(private readonly L: GlacierLayout) {}

  /**
   * The way the ribbon runs near (x, z), or `yaw` if no ribbon of ours is in reach: a journey
   * down a winding rift is chosen the way the bird is being led, not the way it happens to
   * face as it swings across the water (a way chosen backward would need the ribbon to turn
   * round in a channel too narrow for it).
   */
  trend(x: number, z: number, yaw: number): number {
    if (!(Math.hypot(this.expect.x - x, this.expect.z - z) < 700)) return yaw;
    return Math.atan2(this.trendX, this.trendZ);
  }

  setGoal(lean: GoalLean): void {
    this.lean = lean;
  }

  pattern(c: WispCursor, rand: () => number, spawn: Spawn, free: number): boolean {
    const L = this.L;
    this.free = free;
    // A cursor not where the last pattern left it: the ribbon was re-anchored ahead of the bird.
    this.trendReset = Math.abs(c.x - this.expect.x) + Math.abs(c.z - this.expect.z) > 1;
    if (this.trendReset) {
      this.trendX = Math.sin(c.heading);
      this.trendZ = Math.cos(c.heading);
    }
    // On a journey the trend is the way to the destination: down the rift to it.
    const goal = this.lean.heading(c.x, c.z);
    if (goal !== null) {
      this.trendX = Math.sin(goal);
      this.trendZ = Math.cos(goal);
    }
    const base = Math.atan2(this.trendX, this.trendZ);
    if (!this.introDone) {
      // The opening ribbon runs down the rift from the spawn and through the Blue Gate.
      this.introDone = true;
      this.pts.length = 0;
      this.rift(c, c.heading, 16, 30, 0);
      if (this.commit(c, spawn)) return true;
    }
    const bank = L.bank(c.x, c.z);
    const inRift = L.rb < 0 && L.sb > 0;
    const atSea = L.sb < 0;
    // Now and then let the generic patterns run (they bring the updrafts), but only far out
    // on the shelf: they know nothing of cliffs. Not on a journey: they know nothing of the way.
    const generic = rand() < 0.15;
    if (generic && goal === null && bank > 170) return false;
    const along = L.heading(c.x, c.z, base);
    // On the way: down the rift the way the route goes, coming down to the water on the last
    // stretch from any height so it threads an arch.
    if (goal !== null && this.lean.onRoute && (inRift || atSea)) {
      const h = L.heading(c.x, c.z, this.lean.routeDir);
      // The way lies back behind the ribbon (the journey was chosen as the bird swung across
      // the rift): wheel round to it, low over the water where the rift is wide enough, else
      // up over the lip and round above the ice. Laid straight back from here, the ribbon
      // would run at the bird, fall behind it and restart ahead of it, over and over.
      if (Math.abs(angleDelta(c.heading, this.lean.routeDir)) > 1.9) {
        for (const [turn, ease] of WHEELS) {
          this.pts.length = 0;
          this.wheel(c, this.lean.routeDir, turn, ease);
          if (this.commit(c, spawn)) return true;
        }
      }
      // Along the way itself: the route is the rifts' centre lines (and the open water between
      // them), so the ribbon follows every bend and crossing, threading the arches.
      const alt = this.lean.approaching ? 16 : 12 + rand() * 8;
      this.pts.length = 0;
      this.way(c, alt, 10 + Math.floor(rand() * 5));
      if (this.commit(c, spawn)) return true;
      if (inRift) {
        this.pts.length = 0;
        this.rift(c, h, alt, 10, 0);
        if (this.commit(c, spawn)) return true;
      }
    }
    // On a journey but off the way (the rift bent off from it, or the ribbon was laid
    // elsewhere): climb on up this rift until clear of its cliffs and wheel round over the
    // ice toward the way; the next pattern drops into its rift. Glides alone cannot leave a
    // rift: they would meet its wall before they had climbed over it.
    if (goal !== null && !this.lean.onRoute && inRift && Math.abs(angleDelta(along, base)) > 0.6) {
      this.pts.length = 0;
      this.wheel(c, base, 0, -1);
      if (this.commit(c, spawn)) return true;
    }
    if (inRift && c.y < 60 && Math.abs(angleDelta(base, along)) < 1.2) {
      this.pts.length = 0;
      this.rift(c, along, 11 + rand() * 11, 10 + Math.floor(rand() * 5), (rand() - 0.5) * 0.9);
      if (this.commit(c, spawn)) return true;
    }
    // On the shelf beside a rift (the ribbon re-anchored ahead of a bird whose rift bent away,
    // or a glide ran out over the ice): turn back down into it, over the lip and down to the
    // water, rather than glide on high over the ice beside it. On a journey always (the way
    // is down the rift); otherwise mostly, leaving the odd glide over the crevasse fields.
    const reanchored = this.trendReset;
    const inReach = goal !== null && this.wayPoint(c.x, c.z, 2, 450, this.sea);
    if (!inRift && !atSea && L.rb < 220 && (goal === null ? reanchored || rand() < 0.6 : inReach)) {
      this.pts.length = 0;
      if (this.dropIn(c, base, 12 + rand() * 8, rand, goal !== null)) {
        if (this.commit(c, spawn)) return true;
      }
    }
    if (atSea && goal === null) {
      // Round an iceberg ahead, or along the calving front, low over the water.
      const b = this.bergAhead(c.x, c.z, base);
      if (b && rand() < 0.7) {
        this.pts.length = 0;
        this.swing(c, b, rand);
        if (this.commit(c, spawn)) return true;
      }
      if (L.sb > -140) {
        const fh = L.frontHeading(c.x, c.z, base);
        if (Math.abs(angleDelta(base, fh)) < 1.3) {
          this.pts.length = 0;
          this.front(c, fh, 13 + rand() * 8, 10 + Math.floor(rand() * 5));
          if (this.commit(c, spawn)) return true;
        }
      }
    }
    // Off the way on a journey, glides look far ahead, holding their height across any rift
    // between here and the way's own rather than sinking into it.
    const look = goal !== null && !this.lean.onRoute ? 8 : 3;
    for (const turn of GLIDE_TURNS) {
      this.pts.length = 0;
      this.glide(c, base + turn, atSea ? 14 : 22, look);
      if (this.commit(c, spawn)) return true;
    }
    // Hemmed in (a tight bend, the head of a rift): follow the water either way, or turn wide,
    // rather than hand over to the generic patterns, which would climb straight up the cliff.
    if (inRift)
      for (const h of [along, along + Math.PI]) {
        this.pts.length = 0;
        this.rift(c, h, 15, 10, 0);
        if (this.commit(c, spawn)) return true;
      }
    for (const turn of WIDE_TURNS) {
      this.pts.length = 0;
      this.glide(c, base + turn, 22);
      if (this.commit(c, spawn)) return true;
    }
    return false;
  }

  /**
   * From the shelf beside a rift, back down into it: turn toward the nearest point of its
   * centre line (on a journey, a point a little along the way), holding `MARGIN` and more over the ice (and any cliff a few wisps ahead) until
   * past the lip, then on down the rift the way nearer `base`, easing down to `alt` over the
   * water. False if the rift is out of reach of a gentle turn.
   */
  private dropIn(
    c: WispCursor,
    base: number,
    alt: number,
    rand: () => number,
    onWay: boolean,
  ): boolean {
    const L = this.L;
    const sp = Config.wisps.spacing;
    const C = this.c2;
    C.x = c.x;
    C.z = c.z;
    // On a journey, into the way's own rift a little along it (another may be nearer).
    if (!(onWay && this.wayPoint(c.x, c.z, 2, 450, C)))
      for (let k = 0; k < 8; k++) L.toCentre(C.x, C.z, C);
    const tx = C.x;
    const tz = C.z;
    let x = c.x;
    let y = c.y;
    let z = c.z;
    let h = c.heading;
    for (let i = 0; i < 14; i++) {
      const d = Math.hypot(tx - x, tz - z);
      if (d < sp * 1.2) break;
      // Turn toward the centre point at most ~30 degrees a wisp: a bank, never a hairpin.
      h += clamp(angleDelta(h, Math.atan2(tx - x, tz - z)), -0.5, 0.5);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      let g = Math.max(L.ground(x, z), Config.world.waterLevel);
      for (let k = 1; k <= 2; k++)
        g = Math.max(g, L.height(x + Math.sin(h) * sp * k, z + Math.cos(h) * sp * k));
      y += clamp(Math.max(g + MARGIN + 5, alt) - y, -4.5, Config.wisps.maxRise);
      this.pts.push(x, y, z);
      if (i === 13) return false;
    }
    if (L.rift(x, z) > 0) return false;
    const at = this.at;
    at.x = x;
    at.y = y;
    at.z = z;
    this.rift(at, L.heading(x, z, base), alt, 8 + Math.floor(rand() * 4), 0);
    return true;
  }

  /**
   * Turn the ribbon round to `toward`, the shorter way (`turn` 1) or the longer (-1). Low
   * (`ease` >= 0): ease out to the far side over `ease` wisps, then round at ~30 m radius over
   * the water (pathClear rejects it where the rift is too narrow). High (`ease` -1): on up the
   * rift, round its bends, climbing until clear of the ice either side, then round above the
   * shelf (the next pattern drops back in).
   */
  private wheel(c: WispCursor, toward: number, turn: number, ease: number): void {
    const L = this.L;
    const sp = Config.wisps.spacing;
    const high = ease < 0;
    const dir = (angleDelta(c.heading, toward) >= 0 ? 1 : -1) * turn;
    let x = c.x;
    let y = c.y;
    let z = c.z;
    let h = c.heading;
    for (let i = 0; i < 26; i++) {
      const left = angleDelta(h, toward);
      if (Math.abs(left) < 0.25) break;
      let g = Math.max(L.ground(x, z), Config.world.waterLevel);
      if (high) {
        // Clear of the ice ahead and on the side the turn swings out over.
        for (let k = 1; k <= 3; k++) {
          const a = h + dir * 0.5 * k;
          g = Math.max(g, L.height(x + Math.sin(a) * sp * k, z + Math.cos(a) * sp * k));
        }
      }
      const want = high ? g + MARGIN + 8 : 14;
      const turning = high ? y > want - 4 : i >= ease;
      // The longer way round keeps turning past `toward`'s opposite before it closes on it.
      if (turning) h += dir * (dir * left > 0 ? Math.min(Math.abs(left), 0.5) : 0.5);
      else if (!high) h -= dir * 0.25;
      else if (L.rift(x, z) < 0) h = L.heading(x, z, h); // climbing: round the rift's bends
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      if (high && !turning && L.rift(x, z) < 0) {
        // Keep to the middle of the water while climbing out.
        L.toCentre(x, z, this.c2);
        x += clamp(this.c2.x - x, -7, 7) * 0.4;
        z += clamp(this.c2.z - z, -7, 7) * 0.4;
      }
      y += clamp(want - y, -4.5, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
  }

  /**
   * Along the journey's route from the cursor at `alt` over the water: aim at the route's
   * next point, turning at most ~25 degrees a wisp, and pass on to the one after once close.
   * Near an arch the height comes to the opening's, so the ribbon threads it.
   */
  private way(c: WispCursor, alt: number, n: number): void {
    const R = this.lean.route;
    if (!R) return;
    const sp = Config.wisps.spacing;
    const last = R.length / 2 - 1;
    let j = 0;
    let bd = Infinity;
    for (let i = 0; i <= last; i++) {
      const d = (R[i * 2] - c.x) ** 2 + (R[i * 2 + 1] - c.z) ** 2;
      if (d < bd) {
        bd = d;
        j = i;
      }
    }
    let x = c.x;
    let y = c.y;
    let z = c.z;
    let h = c.heading;
    for (let i = 0; i < n; i++) {
      while (j < last && Math.hypot(R[j * 2] - x, R[j * 2 + 1] - z) < sp * 1.5) j++;
      h += clamp(angleDelta(h, Math.atan2(R[j * 2] - x, R[j * 2 + 1] - z)), -0.45, 0.45);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      const a = this.archNear(x, z);
      const want = a ? a.y0 + a.h * ARCH_THREAD : alt + 3 * Math.sin(i * 0.7);
      y += clamp(want - y, -4.5, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
  }

  /**
   * The journey's route point `ahead` points past its nearest to (x, z), into `out`, if that
   * nearest one is within `reach` m. False with no journey or none in reach.
   */
  private wayPoint(
    x: number,
    z: number,
    ahead: number,
    reach: number,
    out: { x: number; z: number },
  ): boolean {
    const R = this.lean.route;
    if (!R) return false;
    const last = R.length / 2 - 1;
    let bi = 0;
    let bd = Infinity;
    for (let i = 0; i <= last; i++) {
      const d = (R[i * 2] - x) ** 2 + (R[i * 2 + 1] - z) ** 2;
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }
    if (bd > reach * reach) return false;
    const k = Math.min(bi + ahead, last);
    out.x = R[k * 2];
    out.z = R[k * 2 + 1];
    return true;
  }

  /** The arch over the rift at (x, z) within ARCH_REACH along it, if any. */
  private archNear(x: number, z: number): IceArch | null {
    for (const a of this.L.nearArches(x, z)) {
      this.L.archFrame(a, x, z, this.fr);
      if (Math.abs(this.fr.v) < a.d / 2 + ARCH_REACH && Math.abs(this.fr.u) < a.r * 1.2) return a;
    }
    return null;
  }

  /**
   * Follow the rift's bends at `alt` over the water, easing there from the cursor's height,
   * swinging `sway` (fraction of the half width) to one side and back. Near an arch the line
   * pulls to the middle and to the height of the opening, so it threads it.
   */
  private rift(
    c: { x: number; y: number; z: number },
    heading: number,
    alt: number,
    n: number,
    sway: number,
  ): void {
    const L = this.L;
    const sp = Config.wisps.spacing;
    let x = c.x;
    let y = c.y;
    let z = c.z;
    for (let i = 0; i < n; i++) {
      heading = L.heading(x, z, heading);
      x += Math.sin(heading) * sp;
      z += Math.cos(heading) * sp;
      // Drift toward a line offset from the centre (a damped Newton step, never a jump).
      L.toCentre(x, z, this.c2);
      const rw = L.rw; // read before archNear, which may run more rift queries
      const a = this.archNear(x, z);
      const off = a ? 0 : sway * rw * Math.sin((i / n) * Math.PI);
      const tx = this.c2.x + Math.cos(heading) * off;
      const tz = this.c2.z - Math.sin(heading) * off;
      const pull = a ? 0.7 : 0.4;
      x += clamp(tx - x, -7, 7) * pull;
      z += clamp(tz - z, -7, 7) * pull;
      const want = a ? a.y0 + a.h * ARCH_THREAD : alt + 3 * Math.sin(i * 0.7);
      y += clamp(want - y, -4.5, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
  }

  /** Along the calving front, `alt` over the water some 40 m out from the cliff. */
  private front(c: WispCursor, heading: number, alt: number, n: number): void {
    const L = this.L;
    const sp = Config.wisps.spacing;
    let x = c.x;
    let y = c.y;
    let z = c.z;
    for (let i = 0; i < n; i++) {
      heading = L.frontHeading(x, z, heading);
      x += Math.sin(heading) * sp;
      z += Math.cos(heading) * sp;
      const sb = L.sea(x, z);
      L.seaward(x, z, this.sea);
      const d = clamp(sb + 40, -8, 8) * 0.45;
      x += this.sea.x * d;
      z += this.sea.z * d;
      y += clamp(alt + 2.5 * Math.sin(i * 0.6) - y, -4.5, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
  }

  /** The nearest iceberg ahead of (x, z) along `heading`, within reach of a swing. */
  private bergAhead(x: number, z: number, heading: number): Berg | null {
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    let best: Berg | null = null;
    let bd = Infinity;
    for (const b of this.L.bergsNear(x + fx * 140, z + fz * 140, 150, this.bergs)) {
      if (b.r < 9) continue;
      const dx = b.x - x;
      const dz = b.z - z;
      const along = dx * fx + dz * fz;
      const d = Math.hypot(dx, dz);
      if (along < b.r + 30 || d > 300) continue;
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }

  /**
   * Swing round an iceberg's flank, low over the water beside its cliffs: in to a circle
   * clear of it and round a third to half of it, the way the cursor already passes it.
   */
  private swing(c: WispCursor, b: Berg, rand: () => number): void {
    const sp = Config.wisps.spacing;
    const R = b.r + 24;
    const fx = Math.sin(c.heading);
    const fz = Math.cos(c.heading);
    const dx = b.x - c.x;
    const dz = b.z - c.z;
    // Pass on the side the cursor is already heading for (the cross product's sign).
    const dir = fx * dz - fz * dx > 0 ? -1 : 1;
    // Start where the cursor's line, pushed out to the circle, first meets it.
    let a = Math.atan2(c.x - b.x, c.z - b.z);
    const sweep = Math.PI * (0.55 + 0.35 * rand());
    const n = Math.max(6, Math.ceil((sweep * R) / sp));
    const alt = clamp(Math.min(b.h * 0.6, 16), 9, 16);
    let y = c.y;
    let r = Math.hypot(dx, dz);
    // Lead in: close on the circle over a few wisps, then round it.
    const lead = 4;
    for (let i = 0; i < lead + n; i++) {
      if (i < lead) {
        r = lerp(r, R, 0.45);
        a += (dir * sp * 0.5) / Math.max(r, 1);
      } else a += (dir * sp) / R;
      y += clamp(alt - y, -4.5, Config.wisps.maxRise);
      this.pts.push(b.x + Math.sin(a) * r, y, b.z + Math.cos(a) * r);
      if (i >= lead) r = R;
    }
  }

  /**
   * A straight glide that sinks toward `clearance` over the ground, rising to clear it up to
   * `look` wisps ahead.
   */
  private glide(c: WispCursor, heading: number, clearance: number, look = 3): void {
    const L = this.L;
    const sp = Config.wisps.spacing;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    let x = c.x;
    let y = c.y;
    let z = c.z;
    for (let i = 0; i < 9; i++) {
      x += fx * sp;
      z += fz * sp;
      // Look a few wisps ahead so the path starts climbing before a cliff, not at its foot.
      let g = Math.max(L.ground(x, z), Config.world.waterLevel);
      for (let k = 1; k <= look; k++) g = Math.max(g, L.height(x + fx * sp * k, z + fz * sp * k));
      y += clamp(g + clearance - y, -4.5, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
  }

  /** The planned polyline (from the cursor) keeps MARGIN from ice, rock and water all along. */
  private pathClear(c: WispCursor): boolean {
    const P = this.pts;
    const L = this.L;
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    const n = Math.min(P.length, this.free * 3);
    for (let k = 0; k < n; k += 3) {
      const d = Math.hypot(P[k] - px, P[k + 1] - py, P[k + 2] - pz);
      const steps = Math.max(1, Math.ceil(d / 5));
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        if (!L.clear(lerp(px, P[k], f), lerp(py, P[k + 1], f), lerp(pz, P[k + 2], f), MARGIN))
          return false;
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
    // Wisps adds a gap along the heading after each pattern, which would go unchecked: step
    // back by it so the next pattern starts exactly at this one's last wisp.
    c.x = P[n] - Math.sin(c.heading) * Config.wisps.gap;
    c.y = P[n + 1];
    c.z = P[n + 2] - Math.cos(c.heading) * Config.wisps.gap;
    const g = Math.max(this.L.ground(c.x, c.z), Config.world.waterLevel);
    c.clear = clamp(c.y - g, Config.wisps.cruiseClearance, Config.wisps.maxClearance);
    return true;
  }
}
