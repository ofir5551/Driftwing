import type { AudioEngine } from './AudioEngine';
import {
  chordDegrees,
  degreeToMidi,
  midiToFreq,
  mirrored,
  PhraseGenerator,
  StepScheduler,
  type ModeName,
} from './scales';
import { HIGHLANDS_MUSIC, type MusicStyle } from './styles';
import { mulberry32 } from '../world/noise';
import { clamp } from '../core/math';
import type { TrickKind } from '../player/Tricks';

const STEPS_PER_CHORD = 16; // two bars of eighth notes
const LOOKAHEAD = 0.15; // s of audio scheduled ahead of the clock
const TIMER_MS = 25;

/** Eighth-note duration: a slow, breathing grid. */
const eighth = (bpm: number): number => 60 / bpm / 2;

export interface MusicParams {
  speed: number; // 0..1
  altitude: number; // 0..1
  flow: number; // 0..1
  dayKey: number; // DayCycle keyframe index
  paused: boolean;
}

/** The run of notes (scale degrees) each kind of paper flower opens with, by the way it bursts. */
const BLOOMS: readonly (readonly number[])[] = [
  [0, 2, 4, 5, 7, 9, 10, 12, 14], // a bloom running out: straight up
  [0, 4, 2, 5, 4, 7, 5, 9, 7, 11], // vines: climbing hand over hand
  [14, 12, 9, 10, 7, 5, 7, 4, 2, 0], // petals coming down
  [0, 4, 7, 9, 7, 4, 7, 11, 14], // cranes winding round and away
  [0, 4, 7, 2, 5, 9, 4, 7, 12, 14], // rays, one chord after another
  [7, 9, 14, 7, 9, 14, 7, 9, 14], // rings: the same three, further and further off
];

/**
 * Generative ambient score. A lookahead scheduler walks an eighth-note grid; on it we hang
 * slow detuned pads (lowpassed, brightness = speed), a sub drone, sparse struck notes, and
 * layers that fade in with flow (arpeggio, shimmer, the city's beat). Wisp pickups play the
 * next note of a melodic phrase quantized to the grid, so collecting literally writes the
 * melody. The level's `MusicStyle` picks tempo, progression, instruments and space.
 */
export class Music {
  private sched: StepScheduler | null = null;
  private timer = 0;
  private readonly rand = mulberry32(2024);
  private readonly phrase = new PhraseGenerator(mulberry32(77), 8, 0, 9);
  private params: MusicParams = { speed: 0, altitude: 0.3, flow: 0, dayKey: 0, paused: false };
  // Harmony state
  private style: MusicStyle = HIGHLANDS_MUSIC;
  private pending: MusicStyle | null = null;
  private root = HIGHLANDS_MUSIC.keys[0].root;
  private mode: ModeName = HIGHLANDS_MUSIC.keys[0].mode;
  private shift = 0; // semitones added by lanterns ("modulation")
  private chordIndex = 0;
  private chordRoot = 0;
  private lastMelody = 0;
  private flourishPending = false;
  /** Which side the panpipe's last note sounded on (it alternates: see 'panpipe'). */
  private hocket = 1;
  // Persistent nodes
  private padFilter!: BiquadFilterNode;
  private padBus!: GainNode;
  private wet!: GainNode;
  private drone!: OscillatorNode;
  private drone2!: OscillatorNode;
  private droneFifth!: OscillatorNode;
  private droneFifthGain!: GainNode;
  private shimmer: OscillatorNode[] = [];
  private shimmerGain!: GainNode;
  private layerBus!: GainNode;
  private pulseBus!: GainNode;
  private lastCutoff = -1;
  private lastLayer = -1;
  private lastShimmer = -1;
  private lastPulse = -1;
  private lastPaused: boolean | null = null;

  constructor(private readonly engine: AudioEngine) {}

  start(): void {
    const ctx = this.engine.ctx!;
    const e = this.engine;
    // Every music send to the shared reverb goes through `wet`, so a level sets its own space.
    this.wet = ctx.createGain();
    this.wet.gain.value = this.style.reverb;
    this.wet.connect(e.musicSend);

    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 500;
    this.padFilter.Q.value = 0.6;
    this.padBus = ctx.createGain();
    this.padBus.gain.value = 0.5;
    this.padFilter.connect(this.padBus);
    this.padBus.connect(e.musicBus);
    this.padBus.connect(this.wet);

    // Sub drone: a sine on the root two octaves down, plus a quiet triangle an octave up for
    // warmth, plus an optional open fifth above that (a fiddle's drone strings).
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.035;
    droneGain.connect(e.musicBus);
    this.drone = ctx.createOscillator();
    this.drone.type = 'sine';
    this.drone2 = ctx.createOscillator();
    this.drone2.type = 'triangle';
    const d2g = ctx.createGain();
    d2g.gain.value = 0.9; // the octave carries the drone on small speakers
    this.drone.connect(droneGain);
    this.drone2.connect(d2g).connect(droneGain);
    this.droneFifth = ctx.createOscillator();
    this.droneFifth.type = 'triangle';
    this.droneFifthGain = ctx.createGain();
    this.droneFifthGain.gain.value = this.style.droneFifth * 0.7;
    this.droneFifth.connect(this.droneFifthGain).connect(droneGain);
    this.drone.start();
    this.drone2.start();
    this.droneFifth.start();

    // Shimmer: two high sines with a slow tremolo, faded in only at high flow.
    this.shimmerGain = ctx.createGain();
    this.shimmerGain.gain.value = 0;
    const trem = ctx.createGain();
    trem.gain.value = 0.6;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 4.7;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.4;
    lfo.connect(lfoDepth).connect(trem.gain);
    lfo.start();
    for (let i = 0; i < 2; i++) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.detune.value = i === 0 ? -6 : 6;
      o.connect(trem);
      o.start();
      this.shimmer.push(o);
    }
    trem.connect(this.shimmerGain);
    this.shimmerGain.connect(e.musicBus);
    this.shimmerGain.connect(this.wet);

    this.layerBus = ctx.createGain();
    this.layerBus.gain.value = 0;
    this.layerBus.connect(e.musicBus);
    this.layerBus.connect(this.wet);

    this.pulseBus = ctx.createGain();
    this.pulseBus.gain.value = 0;
    this.pulseBus.connect(e.musicBus);
    this.pulseBus.connect(this.wet);

    this.applyKey(ctx.currentTime, true);
    this.sched = new StepScheduler(eighth(this.style.bpm), ctx.currentTime + 0.1);
    this.timer = window.setInterval(() => this.tick(), TIMER_MS);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  setParams(p: MusicParams): void {
    this.params = p;
    const ctx = this.engine.ctx;
    if (!ctx || !this.sched) return;
    const t = ctx.currentTime;
    // Speed opens the pad filter: diving literally brightens the music.
    const cutoff = 380 + p.speed * 2300 + p.flow * 500;
    if (Math.abs(cutoff - this.lastCutoff) > 4) {
      this.lastCutoff = cutoff;
      this.padFilter.frequency.setTargetAtTime(cutoff, t, 0.4);
    }
    const layer = smooth(0.25, 0.6, p.flow) * 0.9;
    if (Math.abs(layer - this.lastLayer) > 0.002) {
      this.lastLayer = layer;
      this.layerBus.gain.setTargetAtTime(layer, t, 0.8);
    }
    const shimmer = smooth(0.6, 0.95, p.flow) * 0.02;
    if (Math.abs(shimmer - this.lastShimmer) > 0.0005) {
      this.lastShimmer = shimmer;
      this.shimmerGain.gain.setTargetAtTime(shimmer, t, 1.2);
    }
    // The beat is always faintly there where a level has one, and steps forward with flow.
    const pulse = this.style.pulse * (0.4 + 0.6 * smooth(0, 0.6, p.flow));
    if (Math.abs(pulse - this.lastPulse) > 0.002) {
      this.lastPulse = pulse;
      this.pulseBus.gain.setTargetAtTime(pulse, t, 1);
    }
    if (p.paused !== this.lastPaused) {
      this.lastPaused = p.paused;
      this.engine.musicBus.gain.setTargetAtTime(p.paused ? 0.45 : 1, t, 0.5);
    }
  }

