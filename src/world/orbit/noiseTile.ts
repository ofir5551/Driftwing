import { clamp } from '../../core/math';
import { hash2 } from '../noise';

/** Texels per side of the baked tile. */
export const TILE = 256;

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** Value noise (0..1) on a lattice that repeats every `period` cells, so its tile has no seam. */
function valueNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const at = (i: number, j: number): number =>
    hash2(((i % period) + period) % period, (((j % period) + period) % period) + 311, seed);
  const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * u;
  const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * u;
  return a + (b - a) * v;
}

/** Summed octaves from `cells` across the tile, 0..1, stretched to use the whole range. */
function fbmTile(u: number, v: number, cells: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let n = cells;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(u * n, v * n, n, seed + o * 17) * amp;
    norm += amp;
    amp *= 0.55;
    n *= 2;
  }
  return clamp((sum / norm - 0.5) * 1.7 + 0.5, 0, 1);
}

/** Billows: summed |noise|, puffy where the plain sum is smooth (the clouds). */
function billowTile(u: number, v: number, cells: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let n = cells;
  for (let o = 0; o < octaves; o++) {
    sum += (1 - Math.abs(valueNoise(u * n, v * n, n, seed + o * 23) * 2 - 1)) * amp;
    norm += amp;
    amp *= 0.55;
    n *= 2;
  }
  return clamp((sum / norm - 0.5) * 1.8 + 0.42, 0, 1);
}

/**
 * The one texture the Earth is painted from (pure), read at many scales by the planet's shader:
 * R land and height, G cloud billows, B a second field (moisture, warping), A towns: scattered
 * points, brighter where they gather. It tiles without a seam.
 */
export function bakeNoiseTile(seed: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++) {
      const u = x / TILE;
      const v = y / TILE;
      const k = (y * TILE + x) * 4;
      const crowd = fbmTile(u, v, 6, 3, seed + 400);
      const lamp = hash2(x, y + 77, seed + 500);
      out[k] = fbmTile(u, v, 4, 5, seed + 100) * 255;
      out[k + 1] = billowTile(u, v, 5, 5, seed + 200) * 255;
      out[k + 2] = fbmTile(u, v, 4, 4, seed + 300) * 255;
      out[k + 3] = lamp > 0.93 - 0.2 * crowd ? 255 * clamp(crowd * 1.3 - 0.15, 0, 1) : 0;
    }
  return out;
}
