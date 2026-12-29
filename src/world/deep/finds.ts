import { Config } from '../../core/Config';
import { defineFinds, orbitAny, type DiscoveryDef } from '../Discoveries';
import { BONES, type DeepLayout, type Pod, type Site, type WhalePose } from './DeepLayout';

interface Whale extends WhalePose {
  pod: Pod;
}

/**
 * Whalesong Deep's finds: down in the abyss, a glide through the ribs of the great whale's
 * bones; a whole turn round a living whale as it swims; and at night, a leap out of the sea
 * higher than the ribbons ever go.
 */
export function deepFinds(L: DeepLayout): DiscoveryDef[] {
  const near: Site[] = [];
  const pods: Pod[] = [];
  const whales = new Map<Pod, Whale>();
  return defineFinds('deep', {
    bones: {
      at: (x, y, z) => {
        for (const s of L.sitesNear(x, z, BONES.half, near)) {
          if (s.kind !== 'bones') continue;
          const a = (x - s.x) * Math.sin(s.yaw) + (z - s.z) * Math.cos(s.yaw);
          const h = (x - s.x) * Math.cos(s.yaw) - (z - s.z) * Math.sin(s.yaw);
          const v = y - s.y;
          if (Math.abs(a) < BONES.half * 0.75 && Math.abs(h) < 10.5 && v > 0 && v < BONES.top - 1)
            return true;
        }
        return false;
      },
    },
    waltz: {
      around: orbitAny<Whale>(
        (x, z) => {
          for (const p of L.podsNear(x, z, 60, pods)) {
            const w = whales.get(p) ?? { x: 0, y: 0, z: 0, yaw: 0, half: 0, pod: p };
            whales.set(p, w);
            L.whale(p, 0, w);
            if (Math.hypot(w.x - x, w.z - z) < 75) return w;
          }
          return null;
        },
        (w, x, y, z) => {
          L.whale(w.pod, 0, w);
          return Math.hypot(x - w.x, z - w.z) < 75 && Math.abs(y - w.y) < 28;
        },
        (w, out) => {
          out.x = w.x;
          out.z = w.z;
        },
      ),
    },
    leap: { night: true, at: (_x, y) => y > Config.deep.surface + 21 },
  });
}
