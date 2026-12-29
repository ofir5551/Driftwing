import type { DestinationSource } from '../Destinations';
import { landmarkDestinations, landmarkName } from '../landmarks';
import { ARCH_R, HOUSE, HULL, TEMPLE, type DeepLayout, type Site } from './DeepLayout';

const HOUSE_FIRST = ['Starfish', 'Seahorse', 'Limpet', 'Periwinkle', 'Nautilus', 'Cockle'];
const HOUSE_KIND = ['House', 'Station', 'Lodge'];
const WRECK_FIRST = ['Marigold', 'Heron', 'Good Hope', 'Persephone', 'Evening Star', 'Albatross'];
const WRECK_KIND = ['Wreck', 'Galleon', 'Rest'];
const TEMPLE_FIRST = ['Drowned', 'Silent', 'Moonlit', 'Forgotten', 'Tidal'];
const TEMPLE_KIND = ['Temple', 'Colonnade', 'Sanctuary'];
const ARCH_FIRST = ['Coral', 'Sunken', 'Angelfish', 'Rainbow', 'Turtle'];
const ARCH_KIND = ['Gate', 'Arch', 'Window'];

/** How far beside a landmark's middle the beacon stands, and the cairn on its other side. */
const HOUSE_ASIDE = HOUSE.out + HOUSE.pod + 22;
const WRECK_ASIDE = HULL.a + 24;

/**
 * Whalesong Deep's journeys: to an undersea house with its lamps lit, a galleon on her side (the
 * beacon beside each), or through a drowned temple's nave or a reef arch, where the beacon
 * stands in the very middle. The opening's arch is not one of them.
 */
export function deepDestinations(L: DeepLayout): DestinationSource {
  const near: Site[] = [];
  return landmarkDestinations(
    (x, z, R, out) => {
      for (const s of L.sitesNear(x, z, R, near)) {
        if (s.home || s.kind === 'spire' || s.kind === 'bones') continue;
        const id = `deep-${s.kind}:${Math.round(s.x)},${Math.round(s.z)}`;
        // The cairn stands on the floor beside it, on the side the bird comes from.
        const way = Math.atan2(x - s.x, z - s.z);
        const cairn = (off: number, turn: number) => {
          const rx = s.x + Math.sin(way + turn) * off;
          const rz = s.z + Math.cos(way + turn) * off;
          return { x: rx, y: L.height(rx, rz), z: rz, yaw: way };
        };
        if (s.kind === 'house')
          out.push({
            id,
            name: landmarkName(s.n, HOUSE_FIRST, HOUSE_KIND),
            x: s.x,
            z: s.z,
            aside: HOUSE_ASIDE,
            roost: cairn(HOUSE_ASIDE - 12, 0.5),
          });
        else if (s.kind === 'wreck')
          out.push({
            id,
            name: landmarkName(s.n, WRECK_FIRST, WRECK_KIND),
            x: s.x,
            z: s.z,
            aside: WRECK_ASIDE,
            roost: cairn(WRECK_ASIDE - 14, 0.5),
          });
        else {
          const temple = s.kind === 'temple';
          // On its long axis (an arch's way through is along its yaw too), before the mouth.
          const ax = Math.sin(s.yaw);
          const az = Math.cos(s.yaw);
          const side = (x - s.x) * ax + (z - s.z) * az > 0 ? 1 : -1;
          const off = (temple ? TEMPLE.half + 16 : 24) * side;
          const lat = temple ? 9 : ARCH_R * 0.55;
          const rx = s.x + ax * off + az * lat;
          const rz = s.z + az * off - ax * lat;
          out.push({
            id,
            name: temple
              ? landmarkName(s.n, TEMPLE_FIRST, TEMPLE_KIND)
              : landmarkName(s.n, ARCH_FIRST, ARCH_KIND),
            x: s.x,
            z: s.z,
            roost: { x: rx, y: L.height(rx, rz), z: rz, yaw: s.yaw + (side > 0 ? 0 : Math.PI) },
          });
        }
      }
    },
    (x, z) => L.height(x, z),
  );
}
