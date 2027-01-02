import { Config } from '../../core/Config';
import type { DestinationSource } from '../Destinations';
import { landmarkDestinations, landmarkName } from '../landmarks';
import { hash2 } from '../noise';
import type { QuiltLayout, Spool } from './QuiltLayout';
import type { Winder } from './Winder';

const FIRST = [
  'Bobbin',
  'Thimble',
  'Button',
  'Ribbon',
  'Needle',
  'Mitten',
  'Woollen',
  'Velvet',
  'Patch',
  'Tassel',
  'Linen',
  'Darning',
] as const;
const KINDS = ['Hill', 'Down', 'Knoll', 'Rise', 'Top'] as const;

export function spoolName(L: QuiltLayout, f: Spool): string {
  return landmarkName(hash2(f.i + 19, f.j + 23, L.seed + 95), FIRST, KINDS);
}

/**
 * The journeys lead to spools still bare. The beacon stands beside one, on the very circle the
 * thread will hold the bird to: flying through its light is the start of the winding.
 */
export function quiltDestinations(L: QuiltLayout, winder: Winder): DestinationSource {
  const near: Spool[] = [];
  return landmarkDestinations(
    (x, z, R, out) => {
      near.length = 0;
      L.spoolsNear(x, z, R, near);
      for (const f of near) {
        if (!winder.bare(f)) continue;
        const run = Math.hypot(f.x - x, f.z - z) || 1;
        // To the left of the way in, so the spool is on the bird's right and the year runs on.
        const k = Config.quilt.ring / run;
        const a = Math.atan2(x - f.x, z - f.z) + 0.6;
        const rx = f.x + Math.sin(a) * 13;
        const rz = f.z + Math.cos(a) * 13;
        out.push({
          id: f.id,
          name: spoolName(L, f),
          x: f.x,
          z: f.z,
          // Light over snow needs no more.
          beacon: 0.5,
          end: { x: f.x + (f.z - z) * k, z: f.z - (f.x - x) * k },
          roost: { x: rx, y: Math.max(L.height(rx, rz), 0.1), z: rz, yaw: a },
        });
      }
    },
    (x, z) => Math.max(L.height(x, z), 0),
  );
}
