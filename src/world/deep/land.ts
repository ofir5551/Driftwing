import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import type { CoverStyle, CoverTuft } from '../GroundCover';
import { hash2 } from '../noise';
import type { HeightField } from '../Terrain';
import type { DeepLayout } from './DeepLayout';

const C = {
  sand: new THREE.Color('#f0dfb6'),
  garden: new THREE.Color('#a68f9a'),
  wall: new THREE.Color('#5d5f83'),
  terrace: new THREE.Color('#8d8f6e'),
  silt: new THREE.Color('#6c7798'),
  dune: new THREE.Color('#8f97ae'),
};

/** The sea floor's colour: pale sand and rosy gardens on the reef, dusk-blue walls, grey silt. */
export function deepGround(L: DeepLayout) {
  return (
    _field: HeightField,
    x: number,
    z: number,
    y: number,
    slope: number,
    out: THREE.Color,
  ): THREE.Color => {
    const up = L.shallow(y);
    const garden = L.garden(x, z);
    out.copy(C.silt).lerp(C.dune, garden * 0.6);
    out.lerp(C.terrace, smoothstep(0.2, 0.4, up));
    out.lerp(C.sand, smoothstep(0.66, 0.86, up));
    if (up > 0.6) out.lerp(C.garden, garden * 0.55 * smoothstep(0.6, 0.85, up));
    return out.lerp(C.wall, smoothstep(0.1, 0.34, slope));
  };
}

/** Anemones and soft corals in the drifts of small growth between the big ones. */
const PETALS = ['#ff8fa8', '#ffb65c', '#c79bff', '#7de3d2', '#fff0c8'] as const;

/** Seagrass on the reef's sand, turf in its gardens, tall weed on the terrace; bare silt below. */
export function deepCover(L: DeepLayout): CoverStyle {
  const paint = (x: number, z: number, y: number, t: CoverTuft): void => {
    const up = L.shallow(y);
    const h = hash2(Math.round(x * 5), Math.round(z * 5), 461);
    if (up < 0.3) {
      t.bare = true;
      return;
    }
    if (up < 0.7) {
      if (h > 0.55) t.bare = true;
      t.r = 0.12;
      t.g = 0.2 + h * 0.08;
      t.b = 0.07;
      t.scale *= 1.7;
      t.bloom = 0;
      return;
    }
    const garden = L.garden(x, z);
    // Seagrass meadows on the sand between the gardens.
    if (garden < 0.32) {
      if (h > 0.5) {
        t.bare = true;
        return;
      }
      t.r = 0.13 + h * 0.06;
      t.g = 0.36 + h * 0.12;
      t.b = 0.13;
      t.scale *= 1.5 + h;
      t.bloom = 0;
      return;
    }
    if (h > 0.7) {
      t.bare = true;
      return;
    }
    t.r = 0.4 + 0.2 * h;
    t.g = 0.17 + 0.12 * h;
    t.b = 0.3;
    t.scale *= 0.75;
    t.bloom = 0.34 * garden;
  };
  return {
    tint: [1, 1, 1],
    height: 1,
    minY: 60,
    maxY: 239,
    flowers: { chance: 0.12, colors: PETALS },
    paint,
    rise: true,
  };
}
