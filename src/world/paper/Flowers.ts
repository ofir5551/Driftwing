import { Config } from '../../core/Config';
import { clamp } from '../../core/math';
import type { FlightState } from '../../player/FlightModel';
import type { Flower, PaperLayout } from './PaperLayout';

/** A flower the bird has woken. */
export interface Waking {
  readonly f: Flower;
  /** 0..1: how far its petals are open. */
  open: number;
  /** s since its colour burst out (-1: not yet). */
  since: number;
}

/**
 * Which flowers have opened (pure). A sleeping one begins to unfold as the bird comes near; as
 * the bird passes over its heart (or once it is wide open, whichever comes first) its colour
 * bursts out, and the burst tosses the bird up, so that it sees the wave run out over the land
 * below. A flower opens once and stays open for the flight.
 */
export class Flowers {
  readonly awake: Waking[] = [];
  /** The flower whose colour burst out this step, or null. */
  burst: Flower | null = null;
  private readonly known = new Map<string, Waking>();
  private readonly near: Flower[] = [];
  private look = 0;
  /** s left of the push of the last burst. */
  private push = 0;

  constructor(private readonly L: PaperLayout) {}

  /** Whether it is still shut, untouched. */
  asleep(f: Flower): boolean {
    return !this.known.has(f.id);
  }

  state(f: Flower): Waking | undefined {
    return this.known.get(f.id);
  }

  /** All shut again (a new flight). */
  reset(): void {
    this.awake.length = 0;
    this.known.clear();
    this.burst = null;
    this.push = 0;
  }

  wake(f: Flower): void {
    if (this.known.has(f.id)) return;
    const w: Waking = { f, open: 0, since: -1 };
    this.known.set(f.id, w);
    this.awake.push(w);
  }

  step(s: FlightState, dt: number): void {
    const K = Config.paper;
    this.burst = null;
    // The plan is only asked now and then: at 70 m/s that is still every few metres.
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 0.1;
      this.near.length = 0;
      this.L.flowersNear(s.x, s.z, K.wake, this.near);
      for (const f of this.near) if (s.y < f.heart + K.wakeHigh) this.wake(f);
    }
    for (const w of this.awake) {
      if (w.since >= 0) {
        w.since += dt;
        w.open = 1;
        continue;
      }
      w.open = Math.min(1, w.open + dt / K.openTime);
      const d = Math.hypot(w.f.x - s.x, w.f.z - s.z);
      if (w.open >= 1 || (w.open > K.burstAt && d < K.burstNear)) {
        w.since = 0;
        this.burst = w.f;
        // Only a bird over the flower is thrown up by it.
        if (d < K.wake) this.push = K.tossTime;
      }
    }
    if (this.push > 0) {
      this.push -= dt;
      // Swelling in and easing out, so it lifts rather than jolts.
      const u = clamp(1 - this.push / K.tossTime, 0, 1);
      s.liftVy = Math.max(s.liftVy, K.toss * Math.sin(Math.PI * Math.sqrt(u)));
    }
  }
}
