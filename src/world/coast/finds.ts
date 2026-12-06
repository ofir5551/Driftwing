import { defineFinds, type DiscoveryDef } from '../Discoveries';
import type { CoastLayout } from './CoastLayout';

/**
 * The Storm Coast's finds: atop the Old Man (no ribbon crosses its top), a full turn round the
 * tower on the cliff top (the ribbons run along the wall below it, never round it), and after
 * dark a full turn round the home lighthouse under its sweeping beam.
 */
export function coastFinds(L: CoastLayout): DiscoveryDef[] {
  const O = L.oldMan;
  const T = L.tower;
  const H = L.homeLight;
  return defineFinds('coast', {
    oldman: {
      at: (x, y, z) => {
        // Over its top (a slab: its own plan, stretched round by 1/sq).
        const dx = x - O.x;
        const dz = z - O.z;
        const c = Math.cos(O.yaw);
        const s = Math.sin(O.yaw);
        const d = Math.hypot((dx * c - dz * s) / O.sq, dx * s + dz * c);
        return d < O.r * 0.8 && y > O.top - 2 && y < O.top + 9;
      },
    },
    tower: {
      around: (x, y, z, out) => {
        out.x = T.x;
        out.z = T.z;
        const r = Math.hypot(x - T.x, z - T.z);
        return r > 12 && r < 90 && y < T.y0 + T.h + 40;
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
