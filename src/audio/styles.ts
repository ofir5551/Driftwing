import {
  ATOLL_KEYS,
  BAYOU_KEYS,
  CANYON_KEYS,
  CITY_KEYS,
  COAST_KEYS,
  DAY_KEYS,
  DEEP_KEYS,
  DUNES_KEYS,
  IVY_KEYS,
  EDEN_KEYS,
  type DayKey,
  FJORD_KEYS,
  GLACIER_KEYS,
  GATES_KEYS,
  HOLLOW_KEYS,
  JERUSALEM_KEYS,
  KARST_KEYS,
  MAPLE_KEYS,
  PAPER_KEYS,
  ORBIT_KEYS,
  PEAKS_KEYS,
  QUILT_KEYS,
  RINGMOON_KEYS,
  SALT_KEYS,
} from './scales';

/** Instrument for ambient notes, wisp notes and the lantern flourish. */
export type Voice =
  | 'bell'
  | 'koto'
  | 'guqin'
  | 'glass'
  | 'oud'
  | 'guitar'
  | 'flute'
  | 'marimba'
  | 'horn'
  | 'harp'
  | 'panpipe'
  | 'imzad'
  | 'whistle'
  | 'piano'
  | 'crystal'
  | 'clarinet'
  | 'rhodes'
  | 'tongue'
  | 'musicbox'
  | 'dulcimer'
  | 'kalimba';

/**
 * A level's musical identity. The generative engine is shared; this is what it plays and how,
 * so a level sounds like its place, not the same piece in another key. Pure data.
 */
export interface MusicStyle {
  /** Key and mode per day keyframe (dawn, day, golden, dusk, twilight). */
  keys: DayKey[];
  bpm: number;
  /** Chord roots in scale degrees, two bars each. */
  progression: number[];
  voice: Voice;
  /** Another instrument for each of the keys, where what turns the key is another world. */
  voices?: readonly Voice[];
  /** Multiplier on how often ambient notes sound. */
  density: number;
  /** Chance an ambient note is ornamented with a falling grace note from a step above. */
  grace: number;
  pad: {
    wave: 'sine' | 'triangle' | 'sawtooth';
    detune: number; // cents either side
    attack: number; // s
    release: number; // s
    level: number;
  };
  /** Level of an open fifth over the drone root (a hardanger-style drone); 0 = bare root. */
  droneFifth: number;
  /** Multiplier on the reverb send. */
  reverb: number;
  /** Arpeggio faded in with flow: degrees over the chord root, notes per eighth, octave offset. */
  arp: { pattern: number[]; perStep: 1 | 2; octave: number } | null;
  /** Level of the soft beat; 0 = none. */
  pulse: number;
  /** The keys follow the time of year, which may turn in mid-chord: the mode goes with it. */
  seasons?: boolean;
  /**
   * A mirror canon: every note is answered this many eighths later from the other side, turned
   * over (as far down as it went up, and up as it went down).
   */
  mirror?: number;
  /** The beat's pattern: a swung lo-fi kit (default), maqsum on a frame drum, an island lilt
   *  of shaker and log drum, the tende's 3+3+2 camel gait with hand claps, or a bodhrán's
   *  rolling jig strokes. */
  beat?: 'lofi' | 'maqsum' | 'island' | 'tende' | 'bodhran';
}

/** Highlands: the original pastoral score, airy saw pads and FM bells. */
export const HIGHLANDS_MUSIC: MusicStyle = {
  keys: DAY_KEYS,
  bpm: 70,
  progression: [0, 3, 1, 4, 0, 2, 3, 4],
  voice: 'bell',
  density: 1,
  grace: 0,
  pad: { wave: 'sawtooth', detune: 8, attack: 2.2, release: 3.5, level: 0.045 },
  droneFifth: 0,
  reverb: 1,
  arp: { pattern: [0, 2, 4, 6, 4, 2, 5, 3], perStep: 2, octave: 0 },
  pulse: 0,
};

/** City: night-neon lo-fi. Koto plucks over a mellow keys pad, a soft swung beat, a drier room. */
export const CITY_MUSIC: MusicStyle = {
  keys: CITY_KEYS,
  bpm: 78,
  progression: [0, 2, 3, 1, 0, 2, 4, 3],
  voice: 'koto',
  density: 0.9,
  grace: 0.08,
  pad: { wave: 'triangle', detune: 4, attack: 0.6, release: 2.5, level: 0.05 },
  droneFifth: 0,
  reverb: 0.6,
  arp: { pattern: [0, 2, 4, 2, 5, 4, 2, 1], perStep: 2, octave: 0 },
  pulse: 1,
};

