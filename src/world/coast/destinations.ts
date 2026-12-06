import { clamp } from '../../core/math';
import { hash2 } from '../noise';
import { landmarkName } from '../landmarks';
import type { DestinationSource } from '../Destinations';
import { walkDestinations } from '../walk';
import {
  PIER_OUT,
  PIER_Y,
  type CoastLayout,
  type Light,
  type Stack,
  type Village,
} from './CoastLayout';

const HARBOUR_FIRST = [
  'Gull',
  'Kelp',
  'Herring',
  'Puffin',
  'Seal',
  'Salt',
  'Storm',
  'Lobster',
  'Selkie',
];
const HARBOUR_KIND = ['Harbour', 'Cove', 'Haven'];
const LIGHT_FIRST = ['North', 'Black', 'Tern', 'Raven', 'Gannet', 'Hope', 'Breaker', 'Skerry'];
const LIGHT_KIND = ['Light', 'Head', 'Point'];
const STACK_FIRST = ['Old', 'Grey', 'Lone', 'Giant', 'Witch', 'Fiddler', 'Kittiwake', 'Weeping'];
const STACK_KIND = ['Stack', 'Pillar', 'Needle', 'Maiden'];
/**
 * The sea lane the journeys follow: this far (m) out from the cliff foot, where the low runs
 * fly, inside the stacks (which stand 62 m out or more: on a lane further out a beacon beside
 * one stood in reach of its rock, where no ribbon could thread it).
 */
const LANE = 38;
/**
 * m from a point on the lane within which a landmark counts as beside it: close, so the beacon
 * stands by it rather than a bend of the wall before it (the ribbon round the bend missed it).
 */
const BESIDE = 75;

/**
 * The Storm Coast's journeys lead along the coast the way the bird is flying (as the fjords'
 * down their fjord), down the sea lane a stone's throw out from the cliff foot where the
 * ribbons already run, to the next harbour (the cairn on its pier), lighthouse on its headland
 * (the cairn at its foot, on the cliff top) or tall stack (the cairn on its grassy top). The
 * beacon stands on the lane beside the landmark. The Old Man, the tower and the home lighthouse
 * belong to the opening and the finds.
 */
export function coastDestinations(L: CoastLayout): DestinationSource {
  const villages: Village[] = [];
  const lights: Light[] = [];
  const stacks: Stack[] = [];
  const id = (kind: string, x: number, z: number) =>
    `coast-${kind}:${Math.round(x)},${Math.round(z)}`;
  const name = (x: number, z: number, salt: number, first: string[], kind: string[]) =>
    landmarkName(hash2(Math.round(x), Math.round(z), salt), first, kind);
  return walkDestinations({
    heading: (x, z, yaw) => L.along(x, z, yaw),
    toCentre: (x, z, out) => {
      // One step across toward the lane (the shore's distance is first order: a step at a time).
      const d = L.coast(x, z);
      const g = Math.hypot(L.cgx, L.cgz) || 1;
      const move = clamp(d + LANE, -40, 40);
      out.x = x - (L.cgx / g) * move;
      out.z = z - (L.cgz / g) * move;
    },
    inside: (x, z) => L.coast(x, z) < -15 && L.height(x, z) < 0,
    ground: (x, z) => Math.max(L.height(x, z), 0),
    near: (x, z, out) => {
      for (const v of L.villagesNear(x, z, BESIDE, villages)) {
        if (Math.hypot(v.x - x, v.z - z) > LANE + BESIDE) continue;
        out.push({
          id: id('harbour', v.x, v.z),
          name: name(v.x, v.z, 951, HARBOUR_FIRST, HARBOUR_KIND),
          x: v.x,
          z: v.z,
          roost: {
            x: v.x + v.nx * (PIER_OUT - 6),
            y: PIER_Y,
            z: v.z + v.nz * (PIER_OUT - 6),
            yaw: Math.atan2(v.nx, v.nz),
          },
        });
      }
      for (const lt of L.lightsNear(x, z, BESIDE, lights)) {
        if (lt.home || Math.hypot(lt.x - x, lt.z - z) > LANE + BESIDE) continue;
        const rx = lt.x + Math.sin(lt.yaw) * 7;
        const rz = lt.z + Math.cos(lt.yaw) * 7;
        out.push({
          id: id('light', lt.x, lt.z),
          name: name(lt.x, lt.z, 952, LIGHT_FIRST, LIGHT_KIND),
          x: lt.x,
          z: lt.z,
          roost: { x: rx, y: L.height(rx, rz), z: rz, yaw: lt.yaw },
        });
      }
      for (const st of L.stacksNear(x, z, BESIDE, stacks)) {
        if (st.home || st.top < 45 || Math.hypot(st.x - x, st.z - z) > BESIDE) continue;
        out.push({
          id: id('stack', st.x, st.z),
          name: name(st.x, st.z, 953, STACK_FIRST, STACK_KIND),
          x: st.x,
          z: st.z,
          roost: { x: st.x, y: st.top, z: st.z, yaw: st.yaw },
        });
      }
    },
  });
}
