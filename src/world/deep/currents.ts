import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp, smoothstep } from '../../core/math';
import type { FlightInput, FlightState } from '../../player/FlightModel';
import { hash2 } from '../noise';
import { Cells, type DeepLayout, type Site } from './DeepLayout';

/** m between a stream's points. */
const STEP = 12;
/** Points either side of a wall stream's middle it is traced to, and the fewest one may have. */
const HALF = 24;
const LEAST = 17;
/** Most a stream bends per point (rad): a circle of ~100 m, easily held at a stream's pace. */
const BEND = 0.12;
/** Steepest it climbs or sinks (rise per metre). */
const STEEP = 0.5;
/** How far under a wall's foot, on the land's noise, its stream runs: in open water beside it. */
const OFF = 0.035;
/** m a gate stream runs before its arch and after it. */
const GATE = [168, 156] as const;
/** The opening's: shorter, so it lets the bird go well before the first leap. */
const HOME_GATE = [120, 36] as const;

/** A current: points along its middle (x, y, z), `STEP` m apart along the ground. */
export interface Stream {
  readonly pts: Float32Array;
  readonly n: number;
  /** A circle on the ground that holds all of it. */
  readonly x: number;
  readonly z: number;
  readonly reach: number;
  /** 0..1, its own number. */
  readonly seed: number;
}

/** Where a point lies on a stream (`Currents.locate`). */
export interface Along {
  /** Points along it (whole and part). */
  at: number;
  /** m from its middle. */
  d: number;
}

/** The point `at` (in points) along a stream, into `out`. */
export function streamPoint(s: Stream, at: number, out: { x: number; y: number; z: number }): void {
  const t = clamp(at, 0, s.n - 1.001);
  const i = Math.floor(t);
  const f = t - i;
  const P = s.pts;
  const k = i * 3;
  out.x = lerp(P[k], P[k + 3], f);
  out.y = lerp(P[k + 1], P[k + 4], f);
  out.z = lerp(P[k + 2], P[k + 5], f);
}

/** The point of a stream nearest (x, y, z), into `out`. */
export function locate(s: Stream, x: number, y: number, z: number, out: Along): Along {
  const P = s.pts;
  let best = Infinity;
  for (let i = 0; i < s.n - 1; i++) {
    const k = i * 3;
    const ax = P[k + 3] - P[k];
    const ay = P[k + 4] - P[k + 1];
    const az = P[k + 5] - P[k + 2];
    const px = x - P[k];
    const py = y - P[k + 1];
    const pz = z - P[k + 2];
    const f = clamp((px * ax + py * ay + pz * az) / (ax * ax + ay * ay + az * az), 0, 1);
    const d = (px - ax * f) ** 2 + (py - ay * f) ** 2 + (pz - az * f) ** 2;
    if (d < best) {
      best = d;
      out.at = i + f;
    }
  }
  out.d = Math.sqrt(best);
  return out;
}

/**
 * Whalesong Deep's currents (pure): streams that run along the foot of its walls, half way up
 * them, winding as the wall does and slowly rising and sinking, and through its reef arches.
 * Each is a line of points checked clear of everything, and flows from its first to its last.
 */
export class Currents {
  private readonly walls: Cells<Stream | null>;
  private readonly gates: Cells<Stream | null>;

  constructor(private readonly L: DeepLayout) {
    this.walls = new Cells((i, j) => this.wall(i, j));
    this.gates = new Cells((i, j) => {
      const s = L.siteAt(i, j);
      return s && s.kind === 'arch' ? this.gate(s) : null;
    });
  }

  /** The streams that come within `radius` of (x, z), into `out` (cleared first). */
  near(x: number, z: number, radius: number, out: Stream[]): Stream[] {
    out.length = 0;
    this.gather(this.walls, Config.deep.currentCell, 420, x, z, radius, out);
    this.gather(this.gates, Config.deep.cell, 320, x, z, radius, out);
    return out;
  }