/** Jade River: ink-wash stillness. A sparse guqin sliding into its notes, deep mist reverb. */
export const KARST_MUSIC: MusicStyle = {
  keys: KARST_KEYS,
  bpm: 56,
  progression: [0, 3, 0, 4, 1, 3, 0, 4],
  voice: 'guqin',
  density: 0.6,
  grace: 0.3,
  pad: { wave: 'sine', detune: 5, attack: 3.5, release: 5, level: 0.06 },
  droneFifth: 0.5,
  reverb: 1.35,
  arp: null,
  pulse: 0,
};

/** Aurora Fjords: cold and vast. Glassy bells, an open-fifth drone, a slow music-box arpeggio. */
export const FJORD_MUSIC: MusicStyle = {
  keys: FJORD_KEYS,
  bpm: 62,
  progression: [0, 4, 3, 0, 2, 4, 3, 1],
  voice: 'glass',
  density: 0.65,
  grace: 0,
  pad: { wave: 'triangle', detune: 10, attack: 3, release: 5, level: 0.055 },
  droneFifth: 0.8,
  reverb: 1.5,
  arp: { pattern: [0, 2, 4, 7, 4, 2], perStep: 1, octave: 12 },
  pulse: 0,
};

/**
 * City of Gold: warm stone and old songs. A plucked oud with ornaments over a soft sine pad
 * and an open-fifth drone, qanun-like ripples with flow, and maqsum on a frame drum.
 */
export const JERUSALEM_MUSIC: MusicStyle = {
  keys: JERUSALEM_KEYS,
  bpm: 66,
  progression: [0, 1, 0, 3, 0, 1, 3, 0],
  voice: 'oud',
  density: 0.8,
  grace: 0.25,
  pad: { wave: 'sine', detune: 7, attack: 2.6, release: 4.5, level: 0.05 },
  droneFifth: 0.6,
  reverb: 1.15,
  arp: { pattern: [0, 1, 2, 1, 0, 2, 3, 2], perStep: 2, octave: 12 },
  pulse: 0.7,
  beat: 'maqsum',
};

/**
 * Red Canyons: wide open and on the move. A twangy desert guitar (with a shimmer of vibrato on
 * long notes) over open fifths, a galloping arpeggio with flow, a long canyon echo, and the
 * quickest tempo of any level.
 */
export const CANYON_MUSIC: MusicStyle = {
  keys: CANYON_KEYS,
  bpm: 84,
  progression: [0, 3, 4, 0, 0, 3, 1, 4],
  voice: 'guitar',
  density: 0.75,
  grace: 0.12,
  pad: { wave: 'triangle', detune: 6, attack: 2, release: 4, level: 0.042 },
  droneFifth: 0.75,
  reverb: 1.3,
  arp: { pattern: [0, 4, 2, 4, 0, 4, 2, 4], perStep: 2, octave: 0 },
  pulse: 0,
};

/**
 * Sea of Clouds: weightless and high. A breathy bamboo flute that bends up into its notes and
 * blooms a slow vibrato, over a wide, high sine pad and an open-fifth drone, a slow glinting
 * arpeggio an octave up with flow, and the largest room of any level, as if the sound carried
 * across the cloud sea and came back off the far peaks.
 */
export const PEAKS_MUSIC: MusicStyle = {
  keys: PEAKS_KEYS,
  bpm: 60,
  progression: [0, 3, 1, 4, 0, 2, 3, 0],
  voice: 'flute',
  density: 0.55,
  grace: 0.22,
  pad: { wave: 'sine', detune: 9, attack: 4, release: 6, level: 0.06 },
  droneFifth: 0.7,
  reverb: 1.6,
  arp: { pattern: [0, 4, 2, 7, 4, 2], perStep: 1, octave: 12 },
  pulse: 0,
};

/**
 * Coral Atolls: sunny and playful. A wooden marimba (rolled on its long notes) bouncing over a
 * light triangle pad, a skipping arpeggio an octave up with flow, an easy island lilt of shaker
 * and log drum, the quickest tempo of any level and an open-air room, short and bright.
 */
export const ATOLL_MUSIC: MusicStyle = {
  keys: ATOLL_KEYS,
  bpm: 88,
  progression: [0, 3, 4, 0, 1, 3, 4, 0],
  voice: 'marimba',
  density: 0.85,
  grace: 0.1,
  pad: { wave: 'triangle', detune: 5, attack: 1.6, release: 3, level: 0.038 },
  droneFifth: 0.3,
  reverb: 0.75,
  arp: { pattern: [0, 2, 4, 2, 5, 4, 2, 4], perStep: 2, octave: 12 },
  pulse: 0.6,
  beat: 'island',
};

