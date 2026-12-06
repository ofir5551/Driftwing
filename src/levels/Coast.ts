import { COAST_MUSIC } from '../audio/styles';
import { Config } from '../core/Config';
import { CoastWorld } from '../world/coast/CoastWorld';
import { DAY_SKY, makePalette, type SkyKey } from '../world/DayCycle';
import type { LevelDef } from './World';

/**
 * The Storm Coast's light: a day of weather on an Atlantic coast. A cold, clearing dawn of
 * pewter and rose; by day slate-blue cloud with the sun breaking through it (bright, silvery
 * light on the sea under a dark sky: the cloud shadows racing over the land do the rest); a
 * golden hour of copper light under the last of the storm (the opening); a dusk of bruised
 * violet and amber; a night of deep blue and wind-torn stars, the lighthouses sweeping it.
 * Same phases and names as the default day.
 */
const P = {
  dawn: makePalette({
    skyTop: '#5a6888',
    skyHorizon: '#e7b9a8',
    skyBottom: '#a8a3ac',
    fog: '#b9b1b4',
    sun: '#ffc6a2',
    sunIntensity: 1.25,
    hemiSky: '#b8c0d8',
    hemiGround: '#4c5a48',
    hemiIntensity: 1.3,
    sunElevation: 0.1,
    stars: 0.15,
    grade: '#f8f0f0',
    water: '#46606a',
  }),
  day: makePalette({
    skyTop: '#4a5f7e',
    skyHorizon: '#c9d4d8',
    skyBottom: '#9fb0b4',
    fog: '#aebcc0',
    sun: '#fff4e2',
    sunIntensity: 1.75,
    hemiSky: '#a9bccd',
    hemiGround: '#4e6440',
    hemiIntensity: 1.2,
    sunElevation: 0.75,
    stars: 0,
    grade: '#f6f8f6',
    water: '#3e6470',
  }),
  golden: makePalette({
    skyTop: '#4d5878',
    skyHorizon: '#f2bb7e',
    skyBottom: '#c59a7e',
    fog: '#c9ad94',
    sun: '#ffb860',
    sunIntensity: 1.85,
    hemiSky: '#b9b6c8',
    hemiGround: '#5f5a3c',
    hemiIntensity: 1.15,
    sunElevation: 0.17,
    stars: 0,
    grade: '#fff0de',
    water: '#4f6266',
  }),
  dusk: makePalette({
    skyTop: '#2e3156',
    skyHorizon: '#e48d6a',
    skyBottom: '#8e6c78',
    fog: '#93767c',
    sun: '#ff8658',
    sunIntensity: 1.15,
    hemiSky: '#9c8cb8',
    hemiGround: '#4a4244',
    hemiIntensity: 1.3,
    sunElevation: 0.07,
    stars: 0.4,
    grade: '#fbe6e0',
    water: '#3b4560',
  }),
  twilight: makePalette({
    skyTop: '#080d22',
    skyHorizon: '#27355a',
    skyBottom: '#1b2644',
    fog: '#202b4a',
    sun: '#b8c6ff',
    sunIntensity: 0.9,
    hemiSky: '#7d8bc8',
    hemiGround: '#323c4c',
    hemiIntensity: 1.3,
    sunElevation: 0.4, // read as the moon
    stars: 1,
    grade: '#d6dfff',
    water: '#162038',
  }),
};

const COAST_SKY: SkyKey[] = DAY_SKY.map((k) => ({ ...k, p: P[k.name as keyof typeof P] }));

/** Sea cliffs, stacks and lighthouses on a wild Atlantic coast as a storm breaks. */
export const Coast: LevelDef = {
  id: 'coast',
  name: 'Storm Coast',
  blurb: 'Sea cliffs where the storm breaks into light',
  startPhase: 0.4, // the late afternoon, the storm breaking up and the light turning gold
  dayScale: 1,
  music: COAST_MUSIC,
  backdrop: 'storm',
  sky: COAST_SKY,
  get rough() {
    return Config.coast.rough;
  },
  // Room to climb over the moor and watch the squalls cross the sea.
  maxAltitude: 280,
  create: (seed) => {
    const world = new CoastWorld(seed);
    return { world, spawn: { ...world.layout.spawn } };
  },
};