  /** Wisp pickup: next phrase note, quantized to the sixteenth grid. */
  playWispNote(flow: number): void {
    const ctx = this.engine.ctx;
    if (!ctx || !this.sched) return;
    const now = ctx.currentTime;
    const t = this.sched.quantize(now, 2, 0.02, this.lastMelody);
    if (t - now > 1.2) return; // a backlog would sound late and mushy; drop instead
    this.lastMelody = t;
    const deg = this.phrase.next() + this.chordRoot;
    const midi = degreeToMidi(this.root + this.shift, this.mode, deg) + 12;
    this.note(t, midi, 0.5 + flow * 0.3, (this.rand() - 0.5) * 0.4, 2.0, 0.17, true);
    this.answer(t, deg, 12, 0.34 + flow * 0.1, 0, 2.6, 0.12);
  }

  /** In a mirror canon (`MusicStyle.mirror`): the note again, later, turned over, from across. */
  private answer(
    t: number,
    deg: number,
    octave: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const wait = this.style.mirror;
    if (!wait) return;
    const m = degreeToMidi(this.root + this.shift, this.mode, mirrored(deg, this.chordRoot));
    const side = Math.abs(pan) < 0.1 ? (this.rand() < 0.5 ? -0.6 : 0.6) : -pan;
    this.note(t + wait * this.sched!.stepDur, m + octave + 12, vel, side, dur, level, false);
  }

  /**
   * The world turned over: one run up and the same run down at once, from one note in the
   * middle out to both ends, so that it ends as far up as down.
   */
  turnedOver(): void {
    const ctx = this.engine.ctx;
    const sched = this.sched;
    if (!ctx || !sched) return;
    const t0 = sched.quantize(ctx.currentTime, 2, 0.01);
    const key = this.root + this.shift;
    for (let i = 0; i < 6; i++) {
      const t = t0 + i * sched.stepDur * 0.5;
      const vel = 0.46 - i * 0.04;
      const up = degreeToMidi(key, this.mode, this.chordRoot + 5 + i) + 12;
      const down = degreeToMidi(key, this.mode, this.chordRoot + 5 - i) + 12;
      this.note(t, up, vel, i * 0.14, 3, 0.12, true);
      if (i) this.note(t, down, vel, -i * 0.14, 3, 0.12, false);
    }
  }

  /**
   * A trick's phrase in the level's voice, on the grid: a quick scale run for a roll (rising to
   * the right, falling to the left), an arc up and back down for a loop, a short fall for a
   * dive-bomb. Played as the trick starts, so the music moves with the bird.
   */
  trick(kind: TrickKind): void {
    const ctx = this.engine.ctx;
    if (!ctx || !this.sched) return;
    const d = this.sched.stepDur;
    const t0 = this.sched.quantize(ctx.currentTime, 4, 0.01);
    const key = this.root + this.shift;
    const run = (degs: number[], gap: number, vel: number): void => {
      degs.forEach((deg, i) => {
        const m = degreeToMidi(key, this.mode, this.chordRoot + deg) + 12;
        this.note(t0 + i * gap, m, vel, (i / (degs.length - 1) - 0.5) * 0.6, 1.4, 0.1, false);
      });
    };
    if (kind === 'rollR') run([0, 1, 2, 3, 4], d / 4, 0.45);
    else if (kind === 'rollL') run([4, 3, 2, 1, 0], d / 4, 0.45);
    else run([4, 2, 0], d / 4, 0.35);
  }

  /** A dive-bomb landed: a bright high note as the bird pulls out. */
  land(kind: TrickKind): void {
    const ctx = this.engine.ctx;
    if (!ctx || !this.sched || kind !== 'dive') return;
    const t = this.sched.quantize(ctx.currentTime, 2, 0.01);
    const m = degreeToMidi(this.root + this.shift, this.mode, this.chordRoot + 9) + 12;
    this.note(t, m, 0.6, 0, 2.4, 0.14, true);
  }

  /** Swap the level's style; it lands on the next chord boundary (tempo, keys, voices). */
  setStyle(style: MusicStyle): void {
    if (style === this.style && !this.pending) return;
    if (!this.sched) {
      this.style = style; // not started yet: start() builds with it
      this.shift = 0;
      return;
    }
    this.pending = style;
  }

  /** Lantern lit: modulate up a fourth at the next chord and play a rising flourish. */
  lantern(): void {
    this.shift = ((this.shift + 5 + 6) % 12) - 6; // stay within +-6 semitones of home
    this.flourishPending = true;
  }

  /**
   * Lantern reached: a bright chord rolled upward on the grid, in the key the lantern
   * modulated to, so arriving answers the lighting's flourish.
   */
  /**
   * A journey milestone: three soft notes rising high above the mix. It waits a bar so it never
   * lands on a lantern's chord (a lantern reached can be what crossed the milestone).
   */
  unlocked(): void {
    const ctx = this.engine.ctx;
    const sched = this.sched;
    if (!ctx || !sched) return;
    const t0 = sched.quantize(ctx.currentTime + sched.stepDur * 8, 2, 0.01);
    const key = this.root + this.shift;
    const degs = [0, 4, 7];
    degs.forEach((deg, i) => {
      const m = degreeToMidi(key, this.mode, this.chordRoot + deg) + 24;
      this.note(t0 + i * sched.stepDur, m, 0.4, (i - 1) * 0.5, 4, 0.1, true);
    });
  }

  /**
   * A hidden find: a high fifth falling to the third, then the octave above, slow and wide, on
   * the next beat. Softer than a milestone and unlike a lantern's roll, so it reads as its own.
   */
  discovered(): void {
    const ctx = this.engine.ctx;
    const sched = this.sched;
    if (!ctx || !sched) return;
    const t0 = sched.quantize(ctx.currentTime + 0.05, 2, 0.01);
    const key = this.root + this.shift;
    const degs = [4, 2, 7];
    degs.forEach((deg, i) => {
      const m = degreeToMidi(key, this.mode, this.chordRoot + deg) + 24;
      this.note(t0 + i * sched.stepDur * 1.5, m, 0.32, (1 - i) * 0.6, 5, 0.12, true);
    });
  }

  /**
   * A journey's end: a slow roll up the chord to the octave, then the octave and tenth held
   * high and wide. Fuller than a lantern and on a downbeat, so it lands as an arrival.
   */
  arrived(): void {
    const ctx = this.engine.ctx;
    const sched = this.sched;
    if (!ctx || !sched) return;
    const gap = sched.stepDur / 2;
    const t0 = sched.quantize(ctx.currentTime + 0.05, 4, 0.01);
    const key = this.root + this.shift;
    const roll = [0, 2, 4, 7];
    roll.forEach((deg, i) => {
      const m = degreeToMidi(key, this.mode, this.chordRoot + deg) + 12;
      this.note(t0 + i * gap, m, 0.5, (i / (roll.length - 1) - 0.5) * 0.9, 3, 0.13, true);
    });
    const th = t0 + roll.length * gap;
    [7, 9].forEach((deg, i) => {
      const m = degreeToMidi(key, this.mode, this.chordRoot + deg) + 12;
      this.note(th, m, 0.42, i === 0 ? -0.6 : 0.6, 6, 0.12, true);
    });
  }

  /**
   * A flower bursting into colour (`near` 0..1): the scale run up two octaves, quicker and
   * quicker, each note softer than the last, as if thrown into the air. Off the grid's strong
   * beats but in the key, so it belongs to whatever is playing.
   */
  bloomed(near: number, kind = 0): void {
    const ctx = this.engine.ctx;
    const sched = this.sched;
    if (!ctx || !sched) return;
    let t = sched.quantize(ctx.currentTime, 1, 0.01);
    const key = this.root + this.shift;
    const degs = BLOOMS[kind] ?? BLOOMS[0];
    degs.forEach((deg, i) => {
      const m = degreeToMidi(key, this.mode, this.chordRoot + deg) + 12;
      const u = i / (degs.length - 1);
      this.note(t, m, (0.62 - 0.3 * u) * (0.35 + 0.65 * near), (u - 0.5) * 1.1, 3.5, 0.13, true);
      t += sched.stepDur * (0.42 - 0.2 * u);
    });
  }

