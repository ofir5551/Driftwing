import type { CoverStyle, CoverTuft } from '../GroundCover';
import { hash2 } from '../noise';

/** Petals (sRGB): sea pink (thrift), sea campion white, bird's-foot trefoil, harebell blue. */
const PETALS = ['#e58fb2', '#f4f1ea', '#f0c03a', '#8a8fd8'] as const;
const THRIFT = 0;
const CAMPION = 1;

/**
 * The Storm Coast's ground cover, from the terrain's `aCoast` (t.extras: shore distance, field
 * share, cliff height; see land.ts). Short, wind-combed turf along the cliff tops, where the sea
 * pinks and campion grow in cushions near the edge; longer grass inland and in the fields,
 * trefoil and harebells in the meadows. Bare on the beaches and the rock.
 */
export function coastCover(): CoverStyle {
  const paint = (x: number, z: number, y: number, t: CoverTuft): void => {
    const [d, field, cliff] = t.extras;
    if (d < 4 || y < 2.5) {
      t.bare = true;
      return;
    }
    const h = hash2(Math.round(x * 8), Math.round(z * 8), 931);
    // The cliff top: short turf cropped by the wind and the spray, thrift by the edge.
    const edge = cliff > 20 && d < 45 ? 1 - d / 45 : 0;
    if (edge > 0) {
      t.scale *= 0.55 + 0.3 * (1 - edge);
      if (h < 0.22 * edge) {
        t.bloom = 0.95;
        t.petal = h < 0.17 * edge ? THRIFT : CAMPION;
      }
      return;
    }
    if (field > 0.4) {
      // Pasture: lush and even.
      t.g *= 1.08;
      t.scale *= 1.1;
      return;
    }
    // The moor: tussocks paling toward straw higher up.
    const up = Math.min(Math.max((y - 50) / 50, 0), 1);
    t.r = t.r * (1 - up * 0.4) + up * 0.22;
    t.g = t.g * (1 - up * 0.4) + up * 0.2;
    t.b = t.b * (1 - up * 0.4) + up * 0.08;
    t.scale *= 1 + 0.3 * h;
  };
  return {
    tint: [1, 1.06, 0.88],
    height: 0.75,
    minY: 2.5,
    maxY: 400,
    flowers: { chance: 0.05, colors: PETALS },
    extra: 'aCoast',
    paint,
  };
}
