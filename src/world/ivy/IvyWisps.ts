import { Config } from '../../core/Config';
import { angleDelta, clamp } from '../../core/math';
import type { WispCursor, WispPlanner } from '../Wisps';
import { GoalLean } from '../goal';
import type { Building, IvyLayout } from './IvyLayout';

type Spawn = (x: number, y: number, z: number) => void;

/** Radius of the quarter turn at a crossing: the plazas (Config.ivy.plaza) keep its arc clear. */
const TURN_R = 40;
/** How far a planned path keeps from walls, decks and columns (a bird cuts a run's merges). */
const MARGIN = 4.5;
/** ...and round a tower, whose curve the bird cuts inside (its neighbours are close). */
const SWING_MARGIN = 11;
/** Rooftop glide headings to try, relative to the cursor's heading (radians). */
const GLIDE_TURNS = [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3];

/**
 * Ivy City's wisp patterns. The point is flying through the empty streets, so most patterns
 * run down an avenue or a street at canyon height, low over the canals where a district has
 * flooded, now and then under a highway's deck (beside its columns) or over it, turning at a
 * crossing round its plaza. Now and then a half turn round a tall tower among its upper
 * floors; when no street is clear (or the way lies across the blocks) a glide over the roofs.
 * The opening runs down the flooded avenue to the Crown Tower and swings round it, high over
 * the pool. Every pattern is planned whole and checked clear before anything spawns.
 */
export class IvyPlanner implements WispPlanner {
  private introDone = false;
  private readonly pts: number[] = [];
  private free = 0;
  private trendX = 0;
  private trendZ = 0;
  private readonly expect = { x: NaN, z: NaN };
  private lastSide = 1;
  private turned = false;
  private sinceSwing = 0;
  private lastTower: Building | null = null;
  private lean = new GoalLean();
  private margin = MARGIN;

  constructor(private readonly L: IvyLayout) {}

  setGoal(lean: GoalLean): void {
    this.lean = lean;
  }

  newFlight(): void {
    this.introDone = false;
  }

