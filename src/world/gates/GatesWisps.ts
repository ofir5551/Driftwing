import { Config } from '../../core/Config';
import { angleDelta, clamp, lerp, smoothstep } from '../../core/math';
import { GoalLean } from '../goal';
import type { WispCursor, WispPlanner } from '../Wisps';
import { type Gate, type GatesLayout, VILLAGE_R, type Village } from './GatesLayout';
import { beyond, crossing, offAxis } from './realms';

type Spawn = (x: number, y: number, z: number) => void;

/** How high (m) a path keeps over the soft ground under it, in whichever world. */
const LIFT = 4.5;
/** Headings to try, relative to the trend (rad). */
const TURNS = [0.1, -0.15, 0.4, -0.45, 0.75, -0.8, 1.1, -1.15, 1.6, -1.6];
/** m a path keeps from a ring's stone. */
const RIM = 9;
/** Rings it has just led through, and doesn't lead back to for a while. */
const KEEP = 6;
/** m before a ring that a path coming from the side turns onto its axis. */
const LEAD = 115;
/** Wisps laid on beyond a ring, straight out of it. */
const BEYOND = 4;

/**
 * Worlds Ajar's wisps lead from ring to ring: they swing onto the axis of one well before it,
 * so that the next world stands framed in its opening all the way in, and run straight on
 * through the middle. Between rings, long curves over the country and half turns round a
 * village. They never lead up through a ring lying flat, nor twice through the same one: those
 * are for the curious.
 */
export class GatesPlanner implements WispPlanner {
  private readonly pts: number[] = [];
  private free = 0;
  private trendX = 0;
  private trendZ = 1;
  private readonly expect = { x: NaN, z: NaN };
  private readonly near: Gate[] = [];
  private readonly been: string[] = [];
  private lastVillage: Village | null = null;
  private lean: GoalLean = new GoalLean();

  constructor(private readonly L: GatesLayout) {}

  setGoal(lean: GoalLean): void {
    this.lean = lean;
  }

  newFlight(): void {
    this.been.length = 0;
    this.lastVillage = null;
  }

  pattern(c: WispCursor, rand: () => number, spawn: Spawn, free: number): boolean {
    this.free = free;
    if (Math.abs(c.x - this.expect.x) + Math.abs(c.z - this.expect.z) > 1) {
      this.trendX = Math.sin(c.heading);
      this.trendZ = Math.cos(c.heading);
      // (The ring it led to may have been missed.)
      this.been.length = 0;
    }
    const goal = this.lean.heading(c.x, c.z);
    if (goal !== null) {
      this.trendX = Math.sin(goal);
      this.trendZ = Math.cos(goal);
    }
    const base = Math.atan2(this.trendX, this.trendZ);
    if (this.throughOne(c, base, goal !== null, spawn)) return true;
    // Now and then the generic patterns (they bring the updrafts).
    if (rand() < 0.08) return false;
    if (goal === null && rand() < 0.6 && this.villageAhead(c, base) && this.commit(c, spawn))
      return true;
    const way = goal !== null ? 0.5 : 1;
    const high = c.y - this.L.highest(c.x, c.z) > 45;
    const swing = (0.35 + rand() * 0.45) * (goal !== null ? 0.5 : 1) * (rand() < 0.5 ? -1 : 1);
    const alt = high ? 12 : 7 + rand() * 9;
    for (const turn of TURNS)
      for (const k of [1, -1, 0]) {
        this.pts.length = 0;
        this.curve(c, base + turn * way, 9, swing * k, alt);
        if (this.commit(c, spawn)) return true;
      }
    return false;
  }

  /** Through the best ring ahead that a ribbon can bend to, if there is one. */
  private throughOne(c: WispCursor, base: number, onWay: boolean, spawn: Spawn): boolean {
    this.near.length = 0;
    this.L.gatesNear(c.x, c.z, onWay ? 420 : 720, this.near);
    const score = (g: Gate): number => {
      if (g.flat) return Infinity;
      const d = Math.hypot(g.x - c.x, g.z - c.z);
      const off = Math.abs(angleDelta(base, Math.atan2(g.x - c.x, g.z - c.z)));
      const end = onWay && this.lean.endDist(g.x, g.z) < 30;
      // Where the journey leads, from wherever the ribbon has got to.
      if (end) return d < 70 || off > 2.4 ? Infinity : -1;
      if (this.been.includes(g.id)) return Infinity;
      if (d < 70 || off > (d < 200 ? 0.6 : 1.35)) return Infinity;
      if (onWay && off > 0.45) return Infinity;
      // Rather on into the next world than back, and square on than round the side.
      const square = Math.abs(beyond(g, c.x, g.y, c.z)) / d;
      const back = beyond(g, c.x, g.y, c.z) > 0 ? 90 : 0;
      return d + off * 180 + back + (1 - square) * 160;
    };
    this.near.sort((a, b) => score(a) - score(b));
    for (let k = 0; k < Math.min(5, this.near.length); k++) {
      const g = this.near[k];
      if (score(g) === Infinity) return false;
      this.pts.length = 0;
      if (this.toRing(c, g) && this.commit(c, spawn, g)) return true;
    }
    return false;
  }

