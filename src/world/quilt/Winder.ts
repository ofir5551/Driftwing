import { Config } from '../../core/Config';
import { angleDelta, clamp, expDecay, lerp, smoothstep } from '../../core/math';
import type { FlightInput, FlightState } from '../../player/FlightModel';
import type { QuiltLayout, Spool } from './QuiltLayout';
import { yearOf } from './year';

const TAU = Math.PI * 2;

/** What has been wound on a spool so far this flight. */
export interface Wound {
  readonly f: Spool;
  /** 0..1 of the one lap it takes. */
  share: number;
  /** The way round it was wound: -1 to the right, as the year runs; +1 to the left, backwards. */
  turn: number;
  /** The time of year its first wool was wound in. */
  from: number;
  /** Wound partly one way round and partly the other. */
  mixed: boolean;
  /** s since it burst into a tree (-1: not yet). */
  since: number;
}

/**
 * Winding a spool (pure, unit-tested). A thread of wool runs out behind the bird; when it comes
 * by a bare spool the thread catches, and holds the bird on a circle round it. One lap is one
 * whole year of headings, so each season's wool goes on in turn, and as the year closes the
 * spool bursts into a great pom-pom tree and throws the bird up. Steering away lets the thread
 * slip; what is wound stays wound.
 */
export class Winder {
  /** The spool the thread is caught on. */
  spool: Spool | null = null;
  /** 0..1: how far the thread has the stick. */
  hold = 0;
  /** A month went round (1..12) this step, or 0. */
  month = 0;
  /** The spool that burst this step, or null. */
  burst: Spool | null = null;
  /** A whole year has been wound backwards this flight. */
  rewound = false;
  /** Spools with wool on them, in the order they were first caught. */
  readonly wound: Wound[] = [];
  private readonly byId = new Map<string, Wound>();
  private r = 0;
  private bearing = 0;
  private away = 0;
  private toss = 0;
  /** s the eye still stays on a tree just burst. */
  private watch = 0;
  /** The spool whose thread last slipped: it doesn't catch again until the bird is clear. */
  private spent: Spool | null = null;

  constructor(private readonly L: QuiltLayout) {}

  state(f: Spool): Wound | undefined {
    return this.byId.get(f.id);
  }

  /** Still without its tree. */
  bare(f: Spool): boolean {
    const w = this.byId.get(f.id);
    return !w || w.since < 0;
  }

  /** The soft ground over x,z, finished trees' crowns included. */
  ground(x: number, z: number): number {
    let y = this.L.flightGround(x, z);
    for (const w of this.wound) {
      if (w.since < 0) continue;
      const d = Math.hypot(x - w.f.x, z - w.f.z);
      if (d < 40) y = Math.max(y, lerp(w.f.y + Config.quilt.crownTop, y, smoothstep(14, 40, d)));
    }
    return y;
  }

  /** -1..1: which way the spool lies (+1: left), times the hold. */
  get gaze(): number {
    if (this.spool) return this.byId.get(this.spool.id)!.turn * this.hold;
    // After the burst the eye stays on the tree a moment longer.
    return this.spent && this.watch > 0
      ? this.byId.get(this.spent.id)!.turn * Math.min(1, this.watch / 0.8)
      : 0;
  }

  reset(): void {
    this.wound.length = 0;
    this.byId.clear();
    this.spool = this.spent = this.burst = null;
    this.hold = this.toss = this.watch = 0;
    this.rewound = false;
  }

  /** Advance one step, steering through `input`. */
  step(s: FlightState, input: FlightInput, dt: number): void {
    const K = Config.quilt;
    this.month = 0;
    this.burst = null;
    for (const w of this.wound) if (w.since >= 0) w.since += dt;
    if (this.watch > 0) this.watch -= dt;
    if (this.toss > 0) {
      this.toss -= dt;
      // Swelling in and easing out, so it lifts rather than jolts.
      const u = clamp(1 - this.toss / K.tossTime, 0, 1);
      s.liftVy = Math.max(s.liftVy, K.toss * Math.sin(Math.PI * Math.sqrt(u)));
    }
    if (!this.spool) {
      const f = this.L.spoolNear(s.x, s.z, K.catchAt);
      if (f !== this.spent) this.spent = null;
      if (!f || this.spent || !this.bare(f) || !this.catch(s, input, f)) return;
    }
    this.steer(s, input, this.spool!, dt);
  }