  private gather(
    cells: Cells<Stream | null>,
    size: number,
    stray: number,
    x: number,
    z: number,
    radius: number,
    out: Stream[],
  ): void {
    const R = radius + stray;
    const i1 = Math.round((x + R) / size);
    const j1 = Math.round((z + R) / size);
    for (let j = Math.round((z - R) / size); j <= j1; j++)
      for (let i = Math.round((x - R) / size); i <= i1; i++) {
        const s = cells.get(i, j);
        if (s && Math.hypot(s.x - x, s.z - z) < radius + s.reach) out.push(s);
      }
  }

  /** Room for a stream round (x, y, z): nothing solid, no bell, no whale's way in it. */
  private open(x: number, y: number, z: number): boolean {
    const L = this.L;
    const r = Config.deep.currentRadius;
    return (
      y < Config.deep.surface - 13 &&
      y - L.height(x, z) > r + 2.5 &&
      L.groundDist(x, y, z) > r + 1.5 &&
      L.siteDist(x, y, z, 12) > r + 0.5 &&
      L.jellyDist(x, y, z) > r &&
      L.podPathDist(x, y, z) > r + 4
    );
  }

  /** A stream beside a wall: a line on which the land's noise holds one value, just off it. */
  private wall(ci: number, cj: number): Stream | null {
    const D = Config.deep;
    const L = this.L;
    const h = (n: number): number => hash2(ci - 57, cj + 91, L.seed + 1100 + n);
    if (h(0) > D.currents) return null;
    for (let k = 0; k < 5; k++) {
      const upper = h(10 + k) < 0.55;
      const iso = (upper ? D.upperWall[0] : D.lowerWall[0]) - OFF;
      let x = (ci + h(20 + k) - 0.5) * D.currentCell;
      let z = (cj + h(30 + k) - 0.5) * D.currentCell;
      // Downhill or up on the noise to that value.
      let off = 1;
      for (let i = 0; i < 9; i++) {
        off = L.lay(x, z) - iso;
        if (Math.abs(off) < 0.004) break;
        this.slope(x, z);
        const go = clamp(-off / this.gl, -60, 60);
        x += this.gx * go;
        z += this.gz * go;
      }
      if (Math.abs(off) > 0.012) continue;
      if (Math.max(Math.abs(x / D.currentCell - ci), Math.abs(z / D.currentCell - cj)) > 0.75)
        continue;
      const s = this.trace(x, z, iso, upper, h(40 + k), h(50 + k));
      if (s) return s;
    }
    return null;
  }

  /** The noise's gradient at (x, z): its way (unit) and steepness. */
  private gx = 0;
  private gz = 1;
  private gl = 1;
  private slope(x: number, z: number): void {
    const e = 9;
    const L = this.L;
    const gx = (L.lay(x + e, z) - L.lay(x - e, z)) / (2 * e);
    const gz = (L.lay(x, z + e) - L.lay(x, z - e)) / (2 * e);
    this.gl = Math.max(Math.hypot(gx, gz), 1e-4);
    this.gx = gx / this.gl;
    this.gz = gz / this.gl;
  }

  private trace(
    x0: number,
    z0: number,
    iso: number,
    upper: boolean,
    n: number,
    m: number,
  ): Stream | null {
    const D = Config.deep;
    const L = this.L;
    const flow = m < 0.5 ? 1 : -1;
    // Its height: about half way up the wall, wandering, never low over the land beside it.
    const mid = upper ? lerp(D.terrace, D.reef, 0.52) : lerp(D.abyss, D.terrace, 0.6);
    const high = (i: number): number =>
      mid + 17 * Math.sin((i * STEP) / 74 + n * 40) + 9 * Math.sin((i * STEP) / 163 + m * 40);
    const side = (dir: 1 | -1): number[] => {
      const out: number[] = [];
      let x = x0;
      let z = z0;
      this.slope(x, z);
      let way = Math.atan2(this.gz * dir, -this.gx * dir);
      for (let i = 1; i <= HALF; i++) {
        this.slope(x, z);
        // Along the wall, leaning back to its line as far as the stream has left it.
        const off = clamp((L.lay(x, z) - iso) / this.gl / 40, -0.8, 0.8);
        const tx = this.gz * dir - this.gx * off;
        const tz = -this.gx * dir - this.gz * off;
        way += clamp(angleDelta(way, Math.atan2(tx, tz)), -BEND, BEND);
        x += Math.sin(way) * STEP;
        z += Math.cos(way) * STEP;
        out.push(x, z);
      }
      return out;
    };
    const on = side(flow);
    const back = side(-flow as 1 | -1);
    const line: number[] = [];
    for (let i = HALF - 1; i >= 0; i--) line.push(back[i * 2], 0, back[i * 2 + 1]);
    line.push(x0, 0, z0);
    for (let i = 0; i < HALF; i++) line.push(on[i * 2], 0, on[i * 2 + 1]);
    for (let i = 0; i < line.length / 3; i++) line[i * 3 + 1] = high(i);
    return this.finish(line, HALF, LEAST, n);
  }

