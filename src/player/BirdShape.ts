/**
 * The measurements a bird is built from. Every species shares one rig (body, head, two wings of
 * arm + hand + five primaries, a tail of feathers), so the pose and wingbeat code in `Bird`
 * drives them all; a species is just different numbers here. Units are the bird's local frame
 * before `scale` (+z forward, +y up, +x the left wing). Pure data.
 */
export type Vec3 = readonly [number, number, number];
/** (span, chord) outline points, sorted by span. */
export type Outline = readonly (readonly [number, number])[];
/** One primary: pivot on the hand (span, chord), fan angle (rad back), length. */
export type Primary = readonly [number, number, number, number];

/** A tapered rod along the leading edge. */
export interface EdgeRod {
  readonly length: number;
  readonly r0: number;
  readonly r1: number;
  readonly pos: Vec3;
}

export interface BirdShape {
  readonly scale: number;
  readonly torso: {
    /** Lathe profile tail to neck: (radius, position along the body). */
    readonly profile: Outline;
    /** The back is squashed to this over a fuller belly. */
    readonly flatBack: number;
    /** Rump lift toward the tail. */
    readonly rump: number;
    readonly widen: number;
    /** Where a long neck begins (it takes the throat colour), or null for none. */
    readonly neck: number | null;
  };
  readonly head: {
    readonly pos: Vec3;
    readonly skull: { readonly r: number; readonly scale: Vec3; readonly z: number };
    /** The cap's lower edge: its height over the eye, and how far it falls down the nape (the
     *  Tern's dark cap runs down the back of the head; the Crane's red is a crown patch). */
    readonly cap: { readonly edge: number; readonly nape: number };
    readonly eye: { readonly r: number; readonly pos: Vec3 };
    readonly bill: {
      readonly r: number;
      readonly length: number;
      readonly pos: Vec3;
      /** Dip of the tip below straight ahead (rad). */
      readonly droop: number;
    };
    /** A crest swept back off the nape (the Tern's), or none. */
    readonly crest: {
      readonly r: number;
      readonly length: number;
      readonly pos: Vec3;
      readonly tilt: number;
    } | null;
  };
  readonly feet: { readonly r: number; readonly length: number; readonly pos: Vec3 };
  readonly tail: {
    readonly pos: Vec3;
    readonly count: number;
    /** Centre feather length; outer feathers add `spread`, and the outermost pair `streamer`. */
    readonly length: number;
    readonly spread: number;
    readonly streamer: number;
    readonly width: number;
    /** How much narrower the streamers are than the centre feathers (0..1). */
    readonly streamerNarrow: number;
  };
  readonly wing: {
    readonly shoulder: Vec3;
    /** Arm span: where the elbow (wrist joint) sits. */
    readonly arm: number;
    readonly armLead: Outline;
    readonly armTrail: Outline;
    readonly covertLead: Outline;
    readonly covertTrail: Outline;
    /** Airfoil arch: leading edge z at the shoulder, its slope along the span, chord, height. */
    readonly arch: {
      readonly lead: number;
      readonly slope: number;
      readonly chord: number;
      readonly height: number;
    };
    readonly armEdge: EdgeRod;
    readonly wrist: { readonly r: number; readonly pos: Vec3 };
    /** Hand span: the arch flattens out to nothing at the tip. */
    readonly hand: number;
    readonly handLead: Outline;
    readonly handTrail: Outline;
    readonly handEdge: EdgeRod & { readonly tilt: number };
    readonly primaries: readonly Primary[];
    readonly primaryWidth: number;
    /** Fan angle the primaries collapse toward when tucked. */
    readonly fold: number;
    readonly fairing: { readonly scale: Vec3; readonly pos: Vec3 };
    /** Extra sweep of the hand in a glide (rad): swallows glide with their wings swept back. */
    readonly glideSweep: number;
  };
}

