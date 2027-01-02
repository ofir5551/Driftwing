import { Config } from '../../core/Config';
import { createNoise2D, hash2, type Noise2D } from '../noise';
import { type GatesLayout, VILLAGE_R } from './GatesLayout';
import { DROWNED } from './realms';

/**
 * Numbers a thing takes in a list: x, ground (in the first world), z, yaw, scale, and how the
 * ground slopes there (rise per m along x and z), for the shade at its foot.
 */
export const THING = 7;

/** What stands on one chunk of land, as flat lists of `THING` numbers. */
export interface ChunkScatter {
  ox: number;
  oz: number;
  broad: number[];
  slender: number[];
  low: number[];
  /** Sheep in the first world, reindeer in the last. */
  herd: number[];
  /** Out on the drowned world's sea (by their own height, 0). */
  boats: number[];
  dolphins: number[];
  /** Where lights drift up among the mushrooms. */
  floaters: number[];
}

let kinds: Noise2D | null = null;
let kindSeed = NaN;

/** Everything that stands on the square at (ox, oz), `size` m a side (pure). */
export function scatterChunk(L: GatesLayout, ox: number, oz: number, size: number): ChunkScatter {
  if (kindSeed !== L.seed || !kinds) {
    kindSeed = L.seed;
    kinds = createNoise2D(L.seed + 2310);
  }
  const s = L.seed;
  const out: ChunkScatter = {
    ox,
    oz,
    broad: [],
    slender: [],
    low: [],
    herd: [],
    boats: [],
    dolphins: [],
    floaters: [],
  };
  const put = (t: number[], x: number, h: number, z: number, yaw: number, k: number): void => {
    t.push(x, h, z, yaw, k, (L.height(x + 2, z) - h) / 2, (L.height(x, z + 2) - h) / 2);
  };
  const T = Config.gates.treeCell;
  for (let j = Math.ceil(oz / T); j * T < oz + size; j++)
    for (let i = Math.ceil(ox / T); i * T < ox + size; i++) {
      const x = (i + (hash2(i + 401, j, s + 350) - 0.5) * 0.8) * T;
      const z = (j + (hash2(i, j + 403, s + 351) - 0.5) * 0.8) * T;
      const r = hash2(i + 17, j + 71, s + 352);
      const g = L.grove(x, z);
      const k = 0.8 + hash2(i + 9, j + 31, s + 354) * 0.55;
      const turn = hash2(i + 3, j + 57, s + 355) * 6.28;
      if (r < g * 0.84) {
        const kind = kinds(x * 0.006, z * 0.006) + (hash2(i + 5, j + 3, s + 353) - 0.5) * 0.8;
        put(
          kind < 0.3 ? out.broad : out.slender,
          x,
          L.height(x, z),
          z,
          turn,
          k * (0.84 + 0.22 * g),
        );
        continue;
      }
      const open = L.clearing(x, z);
      if (open < 0.85) continue;
      const h = L.height(x, z);
      if (h < 2.8) continue;
      // One standing alone here and there, and low growth between.
      if (r > 0.975) put(out.broad, x, h, z, turn, k * 1.1);
      else if (r > 0.962) put(out.slender, x, h, z, turn, k);
      else if (r > 0.6) put(out.low, x, h, z, turn, 0.9 + k * 0.7);
      if (r > 0.9 && r < 0.93) put(out.floaters, x, h, z, turn, k);
    }
  const D = 92;
  for (let j = Math.ceil(oz / D); j * D < oz + size; j++)
    for (let i = Math.ceil(ox / D); i * D < ox + size; i++) {
      if (hash2(i + 77, j + 11, s + 356) > 0.5) continue;
      const cx = (i + hash2(i, j + 19, s + 357) * 0.6) * D;
      const cz = (j + hash2(i + 23, j, s + 358) * 0.6) * D;
      for (let k = 0; k < 6; k++) {
        const a = hash2(i * 6 + k, j + 131, s + 359) * 6.28;
        const d = 3 + k * 2.6;
        const x = cx + Math.sin(a) * d;
        const z = cz + Math.cos(a) * d;
        const h = L.height(x, z);
        if (h < 3 || L.grove(x, z) > 0.1 || L.villageNear(x, z, VILLAGE_R)) continue;
        if (L.gateDist(x, z, 30) < 24) continue;
        put(out.herd, x, h - 0.05, z, a * 3, 1.2 + 0.35 * hash2(k, i * 7 + j, s + 360));
      }
    }
  // Sails wherever the sea would stand deep enough, and dolphins by some of them.
  const B = 84;
  for (let j = Math.ceil(oz / B); j * B < oz + size; j++)
    for (let i = Math.ceil(ox / B); i * B < ox + size; i++) {
      const r = hash2(i + 87, j + 45, s + 361);
      if (r > 0.62) continue;
      const x = (i + (hash2(i, j + 61, s + 362) - 0.5) * 0.7) * B;
      const z = (j + (hash2(i + 63, j, s + 363) - 0.5) * 0.7) * B;
      if (L.height(x, z) > DROWNED - 3.2 || L.gateDist(x, z, 60) < 46) continue;
      if (L.villageNear(x, z, VILLAGE_R + 10)) continue;
      const a = hash2(i + 65, j + 67, s + 364) * 6.28;
      if (r < 0.34) out.boats.push(x, 0, z, a, 1 + 0.5 * hash2(i + 3, j + 1, s + 365), 0, 0);
      else
        for (let k = 0; k < 3; k++)
          out.dolphins.push(
            x + Math.cos(a) * k * 3.4,
            0,
            z - Math.sin(a) * k * 3.4 + k * 1.3,
            a,
            1.25,
            0,
            0,
          );
    }
  return out;
}
