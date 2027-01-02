import type { SpeciesId } from '../player/Species';
import type { AudioEngine } from './AudioEngine';

/** Per-bird acoustic voice profile: scales the procedural bursts without adding assets. */
interface SpeciesVoice {
  flapPitch: number;
  flapDur: number;
  flapLevel: number;
  flapQ: number;
  /** Use a lowpass instead of bandpass for hushed, muffled wingbeats (Owl). */
  muffledFlap?: boolean;
  /** Soft low chest thump layered onto flaps (Crane). */
  deepThump?: boolean;
  /** Subtle bright crackling/airy shimmer layered onto flaps and rolls (Phoenix). */
  emberShimmer?: boolean;
  /** Quick hummingbird-like follow-up flutter pulse (Kestrel). */
  flutter?: boolean;
  rollPitch: number;
  rollDur: number;
  rollLevel: number;
  rollQ: number;
  /** Airy rising highpass swirl layered onto corkscrew rolls (Kestrel). */
  risingSwirl?: boolean;
  divePitch: number;
  diveDur: number;
  diveLevel: number;
  /** Deeper lowpass air-roar body underneath the stoop (Falcon). */
  diveRoar?: boolean;
  updraftPitch: number;
  updraftDur: number;
  updraftLevel: number;
  windLevel: number;
  windPitch: number;
}

const VOICES: Record<SpeciesId, SpeciesVoice> = {
  // Baseline: exact neutral 1.0x voice.
  tern: {
    flapPitch: 1,
    flapDur: 1,
    flapLevel: 1,
    flapQ: 1.4,
    rollPitch: 1,
    rollDur: 1,
    rollLevel: 1,
    rollQ: 1.6,
    divePitch: 1,
    diveDur: 1,
    diveLevel: 1,
    updraftPitch: 1,
    updraftDur: 1,
    updraftLevel: 1,
    windLevel: 1,
    windPitch: 1,
  },
  // Brisk, higher-pitched crisp flaps; sharper, snappier dart-roll swish.
  swallow: {
    flapPitch: 1.32,
    flapDur: 0.76,
    flapLevel: 0.92,
    flapQ: 1.7,
    rollPitch: 1.35,
    rollDur: 0.72,
    rollLevel: 1.25,
    rollQ: 2.1,
    divePitch: 1.05,
    diveDur: 0.95,
    diveLevel: 0.95,
    updraftPitch: 1.05,
    updraftDur: 1,
    updraftLevel: 1,
    windLevel: 1,
    windPitch: 1.08,
  },
  // Deeper, heavier, slower wing-thump; fuller, richer thermal updraft rush.
  crane: {
    flapPitch: 0.62,
    flapDur: 1.38,
    flapLevel: 1.25,
    flapQ: 1,
    deepThump: true,
    rollPitch: 0.78,
    rollDur: 1.15,
    rollLevel: 1,
    rollQ: 1.3,
    divePitch: 0.9,
    diveDur: 1,
    diveLevel: 1,
    updraftPitch: 0.88,
    updraftDur: 1.2,
    updraftLevel: 1.38,
    windLevel: 0.95,
    windPitch: 0.9,
  },
  // Taut, fast wingbeat; deeper, dramatic dive-bomb air roar.
  falcon: {
    flapPitch: 1.18,
    flapDur: 0.8,
    flapLevel: 1.05,
    flapQ: 1.7,
    rollPitch: 1.15,
    rollDur: 0.85,
    rollLevel: 1.1,
    rollQ: 1.8,
    divePitch: 0.72,
    diveDur: 1.25,
    diveLevel: 1.48,
    diveRoar: true,
    updraftPitch: 1,
    updraftDur: 1,
    updraftLevel: 1,
    windLevel: 1.1,
    windPitch: 0.95,
  },
  // Very quick, light fluttering flaps; crisp splash/emerge accent via emerge().
  kingfisher: {
    flapPitch: 1.5,
    flapDur: 0.62,
    flapLevel: 0.78,
    flapQ: 1.8,
    rollPitch: 1.3,
    rollDur: 0.75,
    rollLevel: 0.95,
    rollQ: 1.7,
    divePitch: 1.15,
    diveDur: 0.95,
    diveLevel: 0.95,
    updraftPitch: 1.1,
    updraftDur: 1,
    updraftLevel: 1,
    windLevel: 0.95,
    windPitch: 1.06,
  },
  // Whisper-quiet, ultra-soft muffled flaps & wingbeats; hushed wind.
  owl: {
    flapPitch: 0.45,
    flapDur: 1.25,
    flapLevel: 0.2,
    flapQ: 0.7,
    muffledFlap: true,
    rollPitch: 0.55,
    rollDur: 1.1,
    rollLevel: 0.35,
    rollQ: 0.9,
    divePitch: 0.75,
    diveDur: 1,
    diveLevel: 0.65,
    updraftPitch: 0.85,
    updraftDur: 1,
    updraftLevel: 0.85,
    windLevel: 0.72,
    windPitch: 0.82,
  },
  // Rapid, light hummingbird-like flutter flaps; airy rising swirl on corkscrew rolls.
  kestrel: {
    flapPitch: 1.68,
    flapDur: 0.52,
    flapLevel: 0.72,
    flapQ: 1.9,
    flutter: true,
    rollPitch: 1.28,
    rollDur: 1.1,
    rollLevel: 1.15,
    rollQ: 2,
    risingSwirl: true,
    divePitch: 1.1,
    diveDur: 0.95,
    diveLevel: 0.9,
    updraftPitch: 1.12,
    updraftDur: 1,
    updraftLevel: 1,
    windLevel: 0.92,
    windPitch: 1.08,
  },
  // Warm, slightly bright flap with subtle crackling/airy shimmer; bold wind rush.
  phoenix: {
    flapPitch: 1.12,
    flapDur: 1.05,
    flapLevel: 1.1,
    flapQ: 1.2,
    emberShimmer: true,
    rollPitch: 1.1,
    rollDur: 0.95,
    rollLevel: 1.15,
    rollQ: 1.5,
    divePitch: 1.05,
    diveDur: 1.05,
    diveLevel: 1.15,
    updraftPitch: 1.05,
    updraftDur: 1.05,
    updraftLevel: 1.1,
    windLevel: 1.22,
    windPitch: 1.12,
  },
};

