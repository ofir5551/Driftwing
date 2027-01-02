import { describe, expect, it } from 'vitest';
import { Config } from '../src/core/Config';
import { LEVEL_LIST } from '../src/levels';
import type { LevelId } from '../src/levels/World';
import { journeyBot } from './helpers';

const SEEDS = [1337, 42, 7, 2024];

/**
 * Per level: the latest first arrival allowed on any seed (s), and the least arrivals over all
 * four seeds in six minutes. Arriving is flying through the beacon's light, not near it. The bot
 * never flaps and has no eyes for the beacon, so it loses the ribbon now and then where a player
 * would not; the bars are set at what it manages.
 */
interface Bar {
  /** Latest first arrival allowed (s), on seeds that arrive at all. */
  first: number;
  /** Least arrivals over the four seeds. */
  total: number;
  /** Least arrivals on each seed (default 1). */
  each?: number;
}
const BARS: Partial<Record<LevelId, Bar>> = {
  highlands: { first: 200, total: 7 },
  // The street grid is the hardest to lead through: the bot loses the ribbon at corners.
  city: { first: 330, total: 3, each: 0 },
  // Rivers meander: a walk down one can loop far round before its bridge or pagoda.
  karst: { first: 220, total: 4, each: 0 },
  fjord: { first: 80, total: 14 },
  jerusalem: { first: 180, total: 6, each: 0 },
  peaks: { first: 220, total: 5, each: 0 },
  atoll: { first: 280, total: 9 },
  ringmoon: { first: 300, total: 6 },
  maple: { first: 200, total: 9 },
  salt: { first: 120, total: 8 },
  // Mountains of sand between some landmarks: journeys keep to those the bird can reach.
  dunes: { first: 140, total: 7 },
  // The sea lane winds round every bay and point; the bot, never flapping, loses the ribbon
  // where it curls round a headland it cannot climb.
  coast: { first: 320, total: 5 },
  // A tall tower's beacon stands in the avenue at its foot: the bot loses the ribbon among
  // the towers near it now and then, as in the city.
  ivy: { first: 320, total: 5 },
  // Rifts wind and meet: the bot, never flapping, overshoots a turn back at a junction now
  // and then and loses the ribbon while it re-forms ahead of it.
  glacier: { first: 120, total: 8 },
  // Channels wind through forest: the run in homes on the beacon, rising over crowns on the way.
  bayou: { first: 120, total: 7 },
  // Open space all the way: the ribbon leads straight on.
  orbit: { first: 160, total: 9 },
  // Up walls and over reefs, but the water is open: a landmark every few hundred metres.
  deep: { first: 160, total: 11, each: 2 },
  // From flower to flower over open country; the beacon stands over one still asleep.
  paper: { first: 100, total: 11, each: 2 },
  // To spools still bare: the beacon stands on the circle the thread winds them from.
  quilt: { first: 120, total: 10, each: 2 },
  // Mostly to villages overhead: up through the middle and down on the other side.
  hollow: { first: 120, total: 11, each: 2 },
  // Each beacon stands in a ring's opening.
  gates: { first: 120, total: 10, each: 2 },
  // The story's three stops, then the isles.
  eden: { first: 120, total: 14, each: 3 },
};

describe('journeys on every level', () => {
  for (const [id, bar] of Object.entries(BARS) as [LevelId, Bar][])
    it(`the bot, following the wisps, reaches destination after destination in ${id}`, async () => {
      const def = LEVEL_LIST.find((l) => l.id === id)!;
      // (The ceiling, as `Game` sets it: a way up may lead higher than the default.)
      Config.flight.maxAltitude = def.maxAltitude;
      const build = await def.load();
      let total = 0;
      for (const seed of SEEDS) {
        const { world, spawn } = build(seed);
        expect(world.destinations, id).toBeTruthy();
        const r = journeyBot(world, spawn, seed, 360, () => false);
        expect(r.arrivals.length, `${id} seed ${seed}`).toBeGreaterThanOrEqual(bar.each ?? 1);
        if (r.arrivals.length > 0)
          expect(r.arrivals[0], `${id} seed ${seed}`).toBeLessThan(bar.first);
        total += r.arrivals.length;
      }
      expect(total, id).toBeGreaterThanOrEqual(bar.total);
    });
});
