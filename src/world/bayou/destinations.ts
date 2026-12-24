import { Config } from '../../core/Config';
import { hash2 } from '../noise';
import { landmarkDestinations, landmarkName } from '../landmarks';
import type { DestinationSource } from '../Destinations';
import { DOCK_LEN, STEAMER_HD, type BayouLayout, type Cabin, type Steamer } from './BayouLayout';

const CAMP_FIRST = [
  'Heron',
  'Egret',
  'Catfish',
  'Bullfrog',
  'Crawfish',
  'Willow',
  'Lantern',
  'Moss',
  'Turtle',
  'Pelican',
];
const CAMP_KIND = ['Camp', 'Landing', 'Cabin', 'Bend'];
const BOAT_FIRST = ['Evening', 'Magnolia', 'Bayou', 'River', 'Cotton', 'Silver', 'Morning'];
const BOAT_KIND = ['Belle', 'Star', 'Queen', 'Rose'];

/**
 * Firefly Bayou's journeys lead down the bayous to a cabin (the cairn at the end of its dock,
 * the beacon on the water before it) or out across a lake to a sunk paddle steamer (the cairn
 * on her bow). The home cabin and steamer belong to the opening; the Old Cypress is a find.
 */
export function bayouDestinations(L: BayouLayout): DestinationSource {
  const cabins: Cabin[] = [];
  const steamers: Steamer[] = [];
  return landmarkDestinations(
    (x, z, R, out) => {
      cabins.length = 0;
      L.cabinsNear(x, z, R, cabins);
      for (const C of cabins) {
        if (C.home) continue;
        const fx = Math.sin(C.yaw);
        const fz = Math.cos(C.yaw);
        const rx = C.x + fx * (DOCK_LEN + 3) + Math.cos(C.yaw) * 1.9;
        const rz = C.z + fz * (DOCK_LEN + 3) - Math.sin(C.yaw) * 1.9;
        out.push({
          id: `bayou-cabin:${Math.round(C.x)},${Math.round(C.z)}`,
          name: landmarkName(hash2(Math.round(C.x), Math.round(C.z), 931), CAMP_FIRST, CAMP_KIND),
          x: C.x,
          z: C.z,
          end: { x: C.x + fx * (DOCK_LEN + 26), z: C.z + fz * (DOCK_LEN + 26) },
          roost: { x: rx, y: 1.05, z: rz, yaw: C.yaw },
        });
      }
      steamers.length = 0;
      L.steamersNear(x, z, R, steamers);
      for (const S of steamers) {
        if (S.home) continue;
        const name = `the ${landmarkName(hash2(Math.round(S.x), Math.round(S.z), 932), BOAT_FIRST, BOAT_KIND)}`;
        out.push({
          id: `bayou-steamer:${Math.round(S.x)},${Math.round(S.z)}`,
          name: name[0].toUpperCase() + name.slice(1),
          x: S.x,
          z: S.z,
          aside: STEAMER_HD + 28,
          // The cairn on her texas deck, out over the bow.
          roost: {
            x: S.x + Math.sin(S.yaw) * 11.5,
            y: 2.95,
            z: S.z + Math.cos(S.yaw) * 11.5,
            yaw: S.yaw,
          },
        });
      }
    },
    (x, z) => Math.max(L.height(x, z), Config.world.waterLevel),
  );
}
