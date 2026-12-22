import { GLACIER_MUSIC } from '../audio/styles';
import { DAY_SKY, makePalette, type SkyKey } from '../world/DayCycle';
import type { LevelDef } from './World';

/**
 * The Glacier Shelf's light: a polar summer, where the sun never climbs far nor quite sets. A
 * pale rose dawn; a clear deep-blue day with the sun still low; the midnight sun it opens on,
 * skimming the horizon in peach and gold, the snow lit warm and every shadow blue; a violet
 * dusk; and, as the season turns, a deep blue polar night under the stars. The snow throws
 * light back up into every shade (a bright cool ground light). Same phases and names as the
 * default day.
 */
const P = {
  dawn: makePalette({
    skyTop: '#8ea8d8',
    skyHorizon: '#f5d4c8',
    skyBottom: '#dccadb',
    fog: '#e6d6e0',
    sun: '#ffd4b2',
    sunIntensity: 1.3,
    hemiSky: '#d6defa',
    hemiGround: '#a2acc8',
    hemiIntensity: 1.35,
    sunElevation: 0.1,
    stars: 0.1,
    grade: '#fbf5f7',
    water: '#4d6c8e',
  }),
  day: makePalette({
    skyTop: '#3f78c8',
    skyHorizon: '#d2e5f3',
    skyBottom: '#bfd8ec',
    fog: '#d2e2ef',
    sun: '#fff4e4',
    sunIntensity: 1.45,
    hemiSky: '#e0eeff',
    hemiGround: '#a9b9cd',
    hemiIntensity: 1.15,
    sunElevation: 0.42,
    stars: 0,
    grade: '#ffffff',
    water: '#2c5a82',
  }),
  golden: makePalette({
    skyTop: '#7d8fcf',
    skyHorizon: '#ffd0a8',
    skyBottom: '#f2c4b4',
    fog: '#efd0c4',
    sun: '#ffc088',
    sunIntensity: 1.55,
    hemiSky: '#e6daf2',
    hemiGround: '#a69dbc',
    hemiIntensity: 1.15,
    sunElevation: 0.08,
    stars: 0,
    grade: '#fff3e8',
    water: '#556a92',
  }),
  dusk: makePalette({
    skyTop: '#4c4c94',
    skyHorizon: '#f0a2a8',
    skyBottom: '#b88cae',
    fog: '#c4a2ba',
    sun: '#ff9c8c',
    sunIntensity: 1.2,
    hemiSky: '#c8bcea',
    hemiGround: '#7c7a9c',
    hemiIntensity: 1.4,
    sunElevation: 0.06,
    stars: 0.45,
    grade: '#f8eaf3',
    water: '#454c7e',
  }),
  twilight: makePalette({
    skyTop: '#15224a',
    skyHorizon: '#4a5a8e',
    skyBottom: '#2b3965',
    fog: '#394a78',
    sun: '#b8c8ff',
    sunIntensity: 0.85,
    hemiSky: '#8ca2da',
    hemiGround: '#4c567c',
    hemiIntensity: 1.25,
    sunElevation: 0.4, // read as the moon
    stars: 1,
    grade: '#e4eaff',
    water: '#1b2b52',
  }),
};

const GLACIER_SKY: SkyKey[] = DAY_SKY.map((k) => ({ ...k, p: P[k.name as keyof typeof P] }));

/** A floating ice shelf at the bottom of the world: blue cliffs, arches, bergs and whales. */
export const Glacier: LevelDef = {
  id: 'glacier',
  name: 'Glacier Shelf',
  blurb: 'Blue ice under the midnight sun',
  startPhase: 0.5, // the midnight sun, skimming the horizon
  // The polar summer's light lingers.
  dayScale: 1.35,
  music: GLACIER_MUSIC,
  backdrop: 'ice',
  sky: GLACIER_SKY,
  // The low sun ahead and a little left of the opening run, behind the Blue Gate, so the
  // arch's ice glows with the light through it.
  sunTurn: -2.1,
  // Room to climb over the nunataks.
  maxAltitude: 320,
  load: async () => {
    const { GlacierWorld } = await import('../world/glacier/GlacierWorld');
    return (seed) => {
      const world = new GlacierWorld(seed);
      return { world, spawn: { ...world.layout.spawn } };
    };
  },
};
