import { ORBIT_MUSIC } from '../audio/styles';
import { Config } from '../core/Config';
import { DAY_SKY, makePalette, type SkyKey } from '../world/DayCycle';
import type { LevelDef } from './World';

/**
 * Quiet Orbit's light. There is no sky to colour: these set the sun, the light the Earth throws
 * back up from below (blue by day, faint at night) and the grade. The sun goes under the
 * Earth's edge, not under the level horizon, so its heights run below zero at dawn and dusk;
 * at night the light is the moon's. Same phases and names as the default day.
 */
const SPACE = { skyTop: '#05070f', skyHorizon: '#0a1024', skyBottom: '#0d1a38' };
const P = {
  dawn: makePalette({
    ...SPACE,
    fog: '#141a30',
    sun: '#ffb27a',
    sunIntensity: 1.5,
    hemiSky: '#8e94c8',
    hemiGround: '#7a86b8',
    hemiIntensity: 0.95,
    sunElevation: -0.34, // still behind the Earth's edge: it rises toward the end of the hold
    stars: 0.55,
    grade: '#fff3ea',
    water: '#20304e',
  }),
  day: makePalette({
    ...SPACE,
    fog: '#1b2a4a',
    sun: '#fff6e8',
    sunIntensity: 2.1,
    hemiSky: '#7f8cb8',
    hemiGround: '#9cc4f0',
    hemiIntensity: 0.95,
    sunElevation: 0.75,
    stars: 0,
    grade: '#ffffff',
    water: '#2c4a78',
  }),
  golden: makePalette({
    ...SPACE,
    fog: '#2a2438',
    sun: '#ffcf94',
    sunIntensity: 2,
    hemiSky: '#8a86b4',
    hemiGround: '#b0a8cc',
    hemiIntensity: 0.95,
    sunElevation: 0.2,
    stars: 0.1,
    grade: '#fff4e4',
    water: '#3c4a70',
  }),
  dusk: makePalette({
    ...SPACE,
    fog: '#221a34',
    sun: '#ff9466',
    sunIntensity: 1.5,
    hemiSky: '#8a80c0',
    hemiGround: '#8c78b0',
    hemiIntensity: 0.95,
    sunElevation: -0.2,
    stars: 0.55,
    grade: '#fdeaf0',
    water: '#2c2c54',
  }),
  twilight: makePalette({
    ...SPACE,
    fog: '#0c1228',
    sun: '#b4c6ff',
    sunIntensity: 0.95,
    hemiSky: '#6c78b8',
    hemiGround: '#4a8a94',
    hemiIntensity: 0.85,
    sunElevation: 0.35, // the moon
    stars: 1,
    grade: '#eaf0ff',
    water: '#101c3a',
  }),
};

const ORBIT_SKY: SkyKey[] = DAY_SKY.map((k) => ({ ...k, p: P[k.name as keyof typeof P] }));

/** High over the Earth: garden rings, small moons and a river of ice, above the northern lights. */
export const Orbit: LevelDef = {
  id: 'orbit',
  name: 'Quiet Orbit',
  blurb: 'Gardens adrift above Earth',
  startPhase: 0.075, // the sun about to come round the Earth's edge
  dawnPhase: 0.105, // just over it (at the keyframe itself it is still hidden)
  dayScale: 0.8,
  music: ORBIT_MUSIC,
  backdrop: 'none',
  space: true,
  shadowTint: 0.18,
  sky: ORBIT_SKY,
  // It rises straight ahead, behind the garden ring.
  sunTurn: -0.98,
  get maxAltitude() {
    return Config.orbit.ceiling;
  },
  load: async () => {
    const { OrbitWorld } = await import('../world/orbit/OrbitWorld');
    return (seed) => {
      const world = new OrbitWorld(seed);
      return { world, spawn: { ...world.layout.spawn } };
    };
  },
};