  /** The height a path wants at x,z: `alt` over the soft ground of every world. */
  private floor(x: number, z: number, alt: number): number {
    return Math.max(this.L.highest(x, z), Config.world.waterLevel) + alt;
  }

  /**
   * Onto a ring's axis and through its middle. Each step heads for a point further along the
   * axis, near enough to come onto it in time and far enough not to weave about it.
   */
  private toRing(c: WispCursor, g: Gate): boolean {
    const sp = Config.wisps.spacing;
    const side = beyond(g, c.x, g.y, c.z) < 0 ? 1 : -1;
    const ax = g.nx * side;
    const az = g.nz * side;
    let { x, y, z } = c;
    let h = c.heading;
    let after = 0;
    for (let i = 0; i < 64; i++) {
      const a = (x - g.x) * ax + (z - g.z) * az; // (negative before it)
      const o = (x - g.x) * az - (z - g.z) * ax;
      if (after === 0 && a > -sp * 0.5) {
        if (Math.abs(o) > 7 || Math.abs(angleDelta(h, Math.atan2(ax, az))) > 0.3) return false;
        after = 1;
      }
      if (after > 0 && after++ > BEYOND) return true;
      const look = clamp(30 + Math.abs(o) * 0.75, 30, Math.max(40, -a * 0.72));
      // Coming from the side: first to a place well out on the axis, to turn in from there.
      const t = Math.abs(o) > 52 ? Math.min(a + look, -LEAD) : a + look;
      const want = Math.atan2(g.x + ax * t - x, g.z + az * t - z);
      h += clamp(angleDelta(h, want), -0.3, 0.3);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      const d = Math.abs((x - g.x) * ax + (z - g.z) * az);
      // Already rising for a hill further on, on the way the path is bending.
      let open = this.floor(x, z, 8);
      if (after === 0)
        for (const e of [25, 50, 80]) {
          const q = h + clamp(angleDelta(h, want), -0.9, 0.9) * (e / 110);
          open = Math.max(open, this.floor(x + Math.sin(q) * e, z + Math.cos(q) * e, 7) - e * 0.3);
        }
      const mid = Math.max(g.r > 60 ? 30 : g.y - 3, open);
      const k = smoothstep(190, 70, Math.hypot(d, o));
      y += clamp(lerp(open, mid, k) - y, -4, Config.wisps.maxRise);
      this.pts.push(x, y, z);
    }
    return false;
  }

  /** A long curve: `swing` rad to one side and back through to the other. */
  private curve(c: WispCursor, heading: number, n: number, swing: number, alt: number): void {
    const sp = Config.wisps.spacing;
    let { x, y, z } = c;
    let h = c.heading;
    for (let i = 1; i <= n; i++) {
      const want = heading + swing * Math.sin((i / n) * Math.PI * 2);
      h += clamp(angleDelta(h, want), -0.2, 0.2);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y = this.ease(x, z, Math.sin(h), Math.cos(h), y, alt);
      this.pts.push(x, y, z);
    }
  }

  /** The next height: toward `alt` over the ground, already rising for a hill further on. */
  private ease(x: number, z: number, fx: number, fz: number, y: number, alt: number): number {
    let want = this.floor(x, z, alt);
    for (const a of [30, 60, 100])
      want = Math.max(want, this.floor(x + fx * a, z + fz * a, alt) - a * 0.3);
    return y + clamp(want - y, -3.4, Config.wisps.maxRise);
  }

  /** A village ahead: a wide half turn round it to the right, over its outer roofs. */
  private villageAhead(c: WispCursor, base: number): boolean {
    const v = this.L.villageNear(c.x + Math.sin(base) * 210, c.z + Math.cos(base) * 210, 150);
    if (!v || v === this.lastVillage) return false;
    if (Math.abs(angleDelta(base, Math.atan2(v.x - c.x, v.z - c.z))) > 0.7) return false;
    this.pts.length = 0;
    const sp = Config.wisps.spacing;
    const R = VILLAGE_R + 14;
    let { x, y, z } = c;
    let h = c.heading;
    let turned = 0;
    for (let i = 0; i < 28 && turned < 2.4; i++) {
      const d = Math.hypot(x - v.x, z - v.z);
      const to = Math.atan2(v.x - x, v.z - z);
      const want =
        d > R * 1.25 ? to + Math.asin(R / d) : to + Math.PI / 2 - clamp((d - R) / 50, -0.8, 0.8);
      const turn = clamp(angleDelta(h, want), -0.24, 0.24);
      h += turn;
      if (d < R * 1.4) turned += Math.abs(turn);
      x += Math.sin(h) * sp;
      z += Math.cos(h) * sp;
      y = this.ease(x, z, Math.sin(h), Math.cos(h), y, 10);
      this.pts.push(x, y, z);
    }
    if (turned < 1) return false;
    this.lastVillage = v;
    return true;
  }

