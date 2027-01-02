import { defineFinds, type DiscoveryDef } from '../Discoveries';
import { CAT } from './QuiltLayout';
import { near, WINTER, yearOf } from './year';

/** Height (m) from which the bird is up among the northern lights. */
export const LIGHTS_FROM = 150;

/**
 * The Patchwork Year's finds: once round the cat asleep (softly); a spool wound the wrong way,
 * so that its year runs backwards; and high over the winter side by night, under the lights.
 */
export function quiltFinds(rewound: () => boolean, yaw: () => number): DiscoveryDef[] {
  return defineFinds('quilt', {
    cat: {
      around: (x, y, z, out) => {
        out.x = CAT.x;
        out.z = CAT.z;
        const r = Math.hypot(x - CAT.x, z - CAT.z);
        return r > 12 && r < 95 && y < 95;
      },
    },
    rewound: { at: () => rewound() },
    lights: {
      night: true,
      dwell: 3,
      at: (_x, y) => y > LIGHTS_FROM && near(yearOf(yaw()), WINTER) > 0.5,
    },
  });
}
