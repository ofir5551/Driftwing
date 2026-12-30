import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp } from '../../core/math';
import { GoalLean } from '../goal';
import type { WispCursor, WispPlanner } from '../Wisps';
import { locate, type Along, type Currents, type Stream, streamPoint } from './currents';
import { ARCH_R, HULL, spireRadius, TEMPLE, type DeepLayout, type Site } from './DeepLayout';

type Spawn = (x: number, y: number, z: number) => void;

/** How far (m) a planned path keeps from the ground and landmarks, jellyfish, and whales' ways. */
const MARGIN = 9;
/** ... and more from a wall, along which the bird cuts the ribbon's corners. */
const WALL_MARGIN = 13;
const BELL_MARGIN = 7;
const POD_MARGIN = 13;
/** m under the surface a ribbon stays, unless it means to go out through it. */
const LID = 9;
/** Most a path turns, and tips up or down, per wisp (rad): easy to follow at this pace. */
const TURN = 0.17;
const TIP = 0.115;
/** Steepest a ribbon climbs and dives (rad). */
const RISE = 0.6;
/** ... and up to a leap: a gentle one, the highest are the player's own (a find of the level's). */
const LEAP_RISE = 0.5;
const FALL = 0.72;
/** m over a beacon's foot its last ribbon may run at; over an arch or a temple. */
const LIFTS = [17, 38, 64];
const OVER = [46, 64];
/** How far round to one side it may come at one (rad); at an arch or a temple. */
const ASIDE = [0, 0.7, -0.7];
const WIDE = [0, 0.7, -0.7, 1.4, -1.4];
/** Headings to try for a glide, relative to the trend (rad). */
const TURNS = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.5, -1.5, 2, -2];
/** A leap's arc: m/s up out of the water, and along (what the bird leaves it with). */
const LEAP_UP = 13;
const LEAP_ON = 20;

/**
 * Whalesong Deep's wisp patterns: ribbons that follow the land under the sea, low over the
 * reefs and the kelp, down the walls into the dark and up again; through reef arches and temple
 * naves; round spires, wrecks and houses; in slow corkscrews; and, every so often, up to the
 * light, out through the surface and back in, along the very arc the bird leaps. Every path is
 * planned whole and checked clear of all that is solid, and of the ways the whales swim.
 */
export class DeepPlanner implements WispPlanner {
  readonly reanchorHeight = 340;
  readonly expireBeyond = 1300;
  readonly loops = true;
  private intro = 0;
  private readonly pts: number[] = [];
  /** Wisps at the path's start that may break the surface (a leap), as [from, to). */
  private leapFrom = 0;
  private leapTo = 0;
  private free = 0;
  private lastSite: Site | null = null;
  private sinceLeap = 0;
  private sincePlunge = 0;
  private sinceHelix = 0;
  private sinceRide = 3;
  /** The current the last path was laid down. */
  private riding: Stream | null = null;
  private readonly streams: Stream[] = [];
  private readonly on: Along = { at: 0, d: 0 };
  private readonly mark = { x: 0, y: 0, z: 0 };
  private trendX = 0;
  private trendZ = 1;
  private readonly expect = { x: NaN, z: NaN };
  private readonly found: Site[] = [];
  private lean = new GoalLean();
  // The pen: where the path being planned has got to, and which way it points.
  private x = 0;
  private y = 0;
  private z = 0;
  private h = 0;
  private p = 0;
  /** How the last path laid was tipped, so the next carries on from it. */
  private tip = 0;
  /** No glide goes lower than this (m) while a beacon is near. */
  private least = -Infinity;

  constructor(
    private readonly L: DeepLayout,
    private readonly C: Currents,
  ) {}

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

    // The opening: over the reef and through its arch, out into the air, down into the deep.
    if (this.intro < 3 && goal === null) {
      const act = this.intro++;
      if (act === 0) {
        this.begin(c);
        this.thread(this.L.homeArch);
        if (this.commit(c, spawn)) {
          this.lastSite = this.L.homeArch;
          return true;
        }
      } else if (act === 1) {
        if (this.tryLeap(c, base, spawn)) return true;
      } else if (this.tryPlunge(c, base, spawn)) return true;
    }

