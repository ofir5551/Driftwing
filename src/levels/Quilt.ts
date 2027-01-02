import { QUILT_MUSIC } from '../audio/styles';
import { DAY_SKY, makePalette, type SkyKey } from '../world/DayCycle';
import type { LevelDef } from './World';

/**
 * Patchwork Year's light: a clear soft lamp over a bed. The seasons tint it themselves, each
 * its own share of the sky (`AIR` and `LIGHT` in world/quilt/palette), so these stay even.
 * Same phases and names as the default day.
 */
const P = {
  dawn: makePalette({
    skyTop: '#6f9fd6',
    skyHorizon: '#ffd9c0',
    skyBottom: '#f3cdb8',
    fog: '#f2d3c4',
    sun: '#ffd2a8',
    sunIntensity: 2.5,
    hemiSky: '#d6dcf6',
    hemiGround: '#c8a8a0',
    hemiIntensity: 1.7,
    sunElevation: 0.3,
    stars: 0.08,
    grade: '#fff8f0',
    water: '#a9c8dc',
  }),
  day: makePalette({
    skyTop: '#4d98dd',
    skyHorizon: '#cfe8f2',
    skyBottom: '#c5dfe8',
    fog: '#cbe2ea',
    sun: '#fff0d4',
    sunIntensity: 2.9,
    hemiSky: '#d2e6fa',
    hemiGround: '#b9ac92',
    hemiIntensity: 1.35,
    sunElevation: 0.62,
    stars: 0,
    grade: '#ffffff',
    water: '#8fc6dd',
  }),
  golden: makePalette({
    skyTop: '#6f93c8',
    skyHorizon: '#ffcf8e',
    skyBottom: '#f0bd8c',
    fog: '#f1c79a',
    sun: '#ffca86',
    sunIntensity: 2.9,
    hemiSky: '#e4dcec',
    hemiGround: '#b98f78',
    hemiIntensity: 1.5,
    sunElevation: 0.28,
    stars: 0,
    grade: '#fff3e2',
    water: '#c9b8a8',
  }),
  dusk: makePalette({
    skyTop: '#4a4c94',
    skyHorizon: '#f59a8c',
    skyBottom: '#b97a9c',
    fog: '#c78da0',
    sun: '#ffae92',
    sunIntensity: 1.9,
    hemiSky: '#bcb2e0',
    hemiGround: '#8a6c86',
    hemiIntensity: 1.7,
    sunElevation: 0.2,
    stars: 0.5,
    grade: '#ffeeee',
    water: '#8f82b4',
  }),
  twilight: makePalette({
    skyTop: '#111a4a',
    skyHorizon: '#39437f',
    skyBottom: '#2c3468',
    fog: '#323b72',
    sun: '#cfd8ff',
    sunIntensity: 1.05,
    hemiSky: '#7f8ace',
    hemiGround: '#3c4070',
    hemiIntensity: 1.0,
    sunElevation: 0.5, // read as the moon
    stars: 1,
    grade: '#eceeff',
    water: '#48549a',
  }),
};

const QUILT_SKY: SkyKey[] = DAY_SKY.map((k) => ({ ...k, p: P[k.name as keyof typeof P] }));

/** A country under a great quilt, where the way one flies is the time of year. */
export const Quilt: LevelDef = {
  id: 'quilt',
  name: 'Patchwork Year',
  blurb: 'Turn, and the seasons turn with you',
  startPhase: 0.22,
  dayScale: 1.15,
  music: QUILT_MUSIC,
  // The quilt sews its own sky, water and clouds (world/quilt).
  backdrop: 'none',
  space: true,
  pale: true,
  beams: 0.35,
  sky: QUILT_SKY,
  sunTurn: 0.7,
  shadowTint: 0.65,
  wispColor: '#ffb43c',
  maxAltitude: 250,
  load: async () => {
    const { QuiltWorld } = await import('../world/quilt/QuiltWorld');
    return (seed) => {
      const world = new QuiltWorld(seed);
      return { world, spawn: { ...world.layout.spawn } };
    };
  },
};