/**
 * Ringmoon Shallows: vast and slow. A soft distant horn (two detuned saws through a filter that
 * swells open as the note speaks) over a deep, wide sawtooth pad and an open-fifth drone, the
 * slowest tempo of any level, an arpeggio an octave up with flow, and the biggest room.
 */
export const RINGMOON_MUSIC: MusicStyle = {
  keys: RINGMOON_KEYS,
  bpm: 50,
  progression: [0, 4, 1, 3, 0, 2, 4, 3],
  voice: 'horn',
  density: 0.55,
  grace: 0.06,
  pad: { wave: 'sawtooth', detune: 11, attack: 4.5, release: 6, level: 0.05 },
  droneFifth: 0.6,
  reverb: 1.55,
  arp: { pattern: [0, 2, 4, 6, 4, 2], perStep: 1, octave: 12 },
  pulse: 0,
};

/**
 * Eden: a wedding waltz in the golden hour. A music box's glass bells in a lilting three-beat
 * arpeggio, over a warm sine pad and a soft drone, unhurried, in a big bright room.
 */
export const EDEN_MUSIC: MusicStyle = {
  keys: EDEN_KEYS,
  bpm: 72,
  progression: [0, 3, 4, 0, 0, 3, 1, 4],
  voice: 'glass',
  density: 0.85,
  grace: 0.1,
  pad: { wave: 'sine', detune: 6, attack: 2.4, release: 4, level: 0.05 },
  droneFifth: 0.35,
  reverb: 1.25,
  arp: { pattern: [0, 2, 4, 0, 2, 4], perStep: 1, octave: 12 },
  pulse: 0,
};

/**
 * Maple Valley: cozy and warm. A soft harp (a plucked triangle with a sine octave and a felted
 * fifth, its brightness closing as it rings, notes now and then rolled up from below) over a
 * warm sine pad, a gentle arpeggio falling like leaves, a soft room.
 */
export const MAPLE_MUSIC: MusicStyle = {
  keys: MAPLE_KEYS,
  bpm: 64,
  progression: [0, 3, 4, 1, 0, 2, 3, 4],
  voice: 'harp',
  density: 0.85,
  grace: 0.1,
  pad: { wave: 'sine', detune: 6, attack: 3, release: 4.5, level: 0.06 },
  droneFifth: 0.25,
  reverb: 1.15,
  arp: { pattern: [4, 3, 2, 1, 0, 2, 1, 0], perStep: 1, octave: 12 },
  pulse: 0,
};

/**
 * Salt Mirror: still and vast, a meditation. Breathy cane panpipes (siku) passed between two
 * players, each note crossing the room, over a wide, pale sine pad and an open-fifth drone,
 * sparse and slow with long silences, a slow arpeggio rising an octave up with flow, and a big
 * open room with nothing to stop the sound.
 */
export const SALT_MUSIC: MusicStyle = {
  keys: SALT_KEYS,
  bpm: 54,
  progression: [0, 4, 3, 0, 2, 4, 1, 0],
  voice: 'panpipe',
  density: 0.6,
  grace: 0.18,
  pad: { wave: 'sine', detune: 8, attack: 4, release: 6, level: 0.055 },
  droneFifth: 0.55,
  reverb: 1.45,
  arp: { pattern: [0, 2, 4, 7, 4, 2], perStep: 1, octave: 12 },
  pulse: 0,
};

/**
 * The Dune Sea: unhurried and wide, songs carried a long way on the night air. A bowed
 * one-string fiddle (imzad) that slides up into its notes and trembles on the long ones, over
 * a low triangle pad and a strong open-fifth drone; the tende drum's swaying 3+3+2, a camel's
 * gait, under it, hand claps joining with flow; a slow arpeggio circling the drone, and a wide
 * open room.
 */
export const DUNES_MUSIC: MusicStyle = {
  keys: DUNES_KEYS,
  bpm: 58,
  progression: [0, 0, 3, 0, 4, 3, 1, 0],
  voice: 'imzad',
  density: 0.7,
  grace: 0.22,
  pad: { wave: 'triangle', detune: 6, attack: 3, release: 5, level: 0.045 },
  droneFifth: 0.9,
  reverb: 1.35,
  arp: { pattern: [0, 2, 1, 2, 0, 3, 2, 1], perStep: 1, octave: 0 },
  pulse: 0.55,
  beat: 'tende',
};

