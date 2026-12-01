import { Config } from '../../core/Config';
import { defineFinds, type DiscoveryDef } from '../Discoveries';
import type { SaltLayout } from './SaltLayout';

/**
 * Salt Mirror's finds: atop the home island (the ribbons only swing round its shoulders), a
 * full turn round the old train, and a skim along the mirror itself after dark, low enough to
 * fly between the two skies of stars (the ribbons keep a few metres higher).
 */
export function saltFinds(L: SaltLayout): DiscoveryDef[] {
  const home = L.island(0, 0)!;
  const T = L.train;
  return defineFinds('salt', {
    summit: {
      at: (x, y, z) =>
        Math.hypot(x - home.tx, z - home.tz) < 28 && y > home.top - 4 && y < home.top + 9,
    },
    train: {
      around: (x, y, z, out) => {
        out.x = T.x;
        out.z = T.z;
        const r = Math.hypot(x - T.x, z - T.z);
        return r > 12 && r < 130 && y < T.top + 40;
      },
    },
    stars: {
      night: true,
      dwell: 3,
      at: (x, y, z) => y < Config.world.waterLevel + 2.5 && L.height(x, z) < 0 && !L.onIsland(x, z),
    },
  });
}
