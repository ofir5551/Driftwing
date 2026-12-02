import { hash2 } from '../noise';
import { landmarkDestinations, landmarkName, type Landmark } from '../landmarks';
import type { DestinationSource } from '../Destinations';
import type { DuneLayout, Oasis, Ruin, StarDune } from './DuneLayout';
import { campfire } from './DuneScatter';

const OASIS_FIRST = [
  'Palm',
  'Date',
  'Sweetwater',
  'Gazelle',
  'Fennec',
  'Blue',
  'Moon',
  'Shade',
  'Ember',
];
const OASIS_KIND = ['Oasis', 'Well', 'Springs'];
const RUIN_FIRST = ['Sunken', 'Sand', 'Old', 'Silent', 'Lost', 'Winged', 'Amber', 'Sleeping'];
const RUIN_KIND = ['Gate', 'Columns', 'City', 'Temple'];
const STAR_FIRST = ['Great', 'Singing', 'Red', 'Whirling', 'Lone', 'Wind', 'Copper', 'Star'];
const STAR_KIND = ['Dune', 'Erg', 'Peak'];
/** Most metres a journey's straight way may climb over its ends' ground (see `flyable`). */
const MAX_CLIMB = 75;

/**
 * The Dune Sea's journeys lead down the corridors to the next oasis (the beacon over its pool,
 * the cairn by its campfire), to a buried city (the beacon before its gate, the cairn among
 * the columns) or across to a star dune (the beacon beside its foot, the cairn up an arm). The
 * home oasis, gate and Mother Dune belong to the opening and the finds: never destinations.
 */
export function dunesDestinations(L: DuneLayout): DestinationSource {
  const oases: Oasis[] = [];
  const ruins: Ruin[] = [];
  const stars: StarDune[] = [];
  const id = (kind: string, x: number, z: number) =>
    `dunes-${kind}:${Math.round(x)},${Math.round(z)}`;
  const name = (x: number, z: number, salt: number, first: string[], kind: string[]) =>
    landmarkName(hash2(Math.round(x), Math.round(z), salt), first, kind);
  /**
   * Whether the straight way from (x, z) to (tx, tz) stays under a mountain of sand: a route
   * over the tallest ridges climbs further than a gliding bird can follow the ribbon up, so the
   * journeys keep to landmarks the bird can reach down the corridors and over the lesser dunes.
   */
  const flyable = (x: number, z: number, tx: number, tz: number): boolean => {
    const d = Math.hypot(tx - x, tz - z);
    const top = Math.max(L.height(x, z), L.height(tx, tz)) + MAX_CLIMB;
    for (let s = 40; s < d - 40; s += 40) {
      const f = s / d;
      if (L.height(x + (tx - x) * f, z + (tz - z) * f) > top) return false;
    }
    return true;
  };
  return landmarkDestinations(
    (x: number, z: number, R: number, out: Landmark[]) => {
      const n0 = out.length;
      oases.length = 0;
      L.oasesNear(x, z, R, oases);
      for (const o of oases) {
        if (o.home) continue;
        const f = campfire(o);
        out.push({
          id: id('oasis', o.x, o.z),
          name: name(o.x, o.z, 891, OASIS_FIRST, OASIS_KIND),
          x: o.x,
          z: o.z,
          roost: { x: f.x, y: L.height(f.x, f.z), z: f.z, yaw: o.yaw },
        });
      }
      ruins.length = 0;
      L.ruinsNear(x, z, R, ruins);
      for (const r of ruins) {
        if (r.home) continue;
        // The way in: before the gate, along the site's axis.
        const ex = r.x + Math.sin(r.yaw) * (r.hl + 30);
        const ez = r.z + Math.cos(r.yaw) * (r.hl + 30);
        out.push({
          id: id('ruin', r.x, r.z),
          name: name(r.x, r.z, 892, RUIN_FIRST, RUIN_KIND),
          x: r.x,
          z: r.z,
          end: { x: ex, z: ez },
          roost: { x: r.x, y: L.height(r.x, r.z), z: r.z, yaw: r.yaw },
        });
      }
      stars.length = 0;
      L.starsNear(x, z, R, stars);
      for (const s of stars) {
        if (s.home) continue;
        const a = Math.atan2(x - s.x, z - s.z);
        const rx = s.x + Math.sin(a) * s.R * 0.45;
        const rz = s.z + Math.cos(a) * s.R * 0.45;
        out.push({
          id: id('star', s.x, s.z),
          name: name(s.x, s.z, 893, STAR_FIRST, STAR_KIND),
          x: s.x,
          z: s.z,
          // The beacon at its foot, past the arms: up an arm the ribbon climbed out of reach.
          aside: s.R * 1.05,
          roost: { x: rx, y: L.height(rx, rz), z: rz, yaw: a },
        });
      }
      // Only those the bird can reach (the query is asked from where the journey starts).
      let w = n0;
      for (let k = n0; k < out.length; k++) {
        const m = out[k];
        const ex = m.end?.x ?? m.x;
        const ez = m.end?.z ?? m.z;
        if (flyable(x, z, ex, ez)) out[w++] = m;
      }
      out.length = w;
    },
    (x, z) => L.height(x, z),
  );
}
