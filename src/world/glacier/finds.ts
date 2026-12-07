import { defineFinds, type DiscoveryDef } from '../Discoveries';
import type { GlacierLayout } from './GlacierLayout';

/**
 * The Glacier Shelf's finds: on the Blue Gate's crown (the opening ribbon threads under it,
 * and every glide rides well over it), a full turn round the emperor huddle by the home
 * station (the ribbons run past it down the rift, below the cliff's lip), and after dark a
 * low glide through the sea smoke out on the open water (every ribbon keeps higher).
 */
export function glacierFinds(L: GlacierLayout): DiscoveryDef[] {
  const G = L.gate;
  const H = L.huddle;
  const fr = { u: 0, v: 0 };
  return defineFinds('glacier', {
    gate: {
      at: (x, y, z) => {
        L.archFrame(G, x, z, fr);
        if (Math.abs(fr.u) > G.r * 0.9 || Math.abs(fr.v) > G.d / 2 + 4) return false;
        const top = L.archTop(G, x, z);
        return top !== -Infinity && y > top - 2 && y < top + 9;
      },
    },
    huddle: {
      around: (x, y, z, out) => {
        out.x = H.x;
        out.z = H.z;
        const r = Math.hypot(x - H.x, z - H.z);
        return r > 5 && r < 70 && y < H.y + 30;
      },
    },
    smoke: {
      night: true,
      dwell: 3,
      at: (x, y, z) => y < 4.5 && L.sea(x, z) < -40,
    },
  });
}
