import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp } from '../../core/math';
import type { Turn } from '../../levels/World';
import { GoalLean } from '../goal';
import type { WispCursor, WispPlanner } from '../Wisps';
import type { HollowLayout } from './HollowLayout';
import type { Pearls } from './Pearls';
import { AROUND, nearest, RADIUS } from './roll';

type Spawn = (x: number, y: number, z: number) => void;

/** How high (m) a path keeps over the soft ground under it. */
const LIFT = 4.5;
/** Headings to try, relative to the way along (rad). */
const TURNS = [0, 0.3, -0.3, 0.6, -0.6, 0.95, -0.95, 1.3, -1.3];
/** Ground ribbons between two ways up, when no journey asks for one. */
const BETWEEN = 3;
/** The way up: rise over run (a bird this light climbs it without a flap), and how it begins. */
const SLOPE = 0.68;
const EASE = 90;
/** Wisps laid at a time on the way over. */
const LAY = 13;

/**
 * Hollow Sky's ribbons. Along the ground they follow the rivers, the one the bird is at or one
 * that runs right round the valley; and every so often (or when a journey's light is overhead)
 * one climbs straight up, through a pearl in the middle, and on to the land that was the sky.
 * That one is laid out whole in the numbers of the ground it leaves; when the world turns over,
 * what is laid is turned with everything else (`Wisps.turn`), and what is not yet, here.
 */
export class HollowPlanner implements WispPlanner {
  /** (A ribbon left behind is taken up, so a new one never tangles with it.) */
  readonly loops = true;
  readonly reanchorHeight = 700;
  readonly expireBeyond = 1000;
  private readonly pts: number[] = [];
  /** The rest of a way over: points still to lay. */
  private readonly way: number[] = [];
  private laid = 0;
  /** A way over is being flown, and the world has yet to turn. */
  private crossing = false;
  private since = BETWEEN;
  private dir = 1;
  /** A journey was on. */
  private led = false;
  private free = 0;
  private readonly expect = { x: NaN, z: NaN };
  private lean: GoalLean = new GoalLean();

  constructor(
    private readonly L: HollowLayout,
    private readonly pearls: Pearls,
    /** Play was pressed: the World starts afresh. */
    private readonly fresh: () => void = () => {},
    /** 0..1 how light the bird is where it flies. */
    private readonly light: () => number = () => 0,
  ) {}

  /** Nothing weighs much up there: the light drifts to the bird from further off. */
  get magnet(): number {
    return 1 + Config.hollow.lightMagnet * this.light();
  }

  setGoal(lean: GoalLean): void {
    this.lean = lean;
    // (A journey is over: no way up until the next has had time to begin.)
    if (!lean.route && this.led) this.since = 0;
    this.led = lean.route !== null;
  }

  /** The flat x a journey leads to (NaN: none on). */
  get goalX(): number {
    const R = this.lean.route;
    return R ? R[R.length - 2] : NaN;
  }

  newFlight(): void {
    this.since = BETWEEN;
    this.led = false;
    this.way.length = 0;
    this.crossing = false;
    this.dir = 1;
    this.fresh();
  }

  /** The world turned over: what is left to lay goes with it. */
  turned(t: Turn): void {
    for (let k = this.laid; k < this.way.length; k += 3) {
      p.x = this.way[k];
      p.y = this.way[k + 1];
      p.z = this.way[k + 2];
      t.point(p);
      this.way[k] = p.x;
      this.way[k + 1] = p.y;
      this.way[k + 2] = p.z;
    }
    if (Math.abs(t.angle) > 1.2) this.crossing = false;
    this.expect.x = NaN;
  }

