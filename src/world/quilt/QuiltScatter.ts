import { Config } from '../../core/Config';
import { createNoise2D, hash2, type Noise2D } from '../noise';
import { KIND, TILT, VILLAGE_R, type QuiltLayout } from './QuiltLayout';

/** Numbers a thing takes in a list: x, y, z, yaw, scale. */
export const THING = 5;

/** What stands on one chunk of land, as flat lists of `THING` numbers. */
export interface ChunkScatter {
  ox: number;
  oz: number;
  /** Trees by kind: round, tall, orchard, fir. */
  trees: [number[], number[], number[], number[]];
  sheep: number[];
  boats: number[];
  snowmen: number[];
  stooks: number[];
  sunflowers: number[];
}

let kinds: Noise2D | null = null;
let kindSeed = NaN;

/** Everything that stands on the square at (ox, oz), `size` m a side (pure). */
export function scatterChunk(L: QuiltLayout, ox: number, oz: number, size: number): ChunkScatter {
  if (kindSeed !== L.seed || !kinds) {
    kindSeed = L.seed;
    kinds = createNoise2D(L.seed + 2110);
  }
  const s = L.seed;
  const out: ChunkScatter = {
    ox,
    oz,
    trees: [[], [], [], []],
    sheep: [],
    boats: [],
    snowmen: [],
    stooks: [],
    sunflowers: [],
  };
  const T = Config.quilt.treeCell;
  for (let j = Math.ceil(oz / T); j * T < oz + size; j++)
    for (let i = Math.ceil(ox / T); i * T < ox + size; i++) {
      let x = (i + (hash2(i + 401, j, s + 50) - 0.5) * 0.8) * T;
      let z = (j + (hash2(i, j + 403, s + 51) - 0.5) * 0.8) * T;
      const r = hash2(i + 17, j + 71, s + 52);
      const g = L.grove(x, z);
      const scale = 0.8 + hash2(i + 9, j + 31, s + 54) * 0.55;
      if (r < g * 0.86) {
        const k = kinds(x * 0.006, z * 0.006) + (hash2(i + 5, j + 3, s + 53) - 0.5) * 0.7;
        const kind = k < -0.28 ? 3 : k < 0.36 ? 0 : 1;
        out.trees[kind].push(x, L.height(x, z), z, r * 41, scale * (0.8 + 0.25 * g));
        continue;
      }
      const p = L.patch(x, z);
      const y = L.height(x, z);
      if (y < 2.6) continue;
      const open = L.clearing(x, z);
      if (p.kind === KIND.orchard && open > 0.9) {
        // Fruit trees in rows, on their own patch's lines.
        if (p.edge < 5 || r > 0.9) continue;
        const du = Math.round(p.u / 12.5) * 12.5 - p.u;
        const dv = Math.round(p.v / 12.5) * 12.5 - p.v;
        x += du * Math.cos(TILT) - dv * Math.sin(TILT);
        z += du * Math.sin(TILT) + dv * Math.cos(TILT);
        // The row may run on past the patch, or into the water.
        const foot = L.height(x, z);
        if (foot < 1.6 || L.patch(x, z).kind !== KIND.orchard) continue;
        const t = out.trees[2];
        let taken = false;
        for (let o = 0; o < t.length && !taken; o += THING)
          taken = (t[o] - x) ** 2 + (t[o + 2] - z) ** 2 < 49;
        if (!taken) t.push(x, foot, z, r * 50, 0.95 + 0.25 * scale * r);
      } else if (p.edge < 4.5 && open > 0.9 && r > 0.89) {
        // A tree here and there along the seams.
        out.trees[r > 0.96 ? 1 : 0].push(x, y, z, r * 90, scale * 0.9);
      } else if (p.kind === KIND.crop && p.edge > 5 && r > 0.95) {
        out.stooks.push(x, y - 0.05, z, r * 300, 1.25);
      } else if (p.kind === KIND.flower && p.edge > 5 && r > 0.8 && y > 3) {
        out.sunflowers.push(x, y - 0.05, z, (r - 0.9) * 4, 1.2 + (r - 0.8));
      }
    }
  // Sheep on the meadows, in little flocks.
  const D = 88;
  for (let j = Math.ceil(oz / D); j * D < oz + size; j++)
    for (let i = Math.ceil(ox / D); i * D < ox + size; i++) {
      if (hash2(i + 77, j + 11, s + 55) > 0.5) continue;
      const cx = (i + hash2(i, j + 19, s + 56) * 0.6) * D;
      const cz = (j + hash2(i + 23, j, s + 57) * 0.6) * D;
      for (let k = 0; k < 6; k++) {
        const a = hash2(i * 6 + k, j + 131, s + 58) * 6.28;
        const d = 3 + k * 2.6;
        const x = cx + Math.sin(a) * d;
        const z = cz + Math.cos(a) * d;
        const y = L.height(x, z);
        if (y < 3 || L.grove(x, z) > 0.1 || L.cat(x, z) > 0 || L.spoolDist(x, z) < 12) continue;
        if (L.villageNear(x, z, VILLAGE_R)) continue;
        if (L.patch(x, z).kind !== KIND.meadow) continue;
        out.sheep.push(x, y - 0.05, z, a * 3, 1.15 + 0.35 * hash2(k, i * 7 + j, s + 59));
      }
    }
  // Boats wherever the water is open.
  const B = 70;
  for (let j = Math.ceil(oz / B); j * B < oz + size; j++)
    for (let i = Math.ceil(ox / B); i * B < ox + size; i++) {
      if (hash2(i + 87, j + 45, s + 60) > 0.5) continue;
      const x = (i + (hash2(i, j + 61, s + 61) - 0.5) * 0.7) * B;
      const z = (j + (hash2(i + 63, j, s + 62) - 0.5) * 0.7) * B;
      if (L.height(x, z) > -2.4) continue;
      const a = hash2(i + 65, j + 67, s + 63) * 6.28;
      out.boats.push(x, Config.world.waterLevel, z, a, 0.9 + 0.4 * hash2(i + 3, j + 1, s + 64));
    }
  // A snowman by most houses, and a few out in the fields by themselves.
  const M = 74;
  for (let j = Math.ceil(oz / M); j * M < oz + size; j++)
    for (let i = Math.ceil(ox / M); i * M < ox + size; i++) {
      const x = (i + hash2(i + 5, j + 41, s + 65)) * M;
      const z = (j + hash2(i + 43, j + 7, s + 66)) * M;
      const v = L.villageNear(x, z, VILLAGE_R + 22);
      if (hash2(i + 97, j + 3, s + 67) > (v ? 0.95 : 0.3)) continue;
      const y = L.height(x, z);
      if (y < 3 || L.grove(x, z) > 0.1 || L.cat(x, z) > 0 || L.spoolDist(x, z) < 14) continue;
      if (v && v.houses.some((h) => Math.hypot(h.x - x, h.z - z) < 9)) continue;
      out.snowmen.push(x, y - 0.1, z, hash2(i, j, s + 68) * 6.28, 1.15);
    }
  return out;
}

/** The meadow's small things of the square cell (i, j), `cell` m a side: flowers and corn. */
export function meadow(
  L: QuiltLayout,
  i: number,
  j: number,
  cell: number,
  flowers: number[],
  corn: number[],
): void {
  const s = L.seed;
  const n = 9;
  const q = cell / n;
  for (let b = 0; b < n; b++)
    for (let a = 0; a < n; a++) {
      const ci = i * n + a;
      const cj = j * n + b;
      const x = (ci + hash2(ci + 301, cj, s + 70)) * q;
      const z = (cj + hash2(ci, cj + 303, s + 71)) * q;
      const r = hash2(ci + 7, cj + 13, s + 72);
      const p = L.patch(x, z);
      if (p.edge < 2.4) continue;
      const k = p.kind;
      if (k === KIND.crop ? r > 0.9 : k === KIND.flower ? r > 0.8 : r > 0.16) continue;
      const y = L.height(x, z);
      if (y < 2.6) continue;
      (k === KIND.crop ? corn : flowers).push(
        x,
        y - 0.05,
        z,
        r * 97,
        (k === KIND.crop ? 1.15 : 1) * (0.9 + 0.6 * hash2(ci + 21, cj + 27, s + 73)),
      );
    }
}