  /**
   * A month of a year being wound (1..12): one note up the scale for each, from low to high, so
   * a lap round a spool is a slow run that the burst (`bloomed`) then throws into the air.
   */
  monthWound(month: number): void {
    const ctx = this.engine.ctx;
    const sched = this.sched;
    if (!ctx || !sched) return;
    const t = sched.quantize(ctx.currentTime, 1, 0.01);
    const m = degreeToMidi(this.root + this.shift, this.mode, month - 3) + 12;
    this.note(t, m, 0.34 + month * 0.02, Math.sin(month * 0.52) * 0.7, 3, 0.14, true);
    // Each season's first month has the octave under it.
    if (month % 3 === 1) this.note(t, m - 12, 0.3, 0, 3.5, 0.12, false);
  }

  lanternReached(): void {
    const ctx = this.engine.ctx;
    if (!ctx || !this.sched) return;
    const gap = this.sched.stepDur / 4;
    const t0 = this.sched.quantize(ctx.currentTime, 2, 0.01);
    const key = this.root + this.shift;
    const degs = [0, 2, 4, 7, 9];
    degs.forEach((deg, i) => {
      const m = degreeToMidi(key, this.mode, this.chordRoot + deg) + 12;
      this.note(t0 + i * gap, m, 0.55, (i / (degs.length - 1) - 0.5) * 0.8, 3, 0.14, true);
    });
  }

  private tick(): void {
    const ctx = this.engine.ctx;
    if (!ctx || !this.sched || ctx.state !== 'running') return;
    this.sched.advance(ctx.currentTime, LOOKAHEAD, (step, t) => this.onStep(step, t));
  }

  private applyStyle(t: number): void {
    this.style = this.pending!;
    this.pending = null;
    this.shift = 0;
    this.chordIndex = 0;
    // Called from inside advance(): the next step is spaced by the new tempo, so the change is
    // seamless and the quantize grid follows.
    this.sched!.stepDur = eighth(this.style.bpm);
    this.wet.gain.setTargetAtTime(this.style.reverb, t, 1.5);
    this.droneFifthGain.gain.setTargetAtTime(this.style.droneFifth * 0.7, t, 2);
  }

  private applyKey(t: number, immediate = false): void {
    const keys = this.style.keys;
    const k = keys[this.params.dayKey % keys.length];
    this.root = k.root;
    this.mode = k.mode;
    const base = this.root + this.shift;
    const tc = immediate ? 0.01 : 2;
    this.drone.frequency.setTargetAtTime(midiToFreq(base - 24), t, tc);
    this.drone2.frequency.setTargetAtTime(midiToFreq(base - 12), t, tc);
    this.droneFifth.frequency.setTargetAtTime(midiToFreq(base - 5), t, tc);
  }

  private onStep(step: number, t: number): void {
    const p = this.params;
    if (step % STEPS_PER_CHORD === 0) {
      if (this.pending) this.applyStyle(t);
      // Key and mode drift with the time of day; changes land on chord boundaries.
      this.applyKey(t);
      const prog = this.style.progression;
      this.chordRoot = prog[this.chordIndex % prog.length];
      this.chordIndex++;
      // Altitude shifts the voicing: low = close and dark, high = open and airy.
      const spread = p.altitude > 0.55 ? 3 : 2;
      const octave = p.altitude < 0.3 ? -12 : 0;
      const degs = chordDegrees(this.chordRoot, 4, spread);
      const notes = degs.map(
        (d) => degreeToMidi(this.root + this.shift, this.mode, d) - 12 + octave,
      );
      this.pad(t, notes, this.sched!.stepDur * STEPS_PER_CHORD);
      const top = degreeToMidi(this.root + this.shift, this.mode, this.chordRoot + 7) + 12;
      this.shimmer[0].frequency.setTargetAtTime(midiToFreq(top), t, 1);
      this.shimmer[1].frequency.setTargetAtTime(midiToFreq(top + 7), t, 1);
      if (this.flourishPending) {
        this.flourishPending = false;
        const half = this.sched!.stepDur / 2;
        for (let i = 0; i < 6; i++) {
          const m = degreeToMidi(this.root + this.shift, this.mode, this.chordRoot + i * 2) + 12;
          this.note(t + i * half, m, 0.6, (i / 5 - 0.5) * 0.8, 3, 0.12, false);
        }
      }
    } else if (this.style.seasons && step % 4 === 0) {
      // Only the mode turns, on the same tonic, so it may turn on any beat.
      this.applyKey(t);
    }
    if (p.paused) return;
    const s = this.style;
    const dur = this.sched!.stepDur;
    // Sparse ambient notes: rarer off the beat, favouring chord tones.
    const downbeat = step % 4 === 0;
    if (this.rand() < (downbeat ? 0.22 : 0.08) * s.density + p.flow * 0.06) {
      const deg = this.chordRoot + Math.floor(this.rand() * 4) * (this.rand() < 0.7 ? 2 : 1);
      const oct = this.rand() < 0.5 ? 0 : 12;
      const pan = (this.rand() - 0.5) * 1.2;
      const vel = 0.25 + this.rand() * 0.2;
      let at = t;
      if (this.rand() < s.grace) {
        // Ornament: a quick falling grace note from the scale step above.
        const g = degreeToMidi(this.root + this.shift, this.mode, deg + 1) + oct;
        this.note(t, g, vel * 0.6, pan, 1.6, 0.09, false);
        at = t + dur / 2;
      }
      const midi = degreeToMidi(this.root + this.shift, this.mode, deg) + oct;
      this.note(at, midi, vel, pan, 3.2, 0.09, false);
      this.answer(at, deg, oct, vel * 0.66, pan, 3.2, 0.09);
    }
    // Arpeggio layer (gain follows flow via layerBus).
    const arp = s.arp;
    if (arp && p.flow > 0.2) {
      for (let h = 0; h < arp.perStep; h++) {
        const i = (step * arp.perStep + h) % arp.pattern.length;
        const deg = this.chordRoot + arp.pattern[i];
        const midi = degreeToMidi(this.root + this.shift, this.mode, deg) + arp.octave;
        this.pluck(t + (h * dur) / arp.perStep, midi, h === 0 ? 0.6 : 0.4, i % 2 ? 0.3 : -0.3);
      }
    }
    if (s.pulse > 0 && s.beat === 'maqsum') {
      // Maqsum over a bar of eight eighths: dum tek . tek dum . tek . ; soft ka fills join
      // with flow.
      const b = step % 8;
      if (b === 0 || b === 4) this.dum(t);
      if (b === 1 || b === 3 || b === 6) this.tek(t, b === 6 ? 0.8 : 1);
      if (p.flow > 0.35 && (b === 5 || b === 7)) this.tek(t + dur * 0.5, 0.4);
    } else if (s.pulse > 0 && s.beat === 'tende') {
      // The tende over a bar of eight eighths, grouped 3+3+2 (a camel's swaying gait): a deep
      // stroke on each group's first eighth, the first the strongest, a dry rim on the last;
      // the women's hand claps answer on the off groups once the player is in flow.
      const b = step % 8;
      if (b === 0 || b === 3 || b === 6) this.dum(t);
      if (b === 7) this.tek(t, 0.7);
      if (p.flow > 0.3 && (b === 2 || b === 5)) this.clap(t, b === 5 ? 1 : 0.7);
    } else if (s.pulse > 0 && s.beat === 'island') {
      // An island lilt over a bar of eight eighths: a low log drum on 1 and the "and" of 2, a
      // higher one on 4, and a shaker on every eighth (accented off the beat); a second, higher
      // drum answers on the last eighth once the player is in flow.
      const b = step % 8;
      if (b === 0 || b === 3) this.logDrum(t, 150, 1);
      if (b === 6) this.logDrum(t, 215, 0.8);
      if (p.flow > 0.35 && b === 7) this.logDrum(t + dur * 0.5, 260, 0.5);
      this.noiseHit(b % 2 ? t + dur * 0.08 : t, 'highpass', 7500, b % 2 ? 0.03 : 0.016, 0.06);
    } else if (s.pulse > 0 && s.beat === 'bodhran') {
      // A bodhrán over a bar of eight eighths, played with a double-ended tipper: a deep open
      // stroke on 1 and 3 (the hand off the skin), a damped mid stroke on 2 and 4, a light tip
      // on the off eighths; with flow the off tips come in and a triplet roll leads back into
      // the bar, the drum driving the tune on as the player warms to it.
      const b = step % 8;
      if (b === 0 || b === 4) this.bodhran(t, 92, b === 0 ? 1 : 0.85, 0.5);
      else if (b === 2 || b === 6) this.bodhran(t, 150, 0.6, 0.18);
      else if (p.flow > 0.25) this.bodhran(t, 210, 0.3, 0.09);
      if (p.flow > 0.5 && b === 7) {
        this.bodhran(t + dur / 3, 190, 0.28, 0.08);
        this.bodhran(t + (dur * 2) / 3, 170, 0.34, 0.08);
      }
    } else if (s.pulse > 0) {
      // Lo-fi beat over a bar of eight eighths: kick on 1 and the "and" of 3, rim on 2 and 4,
      // swung hats once the player is in flow.
      const b = step % 8;
      if (b === 0 || b === 5) this.kick(t);
      if (b === 2 || b === 6) this.rim(t);
      if (p.flow > 0.3) this.hat(b % 2 ? t + dur * 0.12 : t, b % 2 ? 0.6 : 1);
    }
  }