/** The Tern: a pale seabird with long, gull-like wings and a forked tail. (The original bird.) */
export const TERN_SHAPE: BirdShape = {
  scale: 1.35,
  torso: {
    profile: [
      [0.015, -0.6],
      [0.06, -0.5],
      [0.1, -0.36],
      [0.148, -0.2],
      [0.185, -0.04],
      [0.19, 0.08],
      [0.17, 0.2],
      [0.13, 0.29],
      [0.1, 0.36],
      [0.095, 0.42],
      [0.04, 0.47],
    ],
    flatBack: 0.7,
    rump: 0.04,
    widen: 1.06,
    neck: null,
  },
  head: {
    pos: [0, 0.06, 0.36],
    skull: { r: 0.13, scale: [0.86, 0.86, 1.25], z: 0.14 },
    cap: { edge: 0.012, nape: 0.35 },
    eye: { r: 0.024, pos: [0.093, 0.004, 0.21] },
    bill: { r: 0.036, length: 0.26, pos: [0, -0.012, 0.39], droop: 0.08 },
    crest: { r: 0.075, length: 0.2, pos: [0, 0.05, -0.02], tilt: 0.25 },
  },
  feet: { r: 0.018, length: 0.13, pos: [0.045, -0.095, -0.38] },
  tail: {
    pos: [0, 0.02, -0.5],
    count: 6,
    length: 0.32,
    spread: 0.12,
    streamer: 0.18,
    width: 0.11,
    streamerNarrow: 0.4,
  },
  wing: {
    shoulder: [0.1, 0.07, 0.08],
    arm: 0.62,
    armLead: [
      [0, 0.17],
      [0.62, 0.13],
    ],
    armTrail: [
      [0, -0.26],
      [0.09, -0.23],
      [0.18, -0.27],
      [0.27, -0.21],
      [0.36, -0.25],
      [0.45, -0.18],
      [0.53, -0.22],
      [0.62, -0.15],
    ],
    covertLead: [
      [0, 0.15],
      [0.6, 0.12],
    ],
    covertTrail: [
      [0, -0.1],
      [0.05, -0.12],
      [0.13, -0.07],
      [0.21, -0.11],
      [0.29, -0.06],
      [0.37, -0.1],
      [0.45, -0.05],
      [0.52, -0.08],
      [0.6, -0.04],
    ],
    arch: { lead: 0.17, slope: 0.065, chord: 0.42, height: 0.045 },
    armEdge: { length: 0.6, r0: 0.045, r1: 0.03, pos: [0.04, 0.028, 0.12] },
    wrist: { r: 0.032, pos: [0, 0.028, 0.11] },
    hand: 0.38,
    handLead: [
      [-0.06, 0.13],
      [0.3, 0.08],
      [0.38, 0.02],
    ],
    handTrail: [
      [-0.06, -0.16],
      [0.14, -0.13],
      [0.3, -0.07],
      [0.38, 0.02],
    ],
    handEdge: { length: 0.36, r0: 0.03, r1: 0.01, pos: [0, 0.026, 0.1], tilt: -0.07 },
    primaries: [
      [0.32, 0.05, 0.08, 0.6],
      [0.25, 0.01, 0.19, 0.58],
      [0.18, -0.03, 0.3, 0.54],
      [0.11, -0.07, 0.41, 0.49],
      [0.04, -0.11, 0.52, 0.44],
    ],
    primaryWidth: 0.15,
    fold: 0.35,
    fairing: { scale: [0.16, 0.05, 0.21], pos: [0.05, -0.008, -0.04] },
    glideSweep: 0,
  },
};

/**
 * The Swallow: small and compact, a round head with a tiny bill, a short arm and a long hand of
 * narrow primaries swept back into a pointed sickle, and a deeply forked tail whose outer pair
 * trail long streamers. Nearly the Tern's span on a much smaller body.
 */
