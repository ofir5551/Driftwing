import type { DestinationSource } from '../Destinations';
import { landmarkDestinations, landmarkName } from '../landmarks';
import { hash2 } from '../noise';
import { type Gate, type GatesLayout, TERRACE } from './GatesLayout';

const FIRST = [
  'Heron',
  'Morning',
  'Lantern',
  'Willow',
  'Whisper',
  'Halfway',
  'Amber',
  'Swallow',
  'Evening',
  'Juniper',
  'Wander',
  'Pilgrim',
] as const;
const KINDS = ['Gate', 'Ring', 'Door', 'Window', 'Arch'] as const;

export function gateName(L: GatesLayout, g: Gate): string {
  return landmarkName(hash2(Math.round(g.x) + 19, Math.round(g.z) + 23, L.seed + 97), FIRST, KINDS);
}

/** The journeys lead to rings further off: the light stands in the opening itself. */
export function gatesDestinations(L: GatesLayout): DestinationSource {
  const near: Gate[] = [];
  return landmarkDestinations(
    (x, z, R, out) => {
      near.length = 0;
      L.gatesNear(x, z, R, near);
      for (const g of near) {
        if (g.flat || g.r > 60 || g.id.startsWith('home')) continue;
        // Its cairn is on the terrace, to one side of the way through and on the way in.
        const side = (x - g.x) * g.nx + (z - g.z) * g.nz < 0 ? -1 : 1;
        const rx = g.x + g.nx * side * 8 + g.nz * 9;
        const rz = g.z + g.nz * side * 8 - g.nx * 9;
        out.push({
          id: g.id,
          name: gateName(L, g),
          x: g.x,
          z: g.z,
          beacon: 0.3,
          roost: {
            x: rx,
            y: g.foot + TERRACE.top,
            z: rz,
            yaw: Math.atan2(g.nx * side, g.nz * side),
          },
        });
      }
    },
    (x, z) => Math.max(L.height(x, z), 0),
  );
}
