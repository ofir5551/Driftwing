import type * as THREE from 'three';
import type { Air, FlightInput, FlightState } from '../player/FlightModel';
import type { DayCycle, SkyKey } from '../world/DayCycle';
import type { Backdrop } from '../world/Sky';
import type { MusicStyle } from '../audio/styles';
import type { HeightField } from '../world/Terrain';
import type { WispPlanner } from '../world/Wisps';
import type { DiscoveryDef } from '../world/Discoveries';
import type { DestinationSource } from '../world/Destinations';

export type LevelId =
  | 'highlands'
  | 'city'
  | 'karst'
  | 'fjord'
  | 'jerusalem'
  | 'canyon'
  | 'peaks'
  | 'atoll'
  | 'ringmoon'
  | 'maple'
  | 'salt'
  | 'dunes'
  | 'coast'
  | 'ivy'
  | 'glacier'
  | 'bayou'
  | 'orbit'
  | 'deep'
  | 'paper'
  | 'quilt'
  | 'hollow'
  | 'gates'
  | 'eden';

/**
 * Everything level-specific about the world the bird flies through: terrain, scenery, what
 * counts as solid, and a few hooks for gameplay (where wisps and thermals may go). Game and
 * Gameplay only talk to this interface, so a level can be swapped at runtime.
 */
export interface World {
  /** Scene objects owned by the level (removed and disposed on a level switch). */
  readonly group: THREE.Group;
  /** Bare terrain (lakebeds, seabed, hills). */
  readonly field: HeightField;
  /** Soft "ground" for the flight model: terrain plus anything skimmed over (canopy). */
  flightGround(x: number, z: number): number;
  /** Top of whatever is visible under a point at height y (roofs, decks, canopy, terrain). */
  surfaceBelow(x: number, y: number, z: number): number;
  /** Height the wisp path must keep clear of near x,z. */
  wispFloor(x: number, z: number): number;
  /** Synchronously build everything near a point (behind the title screen or a level switch). */
  prime(px: number, pz: number): void;
  /** Per-frame streaming around the camera target. */
  update(px: number, pz: number): void;
  /** Per-frame visuals that follow the time of day (window lights, neon). */
  frame(dt: number, time: number, day: DayCycle): void;
  /** Steering help applied to the input before the flight step (e.g. veer around towers). */
  assist(s: FlightState, input: FlightInput): void;
  /** Soft collision with solid scenery after the flight step. Returns contact strength (0 = none). */
  collide(s: FlightState): number;
  /** Push a point (the camera) out of solid scenery. */
  pushPoint(p: { x: number; y: number; z: number }, margin: number): void;
  /** Whether a thermal column of radius r may stand at x,z. */
  thermalOk(x: number, z: number, r: number): boolean;
  /** Colour of the puff a ground skim throws up (default: dust, or leaves over canopy). */
  readonly skimColor?: THREE.Color;
  /**
   * 0..1: how far the surface at x,z is soft, something a descent glides into for a breath
   * (`FlightEnv.softAt`): cloud (its top is the ground) or deep water (its top is the water
   * level). Missing: solid ground and skimmed water everywhere.
   */
  softGround?(x: number, z: number): number;
  /**
   * The soft surface's colour in the current light: the bird's veil (it melts into cloud, is
   * tinted under water) and the cloud's plunge puffs.
   */
  readonly softColor?: THREE.Color;
  /** The bird plunged into the soft surface at x,z or burst out of it (ripples on it). */
  plunge?(x: number, z: number, strength: number): void;
  /** Each frame: the bird's (drawn) position, heading and speed, for life that reacts to it. */
  bird?(x: number, y: number, z: number, yaw: number, speed: number): void;
  /** Each frame, before `frame`: the eye, placed for the picture about to be drawn. */
  eye?(camera: THREE.Camera): void;
  /** Each frame: where the bird is, its heading and how deep under the soft surface (0: out). */
  swim?(x: number, z: number, yaw: number, depth: number): void;
  /** Optional level-specific wisp patterns. */
  readonly planner: WispPlanner | null;
  /** The level's hidden finds (`world/<level>/finds.ts`). */
  readonly discoveries: readonly DiscoveryDef[];
  /** Where the level's journeys lead (null: none yet; see DESIGN's Destinations). */
  readonly destinations?: DestinationSource | null;
  /** A journey of this level's ended at destination `id` (a level's own celebration). */
  arrived?(id: string): void;
  /** The weather where the bird is, for a level with a storm (light, sound; read each frame). */
  readonly weather?: Weather;
  /** A rumble due now (ice calving), sounded once by the audio, which clears it. */
  readonly rumble?: Rumble;
  /** The level's air, if it flies unlike the rest (see `Air`; default: ordinary air). */
  readonly air?: Readonly<Air>;
  /** 0..1: how thin the air is where the bird is, hushing the wind's rush (read each frame). */
  readonly hush?: number;
  /**
   * What the soft ground throws up when the bird dips into it, if not cloud: sparks of this
   * colour, streaming off its wings (the airglow over the Earth).
   */
  readonly softSparks?: THREE.Color;
  /**
   * A gravity swing let the bird go now, or a current caught it (0..1, its strength); Gameplay
   * shows it, then clears it.
   */
  sling?: number;
  /**
   * -1..1: something beside the bird the camera should turn to and take in (+1: to its left),
   * the moon it circles (more than 1: something small, turned to further). Read each frame, eased by the camera.
   */
  readonly gaze?: number;
  /** A level flown under the sea: where its surface is and the light down here. */
  readonly sea?: Undersea;
  /**
   * The world may turn over (a valley rolled into a tube, flown through the middle): due when it
   * just did, in `collide`, which has already moved the flight's own state. `Game` and `Gameplay`
   * move everything that flies with the bird by it, then clear it.
   */
  readonly turn?: Turn;
  /**
   * Draws the game's own things (wisps, lanterns, the beacon, the flock) the way the level draws
   * space, if that is not flat: patches the materials under `o` not yet patched.
   */
  wrap?(o: THREE.Object3D): void;
  /** Where a place is drawn (in place), for a level that bends space: for pointing at it. */
  drawnAt?(p: { x: number; y: number; z: number }): void;
  /** Where the haze begins and is whole (m), if the draw distance's own share won't do. */
  readonly haze?: { readonly near: number; readonly far: number };
  /** Height (m) a journey's column of light has faded out by (default: it just thins). */
  readonly beamTop?: number;
  /** Where the light shafts come from, if the sun is drawn elsewhere than its light falls from. */
  readonly shine?: THREE.Vector3;
  /** A whale's song due now, sounded once by the audio, which clears it. */
  readonly song?: Song;
  /** A flower opened now (0..1, how near), sounded once by the audio, which clears it. */
  bloom?: number;
  /** Which kind of flower it was (each has a run of notes of its own). */
  readonly bloomKind?: number;
  /**
   * The time of year where the bird is (0 spring, .25 summer, .5 autumn, .75 winter), on a level
   * that has one: the music takes its key from it in place of the hour, and the season is heard.
   */
  readonly season?: number;
  /** What `season` stands for, if not the time of year: the four worlds behind the rings. */
  readonly ambience?: 'worlds';
  /** A month of a year being wound went by (1..12), sounded once by the audio, which clears it. */
  month?: number;
  /** What the updrafts' streaks are drawn in here, if not light (its `uTime` is kept). */
  readonly updraft?: THREE.ShaderMaterial;
  /** The bird gathered a wisp at x,z (a level that shows it on the land). */
  wisp?(x: number, z: number): void;
  /**
   * The flight is over: the picture it leaves behind, for the Rest card (an image's URL), or
   * null when there is too little to show. Whoever shows it lets the URL go.
   */
  picture?(): Promise<string> | null;
  readonly chunkCount: number;
  readonly pending: number;
  dispose(): void;
}