export const SWALLOW_SHAPE: BirdShape = {
  scale: 1.25,
  torso: {
    profile: [
      [0.012, -0.42],
      [0.05, -0.34],
      [0.09, -0.24],
      [0.13, -0.12],
      [0.155, 0],
      [0.155, 0.09],
      [0.135, 0.18],
      [0.11, 0.25],
      [0.095, 0.3],
      [0.085, 0.34],
      [0.035, 0.38],
    ],
    flatBack: 0.72,
    rump: 0.03,
    widen: 1.08,
    neck: null,
  },
  head: {
    pos: [0, 0.05, 0.29],
    skull: { r: 0.115, scale: [0.95, 0.9, 1.05], z: 0.1 },
    cap: { edge: 0.012, nape: 0.35 },
    eye: { r: 0.022, pos: [0.088, 0.012, 0.16] },
    bill: { r: 0.028, length: 0.09, pos: [0, -0.01, 0.24], droop: 0.05 },
    crest: null,
  },
  feet: { r: 0.012, length: 0.07, pos: [0.035, -0.08, -0.24] },
  tail: {
    pos: [0, 0.02, -0.36],
    count: 6,
    length: 0.22,
    spread: 0.12,
    streamer: 0.46,
    width: 0.1,
    streamerNarrow: 0.7,
  },
  wing: {
    shoulder: [0.085, 0.06, 0.05],
    arm: 0.36,
    armLead: [
      [0, 0.13],
      [0.36, 0.1],
    ],
    armTrail: [
      [0, -0.17],
      [0.07, -0.15],
      [0.14, -0.18],
      [0.21, -0.14],
      [0.28, -0.16],
      [0.36, -0.1],
    ],
    covertLead: [
      [0, 0.115],
      [0.34, 0.09],
    ],
    covertTrail: [
      [0, -0.06],
      [0.06, -0.08],
      [0.14, -0.04],
      [0.22, -0.07],
      [0.3, -0.03],
      [0.34, -0.04],
    ],
    arch: { lead: 0.13, slope: 0.08, chord: 0.3, height: 0.035 },
    armEdge: { length: 0.34, r0: 0.04, r1: 0.028, pos: [0.03, 0.022, 0.09] },
    wrist: { r: 0.028, pos: [0, 0.022, 0.085] },
    hand: 0.3,
    handLead: [
      [-0.05, 0.1],
      [0.24, 0.06],
      [0.3, 0.01],
    ],
    handTrail: [
      [-0.05, -0.12],
      [0.12, -0.1],
      [0.24, -0.05],
      [0.3, 0.01],
    ],
    handEdge: { length: 0.3, r0: 0.028, r1: 0.009, pos: [0, 0.02, 0.08], tilt: -0.07 },
    // Packed close and overlapping, so the hand reads as one swept blade, not spread fingers.
    primaries: [
      [0.27, 0.04, 0.36, 0.95],
      [0.21, 0.01, 0.4, 0.87],
      [0.15, -0.03, 0.44, 0.78],
      [0.09, -0.06, 0.48, 0.68],
      [0.03, -0.09, 0.52, 0.57],
    ],
    primaryWidth: 0.14,
    fold: 0.6,
    fairing: { scale: [0.12, 0.045, 0.16], pos: [0.04, -0.008, -0.03] },
    glideSweep: 0.18,
  },
};

/**
 * The Crane: a big, stately bird. A long neck held straight out to a small head and a long
 * bill, long legs trailing past a short square tail, and long broad wings whose five primaries
 * spread wide like fingers. The neck is the torso drawn out (one lathe), so it flows from the
 * breast without a seam.
 */