  /** A stream through an arch, along its way through, low over the reef before and after it. */
  private gate(s: Site): Stream | null {
    const flow = s.home || s.n < 0.5 ? 1 : -1;
    const ax = Math.sin(s.yaw) * flow;
    const az = Math.cos(s.yaw) * flow;
    const [before, after] = s.home ? HOME_GATE : GATE;
    const line: number[] = [];
    const bend = (s.n - 0.5) * 60;
    const n0 = Math.round(before / STEP);
    const n1 = Math.round(after / STEP);
    for (let i = -n0; i <= n1; i++) {
      const a = i * STEP;
      // Straight through the arch, bending away once it is clear of it.
      const lat = bend * (Math.max(0, Math.abs(a) - 48) / 120) ** 2;
      const x = s.x + ax * a + az * lat;
      const z = s.z + az * a - ax * lat;
      const far = smoothstep(18, 80, Math.abs(a));
      line.push(x, lerp(s.y + 15.5, this.L.height(x, z) + 19, far), z);
    }
    return this.finish(line, n0, s.home ? 10 : 14, s.n);
  }

  /** Smooth a line's height, lift it off the land, and keep what is open round its middle. */
  private finish(line: number[], mid: number, least: number, seed: number): Stream | null {
    const L = this.L;
    const n = line.length / 3;
    const land = new Float64Array(n);
    for (let i = 0; i < n; i++)
      land[i] = L.height(line[i * 3], line[i * 3 + 2]) + Config.deep.currentRadius + 5;
    // It begins to rise well before the land does.
    const low = land.map((_, i) => {
      let top = -Infinity;
      for (let k = Math.max(0, i - 5); k <= Math.min(n - 1, i + 5); k++)
        top = Math.max(top, land[k] - Math.abs(k - i) * STEP * 0.32);
      return top;
    });
    for (let pass = 0; pass < 14; pass++) {
      for (let i = 0; i < n; i++) line[i * 3 + 1] = Math.max(line[i * 3 + 1], low[i]);
      for (let i = 1; i < n - 1; i++)
        line[i * 3 + 1] = line[i * 3 + 1] * 0.5 + (line[i * 3 - 2] + line[i * 3 + 4]) * 0.25;
    }
    // Nor does it climb or bend more than a bird swept along can follow.
    const ok = (i: number): boolean => {
      const k = i * 3;
      if (!this.open(line[k], line[k + 1], line[k + 2])) return false;
      if (i === 0 || i === n - 1) return true;
      if (Math.abs(line[k + 4] - line[k - 2]) > STEP * 2 * STEEP) return false;
      const was = Math.atan2(line[k] - line[k - 3], line[k + 2] - line[k - 1]);
      const now = Math.atan2(line[k + 3] - line[k], line[k + 5] - line[k + 2]);
      return Math.abs(angleDelta(was, now)) < BEND * 1.4;
    };
    if (!ok(mid)) return null;
    let a = mid;
    let b = mid;
    while (a > 0 && ok(a - 1)) a--;
    while (b < n - 1 && ok(b + 1)) b++;
    const count = b - a + 1;
    if (count < least) return null;
    const pts = Float32Array.from(line.slice(a * 3, (b + 1) * 3));
    let x = 0;
    let z = 0;
    for (let i = 0; i < count; i++) {
      x += pts[i * 3] / count;
      z += pts[i * 3 + 2] / count;
    }
    let reach = 0;
    for (let i = 0; i < count; i++)
      reach = Math.max(reach, Math.hypot(pts[i * 3] - x, pts[i * 3 + 2] - z));
    return { pts, n: count, x, z, reach, seed };
  }
}

