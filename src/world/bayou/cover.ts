import type { CoverStyle, CoverTuft } from '../GroundCover';
import { hash2 } from '../noise';
import { palmettoGeometry } from './shapes';

/** Cover shapes beside the grass tuft (CoverStyle.shapes, 1-based in `t.shape`). */
const COVER_PALMETTO = 1;

/** Petals (sRGB): swamp lilies, blue flag iris, a little marsh-marigold gold. */
const PETALS = ['#f3eee2', '#7d76c9', '#e6c34a'] as const;

/**
 * Firefly Bayou's ground cover, from the terrain's `aBayou` (t.extras: water distance, marsh,
 * forest; see land.ts). Cattails stand in the shallows and along the banks; sawgrass, tall
 * and golden, fills the open marsh; under the trees the floor is leaf litter with clumps of
 * saw palmetto fanning out of it and the odd dark fern. Swamp lilies and iris flower at the
 * marsh's wet edges.
 */
export function bayouCover(): CoverStyle {
  const paint = (x: number, z: number, _y: number, t: CoverTuft): void => {
    const d = t.extras[0];
    const marsh = t.extras[1];
    const forest = t.extras[2];
    const h = hash2(Math.round(x * 6), Math.round(z * 6), 433);
    if (d < -2.5) {
      t.bare = true;
      return;
    }
    if (d < 2.5) {
      // Cattails: tall, slim, straw-green, in clumps along the edge.
      if (h > 0.55) {
        t.bare = true;
        return;
      }
      t.r = 0.2;
      t.g = 0.24;
      t.b = 0.09;
      t.scale *= 2.4 - Math.max(d, 0) * 0.3;
      t.bloom = d > 0 ? 0.04 : 0;
      t.petal = 0;
      return;
    }
    if (forest > 0.45) {
      // The forest floor: palmetto clumps, a dark fern now and then, the rest litter.
      if (h < 0.07 * forest) {
        tint(t, 0.85 + h, COVER_PALMETTO);
        t.scale *= 0.8 + h * 4;
        return;
      }
      if (h < 0.34) {
        t.r *= 0.7;
        t.g *= 0.85;
        t.b *= 0.7;
        t.scale *= 1.3;
        t.bloom = 0;
        return;
      }
      t.bare = true;
      return;
    }
    if (marsh > 0.4) {
      // Sawgrass: tall, golden green, thick.
      t.r = 0.3 + h * 0.08;
      t.g = 0.3;
      t.b = 0.11;
      t.scale *= 1.7 + h * 0.6;
      t.bloom = d < 8 ? 0.06 : 0;
      t.petal = h < 0.5 ? 1 : 2;
      return;
    }
    if (h < 0.05) tint(t, 0.95, COVER_PALMETTO);
  };
  return {
    tint: [0.96, 1.02, 0.88],
    height: 1,
    minY: -0.8,
    maxY: 30,
    flowers: { chance: 0.03, colors: PETALS },
    extra: 'aBayou',
    paint,
    rise: true,
    shapes: [{ name: 'cover-palmetto', geometry: palmettoGeometry, cap: 2600 }],
  };
}

/** A shape keeps its own colours (instance colour ~white, a touch varied). */
function tint(t: CoverTuft, v: number, shape: number): void {
  t.r = t.g = t.b = v;
  t.shape = shape;
  t.bloom = 0;
}