export const CRANE_SHAPE: BirdShape = {
  scale: 1.4,
  torso: {
    profile: [
      [0.015, -0.55],
      [0.07, -0.45],
      [0.12, -0.3],
      [0.16, -0.15],
      [0.18, 0],
      [0.175, 0.12],
      [0.14, 0.24],
      [0.09, 0.34],
      [0.062, 0.44],
      [0.052, 0.6],
      [0.048, 0.78],
      [0.05, 0.9],
      [0.02, 0.97],
    ],
    flatBack: 0.75,
    rump: 0.03,
    widen: 1.04,
    neck: 0.36,
  },
  head: {
    pos: [0, 0.035, 0.9],
    skull: { r: 0.085, scale: [0.85, 0.85, 1.2], z: 0.05 },
    cap: { edge: 0.045, nape: -0.25 },
    eye: { r: 0.018, pos: [0.065, 0.012, 0.08] },
    bill: { r: 0.026, length: 0.32, pos: [0, -0.008, 0.29], droop: 0.06 },
    crest: null,
  },
  // Long legs trailing straight back past the tail, as a crane flies.
  feet: { r: 0.02, length: 0.78, pos: [0.04, -0.07, -0.78] },
  tail: {
    pos: [0, 0.02, -0.45],
    count: 6,
    length: 0.24,
    spread: 0.03,
    streamer: 0,
    width: 0.14,
    streamerNarrow: 0,
  },
  wing: {
    shoulder: [0.11, 0.07, 0.1],
    arm: 0.78,
    armLead: [
      [0, 0.2],
      [0.78, 0.15],
    ],
    armTrail: [
      [0, -0.34],
      [0.1, -0.3],
      [0.2, -0.35],
      [0.3, -0.29],
      [0.4, -0.34],
      [0.5, -0.27],
      [0.6, -0.31],
      [0.7, -0.23],
      [0.78, -0.2],
    ],
    covertLead: [
      [0, 0.18],
      [0.76, 0.14],
    ],
    covertTrail: [
      [0, -0.13],
      [0.06, -0.15],
      [0.16, -0.09],
      [0.26, -0.14],
      [0.36, -0.08],
      [0.46, -0.13],
      [0.56, -0.07],
      [0.66, -0.11],
      [0.76, -0.05],
    ],
    arch: { lead: 0.2, slope: 0.064, chord: 0.54, height: 0.055 },
    armEdge: { length: 0.76, r0: 0.05, r1: 0.034, pos: [0.04, 0.034, 0.15] },
    wrist: { r: 0.036, pos: [0, 0.034, 0.14] },
    hand: 0.42,
    handLead: [
      [-0.06, 0.15],
      [0.32, 0.1],
      [0.42, 0.03],
    ],
    handTrail: [
      [-0.06, -0.22],
      [0.16, -0.18],
      [0.32, -0.1],
      [0.42, 0.03],
    ],
    handEdge: { length: 0.4, r0: 0.034, r1: 0.012, pos: [0, 0.03, 0.12], tilt: -0.07 },
    // Spread wide, like fingers: the crane's soaring wingtip.
    primaries: [
      [0.36, 0.07, 0.02, 0.62],
      [0.29, 0.02, 0.16, 0.62],
      [0.22, -0.04, 0.3, 0.6],
      [0.15, -0.1, 0.44, 0.56],
      [0.08, -0.15, 0.58, 0.5],
    ],
    primaryWidth: 0.15,
    fold: 0.35,
    fairing: { scale: [0.18, 0.055, 0.24], pos: [0.05, -0.008, -0.04] },
    glideSweep: 0,
  },
};

/**
 * The Phoenix: the last bird, a creature of fire. A slim body under a tall crest swept back off
 * the head, a short hooked bill, long wings whose primaries fan out like flames, and a long fan of
 * eight tail plumes, every one a streamer. Its glow is in its plumage (`PlumageDef.glow`).
 */