/** The world turned over about the bird's way forward (`World.turn`). */
export interface Turn {
  due: boolean;
  /** m after which the land comes round again in x (what stands on it may be counted there). */
  readonly around: number;
  /** rad the picture turned by, about +z (the eye comes round after it). */
  readonly angle: number;
  /** Takes a place from before the turn to where it is now (in place). */
  point(p: { x: number; y: number; z: number }): void;
  /** The same for a direction or a velocity. */
  dir(d: { x: number; y: number; z: number }): void;
}

/** A stormy level's weather at the bird, written by the World each frame. */
export interface Weather {
  /** 0..1: lightning lighting the scene now. */
  flash: number;
  /** 0..1: how far a squall overhead dims the light. */
  gloom: number;
  /** 0..1: how hard it rains on the bird (its hiss). */
  rain: number;
  /** 0..1: how hard the wind gusts (its rush). */
  wind: number;
  /** Loudness 0..1 of a thunderclap due now (0: none); the reader sounds it and clears it. */
  thunder: number;
  /** 0..1: how close that thunder struck (a sharp crack, or a far rumble). */
  thunderNear: number;
}

/**
 * The sea a level is flown under, written by the World each frame before the light is set.
 * Water dims and tints what is seen through it, by depth: the scene's fog and lights follow
 * the bird's. Above the surface (a breach) the shared sky is drawn and the day's own light holds.
 */
