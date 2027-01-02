import { Config } from '../../core/Config';
import { type Destination, type DestinationSource } from '../Destinations';
import { FLOCK_TINTS } from '../flockTints';
import { landmarkName, throughLight } from '../landmarks';
import { hash2 } from '../noise';
import type { HollowLayout, Village } from './HollowLayout';
import { AROUND, nearest } from './roll';

const FIRST = [
  'Over',
  'Under',
  'Ring',
  'Round',
  'Lull',
  'Tumble',
  'Somer',
  'Honey',
  'Lark',
  'Willow',
  'Half',
  'Merry',
] as const;
const KINDS = ['bell', 'brook', 'well', 'turn', 'hollow'] as const;

/** One word: Overbrook, Larkhollow. */
export function villageName(L: HollowLayout, v: Village): string {
  return landmarkName(hash2(v.n + 19, v.n * 3 + 23, L.seed + 95), FIRST, KINDS).replace(' ', '');
}

/** m from a village's square its light stands, at the edge of the roofs. */
const ASIDE = 30;

/**
 * The journeys lead to villages further down the valley, and by choice to one on the far side of
 * it: the light stands on the land overhead, and the way there is up.
 */
export function hollowDestinations(L: HollowLayout): DestinationSource {
  const near: Village[] = [];
  let over = true;
  return {
    next(x, z, yaw, first, skip): Destination | null {
      const K = Config.destinations;
      const way = Math.cos(yaw) >= 0 ? 1 : -1;
      // Up and over takes longer than straight on.
      const min = 950;
      const minOver = first ? 950 : 1500;
      for (const d of [way, -way]) {
        near.length = 0;
        L.villagesBetween(
          d > 0 ? z + min : z - K.maxRoute * 0.6,
          d > 0 ? z + K.maxRoute * 0.6 : z - min,
          near,
        );
        let best: Village | null = null;
        let bs = Infinity;
        for (const v of near) {
          if (skip.has(v.id)) continue;
          const off = Math.abs(nearest(v.x, x) - x) / (AROUND / 2);
          if (off > 0.5 && Math.abs(v.z - z) < minOver) continue;
          // Mostly overhead; now and then one on this side, a plain run down the river.
          const score = Math.abs(v.z - z) + (over ? 1 - off : off) * 900;
          if (score < bs) {
            bs = score;
            best = v;
          }
        }
        if (!best) continue;
        over = !over || hash2(best.n, 5, L.seed + 96) < 0.6;
        return destination(L, best, x, z, d);
      }
      return null;
    },
  };
}

function destination(L: HollowLayout, v: Village, x: number, z: number, way: number): Destination {
  const vx = nearest(v.x, x);
  const ex = vx;
  const ez = v.z - way * ASIDE;
  // Along the valley in its own numbers: once the bird is on that side this is where it flies.
  const steps = Math.max(2, Math.round(Math.abs(ez - z) / 40));
  const route = new Float64Array((steps + 1) * 2);
  for (let i = 0; i <= steps; i++) {
    route[i * 2] = ex;
    route[i * 2 + 1] = z + ((ez - z) * i) / steps;
  }
  const y = Math.max(L.height(ex, ez), 0);
  const rx = vx + 17;
  const rz = v.z - way * (ASIDE - 2);
  return {
    id: v.id,
    name: villageName(L, v),
    x: ex,
    y,
    z: ez,
    route,
    roost: { x: rx, y: Math.max(L.height(rx, rz), 0.1), z: rz, yaw: way > 0 ? Math.PI : 0 },
    tint: v.n % FLOCK_TINTS.length,
    beacon: 0.8,
    reached: throughLight(ex, y, ez),
  };
}