export const PHOENIX_SHAPE: BirdShape = {
  scale: 1.45,
  torso: {
    profile: [
      [0.015, -0.58],
      [0.06, -0.48],
      [0.1, -0.34],
      [0.14, -0.19],
      [0.172, -0.04],
      [0.176, 0.08],
      [0.155, 0.2],
      [0.12, 0.29],
      [0.094, 0.36],
      [0.088, 0.42],
      [0.038, 0.47],
    ],
    flatBack: 0.7,
    rump: 0.04,
    widen: 1.04,
    neck: null,
  },
  head: {
    pos: [0, 0.07, 0.36],
    skull: { r: 0.12, scale: [0.86, 0.88, 1.2], z: 0.13 },
    cap: { edge: 0.012, nape: 0.35 },
    eye: { r: 0.024, pos: [0.086, 0.01, 0.19] },
    bill: { r: 0.034, length: 0.16, pos: [0, -0.02, 0.33], droop: 0.3 },
    crest: { r: 0.1, length: 0.46, pos: [0, 0.07, -0.08], tilt: 0.2 },
  },
  feet: { r: 0.014, length: 0.1, pos: [0.04, -0.09, -0.36] },
  tail: {
    pos: [0, 0.02, -0.5],
    count: 8,
    length: 0.72,
    spread: 0.3,
    streamer: 0.5,
    width: 0.13,
    streamerNarrow: 0.45,
  },
  wing: {
    shoulder: [0.1, 0.07, 0.08],
    arm: 0.68,
    armLead: [
      [0, 0.18],
      [0.68, 0.13],
    ],
    armTrail: [
      [0, -0.28],
      [0.1, -0.24],
      [0.2, -0.3],
      [0.3, -0.23],
      [0.4, -0.29],
      [0.5, -0.21],
      [0.6, -0.26],
      [0.68, -0.17],
    ],
    covertLead: [
      [0, 0.16],
      [0.66, 0.12],
    ],
    covertTrail: [
      [0, -0.11],
      [0.06, -0.13],
      [0.15, -0.07],
      [0.24, -0.12],
      [0.33, -0.06],
      [0.42, -0.11],
      [0.51, -0.05],
      [0.59, -0.09],
      [0.66, -0.04],
    ],
    arch: { lead: 0.18, slope: 0.07, chord: 0.46, height: 0.05 },
    armEdge: { length: 0.66, r0: 0.046, r1: 0.03, pos: [0.04, 0.03, 0.13] },
    wrist: { r: 0.033, pos: [0, 0.03, 0.12] },
    hand: 0.4,
    handLead: [
      [-0.06, 0.13],
      [0.31, 0.08],
      [0.4, 0.02],
    ],
    handTrail: [
      [-0.06, -0.17],
      [0.15, -0.14],
      [0.31, -0.07],
      [0.4, 0.02],
    ],
    handEdge: { length: 0.38, r0: 0.03, r1: 0.01, pos: [0, 0.027, 0.1], tilt: -0.07 },
    // Long and fanned like tongues of flame.
    primaries: [
      [0.34, 0.05, 0.12, 0.9],
      [0.27, 0.01, 0.24, 0.84],
      [0.2, -0.03, 0.36, 0.76],
      [0.13, -0.07, 0.48, 0.67],
      [0.06, -0.11, 0.6, 0.58],
    ],
    primaryWidth: 0.16,
    fold: 0.4,
    fairing: { scale: [0.16, 0.05, 0.21], pos: [0.05, -0.008, -0.04] },
    glideSweep: 0.08,
  },
};

/**
 * The Falcon: a compact, broad-shouldered peregrine stoop specialist. A muscular torpedo body,
 * fierce hooked raptor bill, sleek swept pointed wings, and a medium-short stiff narrow tail.
 */
