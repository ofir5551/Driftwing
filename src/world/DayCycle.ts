import * as THREE from 'three';
import { smoothstep } from '../core/math';

/**
 * Palette-driven time of day. A phase in [0, 1) walks through keyframes
 * dawn -> day -> golden hour -> dusk -> twilight -> (wraps to) dawn, and every visual system
 * (sky, fog, lights, post grade, water, wisp glow) reads the blended palette.
 */
export interface Palette {
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  skyBottom: THREE.Color;
  fog: THREE.Color;
  sun: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  sunElevation: number; // radians above horizon
  stars: number; // 0..1
  grade: THREE.Color; // multiplicative colour grade in the post pass
  water: THREE.Color;
}

/** One keyframe of a level's day: its phase, name and palette. */
export interface SkyKey {
  t: number;
  name: string;
  p: Palette;
}

/** A palette from sRGB hex colours. */
export const makePalette = (o: {
  skyTop: string;
  skyHorizon: string;
  skyBottom: string;
  fog: string;
  sun: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunElevation: number;
  stars: number;
  grade: string;
  water: string;
}): Palette => ({
  ...o,
  skyTop: new THREE.Color(o.skyTop),
  skyHorizon: new THREE.Color(o.skyHorizon),
  skyBottom: new THREE.Color(o.skyBottom),
  fog: new THREE.Color(o.fog),
  sun: new THREE.Color(o.sun),
  hemiSky: new THREE.Color(o.hemiSky),
  hemiGround: new THREE.Color(o.hemiGround),
  grade: new THREE.Color(o.grade),
  water: new THREE.Color(o.water),
});

/** The default day (Highlands, Neon Bay). Other levels may paint their own on the same phases. */
export const DAY_SKY: SkyKey[] = [
  {
    t: 0,
    name: 'dawn',
    p: makePalette({
      skyTop: '#8fa6d6',
      skyHorizon: '#f6c6b4',
      skyBottom: '#d9b3c0',
      fog: '#ecc4bc',
      sun: '#ffc9a0',
      sunIntensity: 1.3,
      hemiSky: '#c9c4ec',
      hemiGround: '#8a6f84',
      hemiIntensity: 1.3,
      sunElevation: 0.12,
      stars: 0.15,
      grade: '#fff0ee',
      water: '#9db5d6',
    }),
  },
  {
    t: 0.22,
    name: 'day',
    p: makePalette({
      skyTop: '#6fa3dc',
      skyHorizon: '#cfe5ee',
      skyBottom: '#bcd6dc',
      fog: '#c4dbe6',
      sun: '#fff3dc',
      sunIntensity: 1.45,
      hemiSky: '#d4ecff',
      hemiGround: '#7f8f6a',
      hemiIntensity: 1.05,
      sunElevation: 0.95,
      stars: 0,
      grade: '#ffffff',
      water: '#7fb4cf',
    }),
  },
  {
    t: 0.48,
    name: 'golden',
    p: makePalette({
      skyTop: '#7f98cf',
      skyHorizon: '#f9cc9c',
      skyBottom: '#f0c08f',
      fog: '#efc39c',
      sun: '#ffc070',
      sunIntensity: 1.6,
      hemiSky: '#ffe2bc',
      hemiGround: '#8a6a55',
      hemiIntensity: 1.0,
      sunElevation: 0.22,
      stars: 0,
      grade: '#fff2de',
      water: '#c9a98f',
    }),
  },
  {
    t: 0.68,
    name: 'dusk',
    p: makePalette({
      skyTop: '#4e4f8f',
      skyHorizon: '#f29a8c',
      skyBottom: '#b4789a',
      fog: '#c98f9a',
      sun: '#ff9277',
      sunIntensity: 1.3,
      hemiSky: '#c4aee0',
      hemiGround: '#6e5670',
      hemiIntensity: 1.45,
      sunElevation: 0.14,
      stars: 0.55,
      grade: '#fbe6f0',
      water: '#8a7aa8',
    }),
  },
  {
    t: 0.84,
    name: 'twilight',
    p: makePalette({
      skyTop: '#2b3266',
      skyHorizon: '#8a74ae',
      skyBottom: '#5e5684',
      fog: '#6f6496',
      sun: '#b7a6ff',
      sunIntensity: 0.9,
      hemiSky: '#8f8fd0',
      hemiGround: '#3d3a58',
      hemiIntensity: 1.15,
      sunElevation: 0.35, // read as the moon: a soft cool light from above
      stars: 1,
      grade: '#e8e6ff',
      water: '#4d5a8f',
    }),
  },
];

/** Title-screen choices: 'auto' lets the level's own cycle run, the rest hold one look. */
export type TimeOfDay = 'auto' | 'dawn' | 'day' | 'golden' | 'dusk' | 'twilight';

