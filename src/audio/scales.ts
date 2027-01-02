/**
 * Pure music theory + timing helpers (no Web Audio), unit-tested.
 */

/** Pentatonic flavours as semitone offsets from the root. */
export const MODES = {
  majorPenta: [0, 2, 4, 7, 9],
  minorPenta: [0, 3, 5, 7, 10],
  // "Suspended" pentatonic (no third): open and floating, good for dawn and twilight.
  susPenta: [0, 2, 5, 7, 10],
  // Japanese pentatonics for the city. Yo (min-yo folk scale) has no semitones, so stacked
  // chords stay open; hirajoshi (koto tuning) has two, giving dusk its bittersweet colour.
  yo: [0, 2, 5, 7, 9],
  hirajoshi: [0, 2, 3, 7, 8],
  // The five Chinese modes are the rotations of one pentatonic: gong is majorPenta, shang is
  // susPenta, zhi is yo and yu is minorPenta. Jue, the odd one out, adds the minor sixth.
  jue: [0, 3, 5, 8, 10],
  // Minor third with a major sixth: the dorian colour of Nordic folk tunes, in five notes.
  dorianPenta: [0, 2, 3, 7, 9],
  // Maqam colours for the City of Gold, in five notes: hijaz's lower jins (the semitone and
  // the augmented second) and its fifth; nahawand's minor tetrachord and fifth.
  hijaz: [0, 1, 4, 5, 7],
  nahawand: [0, 2, 3, 5, 7],
  // Major pentatonic with the flat seventh for the major sixth: the mixolydian twang of a
  // desert guitar, bright but never sweet.
  dominantPenta: [0, 2, 4, 7, 10],
  // Major pentatonic with the raised fourth for the fifth: lydian's floating, unresolved
  // brightness, the sound of being above everything.
  lydianPenta: [0, 2, 4, 6, 9],
  // Five steps of the whole-tone scale: no fifth and no semitone, nothing pulls anywhere. The
  // strangeness of another world's sky, used sparingly (one time of day).
  wholeTone: [0, 2, 4, 6, 8],
  // Miyako-bushi, the "in" scale of the koto's autumn songs: two semitones, a fifth and no
  // third, bittersweet rather than sad (the falling leaf, mono no aware).
  inScale: [0, 1, 5, 7, 8],
  // Kurd's lower jins and its fifth: phrygian in five notes, a semitone above the root and a
  // minor third, dark and plain (no augmented second, unlike hijaz). The desert after dark.
  kurd: [0, 1, 3, 5, 7],
} as const;

export type ModeName = keyof typeof MODES;

export interface DayKey {
  root: number;
  mode: ModeName;
}

/** Key and mode per day-cycle keyframe (dawn, day, golden, dusk, twilight). Roots as MIDI. */
export const DAY_KEYS: DayKey[] = [
  { root: 62, mode: 'susPenta' }, // D, dawn
  { root: 64, mode: 'majorPenta' }, // E, day
  { root: 57, mode: 'majorPenta' }, // A, golden hour
  { root: 66, mode: 'minorPenta' }, // F#, dusk
  { root: 62, mode: 'minorPenta' }, // D, twilight
];

/** The city's keys: bright yo by day, hirajoshi once the neon comes on. */
export const CITY_KEYS: DayKey[] = [
  { root: 62, mode: 'yo' }, // D, dawn
  { root: 64, mode: 'yo' }, // E, day
  { root: 57, mode: 'yo' }, // A, golden hour
  { root: 64, mode: 'hirajoshi' }, // E, dusk
  { root: 61, mode: 'hirajoshi' }, // C#, twilight
];

/**
 * Jade River's keys walk the Chinese modes through the day, like a guqin player retuning:
 * shang at first light, gong by day, zhi in the golden hour, jue at dusk, yu at night.
 */
export const KARST_KEYS: DayKey[] = [
  { root: 62, mode: 'susPenta' }, // D shang, dawn
  { root: 60, mode: 'majorPenta' }, // C gong, day
  { root: 57, mode: 'yo' }, // A zhi, golden hour
  { root: 59, mode: 'jue' }, // B jue, dusk
  { root: 62, mode: 'minorPenta' }, // D yu, twilight
];

