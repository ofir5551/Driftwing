import { defineFinds, type DiscoveryDef } from '../Discoveries';
import type { IvyLayout } from './IvyLayout';

/**
 * Ivy City's finds: atop the Crown Tower's great tree (the ribbons only swing round the tower
 * far below it, and every generic path rides well over it), a full turn round the old Ferris
 * wheel (the ribbons pass it, never circle it), and after dark a glide low over the reflecting
 * pool among its fireflies (the ribbons cross the pool high, swinging round the tower).
 */
export function ivyFinds(L: IvyLayout): DiscoveryDef[] {
  const C = L.crown;
  const W = L.wheel;
  return defineFinds('ivy', {
    crown: {
      at: (x, y, z) =>
        Math.hypot(x - C.x, z - C.z) < C.treeR + 6 && y > C.treeTop - 4 && y < C.treeTop + 12,
    },
    wheel: {
      around: (x, y, z, out) => {
        out.x = W.x;
        out.z = W.z;
        const r = Math.hypot(x - W.x, z - W.z);
        return r > 8 && r < 120 && y < W.y + W.r + 40;
      },
    },
    fireflies: {
      night: true,
      dwell: 3,
      at: (x, y, z) => {
        const r = Math.hypot(x - C.x, z - C.z);
        return r < 72 && r > C.half + 6 && y < 6;
      },
    },
  });
}