/**
 * Riding a current (pure, unit-tested). A bird that comes into a stream going roughly its way is
 * taken along: over about a second the stream has the stick, gathers the bird up to well over
 * its own pace, and steers it down its middle, while the stick still moves the bird about
 * within. Steering firmly against it for a moment lets go, and so does the stream's end, so
 * nobody is ever stuck.
 */
export class Drift {
  /** The stream that has the bird. */
  stream: Stream | null = null;
  /** 0..1: how far it has the stick. */
  hold = 0;
  /** Seconds in it. */
  time = 0;
  /** Seconds the stick has asked to leave. */
  private away = 0;
  /** The stream that last let go: it doesn't catch again until the bird is clear of it. */
  private spent: Stream | null = null;
  private readonly found: Stream[] = [];
  private readonly here: Along = { at: 0, d: 0 };
  private readonly aim = { x: 0, y: 0, z: 0 };
  private readonly mid = { x: 0, y: 0, z: 0 };

  /** Out of any stream (a new flight). */
  reset(): void {
    this.stream = this.spent = null;
    this.hold = this.time = this.away = 0;
  }

  /** Advance one step, steering through `input`. True on the step a stream catches the bird. */
  step(s: FlightState, input: FlightInput, C: Currents, dt: number): boolean {
    let caught = false;
    if (!this.stream) {
      if (!this.catch(s, C)) return false;
      caught = true;
    }
    this.ride(s, input, this.stream!, dt);
    return caught;
  }

  private catch(s: FlightState, C: Currents): boolean {
    const D = Config.deep;
    const r = D.currentRadius + D.currentCatch;
    const cp = Math.cos(s.pitch);
    let near = false;
    for (const st of C.near(s.x, s.z, r, this.found)) {
      const a = locate(st, s.x, s.y, s.z, this.here);
      if (st === this.spent) {
        near = a.d < r * 2;
        continue;
      }
      // Too near its end to be worth it, or the bird is only crossing it.
      if (a.d > r || a.at > st.n - 7 || s.trick.kind === 'dive') continue;
      this.tangent(st, a.at);
      const { x, y, z } = this.aim;
      const along = Math.sin(s.yaw) * cp * x + Math.sin(s.pitch) * y + Math.cos(s.yaw) * cp * z;
      if (along < D.currentAlong) continue;
      this.stream = st;
      this.hold = this.time = this.away = 0;
      return true;
    }
    if (!near) this.spent = null;
    return false;
  }

  /** The stream's way at `at` (unit), into `aim`. */
  private tangent(st: Stream, at: number): void {
    const i = Math.min(Math.floor(at), st.n - 2) * 3;
    const P = st.pts;
    const x = P[i + 3] - P[i];
    const y = P[i + 4] - P[i + 1];
    const z = P[i + 5] - P[i + 2];
    const l = Math.hypot(x, y, z) || 1;
    this.aim.x = x / l;
    this.aim.y = y / l;
    this.aim.z = z / l;
  }