/** Whale song: phrases of notes, each note its bend as [seconds, Hz] points. */
const WHALE_SONG: readonly (readonly (readonly [number, number])[])[][] = [
  // A long moan that lifts at its end.
  [
    [
      [0, 175],
      [1.2, 165],
      [2.4, 250],
      [3, 330],
    ],
  ],
  // A high call that sags away.
  [
    [
      [0, 420],
      [0.5, 520],
      [1.6, 390],
      [2.8, 180],
    ],
  ],
  // A call, and its answer lower down.
  [
    [
      [0, 260],
      [0.7, 390],
      [1.3, 370],
    ],
    [
      [0, 230],
      [1, 215],
      [2.2, 130],
    ],
  ],
  // A slow growl far down, then a rising whoop.
  [
    [
      [0, 92],
      [1.4, 105],
      [2.2, 88],
    ],
    [
      [0, 190],
      [0.6, 300],
      [0.9, 560],
    ],
  ],
];

/** Soft procedural SFX: everything is filtered noise or a sine, shaped by envelopes. */
export class Sfx {
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private voice: SpeciesVoice = VOICES.tern;
  private lastSplash = 0;
  private lastLevel = -1;
  private lastFreq = -1;
  private rainGain: GainNode | null = null;
  private gustGain: GainNode | null = null;
  private lastRain = -1;
  private lastGust = -1;

  constructor(private readonly engine: AudioEngine) {}

