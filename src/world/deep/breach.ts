import { Config } from '../../core/Config';
import { clamp } from '../../core/math';
import type { FlightInput, FlightState } from '../../player/FlightModel';

/**
 * Leaping out through the sea's surface (pure, unit-tested). Under water the bird swims as it
 * likes; over the surface there is nothing to hold it up in its helmet, so it flies a dolphin's
 * arc: thrown on by the climb it left the water with, up, over, and back in nose first. The arc
 * is steered through the input, so the nose follows it by the flight model's own springs, and
 * turning left and right stays the player's.
 */
export class Breach {
  /** Out of the water now. */
  out = false;
  /** Seconds out, and the highest it got over the surface (m), this leap. */
  time = 0;
  height = 0;
  /** m/s the arc rises at now. */
  private vy = 0;

  /** Advance one step before the flight's own. */
  step(s: FlightState, input: FlightInput, surface: number, dt: number): void {
    const D = Config.deep;
    if (s.y <= surface) {
      this.out = false;
      return;
    }
    if (!this.out) {
      this.out = true;
      this.time = 0;
      this.height = 0;
      const vy = Math.sin(s.pitch) * s.speed + s.liftVy;
      this.vy = clamp(vy * D.leapKick, D.leapMin, D.leapMax);
    }
    this.time += dt;
    this.height = Math.max(this.height, s.y - surface);
    this.vy -= D.leapGravity * dt;
    // The pitch that carries the bird along the arc at this speed; the nose is a spring's lag
    // behind, so ask for where the arc will be a moment on.
    const flat = Math.max(8, s.speed);
    const arc = Math.max(Math.atan2(this.vy - D.leapGravity * 0.12, flat), -D.leapPull);
    // A fast bird comes out far steeper than its arc: the harder it is asked over, the sooner it
    // is on it, or the lag alone would fling it twice as high.
    const want = arc - Math.max(0, s.pitch - arc) * 0.9;
    const F = Config.flight;
    const limit = want > 0 ? F.maxClimb * s.air.climb : F.maxDive * s.air.dive;
    input.steerY = clamp(want / limit, -1, 1);
    // The climb it left the water with is all in the arc: wings beating out here, or a stroke or a
    // jelly's toss still under way, add nothing to it, so every bird's leap keeps its shape.
    s.liftVy = Math.min(s.liftVy, 0);
  }
}
