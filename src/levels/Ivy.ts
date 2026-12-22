import { IVY_MUSIC } from '../audio/styles';
import { DAY_SKY, makePalette, type SkyKey } from '../world/DayCycle';
import type { LevelDef } from './World';

/**
 * Ivy City's light: a morning after rain, washed and soft, pale gold low through the towers
 * with a green bounce off all that leaf (a mossy ground in the hemisphere light); a clear blue
 * day; a honeyed golden hour on the ivy; a mauve dusk; and a deep teal night where the
 * fireflies are the only lights left in the city. Same phases and names as the default day.
 */
const P = {
  dawn: makePalette({
    skyTop: '#87a3cf',
    skyHorizon: '#f2dcb8',
    skyBottom: '#d9d2b4',
    fog: '#dcdcc2',
    sun: '#ffdcaa',
    sunIntensity: 1.35,
    hemiSky: '#cfe0e8',
    hemiGround: '#7f9268',
    hemiIntensity: 1.3,
    sunElevation: 0.14,
    stars: 0.1,
    grade: '#fbf8ec',
    water: '#8ea89a',
  }),
  day: makePalette({
    skyTop: '#5f97d6',
    skyHorizon: '#d4e6e6',
    skyBottom: '#c2d8cf',
    fog: '#c9dcd4',
    sun: '#fff6e2',
    sunIntensity: 1.5,
    hemiSky: '#d8ecf6',
    hemiGround: '#7d9660',
    hemiIntensity: 1.1,
    sunElevation: 0.95,
    stars: 0,
    grade: '#ffffff',
    water: '#7fa69a',
  }),
  golden: makePalette({
    skyTop: '#7a96c8',
    skyHorizon: '#f6cf98',
    skyBottom: '#e6c493',
    fog: '#e9cc9e',
    sun: '#ffc678',
    sunIntensity: 1.6,
    hemiSky: '#fbe4bf',
    hemiGround: '#7f7f52',
    hemiIntensity: 1.0,
    sunElevation: 0.22,
    stars: 0,
    grade: '#fff3de',
    water: '#a8a07a',
  }),
  dusk: makePalette({
    skyTop: '#4b4f8c',
    skyHorizon: '#eaa294',
    skyBottom: '#b28c9c',
    fog: '#c09aa0',
    sun: '#ff9b7e',
    sunIntensity: 1.25,
    hemiSky: '#c8b2dc',
    hemiGround: '#5f6656',
    hemiIntensity: 1.4,
    sunElevation: 0.13,
    stars: 0.5,
    grade: '#fae8ee',
    water: '#7a7a96',
  }),
  twilight: makePalette({
    skyTop: '#182c4a',
    skyHorizon: '#4f6f80',
    skyBottom: '#3a5560',
    fog: '#41606a',
    sun: '#b4cfe6',
    sunIntensity: 0.85,
    hemiSky: '#86a8c4',
    hemiGround: '#34483e',
    hemiIntensity: 1.15,
    sunElevation: 0.35, // read as the moon
    stars: 1,
    grade: '#e2f0ee',
    water: '#2f4e5a',
  }),
};

const IVY_SKY: SkyKey[] = DAY_SKY.map((k) => ({ ...k, p: P[k.name as keyof typeof P] }));

/** A city long empty, taken back by the forest: ivy towers, flooded avenues, an old wheel. */
export const Ivy: LevelDef = {
  id: 'ivy',
  name: 'Ivy City',
  blurb: 'A quiet city the forest took back',
  startPhase: 0.12, // a morning after rain, mist still in the streets
  dayScale: 1.1,
  music: IVY_MUSIC,
  backdrop: 'skyline',
  sky: IVY_SKY,
  // The low morning sun ahead and a little left, through the towers down the opening canal.
  sunTurn: -0.45,
  // Room to climb over the towers and the Crown Tower's tree.
  maxAltitude: 320,
  load: async () => {
    const { IvyWorld } = await import('../world/ivy/IvyWorld');
    return (seed) => {
      const world = new IvyWorld(seed);
      return { world, spawn: { ...world.layout.spawn } };
    };
  },
};
