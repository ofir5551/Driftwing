import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { Turn } from '../../levels/World';
import { type Air, type FlightState, NEUTRAL_AIR } from '../../player/FlightModel';

/** m once round the valley, along the ground. */
export const AROUND = Config.hollow.around;
/** m from the ground to the axis the valley is rolled round. */
export const RADIUS = AROUND / (Math.PI * 2);

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** x brought to the copy of it nearest `to` (the land repeats every `AROUND` m). */
export function nearest(x: number, to: number): number {
  return x - AROUND * Math.round((x - to) / AROUND);
}

/**
 * The valley, rolled up. All of the game goes on reckoning on flat ground: x is how far round
 * the valley a place lies (it comes round again every `AROUND` m), y its height over the ground,
 * z how far along. Only the drawing rolls that sheet into a tube (`bend.ts`, by the same sums as
 * `bend` here), always with its lowest point under the bird, so "down" is down wherever it flies.
 *
 * In the middle there is no such thing: every way is up to one side and down to the other. There
 * the sheet is held still, the bird flies in plain space, and `Turn` hands it over to whichever
 * ground it comes out nearest to. That ground is then the one below, and the picture of it all
 * is exactly as it was, except for which way up it is (`Game` lets the eye come round after).
 */
export class Roll {
  /** Where the sheet's lowest line lies (flat x): the bird's own, or held while in the middle. */
  axis = 0;
  /** The bird is in the middle. */
  core = false;
  /** How many times the world has turned over this flight. */
  overs = 0;
  readonly turn = new RollTurn();
  /** The flat x journeys want the bird's numbers to stay near (NaN: none). */
  goal = NaN;

  /** A bird put down somewhere (a new level, a screenshot). */
  place(s: Point): void {
    this.core = RADIUS - s.y < Config.hollow.core;
    this.axis = s.x;
  }

  /** After each step of flight: where the bird is now, and whether the world turns over. */
  step(s: FlightState): void {
    const K = Config.hollow;
    if (this.core) {
      const u = s.x - this.axis;
      const v = s.y - RADIUS;
      const r = Math.hypot(u, v);
      const a = Math.atan2(u, -v);
      // Straight through the axis the bird is over at once; round it, when it is well round.
      const over = Math.abs(a) > K.overAt && r > K.over;
      if (r > K.core + 3 || over) {
        this.hand(s, a, r);
        if (over) this.overs++;
        this.core = r <= K.core + 3;
      }
      // (A jump, a bird placed by hand.)
      if (r > RADIUS * 1.6) this.place(s);
    } else {
      this.axis = s.x;
      if (RADIUS - s.y < K.core) this.core = true;
      // Far round from the journey's numbers: count from the next copy of the land.
      const to = Number.isNaN(this.goal) ? 0 : this.goal;
      const room = Number.isNaN(this.goal) ? 1.5 : 0.56;
      if (!this.core && Math.abs(s.x - to) > AROUND * room) this.hand(s, 0, RADIUS - s.y);
    }
  }

  /** The bird `r` m from the axis, `a` rad round it, is given the ground on that side. */
  private hand(s: FlightState, a: number, r: number): void {
    const t = this.turn;
    const to = Number.isNaN(this.goal) ? 0 : this.goal;
    const from = this.axis;
    const x = nearest(from + a * RADIUS, to);
    t.set(a, from, x, s.x, s.y, s.z);
    dir.x = Math.sin(s.yaw) * Math.cos(s.pitch);
    dir.y = Math.sin(s.pitch);
    dir.z = Math.cos(s.yaw) * Math.cos(s.pitch);
    t.dir(dir);
    const c = Math.cos(a);
    s.x = x;
    s.y = RADIUS - r;
    s.yaw = Math.atan2(dir.x, dir.z);
    s.pitch = Math.asin(clamp(dir.y, -1, 1));
    s.pitchSpring.x = s.pitch;
    s.pitchSpring.v *= c;
    s.turnSpring.x *= c;
    s.turnSpring.v *= c;
    s.bankSpring.x *= c;
    s.bankSpring.v *= c;
    s.bank = s.bankSpring.x;
    s.liftVy *= c;
    this.axis = x;
    t.due = true;
  }
}