    this.least = -Infinity;
    if (goal !== null) {
      if (this.runIn(c, spawn)) return true;
      // Coming up on the beacon: at its height already, not under a wall it stands on top of.
      const R = this.lean.route;
      if (R && this.lean.endDist(c.x, c.z) < 750)
        this.least = this.L.height(R[R.length - 2], R[R.length - 1]) + 20;
    }

    this.sinceLeap++;
    this.sincePlunge++;
    this.sinceHelix++;
    this.sinceRide++;
    if (this.ride(c, goal ?? base, goal !== null, spawn)) return true;
    const ahead = this.siteAhead(c, base, goal !== null ? 0.35 : 0.8);
    if (ahead) {
      const open = ahead.kind === 'arch' || ahead.kind === 'temple';
      let ok = false;
      if (open) {
        this.begin(c);
        this.thread(ahead);
        ok = true;
      } else if (goal === null) ok = this.swing(c, ahead, base, 1.6 + 1.6 * rand());
      if (ok && this.commit(c, spawn)) {
        this.lastSite = ahead;
        return true;
      }
    }
    const down = Config.deep.surface - c.y;
    if (this.sinceLeap > (down < 80 ? 4 : 8) && down < 170 && rand() < 0.6)
      if (this.tryLeap(c, base, spawn)) return true;
    if (this.sincePlunge > 3 && c.y - this.L.height(c.x, c.z) > 60 && rand() < 0.65)
      if (this.tryPlunge(c, base, spawn)) return true;
    if (this.sinceHelix > 4 && c.y - this.L.height(c.x, c.z) > 30 && rand() < 0.4) {
      this.helix(c, base, rand() < 0.5 ? -1 : 1);
      if (this.commit(c, spawn)) {
        this.sinceHelix = 0;
        return true;
      }
    }
    const sway = goal !== null ? 0.1 : 0.14 + 0.16 * rand();
    const phase = rand() < 0.5 ? 0 : Math.PI;
    // Mostly low over the land, where there is most to see; now and then out in open water.
    const lift = rand() < 0.75 ? 13 + 12 * rand() : 34 + 40 * rand();
    for (const more of [0, 16, 45])
      for (const turn of TURNS) {
        this.glide(c, base + turn, lift + more, sway, phase);
        if (this.commit(c, spawn)) return true;
      }
    return false;
  }

  private tryLeap(c: WispCursor, base: number, spawn: Spawn): boolean {
    for (const turn of TURNS.slice(0, 5))
      if (this.leap(c, base + turn * 0.6) && this.commit(c, spawn)) {
        this.sinceLeap = 0;
        return true;
      }
    return false;
  }

  private tryPlunge(c: WispCursor, base: number, spawn: Spawn): boolean {
    for (const turn of TURNS.slice(0, 5)) {
      this.plunge(c, base + turn);
      if (this.commit(c, spawn)) {
        this.sincePlunge = 0;
        return true;
      }
    }
    return false;
  }

  // --- The pen ------------------------------------------------------------------------------

  private begin(c: WispCursor): void {
    this.pts.length = 0;
    this.leapFrom = this.leapTo = 0;
    this.x = c.x;
    this.y = c.y;
    this.z = c.z;
    this.h = c.heading;
    this.p = this.tip;
  }

  /** One wisp on: turn and tip toward the wanted heading and pitch, no faster than a bird can. */
  private step(heading: number, pitch: number): void {
    const sp = Config.wisps.spacing;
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
    return Math.atan2(y - this.y, 62);
  }

  /** The highest floor on the way ahead along `heading`, so a climb begins in time. */
  private floor(heading: number, reach = 240): number {
    let top = -Infinity;
    for (let d = 0; d <= reach; d += 15)
      top = Math.max(
        top,
        // What is farther off matters less: there is time yet to climb.
        this.L.height(this.x + Math.sin(heading) * d, this.z + Math.cos(heading) * d) - d * 0.4,
      );
    return top;
  }

  /** Height to fly at along `heading`: `lift` over the floor ahead, under the surface's lid. */
  private over(heading: number, lift: number): number {
    return Math.min(
      Math.max(this.floor(heading) + lift, this.least),
      Config.deep.surface - LID - 4,
    );
  }

  /** Steer to a point (x, y, z) until it is reached or passed, at most `n` wisps. */
  private to(x: number, y: number, z: number, n: number): void {
    const sp = Config.wisps.spacing;
    for (let i = 0; i < n; i++) {
      const dx = x - this.x;
      const dz = z - this.z;
      const flat = Math.hypot(dx, dz);
      if (flat < sp * 0.7) return;
      if (i > 0 && dx * Math.sin(this.h) + dz * Math.cos(this.h) < 0 && flat < sp * 3) return;
      const heading = Math.atan2(dx, dz);
      const want = Math.atan2(y - this.y, Math.max(flat, sp)) * 1.15;
      // Far off yet: over whatever lies between.
      const least = this.toHeight(this.floor(this.h, Math.min(flat, 90)) + 12);
      this.step(heading, flat > 45 ? Math.max(want, least) : want);
    }
  }

  // --- Patterns -----------------------------------------------------------------------------

  /** Through an arch or down a temple's nave: line up with its axis, straight through, and out. */
  private thread(s: Site): void {
    let ax = Math.sin(s.yaw);
    let az = Math.cos(s.yaw);
    // Along the axis whichever way leads on from here.
    if ((s.x - this.x) * ax + (s.z - this.z) * az < 0) {
      ax = -ax;
      az = -az;
    }
    const half = s.kind === 'temple' ? TEMPLE.half : 0;
    const y = s.y + (s.kind === 'temple' ? 14 : 15.5);
    // Only as far out as leaves room: from closer in, straight at the mouth.
    const along = (s.x - this.x) * ax + (s.z - this.z) * az;
    const lead = half + 75;
    if (along > lead + 60) this.to(s.x - ax * lead, y + 4, s.z - az * lead, 30);
    this.to(s.x - ax * half, y, s.z - az * half, 14);
    const out = Math.atan2(ax, az);
    const n = Math.ceil((half * 2) / Config.wisps.spacing) + (half > 0 ? 2 : 1);
    for (let i = 0; i < n; i++) this.step(out, this.toHeight(y));
    for (let i = 0; i < 3; i++) this.step(out, this.toHeight(this.over(out, 22)));
  }

  /** Round a spire, a wreck or a house, about `want` radians, on the side it lies to. */
  private swing(c: WispCursor, s: Site, base: number, want: number): boolean {
    this.begin(c);
    const side = angleDelta(base, Math.atan2(s.x - c.x, s.z - c.z)) > 0 ? -1 : 1;
    let turned = 0;
    for (let i = 0; i < 40 && turned < want; i++) {
      const dx = this.x - s.x;
      const dz = this.z - s.z;
      const d = Math.hypot(dx, dz);
      const v = this.y - s.y;
      const R0 =
        s.kind === 'spire'
          ? spireRadius(clamp(v, 0, s.h), s.h, s.n < 0.5 ? 0 : 1) + 22
          : s.kind === 'house'
            ? 58
            : HULL.a + 20;
      const tang = Math.atan2(dx, dz) + (side * Math.PI) / 2;
      const heading = tang + clamp((d - R0) / 45, -0.9, 0.9) * side;
      const before = this.h;
      const low = this.floor(this.h, 45) + 15;
      const y = s.kind === 'house' ? Math.max(low, s.y + 20) : low;
      this.step(heading, this.toHeight(Math.min(y, Config.deep.surface - LID - 4)));
      if (d < R0 * 1.8) turned += Math.abs(angleDelta(before, this.h));
    }
    return turned >= Math.min(want, 1.2);
  }

  /** Into a current not far ahead, and on down it: the bird is caught there and swept along. */
  private ride(c: WispCursor, base: number, goal: boolean, spawn: Spawn): boolean {
    // Not with the beacon close: a stream would carry the bird past it.
    if (goal && this.lean.endDist(c.x, c.z) < 620) return false;
    const m = this.mark;
    // Still in one: on to its end.
    if (this.riding) {
      const st = this.riding;
      const at = locate(st, c.x, c.y, c.z, this.on);
      this.riding = null;
      this.sinceRide = 0;
      if (at.d < Config.deep.currentRadius && st.n - at.at > 9) {
        this.begin(c);
        if (this.follow(st) && this.commit(c, spawn)) return true;
      }
    }
    if (this.sinceRide <= 2) return false;
    const fx = Math.sin(base);
    const fz = Math.cos(base);
    for (const st of this.C.near(c.x + fx * 130, c.z + fz * 130, 170, this.streams)) {
      // Join it a little past the point nearest, or farther down, with a good run of it left.
      const near = locate(st, c.x + fx * 60, c.y, c.z + fz * 60, this.on).at;
      for (const on of [4, 9, 15]) {
        const from = near + on;
        if (st.n - from < 13) break;
        streamPoint(st, Math.min(from + 14, st.n - 2), m);
        const ex = m.x;
        const ez = m.z;
        streamPoint(st, from, m);
        const run = Math.atan2(ex - m.x, ez - m.z);
        const flat = Math.hypot(m.x - c.x, m.z - c.z);
        const way = Math.atan2(m.x - c.x, m.z - c.z);
        // It must lie ahead, lead on more or less the right way, and be met at a slant.
        if (flat < 45 || flat > 300 || Math.abs(angleDelta(base, way)) > 1.1) continue;
        if (Math.abs(angleDelta(base, run)) > (goal ? 1.25 : 1.6)) continue;
        if (Math.abs(angleDelta(way, run)) > 1.35) continue;
        this.begin(c);
        this.to(m.x, m.y, m.z, 22);
        if (this.follow(st) && this.commit(c, spawn)) {
          this.sinceRide = 0;
          this.riding = st;
          return true;
        }
      }
    }
    return false;
  }

  /**
   * On down a stream from where the pen is, as far as it or the free wisps go; on a journey only
   * while it draws nearer the beacon, and not right up to it (the run in is `runIn`'s).
   */
  private follow(st: Stream): boolean {
    const m = this.mark;
    const sp = Config.wisps.spacing / 12;
    const laid = this.pts.length / 3;
    const start = locate(st, this.x, this.y, this.z, this.on).at;
    let n = 0;
    for (; laid + n < this.free && start + (n + 2.4) * sp < st.n - 2; n++) {
      streamPoint(st, start + (n + 1.9) * sp, m);
      const was = this.lean.endDist(this.x, this.z);
      if (was < 470) break;
      this.step(
        Math.atan2(m.x - this.x, m.z - this.z),
        Math.atan2(m.y - this.y, Math.hypot(m.x - this.x, m.z - this.z)),
      );
      if (was - this.lean.endDist(this.x, this.z) < Config.wisps.spacing * 0.35) break;
    }
    return n > 5;
  }

  /** Does the path pass through a landmark's middle, with the wisps there are to lay? */
  private through(s: Site): boolean {
    const P = this.pts;
    for (let k = 0; k < Math.min(P.length, this.free * 3); k += 3)
      if (Math.hypot(P[k] - s.x, P[k + 2] - s.z) < 11) return true;
    return false;
  }

  /** Up to the light, out through the surface, over in the bird's own arc, and back under. */
  private leap(c: WispCursor, heading: number): boolean {
    this.begin(c);
    const surf = Config.deep.surface;
    // A run-up first when the climb is short: the ribbon must leave the water steeply.
    const high = surf - 44;
    if (this.y > high)
      for (let i = 0; i < 6 && this.y > high; i++)
        this.step(heading, this.toHeight(Math.max(high - 4, this.floor(heading, 60) + 13)));
    for (let i = 0; i < 26 && this.y < surf - 5; i++) this.step(heading, LEAP_RISE);
    if (this.y < surf - 5 || this.p < 0.42) return false;
    this.leapFrom = this.pts.length;
    const fx = Math.sin(this.h);
    const fz = Math.cos(this.h);
    const { x, y, z } = this;
    const t0 = 14 / LEAP_ON;
    const G = Config.deep.leapGravity;
    // On up the climb's own line to the surface, then the arc from there.
    const rise = Math.tan(this.p) * LEAP_ON;
    const s0 = Math.max(0, (surf - y) / rise);
    for (let i = 1; i <= 7; i++) {
      const t = i * t0;
      const a = t - s0;
      const yy = a <= 0 ? y + rise * t : surf + LEAP_UP * a - 0.5 * G * a * a;
      this.pts.push(x + fx * LEAP_ON * t, yy, z + fz * LEAP_ON * t);
      this.y = yy;
      if (a > 1 && yy < surf - 7) break;
    }
    const n = this.pts.length - 3;
    this.x = this.pts[n];
    this.z = this.pts[n + 2];
    this.p = -FALL;
    // Under again, and level out.
    this.step(this.h, -0.42);
    this.step(this.h, -0.2);
    this.leapTo = this.pts.length;
    return true;
  }

  /** Down a wall or out of open water to skim the floor of whatever lies deepest ahead. */
  private plunge(c: WispCursor, heading: number): void {
    this.begin(c);
    for (let i = 0; i < 24; i++) {
      const low = this.over(heading, 15);
      if (this.y < low + 4 && i > 2) break;
      this.step(heading, Math.max(-FALL, Math.atan2(low - this.y, 48)));
    }
    for (let i = 0; i < 4; i++) this.step(heading, this.toHeight(this.over(heading, 15)));
  }

  /** A slow corkscrew round the way ahead: one turn and a quarter, wide enough to ride. */
  private helix(c: WispCursor, heading: number, spin: number): void {
    this.begin(c);
    for (let i = 0; i < 2; i++) this.step(heading, 0.05);
    const sp = Config.wisps.spacing * 0.92;
    const { x, y, z } = this;
    const fx = Math.sin(this.h);
    const fz = Math.cos(this.h);
    const n = 15;
    for (let i = 1; i <= n; i++) {
      const a = (i / n) * Math.PI * 2.5;
      // Grows in from nothing, so it leaves the straight smoothly.
      const r = 13 * Math.min(1, i / 5);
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

  /** An easy run along `heading`, following the land `lift` metres over it, swaying. */
  private glide(c: WispCursor, heading: number, lift: number, sway: number, phase: number): void {
    this.begin(c);
    const n = 13;
    for (let i = 0; i < n; i++) {
      const way = heading + sway * Math.cos((i / n) * Math.PI * 2 + phase) * 1.6;
      this.step(way, clamp(this.toHeight(this.over(this.h, lift)), -0.5, 0.5));
    }
  }

  /** The last stretch of a journey: through what it leads to, or its light beside a landmark. */
  private runIn(c: WispCursor, spawn: Spawn): boolean {
    const R = this.lean.route;
    const left = this.lean.endDist(c.x, c.z);
    if (!R || left > 560) return false;
    const ex = R[R.length - 2];
    const ez = R[R.length - 1];
    let at: Site | null = null;
    for (const s of this.L.sitesNear(ex, ez, ARCH_R, this.found))
      if ((s.kind === 'arch' || s.kind === 'temple') && Math.hypot(s.x - ex, s.z - ez) < 12) at = s;
    if (at) {
      this.begin(c);
      this.lastSite = at;
      this.thread(at);
      if (this.through(at) && this.commit(c, spawn)) return true;
      // No room to turn into its mouth from here: round onto its axis first, from either side.
      for (const far of [130, 190])
        for (const side of [-1, 1])
          for (const lat of [0, -70, 70]) {
            const ax = Math.sin(at.yaw) * side;
            const az = Math.cos(at.yaw) * side;
            this.begin(c);
            const px = at.x + ax * far + az * lat;
            const pz = at.z + az * far - ax * lat;
            this.to(px, Math.max(at.y + 20, this.L.height(px, pz) + 16), pz, 24);
            this.thread(at);
            if (this.through(at) && this.commit(c, spawn)) return true;
          }
    }
    if (left > 420) return false;
    // Low into its light if the way is open; else over whatever stands before it (the light
    // reaches the surface, so any height will do), straight on or round to one side (wide
    // round from close by, where there is no room left to turn).
    const foot = this.L.height(ex, ez);
    // Never low into an arch or a temple from the side: over it.
    for (const lift of at ? OVER : LIFTS)
      for (const aside of at ? WIDE : ASIDE) {
        this.begin(c);
        const y = Math.min(foot + lift, Config.deep.surface - LID - 2);
        if (aside !== 0) {
          const way = Math.atan2(ex - c.x, ez - c.z) + aside;
          const d = Math.max(left * 0.55, Math.abs(aside) > 1 ? 130 : 60);
          this.to(c.x + Math.sin(way) * d, y, c.z + Math.cos(way) * d, 14);
        }
        this.to(ex, y, ez, 26);
        if (Math.hypot(this.x - ex, this.z - ez) > Config.destinations.reach * 0.6) continue;
        for (let i = 0; i < 3; i++) this.step(this.h, this.toHeight(this.over(this.h, 17)));
        if (this.commit(c, spawn)) return true;
      }
    return false;
  }

  /** The nearest landmark ahead worth flying to, but not the last one flown (never the bones). */
  private siteAhead(c: WispCursor, base: number, cone: number): Site | null {
    let best: Site | null = null;
    let bd = Infinity;
    const fx = c.x + Math.sin(base) * 230;
    const fz = c.z + Math.cos(base) * 230;
    for (const s of this.L.sitesNear(fx, fz, 260, this.found)) {
      if (s.kind === 'bones' || s === this.lastSite) continue;
      const d = Math.hypot(s.x - c.x, s.z - c.z);
      if (d < 95 || d > 480) continue;
      if (Math.abs(angleDelta(base, Math.atan2(s.x - c.x, s.z - c.z))) > cone) continue;
      // A way through is worth going a little farther for.
      const score = s.kind === 'arch' || s.kind === 'temple' ? d * 0.6 : d;
      if (score < bd) {
        bd = score;
        best = s;
      }
    }
    return best;
  }

  // --- Checking and laying it ---------------------------------------------------------------

  /** Whether the ground keeps its distance: well under the point, and no wall close beside it. */
  private groundClear(x: number, y: number, z: number): boolean {
    const L = this.L;
    if (y - L.height(x, z) < MARGIN) return false;
    for (let k = 0; k < 6; k++) {
      const a = k * 1.0472;
      if (L.height(x + Math.sin(a) * WALL_MARGIN, z + Math.cos(a) * WALL_MARGIN) > y - 2)
        return false;
    }
    return true;
  }

  private open(x: number, y: number, z: number): boolean {
    const L = this.L;
    return (
      this.groundClear(x, y, z) &&
      L.siteDist(x, y, z, 12) >= MARGIN - 0.5 &&
      L.jellyDist(x, y, z) >= BELL_MARGIN &&
      L.podPathDist(x, y, z) >= POD_MARGIN
    );
  }

  /** Whether the whole planned polyline keeps clear of everything solid and under the lid. */
  private pathClear(c: WispCursor): boolean {
    const P = this.pts;
    const lid = Config.deep.surface - LID;
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    for (let k = 0; k < P.length; k += 3) {
      const leaping = k >= this.leapFrom - 6 && k < this.leapTo;
      if (P[k + 1] > lid && !leaping && P[k + 1] > py - 0.5) return false;
      const steps = Math.ceil(Math.hypot(P[k] - px, P[k + 1] - py, P[k + 2] - pz) / 7);
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        if (!this.open(lerp(px, P[k], f), lerp(py, P[k + 1], f), lerp(pz, P[k + 2], f)))
          return false;
      }
      px = P[k];
      py = P[k + 1];
      pz = P[k + 2];
    }
    // And room beyond its end for the next path to turn away (and pull up) in.
    const n = P.length - 3;
    const dy = P[n + 1] - P[n - 2];
    for (let s = 1; s <= 3; s++) {
      const x = P[n] + (P[n] - P[n - 3]) * s;
      const z = P[n + 2] + (P[n + 2] - P[n - 1]) * s;
      const y = Math.min(P[n + 1] + dy * (s - 0.25 * s * s), lid);
      if (this.L.siteDist(x, y, z, 12) < MARGIN) return false;
      if (this.L.height(x, z) > y + 8 * s) return false;
    }
    return true;
  }

  /** Spawn the planned wisps if the whole path is clear and move the cursor to its end. */
  private commit(c: WispCursor, spawn: Spawn): boolean {
    const P = this.pts;
    if (P.length > this.free * 3) {
      // A leap is laid whole or not at all.
      if (this.leapTo > 0) return false;
      P.length = this.free * 3;
    }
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
      c.y - this.L.height(c.x, c.z),
      Config.wisps.cruiseClearance,
      Config.wisps.maxClearance,
    );
    return true;
  }
}