  /** Switches the active acoustic character for flaps, tricks, updrafts, and flight wind. */
  setSpecies(id: SpeciesId): void {
    this.voice = VOICES[id] ?? VOICES.tern;
    this.lastLevel = -1;
    this.lastFreq = -1;
  }

  start(): void {
    const ctx = this.engine.ctx!;
    // Wind loop: looping noise through a bandpass; speed raises both pitch and level.
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    src.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 400;
    this.windFilter.Q.value = 0.8;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    // Gusts: a very slow LFO multiplying the wind level (+-35%) so it never sounds like a
    // static hiss, and stays silent when the level is zero.
    const gustGain = ctx.createGain();
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.11;
    const gustDepth = ctx.createGain();
    gustDepth.gain.value = 0.35;
    gust.connect(gustDepth).connect(gustGain.gain);
    gust.start();
    src
      .connect(this.windFilter)
      .connect(lp)
      .connect(gustGain)
      .connect(this.windGain)
      .connect(this.engine.sfxBus);
    src.start();
  }

  update(speed: number, paused: boolean): void {
    const ctx = this.engine.ctx;
    if (!ctx || !this.windGain) return;
    const t = ctx.currentTime;
    const v = this.voice;
    const level = paused ? 0 : (0.025 + Math.pow(speed, 1.5) * 0.16) * v.windLevel;
    const freq = (320 + speed * 1100) * v.windPitch;
    if (Math.abs(level - this.lastLevel) > 0.001) {
      this.lastLevel = level;
      this.windGain.gain.setTargetAtTime(level, t, 0.3);
    }
    if (Math.abs(freq - this.lastFreq) > 4) {
      this.lastFreq = freq;
      this.windFilter.frequency.setTargetAtTime(freq, t, 0.3);
    }
  }

  /** Noise burst through a sweeping filter: the basic whoosh shape. */
  private burst(
    type: BiquadFilterType,
    f0: number,
    f1: number,
    q: number,
    level: number,
    dur: number,
    attack = 0.02,
    delay = 0,
  ): void {
    const ctx = this.engine.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + 0.005 + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    const flt = ctx.createBiquadFilter();
    flt.type = type;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t);
    flt.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(env).connect(this.engine.sfxBus);
    src.onended = () => env.disconnect();
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  flap(): void {
    const v = this.voice;
    const type: BiquadFilterType = v.muffledFlap ? 'lowpass' : 'bandpass';
    this.burst(
      type,
      380 * v.flapPitch,
      1500 * v.flapPitch,
      v.flapQ,
      0.22 * v.flapLevel,
      0.32 * v.flapDur,
      0.04 * v.flapDur,
    );
    if (v.deepThump)
      // Heavy wing downstroke: a warm lowpass air thump underneath the Crane's wingbeat.
      this.burst('lowpass', 240, 110, 0.9, 0.16, 0.36, 0.03);
    if (v.emberShimmer)
      // Subtle crackling/airy shimmer riding over the Phoenix's warm wingbeat.
      this.burst('highpass', 2800, 4800, 0.8, 0.055, 0.28, 0.025, 0.02);
    if (v.flutter)
      // Hummingbird-like double flutter: a quick, lighter follow-up pulse.
      this.burst('bandpass', 720, 2600, 2, 0.09, 0.14, 0.015, 0.055);
  }

  /** Climb wingbeat: a quieter, shorter, lower cousin of the flap. */
  wingbeat(): void {
    const v = this.voice;
    const type: BiquadFilterType = v.muffledFlap ? 'lowpass' : 'bandpass';
    this.burst(
      type,
      320 * v.flapPitch,
      1100 * v.flapPitch,
      v.flapQ,
      0.07 * v.flapLevel,
      0.2 * v.flapDur,
      0.03 * v.flapDur,
    );
    if (v.flutter) this.burst('bandpass', 620, 2100, 1.9, 0.035, 0.1, 0.012, 0.05);
  }