const dir = { x: 0, y: 0, z: 0 };

/** The world turning over: what moves everything that flies with the bird (see `Turn`). */
export class RollTurn implements Turn {
  due = false;
  readonly around = AROUND;
  angle = 0;
  private c = 1;
  private s = 0;
  private from = 0;
  private to = 0;
  private bx = 0;
  private by = 0;
  private bz = 0;

  set(angle: number, from: number, to: number, bx: number, by: number, bz: number): void {
    this.angle = angle;
    this.c = Math.cos(angle);
    this.s = Math.sin(angle);
    this.from = from;
    this.to = to;
    this.bx = bx;
    this.by = by;
    this.bz = bz;
  }

  /**
   * A place in the old numbers to the same place in the new. Near the bird space is plain, far
   * from it the sheet is rolled, and between it is part of each: as it is drawn.
   */
  point(p: Point): void {
    if (this.angle === 0) {
      p.x += this.to - this.from;
      return;
    }
    const w = bent(Math.hypot(p.x - this.bx, p.y - this.by, p.z - this.bz));
    const r = RADIUS - p.y;
    const th = (p.x - this.from) / RADIUS;
    const u = lerp(p.x - this.from, r * Math.sin(th), w);
    const v = lerp(-r, -r * Math.cos(th), w);
    const u2 = u * this.c + v * this.s;
    const v2 = v * this.c - u * this.s;
    let r2 = Math.hypot(u2, v2);
    let a = Math.atan2(u2, -v2);
    // (A place beyond the axis is also one on the far side: it is counted as the nearer of the
    // two, so a ribbon through the middle stays one line until the world has turned over.)
    if (r < 0 && Math.abs(a) > Math.PI / 2) {
      a -= Math.sign(a) * Math.PI;
      r2 = -r2;
    }
    p.x = this.to + lerp(u2, a * RADIUS, w);
    p.y = RADIUS + lerp(v2, -r2, w);
  }

  dir(d: Point): void {
    const x = d.x * this.c + d.y * this.s;
    d.y = d.y * this.c - d.x * this.s;
    d.x = x;
  }
}

/** 0 near the eye, where nothing is bent, to 1 far from it, where all is. */
export function bent(d: number): number {
  return smoothstep(Config.hollow.bendNear, Config.hollow.bendFar, d);
}

/**
 * Where a place on the sheet is drawn, with the sheet's lowest line at `axis` and the eye at
 * `eye` (the shader's sums, for culling and for pointing at things).
 */
export function bend(p: Point, axis: number, eye: Point, out: Point): void {
  const dx = nearest(p.x, axis) - axis;
  const r = RADIUS - p.y;
  const w = bent(Math.hypot(axis + dx - eye.x, p.y - eye.y, p.z - eye.z));
  const z = p.z;
  out.y = lerp(p.y, RADIUS - r * Math.cos(dx / RADIUS), w);
  out.x = axis + lerp(dx, r * Math.sin(dx / RADIUS), w);
  out.z = z;
}

/** Most of it comes early: a bird a few wingspans up already feels it. */
const ease = (t: number): number => 1 - (1 - t) * (1 - t);

/** The air at a height: the nearer the middle, the less the bird weighs. */
export class LightAir {
  readonly air: Air = { ...NEUTRAL_AIR };
  /** 0 on the ground .. 1 in the middle. */
  light = 0;

  step(y: number): void {
    const K = Config.hollow;
    // (Past the axis it gets heavier again, on its way to the other side.)
    const k = (this.light = ease(
      clamp((RADIUS - Math.abs(RADIUS - y) - K.lightFrom) / (RADIUS - K.over - K.lightFrom), 0, 1),
    ));
    const a = this.air;
    a.gravity = 1 - K.light * k;
    a.climb = 1 + K.lightClimb * k;
    a.dive = 1 + K.lightClimb * 0.6 * k;
    a.lift = 1 + K.lightLift * k;
    a.bleed = 1 - 0.35 * k;
    a.speed = a.topSpeed = K.lightSpeed * k;
  }
}