/**
 * Aurora Fjords' keys: a cold, open dorian under the aurora, opening out to major by day and
 * settling to minor as the light goes, like a hardanger fiddle in the next room.
 */
export const FJORD_KEYS: DayKey[] = [
  { root: 62, mode: 'susPenta' }, // D, dawn
  { root: 64, mode: 'majorPenta' }, // E, day
  { root: 57, mode: 'dorianPenta' }, // A, golden hour
  { root: 62, mode: 'minorPenta' }, // D, dusk
  { root: 59, mode: 'dorianPenta' }, // B, twilight (the aurora)
];

/**
 * City of Gold's keys: hijaz in the golden hour it opens on and after dark, the softer
 * nahawand at dawn and dusk, an open major pentatonic in the bright midday.
 */
export const JERUSALEM_KEYS: DayKey[] = [
  { root: 62, mode: 'nahawand' }, // D, dawn
  { root: 60, mode: 'majorPenta' }, // C, day
  { root: 64, mode: 'hijaz' }, // E, golden hour
  { root: 57, mode: 'nahawand' }, // A, dusk
  { root: 62, mode: 'hijaz' }, // D, twilight
];

/**
 * Red Canyons' keys: open and suspended at dawn, a wide major in the midday glare, the
 * mixolydian twang at sunset, minor at dusk and a bluesy minor under the desert stars.
 */
export const CANYON_KEYS: DayKey[] = [
  { root: 62, mode: 'susPenta' }, // D, dawn
  { root: 57, mode: 'majorPenta' }, // A, day
  { root: 64, mode: 'dominantPenta' }, // E, golden hour
  { root: 62, mode: 'minorPenta' }, // D, dusk
  { root: 59, mode: 'minorPenta' }, // B, twilight
];

/**
 * Sea of Clouds' keys: lydian's raised fourth at sunrise (weightless, wide-eyed), an open major
 * by day, suspended in the golden hour, dorian at dusk and a quiet minor under the stars.
 */
export const PEAKS_KEYS: DayKey[] = [
  { root: 64, mode: 'lydianPenta' }, // E, dawn
  { root: 62, mode: 'majorPenta' }, // D, day
  { root: 57, mode: 'susPenta' }, // A, golden hour
  { root: 61, mode: 'dorianPenta' }, // C#, dusk
  { root: 59, mode: 'minorPenta' }, // B, twilight
];

/**
 * Coral Atolls' keys: sunny and easy all day. Suspended at first light, a bright major through
 * the late morning, the mixolydian lilt of island guitar in the golden hour, major again (lower,
 * softer) at dusk and an open, unresolved night.
 */
export const ATOLL_KEYS: DayKey[] = [
  { root: 62, mode: 'susPenta' }, // D, dawn
  { root: 65, mode: 'majorPenta' }, // F, day
  { root: 60, mode: 'dominantPenta' }, // C, golden hour
  { root: 58, mode: 'majorPenta' }, // Bb, dusk
  { root: 57, mode: 'susPenta' }, // A, twilight
];

/**
 * Ringmoon Shallows' keys: low and wide for a vast place. Lydian in the afternoon it opens on
 * (wonder, the raised fourth never settling), whole-tone in the long double sunset, dorian as
 * the giant's rings catch the last light, suspended at dawn and a deep minor at night.
 */
export const RINGMOON_KEYS: DayKey[] = [
  { root: 57, mode: 'susPenta' }, // A, dawn
  { root: 55, mode: 'lydianPenta' }, // G, day
  { root: 58, mode: 'wholeTone' }, // Bb, golden hour (the two suns setting)
  { root: 53, mode: 'dorianPenta' }, // F, dusk
  { root: 56, mode: 'minorPenta' }, // Ab, twilight
];

/**
 * Eden's keys: a wedding's warmth. Bright major through the day and the golden hour (a lifted
 * F, then C), lydian's glow at dusk as the lanterns rise, and an open suspended twilight.
 */
export const EDEN_KEYS: DayKey[] = [
  { root: 62, mode: 'susPenta' }, // D, dawn
  { root: 65, mode: 'majorPenta' }, // F, day
  { root: 60, mode: 'majorPenta' }, // C, golden hour
  { root: 62, mode: 'lydianPenta' }, // D, dusk
  { root: 57, mode: 'susPenta' }, // A, twilight
];

