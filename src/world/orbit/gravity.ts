import { Config } from '../../core/Config';
import { angleDelta, clamp, smoothstep } from '../../core/math';
import type { FlightInput, FlightState } from '../../player/FlightModel';
import type { Moon, OrbitLayout } from './OrbitLayout';

/**
 * A small moon's pull (pure, unit-tested). Flying past one, the bird is drawn round it, picks
 * up speed as it swings, and is let go with a parting boost: what the updrafts are elsewhere.
 * It is a hand on the stick, not a trap: the pull only helps a bird already passing by, never
 * one heading in or steering away, and it lets go after about half a turn, so nothing is ever
 * captured. A bird that keeps steering in may circle for as long as it likes.
 */
export class Swing {
  /** The moon the bird is swinging round. */
  private moon: Moon | null = null;
  /** Radians swung round it (signed), and the bearing last step. */
  private swept = 0;
  private bearing = 0;

  /** The pull's strength this step, 0..1 (for the visuals and tests). */
  pull = 0;

  /** Advance one step, adding to the stick and the speed. Returns a parting boost's 0..1 or 0. */
  step(s: FlightState, input: FlightInput, L: OrbitLayout, dt: number): number {
    const O = Config.orbit;
    this.pull = 0;
    const m = L.moonAt(s.x, s.y, s.z);
    if (m !== this.moon) {
      const parting = this.moon && Math.abs(this.swept) > O.slingFrom ? this.swept : 0;
      this.moon = m;
      this.swept = 0;
      if (m) this.bearing = Math.atan2(s.x - m.x, s.z - m.z);
      if (parting !== 0) {
        const k = smoothstep(O.slingFrom * 0.5, O.pullSpan * 0.7, Math.abs(parting));
        s.speed += O.slingBoost * k;
        return k;
      }
      return 0;
    }
    if (!m) return 0;
    const dx = m.x - s.x;
    const dy = m.y - s.y;
    const dz = m.z - s.z;
    const flat = Math.hypot(dx, dz);
    const d = Math.hypot(flat, dy);
    // Straight over or under it a bearing means nothing.
    if (flat < 4) return 0;
    const b = Math.atan2(-dx, -dz);
    this.swept += angleDelta(this.bearing, b);
    this.bearing = b;
    // How far the nose points at the moon (1) or past it (0) or away (-1).
    const cp = Math.cos(s.pitch);
    const toward =
      (Math.sin(s.yaw) * cp * dx + Math.sin(s.pitch) * dy + Math.cos(s.yaw) * cp * dz) / (d || 1);
    const near = 1 - smoothstep(1.25, O.pullReach, d / m.r);
    const passing = 1 - smoothstep(0.35, 0.75, toward);
    const fresh = 1 - smoothstep(O.pullSpan * 0.75, O.pullSpan, Math.abs(this.swept));
    const pull = near * passing * fresh;
    // Which way to steer to bring the nose round toward it (+1: right).
    const side = angleDelta(s.yaw, Math.atan2(dx, dz)) > 0 ? -1 : 1;
    const against = clamp(-input.steerX * side, 0, 1);
    const free = 1 - smoothstep(0.1, 0.5, against);
    this.pull = pull * free;
    if (this.pull <= 0) return 0;
    input.steerX = clamp(input.steerX + side * O.pullTurn * this.pull, -1, 1);
    // A little toward its height as well, so the swing stays level with it.
    input.steerY = clamp(input.steerY + clamp(dy / m.r, -1, 1) * 0.25 * this.pull, -1, 1);
    const top = Config.flight.cruiseSpeed * (s.tune.speed + s.air.speed) * O.pullTop;
    if (s.speed < top) s.speed = Math.min(top, s.speed + O.pullSpeed * this.pull * dt);
    return 0;
  }
}
