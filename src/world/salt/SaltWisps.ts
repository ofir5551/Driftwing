import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp } from '../../core/math';
import type { WispCursor, WispPlanner } from '../Wisps';
import { GoalLean } from '../goal';
import { MOUND_TOP, type Island, type Lagoon, type SaltLayout, type Works } from './SaltLayout';

type Spawn = (x: number, y: number, z: number) => void;

/** How far (m) a planned path keeps from the islands' land sideways (they bulge between samples). */
const MARGIN = 9;
/** How high (m) a path keeps over the soft ground under it (the mirror, cacti, heaps, roofs). */
const LIFT = 4.5;
/** The skims' lowest height over the mirror: above it the night's skim is the bird's own. */
const SKIM = 6;
/** Headings to try for a skim or glide, relative to the trend (radians). */
const TURNS = [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.3, -1.3];

/**
 * Salt Mirror's wisp patterns. The mirror is the spine: long low skims a few metres over the
 * bird's own reflection, swaying in wide S curves, now and then a climb and a long dive back
 * down to it. An island ahead is swung round at a height among its shoulders (half a turn,
 * never over its summit); salt works are run down low along their rows of heaps; a lagoon ahead
 * is crossed low over the flamingos. Every pattern is planned whole and checked clear of the
 * land before anything spawns.
 */
export class SaltPlanner implements WispPlanner {
  private introDone = false;
  private readonly pts: number[] = [];
  private free = 0;
  private sinceDive = 0;
  private lastIsland: Island | null = null;
  private lastWorks: Works | null = null;
  private lastLagoon: Lagoon | null = null;
  private trendX = 0;
  private trendZ = 1;
  private readonly expect = { x: NaN, z: NaN };
  private readonly isles: Island[] = [];
  private readonly works: Works[] = [];
  private readonly lagoons: Lagoon[] = [];
  private lean = new GoalLean();

