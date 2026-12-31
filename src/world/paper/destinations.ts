import type { DestinationSource } from '../Destinations';
import { landmarkDestinations } from '../landmarks';
import { hash2 } from '../noise';
import type { Flowers } from './Flowers';
import type { Flower, PaperLayout } from './PaperLayout';
import { PIGMENTS } from './pigments';

/** What a flower is called: its kind, and its own shade of the pigment ("Honey Sunflower"). */
export function flowerName(L: PaperLayout, f: Flower): string {
  const names = PIGMENTS[f.pigment].names;
  return names[Math.floor(hash2(f.i + 19, f.j + 23, L.seed + 95) * names.length)];
}

/**
 * The Unpainted Valley's journeys lead to a flower still asleep: flying through the beacon over
 * its heart is what opens it, so every arrival paints a piece of country. The cairn stands on
 * the knoll by its stem.
 */
export function paperDestinations(L: PaperLayout, flowers: Flowers): DestinationSource {
  const near: Flower[] = [];
  return landmarkDestinations(
    (x, z, R, out) => {
      near.length = 0;
      L.flowersNear(x, z, R, near);
      for (const f of near) {
        if (!flowers.asleep(f)) continue;
        const a = Math.atan2(x - f.x, z - f.z) + 0.5;
        const rx = f.x + Math.sin(a) * 15;
        const rz = f.z + Math.cos(a) * 15;
        out.push({
          id: f.id,
          name: flowerName(L, f),
          x: f.x,
          z: f.z,
          roost: { x: rx, y: Math.max(L.height(rx, rz), 0.1), z: rz, yaw: a },
        });
      }
    },
    (x, z) => Math.max(L.height(x, z), 0),
  );
}
