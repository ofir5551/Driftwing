import { Config } from '../../core/Config';
import { createNoise2D, hash2, type Noise2D } from '../noise';
import type { PaperLayout } from './PaperLayout';

/** Numbers a thing takes in a list: x, y, z, yaw, scale. */
export const THING = 5;

/** What stands on one piece of land, as flat lists of `THING` numbers. */
export interface PieceScatter {
  /** Trees by kind: firs, globes, leaves. */
  trees: [number[], number[], number[]];
  deer: number[];
  boats: number[];
}

let kinds: Noise2D | null = null;
let kindSeed = NaN;

/** Trees, deer and boats of the square at (ox, oz), `size` m a side (pure). */
export function scatterPiece(L: PaperLayout, ox: number, oz: number, size: number): PieceScatter {
  if (kindSeed !== L.seed || !kinds) {
    kindSeed = L.seed;
    kinds = createNoise2D(L.seed + 1910);
  }
  const s = L.seed;
  const out: PieceScatter = { trees: [[], [], []], deer: [], boats: [] };
  const T = Config.paper.treeCell;
  for (let j = Math.ceil(oz / T); j * T < oz + size; j++)
    for (let i = Math.ceil(ox / T); i * T < ox + size; i++) {
      const x = (i + (hash2(i + 401, j, s + 50) - 0.5) * 0.8) * T;
      const z = (j + (hash2(i, j + 403, s + 51) - 0.5) * 0.8) * T;
      const r = hash2(i + 17, j + 71, s + 52);
      const g = L.grove(x, z);
      if (r > g * 0.92) continue;
      const k = kinds(x * 0.007, z * 0.007) + (hash2(i + 5, j + 3, s + 53) - 0.5) * 0.7;
      const kind = k < -0.15 ? 0 : k < 0.32 ? 1 : 2;
      const scale = (0.72 + hash2(i + 9, j + 31, s + 54) * 0.62) * (0.75 + 0.3 * g);
      out.trees[kind].push(x, L.height(x, z), z, r * 41, scale);
    }
  // A few deer on the open meadows, in twos and threes.
  const D = 95;
  for (let j = Math.ceil(oz / D); j * D < oz + size; j++)
    for (let i = Math.ceil(ox / D); i * D < ox + size; i++) {
      if (hash2(i + 77, j + 11, s + 55) > 0.42) continue;
      const cx = (i + hash2(i, j + 19, s + 56) * 0.6) * D;
      const cz = (j + hash2(i + 23, j, s + 57) * 0.6) * D;
      for (let k = 0; k < 3; k++) {
        const a = hash2(i * 3 + k, j + 131, s + 58) * 6.28;
        const x = cx + Math.sin(a) * (4 + k * 4);
        const z = cz + Math.cos(a) * (4 + k * 4);
        const y = L.height(x, z);
        if (y < 3 || y > 55 || L.grove(x, z) > 0.12 || L.villageNear(x, z, 66)) continue;
        out.deer.push(x, y - 0.1, z, a * 3, 1.05 + 0.4 * hash2(k, i * 7 + j, s + 59));
      }
    }
  // Boats wherever the water is open.
  const B = 64;
  for (let j = Math.ceil(oz / B); j * B < oz + size; j++)
    for (let i = Math.ceil(ox / B); i * B < ox + size; i++) {
      if (hash2(i + 87, j + 45, s + 60) > 0.6) continue;
      const x = (i + (hash2(i, j + 61, s + 61) - 0.5) * 0.7) * B;
      const z = (j + (hash2(i + 63, j, s + 62) - 0.5) * 0.7) * B;
      if (L.height(x, z) > -2.4) continue;
      if (Math.hypot(x - L.nest.x, z - L.nest.z) < 46) continue;
      const a = hash2(i + 65, j + 67, s + 63) * 6.28;
      out.boats.push(x, Config.world.waterLevel, z, a, 0.85 + 0.7 * hash2(i + 3, j + 1, s + 64));
    }
  return out;
}

/** The meadow's small things (tulips and grass) of the square cell (i, j), `cell` m a side. */
export function meadow(
  L: PaperLayout,
  i: number,
  j: number,
  cell: number,
  tulips: number[],
  blades: number[],
): void {
  const s = L.seed;
  const n = 5;
  const q = cell / n;
  for (let b = 0; b < n; b++)
    for (let a = 0; a < n; a++) {
      const ci = i * n + a;
      const cj = j * n + b;
      const x = (ci + hash2(ci + 301, cj, s + 70)) * q;
      const z = (cj + hash2(ci, cj + 303, s + 71)) * q;
      const r = hash2(ci + 7, cj + 13, s + 72);
      // Drifts of flowers, grass between.
      const drift = kinds ? kinds(x * 0.021 + 40, z * 0.021) : 0;
      const isTulip = drift > 0.05 ? r < 0.75 : r < 0.1;
      if (!isTulip && r > 0.62) continue;
      const y = L.height(x, z);
      if (y < 1.2 || y > 70) continue;
      const list = isTulip ? tulips : blades;
      list.push(x, y - 0.06, z, r * 97, 1.3 + 0.9 * hash2(ci + 21, cj + 27, s + 73));
    }
}