  constructor(private readonly L: SaltLayout) {}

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
    const base = Math.atan2(this.trendX, this.trendZ);
    if (!this.introDone) {
      // The opening: low over the mirror straight at the home island, then round its shoulder.
      this.introDone = true;
      this.pts.length = 0;
      this.skim(c, c.heading, 13, 0, 0, 7);
      const home = this.L.island(0, 0)!;
      if (this.commit(c, spawn)) {
        this.pts.length = 0;
        if (this.swing(c, home, -1)) this.commit(c, spawn);
        return true;
      }
    }
    // The last stretch: straight through the beacon's light.
    if (goal !== null && this.lean.endDist(c.x, c.z) < Config.wisps.goalLineUp) {
      for (const turn of [0, 0.2, -0.2, 0.45, -0.45]) {
        this.pts.length = 0;
        this.glide(c, goal + turn, 10);
        if (this.commit(c, spawn)) return true;
      }
    }
    // Now and then the generic patterns (they bring the updrafts).
    if (rand() < 0.1) return false;
    this.sinceDive++;
    const onWay = goal !== null;
    if (!onWay && this.isleAhead(c, base) && this.commit(c, spawn)) return true;
    if (this.worksAhead(c, base) && this.commit(c, spawn)) return true;
    if (!onWay && this.lagoonAhead(c, base) && this.commit(c, spawn)) return true;
    if (this.sinceDive > 3 && rand() < 0.35) {
      for (const turn of TURNS.slice(0, 5)) {
        this.pts.length = 0;
        this.dive(c, base + turn);
        if (this.commit(c, spawn)) {
          this.sinceDive = 0;
          return true;
        }
      }
    }
    // On a journey the S curves stay gentle, so the ribbon keeps to the way.
    const amp = (12 + rand() * 18) * (onWay ? 0.4 : 1);
    const phase = rand() < 0.5 ? 0 : Math.PI;
    for (const turn of TURNS) {
      this.pts.length = 0;
      this.skim(c, base + turn * (onWay ? 0.5 : 0.8), 12, amp, phase, SKIM + rand() * 3);
      if (this.commit(c, spawn)) return true;
    }
    for (const turn of TURNS) {
      this.pts.length = 0;
      this.glide(c, base + turn, 9);
      if (this.commit(c, spawn)) return true;
    }
    return false;
  }

  /** The height a path wants at x,z: `alt` over the soft ground (and clear of the land round). */
  private floor(x: number, z: number, alt: number): number {
    return Math.max(this.L.flightGround(x, z) + alt, this.L.skyline(x, z, MARGIN) + LIFT);
  }

  /**
   * A long low run over the mirror along `heading`, swaying `amp` m either side in one slow S,
   * at `alt` over the water, easing there from the cursor's height.
   */
  private skim(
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
    let x = c.x;
    let y = c.y;
    let z = c.z;
    for (let i = 0; i < n; i++) {
      x += fx * sp;
      z += fz * sp;
      const lat = amp * Math.sin((i / n) * Math.PI * 2 + phase) * Math.min(1, i / 3);
      const wx = x + fz * lat;
      const wz = z - fx * lat;
      // A gentle swell: the ribbon breathes up and down a couple of metres over the water.
      const want = this.floor(wx, wz, alt + 1.5 * Math.sin(i * 0.8 + phase));
      y += clamp(want - y, -3.2, Config.wisps.maxRise);
      this.pts.push(wx, y, wz);
    }
  }

  /** Up into a climb, over the top, and a long dive back down to the mirror. */
  private dive(c: WispCursor, heading: number): void {
    const sp = Config.wisps.spacing;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    let x = c.x;
    let y = c.y;
    let z = c.z;
    const top = Math.max(c.y + 22, 36);
    for (let i = 0; i < 15; i++) {
      x += fx * sp;
      z += fz * sp;
      const want = i < 5 ? top : i < 7 ? top - 2 : this.floor(x, z, SKIM + 2);
      y += clamp(want - y, -4.2, Config.wisps.maxRise);
      y = Math.max(y, this.floor(x, z, SKIM));
      this.pts.push(x, y, z);
    }
  }

  /** A straight glide easing to a skim, rising only to clear land ahead. */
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
      const want = this.floor(x, z, alt);
      y += clamp(want - y, -4, Config.wisps.maxRise);
      y = Math.max(y, this.L.skyline(x, z, MARGIN) + LIFT);
      this.pts.push(x, y, z);
    }
  }

  /** An island ahead (and not the last one): swing round it. */
  private isleAhead(c: WispCursor, base: number): boolean {
    const isles = this.isles;
    isles.length = 0;
    const fx = c.x + Math.sin(base) * 260;
    const fz = c.z + Math.cos(base) * 260;
    this.L.islandsNear(fx, fz, 220, isles);
    let best: Island | null = null;
    let bd = Infinity;
    for (const I of isles) {
      if (I === this.lastIsland) continue;
      const d = Math.hypot(I.x - c.x, I.z - c.z);
      const off = Math.abs(angleDelta(base, Math.atan2(I.x - c.x, I.z - c.z)));
      if (off > 0.7 || d < I.r * 1.2 || d > 520) continue;
      if (d < bd) {
        bd = d;
        best = I;
      }
    }
    if (!best) return false;
    this.pts.length = 0;
    // Pass the island on the side it already lies to, so the swing never cuts back.
    const side = angleDelta(base, Math.atan2(best.x - c.x, best.z - c.z)) > 0 ? -1 : 1;
    return this.swing(c, best, side);
  }

  /**
   * Round an island at a height among its shoulders, about half a turn, as far out as its land
   * (and cacti) need: approaching on the tangent, leaving on it.
   */
  private swing(c: WispCursor, I: Island, side: number): boolean {
    const L = this.L;
    const sp = Config.wisps.spacing;
    const Y = clamp(I.top * 0.55, 18, 60);
    let R0 = I.r * 0.3;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      while (
        R0 < I.r * 1.7 &&
        L.flightGround(I.x + Math.sin(a) * R0, I.z + Math.cos(a) * R0) > Y - MARGIN - 4
      )
        R0 += 5;
    }
    R0 += MARGIN + 4;
    let x = c.x;
    let y = c.y;
    let z = c.z;
    let h = c.heading;
    let turned = 0;
    for (let i = 0; i < 30 && turned < Math.PI * 0.95; i++) {
      const dx = x - I.x;
      const dz = z - I.z;
      const d = Math.hypot(dx, dz);
      const tang = Math.atan2(dx, dz) + (side * Math.PI) / 2;
      const want = tang + clamp((d - R0) / 60, -0.9, 0.9) * side;
      const turn = clamp(angleDelta(h, want), -0.26, 0.26);
      h += turn;
      if (d < R0 * 1.6) turned += Math.abs(turn);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y += clamp(Math.max(Y, this.floor(x, z, SKIM)) - y, -4, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
    if (turned < 1.2) return false;
    this.lastIsland = I;
    return true;
  }

  /** Salt works ahead: low along its rows of heaps (whichever way along is nearer the trend). */
  private worksAhead(c: WispCursor, base: number): boolean {
    const ws = this.works;
    ws.length = 0;
    this.L.worksNear(c.x + Math.sin(base) * 150, c.z + Math.cos(base) * 150, 150, ws);
    for (const W of ws) {
      if (W === this.lastWorks) continue;
      // The rows run along (cos yaw, -sin yaw); pick the way nearer the ribbon's.
      let along = Math.atan2(Math.cos(W.yaw), -Math.sin(W.yaw));
      if (Math.abs(angleDelta(base, along)) > Math.PI / 2) along += Math.PI;
      if (Math.abs(angleDelta(base, along)) > 0.8) continue;
      // Start at the near end of the works' middle row.
      const sx = W.x - Math.sin(along) * W.hl;
      const sz = W.z - Math.cos(along) * W.hl;
      const toStart = Math.atan2(sx - c.x, sz - c.z);
      if (Math.abs(angleDelta(base, toStart)) > 0.9) continue;
      this.pts.length = 0;
      const sp = Config.wisps.spacing;
      const lead = Math.min(8, Math.floor(Math.hypot(sx - c.x, sz - c.z) / sp));
      let y = c.y;
      for (let i = 1; i <= lead; i++) {
        const f = i / lead;
        const x = lerp(c.x, sx, f);
        const z = lerp(c.z, sz, f);
        y += clamp(this.floor(x, z, MOUND_TOP + SKIM) - y, -4, Config.wisps.maxRise);
        this.pts.push(x, y, z);
      }
      const n = Math.ceil((W.hl * 2) / sp) + 2;
      for (let i = 1; i <= n; i++) {
        const x = sx + Math.sin(along) * i * sp;
        const z = sz + Math.cos(along) * i * sp;
        y += clamp(this.floor(x, z, SKIM + 1) - y, -4, Config.wisps.maxRise);
        this.pts.push(x, y, z);
      }
      this.lastWorks = W;
      return true;
    }
    return false;
  }

  /** A lagoon ahead: straight across it, low over the flamingos. */
  private lagoonAhead(c: WispCursor, base: number): boolean {
    const lg = this.lagoons;
    lg.length = 0;
    this.L.lagoonsNear(c.x + Math.sin(base) * 200, c.z + Math.cos(base) * 200, 160, lg);
    for (const G of lg) {
      if (G === this.lastLagoon) continue;
      const h = Math.atan2(G.x - c.x, G.z - c.z);
      if (Math.abs(angleDelta(base, h)) > 0.6) continue;
      const d = Math.hypot(G.x - c.x, G.z - c.z) + Math.max(G.rx, G.rz);
      this.pts.length = 0;
      this.skim(c, h, Math.min(26, Math.ceil(d / Config.wisps.spacing)), 0, 0, 9);
      this.lastLagoon = G;
      return true;
    }
    return false;
  }

  /** Whether the whole planned polyline keeps clear of the islands' land. */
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