  /** Slow detuned pad chord: two oscillators per note, long attack and release, into the lowpass. */
  private pad(t: number, notes: number[], dur: number): void {
    const ctx = this.engine.ctx!;
    const { wave, detune, attack, release, level } = this.style.pad;
    for (const n of notes) {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(level, t + attack);
      g.gain.setValueAtTime(level, t + dur);
      g.gain.linearRampToValueAtTime(0, t + dur + release);
      g.connect(this.padFilter);
      let lastOsc: OscillatorNode | null = null;
      for (const det of [-detune, detune]) {
        const o = ctx.createOscillator();
        o.type = wave;
        o.frequency.value = midiToFreq(n);
        o.detune.value = det + (this.rand() - 0.5) * 4;
        o.connect(g);
        o.start(t);
        o.stop(t + dur + release + 0.1);
        lastOsc = o;
      }
      if (lastOsc) lastOsc.onended = () => g.disconnect();
    }
  }

  /** A struck/plucked note in the level's voice. */
  private note(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
    bright: boolean,
  ): void {
    switch (this.style.voices?.[this.params.dayKey] ?? this.style.voice) {
      case 'bell':
        return this.bell(t, midi, vel, pan, dur, level, bright);
      case 'koto':
        return this.koto(t, midi, vel, pan, dur, level);
      case 'guqin':
        return this.guqin(t, midi, vel, pan, dur, level);
      case 'glass':
        return this.glass(t, midi, vel, pan, dur, level);
      case 'oud':
        this.oud(t, midi, vel, pan, dur, level);
        // Risha: a long note now and then trembles under quick re-strikes of the plectrum.
        if (dur > 3 && this.rand() < 0.3) {
          const q = this.sched!.stepDur / 4;
          for (let k = 1; k <= 3; k++) this.oud(t + k * q, midi, vel * 0.45, pan, 0.8, level);
        }
        return;
      case 'guitar':
        return this.guitar(t, midi, vel, pan, dur, level);
      case 'flute':
        return this.flute(t, midi, vel, pan, dur, level);
      case 'panpipe':
        // Siku are played in hocket, two players sharing one tune: each note crosses to the
        // other side of the room.
        this.hocket = -this.hocket;
        return this.panpipe(t, midi, vel, clamp(pan * 0.4 + this.hocket * 0.45, -1, 1), dur, level);
      case 'horn':
        return this.horn(t, midi, vel, pan, dur, level);
      case 'harp':
        // A long note is now and then rolled up into from a fourth and a step below.
        if (dur > 2.5 && this.rand() < 0.25) {
          const q = this.sched!.stepDur / 6;
          this.harp(t, midi - 5, vel * 0.45, pan, dur * 0.5, level);
          this.harp(t + q, midi - 2, vel * 0.55, pan, dur * 0.6, level);
          return this.harp(t + q * 2, midi, vel, pan, dur, level);
        }
        return this.harp(t, midi, vel, pan, dur, level);
      case 'imzad':
        return this.imzad(t, midi, vel, pan, dur, level);
      case 'whistle':
        // Now and then a long note is "cut": a flick of a finger off the hole, a blip a step
        // or two up just as the note speaks (the whistle's grace, its own and not the fall).
        if (dur > 2.5 && this.rand() < 0.3)
          this.whistle(t, midi + 2, vel * 0.5, pan, 0.06, level, false);
        return this.whistle(t, midi, vel, pan, dur, level, true);
      case 'piano':
        // A long note is now and then struck with its octave below, softly, as a left hand would.
        if (dur > 3 && this.rand() < 0.3)
          this.piano(t, midi - 12, vel * 0.45, pan * 0.6, dur, level);
        return this.piano(t, midi, vel, pan, dur, level);
      case 'rhodes':
        // A long note now and then answers itself an octave up, a little later and softer.
        if (dur > 2.5 && this.rand() < 0.3)
          this.rhodes(t + this.sched!.stepDur * 1.5, midi + 12, vel * 0.35, -pan, dur, level);
        return this.rhodes(t, midi, vel, pan, dur, level);
      case 'tongue':
        // A long note now and then has the drum's low tongue hum under it, a fifth and more down.
        if (dur > 2.5 && this.rand() < 0.3)
          this.tongue(t + this.sched!.stepDur * 0.5, midi - 12, vel * 0.4, -pan, dur, level);
        return this.tongue(t, midi, vel, pan, dur, level);
      case 'musicbox':
        // Now and then the comb's next tine up is plucked with it, a hair late.
        if (this.rand() < 0.22) this.musicbox(t + 0.055, midi + 12, vel * 0.4, -pan, dur, level);
        return this.musicbox(t, midi, vel, pan, dur, level);
      case 'dulcimer':
        // The hammer bounces: one or two more, closer and softer, on a long note now and then.
        if (dur > 2.5 && this.rand() < 0.3) {
          this.dulcimer(t + 0.13, midi, vel * 0.5, pan, dur, level);
          this.dulcimer(t + 0.23, midi, vel * 0.3, pan, dur, level);
        }
        return this.dulcimer(t, midi, vel, pan, dur, level);
      case 'kalimba':
        return this.kalimba(t, midi, vel, pan, dur, level);
      case 'crystal':
        return this.crystal(t, midi, vel, pan, dur, level);
      case 'clarinet':
        // A long note now and then starts with a lazy scoop from a step below.
        return this.clarinet(t, midi, vel, pan, dur, level, dur > 2 && this.rand() < 0.35);
      case 'marimba':
        this.marimba(t, midi, vel, pan, level);
        // A long note is rolled: soft quick re-strikes, as a player sustains a wooden bar.
        if (dur > 3 && this.rand() < 0.35) {
          const q = this.sched!.stepDur / 3;
          for (let k = 1; k <= 4; k++)
            this.marimba(t + k * q, midi, vel * (0.5 - k * 0.06), pan, level);
        }
        return;
    }
  }

  /** Pan a voice into the dry bus and the level's reverb send; disconnect it when `src` ends. */
  private out(node: AudioNode, pan: number, src?: AudioScheduledSourceNode): void {
    const pn = this.engine.panner(pan);
    node.connect(pn);
    pn.connect(this.engine.musicBus);
    pn.connect(this.wet);
    if (src) src.onended = () => pn.disconnect();
  }

  /**
   * FM bell: a sine carrier modulated by a sine at a slightly inharmonic ratio, with the
   * modulation index decaying faster than the amplitude, the classic struck-metal shimmer.
   */
  private bell(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
    bright: boolean,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const env = ctx.createGain();
    car.frequency.value = f;
    mod.frequency.value = f * (bright ? 2.0 : 3.01);
    modGain.gain.setValueAtTime(f * (bright ? 1.6 : 2.4) * vel, t);
    modGain.gain.exponentialRampToValueAtTime(f * 0.05 + 1, t + dur * 0.5);
    mod.connect(modGain).connect(car.frequency);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    car.connect(env);
    this.out(env, pan, car);
    car.start(t);
    mod.start(t);
    car.stop(t + dur + 0.05);
    mod.stop(t + dur + 0.05);
  }

  /**
   * Koto: a saw through a resonant lowpass that closes fast, the bright pluck of a silk
   * string. It starts a little sharp and settles, as a plucked string does once the extra
   * tension of the pluck lets go.
   */
  private koto(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const end = t + dur * 0.6;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.detune.setValueAtTime(25, t);
    o.detune.setTargetAtTime(0, t, 0.03);
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.Q.value = 3;
    flt.frequency.setValueAtTime(Math.min(f * 10, 12000), t);
    flt.frequency.exponentialRampToValueAtTime(f * 1.3, t + 0.5);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.6, t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    o.connect(flt).connect(env);
    this.out(env, pan, o);
    o.start(t);
    o.stop(end + 0.05);
  }

