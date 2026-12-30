import { DEEP_MUSIC } from '../audio/styles';
import { Config } from '../core/Config';
import { DAY_SKY, makePalette, type SkyKey } from '../world/DayCycle';
import type { LevelDef } from './World';

/**
 * Whalesong Deep's light. `water` is the sea where the sun is still in it and `skyBottom` the
 * sea half way down (`world/deep/sea.ts` takes both to near darkness at the bottom); the sky's
 * own colours are what shows through the surface overhead, and what a leaping bird sees.
 * Same phases and names as the default day.
 */
const P = {
  dawn: makePalette({
    skyTop: '#7f9fd4',
    skyHorizon: '#ffd2b4',
    skyBottom: '#1f5a86',
    fog: '#e9cdc4',
    sun: '#ffd0a0',
    sunIntensity: 1.9,
    hemiSky: '#a9cfe0',
    hemiGround: '#5a86a8',
    hemiIntensity: 1.05,
    sunElevation: 0.3,
    stars: 0.1,
    grade: '#fff4ec',
    water: '#6fb9bd',
  }),
  day: makePalette({
    skyTop: '#4f9fe0',
    skyHorizon: '#cdeef2',
    skyBottom: '#0d5a8f',
    fog: '#c4e6ee',
    sun: '#fff4dc',
    sunIntensity: 2.3,
    hemiSky: '#a8dcec',
    hemiGround: '#5c9cb4',
    hemiIntensity: 1.1,
    sunElevation: 0.95,
    stars: 0,
    grade: '#ffffff',
    water: '#3fc3d6',
  }),
  golden: makePalette({
    skyTop: '#7fa8d0',
    skyHorizon: '#ffd79a',
    skyBottom: '#15607a',
    fog: '#f2d3a6',
    sun: '#ffcf86',
    sunIntensity: 2.2,
    hemiSky: '#b4d4c8',
    hemiGround: '#5f9490',
    hemiIntensity: 1.05,
    sunElevation: 0.38,
    stars: 0,
    grade: '#fff6e6',
    water: '#6cc2a8',
  }),
  dusk: makePalette({
    skyTop: '#4a4f94',
    skyHorizon: '#ff9f8c',
    skyBottom: '#2b3a7a',
    fog: '#b88aa8',
    sun: '#ffa088',
    sunIntensity: 1.6,
    hemiSky: '#9a94cc',
    hemiGround: '#5a5f9c',
    hemiIntensity: 1,
    sunElevation: 0.16,
    stars: 0.35,
    grade: '#fceef4',
    water: '#6a6fb8',
  }),
  twilight: makePalette({
    skyTop: '#0a1436',
    skyHorizon: '#2c4a80',
    skyBottom: '#0a2350',
    fog: '#1c3260',
    sun: '#b8d0ff',
    sunIntensity: 1.05,
    hemiSky: '#6684c4',
    hemiGround: '#2c5688',
    hemiIntensity: 0.9,
    sunElevation: 0.5, // the moon
    stars: 1,
    grade: '#eaf4ff',
    water: '#1f4f86',
  }),
};

const DEEP_SKY: SkyKey[] = DAY_SKY.map((k) => ({ ...k, p: P[k.name as keyof typeof P] }));

/** Under the sea in a bubble of air: sunlit reefs, whales, and the glowing dark below. */
export const Deep: LevelDef = {
  id: 'deep',
  name: 'Whalesong Deep',
  blurb: 'A dive among the whales',
  startPhase: 0.3,
  dayScale: 0.85,
  music: DEEP_MUSIC,
  backdrop: 'none',
  space: true,
  undersea: true,
  shadowTint: 0.5,
  // The clouds a leap comes out under ride over the sea's own surface.
  cloudLift: 240,
  sky: DEEP_SKY,
  get maxAltitude() {
    return Config.deep.ceiling;
  },
  load: async () => {
    const { DeepWorld } = await import('../world/deep/DeepWorld');
    return (seed) => {
      const world = new DeepWorld(seed);
      return { world, spawn: { ...world.layout.spawn } };
    };
  },
};
