import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp } from '../../core/math';
import { GoalLean } from '../goal';
import type { WispCursor, WispPlanner } from '../Wisps';
import { orbitRadius } from './gravity';
import type { Body, Moon, OrbitLayout, Ring } from './OrbitLayout';

type Spawn = (x: number, y: number, z: number) => void;

/** How far (m) a planned path keeps from anything solid, and from the ice beside the lane. */
const MARGIN = 9;
const ICE_MARGIN = 3;
/** The lowest a ribbon goes over the glowing deck (dipping into it is the bird's own idea). */
const SKIM = 9;
/** Most a path turns, and tips up or down, per wisp (rad): easy to follow at this speed. */
const TURN = 0.21;
const TIP = 0.12;
/** Steepest a ribbon climbs and dives (rad). */
const RISE = 0.55;
const FALL = 0.66;
/** Headings to try for a glide, relative to the trend (rad). */
const TURNS = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.5, -1.5];

/**
 * Quiet Orbit's wisp patterns: ribbons through open space, free to climb and dive. Through a
 * garden ring along its axis; round a small moon on a tilted orbit (its pull does the rest);
 * down the clear lane of the ice river; a long plunge to skim the glowing deck and soar back
 * up; a slow corkscrew; and wide easy glides between. Every path is planned whole and checked
 * clear of everything solid before a wisp is laid. There are no updrafts here, so it never
 * hands over to the generic patterns while a glide fits.
 */
export class OrbitPlanner implements WispPlanner {
  /** Ribbons here rise and fall far more than elsewhere. */
  readonly reanchorHeight = 340;
  readonly expireBeyond = 1600;
  readonly loops = true;
  /** At this pace a wisp has less time to drift over: it starts sooner and comes faster. */
  readonly magnet = 1.6;
  private intro = 0;
  private readonly pts: number[] = [];
  private free = 0;
  private lastBody: Body | null = null;
  private sincePlunge = 0;
  private sinceHelix = 0;
  private sinceRiver = 9;
  private trendX = 0;
  private trendZ = 1;
  private readonly expect = { x: NaN, z: NaN };
  private readonly found: Body[] = [];
  private lean = new GoalLean();
  // The pen: where the path being planned has got to, and which way it points.
  private x = 0;
  private y = 0;
  private z = 0;
  private h = 0;
  private p = 0;
  /** How the last path laid was tipped, so the next carries on from it. */
  private tip = 0;

  constructor(private readonly L: OrbitLayout) {}

  setGoal(lean: GoalLean): void {
    this.lean = lean;
  }

  pattern(c: WispCursor, rand: () => number, spawn: Spawn, free: number): boolean {
    this.free = free;
    if (Math.abs(c.x - this.expect.x) + Math.abs(c.z - this.expect.z) > 1) {
      this.trendX = Math.sin(c.heading);
      this.trendZ = Math.cos(c.heading);
      this.tip = 0;
    }
    const goal = this.lean.heading(c.x, c.z);
    if (goal !== null) {
      this.trendX = Math.sin(goal);
      this.trendZ = Math.cos(goal);
    }
    const base = Math.atan2(this.trendX, this.trendZ);

    // The opening: through the garden ring, then down and round the little moon beyond.
    if (this.intro === 0) {
      this.intro = 1;
      this.begin(c);
      this.thread(this.L.homeRing);
      if (this.commit(c, spawn)) return true;
    } else if (this.intro === 1) {
      this.intro = 2;
      if (
        goal === null &&
        this.trySwing(c, this.L.homeMoon, base, 2.4, 0.5) &&
        this.commit(c, spawn)
      )
        return true;
    }

    if (goal !== null && this.runIn(c, goal) && this.commit(c, spawn)) return true;

    this.sincePlunge++;
    this.sinceHelix++;
    this.sinceRiver++;
    const ahead = this.bodyAhead(c, base, goal !== null ? 0.4 : 0.75);
    if (ahead?.kind === 'ring') {
      this.begin(c);
      this.thread(ahead);
      if (this.commit(c, spawn)) {
        this.lastBody = ahead;
        return true;
      }
    }
    if (ahead?.kind === 'moon' && goal === null) {
      const want = 1.7 + 1.5 * rand();
      if (this.trySwing(c, ahead, base, want, (rand() - 0.5) * 1.6) && this.commit(c, spawn)) {
        this.lastBody = ahead;
        return true;
      }
    }
    if (this.sinceRiver > 2 && this.riverRun(c, base, goal !== null) && this.commit(c, spawn)) {
      this.sinceRiver = 0;
      return true;
    }
    if (this.sincePlunge > 3 && c.y > 90 && rand() < 0.5) {
      for (const turn of TURNS.slice(0, 5)) {
        this.plunge(c, base + turn);
        if (this.commit(c, spawn)) {
          this.sincePlunge = 0;
          return true;
        }
      }
    }
    if (this.sinceHelix > 4 && c.y > 80 && rand() < 0.5) {
      this.helix(c, base, rand() < 0.5 ? -1 : 1);
      if (this.commit(c, spawn)) {
        this.sinceHelix = 0;
        return true;
      }
    }
    const sway = goal !== null ? 0.1 : 0.16 + 0.16 * rand();
    const phase = rand() < 0.5 ? 0 : Math.PI;
    const height = 90 + 170 * rand();
    for (const lift of [0, 70, -70])
      for (const turn of TURNS) {
        this.glide(c, base + turn, clamp(height + lift, 60, 330), sway, phase);
        if (this.commit(c, spawn)) return true;
      }
    return false;
  }