  pattern(c: WispCursor, rand: () => number, spawn: Spawn, free: number): boolean {
    const L = this.L;
    this.pts.length = 0;
    this.free = free;
    if (
      Math.abs(c.x - this.expect.x) + Math.abs(c.z - this.expect.z) > 1 ||
      (!this.trendX && !this.trendZ)
    ) {
      this.trendX = Math.sin(c.heading);
      this.trendZ = Math.cos(c.heading);
    }
    const goal = this.lean.heading(c.x, c.z);
    if (goal !== null) {
      this.trendX = Math.sin(goal);
      this.trendZ = Math.cos(goal);
    }
    if (!this.introDone && Math.hypot(c.x - L.spawn.x, c.z - L.spawn.z) < 300) {
      this.introDone = true;
      this.intro(c);
      if (this.commit(c, spawn)) {
        this.pts.length = 0;
        if (this.swing(c, L.crown.x, L.crown.z, L.crown.half * 1.42, 58, -1))
          this.commitSwing(c, spawn);
        return true;
      }
      this.pts.length = 0;
    }
    // The last stretch: straight through the beacon's light (over the roofs if need be).
    if (goal !== null && this.lean.endDist(c.x, c.z) < Config.wisps.goalLineUp * 1.6) {
      const y0 = c.y;
      for (const lift of [0, 1]) {
        this.pts.length = 0;
        c.y = lift ? Math.max(y0, this.floor(c.x, c.z, 12)) : y0;
        this.glide(c, goal, 10);
        if (this.commit(c, spawn)) return true;
      }
      c.y = y0;
    }
    // A journey whose way lies well off the ribbon's heading: over the roofs toward it.
    if (goal !== null && Math.abs(angleDelta(c.heading, goal)) > 0.6) {
      const turnBy = clamp(
        angleDelta(c.heading, goal),
        -Config.wisps.goalTurn,
        Config.wisps.goalTurn,
      );
      const y0 = c.y;
      for (const lift of [0, 1]) {
        this.pts.length = 0;
        c.y = lift ? Math.max(y0, this.floor(c.x, c.z, 12)) : y0;
        this.glide(c, c.heading + turnBy, 12);
        if (this.commit(c, spawn)) return true;
      }
      c.y = y0;
    }
    // Now and then the generic patterns (they bring the updrafts), but only over open parks
    // and woods: their arcs ease toward the roofs too slowly to clear a tower.
    if (rand() < 0.15 && this.open(c)) return false;
    this.sinceSwing++;
    if (goal === null && this.sinceSwing > 2 && rand() < 0.3 && this.towerAhead(c, rand)) {
      if (this.commitSwing(c, spawn)) {
        this.sinceSwing = 0;
        return true;
      }
    }
    // Street runs: along the grid axis nearest the way (heading, or the journey's), then the
    // other; at canyon height, low (under a deck, beside its columns), over a deck. First
    // clear plan wins.
    const q = (goal ?? c.heading) / (Math.PI / 2);
    const near = Math.round(q);
    const axes = [near, q > near ? near + 1 : near - 1];
    const turn =
      goal !== null ? Math.abs(angleDelta(near * (Math.PI / 2), goal)) > 0.55 : rand() < 0.35;
    const canyon = 9 + rand() * 9;
    const len = 8 + Math.floor(rand() * 7);
    const alts: [number, number][] = [
      [canyon, 0],
      [6, 7.5],
      [6, -7.5],
      [24, 0],
    ];
    for (const axis of axes) {
      // Turn toward the way the ribbon trends (never back the way it came), else alternate.
      const ax = Math.round(Math.sin(axis * (Math.PI / 2)));
      const az = Math.round(Math.cos(axis * (Math.PI / 2)));
      if (ax * this.trendX + az * this.trendZ < -0.2) continue;
      const leanSide = az !== 0 ? this.trendX : this.trendZ;
      const side = Math.abs(leanSide) > 0.25 ? Math.sign(leanSide) : -this.lastSide;
      for (const [alt, off] of alts) {
        this.pts.length = 0;
        this.run(c, axis, alt, off, turn, len, side);
        if (this.commit(c, spawn)) {
          if (this.turned) this.lastSide = side;
          return true;
        }
      }
    }
    // No clear street: glide over the roofs, as straight on as possible.
    const y0 = c.y;
    for (const lift of [0, 1])
      for (const turnBy of GLIDE_TURNS) {
        this.pts.length = 0;
        c.y = lift ? Math.max(y0, this.floor(c.x, c.z, 12)) : y0;
        this.glide(c, c.heading + turnBy, 12);
        if (this.commit(c, spawn)) return true;
      }
    c.y = y0;
    return false;
  }

  /**
   * The height a path over the roofs wants at x,z: `alt` over the ground (or water), clear of
   * any roof near, and well over the Crown Tower's tree (its top is a hidden find).
   */
  private floor(x: number, z: number, alt: number): number {
    const L = this.L;
    const C = L.crown;
    const sky = L.skyline(x, z, 9);
    let y = Math.max(L.flightGround(x, z), Config.world.waterLevel) + alt;
    if (sky !== -Infinity) y = Math.max(y, sky + 7);
    if (Math.hypot(x - C.x, z - C.z) < C.treeR + 30) y = Math.max(y, C.treeTop + 20);
    return y;
  }

  /** From the spawn down the flooded avenue toward the Crown Tower, low over the canal. */
  private intro(c: WispCursor): void {
    const L = this.L;
    const sp = Config.wisps.spacing;
    const end = L.crown.z - Config.ivy.pond - 30;
    let y = c.y;
    for (let z = c.z + sp; z < end && this.pts.length < 3 * 40; z += sp) {
      const want = Math.max(L.height(0, z), Config.world.waterLevel) + 8;
      y += clamp(want - y, -3, Config.wisps.maxRise);
      this.pts.push(L.spawn.x, y, z);
    }
  }

