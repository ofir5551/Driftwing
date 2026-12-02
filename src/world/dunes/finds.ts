import { defineFinds, type DiscoveryDef } from '../Discoveries';
import type { DuneLayout } from './DuneLayout';
import { campfire } from './DuneScatter';

/**
 * The Dune Sea's finds: atop the Mother Dune (the ribbons only swing round its arms), a full
 * turn round the buried gate, and after dark a full turn low round the home oasis' campfire,
 * where the herders sit under the stars (the ribbons cross the oasis, never circle it).
 */
export function dunesFinds(L: DuneLayout): DiscoveryDef[] {
  const { star, ruin } = L.home;
  const fire = campfire(L.home.oasis);
  return defineFinds('dunes', {
    summit: {
      at: (x, y, z) =>
        Math.hypot(x - star.x, z - star.z) < 26 && y > star.top - 4 && y < star.top + 10,
    },
    gate: {
      around: (x, y, z, out) => {
        out.x = ruin.x;
        out.z = ruin.z;
        const r = Math.hypot(x - ruin.x, z - ruin.z);
        return r > 14 && r < 120 && y < L.height(x, z) + 45;
      },
    },
    fire: {
      night: true,
      around: (x, y, z, out) => {
        out.x = fire.x;
        out.z = fire.z;
        const r = Math.hypot(x - fire.x, z - fire.z);
        return r > 6 && r < 70 && y < L.height(x, z) + 22;
      },
    },
  });
}