  // --- The pen ------------------------------------------------------------------------------

  private begin(c: WispCursor): void {
    this.pts.length = 0;
    this.x = c.x;
    this.y = c.y;
    this.z = c.z;
    this.h = c.heading;
    this.p = this.tip;
  }

  /** One wisp on: turn and tip toward the wanted heading and pitch, no faster than a bird can. */
  private step(heading: number, pitch: number): void {
    const sp = Config.orbit.wispSpacing;
    this.h += clamp(angleDelta(this.h, heading), -TURN, TURN);
    this.p += clamp(clamp(pitch, -FALL, RISE) - this.p, -TIP, TIP);
    const cp = Math.cos(this.p);
    this.x += Math.sin(this.h) * cp * sp;
    this.y += Math.sin(this.p) * sp;
    this.z += Math.cos(this.h) * cp * sp;
    this.pts.push(this.x, this.y, this.z);
  }

  /** The pitch that brings the path onto height y smoothly. */
  private toHeight(y: number): number {
    return Math.atan2(y - this.y, 95);
  }

  /** Steer to a point (x, y, z) until it is reached or passed, at most `n` wisps. */
  private to(x: number, y: number, z: number, n: number): void {
    const sp = Config.orbit.wispSpacing;
    for (let i = 0; i < n; i++) {
      const dx = x - this.x;
      const dz = z - this.z;
      const flat = Math.hypot(dx, dz);
      if (flat < sp * 0.7) return;
      if (i > 0 && dx * Math.sin(this.h) + dz * Math.cos(this.h) < 0 && flat < sp * 3) return;
      this.step(Math.atan2(dx, dz), Math.atan2(y - this.y, Math.max(flat, sp)) * 1.15);
    }
  }

  // --- Patterns -----------------------------------------------------------------------------

  /** Through a garden ring: line up with its axis, straight through the middle, and out. */
  private thread(R: Ring): void {
    let ax = Math.sin(R.yaw);
    let az = Math.cos(R.yaw);
    // Along the axis whichever way leads on from here.
    if ((R.x - this.x) * ax + (R.z - this.z) * az < 0) {
      ax = -ax;
      az = -az;
    }
    // Only as far out as leaves room: from closer in, straight at the middle.
    const along = (R.x - this.x) * ax + (R.z - this.z) * az;
    if (along > 230) this.to(R.x - ax * 150, R.y, R.z - az * 150, 30);
    this.to(R.x, R.y, R.z, 14);
    const out = Math.atan2(ax, az);
    for (let i = 0; i < 4; i++) this.step(out, this.toHeight(R.y));
  }

