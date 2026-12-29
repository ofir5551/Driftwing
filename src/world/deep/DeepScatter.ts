import { Config } from '../../core/Config';
import { lerp, smoothstep } from '../../core/math';
import { hash2, mulberry32 } from '../noise';
import type { DeepLayout, Site } from './DeepLayout';

/** What grows on the floor, in the order of `CORAL` (the kind is a record's first number). */
export const CORAL = ['staghorn', 'table', 'brain', 'fan', 'sponge', 'boulder', 'lantern'] as const;
const [STAG, TABLE, BRAIN, FAN, SPONGE, BOULDER, LANTERN] = [0, 1, 2, 3, 4, 5, 6];

/** Floats per plant: kind, x, y, z, scale, yaw, hue (an index into HUES), shade. */
export const PLANT_STRIDE = 8;
/** Floats per kelp stalk: x, y, z, height, yaw, shade. */
export const KELP_STRIDE = 6;
/** Floats per school: x, y, z, radius, fish, hue, turn, phase, tightness (1: a whirling ball). */
export const SCHOOL_STRIDE = 9;
/** Floats per rover: kind (0 manta, 1 turtle), x, y, z, radius, turn, phase. */
export const ROVER_STRIDE = 7;

export interface DeepChunk {
  readonly ox: number;
  readonly oz: number;
  readonly plants: Float32Array;
  readonly kelp: Float32Array;
  readonly schools: Float32Array;
  readonly rovers: Float32Array;
}

/** How steeply the floor lies at a point: metres of rise per metre, toward its uphill side. */
function lean(L: DeepLayout, x: number, z: number, y: number): number {
  const e = 4;
  return Math.hypot(L.height(x + e, z) - y, L.height(x, z + e) - y) / e;
}

/**
 * What lives in one chunk (pure, the same for a seed): coral gardens in patches on the reef
 * tops with sea fans down the walls, kelp on the terrace, boulders and lantern coral in the
 * dark, schools of fish, and now and then a manta or a turtle on its round. The landmarks'
 * floors and the opening's sand are left clear.
 */
