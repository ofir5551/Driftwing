import { Config } from '../../core/Config';
import { defineFinds, orbitAny, type DiscoveryDef } from '../Discoveries';
import type { Body, Moon, OrbitLayout } from './OrbitLayout';

/**
 * Quiet Orbit's finds: the old probe with its golden record, far off and high (no ribbon leads
 * there); a whole turn round one small moon (the ribbons leave it after half: stay in its orbit);
 * and at night, a glide down inside the glowing deck.
 */
export function orbitFinds(L: OrbitLayout): DiscoveryDef[] {
  const P = L.probe;
  const near: Body[] = [];
  return defineFinds('orbit', {
    probe: { at: (x, y, z) => Math.hypot(x - P.x, y - P.y, z - P.z) < 32 },
    moon: {
      around: orbitAny<Moon>(
        (x, z) => {
          let best: Moon | null = null;
          let bd = Infinity;
          for (const b of L.bodiesNear(x, z, 160, near)) {
            const d = Math.hypot(b.x - x, b.z - z);
            if (b.kind === 'moon' && d < bd) {
              bd = d;
              best = b;
            }
          }
          return best;
        },
        (m, x, y, z) =>
          Math.hypot(x - m.x, z - m.z) < m.r * 3.2 + 10 && Math.abs(y - m.y) < m.r * 1.6,
        (m, out) => {
          out.x = m.x;
          out.z = m.z;
        },
      ),
    },
    glow: { night: true, dwell: 1.2, at: (_x, y) => y < Config.orbit.deck - 0.5 },
  });
}