  /** Dive-bomb: the wings fold and the air roars, falling in pitch as the stoop steepens. */
  dive(): void {
    const v = this.voice;
    this.burst(
      'bandpass',
      700 * v.divePitch,
      260 * v.divePitch,
      1.1,
      0.2 * v.diveLevel,
      1.1 * v.diveDur,
      0.12,
    );
    if (v.diveRoar)
      // Falcon's stoop: a deeper lowpass air-roar body underneath the plunging wind.
      this.burst('lowpass', 480, 150, 0.9, 0.24, 1.35, 0.14);
  }

  /** Barrel roll: a quick swish, shaped per bird (Swallow's dart, Kestrel's rising swirl). */
  roll(): void {
    const v = this.voice;
    this.burst(
      'bandpass',
      600 * v.rollPitch,
      1600 * v.rollPitch,
      v.rollQ,
      0.1 * v.rollLevel,
      0.4 * v.rollDur,
      0.05 * v.rollDur,
    );
    if (v.risingSwirl)
      // Kestrel's corkscrew: an airy rising highpass swirl carrying the upward lift.
      this.burst('highpass', 1200, 3800, 1.1, 0.065, 0.52, 0.06, 0.03);
    if (v.emberShimmer) this.burst('highpass', 2600, 5200, 0.8, 0.045, 0.34, 0.03, 0.02);
  }

  /**
   * Bursting out of cloud or deep water with an emerge boost (Kingfisher): a crisp splash or
   * airy surge accent with bright droplet blips.
   */
  emerge(water: boolean): void {
    if (water) {
      this.burst('highpass', 2400, 1200, 0.9, 0.15, 0.36, 0.008);
      for (let i = 0; i < 4; i++)
        this.blip(1100 + Math.random() * 1200, 0.55, 0.04, 0.08, 0.04 + Math.random() * 0.22);
    } else {
      this.burst('bandpass', 420, 2400, 1.4, 0.16, 0.45, 0.025);
      this.burst('highpass', 1800, 4400, 0.8, 0.055, 0.32, 0.03, 0.02);
    }
  }

  /**
   * Into the cloud: a soft, falling 'fwump' as the vapour closes over the bird. Out: a rising
   * rush as it bursts free. Louder the harder it went in or came out.
   */
  cloud(inside: boolean, strength: number): void {
    const s = Math.min(1, 0.4 + strength * 0.05);
    if (inside) {
      this.burst('lowpass', 1600, 220, 0.9, 0.26 * s, 0.75, 0.015);
      this.burst('bandpass', 900, 380, 1.2, 0.1 * s, 0.5, 0.01);
    } else this.burst('bandpass', 260, 1500, 1.1, 0.18 * s, 0.65, 0.06);
  }

  /**
   * Into deep water: a splash over a low "bloop" as the water closes. Out: a lighter splash and
   * a patter of droplets falling back. Louder the harder it went in or came out.
   */
  waterDive(inside: boolean, strength: number): void {
    const ctx = this.engine.ctx;
    if (!ctx) return;
    const s = Math.min(1, 0.45 + strength * 0.05);
    if (inside) {
      this.burst('highpass', 2200, 700, 0.7, 0.16 * s, 0.5, 0.005);
      this.blip(170, 70, 0.14 * s, 0.32);
    } else {
      this.burst('highpass', 1600, 1000, 0.7, 0.1 * s, 0.4, 0.01);
      for (let i = 0; i < 4; i++)
        this.blip(900 + Math.random() * 1100, 0.5, 0.035 * s, 0.09, 0.1 + Math.random() * 0.35);
    }
  }

  /** One bubble rising past the bird under water: a quick upward chirp, soft and close. */
  bubble(): void {
    const f = 380 + Math.random() * 420;
    this.blip(f, 1.9, 0.04, 0.07);
  }