export function scatterDeep(L: DeepLayout, ox: number, oz: number, size: number): DeepChunk {
  const D = Config.deep;
  const seed = L.seed + 1300;
  const sites: Site[] = [];
  L.sitesNear(ox + size / 2, oz + size / 2, size, sites);
  const clear = (x: number, z: number, room: number): boolean =>
    sites.every((s) => s.kind === 'arch' || Math.hypot(s.x - x, s.z - z) > room);
  const plants: number[] = [];
  const kelp: number[] = [];

  const C = 8;
  const n = Math.round(size / C);
  const i0 = Math.round(ox / C);
  const j0 = Math.round(oz / C);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const h = (k: number): number => hash2(i0 + i + 5000, j0 + j - 3000, seed + k);
      const x = (i0 + i + h(0)) * C;
      const z = (j0 + j + h(1)) * C;
      const roll = h(2);
      const y = L.height(x, z);
      const up = L.shallow(y);
      const steep = lean(L, x, z, y);
      const patch = L.garden(x, z);
      let kind: number;
      let scale: number;
      let hue = Math.floor(h(3) * 8);
      if (up > 0.72) {
        // The reef: gardens thick at the heart of a patch, sand between, big domes here and there.
        if (steep < 0.9) {
          const p = 0.12 + 0.82 * patch;
          if (roll > p) continue;
          const k = h(4);
          kind =
            k < 0.3
              ? STAG
              : k < 0.5
                ? TABLE
                : k < 0.66
                  ? BRAIN
                  : k < 0.8
                    ? SPONGE
                    : k < 0.95
                      ? FAN
                      : BOULDER;
          // Mostly small growth, with now and then a coral as big as a house among it.
          scale = kind === BRAIN ? 0.9 + 3.4 * h(5) ** 3 : 0.55 + 0.7 * h(5) + 1.6 * h(5) ** 9;
          // A patch is mostly of one colour family, so gardens read as gardens from afar.
          if (h(6) < 0.6)
            hue = Math.floor(hash2(Math.floor(x / 60), Math.floor(z / 60), seed + 9) * 8);
        } else {
          if (roll > 0.42) continue;
          kind = h(4) < 0.7 ? FAN : SPONGE;
          scale = 1 + 1.1 * h(5);
        }
      } else if (up > 0.3) {
        // Walls and terrace: fans and sponges on the steeps, a few stones and dim lamps below.
        if (steep > 0.8) {
          if (roll > 0.36) continue;
          kind = h(4) < 0.55 ? FAN : h(4) < 0.8 ? SPONGE : LANTERN;
          scale = 1.1 + 1.2 * h(5);
        } else {
          if (roll > 0.12) continue;
          kind = h(4) < 0.45 ? LANTERN : h(4) < 0.8 ? BOULDER : FAN;
          scale = 0.9 + 1.5 * h(5);
        }
      } else {
        // The abyss: lantern coral in groves on bare silt.
        const grove = smoothstep(0.35, 0.8, patch);
        if (roll > 0.04 + 0.26 * grove) continue;
        kind = h(4) < 0.78 ? LANTERN : BOULDER;
        scale = kind === BOULDER ? 1 + 3 * h(5) ** 2 : 0.9 + 1.5 * h(5);
      }
      if (!clear(x, z, 38)) continue;
      plants.push(kind, x, y - 0.12 * scale, z, scale, h(7) * Math.PI * 2, hue, 0.85 + 0.3 * h(8));
    }

  // Kelp: tall stalks close together, thinning at the forest's edge.
  const K = 8;
  const kn = Math.round(size / K);
  for (let j = 0; j < kn; j++)
    for (let i = 0; i < kn; i++) {
      const gx = Math.round(ox / K) + i;
      const gz = Math.round(oz / K) + j;
      const h = (k: number): number => hash2(gx - 4100, gz + 6100, seed + 40 + k);
      const x = (gx + h(0)) * K;
      const z = (gz + h(1)) * K;
      const y = L.height(x, z);
      const thick = L.kelp(x, z, y);
      if (thick <= 0.03 || h(2) > thick * 0.82) continue;
      if (!clear(x, z, 44)) continue;
      kelp.push(
        x,
        y - 0.4,
        z,
        (36 + 36 * h(3)) * (0.6 + 0.4 * thick),
        h(4) * Math.PI * 2,
        0.82 + 0.36 * h(5),
      );
    }

  const schools: number[] = [];
  const S = D.schoolCell;
  for (let j = Math.ceil(oz / S - 0.5); (j + 0.5) * S < oz + size; j++)
    for (let i = Math.ceil(ox / S - 0.5); (i + 0.5) * S < ox + size; i++) {
      const r = mulberry32(Math.floor(hash2(i + 211, j - 97, seed + 60) * 4e9));
      if (r() > D.schools) continue;
      const x = (i + 0.5 + (r() - 0.5) * 0.5) * S;
      const z = (j + 0.5 + (r() - 0.5) * 0.5) * S;
      const ball = r() < 0.3;
      const R = ball ? 5 + 4 * r() : 13 + 17 * r();
      // Over the highest ground on their round.
      let top = L.height(x, z);
      for (let k = 0; k < 8; k++)
        top = Math.max(top, L.height(x + Math.sin(k * 0.785) * R, z + Math.cos(k * 0.785) * R));
      const lift = (ball ? 13 : 7) + 16 * r();
      const y = Math.min(top + lift, D.surface - 9);
      if (y < top + 5 || L.siteDist(x, y, z) < R + 6) continue;
      const deep = L.shallow(top) < 0.5;
      const count = Math.round(ball ? 70 + 50 * r() : 22 + 26 * r());
      // Lanternfish in the dark, reef fish in the light.
      const hue = deep ? 8 + Math.floor(r() * 2) : Math.floor(r() * 8);
      schools.push(x, y, z, R, count, hue, r() < 0.5 ? 1 : -1, r() * 6.283, ball ? 1 : 0);
    }

  // The opening's own: a whirling ball beside the way, and a school the bird swims through.
  if (Math.round(ox / size) === -1 && Math.round(oz / size) === 0)
    schools.push(-27, 196, 118, 8.5, 130, 4, 1, 0, 1);
  if (Math.round(ox / size) === 0 && Math.round(oz / size) === 1)
    schools.push(14, 189, 216, 19, 60, 2, -1, 2.2, 0, 26, 190, 236, 14, 40, 1, 1, 4, 0);

  const rovers: number[] = [];
  const r = mulberry32(
    Math.floor(hash2(Math.round(ox / size) + 31, Math.round(oz / size) - 77, seed + 80) * 4e9),
  );
  if (r() < 0.24) {
    const x = ox + size * r();
    const z = oz + size * r();
    const kind = r() < 0.5 ? 0 : 1;
    const R = kind === 0 ? lerp(34, 60, r()) : lerp(18, 34, r());
    let top = 0;
    let room = Infinity;
    const y0 = r();
    for (let k = 0; k < 12; k++) {
      const px = x + Math.sin(k * 0.5236) * R;
      const pz = z + Math.cos(k * 0.5236) * R;
      top = Math.max(top, L.height(px, pz));
    }
    const y = lerp(top + 12, Math.min(top + 60, D.surface - 12), y0);
    for (let k = 0; k < 12; k++)
      room = Math.min(
        room,
        L.siteDist(x + Math.sin(k * 0.5236) * R, y, z + Math.cos(k * 0.5236) * R),
      );
    if (y > top + 8 && y < D.surface - 8 && room > 8)
      rovers.push(kind, x, y, z, R, r() < 0.5 ? 1 : -1, r() * 6.283);
  }
  return {
    ox,
    oz,
    plants: Float32Array.from(plants),
    kelp: Float32Array.from(kelp),
    schools: Float32Array.from(schools),
    rovers: Float32Array.from(rovers),
  };
}