/**
 * The Storm Coast: stirring, the wind at its back. A tin whistle that cuts and slides into its
 * notes, over a soft triangle pad and an open-fifth drone like pipes held under a slow air; a
 * bodhrán rolling under it in sixes, deep on the downbeats and quickening with flow; an
 * arpeggio climbing like a reel, and a hall's reverb rather than the desert's.
 */
export const COAST_MUSIC: MusicStyle = {
  keys: COAST_KEYS,
  bpm: 74,
  progression: [0, 3, 4, 0, 2, 3, 4, 0],
  voice: 'whistle',
  density: 0.85,
  grace: 0.3,
  pad: { wave: 'triangle', detune: 7, attack: 2.5, release: 4, level: 0.05 },
  droneFifth: 0.6,
  reverb: 1.15,
  arp: { pattern: [0, 2, 4, 5, 4, 2, 1, 2], perStep: 1, octave: 12 },
  pulse: 0.5,
  beat: 'bodhran',
};

/**
 * Ivy City: wistful and still. A felt piano, as if from an open window of an empty flat (a
 * soft hammer, two strings a hair apart, a quick bright attack that mellows as it rings), over
 * a warm sine pad, a slow arpeggio rising with flow, a mid-sized room with long walls.
 */
export const IVY_MUSIC: MusicStyle = {
  keys: IVY_KEYS,
  bpm: 62,
  progression: [0, 3, 1, 4, 0, 2, 3, 0],
  voice: 'piano',
  density: 0.75,
  grace: 0.08,
  pad: { wave: 'sine', detune: 7, attack: 3.5, release: 5, level: 0.05 },
  droneFifth: 0.2,
  reverb: 1.25,
  arp: { pattern: [0, 2, 4, 2, 5, 4, 2, 1], perStep: 1, octave: 12 },
  pulse: 0,
};

/**
 * The Glacier Shelf: crystalline, silent and cold. A glass harmonica's bowed swell (each note
 * breathing in rather than struck), sparse and slow, over a sine pad that barely moves and a
 * bare drone; a high arpeggio like ice ringing in the wind, and the longest reverb of any
 * level, the silence of a frozen sea. No beat.
 */
export const GLACIER_MUSIC: MusicStyle = {
  keys: GLACIER_KEYS,
  bpm: 52,
  progression: [0, 2, 3, 0, 1, 3, 2, 0],
  voice: 'crystal',
  density: 0.6,
  grace: 0.05,
  pad: { wave: 'sine', detune: 5, attack: 5, release: 7, level: 0.045 },
  droneFifth: 0.35,
  reverb: 1.6,
  arp: { pattern: [0, 4, 2, 5, 3, 6, 4, 2], perStep: 1, octave: 12 },
  pulse: 0,
};

/**
 * Firefly Bayou: a warm, slow swamp night. A low clarinet, woody and breathy, that scoops up
 * into its notes and lets a held one bloom into a slow vibrato, as if played on a porch across
 * the water; over a soft triangle pad and a low drone, a lazy swung brush beat under it, a
 * walking arpeggio with flow, and a wide damp room.
 */
export const BAYOU_MUSIC: MusicStyle = {
  keys: BAYOU_KEYS,
  bpm: 68,
  progression: [0, 2, 0, 3, 2, 0, 1, 0],
  voice: 'clarinet',
  density: 0.7,
  grace: 0.28,
  pad: { wave: 'triangle', detune: 6, attack: 3, release: 5, level: 0.045 },
  droneFifth: 0.3,
  reverb: 1.3,
  arp: { pattern: [0, 2, 3, 4, 3, 2, 1, 2], perStep: 1, octave: 0 },
  pulse: 0.3,
  beat: 'lofi',
};

/**
 * Quiet Orbit: awe, held very still. An electric piano (soft tines, a slow drift from side to
 * side) says a few notes at a time over a wide sine pad that takes many seconds to arrive, a
 * bare fifth under it, and a long empty echo. A slow arpeggio like a satellite's signal comes
 * with flow. No beat: there is no ground to walk on.
 */
export const ORBIT_MUSIC: MusicStyle = {
  keys: ORBIT_KEYS,
  bpm: 54,
  progression: [0, 0, 3, 1, 0, 2, 4, 1],
  voice: 'rhodes',
  density: 0.7,
  grace: 0.04,
  pad: { wave: 'sine', detune: 9, attack: 6, release: 8, level: 0.055 },
  droneFifth: 0.4,
  reverb: 1.5,
  arp: { pattern: [0, 2, 4, 6, 7, 4, 5, 2], perStep: 1, octave: 12 },
  pulse: 0,
};

