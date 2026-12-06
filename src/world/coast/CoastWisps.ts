import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp } from '../../core/math';
import { GoalLean } from '../goal';
import type { WispCursor, WispPlanner } from '../Wisps';
import { STACK_SHAPES, type CoastLayout, type Stack } from './CoastLayout';

type Spawn = (x: number, y: number, z: number) => void;

/** How far (m) a planned path keeps from rock sideways (the bird cuts the inside of bends). */
const MARGIN = 9;
/** Least height (m) over the sea or the ground a path keeps. */
const ABOVE = 4;
/** Headings to try, relative to the trend (radians). */
const TURNS = [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.3, -1.3];
/** Most a headland crossing may climb (m): a bird without a flap or an updraft makes about this. */
const HEADLAND_CLIMB = 22;
/** How far round a stack a swing turns (radians): a bank round it, not a U-turn (the bird
 *  would be past the ribbon's end before it came round, and lose it). */
const SWING = Math.PI * 0.55;
/** Most a slalom turns between gates (radians). */
const SLALOM_TURN = 0.75;
/** Most a cliff run turns from its first heading (radians) before it leaves the shore. */
const CURL = 1.25;
/** Share of the wisps' steepest climb a coast ribbon asks for. */
const RISE = 0.6;
/** Most a fallback glide climbs (m) before steeper ones are tried. */
const GLIDE_CLIMB = 20;
/** Most any glide climbs (m): a higher wall the ribbon turns from, or lets the generic
 *  patterns find a way round (the bird would only fly into the face and up onto the moor). */
const STEEP_CLIMB = 32;

/**
 * The Storm Coast's wisp patterns. The cliffs are the spine: long runs along the coast a
 * stone's throw out from the foot, low over the breaking waves or halfway up the face; now and
 * then the ribbon climbs from the sea up over a headland, skims its turf and dives off the far
 * cliff back down to the water; stacks ahead are slalomed between or swung round at a height
 * among their ledges. The opening runs straight through the Great Arch. Heights are planned
 * back to front, so a cliff ahead is climbed in time. Every pattern is planned whole and checked
 * clear of the rock before anything spawns; nothing ever crosses the Old Man's top.
 */
export class CoastPlanner implements WispPlanner {
  private introDone = false;
  private readonly pts: number[] = [];
  private readonly want: number[] = [];
  private free = 0;
  private sinceClimb = 0;
  private lastStack: Stack | null = null;
  private trendX = 0;
  private trendZ = 1;
  /** Which way round the coast the ribbon travels: +1 with the land on the left, -1 on the
   *  right. Kept for the whole flight (the opening sets it) and chosen again only when the
   *  ribbon restarts at the bird, so the runs never flip back along the shore they came by. */
  private sense = 1;
  private senseSet = false;
  private readonly expect = { x: NaN, z: NaN };
  private readonly shoreP = { x: 0, z: 0 };
  private readonly near: Stack[] = [];
  private lean = new GoalLean();

  constructor(private readonly L: CoastLayout) {}

  setGoal(lean: GoalLean): void {
    this.lean = lean;
  }

  newFlight(): void {
    this.introDone = false;
    this.senseSet = false;
  }

