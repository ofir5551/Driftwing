import { HOLLOW_MUSIC } from '../audio/styles';
import { Config } from '../core/Config';
import { DAY_SKY, makePalette, type SkyKey } from '../world/DayCycle';
import type { LevelDef } from './World';

/**
 * Hollow Sky's light: storybook colours, lit from a sun that hangs in the middle of the valley.
 * `skyHorizon` is the haze at the sunny end, `fog` the cooler haze at the other; there is no sky.
 * Same phases and names as the default day.
 */
const P = {
  dawn: makePalette({
    skyTop: '#8fb6e8',
    skyHorizon: '#dba88c',
    skyBottom: '#f3cdb8',
    fog: '#9fb0dc',
    sun: '#ffc78e',
    sunIntensity: 2.7,
    hemiSky: '#c9d4fa',
    hemiGround: '#b0a08c',
    hemiIntensity: 1.35,
    sunElevation: 0.5,
    stars: 0.05,
    grade: '#fff8ee',
    water: '#3a78b4',
  }),
  day: makePalette({
    skyTop: '#7fb8ee',
    skyHorizon: '#a9ccd4',
    skyBottom: '#c5dfe8',
    fog: '#7fb0d8',
    sun: '#fff0cc',
    sunIntensity: 2.9,
    hemiSky: '#cfe6ff',
    hemiGround: '#a9ac80',
    hemiIntensity: 1.15,
    sunElevation: 0.7,
    stars: 0,
    grade: '#ffffff',
    water: '#1c6cb8',
  }),
  golden: makePalette({
    skyTop: '#9a9fd8',
    skyHorizon: '#e09f5c',
    skyBottom: '#f0bd8c',
    fog: '#a892c8',
    sun: '#ffb765',
    sunIntensity: 2.9,
    hemiSky: '#d8cdf0',
    hemiGround: '#b98f68',
    hemiIntensity: 1.25,
    sunElevation: 0.45,
    stars: 0,
    grade: '#fff4e4',
    water: '#3d6ea6',
  }),
  dusk: makePalette({
    skyTop: '#5a58a6',
    skyHorizon: '#d97c80',
    skyBottom: '#b97a9c',
    fog: '#6a67ae',
    sun: '#ff9a7c',
    sunIntensity: 1.9,
    hemiSky: '#a9a2e6',
    hemiGround: '#7d6a86',
    hemiIntensity: 1.4,
    sunElevation: 0.3,
    stars: 0.55,
    grade: '#fff0f0',
    water: '#3b4a92',
  }),
  twilight: makePalette({
    skyTop: '#111a4a',
    skyHorizon: '#2c3f86',
    skyBottom: '#2c3468',
    fog: '#141b48',
    sun: '#c4d2ff',
    sunIntensity: 1.0,
    hemiSky: '#6f7fd2',
    hemiGround: '#2f3a62',
    hemiIntensity: 0.95,
    sunElevation: 0.5, // the moon, on the sun's own thread
    stars: 1,
    grade: '#eceeff',
    water: '#16265e',
  }),
};

const HOLLOW_SKY: SkyKey[] = DAY_SKY.map((k) => ({ ...k, p: P[k.name as keyof typeof P] }));

/** A valley rolled up into a tube: fly high enough and up becomes down. */
export const Hollow: LevelDef = {
  id: 'hollow',
  name: 'Hollow Sky',
  blurb: 'Fly up until you are falling',
  startPhase: 0.2,
  dayScale: 1.05,
  music: HOLLOW_MUSIC,
  // No sky at all: land overhead, and the light at the valley's ends (world/hollow).
  backdrop: 'none',
  space: true,
  sky: HOLLOW_SKY,
  shadowTint: 0.5,
  beams: 0.5,
  saturation: 1.0,
  // Right across to the other side, and room to spare.
  get maxAltitude() {
    return Config.hollow.around / Math.PI + 60;
  },
  load: async () => {
    const { HollowWorld } = await import('../world/hollow/HollowWorld');
    return (seed) => {
      const world = new HollowWorld(seed);
      return { world, spawn: { ...world.layout.spawn } };
    };
  },
};
