import { hash2 } from '../noise';
import { type HollowLayout, VILLAGE_R } from './HollowLayout';
import { AROUND } from './roll';

/** Floats a placed thing takes: x, y, z, yaw, size, hue (0..1). */
export const THING = 6;
/** m, a piece of the land: eight of them make a ring. */
export const PIECE = AROUND / 8;

export const TREE = { round: 0, poplar: 1, fruit: 2, fir: 3 } as const;

/** All that stands on one piece of the land (flat x in the first turn of it, 0 .. AROUND). */
export interface PieceScatter {
  trees: number[][];
  sheep: number[];
  stooks: number[];
  boats: number[];
  clouds: number[];
}

const CELL = 12.5;

/** Scatters piece (i, j) (pure; the same for the same seed). */
export function scatterPiece(L: HollowLayout, i: number, j: number): PieceScatter {
  const S = L.seed;
  const ox = i * PIECE;
  const oz = j * PIECE;
  const out: PieceScatter = {
    trees: [[], [], [], []],
    sheep: [],
    stooks: [],
    boats: [],
    clouds: [],
  };
  const n = PIECE / CELL;
  for (let b = 0; b < n; b++)
    for (let a = 0; a < n; a++) {
      const ci = i * n + a;
      const cj = j * n + b;
      const h = hash2(ci * 2 + 1, cj * 2 + 5, S + 51);
      const x = ox + (a + 0.5 + (hash2(ci, cj, S + 52) - 0.5) * 0.85) * CELL;
      const z = oz + (b + 0.5 + (hash2(ci, cj, S + 53) - 0.5) * 0.85) * CELL;
      const wood = L.wood(x, z);
      const lone = h < 0.035;
      const bank = L.bank(x, z);
      const k = hash2(ci, cj, S + 54);
      const yaw = k * 40;
      // Poplars in a line along the water, in stretches.
      const row = bank > 20 && bank < 30 && hash2(ci >> 3, cj >> 3, S + 55) < 0.4 && h < 0.8;
      if (bank < 7) {
        if (bank < -11 && h < 0.02 && L.by < 2)
          out.boats.push(x, 0, z, yaw, 0.9 + k * 0.3, hash2(ci, cj, S + 56));
        continue;
      }
      if (!(h < wood * 0.9 || lone || row)) {
        const f = L.field(x, z);
        if (f > 0.7 && h > 0.965) out.stooks.push(x, L.height(x, z), z, yaw, 0.9 + k * 0.4, k);
        else if (f < 0.2 && wood < 0.1 && bank > 18) {
          // Flocks: whole cells of them, close together.
          const g = hash2(ci >> 2, cj >> 2, S + 57);
          if (g < 0.07 && h > 0.45 && !L.villageNear(x, z, VILLAGE_R + 6))
            out.sheep.push(x, L.height(x, z), z, yaw, 0.9 + k * 0.35, k);
        }
        continue;
      }
      // (The first run stays open.)
      const way = Math.min(x, AROUND - x);
      if (way < 16 && z > -60 && z < 420) continue;
      if (bank > 12.5 && bank < 17.5) continue; // the towpath
      if (L.villageNear(x, z, VILLAGE_R + 2)) continue;
      const y = L.height(x, z);
      const t = row
        ? TREE.poplar
        : hash2(ci, cj, S + 58) < 0.14 + (lone ? 0.5 : 0)
          ? TREE.fruit
          : y > 34 && k < 0.7
            ? TREE.fir
            : k < 0.12
              ? TREE.poplar
              : TREE.round;
      out.trees[t].push(x, y - 0.3, z, yaw, 0.75 + hash2(ci, cj, S + 59) * 0.6, k);
    }
  for (let c = 0; c < 2; c++) {
    if (hash2(i * 2 + c, j, S + 61) > 0.24) continue;
    out.clouds.push(
      ox + hash2(i, j * 2 + c, S + 62) * PIECE,
      112 + hash2(i * 2 + c, j, S + 63) * 48,
      oz + hash2(i * 2 + c, j, S + 64) * PIECE,
      hash2(i, j * 2 + c, S + 65) * 6.3,
      0.7 + hash2(i * 2 + c, j, S + 66) * 0.9,
      c,
    );
  }
  return out;
}

/** m, the squares the grass and flowers are kept in (they divide the way round). */
export const TUFT_CELL = 20;

/** Grass and flowers of one square, close round the bird only (pure). */
export function tufts(
  L: HollowLayout,
  i: number,
  j: number,
  grass: number[],
  flowers: number[],
): void {
  const S = L.seed;
  const N = 22;
  for (let k = 0; k < N; k++) {
    const x = (i + hash2(i * N + k, j, S + 71)) * TUFT_CELL;
    const z = (j + hash2(i, j * N + k, S + 72)) * TUFT_CELL;
    const bank = L.bank(x, z);
    if (bank < 5 || (bank > 12 && bank < 18)) continue;
    const h = hash2(i * N + k, j * 3, S + 73);
    if (L.villageNear(x, z, 30)) continue;
    const y = L.height(x, z);
    const yaw = h * 30;
    if (k % 2 && L.field(x, z) < 0.5) grass.push(x, y - 0.05, z, yaw, 0.8 + h * 0.7, h);
    else flowers.push(x, y - 0.05, z, yaw, 0.8 + h * 0.8, hash2(i * N + k, j * 5, S + 74));
  }
}