export const FALCON_SHAPE: BirdShape = {
  scale: 1.32,
  torso: {
    profile: [
      [0.014, -0.5],
      [0.055, -0.4],
      [0.1, -0.27],
      [0.155, -0.13],
      [0.195, 0.02],
      [0.2, 0.13],
      [0.175, 0.23],
      [0.132, 0.31],
      [0.1, 0.36],
      [0.045, 0.41],
    ],
    flatBack: 0.72,
    rump: 0.03,
    widen: 1.12,
    neck: null,
  },
  head: {
    pos: [0, 0.055, 0.3],
    skull: { r: 0.122, scale: [0.92, 0.88, 1.12], z: 0.11 },
    cap: { edge: -0.008, nape: 0.45 },
    eye: { r: 0.024, pos: [0.092, 0.012, 0.175] },
    bill: { r: 0.036, length: 0.15, pos: [0, -0.022, 0.29], droop: 0.42 },
    crest: null,
  },
  feet: { r: 0.017, length: 0.11, pos: [0.045, -0.09, -0.32] },
  tail: {
    pos: [0, 0.02, -0.44],
    count: 6,
    length: 0.34,
    spread: -0.02,
    streamer: 0,
    width: 0.095,
    streamerNarrow: 0,
  },
  wing: {
    shoulder: [0.11, 0.065, 0.09],
    arm: 0.54,
    armLead: [
      [0, 0.18],
      [0.54, 0.12],
    ],
    armTrail: [
      [0, -0.27],
      [0.09, -0.24],
      [0.18, -0.27],
      [0.27, -0.21],
      [0.36, -0.23],
      [0.45, -0.17],
      [0.54, -0.14],
    ],
    covertLead: [
      [0, 0.16],
      [0.52, 0.11],
    ],
    covertTrail: [
      [0, -0.1],
      [0.06, -0.12],
      [0.15, -0.07],
      [0.24, -0.1],
      [0.34, -0.06],
      [0.43, -0.08],
      [0.52, -0.04],
    ],
    arch: { lead: 0.18, slope: 0.111, chord: 0.44, height: 0.045 },
    armEdge: { length: 0.52, r0: 0.048, r1: 0.03, pos: [0.04, 0.028, 0.13] },
    wrist: { r: 0.031, pos: [0, 0.028, 0.105] },
    hand: 0.36,
    handLead: [
      [-0.05, 0.12],
      [0.27, 0.07],
      [0.36, 0.01],
    ],
    handTrail: [
      [-0.05, -0.15],
      [0.14, -0.12],
      [0.27, -0.06],
      [0.36, 0.01],
    ],
    handEdge: { length: 0.34, r0: 0.03, r1: 0.009, pos: [0, 0.025, 0.095], tilt: -0.07 },
    // Swept pointed blades built for high-speed stoops.
    primaries: [
      [0.3, 0.04, 0.24, 0.78],
      [0.23, 0, 0.31, 0.72],
      [0.16, -0.03, 0.38, 0.64],
      [0.1, -0.07, 0.45, 0.55],
      [0.04, -0.1, 0.52, 0.46],
    ],
    primaryWidth: 0.14,
    fold: 0.52,
    fairing: { scale: [0.17, 0.052, 0.22], pos: [0.05, -0.008, -0.04] },
    glideSweep: 0.12,
  },
};

/**
 * The Kingfisher: a plump, compact plunger with an oversized straight dagger bill, short stubby
 * wings for brisk darting flight, and a very short rounded tail.
 */
export const KINGFISHER_SHAPE: BirdShape = {
  scale: 1.2,
  torso: {
    profile: [
      [0.014, -0.36],
      [0.06, -0.28],
      [0.12, -0.18],
      [0.175, -0.06],
      [0.195, 0.05],
      [0.188, 0.14],
      [0.16, 0.22],
      [0.125, 0.28],
      [0.095, 0.32],
      [0.045, 0.35],
    ],
    flatBack: 0.8,
    rump: 0.02,
    widen: 1.12,
    neck: null,
  },
  head: {
    pos: [0, 0.05, 0.24],
    skull: { r: 0.135, scale: [0.94, 0.94, 1.16], z: 0.11 },
    cap: { edge: 0.005, nape: 0.42 },
    eye: { r: 0.024, pos: [0.105, 0.015, 0.185] },
    bill: { r: 0.038, length: 0.46, pos: [0, -0.005, 0.46], droop: 0.02 },
    crest: null,
  },
  feet: { r: 0.012, length: 0.07, pos: [0.038, -0.095, -0.22] },
  tail: {
    pos: [0, 0.015, -0.32],
    count: 6,
    length: 0.17,
    spread: -0.04,
    streamer: 0,
    width: 0.095,
    streamerNarrow: 0,
  },
  wing: {
    shoulder: [0.105, 0.065, 0.04],
    arm: 0.36,
    armLead: [
      [0, 0.14],
      [0.36, 0.11],
    ],
    armTrail: [
      [0, -0.2],
      [0.07, -0.18],
      [0.14, -0.21],
      [0.21, -0.16],
      [0.28, -0.18],
      [0.36, -0.12],
    ],
    covertLead: [
      [0, 0.125],
      [0.34, 0.1],
    ],
    covertTrail: [
      [0, -0.07],
      [0.06, -0.09],
      [0.14, -0.05],
      [0.22, -0.08],
      [0.29, -0.04],
      [0.34, -0.05],
    ],
    arch: { lead: 0.14, slope: 0.083, chord: 0.34, height: 0.038 },
    armEdge: { length: 0.34, r0: 0.042, r1: 0.028, pos: [0.03, 0.024, 0.1] },
    wrist: { r: 0.029, pos: [0, 0.024, 0.095] },
    hand: 0.24,
    handLead: [
      [-0.05, 0.11],
      [0.18, 0.07],
      [0.24, 0.02],
    ],
    handTrail: [
      [-0.05, -0.13],
      [0.1, -0.11],
      [0.18, -0.05],
      [0.24, 0.02],
    ],
    handEdge: { length: 0.22, r0: 0.028, r1: 0.01, pos: [0, 0.022, 0.09], tilt: -0.08 },
    // Short stubby primaries for brisk, direct plunges.
    primaries: [
      [0.2, 0.04, 0.1, 0.44],
      [0.15, 0.01, 0.22, 0.43],
      [0.11, -0.03, 0.34, 0.4],
      [0.06, -0.06, 0.46, 0.36],
      [0.02, -0.09, 0.58, 0.31],
    ],
    primaryWidth: 0.145,
    fold: 0.38,
    fairing: { scale: [0.14, 0.048, 0.18], pos: [0.04, -0.008, -0.03] },
    glideSweep: 0.04,
  },
};