  pattern(c: WispCursor, rand: () => number, spawn: Spawn, free: number): boolean {
    this.free = free;
    // Re-anchored (or the first pattern of a flight: expect is NaN): the trend restarts.
    if (!(Math.abs(c.x - this.expect.x) + Math.abs(c.z - this.expect.z) <= 1)) {
      // Restarted ahead of a bird that faces the wall: the cursor lands up on the cliff top,
      // out of a gliding bird's reach. Bring it down to the water beside the wall instead,
      // heading along it.
      const L = this.L;
      if (L.coast(c.x, c.z) > -25 && L.height(c.x, c.z) > c.y - 4) {
        const p = this.shoreP;
        p.x = c.x;
        p.z = c.z;
        for (let k = 0; k < 10; k++) L.toShore(p.x, p.z, p);
        L.coast(p.x, p.z);
        const g = Math.hypot(L.cgx, L.cgz) || 1;
        c.x = p.x - (L.cgx / g) * 40;
        c.z = p.z - (L.cgz / g) * 40;
        // Deep inland the projection may fall short: step on out until over open water.
        for (let k = 0; k < 20 && L.coast(c.x, c.z) > -30; k++) {
          const gg = Math.hypot(L.cgx, L.cgz) || 1;
          c.x -= (L.cgx / gg) * 20;
          c.z -= (L.cgz / gg) * 20;
        }
        c.heading = L.along(c.x, c.z, c.heading);
        c.y = Math.min(c.y, 24);
      }
      this.trendX = Math.sin(c.heading);
      this.trendZ = Math.cos(c.heading);
      // Re-anchored at a bird skimming the turf: start the plan clear of it, or every path
      // fails its first metre.
      c.y = Math.max(c.y, Math.max(this.L.ground(c.x, c.z), 0) + ABOVE + 1.5);
      this.senseSet = false;
    }
    if (!this.senseSet) {
      // The way round the coast nearer the way the ribbon (or the bird) is heading.
      this.senseSet = true;
      const a = this.L.along(c.x, c.z, c.heading);
      this.L.coast(c.x, c.z);
      this.sense = Math.abs(angleDelta(a, Math.atan2(-this.L.cgz, this.L.cgx))) < 0.1 ? 1 : -1;
    }
    const toGoal = this.lean.heading(c.x, c.z);
    // Turn toward the way in at most a wide bank per pattern: a beacon behind is come round
    // to over a few, never by a ribbon doubling back past the bird (it would lose it).
    // On the route (it runs down the sea lane along the coast), its own way there; off it or
    // on the run in, toward it. The straight line to a point further on would cut across the
    // headlands between.
    const L = this.L;
    const want =
      toGoal !== null && this.lean.onRoute && !this.lean.approaching ? this.lean.routeDir : toGoal;
    const goal = want === null ? null : c.heading + clamp(angleDelta(c.heading, want), -1, 1);
    if (goal !== null && want !== null) {
      this.trendX = Math.sin(goal);
      this.trendZ = Math.cos(goal);
      // On a journey the runs go the route's way round the coast.
      const a = L.along(c.x, c.z, want);
      L.coast(c.x, c.z);
      this.sense = Math.abs(angleDelta(a, Math.atan2(-L.cgz, L.cgx))) < 0.1 ? 1 : -1;
    }
    const base = Math.atan2(this.trendX, this.trendZ);
    if (!this.introDone && this.intro(c, spawn)) return true;
    // The last stretch: straight through the beacon's light.
    // Near the beacon: along the route itself (the lane it stands on) and through its light.
    // A cliff run's own offset passed it by 30 m, and the ribbon, past the route's end by then,
    // no longer aimed at it.
    if (goal !== null && this.lean.endDist(c.x, c.z) < Config.wisps.goalLineUp + 260) {
      this.pts.length = 0;
      if (this.routeRun(c) && this.climb(c) < GLIDE_CLIMB && this.commit(c, spawn)) return true;
    }
    if (goal !== null && this.lean.endDist(c.x, c.z) < Config.wisps.goalLineUp) {
      for (const turn of [0, 0.2, -0.2, 0.45, -0.45]) {
        this.pts.length = 0;
        this.glide(c, goal + turn, 10, 8);
        // Not over a headland in the way: the bird would ride up the wall after it.
        if (this.climb(c) < GLIDE_CLIMB && this.commit(c, spawn)) return true;
      }
    }
    // Far out at sea (a turn away from a wall, a generic pattern's wander): back toward the
    // coast, slanting in, so the cliffs come back into the flight.
    if (L.coast(c.x, c.z) < -170) {
      const shoreward = Math.atan2(L.cgx, L.cgz);
      const toShore = angleDelta(base, shoreward);
      for (const f of [0.55, 0.35, 0.8]) {
        this.pts.length = 0;
        this.glide(c, base + clamp(toShore, -f, f), 10, 8);
        if (this.climb(c) < GLIDE_CLIMB && this.commit(c, spawn)) return true;
      }
    }
    // Now and then the generic patterns (they bring the cliffs' updrafts), out over open sea
    // where they cannot lead the bird into a cliff it has no height for.
    if (rand() < 0.12 && this.openSea(c, base)) return false;
    this.sinceClimb++;
    const onWay = goal !== null;
    if (!onWay && rand() < 0.55 && this.stacksAhead(c, base, rand) && this.commit(c, spawn))
      return true;
    // Over a headland and off the far cliff: when the land lies across the way, or now and then.
    // Only where the climb is one a gliding bird can make (a low cliff, or the ribbon already
    // high): a wall of rock from the waves would leave it skimming the face below the wisps.
    if (this.sinceClimb > 2 && (this.landAhead(c, base) || rand() < 0.2)) {
      for (const turn of TURNS.slice(0, 5)) {
        this.pts.length = 0;
        this.glide(c, base + turn * 0.6, 14, 9);
        if (this.climb(c) < HEADLAND_CLIMB && this.commit(c, spawn)) {
          this.sinceClimb = 0;
          return true;
        }
      }
    }
    // Up on the land: out over the nearest cliff edge and down to the waves, the way nearer the
    // trend first.
    if (this.L.coast(c.x, c.z) > 5) {
      // Never back past the bird: the turn toward the sea is at most a wide bank from the way
      // the ribbon was going.
      const seaward = Math.atan2(-this.L.cgx, -this.L.cgz);
      const sea = base + clamp(angleDelta(base, seaward), -1.1, 1.1);
      const lean = angleDelta(sea, base) > 0 ? 1 : -1;
      for (const turn of [0.4, 0, 0.8]) {
        this.pts.length = 0;
        this.glide(c, sea + turn * lean, 12, 9);
        if (this.climb(c) < GLIDE_CLIMB && this.commit(c, spawn)) return true;
      }
    }
    // Along the cliffs, the way nearer the trend.
    const low = rand() < 0.6;
    for (let k = 0; k < 3; k++) {
      this.pts.length = 0;
      // The high runs stand further out: a bird at half the cliff's height close in would see
      // the lip within reach and pull up over it onto the moor.
      const off = low ? 32 + rand() * 16 : 46 + rand() * 18;
      const alt = low ? 6 + rand() * 4 : 18 + rand() * 18;
      // A run that would cut over a point it cannot round climbs onto the lip: not one a
      // gliding bird can follow up a wall this high.
      if (
        this.cliffRun(c, base, off, alt, rand() < 0.5 ? 0 : Math.PI, onWay ? 0.4 : 1) &&
        this.climb(c) < GLIDE_CLIMB &&
        this.commit(c, spawn)
      )
        return true;
    }
    // A glide, the gentlest climb first, a steeper one only as a last resort.
    for (const budget of [GLIDE_CLIMB, STEEP_CLIMB])
      for (const turn of TURNS) {
        this.pts.length = 0;
        this.glide(c, base + turn * (onWay ? 0.5 : 0.8), 10, 8);
        if (this.climb(c) < budget && this.commit(c, spawn)) return true;
      }
    // Near the cliffs, never hand over to the generic patterns (their arcs wander over the
    // wall and climb onto the cliff tops, where the bird can't follow): turn out to sea, as far
    // round as it takes.
    if (L.coast(c.x, c.z) > -200) {
      const seaward = Math.atan2(-L.cgx, -L.cgz);
      for (const f of [0.35, 0.6, 0.85, 1]) {
        this.pts.length = 0;
        this.glide(c, base + angleDelta(base, seaward) * f, 8, 8);
        if (this.climb(c) < GLIDE_CLIMB && this.commit(c, spawn)) return true;
      }
      // Land that way too (an inlet, an islet off the point): bank round over the water,
      // either way, as far as a turn back the way it came.
      for (const n of [10, 6])
        for (const total of [0.8, -0.8, 1.6, -1.6, 2.6, -2.6]) {
          this.pts.length = 0;
          this.arc(c, base, total, n);
          if (this.climb(c) < GLIDE_CLIMB && this.commit(c, spawn)) return true;
        }
    }
    return false;
  }