  /** A straight glide, holding height or sinking gently, rising only to clear roofs. */
  private glide(c: WispCursor, heading: number, alt: number): void {
    const sp = Config.wisps.spacing;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    let x = c.x;
    let y = c.y;
    let z = c.z;
    for (let i = 0; i < 9; i++) {
      x += fx * sp;
      z += fz * sp;
      y += clamp(this.floor(x, z, alt) - y, -3, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
  }

  /** No roof near the cursor or along the next stretch of its heading. */
  private open(c: WispCursor): boolean {
    const L = this.L;
    for (let d = 0; d <= 180; d += 45) {
      const x = c.x + Math.sin(c.heading) * d;
      const z = c.z + Math.cos(c.heading) * d;
      if (L.skyline(x, z, 70) !== -Infinity) return false;
    }
    return true;
  }

  /** A tall tower ahead (not the last one): half a turn round it among its upper floors. */
  private towerAhead(c: WispCursor, rand: () => number): boolean {
    const ax = c.x + Math.sin(c.heading) * 160;
    const az = c.z + Math.cos(c.heading) * 160;
    const T = this.L.towerNear(ax, az, 150, 70);
    if (!T || T === this.lastTower) return false;
    const tx = (T.x0 + T.x1) / 2;
    const tz = (T.z0 + T.z1) / 2;
    if (Math.abs(angleDelta(c.heading, Math.atan2(tx - c.x, tz - c.z))) > 0.8) return false;
    const half = Math.hypot(T.x1 - T.x0, T.z1 - T.z0) / 2;
    const Y = Math.max(c.y, T.y0 + (T.y1 - T.y0) * (0.5 + 0.25 * rand()));
    const side = angleDelta(c.heading, Math.atan2(tx - c.x, tz - c.z)) > 0 ? -1 : 1;
    if (!this.swing(c, tx, tz, half, Y, side)) return false;
    this.lastTower = T;
    return true;
  }

  /**
   * Round a tower (centre, half diagonal) at height Y, about half a turn, approaching and
   * leaving on the tangent.
   */
  private swing(
    c: WispCursor,
    tx: number,
    tz: number,
    half: number,
    Y: number,
    side: number,
  ): boolean {
    const sp = Config.wisps.spacing;
    const R0 = half + 36;
    let x = c.x;
    let y = c.y;
    let z = c.z;
    let h = c.heading;
    let turned = 0;
    for (let i = 0; i < 34 && turned < Math.PI * 0.95; i++) {
      const dx = x - tx;
      const dz = z - tz;
      const d = Math.hypot(dx, dz);
      const tang = Math.atan2(dx, dz) + (side * Math.PI) / 2;
      const want = tang + clamp((d - R0) / 60, -0.9, 0.9) * side;
      const t = clamp(angleDelta(h, want), -0.24, 0.24);
      h += t;
      if (d < R0 * 1.7) turned += Math.abs(t);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y += clamp(Y - y, -4, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
    return turned >= 1.2;
  }

  /**
   * Onto the street along cardinal `axis` (0 = +z, 1 = +x, ...) with a shallow merge, down it
   * at `alt` over the street (or the canal's water) offset `off` from the centre line, and
   * optionally a quarter turn of radius TURN_R toward `side` at the next crossing.
   */
  private run(
    c: WispCursor,
    axis: number,
    alt: number,
    off: number,
    turnWanted: boolean,
    len: number,
    side: number,
  ): void {
    const L = this.L;
    const sp = Config.wisps.spacing;
    const dx = Math.round(Math.sin(axis * (Math.PI / 2)));
    const dz = Math.round(Math.cos(axis * (Math.PI / 2)));
    const alongZ = dz !== 0;
    const pitchLat = alongZ ? L.PA : L.PS;
    const pitchAlong = alongZ ? L.PS : L.PA;
    let sgn = alongZ ? dz : dx;
    let along = alongZ ? c.z : c.x;
    let lat = alongZ ? c.x : c.z;
    const line = Math.round(lat / pitchLat) * pitchLat + off;
    let turn = turnWanted;
    let y = c.y;
    const P = this.pts;
    const emit = (x: number, z: number) => {
      const target = Math.max(L.height(x, z), Config.world.waterLevel) + alt;
      y += clamp(target - y, -4, Config.wisps.maxRise);
      P.push(x, y, z);
    };
    const xz = [0, 0];
    const at = (a: number, l: number) => {
      xz[0] = alongZ ? l : a;
      xz[1] = alongZ ? a : l;
    };
    const merge = clamp(Math.ceil(Math.abs(line - lat) / 10), 0, 8);
    for (let i = 1; i <= merge; i++) {
      along += sgn * sp;
      lat += (line - lat) / (merge - i + 1);
      at(along, lat);
      emit(xz[0], xz[1]);
    }
    lat = line;
    const cross =
      sgn > 0
        ? Math.ceil((along + 50) / pitchAlong) * pitchAlong
        : Math.floor((along - 50) / pitchAlong) * pitchAlong;
    const arcStart = cross - sgn * TURN_R;
    if (turn && (arcStart - along) * sgn > 12 * sp) turn = false;
    const n = turn ? Math.max(0, Math.floor(((arcStart - along) * sgn) / sp)) : len;
    for (let i = 1; i <= n; i++) {
      along += sgn * sp;
      at(along, lat);
      emit(xz[0], xz[1]);
    }
    this.turned = turn;
    if (!turn) return;
    // A quarter arc onto the crossing street, toward `side`, then a few wisps along it.
    at(arcStart, lat);
    const cx = xz[0] + (alongZ ? side * TURN_R : 0);
    const cz = xz[1] + (alongZ ? 0 : side * TURN_R);
    const a0 = Math.atan2(xz[0] - cx, xz[1] - cz);
    const fx = alongZ ? 0 : sgn;
    const fz = alongZ ? sgn : 0;
    const sweep = Math.sign(Math.sin(a0) * fz - Math.cos(a0) * fx) || 1;
    const steps = Math.round(((Math.PI / 2) * TURN_R) / sp);
    for (let i = 1; i <= steps; i++) {
      const a = a0 - sweep * (i / steps) * (Math.PI / 2);
      emit(cx + Math.sin(a) * TURN_R, cz + Math.cos(a) * TURN_R);
    }
    sgn = side;
    const a1 = a0 - sweep * (Math.PI / 2);
    let px = cx + Math.sin(a1) * TURN_R;
    let pz = cz + Math.cos(a1) * TURN_R;
    for (let i = 0; i < 3; i++) {
      px += (alongZ ? sgn : 0) * sp;
      pz += (alongZ ? 0 : sgn) * sp;
      emit(px, pz);
    }
  }

  /** Whether the segment keeps MARGIN from every solid, the ground and the water. */
  private clear(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    const L = this.L;
    const d = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const n = Math.max(1, Math.ceil(d / 4));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      const z = z0 + (z1 - z0) * t;
      if (!L.clear(x, y, z, this.margin)) return false;
    }
    return true;
  }

  /** Commit a swing round a tower, checked with the wider margin. */
  private commitSwing(c: WispCursor, spawn: Spawn): boolean {
    this.margin = SWING_MARGIN;
    const ok = this.commit(c, spawn);
    this.margin = MARGIN;
    return ok;
  }

  /** Check the planned polyline (from the cursor) is clear, then spawn it and move the cursor. */
  private commit(c: WispCursor, spawn: Spawn): boolean {
    const P = this.pts;
    if (P.length > this.free * 3) P.length = this.free * 3;
    if (P.length < 6) return false;
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    for (let k = 0; k < P.length; k += 3) {
      if (!this.clear(px, py, pz, P[k], P[k + 1], P[k + 2])) return false;
      px = P[k];
      py = P[k + 1];
      pz = P[k + 2];
    }
    for (let k = 0; k < P.length; k += 3) spawn(P[k], P[k + 1], P[k + 2]);
    const n = P.length - 3;
    const mx = P[n] - c.x;
    const mz = P[n + 2] - c.z;
    const ml = Math.hypot(mx, mz) || 1;
    const tx = this.trendX * 0.6 + (mx / ml) * 0.4;
    const tz = this.trendZ * 0.6 + (mz / ml) * 0.4;
    const tl = Math.hypot(tx, tz) || 1;
    this.trendX = tx / tl;
    this.trendZ = tz / tl;
    c.heading = Math.atan2(P[n] - P[n - 3], P[n + 2] - P[n - 1]);
    // Wisps adds a gap along the heading after each pattern: step back by it so the next
    // pattern starts exactly at this one's last wisp.
    this.expect.x = P[n];
    this.expect.z = P[n + 2];
    c.x = P[n] - Math.sin(c.heading) * Config.wisps.gap;
    c.y = P[n + 1];
    c.z = P[n + 2] - Math.cos(c.heading) * Config.wisps.gap;
    const g = Math.max(this.L.flightGround(c.x, c.z), Config.world.waterLevel);
    c.clear = clamp(c.y - g, Config.wisps.cruiseClearance, Config.wisps.maxClearance);
    return true;
  }
}