  /** Lifts the path wherever it would graze the ground, with room to climb there before. */
  private raise(c: WispCursor): void {
    const P = this.pts;
    const up = Config.wisps.maxRise;
    let need = -Infinity;
    for (let k = P.length - 3; k >= 0; k -= 3) {
      // (Halfway back to the one before it too: the land may bulge between the two.)
      const bx = k > 0 ? P[k - 3] : c.x;
      const bz = k > 0 ? P[k - 1] : c.z;
      const here = this.floor(P[k], P[k + 2], LIFT + 1);
      const half = this.floor((P[k] + bx) / 2, (P[k + 2] + bz) / 2, LIFT + 1);
      need = Math.max(need - up, here, half);
      P[k + 1] = Math.max(P[k + 1], need);
      need = Math.max(need, half);
    }
  }

  /** Whether the planned path keeps over every world's ground and off the rings' stone. */
  private pathClear(c: WispCursor): boolean {
    const P = this.pts;
    let px = c.x;
    let py = c.y;
    let pz = c.z;
    for (let k = 0; k < P.length; k += 3) {
      const x1 = P[k];
      const y1 = P[k + 1];
      const z1 = P[k + 2];
      for (let s = 1; s <= 2; s++) {
        const u = s / 2;
        const x = lerp(px, x1, u);
        const z = lerp(pz, z1, u);
        if (lerp(py, y1, u) < this.floor(x, z, LIFT)) return false;
      }
      this.near.length = 0;
      this.L.gatesNear(x1, z1, 120, this.near);
      for (const g of this.near) {
        const way = crossing(g, px, py, pz, x1, y1, z1);
        if (g.flat && way !== 0) return false;
        if (Math.abs(beyond(g, x1, y1, z1)) > 16) continue;
        if (Math.abs(offAxis(g, x1, y1, z1) - g.r - 3) < RIM) return false;
      }
      px = x1;
      py = y1;
      pz = z1;
    }
    return true;
  }

  /** Spawn the planned wisps if the whole path is clear and move the cursor to its end. */
  private commit(c: WispCursor, spawn: Spawn, to: Gate | null = null): boolean {
    const P = this.pts;
    const cut = P.length > this.free * 3;
    if (cut) P.length = this.free * 3;
    if (P.length < 6) return false;
    this.raise(c);
    if (!this.pathClear(c)) return false;
    for (let k = 0; k < P.length; k += 3) spawn(P[k], P[k + 1], P[k + 2]);
    const n = P.length - 3;
    // (Cut short by the pool before it got there, it makes for the same ring again.)
    if (to && beyond(to, P[n], to.y, P[n + 2]) * beyond(to, c.x, to.y, c.z) < 0) {
      this.been.push(to.id);
      if (this.been.length > KEEP) this.been.shift();
    }
    c.heading = Math.atan2(P[n] - P[n - 3], P[n + 2] - P[n - 1]);
    const mx = P[n] - c.x;
    const mz = P[n + 2] - c.z;
    const ml = Math.hypot(mx, mz) || 1;
    // (A ring turns the whole flight its way.)
    const k = to ? 0.5 : 0.25;
    const tx = this.trendX * (1 - k) + (to ? Math.sin(c.heading) : mx / ml) * k;
    const tz = this.trendZ * (1 - k) + (to ? Math.cos(c.heading) : mz / ml) * k;
    const tl = Math.hypot(tx, tz) || 1;
    this.trendX = tx / tl;
    this.trendZ = tz / tl;
    this.expect.x = P[n];
    this.expect.z = P[n + 2];
    // Wisps adds a gap along the heading after each pattern: step back by it so the next
    // pattern starts exactly at this one's last wisp.
    c.x = P[n] - Math.sin(c.heading) * Config.wisps.gap;
    c.y = P[n + 1];
    c.z = P[n + 2] - Math.cos(c.heading) * Config.wisps.gap;
    const g = Math.max(this.L.highest(c.x, c.z), Config.world.waterLevel);
    c.clear = clamp(c.y - g, Config.wisps.cruiseClearance, Config.wisps.maxClearance);
    return true;
  }
}