  /** Round a moon on a tilted orbit, about `want` radians, passing it on the side it lies to. */
  private trySwing(c: WispCursor, m: Moon, base: number, want: number, tilt: number): boolean {
    this.begin(c);
    const side = angleDelta(base, Math.atan2(m.x - c.x, m.z - c.z)) > 0 ? -1 : 1;
    const R0 = orbitRadius(m.r);
    let turned = 0;
    for (let i = 0; i < 40 && turned < want; i++) {
      const dx = this.x - m.x;
      const dz = this.z - m.z;
      const d = Math.hypot(dx, dz);
      const tang = Math.atan2(dx, dz) + (side * Math.PI) / 2;
      const heading = tang + clamp((d - R0) / 60, -0.9, 0.9) * side;
      const before = this.h;
      // The orbit's tilt: over one side of the moon, under the other.
      const y = m.y + tilt * m.r * Math.sin(turned * 1.3);
      this.step(heading, this.toHeight(Math.max(y, Config.orbit.deck + SKIM + 6)));
      if (d < R0 * 1.7) turned += Math.abs(angleDelta(before, this.h));
    }
    return turned >= Math.min(want, 1.2);
  }

  /** Down the clear lane of the river of ice, if it runs close ahead and roughly our way. */
  private riverRun(c: WispCursor, base: number, onWay: boolean): boolean {
    const L = this.L;
    const px = c.x + Math.sin(base) * 170;
    const pz = c.z + Math.cos(base) * 170;
    if (Math.abs(L.lane(px, pz)) > 150) return false;
    let along = L.laneYaw;
    if (Math.abs(angleDelta(base, along)) > Math.PI / 2) along += Math.PI;
    if (Math.abs(angleDelta(base, along)) > (onWay ? 0.6 : 1.1)) return false;
    this.begin(c);
    let inLane = 0;
    for (let i = 0; i < 28; i++) {
      const d = L.lane(this.x, this.z);
      let yaw = L.laneYaw;
      if (Math.abs(angleDelta(this.h, yaw)) > Math.PI / 2) yaw += Math.PI;
      // Aim along it and in toward its middle, more the farther out.
      const pull = clamp(d / 55, -1.3, 1.3);
      const hx = Math.sin(yaw) - L.gx * pull;
      const hz = Math.cos(yaw) - L.gz * pull;
      this.step(Math.atan2(hx, hz), this.toHeight(L.laneY(this.x, this.z)));
      if (Math.abs(d) < Config.orbit.iceLane) inLane++;
      if (onWay && Math.abs(angleDelta(base, this.h)) > 1) break;
    }
    return inLane >= 7;
  }

  /** A long dive to the glowing deck, a skim along it, and a soaring climb back out. */
  private plunge(c: WispCursor, heading: number): void {
    this.begin(c);
    const low = Config.orbit.deck + SKIM;
    const top = clamp(c.y * 0.5 + 120, 150, 260);
    for (let i = 0; i < 18 && this.y > low + 5; i++)
      this.step(heading, Math.max(-FALL, Math.atan2(low - this.y, 70)));
    const flat = this.pts.length / 3 + 5;
    while (this.pts.length / 3 < flat) this.step(heading, this.toHeight(low));
    for (let i = 0; i < 14 && this.y < top - 8; i++)
      this.step(heading, Math.min(RISE, this.toHeight(top) * 1.6));
  }

  /** A slow corkscrew round the way ahead: one turn and a quarter, wide enough to ride. */
  private helix(c: WispCursor, heading: number, spin: number): void {
    this.begin(c);
    for (let i = 0; i < 2; i++) this.step(heading, 0);
    const sp = Config.orbit.wispSpacing;
    const { x, y, z } = this;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const n = 17;
    for (let i = 1; i <= n; i++) {
      const a = (i / n) * Math.PI * 2.5;
      // Grows in from nothing, so it leaves the straight smoothly.
      const r = 19 * Math.min(1, i / 5);
      const lat = Math.sin(a) * r * spin;
      this.pts.push(
        x + fx * sp * i + fz * lat,
        y + (1 - Math.cos(a)) * r,
        z + fz * sp * i - fx * lat,
      );
    }
    const P = this.pts;
    this.p = Math.atan2(P[P.length - 2] - P[P.length - 5], sp);
  }

  /** An easy run along `heading` to a new height, swaying. */
  private glide(c: WispCursor, heading: number, height: number, sway: number, phase: number): void {
    this.begin(c);
    const n = 12;
    for (let i = 0; i < n; i++)
      this.step(
        heading + sway * Math.cos((i / n) * Math.PI * 2 + phase) * 1.6,
        clamp(this.toHeight(height), -0.45, 0.4),
      );
  }

