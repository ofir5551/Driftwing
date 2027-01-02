import { Config } from '../../core/Config';
import { clamp, smoothstep } from '../../core/math';
import type { HollowLayout } from './HollowLayout';
import { RADIUS, type Roll } from './roll';

/** A pearl flown through: which, and for how long its rain has been falling (s). */
export interface Shower {
  readonly k: number;
  readonly z: number;
  /** The way the bird was going (1 or -1): most of it runs on ahead of it. */
  readonly on: number;
  since: number;
}

/**
 * The pearls on the axis: globes of water hanging where nothing weighs anything. One flown
 * through bursts, and its rain falls outward on every side: the whole ring of the valley under
 * and over it comes into flower, and stays so for the rest of the flight (pure).
 */
export class Pearls {
  readonly showers: Shower[] = [];
  /** Index of the pearl burst this step, or null. */
  burst: number | null = null;
  /** Pearls burst since the bird last left the middle. */
  threaded = 0;

  constructor(
    private readonly L: HollowLayout,
    private readonly roll: Roll,
  ) {}

  has(k: number): boolean {
    for (const s of this.showers) if (s.k === k) return true;
    return false;
  }

  step(x: number, y: number, z: number, yaw: number, dt: number): void {
    this.burst = null;
    for (const s of this.showers) s.since += dt;
    if (!this.roll.core) {
      this.threaded = 0;
      return;
    }
    const k = this.L.pearlNear(z);
    const pz = this.L.pearlZ(k);
    const r = Config.hollow.pearl;
    if (Math.hypot(x - this.roll.axis, y - RADIUS, z - pz) > r || this.has(k)) return;
    this.showers.push({ k, z: pz, on: Math.cos(yaw) < 0 ? -1 : 1, since: 0 });
    this.burst = k;
    this.threaded++;
  }

  /** The middle of the land a shower has coloured so far: it runs further on than back. */
  middle(s: Shower): number {
    const K = Config.hollow;
    return s.z + s.on * K.bloomOn * Math.max(this.reach(s) / K.bloomReach, 0);
  }

  /** How far (m) either way of that its colour has come. */
  reach(s: Shower): number {
    const K = Config.hollow;
    const u = clamp((s.since - K.bloomDelay) / K.bloomTime, 0, 1);
    // Out quickly, then slower and slower; nothing at all before the rain is down.
    return u <= 0 ? -100 : -40 + (K.bloomReach + 40) * (1 - (1 - u) ** 2.2);
  }

  /** 0..1 how far the land at z is in flower. */
  bloomAt(z: number): number {
    let b = 0;
    for (const s of this.showers) {
      const R = this.reach(s);
      b = Math.max(b, 1 - smoothstep(R - 46, R, Math.abs(z - this.middle(s))));
    }
    return b;
  }

  /** 0..1 how hard it rains on a bird at height y and z. */
  rainAt(y: number, z: number): number {
    const K = Config.hollow;
    let wet = 0;
    for (const s of this.showers) {
      if (s.since > 9) continue;
      const near = 1 - smoothstep(120, 330, Math.abs(z - s.z - s.on * K.rainOn));
      wet = Math.max(wet, near * smoothstep(0, 0.5, s.since) * (1 - smoothstep(5, 9, s.since)));
    }
    return wet * (0.55 + 0.45 * smoothstep(RADIUS, RADIUS * 0.4, y));
  }

  reset(): void {
    this.showers.length = 0;
    this.threaded = 0;
    this.burst = null;
  }
}