  /** A sine swept from f0 by `ratio` (a number) or to f1 (over 1), as a short blip. */
  private blip(f0: number, to: number, level: number, dur: number, delay = 0): void {
    const ctx = this.engine.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + 0.005 + delay;
    const f1 = to > 10 ? to : f0 * to;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.engine.sfxBus);
    g.connect(this.engine.sfxSend);
    o.onended = () => g.disconnect();
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** An updraft catches the bird: a rush of air sweeping up, and a lighter breath over it. */
  updraft(): void {
    const v = this.voice;
    this.burst(
      'bandpass',
      220 * v.updraftPitch,
      1800 * v.updraftPitch,
      1.6,
      0.26 * v.updraftLevel,
      2.2 * v.updraftDur,
      0.25,
    );
    this.burst(
      'highpass',
      1400 * v.updraftPitch,
      4200 * v.updraftPitch,
      0.7,
      0.07 * v.updraftLevel,
      1.6 * v.updraftDur,
      0.4,
    );
    if (v.updraftLevel > 1.2)
      // Crane's fuller thermal swell: a warm deep rush underneath the rising air.
      this.burst('lowpass', 180, 720, 0.8, 0.16, 2.4, 0.22);
  }

  /** A giant paper flower bursting open (`near` 0..1): a deep soft whump, then paper fluttering. */
  unfold(near: number): void {
    this.burst('lowpass', 260, 70, 0.9, 0.3 * near, 1.1, 0.03);
    this.burst('bandpass', 700, 3400, 0.8, 0.13 * near, 2.4, 0.18);
    // The flutter: short dry flaps, further and further apart.
    let at = 0.12;
    for (let k = 0; k < 9; k++) {
      this.burst('highpass', 2600, 1500, 0.8, 0.05 * near * (1 - k / 11), 0.07, 0.008, at);
      at += 0.045 + k * 0.016 + Math.random() * 0.03;
    }
  }

  /** The world turning over: a long soft rush that rises, hangs and falls away behind. */
  turnOver(): void {
    this.burst('bandpass', 240, 900, 0.7, 0.16, 1.5, 0.7);
    this.burst('bandpass', 1000, 220, 0.6, 0.14, 2.6, 0.3, 0.9);
    this.burst('lowpass', 90, 150, 0.9, 0.2, 2.2, 0.8);
  }

  /** A globe of water burst from inside: a round gulp, and its thousand drops let go. */
  pearl(near: number): void {
    const ctx = this.engine.ctx;
    if (!ctx) return;
    this.burst('lowpass', 520, 90, 1.1, 0.34 * near, 0.8, 0.012);
    this.burst('bandpass', 1800, 5200, 0.7, 0.1 * near, 1.8, 0.05);
    const t0 = ctx.currentTime + 0.02;
    for (let k = 0; k < 14; k++) {
      // Drops: each a short note that springs up as it closes.
      const f = 700 + Math.random() * 1500;
      const at = t0 + 0.05 + k * 0.05 + Math.random() * 0.06 + k * k * 0.004;
      this.chirp(at, f, f * 1.5, 0.05, 0.03 * near * (1 - k / 18), Math.random() * 1.6 - 0.8);
    }
  }

  /**
   * A breath of the season the bird is in (0 spring .. 3 winter), one quiet moment of it: a
   * bird's call, crickets, leaves skittering, or sleigh bells somewhere under the snow.
   */
  season(which: number, dark: boolean): void {
    const ctx = this.engine.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.02;
    const pan = Math.random() * 1.4 - 0.7;
    if (which === 0 && !dark) {
      // A call of two to four falling, lilting notes.
      const f = 2100 + Math.random() * 1300;
      const n = 2 + Math.floor(Math.random() * 3);
      for (let k = 0; k < n; k++)
        this.chirp(t0 + k * 0.13, f * (1 - k * 0.05), f * (1.16 - k * 0.07), 0.09, 0.022, pan);
    } else if (which === 1) {
      // Crickets: a fast trill on one note, twice.
      for (let r = 0; r < 2; r++)
        for (let k = 0; k < 5; k++)
          this.chirp(t0 + r * 0.55 + k * 0.045, 4300, 4250, 0.03, dark ? 0.014 : 0.007, pan);
    } else if (which === 2) {
      for (let k = 0; k < 6; k++)
        this.burst(
          'bandpass',
          3800 - k * 250,
          2300,
          1.1,
          0.024 * (0.5 + Math.random() * 0.5),
          0.1,
          0.01,
          k * (0.06 + Math.random() * 0.06),
        );
    } else if (which === 3) {
      // Sleigh bells: a jingle on two beats of a trot.
      for (let k = 0; k < 4; k++)
        for (const f of [3140, 4180, 5230])
          this.chirp(t0 + k * 0.24, f, f * 0.998, 0.16, k % 2 ? 0.0035 : 0.007, pan);
    }
  }

