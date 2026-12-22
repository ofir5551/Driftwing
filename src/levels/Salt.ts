import { SALT_MUSIC } from '../audio/styles';
import { Config } from '../core/Config';
import { DAY_SKY, makePalette, type SkyKey } from '../world/DayCycle';
import type { LevelDef } from './World';

/**
 * Salt Mirror's light: the thin air of the high plateau, so a deep blue overhead by day over a
 * pale horizon, the white salt throwing light back up (a bright ground in the hemisphere
 * light); gold in the evening, then the pink and blue of the dusk the mirror doubles, and a
 * deep blue night full of stars, above and below. Same phases and names as the default day.
 */
const P = {
  dawn: makePalette({
    skyTop: '#8a9ed6',
    skyHorizon: '#f6ccb6',
    skyBottom: '#eac3bd',
    fog: '#ecd0c6',
    sun: '#ffd0aa',
    sunIntensity: 1.25,
    hemiSky: '#cfcbee',
    hemiGround: '#b8a9b2',
    hemiIntensity: 1.3,
    sunElevation: 0.12,
    stars: 0.12,
    grade: '#fff4f0',
    water: '#d9d6e2',
  }),
  day: makePalette({
    skyTop: '#2c66cc',
    skyHorizon: '#cfe3f2',
    skyBottom: '#c6dbe9',
    fog: '#d5e4ee',
    sun: '#fffaf0',
    sunIntensity: 1.55,
    hemiSky: '#dcecff',
    hemiGround: '#cfc8bb',
    hemiIntensity: 1.15,
    sunElevation: 1.05,
    stars: 0,
    grade: '#ffffff',
    water: '#c4d8ea',
  }),
  golden: makePalette({
    skyTop: '#5a82c8',
    skyHorizon: '#f9cd9c',
    skyBottom: '#f0c7a4',
    fog: '#f0d1b0',
    sun: '#ffc078',
    sunIntensity: 1.55,
    hemiSky: '#ffe4c4',
    hemiGround: '#c4ab92',
    hemiIntensity: 1.1,
    sunElevation: 0.2,
    stars: 0,
    grade: '#fff2e0',
    water: '#e2cdb6',
  }),
  dusk: makePalette({
    skyTop: '#3d4c98',
    skyHorizon: '#f8a3a2',
    skyBottom: '#dc97ae',
    fog: '#e2a6b2',
    sun: '#ff9878',
    sunIntensity: 1.2,
    hemiSky: '#d8b8e6',
    hemiGround: '#a08a98',
    hemiIntensity: 1.35,
    sunElevation: 0.1,
    stars: 0.35,
    grade: '#fde9f0',
    water: '#c9a6c0',
  }),
  twilight: makePalette({
    skyTop: '#121c4e',
    skyHorizon: '#4c5898',
    skyBottom: '#38447f',
    fog: '#404b86',
    sun: '#b8c6ff',
    sunIntensity: 0.9,
    hemiSky: '#8892d4',
    hemiGround: '#3c4670',
    hemiIntensity: 1.2,
    sunElevation: 0.35, // read as the moon
    stars: 1,
    grade: '#e6eaff',
    water: '#2c3a76',
  }),
};

const SALT_SKY: SkyKey[] = DAY_SKY.map((k) => ({ ...k, p: P[k.name as keyof typeof P] }));

/** A salt flat flooded into a mirror of the sky, with cactus islands and flamingo lagoons. */
export const Salt: LevelDef = {
  id: 'salt',
  name: 'Salt Mirror',
  blurb: 'A salt flat that mirrors the sky',
  startPhase: 0.6, // the sun going down, the sky turning pink in the mirror
  dayScale: 1.1,
  music: SALT_MUSIC,
  backdrop: 'volcanoes',
  sky: SALT_SKY,
  // The sun goes down ahead of the spawn, off the home island's right shoulder.
  sunTurn: -2.55,
  // Live, for the debug panel: how clear the film over the salt is, and how strong the mirror.
  get waterClarity() {
    return Config.salt.clarity;
  },
  get mirror() {
    return Config.salt.mirror;
  },
  // Room to climb high over the mirror and see the islands' reflections from above.
  maxAltitude: 300,
  load: async () => {
    const { SaltWorld } = await import('../world/salt/SaltWorld');
    return (seed) => {
      const world = new SaltWorld(seed);
      return { world, spawn: { ...world.layout.spawn } };
    };
  },
};
