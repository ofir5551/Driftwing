import { Config } from '../../core/Config';
import type { DestinationSource } from '../Destinations';
import { landmarkDestinations, landmarkName } from '../landmarks';
import { hash2 } from '../noise';
import { orbitRadius } from './gravity';
import { dockOf, type Body, type OrbitLayout } from './OrbitLayout';

const MOON_FIRST = [
  'Thyme',
  'Pebble',
  'Lamplighter',
  'Clover',
  'Teacup',
  'Sparrow',
  'Marble',
  'Juniper',
  'Button',
];
const MOON_KIND = ['Moon', 'Moonlet', 'World', 'Rock'];
const RING_FIRST = ['Meadow', 'Orchard', 'Willow', 'Garden', 'Harvest', 'Morning'];
const RING_KIND = ['Ring', 'Wheel', 'Halo'];

/**
 * Quiet Orbit's journeys: to a garden moon (the beacon beside it, the cairn on its crown), or
 * to a garden ring (the beacon in the very middle, so arriving is flying through; the cairn on
 * the dock before its mouth). The home ring and moon belong to the opening.
 */
export function orbitDestinations(L: OrbitLayout): DestinationSource {
  const near: Body[] = [];
  return landmarkDestinations(
    (x, z, R, out) => {
      for (const b of L.bodiesNear(x, z, R, near)) {
        const i = Math.round(b.x);
        const j = Math.round(b.z);
        const n = hash2(i, j, 931);
        if (b.kind === 'moon' && b.garden && !b.home) {
          const yaw = Math.atan2(x - b.x, z - b.z);
          out.push({
            id: `orbit-moon:${i},${j}`,
            name: landmarkName(n, MOON_FIRST, MOON_KIND),
            x: b.x,
            z: b.z,
            aside: orbitRadius(b.r),
            roost: { x: b.x, y: b.y + b.r * 0.995, z: b.z, yaw },
          });
        } else if (b.kind === 'ring' && !b.home) {
          const side = (x - b.x) * Math.sin(b.yaw) + (z - b.z) * Math.cos(b.yaw) > 0 ? 1 : -1;
          const dock = dockOf(b, side);
          out.push({
            id: `orbit-ring:${i},${j}`,
            name: landmarkName(n, RING_FIRST, RING_KIND),
            x: b.x,
            z: b.z,
            roost: { ...dock, yaw: b.yaw + (side > 0 ? 0 : Math.PI) },
          });
        }
      }
    },
    () => Config.orbit.deck,
  );
}