/**
 * Maple Valley's keys: warm and close. Yo in the late afternoon it opens on (a folk tune's ease),
 * the "in" scale as the gold light lowers (the bittersweet of autumn), a soft minor at dusk when
 * the lanterns light, suspended at dawn and in the night.
 */
export const MAPLE_KEYS: DayKey[] = [
  { root: 62, mode: 'susPenta' }, // D, dawn
  { root: 60, mode: 'yo' }, // C, day
  { root: 57, mode: 'inScale' }, // A, golden hour
  { root: 59, mode: 'minorPenta' }, // B, dusk
  { root: 55, mode: 'susPenta' }, // G, twilight
];

/**
 * Salt Mirror: still and vast, the Andes' pentatonics. Suspended at dawn, a plain major by
 * day, the dorian colour of a quena tune in the golden hour, the minor pentatonic of the
 * huayno at dusk (the opening), and suspended again under the stars.
 */
export const SALT_KEYS: DayKey[] = [
  { root: 64, mode: 'susPenta' }, // E, dawn
  { root: 62, mode: 'majorPenta' }, // D, day
  { root: 57, mode: 'dorianPenta' }, // A, golden hour
  { root: 64, mode: 'minorPenta' }, // E, dusk
  { root: 59, mode: 'susPenta' }, // B, twilight
];

/**
 * The Dune Sea: the Sahel and the Sahara's pentatonics, sung over a drone. Suspended at first
 * light, the minor pentatonic of desert song by day, the dorian colour of the golden hour,
 * kurd's dark phrygian at dusk and hijaz under the stars, the caravans' lanterns lit.
 */
export const DUNES_KEYS: DayKey[] = [
  { root: 62, mode: 'susPenta' }, // D, dawn
  { root: 64, mode: 'minorPenta' }, // E, day
  { root: 57, mode: 'dorianPenta' }, // A, golden hour
  { root: 64, mode: 'kurd' }, // E, dusk
  { root: 62, mode: 'hijaz' }, // D, twilight
];

/**
 * The Storm Coast: the airs of the Atlantic edge (Ireland, the Faroes). A suspended pentatonic
 * at the grey first light, the dorian of the old airs by day, mixolydian's bright flat seventh
 * as the storm breaks into the golden hour, the major pentatonic of a lit harbour at dusk and
 * the minor under the stars and the lighthouses.
 */
export const COAST_KEYS: DayKey[] = [
  { root: 62, mode: 'susPenta' }, // D, dawn
  { root: 64, mode: 'dorianPenta' }, // E, day
  { root: 57, mode: 'dominantPenta' }, // A, golden hour
  { root: 62, mode: 'majorPenta' }, // D, dusk
  { root: 59, mode: 'minorPenta' }, // B, twilight
];

/**
 * Ivy City: wistful, not sad; the quiet of a place people left. Suspended at first light (the
 * morning it opens on), a plain major by day, dorian's bittersweet in the golden hour, the
 * minor pentatonic at dusk, and lydian's floating brightness under the fireflies.
 */
export const IVY_KEYS: DayKey[] = [
  { root: 65, mode: 'susPenta' }, // F, dawn
  { root: 60, mode: 'majorPenta' }, // C, day
  { root: 62, mode: 'dorianPenta' }, // D, golden hour
  { root: 57, mode: 'minorPenta' }, // A, dusk
  { root: 60, mode: 'lydianPenta' }, // C, twilight
];

/**
 * The Glacier Shelf: crystalline and still. Suspended at the pale dawn, lydian's floating
 * brightness under the clear polar day, the plain major pentatonic of the midnight sun it
 * opens on, dorian's cool bittersweet at the violet dusk, and suspended again, an octave of
 * open fourths, under the stars of the polar night.
 */
export const GLACIER_KEYS: DayKey[] = [
  { root: 64, mode: 'susPenta' }, // E, dawn
  { root: 62, mode: 'lydianPenta' }, // D, day
  { root: 66, mode: 'majorPenta' }, // F#, golden hour (the midnight sun)
  { root: 59, mode: 'dorianPenta' }, // B, dusk
  { root: 61, mode: 'susPenta' }, // C#, twilight
];

