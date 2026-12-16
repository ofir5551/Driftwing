import { defineFinds, orbitAny, type DiscoveryDef } from '../Discoveries';
import { CABIN_TOP, type BayouLayout, type Cabin } from './BayouLayout';

/**
 * Firefly Bayou's finds: atop the Old Cypress (the ribbons only swing round it, below its
 * crown), a full turn round the home steamer sunk in Moon Lake, and after dark a full turn
 * round any cabin with its lantern lit (the ribbons pass cabins, never circle one).
 */
export function bayouFinds(L: BayouLayout): DiscoveryDef[] {
  const G = L.giant;
  const S = L.homeSteamer;
  return defineFinds('bayou', {
    cypress: {
      at: (x, y, z) => Math.hypot(x - G.x, z - G.z) < G.r * 0.75 && y > G.top - 4 && y < G.top + 12,
    },
    steamer: {
      around: (x, y, z, out) => {
        out.x = S.x;
        out.z = S.z;
        const r = Math.hypot(x - S.x, z - S.z);
        return r > 14 && r < 120 && y < 45;
      },
    },
    cabin: {
      night: true,
      around: orbitAny<Cabin>(
        (x, z) => L.cabinNear(x, z, 80),
        (c, x, y, z) => {
          const r = Math.hypot(x - c.x, z - c.z);
          return r > 7 && r < 75 && y < CABIN_TOP + 30;
        },
        (c, out) => {
          out.x = c.x;
          out.z = c.z;
        },
      ),
    },
  });
}
