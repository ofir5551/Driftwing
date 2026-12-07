import { hash2 } from '../noise';
import { landmarkName } from '../landmarks';
import type { DestinationSource } from '../Destinations';
import { walkDestinations } from '../walk';
import { ARCH_OUT_X, type GlacierLayout, type Station } from './GlacierLayout';

const ARCH_FIRST = ['Crystal', 'Sapphire', 'Frost', 'Glass', 'Silent', 'Moon', 'Wind', 'Petrel'];
const ARCH_KIND = ['Arch', 'Bridge', 'Gate', 'Span'];
const STATION_FIRST = [
  'Halo',
  'Krill',
  'Skua',
  'Polar',
  'Lantern',
  'Southwind',
  'Ice',
  'Starlight',
];
const STATION_KIND = ['Station', 'Base', 'Camp', 'Hut'];
/** m beyond the rift's half width within which a station counts as beside the walk. */
const BESIDE = 110;

/**
 * The Glacier Shelf's journeys lead down the rift the bird is in (as the fjords' and the
 * canyons') to the next ice arch over it or the next station on the shelf beside it (never
 * the Blue Gate or the home station: the opening and a hidden find's neighbour). The beacon
 * stands on the water under the arch, so arriving is threading it; the cairn and its stray
 * stand on the shelf at the arch's end, or at the station's lip.
 */
export function glacierDestinations(L: GlacierLayout): DestinationSource {
  const stations: Station[] = [];
  const fr = { u: 0, v: 0 };
  return walkDestinations({
    heading: (x, z, yaw) => L.heading(x, z, yaw),
    toCentre: (x, z, out) => L.toCentre(x, z, out),
    ground: (x, z) => Math.max(L.ground(x, z), 0),
    inside: (x, z) => L.bank(x, z) < 0 && L.rb < 0 && L.sb > 0,
    near: (x, z, out) => {
      for (const a of L.nearArches(x, z)) {
        if (a.great) continue;
        L.archFrame(a, x, z, fr);
        if (Math.abs(fr.v) > 20 || Math.abs(fr.u) > a.r) continue;
        // The cairn on the shelf beyond the arch's end, facing back over the rift.
        const s = a.seed < 0.5 ? 1 : -1;
        const reach = a.r * ARCH_OUT_X + 12;
        const rx = a.x + Math.cos(a.yaw) * reach * s;
        const rz = a.z - Math.sin(a.yaw) * reach * s;
        out.push({
          id: `glacier-arch:${Math.round(a.x)},${Math.round(a.z)}`,
          name: landmarkName(hash2(Math.round(a.x), Math.round(a.z), 1301), ARCH_FIRST, ARCH_KIND),
          x: a.x,
          z: a.z,
          roost: { x: rx, y: L.ground(rx, rz), z: rz, yaw: a.yaw + (Math.PI / 2) * s },
        });
      }
      L.rift(x, z);
      const reach = L.rw + BESIDE;
      for (const st of L.stationsNear(x, z, reach, stations)) {
        if (st.home || Math.hypot(st.x - x, st.z - z) > reach) continue;
        out.push({
          id: `glacier-station:${Math.round(st.x)},${Math.round(st.z)}`,
          name: landmarkName(st.seed, STATION_FIRST, STATION_KIND),
          x: st.x,
          z: st.z,
          roost: { x: st.x, y: L.ground(st.x, st.z), z: st.z, yaw: st.yaw },
        });
      }
    },
  });
}