export const TIME_OF_DAY_LIST: { id: TimeOfDay; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'dawn', label: 'Dawn' },
  { id: 'day', label: 'Day' },
  { id: 'golden', label: 'Golden' },
  { id: 'dusk', label: 'Dusk' },
  { id: 'twilight', label: 'Night' },
];

export const isTimeOfDay = (v: unknown): v is TimeOfDay => TIME_OF_DAY_LIST.some((t) => t.id === v);

/** Phase of the keyframe named `id`, so a preset lands exactly on that look. */
export function presetPhase(id: Exclude<TimeOfDay, 'auto'>): number {
  return DAY_SKY.find((k) => k.name === id)!.t;
}

/**
 * The palette of a day's keyframes at `phase` (0..1), written to `P`; returns the index of the
 * keyframe it is nearest to. A level with more skies than one (Worlds Ajar) asks for each.
 */
export function paletteAt(KEYS: readonly SkyKey[], phase: number, P: Palette): number {
  let i = KEYS.length - 1;
  for (let k = 0; k < KEYS.length; k++) if (KEYS[k].t <= phase) i = k;
  const a = KEYS[i];
  const b = KEYS[(i + 1) % KEYS.length];
  const span = (b.t > a.t ? b.t : b.t + 1) - a.t;
  // Hold each look for the first part of its span, then ease into the next: the day feels
  // like distinct moods rather than a constant slide.
  const f = smoothstep(0.35, 1, (phase - a.t) / span);
  blendPalettes(a.p, b.p, f, P);
  return f < 0.5 ? i : (i + 1) % KEYS.length;
}

/** `P` becomes the palette `f` of the way from A to B (`P` may be either of them). */
export function blendPalettes(A: Palette, B: Palette, f: number, P: Palette): void {
  P.skyTop.lerpColors(A.skyTop, B.skyTop, f);
  P.skyHorizon.lerpColors(A.skyHorizon, B.skyHorizon, f);
  P.skyBottom.lerpColors(A.skyBottom, B.skyBottom, f);
  P.fog.lerpColors(A.fog, B.fog, f);
  P.sun.lerpColors(A.sun, B.sun, f);
  P.hemiSky.lerpColors(A.hemiSky, B.hemiSky, f);
  P.hemiGround.lerpColors(A.hemiGround, B.hemiGround, f);
  P.grade.lerpColors(A.grade, B.grade, f);
  P.water.lerpColors(A.water, B.water, f);
  P.sunIntensity = A.sunIntensity + (B.sunIntensity - A.sunIntensity) * f;
  P.hemiIntensity = A.hemiIntensity + (B.hemiIntensity - A.hemiIntensity) * f;
  P.sunElevation = A.sunElevation + (B.sunElevation - A.sunElevation) * f;
  P.stars = A.stars + (B.stars - A.stars) * f;
}

/** An empty palette, for blending into. */
export const blankPalette = (): Palette =>
  makePalette({
    skyTop: '#000',
    skyHorizon: '#000',
    skyBottom: '#000',
    fog: '#000',
    sun: '#000',
    sunIntensity: 0,
    hemiSky: '#000',
    hemiGround: '#000',
    hemiIntensity: 0,
    sunElevation: 0,
    stars: 0,
    grade: '#000',
    water: '#000',
  });

export class DayCycle {
  readonly palette: Palette = blankPalette();
  /** Unit vector toward the sun (or moon at night). */
  readonly sunDir = new THREE.Vector3();
  phase: number;
  /** Index of the current keyframe; Music uses it to drift key/mode. */
  keyIndex = 0;
  /** Hold the current phase (a fixed time of day was picked). */
  frozen = false;
  /** Radians added to the sun's path round the sky (a level picks where its light comes from). */
  private turn = 0;
  private keys = DAY_SKY;

  constructor(phase = 0.08) {
    this.phase = phase;
    this.apply();
  }

  get name(): string {
    return this.keys[this.keyIndex].name;
  }

  /** Swap the level's palettes (same phases and names as DAY_SKY) and sun path; applies at once. */
  setKeys(keys: SkyKey[], sunTurn = 0): void {
    this.keys = keys;
    this.turn = sunTurn;
    this.apply();
  }

  update(dt: number, dayLength: number): void {
    if (this.frozen) return;
    this.phase = (this.phase + dt / dayLength) % 1;
    this.apply();
  }

  setPhase(p: number): void {
    this.phase = ((p % 1) + 1) % 1;
    this.apply();
  }

  private apply(): void {
    this.keyIndex = paletteAt(this.keys, this.phase, this.palette);
    // The sun swings across the sky over the cycle; azimuth chosen so golden hour is backlit-ish.
    const az = 0.6 + this.phase * Math.PI * 1.2 + this.turn;
    const el = this.palette.sunElevation;
    this.sunDir
      .set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az))
      .normalize();
  }
}
