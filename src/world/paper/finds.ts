import { defineFinds, type DiscoveryDef } from '../Discoveries';
import { type CranePose, greatCranePose } from './cranes';
import type { PaperLayout } from './PaperLayout';
import { HUB } from './shapes';

/** Height (m) from which the bird is among the stars on their threads. */
export const STARS_FROM = 158;

/**
 * The Unpainted Valley's finds: a while on the wing with the great crane, once it has woken; a
 * full turn round the home village's tallest pinwheel, close in; and up where the stars hang.
 */
export function paperFinds(L: PaperLayout, greatSince: () => number): DiscoveryDef[] {
  const pose: CranePose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, wing: 0 };
  const home = L.village(0, 0)!;
  const W = home.wheels.reduce((a, b) => (b.s > a.s ? b : a));
  return defineFinds('paper', {
    crane: {
      dwell: 2.5,
      at: (x, y, z) => {
        const since = greatSince();
        if (since < 12) return false;
        greatCranePose(L, since, pose);
        return Math.hypot(x - pose.x, y - pose.y, z - pose.z) < 38;
      },
    },
    wheel: {
      around: (x, y, z, out) => {
        out.x = W.x;
        out.z = W.z;
        const r = Math.hypot(x - W.x, z - W.z);
        return r > 6 && r < 48 && y < W.y + HUB.y * W.s + 22;
      },
    },
    stars: {
      night: true,
      dwell: 3,
      at: (_x, y) => y > STARS_FROM,
    },
  });
}
