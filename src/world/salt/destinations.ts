import { Config } from '../../core/Config';
import { hash2 } from '../noise';
import { landmarkDestinations, landmarkName } from '../landmarks';
import type { DestinationSource } from '../Destinations';
import type { Island, Lagoon, SaltLayout } from './SaltLayout';

const ISLE_FIRST = [
  'Condor',
  'Vicuña',
  'Cactus',
  'Fossil',
  'Fish',
  'Llama',
  'Puma',
  'Coral',
  'Wind',
];
const ISLE_KIND = ['Isle', 'Island', 'Rock', 'Hill'];
const LAGOON_FIRST = ['Red', 'Flamingo', 'Rose', 'Ember', 'Coral', 'Sunset', 'Crimson', 'Ruby'];
const LAGOON_KIND = ['Lagoon', 'Water', 'Pool'];

/**
 * Salt Mirror's journeys lead across the mirror to the next island (the beacon beside it, the
 * cairn on its ring of salt, on the side the bird comes from) or to a red lagoon (the cairn on
 * its borax rim). The home island and lagoon belong to the opening ribbon; the summit is a
 * hidden find: never a destination.
 */
export function saltDestinations(L: SaltLayout): DestinationSource {
  const isles: Island[] = [];
  const lagoons: Lagoon[] = [];
  const S = Config.salt;
  return landmarkDestinations(
    (x, z, R, out) => {
      isles.length = 0;
      L.islandsNear(x, z, R, isles);
      for (const I of isles) {
        if (I.home) continue;
        const a = Math.atan2(x - I.x, z - I.z);
        const r = L.shoreR(I, a) * (1 + S.apron * 0.5);
        const rx = I.x + Math.sin(a) * r;
        const rz = I.z + Math.cos(a) * r;
        out.push({
          id: `salt-isle:${Math.round(I.x)},${Math.round(I.z)}`,
          name: landmarkName(hash2(Math.round(I.x), Math.round(I.z), 881), ISLE_FIRST, ISLE_KIND),
          x: I.x,
          z: I.z,
          aside: L.reach(I) + 20,
          roost: { x: rx, y: S.crust, z: rz, yaw: a },
        });
      }
      lagoons.length = 0;
      L.lagoonsNear(x, z, R, lagoons);
      for (const G of lagoons) {
        if (G.home) continue;
        // The cairn on the rim, on the lagoon's long axis.
        const c = Math.cos(G.yaw);
        const s = Math.sin(G.yaw);
        const rx = G.x + c * G.rx * 1.12;
        const rz = G.z - s * G.rx * 1.12;
        out.push({
          id: `salt-lagoon:${Math.round(G.x)},${Math.round(G.z)}`,
          name: landmarkName(
            hash2(Math.round(G.x), Math.round(G.z), 882),
            LAGOON_FIRST,
            LAGOON_KIND,
          ),
          x: G.x,
          z: G.z,
          roost: { x: rx, y: Math.max(L.height(rx, rz), 0.1), z: rz, yaw: G.yaw },
        });
      }
    },
    (x, z) => Math.max(L.height(x, z), Config.world.waterLevel),
  );
}