  /** The last stretch of a journey: through the ring it leads to, or its light beside a moon. */
  private runIn(c: WispCursor, goal: number): boolean {
    const R = this.lean.route;
    const left = this.lean.endDist(c.x, c.z);
    if (!R || left > 620) return false;
    const ex = R[R.length - 2];
    const ez = R[R.length - 1];
    let at: Body | null = null;
    for (const b of this.L.bodiesNear(ex, ez, 120, this.found))
      if (Math.hypot(b.x - ex, b.z - ez) < 110) at = b;
    this.begin(c);
    if (at?.kind === 'ring') {
      this.lastBody = at;
      this.thread(at);
      return true;
    }
    if (left > 420) return false;
    this.to(ex, at ? at.y : c.y, ez, 26);
    for (let i = 0; i < 3; i++) this.step(this.h, 0);
    return Math.abs(angleDelta(c.heading, goal)) < 2.6;
  }

  /** The nearest ring or moon ahead (within `cone` of the trend), but not the last one flown. */
  private bodyAhead(c: WispCursor, base: number, cone: number): Body | null {
    let best: Body | null = null;
    let bd = Infinity;
    const fx = c.x + Math.sin(base) * 330;
    const fz = c.z + Math.cos(base) * 330;
    for (const b of this.L.bodiesNear(fx, fz, 330, this.found)) {
      if ((b.kind !== 'ring' && b.kind !== 'moon') || b === this.lastBody) continue;
      const d = Math.hypot(b.x - c.x, b.z - c.z);
      if (d < 130 || d > 700) continue;
      if (Math.abs(angleDelta(base, Math.atan2(b.x - c.x, b.z - c.z))) > cone) continue;
      // A ring is worth going a little farther for.
      const score = b.kind === 'ring' ? d * 0.6 : d;
      if (score < bd) {
        bd = score;
        best = b;
      }
    }
    return best;
  }

  // --- Checking and laying it ---------------------------------------------------------------

  /** Whether the whole planned polyline keeps clear of everything solid and within the sky. */
  private pathClear(c: WispCursor): boolean {
    const P = this.pts;
    const L = this.L;
    const low = Config.orbit.deck + SKIM - 3;
    const high = Config.world.waterLevel + Config.orbit.ceiling - 30;
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    for (let k = 0; k < P.length; k += 3) {
      if (P[k + 1] < low || P[k + 1] > high) return false;
      const steps = Math.ceil(Math.hypot(P[k] - px, P[k + 1] - py, P[k + 2] - pz) / 7);
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        const x = lerp(px, P[k], f);
        const y = lerp(py, P[k + 1], f);
        const z = lerp(pz, P[k + 2], f);
        if (L.dist(x, y, z, 20) < MARGIN || L.iceDist(x, y, z) < ICE_MARGIN) return false;
      }
      px = P[k];
      py = P[k + 1];
      pz = P[k + 2];
    }
    // And room beyond its end for the next path to turn away in.
    const n = P.length - 3;
    for (let s = 1; s <= 4; s++) {
      const x = P[n] + (P[n] - P[n - 3]) * s;
      const y = clamp(P[n + 1] + (P[n + 1] - P[n - 2]) * s, low, high);
      const z = P[n + 2] + (P[n + 2] - P[n - 1]) * s;
      if (L.dist(x, y, z, 20) < MARGIN) return false;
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
    // The trend follows slowly, so pattern after pattern leads on rather than round and round.
    const tx = this.trendX * 0.7 + (mx / ml) * 0.3;
    const tz = this.trendZ * 0.7 + (mz / ml) * 0.3;
    const tl = Math.hypot(tx, tz) || 1;
    this.trendX = tx / tl;
    this.trendZ = tz / tl;
    this.expect.x = P[n];
    this.expect.z = P[n + 2];
    const lx = P[n] - P[n - 3];
    const lz = P[n + 2] - P[n - 1];
    c.heading = Math.atan2(lx, lz);
    this.tip = Math.atan2(P[n + 1] - P[n - 2], Math.hypot(lx, lz));
    // Wisps adds a gap along the heading after each pattern: step back by it so the next
    // pattern starts exactly at this one's last wisp.
    c.x = P[n] - Math.sin(c.heading) * Config.wisps.gap;
    c.y = P[n + 1];
    c.z = P[n + 2] - Math.cos(c.heading) * Config.wisps.gap;
    c.clear = clamp(
      c.y - Config.orbit.deck,
      Config.wisps.cruiseClearance,
      Config.wisps.maxClearance,
    );
    return true;
  }
}
