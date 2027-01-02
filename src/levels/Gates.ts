import { GATES_MUSIC } from '../audio/styles';
import { SKIES, SUN_TURN } from '../world/gates/palettes';
import type { LevelDef } from './World';

/** Four worlds over the same hills, and rings of stone that stand open between them. */
export const Gates: LevelDef = {
  id: 'gates',
  name: 'Worlds Ajar',
  blurb: 'Every ring is a way into another world',
  startPhase: 0.22,
  dayScale: 1.2,
  music: GATES_MUSIC,
  // Each world has its own sky, water and clouds (world/gates).
  backdrop: 'none',
  space: true,
  beams: 0.6,
  // The world the bird starts in; the rest are worked out beside it.
  sky: SKIES[0],
  sunTurn: SUN_TURN[0],
  shadowTint: 0.7,
  wispColor: '#ffd05a',
  maxAltitude: 250,
  load: async () => {
    const { GatesWorld } = await import('../world/gates/GatesWorld');
    return (seed) => {
      const world = new GatesWorld(seed);
      return { world, spawn: { ...world.layout.spawn } };
    };
  },
};