/**
 * Firefly Bayou: a warm swamp night, slow and a little bluesy. Suspended at the misty first
 * light, a plain major by day, mixolydian's flat seventh (a front-porch blues) in the golden
 * hour, dorian at dusk, and the minor pentatonic of a slow night blues under the moon it
 * opens on.
 */
export const BAYOU_KEYS: DayKey[] = [
  { root: 62, mode: 'susPenta' }, // D, dawn
  { root: 65, mode: 'majorPenta' }, // F, day
  { root: 60, mode: 'dominantPenta' }, // C, golden hour
  { root: 62, mode: 'dorianPenta' }, // D, dusk
  { root: 57, mode: 'minorPenta' }, // A, twilight
];

/**
 * Quiet Orbit: weightless, so nothing that pulls hard toward home. Lydian's raised fourth hangs
 * over sunrise and day, a plain major warms the evening, suspended over the dusk side, and
 * dorian among the stars.
 */
export const ORBIT_KEYS: DayKey[] = [
  { root: 60, mode: 'lydianPenta' }, // C, dawn
  { root: 67, mode: 'lydianPenta' }, // G, day
  { root: 63, mode: 'majorPenta' }, // Eb, golden hour
  { root: 58, mode: 'susPenta' }, // Bb, dusk
  { root: 60, mode: 'dorianPenta' }, // C, twilight
];

/**
 * Whalesong Deep: open and weightless in the light (lydian, then plain major at noon), warm in
 * the golden hour, minor as the blue closes in, and dorian, dark but never sad, among the
 * lights of the deep at night.
 */
export const DEEP_KEYS: DayKey[] = [
  { root: 65, mode: 'lydianPenta' }, // F, dawn
  { root: 62, mode: 'majorPenta' }, // D, day
  { root: 58, mode: 'lydianPenta' }, // Bb, golden hour
  { root: 59, mode: 'minorPenta' }, // B, dusk
  { root: 57, mode: 'dorianPenta' }, // A, twilight
];

/**
 * Unpainted Valley: a music box's keys, all of them bright, each a step more coloured than the
 * last: a plain open G at dawn, then warm major and lydian, and after dark the same notes made
 * tender (dorian), never sad.
 */
export const PAPER_KEYS: DayKey[] = [
  { root: 67, mode: 'susPenta' }, // G, dawn
  { root: 65, mode: 'majorPenta' }, // F, day
  { root: 62, mode: 'lydianPenta' }, // D, golden hour
  { root: 64, mode: 'dominantPenta' }, // E, dusk
  { root: 65, mode: 'dorianPenta' }, // F, twilight
];

/**
 * Patchwork Year: one tonic the whole year round, and only the mode turns with the seasons, so
 * steering changes the colour of the tune and never its home. These are not hours but times of
 * year: spring (lydian, all buds), summer (plain major), autumn (dorian, warm and going), winter
 * (minor), and the warm half of the year after dark.
 */
export const QUILT_KEYS: DayKey[] = [
  { root: 67, mode: 'lydianPenta' }, // G, spring
  { root: 67, mode: 'majorPenta' }, // G, summer
  { root: 67, mode: 'dorianPenta' }, // G, autumn
  { root: 67, mode: 'minorPenta' }, // G, winter
  { root: 67, mode: 'susPenta' }, // G, spring and summer nights
];

/**
 * Hollow Sky's keys. Its tunes are answered upside down, step for step within the scale, so these
 * are the open scales, where any two notes sound well together.
 */
export const HOLLOW_KEYS: DayKey[] = [
  { root: 65, mode: 'susPenta' }, // F, dawn
  { root: 60, mode: 'majorPenta' }, // C, day
  { root: 58, mode: 'majorPenta' }, // Bb, golden hour
  { root: 62, mode: 'dorianPenta' }, // D, dusk
  { root: 57, mode: 'susPenta' }, // A, twilight
];

/**
 * Worlds Ajar: one tonic in all four worlds, so that going through a ring turns the light of the
 * tune and never loses it: open major under the blue sky, lydian over the sea, dorian among the
 * mushrooms, a clear suspended scale in the snow, and the two bright worlds after dark.
 */
