import { Config } from '../core/Config';
import { clamp, expDecay } from '../core/math';

/**
 * Where the beacon is when it is off the screen: which edge to glow on and how strongly. Pure
 * (no Three.js, no DOM): the caller hands it the beacon in camera space, so it is the same on
 * every level and testable in Node.
 *
 * Calm by design: it waits a moment before it shows (a turn that sweeps the beacon off-screen
 * and back never lights it), it eases in and out, and it stays out of the way while the beacon
 * is in view. The way in and the way out use different edges of the view (hysteresis), so a
 * beacon at the screen's edge does not make it flicker.
 */
export class BeaconBearing {
  /** -1 left edge, 1 right edge (kept while it fades out, so it never jumps sides as it goes). */
  side: -1 | 1 = 1;
  /** 0..1 how present the hint is: eased in once the beacon has been away, out once it is back. */
  strength = 0;
  /**
   * 0..1 how bright the edge glow is: faint with the beacon just off the screen, full with it
   * straight behind (eased, so a turn swells and settles it). Held while the hint fades out.
   */
  glow = 0;
  /** Seconds the beacon has been out of view. */
  private away = 0;
  private showing = false;

  /** Out of play or no beacon: fade at once and start the wait afresh. */
  reset(): void {
    this.away = 0;
    this.showing = false;
    this.strength = 0;
    this.glow = 0;
  }

  /**
   * Advance by dt. `right` and `ahead` are the beacon's horizontal offset in camera space
   * (metres right of and in front of the camera; behind is negative ahead). `halfFov` is half
   * the horizontal field of view (radians). `active` is false when there is no beacon to point
   * at (none up, the flight is over), so it fades out.
   */
  update(dt: number, right: number, ahead: number, halfFov: number, active: boolean): void {
    const K = Config.destinations;
    const dist = Math.hypot(right, ahead);
    // Off the centre line, 0 dead ahead, PI straight behind.
    const off = Math.abs(Math.atan2(right, ahead));
    let target = 0;
    if (active && dist > K.hintNear) {
      // Shown once it is past the screen's edge; hidden again only well inside it.
      const out = off > halfFov * (this.showing ? K.hintKeep : 1);
      if (out) {
        this.away += dt;
        if (this.away >= K.hintDelay) {
          if (!this.showing) this.side = right >= 0 ? 1 : -1;
          this.showing = true;
        }
      } else {
        this.away = 0;
        this.showing = false;
      }
      if (this.showing) {
        // Turn toward whichever way is shorter: a beacon behind keeps its side until it is
        // clearly on the other (a near-180 turn would otherwise swap edges back and forth).
        const s = right >= 0 ? 1 : -1;
        if (s !== this.side && off < Math.PI * 0.9) this.side = s;
        target = 1;
        // The glow is brighter the farther round the beacon is: a beacon behind wants the
        // clearest nudge, one just off the edge only a hint of warmth.
        const t = clamp((off - halfFov) / Math.max(0.01, Math.PI - halfFov), 0, 1);
        const level = K.hintGlowMin + (1 - K.hintGlowMin) * t;
        this.glow += (level - this.glow) * expDecay(K.hintGlowRate, dt);
      }
    } else {
      this.away = 0;
      this.showing = false;
    }
    const rate = target > this.strength ? K.hintFadeIn : K.hintFadeOut;
    this.strength += (target - this.strength) * expDecay(rate, dt);
    if (this.strength < 0.002) this.strength = target > 0 ? this.strength : 0;
  }
}

/** Half the horizontal field of view for a vertical fov (degrees) and an aspect (w / h). */
export function halfFovX(fovDeg: number, aspect: number): number {
  return Math.atan(Math.tan((fovDeg * Math.PI) / 360) * aspect);
}