/**
 * The Owl: a calm, silent night-glider. A stout plush body, a large round head with forward eyes
 * and a tiny tucked hooked bill (no crest), broad rounded wings with wide primaries and a gentle
 * arch, and a short wide fan tail.
 */
export const OWL_SHAPE: BirdShape = {
  scale: 1.38,
  torso: {
    profile: [
      [0.016, -0.46],
      [0.075, -0.37],
      [0.14, -0.25],
      [0.195, -0.12],
      [0.22, 0.02],
      [0.215, 0.14],
      [0.185, 0.24],
      [0.15, 0.31],
      [0.115, 0.36],
      [0.055, 0.39],
    ],
    flatBack: 0.78,
    rump: 0.03,
    widen: 1.16,
    neck: null,
  },
  head: {
    pos: [0, 0.055, 0.28],
    skull: { r: 0.165, scale: [1.04, 0.96, 1], z: 0.1 },
    cap: { edge: 0.032, nape: 0.42 },
    eye: { r: 0.031, pos: [0.11, 0.018, 0.22] },
    bill: { r: 0.028, length: 0.1, pos: [0, -0.025, 0.28], droop: 0.48 },
    crest: null,
  },
  feet: { r: 0.022, length: 0.11, pos: [0.055, -0.105, -0.28] },
  tail: {
    pos: [0, 0.02, -0.4],
    count: 8,
    length: 0.25,
    spread: -0.03,
    streamer: 0,
    width: 0.145,
    streamerNarrow: 0,
  },
  wing: {
    shoulder: [0.125, 0.065, 0.06],
    arm: 0.68,
    armLead: [
      [0, 0.21],
      [0.68, 0.17],
    ],
    armTrail: [
      [0, -0.35],
      [0.1, -0.32],
      [0.2, -0.36],
      [0.3, -0.31],
      [0.4, -0.35],
      [0.5, -0.29],
      [0.6, -0.31],
      [0.68, -0.24],
    ],
    covertLead: [
      [0, 0.19],
      [0.66, 0.155],
    ],
    covertTrail: [
      [0, -0.14],
      [0.07, -0.16],
      [0.17, -0.1],
      [0.27, -0.15],
      [0.37, -0.09],
      [0.47, -0.13],
      [0.57, -0.08],
      [0.66, -0.07],
    ],
    arch: { lead: 0.21, slope: 0.059, chord: 0.56, height: 0.062 },
    armEdge: { length: 0.66, r0: 0.052, r1: 0.036, pos: [0.04, 0.038, 0.16] },
    wrist: { r: 0.038, pos: [0, 0.038, 0.15] },
    hand: 0.38,
    handLead: [
      [-0.06, 0.17],
      [0.27, 0.13],
      [0.38, 0.05],
    ],
    handTrail: [
      [-0.06, -0.25],
      [0.15, -0.22],
      [0.29, -0.12],
      [0.38, 0.05],
    ],
    handEdge: { length: 0.36, r0: 0.036, r1: 0.015, pos: [0, 0.034, 0.135], tilt: -0.08 },
    // Wide, rounded paddle primaries for hushed, buoyant gliding.
    primaries: [
      [0.32, 0.07, 0.06, 0.56],
      [0.25, 0.02, 0.18, 0.56],
      [0.18, -0.04, 0.3, 0.53],
      [0.12, -0.09, 0.42, 0.49],
      [0.06, -0.14, 0.54, 0.44],
    ],
    primaryWidth: 0.185,
    fold: 0.32,
    fairing: { scale: [0.19, 0.06, 0.26], pos: [0.05, -0.008, -0.04] },
    glideSweep: 0,
  },
};