export const GATES_KEYS: DayKey[] = [
  { root: 64, mode: 'majorPenta' }, // E, the green world
  { root: 64, mode: 'lydianPenta' }, // E, the drowned one
  { root: 64, mode: 'dorianPenta' }, // E, the glowing one
  { root: 64, mode: 'susPenta' }, // E, the white one
  { root: 64, mode: 'minorPenta' }, // E, green and drowned nights
];

export const midiToFreq = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/** MIDI note for a scale degree (can be negative or beyond one octave). */
export function degreeToMidi(root: number, mode: ModeName, degree: number): number {
  const s = MODES[mode];
  const oct = Math.floor(degree / s.length);
  const idx = ((degree % s.length) + s.length) % s.length;
  return root + oct * 12 + s[idx];
}

/** A degree turned over about the middle of the octave on `root`: as far down as it was up. */
export function mirrored(degree: number, root: number): number {
  return 2 * root + 5 - degree;
}

/** Stack every other scale degree from `rootDegree` (pentatonic "triads" sound open, never sour). */
export function chordDegrees(rootDegree: number, voices: number, spread = 2): number[] {
  const out: number[] = [];
  for (let i = 0; i < voices; i++) out.push(rootDegree + i * spread);
  return out;
}

/**
 * Melodic phrase generator: a gentle random walk over scale degrees, mostly steps, the odd
 * leap, and every phrase of `length` notes comes home to the tonic so collecting a run of
 * wisps sounds like a complete musical sentence.
 */
export class PhraseGenerator {
  private degree = 2;
  private index = 0;

  constructor(
    private readonly rand: () => number,
    readonly length = 8,
    private readonly lo = 0,
    private readonly hi = 9,
  ) {}

  next(): number {
    const pos = this.index % this.length;
    this.index++;
    if (pos === this.length - 1) {
      // Cadence: resolve to the tonic (or its octave, whichever is nearer).
      this.degree = Math.abs(this.degree - 5) < Math.abs(this.degree) ? 5 : 0;
      return this.degree;
    }
    const r = this.rand();
    let step = r < 0.7 ? 1 : r < 0.92 ? 2 : 3;
    // Arch contour: rise in the first half, fall in the second.
    let dir = pos < this.length / 2 ? 1 : -1;
    if (this.rand() < 0.3) dir = -dir;
    if (this.degree + dir * step > this.hi || this.degree + dir * step < this.lo) dir = -dir;
    step = Math.min(step, Math.max(1, Math.abs((dir > 0 ? this.hi : this.lo) - this.degree)));
    this.degree += dir * step;
    return this.degree;
  }

  reset(): void {
    this.index = 0;
  }
}

/**
 * Lookahead step scheduler ("A Tale of Two Clocks"). The audio clock is sample-accurate but
 * JS timers are not, so a cheap timer wakes often and schedules every grid step that falls
 * inside the next `ahead` seconds at its exact audio time. Dropped frames or a slow timer
 * only shrink the safety margin; they never shift a note.
 */
export class StepScheduler {
  step = 0;
  nextTime: number;

  constructor(
    public stepDur: number,
    startTime: number,
  ) {
    this.nextTime = startTime;
  }

  /** Call often. Invokes `cb` for every step with time < now + ahead. */
  advance(now: number, ahead: number, cb: (step: number, time: number) => void): void {
    // If we fell far behind (tab was suspended), skip missed steps rather than burst them.
    if (this.nextTime < now - this.stepDur) {
      const missed = Math.ceil((now - this.nextTime) / this.stepDur);
      this.step += missed;
      this.nextTime += missed * this.stepDur;
    }
    while (this.nextTime < now + ahead) {
      cb(this.step, this.nextTime);
      this.step++;
      this.nextTime += this.stepDur;
    }
  }

  /**
   * Earliest grid time (on a `div`-subdivided grid) at or after `t + minLead` that is not
   * already taken (> `after`). Used to quantize wisp notes so rapid pickups form a rhythm.
   */
  quantize(t: number, div: number, minLead: number, after = -Infinity): number {
    const g = this.stepDur / div;
    const origin = this.nextTime - this.stepDur * 64; // any grid-aligned time in the past
    let q = origin + Math.ceil((t + minLead - origin) / g - 1e-9) * g;
    while (q <= after + 1e-6) q += g;
    return q;
  }
}
