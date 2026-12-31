import { PAPER_MUSIC } from '../audio/styles';
import { DAY_SKY, makePalette, type SkyKey } from '../world/DayCycle';
import type { LevelDef } from './World';

/**
 * Unpainted Valley's light: the light on a sheet of paper, never on a landscape. Soft and warm
 * from one side, with a cool fill in the folds, so white folds read as white; pale skies that
 * leave the colour to the paint; after dark an indigo sheet with paper stars let down on
 * threads. Same phases and names as the default day.
 */
const P = {
  dawn: makePalette({
    skyTop: '#b3bfdc',
    skyHorizon: '#f1dcd0',
    skyBottom: '#e6d3cc',
    fog: '#e6d7d1',
    sun: '#ffd8b8',
    sunIntensity: 2.4,
    hemiSky: '#dcdff6',
    hemiGround: '#d3bfc0',
    hemiIntensity: 2.5,
    sunElevation: 0.3,
    stars: 0.1,
    grade: '#fffaf6',
    water: '#d9dbe6',
  }),
  day: makePalette({
    skyTop: '#a4c1dd',
    skyHorizon: '#ece9e0',
    skyBottom: '#e2e0d8',
    fog: '#dfe0dc',
    sun: '#fff2dc',
    sunIntensity: 2.55,
    hemiSky: '#dfe9f7',
    hemiGround: '#d8cdbf',
    hemiIntensity: 1.8,
    sunElevation: 0.56,
    stars: 0,
    grade: '#ffffff',
    water: '#d3dfe6',
  }),
  golden: makePalette({
    skyTop: '#b9bcd0',
    skyHorizon: '#f5d9b0',
    skyBottom: '#ecd9c0',
    fog: '#ecd9c0',
    sun: '#ffdcb2',
    sunIntensity: 2.5,
    hemiSky: '#f1e8e4',
    hemiGround: '#cbb4a8',
    hemiIntensity: 2.15,
    sunElevation: 0.3,
    stars: 0,
    grade: '#fff8ee',
    water: '#e3d5c6',
  }),
  dusk: makePalette({
    skyTop: '#7477a8',
    skyHorizon: '#eeb4ad',
    skyBottom: '#c79db0',
    fog: '#cfa8b4',
    sun: '#ffc6b4',
    sunIntensity: 1.9,
    hemiSky: '#d6cdea',
    hemiGround: '#a792a8',
    hemiIntensity: 2.4,
    sunElevation: 0.24,
    stars: 0.5,
    grade: '#fff0f3',
    water: '#b9a9c4',
  }),
  twilight: makePalette({
    skyTop: '#1c2350',
    skyHorizon: '#4f5688',
    skyBottom: '#3c4272',
    fog: '#414878',
    sun: '#cdd6ff',
    sunIntensity: 0.95,
    hemiSky: '#8b94cf',
    hemiGround: '#454a74',
    hemiIntensity: 1.05,
    sunElevation: 0.5, // read as the moon
    stars: 1,
    grade: '#eceeff',
    water: '#56609a',
  }),
};

const PAPER_SKY: SkyKey[] = DAY_SKY.map((k) => ({ ...k, p: P[k.name as keyof typeof P] }));

/** A country folded from white paper that takes on colour wherever the bird flies. */
export const Paper: LevelDef = {
  id: 'paper',
  name: 'Unpainted Valley',
  blurb: 'A paper world, waiting for colour',
  startPhase: 0.24, // a plain clear day: white paper wants plain light
  dayScale: 1.15,
  music: PAPER_MUSIC,
  // The paper paints its own sky, water and clouds (world/paper).
  backdrop: 'none',
  space: true,
  pale: true,
  sky: PAPER_SKY,
  // The light falls from ahead and to the right, so every fold in the first view has a shaded side.
  sunTurn: -0.9,
  shadowTint: 0.6,
  wispColor: '#ffb43c',
  maxAltitude: 250,
  load: async () => {
    const { PaperWorld } = await import('../world/paper/PaperWorld');
    return (seed) => {
      const world = new PaperWorld(seed);
      return { world, spawn: { ...world.layout.spawn } };
    };
  },
};