  private ride(s: FlightState, input: FlightInput, st: Stream, dt: number): void {
    const D = Config.deep;
    const F = Config.flight;
    const a = locate(st, s.x, s.y, s.z, this.here);
    const left = (st.n - 1 - a.at) * STEP;
    if (left < STEP * 1.5 || a.d > D.currentRadius * 3.2 || s.trick.kind === 'dive') {
      this.release();
      return;
    }
    this.time += dt;
    this.hold = Math.min(1, this.hold + dt / D.currentTime);
    // It lets go gently: over its last stretch the bird has more and more of the stick.
    const w = smoothstep(0, 1, this.hold) * smoothstep(0, 60, left);
    // Aim at a point a moment ahead on it, the stick moving that point about in the stream.
    streamPoint(st, a.at, this.mid);
    streamPoint(st, a.at + (Math.max(s.speed, 16) * D.currentLead) / STEP, this.aim);
    const mx = clamp(input.steerX, -1, 1);
    const my = clamp(input.steerY, -1, 1);
    const wide = D.currentRadius * D.currentWeave;
    const want = this.steer(s, this.aim.x, this.aim.y, this.aim.z);
    // A firm stick against what the stream itself asks for: following its bend is not leaving,
    // nor is a hand off the stick.
    const against = Math.max(
      Math.abs(mx) > 0.5 ? Math.abs(mx - want.x) : 0,
      Math.abs(my) > 0.5 ? Math.abs(my - want.y) : 0,
    );
    this.away = against > D.currentBreak ? this.away + dt : 0;
    if (this.away > D.currentBreakTime) {
      this.release();
      return;
    }
    const go = this.steer(
      s,
      this.aim.x - Math.cos(s.yaw) * mx * wide,
      this.aim.y + my * wide,
      this.aim.z + Math.sin(s.yaw) * mx * wide,
    );
    input.steerX = lerp(mx, go.x, w);
    input.steerY = lerp(my, go.y, w);
    // The water itself moves: it carries the bird in toward its middle, and on.
    const k = Math.min(1, D.currentHold * w * dt);
    s.x += (this.mid.x - s.x) * k;
    s.y += (this.mid.y - s.y) * k;
    s.z += (this.mid.z - s.z) * k;
    const cruise = F.cruiseSpeed * (s.tune.speed + s.air.speed);
    // (No faster than it can take its own bends.)
    const top = Math.min(
      cruise * (D.currentSpeed + D.currentGain * Math.min(1, this.time / D.currentRamp)),
      D.currentTop,
    );
    if (s.speed < top) s.speed = Math.min(top, s.speed + D.currentPull * w * dt);
  }

  private readonly out = { x: 0, y: 0 };
  /** The stick that brings the bird round onto (x, y, z). */
  private steer(s: FlightState, x: number, y: number, z: number): { x: number; y: number } {
    const F = Config.flight;
    const dx = x - s.x;
    const dz = z - s.z;
    const flat = Math.hypot(dx, dz) || 1;
    // Judged where the turn already under way will have brought the nose: the wings answer softly
    // here, and steering by the heading alone swings from side to side.
    const yaw = s.yaw + s.turnSpring.x * 0.3;
    const err = clamp(angleDelta(yaw, Math.atan2(dx, dz)), -Math.PI / 2, Math.PI / 2);
    // The arc onto a point bends by 2 sin(angle) / distance.
    const rate = (2 * Math.sin(err) * s.speed * Math.cos(s.pitch)) / flat;
    const p = Math.atan2(y - s.y, flat) * 1.2;
    const limit = p > 0 ? F.maxClimb * s.air.climb : F.maxDive * s.air.dive;
    this.out.x = clamp(-rate / (F.maxTurnRate * s.tune.turn * s.air.turn), -1, 1);
    this.out.y = clamp(p / limit, -1, 1);
    return this.out;
  }

  private release(): void {
    this.spent = this.stream;
    this.stream = null;
    this.hold = this.away = 0;
  }
}

/**
 * The water bears the bird up a little: with the stick let go it drifts slowly toward the light,
 * and any hand on the stick has the better of it. Not near the surface, so it never leaps by
 * itself.
 */
export function buoy(s: FlightState, input: FlightInput, dt: number): void {
  const D = Config.deep;
  const idle = 1 - smoothstep(0.04, 0.25, Math.abs(input.steerY));
  const deep = smoothstep(D.surface - 8, D.surface - 8 - D.buoyTop, s.y);
  // Against the lift's own decay this settles at `buoyancy` m/s.
  s.liftVy += D.buoyancy * Config.flight.liftDecay * idle * deep * dt;
}