  /**
   * Guqin: a soft triangle that slides up into its note from a whole tone below (the
   * player's left hand gliding along the string), then blooms a slow vibrato as it rings.
   */
  private guqin(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const end = t + dur * 1.3;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f * 0.8909, t); // 2^(-2/12)
    o.frequency.exponentialRampToValueAtTime(f, t + 0.14);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5;
    const vibDepth = ctx.createGain();
    vibDepth.gain.setValueAtTime(0, t);
    vibDepth.gain.linearRampToValueAtTime(9, t + 0.9); // cents
    vib.connect(vibDepth).connect(o.detune);
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = Math.min(f * 5, 9000);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 1.3, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    o.connect(flt).connect(env);
    this.out(env, pan, o);
    o.start(t);
    vib.start(t);
    o.stop(end + 0.05);
    vib.stop(end + 0.05);
  }

  /**
   * Glass: FM at an inharmonic 3.5 ratio struck hard and damped within a quarter second, so
   * the attack chimes like a celesta and the long tail rings almost pure, like cold glass.
   */
  private glass(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const end = t + dur * 1.6;
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    car.frequency.value = f;
    mod.frequency.value = f * 3.5;
    modGain.gain.setValueAtTime(f * 0.9 * vel, t);
    modGain.gain.exponentialRampToValueAtTime(f * 0.01 + 1, t + 0.25);
    mod.connect(modGain).connect(car.frequency);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.9, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    car.connect(env);
    this.out(env, pan, car);
    car.start(t);
    mod.start(t);
    car.stop(end + 0.05);
    mod.stop(t + 0.3);
  }

  /**
   * Oud: two saws a few cents apart (a doubled course of strings) through a lowpass that
   * closes fast, darker and shorter than the koto. Fretless, so each note settles from a
   * touch sharp as the finger finds it.
   */
  private oud(t: number, midi: number, vel: number, pan: number, dur: number, level: number): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const end = t + Math.min(dur * 0.55, 1.7);
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.Q.value = 2.2;
    flt.frequency.setValueAtTime(Math.min(f * 8, 9000), t);
    flt.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.35);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.55, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    let lastOsc: OscillatorNode | null = null;
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.setValueAtTime(det + 30, t);
      o.detune.setTargetAtTime(det, t, 0.035);
      o.connect(flt);
      o.start(t);
      o.stop(end + 0.05);
      lastOsc = o;
    }
    flt.connect(env);
    this.out(env, pan, lastOsc ?? undefined);
  }

  /**
   * Desert guitar: a saw and a square an octave apart (the hollow twang of a wound string)
   * through a lowpass that closes slowly, so the note stays bright longer than a koto's. The
   * pick bends it up into pitch from a quarter tone flat, and a long note blooms a wide, slow
   * vibrato, like a hand on the tremolo bar ringing out over a canyon.
   */
  private guitar(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const end = t + Math.min(dur * 0.8, 2.8);
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.Q.value = 1.4;
    flt.frequency.setValueAtTime(Math.min(f * 7, 9000), t);
    flt.frequency.exponentialRampToValueAtTime(f * 1.8, t + 0.9);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.5, t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    const vib = ctx.createOscillator();
    vib.frequency.value = 4.6;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(dur > 1.5 ? 16 : 4, t + 0.8); // cents
    vib.connect(depth);
    for (const [type, mul, gain] of [
      ['sawtooth', 1, 1],
      ['square', 0.5, 0.35],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * mul;
      o.detune.setValueAtTime(-50, t);
      o.detune.setTargetAtTime(0, t, 0.02);
      depth.connect(o.detune);
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(flt);
      o.start(t);
      o.stop(end + 0.05);
    }
    flt.connect(env);
    this.out(env, pan, vib);
    vib.start(t);
    vib.stop(end + 0.05);
  }

  /**
   * Bamboo flute: a sine with a soft triangle under it (a flute is nearly a pure tone) and a
   * breath of band-passed noise riding on the pitch, loudest in the chiff as the note speaks.
   * It swells in rather than striking, bends up into pitch from a little flat (the player
   * shading the hole open), and a held note blooms a slow vibrato.
   */
  private flute(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(dur * 0.9, 3.6);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.55, t + 0.09);
    env.gain.linearRampToValueAtTime(level * vel * 0.4, t + len * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.1;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(0, t + 0.35);
    depth.gain.linearRampToValueAtTime(len > 1.2 ? 14 : 5, t + 1.1); // cents
    vib.connect(depth);
    for (const [type, gain] of [
      ['sine', 1],
      ['triangle', 0.22],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.setValueAtTime(-35, t);
      o.detune.setTargetAtTime(0, t, 0.06);
      depth.connect(o.detune);
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(env);
      o.start(t);
      o.stop(end + 0.05);
    }
    // Breath: noise on the note's pitch, a puff at the start and a whisper under the tone.
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    src.loop = true; // the buffer is shorter than a long note
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(f * 2, 8000);
    bp.Q.value = 1.6;
    const breath = ctx.createGain();
    breath.gain.setValueAtTime(0, t);
    breath.gain.linearRampToValueAtTime(level * vel * 0.5, t + 0.04);
    breath.gain.exponentialRampToValueAtTime(level * vel * 0.08, t + 0.3);
    breath.gain.exponentialRampToValueAtTime(0.0001, end);
    src.connect(bp).connect(breath).connect(env);
    src.start(t, this.rand() * 1.5, len + 0.1);
    this.out(env, pan, src);
    vib.start(t);
    vib.stop(end + 0.05);
  }

  /**
   * Panpipe (siku): a stopped cane pipe, so a sine with the odd harmonics a closed tube gives
   * (a soft third and a whisper of the fifth) and a lot of breath: a puff of band-passed noise
   * as the note speaks, then a hiss under the tone. No bend and no vibrato (the pipe is fixed;
   * the player shapes only the breath): it swells a little after the chiff and the pitch sags a
   * hair as the breath runs out.
   */
  private panpipe(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur * 0.85, 0.6), 3.2);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.42, t + 0.03);
    env.gain.linearRampToValueAtTime(level * vel * 0.34, t + 0.14);
    env.gain.linearRampToValueAtTime(level * vel * 0.4, t + Math.min(0.6, len * 0.4));
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    for (const [ratio, gain] of [
      [1, 1],
      [3, 0.16],
      [5, 0.04],
    ] as const) {
      if (f * ratio > 12000) continue;
      const o = ctx.createOscillator();
      o.frequency.value = f * ratio;
      o.detune.setValueAtTime(0, t);
      o.detune.linearRampToValueAtTime(-9, end);
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(env);
      o.start(t);
      o.stop(end + 0.05);
    }
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(f * 2.5, 9000);
    bp.Q.value = 0.9;
    const breath = ctx.createGain();
    breath.gain.setValueAtTime(0, t);
    breath.gain.linearRampToValueAtTime(level * vel * 0.9, t + 0.025);
    breath.gain.exponentialRampToValueAtTime(level * vel * 0.16, t + 0.18);
    breath.gain.exponentialRampToValueAtTime(0.0001, end);
    src.connect(bp).connect(breath).connect(env);
    src.start(t, this.rand() * 1.5, len + 0.1);
    this.out(env, pan, src);
  }

  /**
   * Imzad: a one-string fiddle bowed with a horsehair bow over a gourd. Two sawtooths a hair
   * apart (the bow never draws one clean tone) through the gourd's two body resonances and a
   * soft lowpass; the bow swells the note in rather than striking it. The player slides up
   * into each note from a third of a semitone flat, and a long note blooms a quick, narrow
   * vibrato. Bow hiss rides on top, strongest as the note speaks.
   */
  private imzad(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur * 0.8, 0.7), 3.4);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.3, t + 0.16);
    env.gain.linearRampToValueAtTime(level * vel * 0.24, t + Math.min(0.7, len * 0.5));
    env.gain.setValueAtTime(level * vel * 0.24, end - 0.3);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.min(f * 6, 5200);
    lp.Q.value = 0.7;
    const body1 = ctx.createBiquadFilter();
    body1.type = 'peaking';
    body1.frequency.value = 480;
    body1.Q.value = 1.4;
    body1.gain.value = 7;
    const body2 = ctx.createBiquadFilter();
    body2.type = 'peaking';
    body2.frequency.value = 1550;
    body2.Q.value = 2;
    body2.gain.value = 5;
    lp.connect(body1).connect(body2).connect(env);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.8;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(0, t + 0.4);
    depth.gain.linearRampToValueAtTime(len > 1.2 ? 16 : 6, t + 1); // cents
    vib.connect(depth);
    for (const det of [-4, 4]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.setValueAtTime(det - 33, t);
      o.detune.setTargetAtTime(det, t, 0.07);
      depth.connect(o.detune);
      o.connect(lp);
      o.start(t);
      o.stop(end + 0.05);
    }
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = Math.min(f * 5, 9000);
    hp.Q.value = 0.8;
    const hiss = ctx.createGain();
    hiss.gain.setValueAtTime(0, t);
    hiss.gain.linearRampToValueAtTime(level * vel * 0.12, t + 0.06);
    hiss.gain.exponentialRampToValueAtTime(level * vel * 0.03, t + 0.4);
    hiss.gain.exponentialRampToValueAtTime(0.0001, end);
    src.connect(hp).connect(hiss).connect(env);
    src.start(t, this.rand() * 1.5, len + 0.1);
    this.out(env, pan, src);
    vib.start(t);
    vib.stop(end + 0.05);
  }

  /**
   * Tin whistle: a fipple flute, an open tube, so a nearly pure sine with a light second and
   * third harmonic, brighter as it climbs; a chiff of breath noise as the note speaks; it
   * slides up into a long note from a little flat (the finger rolled off the hole), and a
   * slow, late vibrato from the breath blooms on the long ones. `slide` = false for a cut.
   */
  private whistle(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
    slide: boolean,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur * 0.8, 0.07), 3);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.36, t + 0.02);
    env.gain.linearRampToValueAtTime(level * vel * 0.3, t + Math.min(0.2, len * 0.6));
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.2;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(0, t + Math.min(0.6, len * 0.5));
    depth.gain.linearRampToValueAtTime(len > 1.4 ? 14 : 0, t + Math.min(1.4, len)); // cents
    vib.connect(depth);
    // Higher notes are overblown: a touch more edge in the harmonics.
    const bright = Math.min(Math.max((midi - 72) / 12, 0), 1);
    for (const [ratio, gain] of [
      [1, 1],
      [2, 0.12 + 0.08 * bright],
      [3, 0.06 + 0.06 * bright],
    ] as const) {
      if (f * ratio > 12000) continue;
      const o = ctx.createOscillator();
      o.frequency.value = f * ratio;
      o.detune.setValueAtTime(slide && len > 0.8 ? -45 : 0, t);
      o.detune.setTargetAtTime(0, t, 0.05);
      depth.connect(o.detune);
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(env);
      o.start(t);
      o.stop(end + 0.05);
    }
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(f * 3, 9500);
    bp.Q.value = 1.1;
    const breath = ctx.createGain();
    breath.gain.setValueAtTime(0, t);
    breath.gain.linearRampToValueAtTime(level * vel * 0.5, t + 0.012);
    breath.gain.exponentialRampToValueAtTime(level * vel * 0.05, t + 0.1);
    breath.gain.exponentialRampToValueAtTime(0.0001, end);
    src.connect(bp).connect(breath).connect(env);
    src.start(t, this.rand() * 1.5, len + 0.1);
    this.out(env, pan, src);
    vib.start(t);
    vib.stop(end + 0.05);
  }

  /**
   * Marimba: a wooden bar under its resonator tube. A sine at the pitch with the bar's tuned
   * fourth harmonic and an inharmonic ~9.9x overtone that dies within a few tens of ms (the
   * mallet's knock), all short: wood rings for a second, not like metal.
   */
  private marimba(t: number, midi: number, vel: number, pan: number, level: number): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const env = ctx.createGain();
    env.gain.value = 1;
    let firstOsc: OscillatorNode | null = null;
    for (const [ratio, gain, decay] of [
      [1, 1, 1.1],
      [4, 0.28, 0.25],
      [9.9, 0.12, 0.05],
    ] as const) {
      if (f * ratio > 12000) continue;
      const o = ctx.createOscillator();
      o.frequency.value = f * ratio;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(level * vel * gain * 1.1, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(env);
      o.start(t);
      o.stop(t + decay + 0.05);
      firstOsc ??= o; // fundamental has the longest decay (1.1 s)
    }
    this.out(env, pan, firstOsc ?? undefined);
  }

  /**
   * Crystal: a glass harmonica, the rim of a wet glass bowl under a finger. A pure sine that
   * swells in over a quarter of a second (bowed, never struck), a soft octave and a faint
   * twelfth that bloom a little later (the rim catching), and a slow tremolo as the bowl
   * turns, beating against a twin a cent or two apart. It lets go slowly, ringing on into
   * the reverb.
   */
  private crystal(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur * 1.3, 2), 7);
    const swell = Math.min(0.25 + dur * 0.05, 0.6);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.7, t + swell);
    env.gain.setTargetAtTime(level * vel * 0.45, t + swell, len * 0.25);
    env.gain.setTargetAtTime(0.0001, t + len * 0.55, len * 0.15);
    // The bowl's slow turn: a few hertz of tremolo on a gain after the envelope, so it scales
    // with the note and dies with it.
    const am = ctx.createGain();
    am.gain.value = 1;
    const trem = ctx.createOscillator();
    const tremGain = ctx.createGain();
    trem.frequency.value = 4.2 + this.rand() * 1.2;
    tremGain.gain.value = 0.14;
    trem.connect(tremGain).connect(am.gain);
    env.connect(am);
    let lastOsc: OscillatorNode | null = null;
    for (const [ratio, gain, cents, bloom] of [
      [1, 0.6, -1.5, 0],
      [1, 0.6, 1.5, 0],
      [2, 0.18, 0, 0.12],
      [3, 0.05, 0, 0.2],
    ] as const) {
      if (f * ratio > 12000) continue;
      const o = ctx.createOscillator();
      o.frequency.value = f * ratio;
      o.detune.value = cents;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + swell + bloom);
      o.connect(g).connect(env);
      o.start(t);
      o.stop(end + 0.1);
      lastOsc = o;
    }
    this.out(am, pan, lastOsc ?? undefined);
    trem.start(t);
    trem.stop(end + 0.1);
  }

  /**
   * Electric piano: a tine struck by a felt hammer. A sine modulated at its own pitch gives the
   * body, its index falling fast so a harder note barks and then mellows; a quiet, quickly
   * dying modulator far above is the tine's ping. The sound drifts slowly from side to side, as
   * the old instrument's tremolo did.
   */
  private rhodes(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur * 1.4, 2.2), 7);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.85, t + 0.008);
    env.gain.exponentialRampToValueAtTime(level * vel * 0.34, t + 0.7);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    const car = ctx.createOscillator();
    car.frequency.value = f;
    car.connect(env);
    const oscs: OscillatorNode[] = [car];
    for (const [ratio, depth, fall] of [
      [1, 0.9, 0.9],
      [14, 0.22, 0.09],
    ] as const) {
      if (f * ratio > 12000) continue;
      const mod = ctx.createOscillator();
      const g = ctx.createGain();
      mod.frequency.value = f * ratio;
      g.gain.setValueAtTime(f * depth * vel * 1.4, t);
      g.gain.setTargetAtTime(f * depth * 0.12, t, fall);
      mod.connect(g).connect(car.frequency);
      oscs.push(mod);
    }
    const am = ctx.createGain();
    const trem = ctx.createOscillator();
    const tremGain = ctx.createGain();
    trem.frequency.value = 1.6 + this.rand() * 0.8;
    tremGain.gain.value = 0.16;
    trem.connect(tremGain).connect(am.gain);
    env.connect(am);
    oscs.push(trem);
    this.out(am, pan, car);
    for (const o of oscs) {
      o.start(t);
      o.stop(end + 0.05);
    }
  }

  /**
   * Music box: a steel tine plucked by a pin on the drum. A tine held at one end sounds its note
   * and, very faintly, partials far too high to belong to it (6.3 and 17.5 times), which is what
   * makes it a music box and not a bell; the pin's tick comes a moment before.
   */
  private musicbox(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur * 1.1, 1.5), 4.2);
    const mix = ctx.createGain();
    let last: OscillatorNode | null = null;
    for (const [ratio, gain, ring] of [
      [17.55, 0.03, 0.04],
      [6.27, 0.09, 0.16],
      [2, 0.16, 0.5],
      [1, 1, 1],
    ] as const) {
      if (f * ratio > 13000) continue;
      const o = ctx.createOscillator();
      const env = ctx.createGain();
      o.frequency.value = f * ratio;
      // No two tines of an old comb are quite in tune.
      o.detune.value = ((midi * 37) % 9) - 4;
      const end = t + len * ring;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level * vel * gain * 0.85, t + 0.003);
      env.gain.exponentialRampToValueAtTime(level * vel * gain * 0.3, t + len * ring * 0.22);
      env.gain.exponentialRampToValueAtTime(0.0001, end);
      o.connect(env).connect(mix);
      o.start(t);
      o.stop(end + 0.05);
      last = o;
    }
    this.out(mix, pan, last ?? undefined);
  }

  /**
   * Hammered dulcimer: a course of two wire strings a few cents apart, beating slowly against
   * each other; bright at the strike (thin triangles and their upper partials, which die first),
   * round after; and the small knock of the hammer on the bridge.
   */
  private dulcimer(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur, 1.4), 3.6);
    const mix = ctx.createGain();
    let last: OscillatorNode | null = null;
    for (const [ratio, cents, gain, ring, wave] of [
      [4.02, 2, 0.1, 0.14, 'sine'],
      [3.005, -3, 0.16, 0.3, 'sine'],
      [1, -4.5, 0.55, 0.9, 'triangle'],
      [1, 4.5, 0.55, 1, 'triangle'],
    ] as const) {
      if (f * ratio > 12000) continue;
      const o = ctx.createOscillator();
      const env = ctx.createGain();
      o.type = wave;
      o.frequency.value = f * ratio;
      o.detune.value = cents;
      const end = t + len * ring;
      const peak = level * vel * gain;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(peak, t + 0.004);
      env.gain.exponentialRampToValueAtTime(peak * 0.34, t + len * ring * 0.16);
      env.gain.exponentialRampToValueAtTime(0.0001, end);
      o.connect(env).connect(mix);
      o.start(t);
      o.stop(end + 0.05);
      last = o;
    }
    const knock = ctx.createOscillator();
    const kg = ctx.createGain();
    knock.frequency.setValueAtTime(420, t);
    knock.frequency.exponentialRampToValueAtTime(170, t + 0.03);
    kg.gain.setValueAtTime(level * vel * 0.3, t);
    kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    knock.connect(kg).connect(mix);
    knock.start(t);
    knock.stop(t + 0.06);
    this.out(mix, pan, last ?? undefined);
  }

  /**
   * Kalimba: a steel tine plucked by a thumb over a hollow gourd. Nearly a pure tone, with one
   * high partial far off the harmonic series (a bar clamped at one end) that is gone at once,
   * the thumb's soft thud, and a slow swell of loudness as the holes are covered and opened.
   */
  private kalimba(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur, 1.2), 3.4) * (midi > 84 ? 0.75 : 1);
    const mix = ctx.createGain();
    const wah = ctx.createOscillator();
    const depth = ctx.createGain();
    wah.frequency.value = 3.6 + this.rand() * 0.8;
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(0.16, t + 0.5);
    wah.connect(depth).connect(mix.gain);
    wah.start(t);
    wah.stop(t + len + 0.05);
    let last: OscillatorNode = wah;
    for (const [ratio, gain, ring, wave] of [
      [6.27, 0.12, 0.05, 'sine'],
      [2.005, 0.16, 0.4, 'sine'],
      [1, 1, 1, 'sine'],
      [1.002, 0.24, 0.5, 'triangle'],
    ] as const) {
      if (f * ratio > 12000) continue;
      const o = ctx.createOscillator();
      const env = ctx.createGain();
      o.type = wave;
      o.frequency.value = f * ratio;
      const peak = level * vel * gain * 1.15;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(peak, t + 0.003);
      env.gain.exponentialRampToValueAtTime(peak * 0.4, t + len * ring * 0.22);
      env.gain.exponentialRampToValueAtTime(0.0001, t + len * ring);
      o.connect(env).connect(mix);
      o.start(t);
      o.stop(t + len * ring + 0.05);
      last = o;
    }
    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.frequency.setValueAtTime(230, t);
    thud.frequency.exponentialRampToValueAtTime(95, t + 0.05);
    tg.gain.setValueAtTime(level * vel * 0.45, t);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    thud.connect(tg).connect(mix);
    thud.start(t);
    thud.stop(t + 0.08);
    this.out(mix, pan, last);
  }

  /**
   * Steel tongue drum under water: a cut tongue of steel sounds its note, its octave and the
   * twelfth over it, nothing else, each dying sooner than the one below. A soft mallet starts
   * them round, the pitch springs up into place as a drop's does, and the water makes the ring
   * waver slowly.
   */
  private tongue(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur * 1.5, 2.4), 7);
    const mix = ctx.createGain();
    const wave = ctx.createOscillator();
    const depth = ctx.createGain();
    wave.frequency.value = 0.9 + this.rand() * 0.7;
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(11, t + 0.9); // cents
    wave.connect(depth);
    let last: OscillatorNode | null = null;
    for (const [ratio, gain, ring] of [
      [3, 0.13, 0.3],
      [2, 0.34, 0.6],
      [1, 1, 1],
    ] as const) {
      if (f * ratio > 9000) continue;
      const o = ctx.createOscillator();
      const env = ctx.createGain();
      o.frequency.value = f * ratio;
      o.detune.setValueAtTime(-70, t);
      o.detune.setTargetAtTime(0, t, 0.022);
      depth.connect(o.detune);
      const end = t + len * ring;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(level * vel * gain * 0.95, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, end);
      o.connect(env).connect(mix);
      o.start(t);
      o.stop(end + 0.05);
      last = o;
    }
    wave.start(t);
    wave.stop(t + len + 0.1);
    this.out(mix, pan, last ?? undefined);
  }

  /**
   * Clarinet, low in its chalumeau register: a square wave (a closed pipe's odd harmonics)
   * through a lowpass that opens as the note speaks and settles darker, a sine under it for
   * body, and a breath of noise at the start. It swells in over a tenth of a second, `scoop`
   * slides it up from a step below (the bluesy smear), and a held note blooms a slow, wide
   * vibrato. It lets go gently.
   */
  private clarinet(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
    scoop: boolean,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur * 0.9, 0.5), 4);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.5, t + 0.1);
    env.gain.linearRampToValueAtTime(level * vel * 0.38, t + len * 0.7);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(Math.min(f * 2, 6000), t);
    lp.frequency.linearRampToValueAtTime(Math.min(f * 5, 9000), t + 0.12);
    lp.frequency.setTargetAtTime(Math.min(f * 3, 7000), t + 0.12, 0.4);
    lp.connect(env);
    const vib = ctx.createOscillator();
    vib.frequency.value = 4.6;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(0, t + 0.5);
    depth.gain.linearRampToValueAtTime(len > 1.5 ? 16 : 4, t + 1.4); // cents
    vib.connect(depth);
    let lastOsc: OscillatorNode | null = null;
    for (const [type, gain] of [
      ['square', 0.32],
      ['sine', 0.7],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      // The scoop: up from a whole tone below over a fifth of a second; else a hair flat.
      o.detune.setValueAtTime(scoop ? -200 : -18, t);
      o.detune.setTargetAtTime(0, t + (scoop ? 0.02 : 0), scoop ? 0.07 : 0.04);
      depth.connect(o.detune);
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(lp);
      o.start(t);
      o.stop(end + 0.05);
      lastOsc = o;
    }
    // Breath: a puff of noise as the reed speaks.
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(f * 3, 8000);
    bp.Q.value = 1.2;
    const breath = ctx.createGain();
    breath.gain.setValueAtTime(0, t);
    breath.gain.linearRampToValueAtTime(level * vel * 0.25, t + 0.03);
    breath.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    src.connect(bp).connect(breath).connect(env);
    src.start(t, this.rand() * 1.5, 0.35);
    this.out(env, pan, lastOsc ?? undefined);
    vib.start(t);
    vib.stop(end + 0.05);
  }

  /**
   * Felt piano: two sines a few cents apart (a piano's paired strings beating slowly) with a
   * soft second and third partial that die away first, a quick felt thump at the strike (a
   * short lowpassed noise-free triangle blip an octave up), and a lowpass that starts bright
   * and closes as the note rings, so each note is round and a little muffled, like a piano
   * with its felt down, heard through a wall.
   */
  private piano(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur * 1.1, 1.6), 5.5);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.75, t + 0.005);
    env.gain.exponentialRampToValueAtTime(level * vel * 0.3, t + 0.5);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.5;
    lp.frequency.setValueAtTime(Math.min(f * 7, 9000), t);
    lp.frequency.exponentialRampToValueAtTime(Math.min(f * 2.5, 6000), t + 0.8);
    lp.connect(env);
    let lastOsc: OscillatorNode | null = null;
    for (const [type, ratio, gain, cents, decay] of [
      ['sine', 1, 0.8, -2.5, 1],
      ['sine', 1, 0.8, 2.5, 1],
      ['triangle', 2, 0.22, 0, 0.35],
      ['sine', 3, 0.08, 0, 0.2],
      ['triangle', 4, 0.12, 0, 0.03],
    ] as const) {
      if (f * ratio > 12000) continue;
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * ratio;
      o.detune.value = cents;
      const g = ctx.createGain();
      const stop = t + Math.max(len * decay, 0.06);
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, stop);
      o.connect(g).connect(lp);
      o.start(t);
      o.stop(stop + 0.05);
      if (decay === 1) lastOsc = o;
    }
    this.out(env, pan, lastOsc ?? undefined);
  }

  /**
   * Harp: a plucked triangle with a sine an octave up and a soft fifth above that, through a
   * lowpass that starts bright and closes as the string rings, so the pluck is warm and round
   * (felt, not wire). It rings long and fades slowly, like a leaf settling.
   */
  private harp(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur * 0.9, 1.4), 4.5);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.7, t + 0.004);
    env.gain.exponentialRampToValueAtTime(level * vel * 0.25, t + 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.6;
    lp.frequency.setValueAtTime(Math.min(f * 8, 10000), t);
    lp.frequency.exponentialRampToValueAtTime(Math.min(f * 2.2, 8000), t + 0.6);
    lp.connect(env);
    let lastOsc: OscillatorNode | null = null;
    for (const [type, ratio, gain] of [
      ['triangle', 1, 1],
      ['sine', 2, 0.35],
      ['sine', 3, 0.12],
    ] as const) {
      if (f * ratio > 12000) continue;
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * ratio;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(lp);
      o.start(t);
      o.stop(end + 0.05);
      lastOsc = o;
    }
    this.out(env, pan, lastOsc ?? undefined);
  }

  /**
   * Distant horn: two sawtooths a few cents apart through a lowpass that swells open as the
   * note speaks and closes again as it fades, so it blooms rather than strikes, like a horn
   * heard across water. It slides up into pitch from a little flat; a long note gains a slow,
   * shallow vibrato. Kept dark (the filter never opens past a few harmonics): vast, not brassy.
   */
  private horn(
    t: number,
    midi: number,
    vel: number,
    pan: number,
    dur: number,
    level: number,
  ): void {
    const ctx = this.engine.ctx!;
    const f = midiToFreq(midi);
    const len = Math.min(Math.max(dur * 0.95, 1.2), 5);
    const end = t + len;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level * vel * 0.42, t + 0.35);
    env.gain.linearRampToValueAtTime(level * vel * 0.32, t + len * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(f * 1.2, t);
    lp.frequency.linearRampToValueAtTime(Math.min(f * 3.6, 6000), t + 0.5);
    lp.frequency.exponentialRampToValueAtTime(Math.min(f * 1.6, 6000), end);
    const vib = ctx.createOscillator();
    vib.frequency.value = 4.3;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(0, t + 0.6);
    depth.gain.linearRampToValueAtTime(len > 2 ? 9 : 3, t + 1.6); // cents
    vib.connect(depth);
    for (const cents of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.setValueAtTime(cents - 40, t);
      o.detune.setTargetAtTime(cents, t, 0.08);
      depth.connect(o.detune);
      o.connect(lp);
      o.start(t);
      o.stop(end + 0.05);
    }
    lp.connect(env);
    this.out(env, pan, vib);
    vib.start(t);
    vib.stop(end + 0.05);
  }

  /** Log drum: a hollow wooden tock that drops a little in pitch. */
  private logDrum(t: number, pitch: number, vel: number): void {
    const ctx = this.engine.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(pitch * 1.25, t);
    o.frequency.exponentialRampToValueAtTime(pitch, t + 0.05);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.22 * vel, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(env).connect(this.pulseBus);
    o.onended = () => env.disconnect();
    o.start(t);
    o.stop(t + 0.32);
  }

  /** Frame drum "dum": a deep, short boom from the skin's centre. */
  private dum(t: number): void {
    const ctx = this.engine.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(125, t);
    o.frequency.exponentialRampToValueAtTime(58, t + 0.22);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.32, t + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(env).connect(this.pulseBus);
    o.onended = () => env.disconnect();
    o.start(t);
    o.stop(t + 0.55);
    this.noiseHit(t, 'lowpass', 500, 0.05, 0.08);
  }

  /** Hand clap: two quick bursts of band-passed noise (palms never meet quite at once). */
  private clap(t: number, vel: number): void {
    this.noiseHit(t, 'bandpass', 1300, 0.06 * vel, 0.05);
    this.noiseHit(t + 0.012, 'bandpass', 1650, 0.05 * vel, 0.08);
  }

  /**
   * Bodhrán stroke: a goatskin frame drum. A sine that drops quickly from its pitch (the skin
   * settling) with a slap of low noise; `ring` is how long the open skin sounds (the hand
   * behind it damps the mid and tip strokes).
   */
  private bodhran(t: number, pitch: number, vel: number, ring: number): void {
    const ctx = this.engine.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(pitch * 1.5, t);
    o.frequency.exponentialRampToValueAtTime(pitch, t + 0.04);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.28 * vel, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, t + ring);
    o.connect(env).connect(this.pulseBus);
    o.onended = () => env.disconnect();
    o.start(t);
    o.stop(t + ring + 0.05);
    this.noiseHit(t, 'lowpass', 900 + pitch * 4, 0.05 * vel, 0.05);
  }

  /** Frame drum "tek": a dry slap at the rim. */
  private tek(t: number, vel: number): void {
    this.noiseHit(t, 'bandpass', 3300, 0.075 * vel, 0.06);
  }

  /** Soft plucked note for the arpeggio layer: triangle through a closing lowpass. */
  private pluck(t: number, midi: number, vel: number, pan: number): void {
    const ctx = this.engine.ctx!;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = midiToFreq(midi);
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(3200, t);
    flt.frequency.exponentialRampToValueAtTime(500, t + 0.4);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.05 * vel, t + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    const pn = this.engine.panner(pan);
    o.connect(flt).connect(env).connect(pn).connect(this.layerBus);
    o.onended = () => pn.disconnect();
    o.start(t);
    o.stop(t + 0.75);
  }

  /** Soft kick: a sine dropping from 110 to 42 Hz, more felt than heard. */
  private kick(t: number): void {
    const ctx = this.engine.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.35, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(env).connect(this.pulseBus);
    o.onended = () => env.disconnect();
    o.start(t);
    o.stop(t + 0.45);
  }

  /** Rim/snare: band-passed noise, short and dusty. */
  private rim(t: number): void {
    this.noiseHit(t, 'bandpass', 1700, 0.09, 0.12);
  }

  private hat(t: number, vel: number): void {
    this.noiseHit(t, 'highpass', 6500, 0.025 * vel, 0.045);
  }

  private noiseHit(
    t: number,
    type: BiquadFilterType,
    freq: number,
    level: number,
    len: number,
  ): void {
    const ctx = this.engine.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    const flt = ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.value = freq;
    const env = ctx.createGain();
    env.gain.setValueAtTime(level, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(flt).connect(env).connect(this.pulseBus);
    src.onended = () => env.disconnect();
    src.start(t, this.rand() * 1.5, len + 0.02);
  }
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
