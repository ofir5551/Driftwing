import { defineFinds, type DiscoveryDef } from '../Discoveries';
import type { CoastLayout } from './CoastLayout';

/**
 * The Storm Coast's finds: atop the Old Man (no ribbon crosses its top), a full turn round the
 * Great Arch (the opening ribbon flies straight through it, never round), and after dark a
 * full turn round the home lighthouse under its sweeping beam.
 */
export function coastFinds(L: CoastLayout): DiscoveryDef[] {
  const O = L.oldMan;
  const A = L.arch;
  const H = L.homeLight;
  return defineFinds('coast', {
    oldman: {
      at: (x, y, z) => Math.hypot(x - O.x, z - O.z) < O.r * 0.95 && y > O.top - 2 && y < O.top + 9,
    },
    arch: {
      around: (x, y, z, out) => {
        out.x = A.x;
        out.z = A.z;
        const r = Math.hypot(x - A.x, z - A.z);
        return r > 32 && r < 170 && y < L.archTop + 35;
      },
    },
    lighthouse: {
      night: true,
      around: (x, y, z, out) => {
        out.x = H.x;
        out.z = H.z;
        const r = Math.hypot(x - H.x, z - H.z);
        return r > 7 && r < 90 && y < H.y0 + H.h + 35;
      },
    },
  });
}
