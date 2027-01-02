import { defineFinds, type DiscoveryDef, orbitAny } from '../Discoveries';
import type { HollowLayout, Village } from './HollowLayout';
import { nearest } from './roll';

/** What the World knows of the flight so far. */
export interface Feats {
  /** Times round the valley along the ground, in one go (signed). */
  lap(): number;
  /** Pearls threaded since the bird last came into the middle. */
  threaded(): number;
}

/**
 * Hollow Sky's finds: once right round the valley, back to where it began, with the whole land
 * turning by; three pearls on one thread, never leaving the middle; and round a bell tower when
 * its lamps are lit (softly, by night).
 */
export function hollowFinds(L: HollowLayout, feats: Feats): DiscoveryDef[] {
  return defineFinds('hollow', {
    lap: { at: () => Math.abs(feats.lap()) >= 1 },
    string: { at: () => feats.threaded() >= 3 },
    bell: {
      night: true,
      around: orbitAny<Village>(
        (x, z) => {
          const v = L.villageNear(x, z, 62);
          return v && v.heart === 'tower' ? { ...v, x: nearest(v.x, x) } : null;
        },
        (v, x, y, z) => Math.hypot(x - v.x, z - v.z) < 62 && y < v.y + 62,
        (v, out) => {
          out.x = v.x;
          out.z = v.z;
        },
      ),
    },
  });
}
