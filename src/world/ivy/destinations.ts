import { hash2 } from '../noise';
import { landmarkDestinations, landmarkName } from '../landmarks';
import type { DestinationSource } from '../Destinations';
import { BK, type IvyLayout } from './IvyLayout';

const TOWER_FIRST = [
  'Old',
  'Glass',
  'Ivy',
  'Signal',
  'Union',
  'Clock',
  'Bell',
  'Copper',
  'Sky',
  'Fern',
];
const TOWER_KIND = ['Tower', 'Tower', 'Building', 'Spire'];
const PARK_FIRST = ['Heron', 'Willow', 'Lily', 'Fern', 'Moss', 'Swan', 'Linden', 'Elm', 'Deer'];
const PARK_KIND = ['Park', 'Gardens', 'Pond', 'Green'];

/**
 * Ivy City's journeys lead to a tall tower (the beacon in the avenue beside it, the cairn on
 * the pavement at its foot) or to a park's pond (the cairn on its bank). The Crown Tower, its
 * pool and the wheel belong to the opening and the hidden finds: never a destination.
 */
export function ivyDestinations(L: IvyLayout): DestinationSource {
  return landmarkDestinations(
    (x, z, R, out) => {
      L.forBlocks(x, z, R, (b) => {
        for (const B of b.buildings) {
          if (B.kind !== BK.Tower || B.y1 - B.y0 < 95) continue;
          const tx = (B.x0 + B.x1) / 2;
          const tz = (B.z0 + B.z1) / 2;
          // The avenue on the tower's nearer side.
          const left = tx - b.x0 + L.hA < b.x1 + L.hA - tx;
          const ax = left ? b.x0 - L.hA : b.x1 + L.hA;
          const rx = left ? b.x0 - 3 : b.x1 + 3;
          out.push({
            id: `ivy-tower:${Math.round(tx)},${Math.round(tz)}`,
            name: landmarkName(hash2(Math.round(tx), Math.round(tz), 951), TOWER_FIRST, TOWER_KIND),
            x: tx,
            z: tz,
            end: { x: ax, z: tz },
            roost: {
              x: rx,
              y: Math.max(L.height(rx, tz), 0.2),
              z: tz,
              yaw: left ? Math.PI / 2 : -Math.PI / 2,
            },
          });
        }
        const p = b.pond;
        if (p) {
          const rx = p.x + p.rx * 1.15;
          out.push({
            id: `ivy-park:${Math.round(p.x)},${Math.round(p.z)}`,
            name: landmarkName(hash2(Math.round(p.x), Math.round(p.z), 952), PARK_FIRST, PARK_KIND),
            x: p.x,
            z: p.z,
            roost: { x: rx, y: Math.max(L.height(rx, p.z), 0.2), z: p.z, yaw: Math.PI / 2 },
          });
        }
      });
    },
    (x, z) => Math.max(L.height(x, z), 0),
  );
}