  /**
   * Through a ring into another world: a breath drawn in, the air on the far side let out, and
   * the stone ringing on a little after.
   */
  worldOpens(near: number): void {
    const ctx = this.engine.ctx;
    if (!ctx) return;
    this.burst('bandpass', 300, 2400, 0.8, 0.15 * near, 0.5, 0.34);
    this.burst('bandpass', 2600, 320, 0.7, 0.17 * near, 2.1, 0.03, 0.34);
    this.burst('lowpass', 110, 55, 0.9, 0.28 * near, 1.6, 0.05, 0.3);
    const t0 = ctx.currentTime + 0.36;
    for (const [f, g] of [
      [329.6, 0.03],
      [494.5, 0.018],
      [831, 0.01],
    ] as const)
      this.chirp(t0, f, f * 0.999, 2.4, g * near, 0);
  }

  /**
   * A breath of the world the bird is in, where rings lead from one to the next (0 green, 1 sea,
   * 2 mushrooms, 3 snow): a meadow bird, gulls, something bubbling softly, or wind and ice.
   */
  elsewhere(which: number, dark: boolean): void {
    const ctx = this.engine.ctx;
    if (!ctx) return;
    if (which === 0) return this.season(dark ? 1 : 0, dark);
    const t0 = ctx.currentTime + 0.02;
    const pan = Math.random() * 1.4 - 0.7;
    if (which === 1) {
      // A wave running up the sand, and by day a gull or two over it.
      this.burst('lowpass', 500, 1500, 0.6, 0.05, 2.6, 0.9);
      if (!dark)
        for (let k = 0; k < 3; k++)
          this.chirp(t0 + k * 0.3, 1500 - k * 90, 980 - k * 60, 0.24, 0.011, pan);
    } else if (which === 2) {
      for (let k = 0; k < 6; k++) {
        const f = 420 + Math.random() * 700;
        this.chirp(t0 + k * 0.11 + Math.random() * 0.08, f, f * 1.7, 0.09, 0.02, pan + k * 0.08);
      }
    } else {
      this.burst('bandpass', 620, 380, 2.4, 0.045, 3, 1.1);
      for (const [f, at] of [
        [2637, 0.5],
        [3951, 0.72],
        [3520, 1.05],
      ] as const)
        this.chirp(t0 + at, f, f * 0.999, 0.7, 0.006, pan);
    }
  }

