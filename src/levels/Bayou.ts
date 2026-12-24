import { BAYOU_MUSIC } from '../audio/styles';
import { DAY_SKY, makePalette, type SkyKey } from '../world/DayCycle';
import type { LevelDef } from './World';

/**
 * Firefly Bayou's light: a warm, damp southern swamp. The night it opens on is not black but a
 * deep smoky teal, the haze over the water lit green-grey by a big low moon. First light comes
 * pale and misty, the day is humid and hazy, the golden hour amber through the moss, the dusk
 * violet and orange. Same phases and names as the default day.
 */
const P = {
  dawn: makePalette({
    skyTop: '#7f97b8',
    skyHorizon: '#efcfae',
    skyBottom: '#c9c0a8',
    fog: '#d4cbb2',
    sun: '#ffd0a0',
    sunIntensity: 1.2,
    hemiSky: '#cdd6d8',
    hemiGround: '#6f6a4c',
    hemiIntensity: 1.3,
    sunElevation: 0.12,
    stars: 0.12,
    grade: '#fff4e8',
    water: '#55604f',
  }),
  day: makePalette({
    skyTop: '#6a98c2',
    skyHorizon: '#dfe4cc',
    skyBottom: '#c6d0b4',
    fog: '#cbd5bb',
    sun: '#fff4dc',
    sunIntensity: 1.45,
    hemiSky: '#dcecdc',
    hemiGround: '#666842',
    hemiIntensity: 1.15,
    sunElevation: 1.0,
    stars: 0,
    grade: '#fbfff2',
    water: '#3f4b37',
  }),
  golden: makePalette({
    skyTop: '#6c84ad',
    skyHorizon: '#f5c27c',
    skyBottom: '#d6ae7c',
    fog: '#cfad80',
    sun: '#ffbd68',
    sunIntensity: 1.5,
    hemiSky: '#ffe0ae',
    hemiGround: '#6c5836',
    hemiIntensity: 1.1,
    sunElevation: 0.2,
    stars: 0,
    grade: '#fff0d8',
    water: '#3a3326',
  }),
  dusk: makePalette({
    skyTop: '#383d76',
    skyHorizon: '#ee8a64',
    skyBottom: '#a46a70',
    fog: '#a87676',
    sun: '#ff8a5a',
    sunIntensity: 1.2,
    hemiSky: '#b6a0d0',
    hemiGround: '#4a3e40',
    hemiIntensity: 1.35,
    sunElevation: 0.1,
    stars: 0.5,
    grade: '#fbe4e4',
    water: '#3c3346',
  }),
  twilight: makePalette({
    skyTop: '#0e1a2c',
    skyHorizon: '#30434f',
    skyBottom: '#2a3840',
    fog: '#28373e',
    sun: '#ffe0b4',
    sunIntensity: 0.85,
    hemiSky: '#6f88a0',
    hemiGround: '#2a3428',
    hemiIntensity: 1.2,
    sunElevation: 0.22, // read as the moon: big and low over the water ahead
    stars: 1,
    grade: '#e6efee',
    water: '#1c2a2b',
  }),
};

const BAYOU_SKY: SkyKey[] = DAY_SKY.map((k) => ({ ...k, p: P[k.name as keyof typeof P] }));

/** A moonlit swamp of black water, cypress and moss, fireflies, and lit cabins on stilts. */
export const Bayou: LevelDef = {
  id: 'bayou',
  name: 'Firefly Bayou',
  blurb: 'A moonlit bayou of fireflies and moss',
  startPhase: 0.84, // a warm night, the moon low over Moon Lake
  // The night lingers.
  dayScale: 1.3,
  music: BAYOU_MUSIC,
  backdrop: 'bayou',
  sky: BAYOU_SKY,
  // The moon rises ahead of the spawn, just left of the Old Cypress across Moon Lake.
  sunTurn: -3.62,
  maxAltitude: 260,
  load: async () => {
    const { BayouWorld } = await import('../world/bayou/BayouWorld');
    return (seed) => {
      const world = new BayouWorld(seed);
      return { world, spawn: { ...world.layout.spawn } };
    };
  },
};