/**
 * The Kestrel: a small, nimble hoverer inspired by kestrels and hummingbirds. A slim compact body,
 * slender pointed bill, long narrow tapered wings with an agile sweep, and a long fanned tail for
 * hovering poise.
 */
export const KESTREL_SHAPE: BirdShape = {
  scale: 1.18,
  torso: {
    profile: [
      [0.012, -0.44],
      [0.048, -0.35],
      [0.085, -0.24],
      [0.125, -0.12],
      [0.148, 0],
      [0.146, 0.1],
      [0.128, 0.19],
      [0.102, 0.27],
      [0.082, 0.33],
      [0.036, 0.38],
    ],
    flatBack: 0.72,
    rump: 0.035,
    widen: 1.02,
    neck: null,
  },
  head: {
    pos: [0, 0.055, 0.3],
    skull: { r: 0.108, scale: [0.9, 0.9, 1.14], z: 0.1 },
    cap: { edge: 0.012, nape: 0.38 },
    eye: { r: 0.022, pos: [0.08, 0.01, 0.16] },
    bill: { r: 0.022, length: 0.18, pos: [0, -0.008, 0.29], droop: 0.14 },
    crest: null,
  },
  feet: { r: 0.012, length: 0.08, pos: [0.034, -0.075, -0.26] },
  tail: {
    pos: [0, 0.02, -0.38],
    count: 7,
    length: 0.48,
    spread: -0.045,
    streamer: 0,
    width: 0.115,
    streamerNarrow: 0,
  },
  wing: {
    shoulder: [0.08, 0.06, 0.06],
    arm: 0.48,
    armLead: [
      [0, 0.13],
      [0.48, 0.1],
    ],
    armTrail: [
      [0, -0.16],
      [0.08, -0.14],
      [0.16, -0.17],
      [0.24, -0.13],
      [0.32, -0.15],
      [0.4, -0.11],
      [0.48, -0.1],
    ],
    covertLead: [
      [0, 0.115],
      [0.46, 0.09],
    ],
    covertTrail: [
      [0, -0.055],
      [0.07, -0.075],
      [0.16, -0.04],
      [0.25, -0.065],
      [0.35, -0.035],
      [0.46, -0.04],
    ],
    arch: { lead: 0.13, slope: 0.062, chord: 0.29, height: 0.036 },
    armEdge: { length: 0.46, r0: 0.036, r1: 0.024, pos: [0.03, 0.022, 0.095] },
    wrist: { r: 0.025, pos: [0, 0.022, 0.085] },
    hand: 0.34,
    handLead: [
      [-0.05, 0.1],
      [0.26, 0.06],
      [0.34, 0.01],
    ],
    handTrail: [
      [-0.05, -0.11],
      [0.14, -0.09],
      [0.26, -0.04],
      [0.34, 0.01],
    ],
    handEdge: { length: 0.32, r0: 0.024, r1: 0.008, pos: [0, 0.02, 0.08], tilt: -0.07 },
    // Long narrow tapered primaries for crisp climbs and hovering poise.
    primaries: [
      [0.28, 0.04, 0.18, 0.76],
      [0.22, 0.01, 0.26, 0.71],
      [0.16, -0.02, 0.34, 0.64],
      [0.1, -0.05, 0.42, 0.56],
      [0.04, -0.08, 0.5, 0.47],
    ],
    primaryWidth: 0.125,
    fold: 0.48,
    fairing: { scale: [0.12, 0.042, 0.15], pos: [0.04, -0.008, -0.03] },
    glideSweep: 0.1,
  },
};
