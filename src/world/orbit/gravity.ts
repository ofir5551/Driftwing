import { Config } from '../../core/Config';
import { angleDelta, clamp, expDecay, lerp, smoothstep } from '../../core/math';
import type { FlightInput, FlightState } from '../../player/FlightModel';
import type { Moon, OrbitLayout } from './OrbitLayout';

const TAU = Math.PI * 2;

/** How far (m) from the middle of a moon of radius `r` its orbit runs. */
export function orbitRadius(r: number): number {
  return r * Config.orbit.orbitAt + Config.orbit.orbitClear;
}

/**
 * A small moon's gravity (pure, unit-tested). A bird flying close is caught: the pull takes the
 * stick over a second or so and settles it into an orbit, a circle on a plane of its own (the
 * way it came in, tilted or level). Caught, the stick shapes the orbit: up and down tip its
 * plane, toward the moon draws it in. Speed builds lap by lap. Steering away lets go, with a
 * fling that is stronger the longer the bird went round; left alone, the moon lets go by itself
 * after a few laps, so nobody is ever stuck.
 */
export class Orbiter {
  /** The moon that holds the bird. */
  moon: Moon | null = null;
  /** 0..1: how far it has the stick (eases in as the bird is caught). */
  hold = 0;
  /** Radians gone round it. */
  swept = 0;
  /** The orbit's axis (unit): the bird goes round it counterclockwise, seen from its tip. */
  private nx = 0;
  private ny = 1;
  private nz = 0;
  /** The orbit's radius now: starts where the bird was caught and eases in. */
  private r = 0;
  /** Seconds the stick has asked to leave. */
  private away = 0;
  /** The moon that last let go: it doesn't catch again until the bird is clear of it. */
  private spent: Moon | null = null;

  /** -1..1: which way the moon lies (+1: left, the way yaw grows), times the hold. */
  get gaze(): number {
    return this.moon ? Math.sign(this.ny) * this.hold : 0;
  }

  /** Advance one step, steering through `input`. Returns the fling's 0..1 as it lets go, or 0. */
  step(s: FlightState, input: FlightInput, L: OrbitLayout, dt: number): number {
    if (!this.moon) {
      const m = L.moonAt(s.x, s.y, s.z);
      if (m !== this.spent) this.spent = null;
      if (!m || this.spent || !this.catch(s, input, m)) return 0;
    }
    return this.steer(s, input, this.moon!, dt);
  }

  /** Caught, if the bird is coming by rather than leaving, and the stick isn't held away. */
  private catch(s: FlightState, input: FlightInput, m: Moon): boolean {
    const x = s.x - m.x;
    const y = s.y - m.y;
    const z = s.z - m.z;
    const d = Math.hypot(x, y, z) || 1;
    // Right over or under it there is no telling which way round.
    if (Math.abs(y) > d * 0.8 || s.trick.kind === 'dive') return false;
    const cp = Math.cos(s.pitch);
    const vx = Math.sin(s.yaw) * cp;
    const vy = Math.sin(s.pitch);
    const vz = Math.cos(s.yaw) * cp;
    if (x * vx + y * vy + z * vz > d * 0.25) return false;
    // The plane through the moon that holds the bird's place and its way: their cross product.
    let nx = y * vz - z * vy;
    let ny = z * vx - x * vz;
    let nz = x * vy - y * vx;
    // Heading straight in: go round the way it is already turning.
    if (Math.abs(ny) < d * 0.12) {
      nx = nz = 0;
      ny = s.turnSpring.x < 0 ? -1 : 1;
    }
    if (input.steerX * Math.sign(ny) > 0.25) return false;
    this.axis(nx, ny, nz);
    this.moon = m;
    this.hold = 0;
    this.swept = 0;
    this.away = 0;
    this.r = Math.max(d, m.r);
    return true;
  }

  /** Set the orbit's axis, tipped no farther than the bird can climb. */
  private axis(x: number, y: number, z: number): void {
    const flat = Math.hypot(x, z);
    const tilt = Math.min(Math.atan2(flat, Math.abs(y)), Config.orbit.orbitTilt);
    const k = flat > 1e-6 ? Math.sin(tilt) / flat : 0;
    this.nx = x * k;
    this.nz = z * k;
    this.ny = Math.cos(tilt) * (y < 0 ? -1 : 1);
  }

