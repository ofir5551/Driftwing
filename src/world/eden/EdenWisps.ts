import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp } from '../../core/math';
import type { GoalLean } from '../goal';
import type { WispCursor, WispPlanner } from '../Wisps';

/** Headings tried round the way to a stop (radians), straight on first. */
const WAYS = [0, 0.2, -0.2, 0.4, -0.4];

/** A stop on the story's way, as the ribbons see it: its id and where its beacon stands. */
export interface EdenStopPoint {
  readonly id: string;
  readonly ex: number;
  readonly ez: number;
}

/**
 * Eden's ribbons lead from stop to stop and never wander between them. On the way to a stop,
 * gentle runs that always make way toward it (the lowest of a few headings close round the
 * way, so a ribbon eases round a hill rather than over it, but never far off), and on the last
 * stretch one straight, unhurried ribbon through the beacon's light and on past it, gliding
 * down to a low pass. Before a stop's beacon rises (the first moments of a flight, the pause
 * after an arrival) and once its light is threaded, the ribbon already heads for the story's
 * next stop, so following the wisps is always the way on. The generic patterns only lean
 * toward a goal; here every stop is part of the story. Once the story is told, the
 * Highlands' own journeys (the isles) are led the same way.
 */
export class EdenWisps implements WispPlanner {
  private lean: GoalLean | null = null;
  /** Index into `stops` of the next stop not yet reached this flight. */
  private next = 0;

  constructor(
    private readonly floor: (x: number, z: number) => number,
    private readonly stops: readonly EdenStopPoint[],
  ) {}

  setGoal(lean: GoalLean): void {
    this.lean = lean;
  }

  /** A new flight: the story starts at the first stop again. */
  newFlight(): void {
    this.next = 0;
  }

  /** The journey to stop `id` ended there: the ribbons head for the one after. */
  reached(id: string): void {
    const i = this.stops.findIndex((s) => s.id === id);
    if (i >= 0) this.next = Math.max(this.next, i + 1);
  }

  pattern(
    c: WispCursor,
    rand: () => number,
    spawn: (x: number, y: number, z: number) => void,
    free: number,
  ): boolean {
    const lean = this.lean;
    const R = lean?.route ?? null;
    if (R && !lean?.threaded) {
      const ex = R[R.length - 2];
      const ez = R[R.length - 1];
      const left = Math.hypot(ex - c.x, ez - c.z);
      return left <= Config.eden.runIn
        ? this.runIn(c, ex, ez, left, spawn, free)
        : this.toward(c, ex, ez, rand, spawn, free);
    }
    // No beacon up yet, or its light already threaded: on toward the stop after it.
    let i = this.next;
    if (R) {
      const at = this.stopAt(R[R.length - 2], R[R.length - 1]);
      if (at < 0) return false; // a journey off the story (the isles), threaded: run on freely
      i = at + 1;
    }
    const s = this.stops[i];
    if (!s) return false;
    if (Math.hypot(s.ex - c.x, s.ez - c.z) <= Config.eden.runIn) {
      // Close by with no beacon of its own up: on a flight its beacon rises long before this
      // (the ribbon takes over then), so this is a flight with no journeys (the title's
      // backdrop). The ribbon runs on past it to the next, never circling it.
      if (!R) this.next = i + 1;
      return false;
    }
    return this.toward(c, s.ex, s.ez, rand, spawn, free);
  }

  /** The story stop whose beacon stands at (x, z), or -1. */
  private stopAt(x: number, z: number): number {
    return this.stops.findIndex((s) => Math.abs(s.ex - x) + Math.abs(s.ez - z) < 1);
  }

  /** A gently swaying run of a few wisps, turning toward the stop by the lowest way. */
  private toward(
    c: WispCursor,
    ex: number,
    ez: number,
    rand: () => number,
    spawn: (x: number, y: number, z: number) => void,
    free: number,
  ): boolean {
    const T = Config.wisps;
    const n = Math.min(free, 8);
    if (n < 3) return false;
    const goal = this.lowWay(c.x, c.z, Math.atan2(ex - c.x, ez - c.z));
    // Turn there over the run, never sharply: a bird must follow it, and a ribbon that turns
    // back on itself lands behind the bird and restarts there, again and again.
    const E = Config.eden;
    const turn = clamp(angleDelta(c.heading, goal), -E.wayTurn, E.wayTurn);
    const sway = (rand() - 0.5) * 2 * E.waySway;
    for (let i = 0; i < n; i++) {
      c.heading += turn / n;
      c.x += Math.sin(c.heading) * T.spacing;
      c.z += Math.cos(c.heading) * T.spacing;
      c.clear = clamp(c.clear - T.glideSink, T.cruiseClearance, T.maxClearance);
      this.lift(c, c.clear);
      const s = Math.sin((i / (n - 1)) * Math.PI) * sway;
      spawn(c.x + Math.cos(c.heading) * s, c.y, c.z - Math.sin(c.heading) * s);
    }
    return true;
  }

  /** Straight through the light and a little past, so the ribbon carries the bird out. */
  private runIn(
    c: WispCursor,
    ex: number,
    ez: number,
    left: number,
    spawn: (x: number, y: number, z: number) => void,
    free: number,
  ): boolean {
    const E = Config.eden;
    const T = Config.wisps;
    c.heading = Math.atan2(ex - c.x, ez - c.z);
    const n = Math.min(free, Math.ceil((left + E.runOut) / T.spacing));
    if (n < 3) return false;
    const sx = Math.sin(c.heading) * T.spacing;
    const sz = Math.cos(c.heading) * T.spacing;
    for (let i = 0; i < n; i++) {
      c.x += sx;
      c.z += sz;
      // Ease down toward a low pass at the beacon (it sits on the meadow: no hill to clear).
      const d = Math.hypot(ex - c.x, ez - c.z);
      this.lift(c, lerp(E.passHeight, T.cruiseClearance, clamp(d / 400, 0, 1)));
      c.clear = clamp(c.y - Math.max(this.floor(c.x, c.z), 0), T.cruiseClearance, T.maxClearance);
      spawn(c.x, c.y, c.z);
    }
    return true;
  }

  /** Ease the path's height toward `clear` over the floor, rising no faster than a bird can. */
  private lift(c: WispCursor, clear: number): void {
    const T = Config.wisps;
    const g = Math.max(this.floor(c.x, c.z), Config.world.waterLevel);
    c.y += Math.min((g + clear - c.y) * 0.25, T.maxRise);
    c.y = Math.max(c.y, g + T.minClearance);
  }

  /** Of headings close round `goal`, the one whose next ~300 m is lowest (straying costs). */
  private lowWay(x: number, z: number, goal: number): number {
    let best = goal;
    let bc = Infinity;
    for (const off of WAYS) {
      const h = goal + off;
      let hi = -Infinity;
      for (let d = 60; d <= 300; d += 60)
        hi = Math.max(hi, this.floor(x + Math.sin(h) * d, z + Math.cos(h) * d));
      const cost = hi + Math.abs(off) * Config.eden.wayStray;
      if (cost < bc) {
        bc = cost;
        best = h;
      }
    }
    return best;
  }
}