  pattern(c: WispCursor, rand: () => number, spawn: Spawn, free: number): boolean {
    this.free = free;
    const jumped = Math.abs(c.x - this.expect.x) + Math.abs(c.z - this.expect.z) > 1;
    if (this.laid < this.way.length || this.crossing) {
      // (NaN: the world turned since, and the cursor with it.)
      if (jumped && !Number.isNaN(this.expect.x)) {
        // The bird left it: a fresh start from wherever it is now.
        this.way.length = this.laid = 0;
        this.crossing = false;
      } else return this.layOn(c, spawn);
    }
    // (Laid through the light, but not followed there: once more.)
    if (jumped) this.lean.threaded = false;
    if (jumped && Math.abs(Math.cos(c.heading)) > 0.25) this.dir = Math.sign(Math.cos(c.heading));
    const goal = this.lean.heading(c.x, c.z);
    const gx = this.goalX;
    const end = this.lean.route;
    if (end && !this.lean.threaded) {
      const dz = end[end.length - 1] - c.z;
      if (Math.abs(dz) > 120) this.dir = Math.sign(dz);
    }
    const across =
      end !== null && !this.lean.threaded && Math.abs(nearest(gx, c.x) - c.x) > AROUND / 4;
    const due = across || (end === null || this.lean.threaded ? this.since >= BETWEEN : false);
    if (due && this.over(c, across)) {
      this.since = 0;
      return this.layOn(c, spawn);
    }
    this.since++;
    if (goal !== null && !across) {
      if (this.home(c) && this.commit(c, spawn)) return true;
      this.pts.length = 0;
      this.curve(c, goal, 12, (rand() - 0.5) * 0.5, 9);
      if (this.commit(c, spawn)) return true;
    }
    if (goal === null && rand() < 0.4 && this.round(c, rand) && this.commit(c, spawn)) return true;
    if (!across || rand() < 0.7) if (this.river(c, rand) && this.commit(c, spawn)) return true;
    const along = this.dir > 0 ? 0 : Math.PI;
    const swing = (0.35 + rand() * 0.45) * (rand() < 0.5 ? -1 : 1);
    for (const t of TURNS)
      for (const k of [1, 0]) {
        this.pts.length = 0;
        this.curve(c, along + t, 13, swing * k, 7 + rand() * 7);
        if (this.commit(c, spawn)) return true;
      }
    return false;
  }

  // --- Over the top --------------------------------------------------------------------------

  /** Lays out a way up through the next pearl it can reach, and down the other side. */
  private over(c: WispCursor, hurry: boolean): boolean {
    const d = this.dir;
    if (c.y > RADIUS * 0.7) return false;
    const sp = Config.wisps.spacing;
    const W = this.way;
    W.length = this.laid = 0;
    let { x, y, z } = c;
    let h = c.heading;
    const along = d > 0 ? 0 : Math.PI;
    if (hurry) {
      // First over to where it will come down in line with the light, on the other side.
      const under = nearest(this.goalX + AROUND / 2, x);
      for (let n = 0; n < 40 && Math.abs(under - x) > 30; n++) {
        h += clamp(angleDelta(h, Math.atan2(under - x, d * 90)), -0.2, 0.2);
        x += Math.sin(h) * sp;
        z += Math.cos(h) * sp;
        y = this.ease(x, z, Math.sin(h), Math.cos(h), y, 9);
        W.push(x, y, z);
      }
    }
    // From a level start to the full slope over `EASE` m.
    const run = (RADIUS - y) / SLOPE + EASE / 2;
    let k = this.L.pearlNear(z + d * run);
    let pz = NaN;
    for (let n = 0; n < 4; n++, k += d) {
      const at = this.L.pearlZ(k);
      const lead = (at - z) * d - run;
      if (lead < 20) continue;
      if (lead > (hurry ? 620 : 330)) break;
      if (this.pearls.has(k)) continue;
      pz = at;
      break;
    }
    if (Number.isNaN(pz)) {
      W.length = 0;
      return false;
    }
    const from = pz - d * run;
    // Low and straight to the foot of it.
    while ((from - z) * d > 0) {
      h += clamp(angleDelta(h, along), -0.16, 0.16);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y = this.ease(x, z, 0, d, y, 9);
      W.push(x, y, z);
      if (W.length > 300) {
        W.length = 0;
        return false;
      }
    }
    const y0 = y;
    // Up, through the middle, and down to the land over there, seen from here hanging upside down.
    const far = (a: number): number => 2 * RADIUS - this.floor(x + AROUND / 2, a, 12);
    const rise = (RADIUS - y0) / (Math.abs(pz - z) - EASE / 2);
    let out = 0;
    for (let n = 0; n < 130 && out < 6; n++) {
      h += clamp(angleDelta(h, along), -0.16, 0.16);
      x += Math.sin(h) * sp;
      z += d * sp;
      const s = Math.abs(z - (pz - d * (EASE / 2 + (RADIUS - y0) / rise)));
      let want = y0 + rise * (s < EASE ? (s * s) / (2 * EASE) : s - EASE / 2);
      const top = Math.min(far(z), far(z + d * 30) + 6, far(z + d * 60) + 14);
      if (want > top - 24) {
        // Level out over the far side.
        want = Math.min(want, lerp(y, top, 0.3) + 2);
        if (Math.abs(top - want) < 12) out++;
      }
      // (A hill in the way is flown over, and the climb goes on from there.)
      y = Math.min(want, far(z));
      if (y < RADIUS * 0.6) y = Math.max(y, this.floor(x, z, LIFT + 2));
      W.push(x, y, z);
    }
    for (let k2 = 0; k2 < W.length; k2 += 3)
      if (W[k2 + 1] < RADIUS && W[k2 + 1] < this.floor(W[k2], W[k2 + 2], LIFT)) {
        W.length = 0;
        return false;
      }
    this.crossing = true;
    return true;
  }