  private steer(s: FlightState, input: FlightInput, m: Moon, dt: number): number {
    const O = Config.orbit;
    const F = Config.flight;
    const turn = Math.sign(this.ny);
    // The stick: away from the moon (1) or in toward it.
    const out = clamp(input.steerX * turn, -1, 1);
    const inward = Math.max(0, -out);
    this.away = out > O.breakStick ? this.away + dt : 0;
    const x = s.x - m.x;
    const y = s.y - m.y;
    const z = s.z - m.z;
    const far = Math.hypot(x, y, z) > m.r * O.catchReach * 1.2;
    const done = this.swept > O.orbitLaps * TAU && inward < 0.15;
    if (this.away > O.breakTime || far || done || s.trick.kind === 'dive') return this.release(s);

    this.hold = Math.min(1, this.hold + dt / O.catchTime);
    const w = smoothstep(0, 1, this.hold) * (1 - smoothstep(O.breakStick * 0.6, 0.9, out));

    // Where the bird is on its plane: outward (u) and onward (t = axis x u).
    let off = x * this.nx + y * this.ny + z * this.nz;
    let ux = x - this.nx * off;
    let uy = y - this.ny * off;
    let uz = z - this.nz * off;
    let d = Math.hypot(ux, uy, uz) || 1;
    ux /= d;
    uy /= d;
    uz /= d;
    let tx = this.ny * uz - this.nz * uy;
    let ty = this.nz * ux - this.nx * uz;
    let tz = this.nx * uy - this.ny * ux;
    // Up and down on the stick tip the plane about the bird, so the way on rises or falls.
    const tip = clamp(input.steerY, -1, 1) * turn * O.orbitTip * w * dt;
    if (tip !== 0) {
      this.axis(this.nx - tx * tip, this.ny - ty * tip, this.nz - tz * tip);
      off = x * this.nx + y * this.ny + z * this.nz;
      ux = x - this.nx * off;
      uy = y - this.ny * off;
      uz = z - this.nz * off;
      d = Math.hypot(ux, uy, uz) || 1;
      ux /= d;
      uy /= d;
      uz /= d;
      tx = this.ny * uz - this.nz * uy;
      ty = this.nz * ux - this.nx * uz;
      tz = this.nx * uy - this.ny * ux;
    }

    // Aim at a point a moment ahead on the orbit: chasing it, the path settles onto the circle.
    const goal = lerp(orbitRadius(m.r), m.r * O.orbitIn + O.orbitClear * 0.7, inward);
    this.r += (goal - this.r) * expDecay(O.orbitEase, dt);
    const a = clamp((s.speed * O.orbitLead) / this.r, 0.2, 1);
    const ca = Math.cos(a) * this.r;
    const sa = Math.sin(a) * this.r;
    const ax = ux * ca + tx * sa - x;
    const ay = uy * ca + ty * sa - y;
    const az = uz * ca + tz * sa - z;
    const flat = Math.hypot(ax, az) || 1;
    // The arc from the nose to that point bends by 2 sin(angle) / distance; the stick asks for
    // that much turn at this speed.
    const err = clamp(angleDelta(s.yaw, Math.atan2(ax, az)), -Math.PI / 2, Math.PI / 2);
    const most = F.maxTurnRate * s.tune.turn * s.air.turn;
    const rate = (2 * Math.sin(err) * s.speed * Math.cos(s.pitch)) / flat;
    const p = Math.atan2(ay, flat) * 1.25;
    const limit = p > 0 ? F.maxClimb * s.air.climb : F.maxDive * s.air.dive;
    input.steerX = lerp(input.steerX, clamp(-rate / most, -1, 1), w);
    input.steerY = lerp(input.steerY, clamp(p / limit, -1, 1), w);

    // Faster lap by lap, but never too fast for the bird to hold the turn.
    const laps = Math.min(this.swept / TAU, O.orbitLaps);
    const cruise = F.cruiseSpeed * (s.tune.speed + s.air.speed);
    const top = Math.min(cruise * (O.orbitSpeed + O.orbitGain * laps), most * this.r * 0.72);
    if (s.speed < top) s.speed = Math.min(top, s.speed + O.pullSpeed * w * dt);
    const cp = Math.cos(s.pitch);
    const along = Math.sin(s.yaw) * cp * tx + Math.sin(s.pitch) * ty + Math.cos(s.yaw) * cp * tz;
    this.swept = Math.max(0, this.swept + (along * s.speed * dt) / d);
    return 0;
  }

  /** Let go: flung on along its way, the harder the longer it went round. */
  private release(s: FlightState): number {
    const O = Config.orbit;
    const half = smoothstep(O.slingFrom, Math.PI, this.swept);
    const laps = clamp((this.swept - Math.PI) / (TAU * O.orbitLaps - Math.PI), 0, 1);
    s.speed += O.slingBoost * half + O.slingLaps * laps;
    this.spent = this.moon;
    this.moon = null;
    this.hold = 0;
    return half * (0.5 + 0.5 * laps);
  }
}