  private catch(s: FlightState, input: FlightInput, f: Spool): boolean {
    const over = s.y - f.y;
    if (over > Config.quilt.catchHigh || s.trick.kind === 'dive') return false;
    const x = s.x - f.x;
    const z = s.z - f.z;
    const d = Math.hypot(x, z) || 1;
    const vx = Math.sin(s.yaw);
    const vz = Math.cos(s.yaw);
    // Coming by, not leaving.
    if (x * vx + z * vz > d * 0.2) return false;
    // Which way round it is already going; straight in, the way the year runs (or it leans).
    let turn = z * vx - x * vz;
    if (Math.abs(turn) < d * 0.2) turn = s.turnSpring.x > 0.08 ? 1 : -1;
    turn = Math.sign(turn);
    if (input.steerX * turn > 0.25) return false;
    let w = this.byId.get(f.id);
    if (!w) {
      w = { f, share: 0, turn, from: yearOf(s.yaw), mixed: false, since: -1 };
      this.byId.set(f.id, w);
      this.wound.push(w);
    } else if (w.share < 0.25) {
      w.turn = turn;
      w.share = 0;
      w.mixed = false;
      w.from = yearOf(s.yaw);
    } else if (w.turn !== turn) {
      // Wound from the other side the rest goes on all the same.
      w.turn = turn;
      w.mixed = true;
    }
    this.spool = f;
    this.hold = 0;
    this.away = 0;
    this.r = Math.max(d, 20);
    this.bearing = Math.atan2(x, z);
    return true;
  }

  private steer(s: FlightState, input: FlightInput, f: Spool, dt: number): void {
    const K = Config.quilt;
    const F = Config.flight;
    const w = this.byId.get(f.id)!;
    const x = s.x - f.x;
    const z = s.z - f.z;
    const d = Math.hypot(x, z) || 1;
    const out = clamp(input.steerX * w.turn, -1, 1);
    this.away = out > K.slipStick ? this.away + dt : 0;
    if (this.away > K.slipTime || d > K.catchAt * 1.35 || s.trick.kind === 'dive') {
      // (Let go a moment early, it is full all the same.)
      if (w.share > 0.9) return this.finish(w, f);
      this.spent = f;
      this.spool = null;
      this.hold = 0;
      return;
    }
    this.hold = Math.min(1, this.hold + dt / K.catchTime);
    const k = smoothstep(0, 1, this.hold) * (1 - smoothstep(K.slipStick * 0.6, 0.95, out));

    // A point a moment ahead on the circle: chasing it, the path settles onto it.
    const most = F.maxTurnRate * s.tune.turn * s.air.turn;
    const ring = Math.max(K.ring, s.speed / (most * 0.72));
    this.r += (ring - this.r) * expDecay(1.5, dt);
    const a = Math.atan2(x, z) + w.turn * clamp((s.speed * 0.9) / this.r, 0.25, 1);
    const ax = Math.sin(a) * this.r - x;
    const az = Math.cos(a) * this.r - z;
    const flat = Math.hypot(ax, az) || 1;
    const err = clamp(angleDelta(s.yaw, Math.atan2(ax, az)), -Math.PI / 2, Math.PI / 2);
    const rate = (2 * Math.sin(err) * s.speed * Math.cos(s.pitch)) / flat;
    input.steerX = lerp(input.steerX, clamp(-rate / most, -1, 1), k);
    // Up and down stay the bird's own, but it is drawn back beside the spool.
    const lo = f.y + K.ringLow;
    const hi = f.y + K.ringHigh;
    const want = clamp((clamp(s.y, lo, hi) - s.y) * 0.07, -0.7, 0.7);
    input.steerY = clamp(input.steerY * (1 - 0.6 * k) + want * k, -1, 1);
    // A dive's speed eases off to one the thread can hold.
    const top = most * 0.72 * (K.ring + 14);
    if (s.speed > top) s.speed += (top - s.speed) * expDecay(1.6, dt);

    const b = Math.atan2(s.x - f.x, s.z - f.z);
    const before = Math.floor(w.share * 12);
    w.share = Math.min(
      1,
      w.share + Math.max(0, angleDelta(this.bearing, b) * w.turn) / (TAU * K.lap),
    );
    this.bearing = b;
    const now = Math.floor(w.share * 12 + 1e-9);
    if (now > before) this.month = now;
    if (w.share >= 1) this.finish(w, f);
  }

  /** The year is round: the spool bursts, and throws the bird up. */
  private finish(w: Wound, f: Spool): void {
    w.share = 1;
    w.since = 0;
    if (w.turn > 0 && !w.mixed) this.rewound = true;
    this.burst = this.spent = f;
    this.spool = null;
    this.hold = 0;
    this.toss = Config.quilt.tossTime;
    this.watch = Config.quilt.watch;
  }
}