  /** Lays the next stretch of a way over; once it is all laid, waits for the world to turn. */
  private layOn(c: WispCursor, spawn: Spawn): boolean {
    const W = this.way;
    const n = Math.min(LAY, this.free, (W.length - this.laid) / 3);
    for (let k = 0; k < n; k++) {
      const o = this.laid + k * 3;
      spawn(W[o], W[o + 1], W[o + 2]);
    }
    if (n > 0) {
      const o = this.laid + (n - 1) * 3;
      if (o >= 3) c.heading = Math.atan2(W[o] - W[o - 3], W[o + 2] - W[o - 1]);
      c.x = W[o];
      c.y = W[o + 1];
      c.z = W[o + 2];
      this.laid += n * 3;
    } else if (!Number.isNaN(this.expect.x)) {
      c.x = this.expect.x;
      c.z = this.expect.z;
    }
    this.leave(c);
    return true;
  }

  /** The next pattern starts exactly where this one ends (`Wisps` adds a gap of its own). */
  private leave(c: WispCursor): void {
    const g = Config.wisps.gap;
    this.expect.x = c.x;
    this.expect.z = c.z;
    c.x -= Math.sin(c.heading) * g;
    c.z -= Math.cos(c.heading) * g;
  }

  // --- Along the ground ------------------------------------------------------------------------

  private floor(x: number, z: number, alt: number): number {
    return Math.max(this.L.flightGround(x, z), Config.world.waterLevel) + alt;
  }

  /** The next height: toward `alt` over the ground, already rising for a hill further on. */
  private ease(x: number, z: number, fx: number, fz: number, y: number, alt: number): number {
    let want = this.floor(x, z, alt);
    for (const a of [30, 60, 100])
      want = Math.max(want, this.floor(x + fx * a, z + fz * a, alt) - a * 0.28);
    return y + clamp(want - y, -5, Config.wisps.maxRise * 0.85);
  }

  /** A long curve: `swing` rad to one side and back through to the other. */
  private curve(c: WispCursor, heading: number, n: number, swing: number, alt: number): void {
    const sp = Config.wisps.spacing;
    let { x, y, z } = c;
    let h = c.heading;
    for (let i = 1; i <= n; i++) {
      h += clamp(angleDelta(h, heading + swing * Math.sin((i / n) * Math.PI * 2)), -0.2, 0.2);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y = this.ease(x, z, Math.sin(h), Math.cos(h), y, alt);
      this.pts.push(x, y, z);
    }
  }

