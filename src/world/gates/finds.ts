import { defineFinds, type DiscoveryDef } from '../Discoveries';
import type { GatesLayout } from './GatesLayout';
import type { Ways } from './Ways';

/**
 * Worlds Ajar's finds: round and round through one ring, until it has led through all four
 * worlds and home; up through a ring that lies flat in the sky; and over the top of the Great
 * Ring by starlight.
 */
export function gatesFinds(L: GatesLayout, ways: Pick<Ways, 'laps' | 'rose'>): DiscoveryDef[] {
  const great = L.home.find((g) => g.id === 'great')!;
  const top = great.y + great.r + 5;
  return defineFinds('gates', {
    round: { at: () => ways.laps >= 4 },
    hole: { at: () => ways.rose < 60 },
    great: {
      night: true,
      at: (x, y, z) => y > top && y < top + 34 && Math.hypot(x - great.x, z - great.z) < 26,
    },
  });
}