export interface Undersea {
  /** Height (m) of the sea's surface. */
  readonly surface: number;
  /** The eye is over the surface. */
  eyeOut: boolean;
  /** The water's colour round the eye, and the fog's near and far (m). */
  readonly color: THREE.Color;
  near: number;
  far: number;
  /** What is left of the sun and of the sky's light where the bird is (0..1). */
  sun: number;
  sky: number;
  /** 0..1: how dark it is where the bird is: how far its marks are lit. */
  readonly lit: number;
}

/** A phrase of a whale's song: loudness 0..1 (0: none), and which of its phrases (0..1). */
export interface Song {
  loud: number;
  phrase: number;
}

/** A one-off rumble for the audio: loudness 0..1 (0: none) and how near (0 far .. 1 close). */
export interface Rumble {
  loud: number;
  near: number;
}

export interface Spawn {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/**
 * A personal stage (made for someone: a wedding, a birthday): never listed in the players'
 * game, flown on its own build at /<id>/ (see core/channel.ts), with its own title and a
 * finale that offers the full game.
 */
export interface PersonalStage {
  /** The title screen's heading and the line under it. */
  readonly title: string;
  readonly tag: string;
  /** The browser tab's title. */
  readonly pageTitle: string;
  /** The destination whose arrival leads to the finale card, and s after it. */
  readonly finaleAt: string;
  readonly finaleAfter: number;
  /** The finale card's heading and its line. */
  readonly finaleTitle: string;
  readonly finaleText: string;
}

export interface LevelDef {
  id: LevelId;
  name: string;
  blurb: string;
  /** Day phase the level opens at (0 dawn .. 0.68 dusk). */
  startPhase: number;
  /** Phase the picker's Dawn holds, if not the dawn keyframe itself. */
  readonly dawnPhase?: number;
  /** Multiplier on Config.world.dayLength (the city lingers in its evening). */
  dayScale: number;
  /** The level's score: keys per time of day, tempo, instruments, space. */
  music: MusicStyle;
  /** What is painted into the sky dome beyond the world (Fuji, karst ridges). */
  backdrop: Backdrop;
  /** The level's own palettes per time of day (default: the shared DAY_SKY). */
  sky?: SkyKey[];
  /**
   * Radians added to the sun's path round the sky (default 0), so a level can put its light
   * behind its signature view.
   */
  sunTurn?: number;
  /** Metres the sky's clouds float higher than usual (a level on high ground; default 0). */
  cloudLift?: number;
  /**
   * Lanterns hold a note (world/LanternNotes) shown on reaching one (default true). Eden keeps
   * its own quiet "Lantern reached".
   */
  lanternNotes?: boolean;
  /** The wisps' colour by day (default gold; they still turn moonlit after dark). */
  wispColor?: string;
  /** Multiplier on the post pass's saturation (an ink-wash level mutes its colour). */
  saturation?: number;
  /**
   * How clear the water is: 0 (default) the painted veil, 1 glass-clear so the seabed's colours
   * show through (read every frame, so a getter onto Config stays live in the debug panel).
   */
  readonly waterClarity?: number;
  /**
   * How strongly the water mirrors the sky and what stands on it (0..1, default 0: the painted
   * water). Above 0 the game renders a reflection pass of the mirror layer each frame (read
   * every frame, so a getter onto Config stays live in the debug panel).
   */
  readonly mirror?: number;
  /**
   * How rough the sea runs (0..1, default 0: the painted calm): a heavier swell in the water's
   * ripples and whitecaps breaking on them (read every frame, so a getter onto Config stays
   * live in the debug panel).
   */
  readonly rough?: number;
  /**
   * The level paints everything beyond its scenery itself (space over the Earth): the shared
   * sky, water and clouds are not drawn.
   */
  readonly space?: boolean;
  /** Under the sea: every bird has a bubble of air round its head and marks that glow. */
  readonly undersea?: boolean;
  /** The land is nearly white, so words over it need a dark edge, not a glow. */
  readonly pale?: boolean;
  /** Times the light of the lanterns' columns (default 1): less where the land is white. */
  readonly beams?: number;
  /** Share of the usual wash of colour over the darkest parts (default 1; space stays black). */
  readonly shadowTint?: number;
  /** Set on a personal stage (hidden from the players' game; see PersonalStage). */
  readonly personal?: PersonalStage;
  /** Soft ceiling, m above water (copied into Config.flight.maxAltitude on a level switch). */
  maxAltitude: number;
  /**
   * Fetches the level's code (its own chunk, so a launch only downloads the level it opens on)
   * and returns what builds its world. Rejects if the files can't be fetched.
   */
  load(): Promise<LevelBuilder>;
}

/** Builds a level's world, synchronously, once its code is here (`LevelDef.load`). */
export type LevelBuilder = (seed: number) => { world: World; spawn: Spawn };