  /** One small sine note sliding f0 to f1. */
  private chirp(t: number, f0: number, f1: number, dur: number, level: number, pan: number): void {
    const ctx = this.engine.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const p = this.engine.panner(pan);
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + Math.min(0.012, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(p);
    p.connect(this.engine.sfxBus);
    p.connect(this.engine.sfxSend);
    o.onended = () => p.disconnect();
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  contact(kind: 'ground' | 'water', strength: number): void {
    const ctx = this.engine.ctx;
    if (!ctx || ctx.currentTime - this.lastSplash < 0.3) return;
    this.lastSplash = ctx.currentTime;
    const s = Math.min(1, 0.35 + strength * 0.08);
    if (kind === 'water') {
      this.burst('highpass', 1800, 900, 0.7, 0.16 * s, 0.45, 0.005);
      // A few droplets: quick downward-pitched sine blips.
      for (let i = 0; i < 3; i++) {
        const t = ctx.currentTime + 0.03 + Math.random() * 0.25;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        const f = 700 + Math.random() * 900;
        o.frequency.setValueAtTime(f, t);
        o.frequency.exponentialRampToValueAtTime(f * 0.5, t + 0.08);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.05 * s, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
        o.connect(g).connect(this.engine.sfxBus);
        g.connect(this.engine.sfxSend);
        o.onended = () => g.disconnect();
        o.start(t);
        o.stop(t + 0.12);
      }
    } else {
      this.burst('lowpass', 900, 250, 0.7, 0.14 * s, 0.4, 0.01);
    }
  }

  /**
   * A storm's weather, ~10 times a second: the hiss of rain (0..1) and the rush of a gust
   * (0..1), two looping noises faded to their levels (silent on a level without weather).
   */
  weather(rain: number, gust: number, paused: boolean): void {
    const ctx = this.engine.ctx;
    if (!ctx) return;
    if (!this.rainGain) {
      if (rain <= 0 && gust <= 0) return;
      this.rainGain = this.loop('highpass', 2600, 0.5, 'lowpass', 9000);
      this.gustGain = this.loop('bandpass', 260, 0.6, 'lowpass', 1200);
    }
    const t = ctx.currentTime;
    const r = paused ? 0 : rain * 0.16;
    const g = paused ? 0 : gust * 0.11;
    if (Math.abs(r - this.lastRain) > 0.002) {
      this.lastRain = r;
      this.rainGain.gain.setTargetAtTime(r, t, 0.6);
    }
    if (Math.abs(g - this.lastGust) > 0.002) {
      this.lastGust = g;
      this.gustGain!.gain.setTargetAtTime(g, t, 0.4);
    }
  }

  /** Looping noise through two filters into a gain (starting silent). */
  private loop(
    t1: BiquadFilterType,
    f1: number,
    q: number,
    t2: BiquadFilterType,
    f2: number,
  ): GainNode {
    const ctx = this.engine.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    src.loop = true;
    const a = ctx.createBiquadFilter();
    a.type = t1;
    a.frequency.value = f1;
    a.Q.value = q;
    const b = ctx.createBiquadFilter();
    b.type = t2;
    b.frequency.value = f2;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(a).connect(b).connect(gain).connect(this.engine.sfxBus);
    src.start(0, Math.random() * 1.5);
    return gain;
  }

  /**
   * Thunder: near, a crack and then the roll; far, only a low rumble that swells and rolls on
   * for seconds (`loud` 0..1, `near` 0..1).
   */
  thunder(loud: number, near: number): void {
    const ctx = this.engine.ctx;
    if (!ctx || loud <= 0) return;
    const t = ctx.currentTime + 0.01;
    if (near > 0.2) {
      // The crack: bright noise snapping down.
      this.burst('lowpass', 4200, 700, 0.6, 0.32 * loud * near, 0.5, 0.004);
      this.burst('bandpass', 1800, 300, 0.9, 0.18 * loud * near, 0.9, 0.01, 0.05);
    }
    // The roll: a long low rumble in a few swells.
    const dur = 3.5 + 2.5 * (1 - near) + Math.random();
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(220 + 500 * near, t);
    lp.frequency.exponentialRampToValueAtTime(70, t + dur);
    const env = ctx.createGain();
    const peak = 0.55 * loud;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(peak, t + 0.08 + 0.5 * (1 - near));
    let at = t + 0.3 + 0.5 * (1 - near);
    for (let k = 0; k < 3; k++) {
      at += 0.5 + Math.random() * 0.9;
      env.gain.exponentialRampToValueAtTime(peak * (0.35 + Math.random() * 0.3), at);
      at += 0.3 + Math.random() * 0.5;
      env.gain.exponentialRampToValueAtTime(peak * (0.6 - k * 0.15), at);
    }
    env.gain.exponentialRampToValueAtTime(0.0001, Math.max(at + 0.5, t + dur));
    src.connect(lp).connect(env).connect(this.engine.sfxBus);
    env.connect(this.engine.sfxSend);
    src.onended = () => env.disconnect();
    src.start(t, Math.random() * 1.5);
    src.stop(Math.max(at + 0.6, t + dur + 0.1));
  }
  /**
   * Ice calving off a cliff into the sea, as it reaches the bird: a sharp crack when near, a
   * deep boom felt more than heard (a sine sinking under the low rumble of the slab going
   * down), and the slap and wash of the water thrown up.
   */
  calve(loud: number, near: number): void {
    const ctx = this.engine.ctx;
    if (!ctx || loud <= 0) return;
    const t = ctx.currentTime + 0.01;
    if (near > 0.3) this.burst('bandpass', 2600, 500, 1.1, 0.16 * loud * near, 0.45, 0.003);
    // The boom.
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(62, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 2.2);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.5 * loud, t + 0.05);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    osc.connect(og).connect(this.engine.sfxBus);
    osc.onended = () => og.disconnect();
    osc.start(t);
    osc.stop(t + 2.5);
    // The rumble, and the water's slap and wash after it.
    this.burst('lowpass', 260, 60, 0.8, 0.45 * loud, 3.2, 0.06);
    this.burst('bandpass', 1100, 260, 0.7, 0.22 * loud, 2.4, 0.12, 0.25);
  }

  /**
   * A phrase of a humpback's song from somewhere in the blue: long moans that bend up or sag
   * away, a call and its answer, a low creaking growl. A sine with a quiet octave, wavering,
   * almost all of it in the reverb, so it has no place, only a distance (`loud` 0..1).
   */
  whale(loud: number, phrase: number): void {
    const ctx = this.engine.ctx;
    if (!ctx || loud <= 0) return;
    const line =
      WHALE_SONG[Math.min(WHALE_SONG.length - 1, Math.floor(phrase * WHALE_SONG.length))];
    // Each time a little higher or lower, slower or quicker: no two whales sing it alike.
    const pitch = 0.88 + Math.random() * 0.26;
    const pace = 0.95 + Math.random() * 0.4;
    let at = ctx.currentTime + 0.05;
    for (const note of line) {
      const dur = note[note.length - 1][0] * pace;
      const env = ctx.createGain();
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = 500 + 900 * loud;
      env.gain.setValueAtTime(0.0001, at);
      env.gain.exponentialRampToValueAtTime(0.13 * loud, at + dur * 0.3);
      env.gain.setValueAtTime(0.13 * loud, at + dur * 0.6);
      env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      const vib = ctx.createOscillator();
      const depth = ctx.createGain();
      vib.frequency.value = 4.2 + Math.random();
      depth.gain.value = 14; // cents
      vib.connect(depth);
      let last: OscillatorNode | null = null;
      for (const [mul, gain] of [
        [1, 1],
        [2, 0.22],
        [3, 0.07],
      ]) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        g.gain.value = gain;
        o.frequency.setValueAtTime(note[0][1] * pitch * mul, at);
        for (const [s, hz] of note.slice(1))
          o.frequency.exponentialRampToValueAtTime(hz * pitch * mul, at + s * pace);
        depth.connect(o.detune);
        o.connect(g).connect(flt);
        o.start(at);
        o.stop(at + dur + 0.05);
        last = o;
      }
      flt.connect(env);
      const dry = ctx.createGain();
      dry.gain.value = 0.35 * loud;
      env.connect(dry).connect(this.engine.sfxBus);
      env.connect(this.engine.sfxSend);
      vib.start(at);
      vib.stop(at + dur + 0.05);
      if (last)
        last.onended = () => {
          env.disconnect();
          dry.disconnect();
        };
      at += dur + 0.25 * pace;
    }
  }
}