/**
 * Whalesong Deep: a steel tongue drum heard through water, very slow, in one of the
 * longest rooms: low rounded notes that ring and waver, over a pad as deep as the floor.
 * The whales themselves are the level's sound effects, and sing over the top of it.
 */
export const DEEP_MUSIC: MusicStyle = {
  keys: DEEP_KEYS,
  bpm: 51,
  progression: [0, 3, 0, 2, 4, 1, 3, 0],
  voice: 'tongue',
  density: 0.85,
  grace: 0.05,
  pad: { wave: 'sine', detune: 7, attack: 7, release: 9, level: 0.06 },
  droneFifth: 0.5,
  reverb: 1.6,
  arp: { pattern: [0, 3, 5, 2, 4, 7, 5, 3], perStep: 1, octave: 0 },
  pulse: 0,
};

/**
 * Unpainted Valley: a music box somebody left open on the paper. Small bright tines, an octave
 * twin a hair late on some, over a warm breath of a pad; a wound-up little arpeggio that comes
 * with flow, as if the colours were turning the handle.
 */
export const PAPER_MUSIC: MusicStyle = {
  keys: PAPER_KEYS,
  bpm: 76,
  progression: [0, 3, 4, 2, 0, 1, 3, 4],
  voice: 'musicbox',
  density: 0.95,
  grace: 0.08,
  pad: { wave: 'triangle', detune: 6, attack: 3.5, release: 5, level: 0.045 },
  droneFifth: 0.3,
  reverb: 1.1,
  arp: { pattern: [0, 2, 4, 7, 5, 4, 2, 4], perStep: 1, octave: 12 },
  pulse: 0,
};

/**
 * Patchwork Year: a hammered dulcimer by the hearth. Pairs of strings struck with small soft
 * hammers that bounce, ringing over each other, a warm pad of a room and an easy walking
 * arpeggio; the mode turns with the seasons while the tonic stays at home.
 */
export const QUILT_MUSIC: MusicStyle = {
  keys: QUILT_KEYS,
  bpm: 82,
  progression: [0, 3, 1, 4, 0, 2, 3, 1],
  voice: 'dulcimer',
  density: 1.05,
  grace: 0.14,
  pad: { wave: 'triangle', detune: 7, attack: 2.4, release: 4, level: 0.048 },
  droneFifth: 0.45,
  reverb: 0.9,
  arp: { pattern: [0, 4, 2, 5, 4, 7, 5, 2], perStep: 2, octave: 0 },
  pulse: 0,
  seasons: true,
};

/**
 * Hollow Sky: a canon at the mirror. A thumb piano plays, and three beats later the same
 * tune comes back from overhead upside down, each at home in the other's harmony; under them a
 * warm pad and a carousel's rolling arpeggio that goes up as it comes down.
 */
export const HOLLOW_MUSIC: MusicStyle = {
  keys: HOLLOW_KEYS,
  bpm: 72,
  progression: [0, 3, 1, 4, 0, 4, 2, 3],
  voice: 'kalimba',
  density: 1.15,
  grace: 0.08,
  pad: { wave: 'triangle', detune: 6, attack: 2.6, release: 4.2, level: 0.05 },
  droneFifth: 0.3,
  reverb: 1.15,
  arp: { pattern: [0, 4, 2, 5, 3, 6, 5, 7], perStep: 1, octave: 0 },
  pulse: 0,
  mirror: 6,
};

/**
 * Worlds Ajar: one tune that somebody else is playing behind every door. The harp of the green
 * world is a marimba over the sea, an electric piano under the mushrooms and a music box in the
 * snow; only the instrument and the mode change as the bird goes through, never the beat or the
 * home note, so it is plainly the same song.
 */
export const GATES_MUSIC: MusicStyle = {
  keys: GATES_KEYS,
  bpm: 84,
  progression: [0, 2, 3, 4, 0, 3, 1, 4],
  voice: 'harp',
  voices: ['harp', 'marimba', 'rhodes', 'musicbox', 'piano'],
  density: 1.1,
  grace: 0.1,
  pad: { wave: 'triangle', detune: 7, attack: 2.2, release: 3.6, level: 0.05 },
  droneFifth: 0.4,
  reverb: 1.1,
  arp: { pattern: [0, 2, 4, 5, 7, 5, 4, 2], perStep: 1, octave: 0 },
  pulse: 0,
  seasons: true,
};