  /** Down the long river this side of the valley, from bank to bank. */
  private river(c: WispCursor, rand: () => number): boolean {
    const L = this.L;
    const k = Math.abs(nearest(c.x, 0)) < AROUND / 4 ? 0 : 1;
    const off = nearest(L.longX(k, c.z), c.x) - c.x;
    if (Math.abs(off) > 190) return false;
    const sp = Config.wisps.spacing;
    this.pts.length = 0;
    let { x, y, z } = c;
    let h = c.heading;
    const amp = (6 + rand() * 12) * (rand() < 0.5 ? -1 : 1);
    const n = 15;
    const skim = 5.5 + rand() * 4;
    for (let i = 1; i <= n; i++) {
      const a = z + this.dir * 45;
      const to = nearest(L.longX(k, a), x) + amp * Math.sin((i / n) * Math.PI * 2);
      h += clamp(angleDelta(h, Math.atan2(to - x, this.dir * 45)), -0.2, 0.2);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y = this.ease(x, z, Math.sin(h), Math.cos(h), y, skim);
      this.pts.push(x, y, z);
    }
    return true;
  }

  /** Off along a river that runs round the valley, a good part of the way: the land rolls by. */
  private round(c: WispCursor, rand: () => number): boolean {
    const L = this.L;
    const j = L.hoopNear(c.z + this.dir * 110);
    const ahead = (L.hoopZ(j, c.x) - c.z) * this.dir;
    if (ahead < 40 || ahead > 230) return false;
    const sp = Config.wisps.spacing;
    const side = rand() < 0.5 ? -1 : 1;
    this.pts.length = 0;
    let { x, y, z } = c;
    let h = c.heading;
    const n = 26 + Math.floor(rand() * 10);
    for (let i = 1; i <= n; i++) {
      const on = Math.abs(L.hoopZ(j, x) - z) < 70;
      const want = on
        ? Math.atan2(side * 45, L.hoopZ(j, x + side * 45) - z)
        : this.dir > 0
          ? 0
          : Math.PI;
      h += clamp(angleDelta(h, want), -0.24, 0.24);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y = this.ease(x, z, Math.sin(h), Math.cos(h), y, 7.5);
      this.pts.push(x, y, z);
    }
    return true;
  }

  /** The run in to a journey's light, from near enough: onto it, through it and a little on. */
  private home(c: WispCursor): boolean {
    const R = this.lean.route;
    if (!R || this.lean.threaded) return false;
    const ex = R[R.length - 2];
    const ez = R[R.length - 1];
    if (Math.hypot(ex - c.x, ez - c.z) > 420) return false;
    const sp = Config.wisps.spacing;
    this.pts.length = 0;
    let { x, y, z } = c;
    let h = c.heading;
    let past = 0;
    for (let i = 0; i < 46 && past < 4; i++) {
      const d = Math.hypot(ex - x, ez - z);
      if (past || d < sp) past++;
      else h += clamp(angleDelta(h, Math.atan2(ex - x, ez - z)), -0.22, 0.22);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y = this.ease(x, z, Math.sin(h), Math.cos(h), y, 8);
      this.pts.push(x, y, z);
    }
    return past > 0;
  }

  /** Spawn the planned wisps if they all keep over the soft ground, and move the cursor on. */
  private commit(c: WispCursor, spawn: Spawn): boolean {
    const P = this.pts;
    if (P.length > this.free * 3) P.length = this.free * 3;
    if (P.length < 6) return false;
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    for (let k = 0; k < P.length; k += 3) {
      const mx = (px + P[k]) / 2;
      const mz = (pz + P[k + 2]) / 2;
      if ((py + P[k + 1]) / 2 < this.floor(mx, mz, LIFT - 1.5)) return false;
      if (P[k + 1] < this.floor(P[k], P[k + 2], LIFT)) return false;
      px = P[k];
      py = P[k + 1];
      pz = P[k + 2];
    }
    for (let k = 0; k < P.length; k += 3) spawn(P[k], P[k + 1], P[k + 2]);
    const n = P.length - 3;
    c.heading = Math.atan2(P[n] - P[n - 3], P[n + 2] - P[n - 1]);
    c.x = P[n];
    c.y = P[n + 1];
    c.z = P[n + 2];
    this.leave(c);
    return true;
  }
}

const p = { x: 0, y: 0, z: 0 };