  /** A steady bank from `heading`, turning `total` radians over `n` wisps, draped low. */
  private arc(c: WispCursor, heading: number, total: number, n: number): void {
    const sp = Config.wisps.spacing;
    let x = c.x;
    let z = c.z;
    let h = heading;
    for (let i = 1; i <= n; i++) {
      h += total / n;
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      this.pts.push(x, 0, z);
    }
    this.drape(c, 8);
  }

  /** How far (m) the planned points climb above the cursor at their highest. */
  private climb(c: WispCursor): number {
    let top = -Infinity;
    for (let k = 1; k < this.pts.length; k += 3) top = Math.max(top, this.pts[k]);
    return top - c.y;
  }

  /**
   * The opening: low over the waves along the wall, rising a little through the sound between
   * the cliff and the Old Man, and on past it.
   */
  private intro(c: WispCursor, spawn: Spawn): boolean {
    this.introDone = true;
    const L = this.L;
    const S = L.spawn;
    const O = L.oldMan;
    const sp = Config.wisps.spacing;
    const fx = Math.sin(S.yaw);
    const fz = Math.cos(S.yaw);
    // Along the lane's line from the cursor's point on it, to 7 wisps past the Old Man.
    const along = (c.x - S.x) * fx + (c.z - S.z) * fz;
    const at = (O.x - S.x) * fx + (O.z - S.z) * fz;
    const n = Math.min(Math.floor((at - along + 7 * sp) / sp), 44);
    if (n < 8) return false;
    this.pts.length = 0;
    let y = c.y;
    for (let i = 1; i <= n; i++) {
      const s = along + i * sp;
      const x = S.x + fx * s;
      const z = S.z + fz * s;
      // Skimming the swell, up to a gannet's height through the sound.
      const want = lerp(7, 16, clamp(1 - Math.abs(s - at) / 140, 0, 1));
      y += clamp(want - y, -3, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
    return this.commit(c, spawn);
  }

  /** Whether land rises across the way ahead (a headland to climb over). */
  /** Whether open sea lies all round the way ahead (no land within a generic pattern's reach). */
  private openSea(c: WispCursor, base: number): boolean {
    if (this.L.coast(c.x, c.z) > -120) return false;
    for (const turn of [-0.7, 0, 0.7]) {
      const fx = Math.sin(base + turn);
      const fz = Math.cos(base + turn);
      for (let s = 60; s <= 360; s += 60)
        if (this.L.coast(c.x + fx * s, c.z + fz * s) > -40) return false;
    }
    return true;
  }

  private landAhead(c: WispCursor, base: number): boolean {
    const fx = Math.sin(base);
    const fz = Math.cos(base);
    for (let s = 40; s <= 200; s += 40)
      if (this.L.coast(c.x + fx * s, c.z + fz * s) > 30) return true;
    return false;
  }

  /**
   * Heights for the planned points (x, z in pts, y filled): `alt` over the ground and the sea,
   * clear of the land round, planned back to front so a climb starts in time, and eased from
   * the cursor's height at the front.
   */
  private drape(c: WispCursor, alt: number): void {
    const P = this.pts;
    const W = this.want;
    const n = P.length / 3;
    W.length = n;
    const L = this.L;
    for (let i = 0; i < n; i++) {
      const x = P[i * 3];
      const z = P[i * 3 + 2];
      W[i] = Math.max(L.ground(x, z), 0) + alt;
      // Over the cliff tops a little beyond the margin too: the bird's arc over an edge sags.
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const sx = Math.sin(a);
        const sz = Math.cos(a);
        W[i] = Math.max(W[i], L.height(x + sx * MARGIN, z + sz * MARGIN) + 5);
        W[i] = Math.max(W[i], L.height(x + sx * MARGIN * 2, z + sz * MARGIN * 2) + 2);
      }
    }
    // Climbs at a gliding bird's pace (no flap asked for), begun in time below a cliff.
    const rise = Config.wisps.maxRise * RISE;
    for (let i = n - 2; i >= 0; i--) W[i] = Math.max(W[i], W[i + 1] - rise);
    let y = c.y;
    for (let i = 0; i < n; i++) {
      y += clamp(W[i] - y, -5, rise);
      y = Math.max(y, W[i] - 1);
      P[i * 3 + 1] = y;
    }
  }

  /** A straight glide `n` wisps along `heading`, draped `alt` over whatever lies under it. */
  private glide(c: WispCursor, heading: number, n: number, alt: number): void {
    const sp = Config.wisps.spacing;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    for (let i = 1; i <= n; i++) this.pts.push(c.x + fx * sp * i, 0, c.z + fz * sp * i);
    this.drape(c, alt);
  }

  /**
   * Along the coast `off` m out from the cliff foot, the way nearer `base`, at `alt` over the
   * sea with a slow sway in and out. False when there is no coast near enough to follow.
   */
  private cliffRun(
    c: WispCursor,
    base: number,
    off: number,
    alt: number,
    phase: number,
    sway: number,
  ): boolean {
    const L = this.L;
    const d0 = L.coast(c.x, c.z);
    if (d0 > 5 || d0 < -160) return false;
    // The way along the coast nearer the trend, even straight across it (the trend then turns
    // to follow the cliffs rather than climb them).
    let h = this.alongSense(c.x, c.z);
    if (Math.abs(angleDelta(base, h)) > 1.7) return false;
    const h0 = h;
    const sp = Config.wisps.spacing;
    let x = c.x;
    let z = c.z;
    const n = 14;
    for (let i = 1; i <= n; i++) {
      h = this.alongSense(x, z);
      // A bay curls back on itself: rather than turn round with it, the ribbon holds a wide
      // bank and strikes out across the bay's mouth, leaving the shore to fall away.
      const dh = angleDelta(h0, h);
      const across = Math.abs(dh) > CURL;
      if (across) h = h0 + Math.sign(dh) * CURL;
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      // Ease toward the line `off` out from the shore (seaward is against the gradient).
      const d = L.coast(x, z);
      const g = Math.hypot(L.cgx, L.cgz) || 1;
      const o = off + 8 * sway * Math.sin((i / n) * Math.PI * 2 + phase);
      const move = clamp(d + o, across ? 0 : -7, 7);
      x -= (L.cgx / g) * move;
      z -= (L.cgz / g) * move;
      this.pts.push(x, 0, z);
    }
    if (this.pts.length < 6 * 3) return false;
    this.drape(c, alt);
    return true;
  }

  /**
   * From the cursor onto the journey's route and along it to its end (the beacon), then a few
   * wisps on: resampled at the wisps' spacing, draped low. False off the route or turning back.
   */
  private routeRun(c: WispCursor): boolean {
    const R = this.lean.route;
    if (!R) return false;
    const last = R.length / 2 - 1;
    let bi = 0;
    let bd = Infinity;
    for (let i = 0; i <= last; i++) {
      const d = (R[i * 2] - c.x) ** 2 + (R[i * 2 + 1] - c.z) ** 2;
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }
    if (bd > 70 * 70 || bi >= last) return false;
    const sp = Config.wisps.spacing;
    let x = c.x;
    let z = c.z;
    let h = c.heading;
    let left = sp;
    for (let i = bi + 1; i <= last && this.pts.length < 34 * 3; i++) {
      const tx = R[i * 2];
      const tz = R[i * 2 + 1];
      let seg = Math.hypot(tx - x, tz - z);
      if (seg < 1e-3) continue;
      const nh = Math.atan2(tx - x, tz - z);
      if (Math.abs(angleDelta(h, nh)) > 0.9) return false;
      h = nh;
      const fx = (tx - x) / seg;
      const fz = (tz - z) / seg;
      while (seg >= left) {
        x += fx * left;
        z += fz * left;
        seg -= left;
        left = sp;
        this.pts.push(x, 0, z);
      }
      left -= seg;
      x = tx;
      z = tz;
    }
    // On past the light, the way the route was going.
    for (let i = 1; i <= 5; i++)
      this.pts.push(x + Math.sin(h) * sp * i, 0, z + Math.cos(h) * sp * i);
    if (this.pts.length < 6 * 3) return false;
    this.drape(c, 8);
    return true;
  }

  /** The way along the coast at (x, z) in the flight's sense (land on the left for +1). */
  private alongSense(x: number, z: number): number {
    const L = this.L;
    L.coast(x, z);
    const a = Math.atan2(-L.cgz, L.cgx);
    return this.sense > 0 ? a : a + Math.PI;
  }

  /** Stacks ahead: a slalom between two or three, or a swing round a tall one. */
  private stacksAhead(c: WispCursor, base: number, rand: () => number): boolean {
    const L = this.L;
    const fx = Math.sin(base);
    const fz = Math.cos(base);
    const near = L.stacksNear(c.x + fx * 170, c.z + fz * 170, 170, this.near);
    const ahead: Stack[] = [];
    for (const st of near) {
      if (st.home || st === this.lastStack) continue;
      const dx = st.x - c.x;
      const dz = st.z - c.z;
      const along = dx * fx + dz * fz;
      if (along < 40 || along > 330) continue;
      if (Math.abs(angleDelta(base, Math.atan2(dx, dz))) > 0.6) continue;
      ahead.push(st);
    }
    if (ahead.length === 0) return false;
    ahead.sort(
      (a, b) => (a.x - c.x) * fx + (a.z - c.z) * fz - ((b.x - c.x) * fx + (b.z - c.z) * fz),
    );
    const tall = ahead[0];
    if (ahead.length === 1 || (tall.top > 45 && rand() < 0.4)) {
      this.pts.length = 0;
      const side = angleDelta(base, Math.atan2(tall.x - c.x, tall.z - c.z)) > 0 ? -1 : 1;
      return this.swing(c, tall, side);
    }
    // Slalom: pass each on the side opposite the last, low over the sea between them.
    this.pts.length = 0;
    const sp = Config.wisps.spacing;
    let x = c.x;
    let z = c.z;
    let side = angleDelta(base, Math.atan2(ahead[0].x - c.x, ahead[0].z - c.z)) > 0 ? -1 : 1;
    for (let k = 0; k < Math.min(3, ahead.length); k++) {
      const st = ahead[k];
      const R = st.r * STACK_SHAPES[st.shape].foot + MARGIN + 5;
      const wx = st.x + fz * R * side;
      const wz = st.z - fx * R * side;
      const d = Math.hypot(wx - x, wz - z);
      const steps = Math.max(1, Math.round(d / sp));
      for (let i = 1; i <= steps; i++)
        this.pts.push(lerp(x, wx, i / steps), 0, lerp(z, wz, i / steps));
      x = wx;
      z = wz;
      side = -side;
      this.lastStack = st;
    }
    for (let i = 1; i <= 3; i++) this.pts.push(x + fx * sp * i, 0, z + fz * sp * i);
    // No hairpins: gates lying across the way would zigzag the bird off the ribbon.
    let hx = c.heading;
    let qx = c.x;
    let qz = c.z;
    for (let k = 0; k < this.pts.length; k += 3) {
      const h = Math.atan2(this.pts[k] - qx, this.pts[k + 2] - qz);
      if (Math.abs(angleDelta(hx, h)) > SLALOM_TURN) return false;
      hx = h;
      qx = this.pts[k];
      qz = this.pts[k + 2];
    }
    this.drape(c, 9);
    return true;
  }

  /** Round a stack at a height among its ledges, about half a turn, on the tangent in and out. */
  private swing(c: WispCursor, st: Stack, side: number): boolean {
    const sp = Config.wisps.spacing;
    const R0 = st.r * STACK_SHAPES[st.shape].foot + MARGIN + 6;
    const Y = clamp(st.top * 0.55, 12, 60);
    let x = c.x;
    let y = c.y;
    let z = c.z;
    let h = c.heading;
    let turned = 0;
    for (let i = 0; i < 30 && turned < SWING; i++) {
      const dx = x - st.x;
      const dz = z - st.z;
      const d = Math.hypot(dx, dz);
      const tang = Math.atan2(dx, dz) + (side * Math.PI) / 2;
      const want = tang + clamp((d - R0) / 50, -0.9, 0.9) * side;
      const turn = clamp(angleDelta(h, want), -0.28, 0.28);
      h += turn;
      if (d < R0 * 1.8) turned += Math.abs(turn);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      const floor = Math.max(this.L.ground(x, z), 0) + ABOVE + 3;
      y += clamp(Math.max(Y, floor) - y, -4, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
    if (turned < SWING * 0.7) return false;
    this.lastStack = st;
    return true;
  }

  /** Whether the whole planned polyline keeps clear of the rock, the sea and the Old Man's top. */
  private pathClear(c: WispCursor): boolean {
    const P = this.pts;
    const L = this.L;
    const O = L.oldMan;
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    const n = Math.min(P.length, this.free * 3);
    for (let k = 0; k < n; k += 3) {
      const d = Math.hypot(P[k] - px, P[k + 2] - pz);
      const steps = Math.max(1, Math.ceil(d / 5));
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        const x = lerp(px, P[k], f);
        const y = lerp(py, P[k + 1], f);
        const z = lerp(pz, P[k + 2], f);
        if (!L.clear(x, y, z, MARGIN, ABOVE - 0.5)) return false;
        if (Math.hypot(x - O.x, z - O.z) < 50 && y > O.top - 8) return false;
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
    const g = Math.max(this.L.ground(c.x, c.z), Config.world.waterLevel);
    c.clear = clamp(c.y - g, Config.wisps.cruiseClearance, Config.wisps.maxClearance);
    return true;
  }
}
