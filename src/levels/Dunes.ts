import { DUNES_MUSIC } from '../audio/styles';
import { DAY_SKY, makePalette, type SkyKey } from '../world/DayCycle';
import type { LevelDef } from './World';

/**
 * The Dune Sea's light: lilac and peach at first light; by day a bleached, dusty sky over sand
 * that throws warm light back up (a hot ground in the hemisphere light); a deep orange golden
 * hour with long shadows across the ridges (the opening); rose and violet at dusk; and a night
 * of indigo, moonlit sand and more stars than anywhere, the Milky Way across it. Same phases
 * and names as the default day.
 */
const P = {
  dawn: makePalette({
    skyTop: '#7f95cf',
    skyHorizon: '#f4c2a2',
    skyBottom: '#e6b39c',
    fog: '#ecc2a4',
    sun: '#ffc796',
    sunIntensity: 1.3,
    hemiSky: '#c8c0e6',
    hemiGround: '#b08268',
    hemiIntensity: 1.25,
    sunElevation: 0.12,
    stars: 0.15,
    grade: '#fff1ea',
    water: '#7fa0a6',
  }),
  day: makePalette({
    skyTop: '#3f7fcf',
    skyHorizon: '#eadcc8',
    skyBottom: '#e2cfb6',
    fog: '#e9d6bb',
    sun: '#fff6e6',
    sunIntensity: 1.6,
    hemiSky: '#d6e6fb',
    hemiGround: '#d9a777',
    hemiIntensity: 1.1,
    sunElevation: 1.1,
    stars: 0,
    grade: '#fffaf2',
    water: '#5f9aa8',
  }),
  golden: makePalette({
    skyTop: '#5d7fc0',
    skyHorizon: '#ffc27f',
    skyBottom: '#f2b27d',
    fog: '#f3c28f',
    sun: '#ffb35e',
    sunIntensity: 1.7,
    hemiSky: '#ffd9b0',
    hemiGround: '#c9875a',
    hemiIntensity: 1.05,
    sunElevation: 0.16,
    stars: 0,
    grade: '#fff0dc',
    water: '#8aa7a0',
  }),
  dusk: makePalette({
    skyTop: '#34407f',
    skyHorizon: '#f59a7c',
    skyBottom: '#d88a8c',
    fog: '#d8947f',
    sun: '#ff8a5e',
    sunIntensity: 1.15,
    hemiSky: '#c7a6d8',
    hemiGround: '#97685a',
    hemiIntensity: 1.3,
    sunElevation: 0.08,
    stars: 0.4,
    grade: '#fde6e2',
    water: '#5e6c8a',
  }),
  twilight: makePalette({
    skyTop: '#070b26',
    skyHorizon: '#2a3266',
    skyBottom: '#1f2650',
    fog: '#262d5c',
    sun: '#b4c2ff',
    sunIntensity: 0.95,
    hemiSky: '#8590d6',
    hemiGround: '#4c4a70',
    hemiIntensity: 1.3,
    sunElevation: 0.42, // read as the moon
    stars: 1,
    // Moonlit sand goes silver, not brown: a cool grade over the orange.
    grade: '#d8e0ff',
    water: '#1c2550',
  }),
};

const DUNES_SKY: SkyKey[] = DAY_SKY.map((k) => ({ ...k, p: P[k.name as keyof typeof P] }));

/** An endless sand sea of great dunes, with oases, buried cities and caravans. */
export const Dunes: LevelDef = {
  id: 'dunes',
  name: 'Dune Sea',
  blurb: 'Waves of sand under a sky of stars',
  startPhase: 0.55, // the last of the golden hour: long shadows across the ridges
  dayScale: 1,
  music: DUNES_MUSIC,
  backdrop: 'dunes',
  sky: DUNES_SKY,
  // The sun goes down on the right, lighting the ridges from the side: one flank of each in
  // gold, the other in shade, the crest a sharp line between them.
  sunTurn: -4.02,
  // Room to climb over the star dunes and see the ridges run to the horizon.
  maxAltitude: 320,
  load: async () => {
    const { DuneWorld } = await import('../world/dunes/DuneWorld');
    return (seed) => {
      const world = new DuneWorld(seed);
      return { world, spawn: { ...world.layout.spawn } };
    };
  },
};
