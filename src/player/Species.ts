import { Config } from '../core/Config';
import type { UnlockId } from '../core/Journey';
import {
  CRANE_SHAPE,
  FALCON_SHAPE,
  KESTREL_SHAPE,
  KINGFISHER_SHAPE,
  OWL_SHAPE,
  PHOENIX_SHAPE,
  SWALLOW_SHAPE,
  TERN_SHAPE,
  type BirdShape,
} from './BirdShape';
import type { PlumageId } from './Plumage';

/**
 * The birds a player can fly. Each is a body (`BirdShape`), a way of flying (its
 * `Config.species` entry, read live so the debug panel retunes it) and its own plumage, worn
 * when the bird is picked. A bird's signature is passive or its own version of an existing
 * trick, never a new gesture (phone first: see DESIGN's Species).
 */
export type SpeciesId =
  'tern' | 'swallow' | 'crane' | 'falcon' | 'kingfisher' | 'owl' | 'kestrel' | 'phoenix';

export interface SpeciesDef {
  readonly id: SpeciesId;
  readonly name: string;
  /** What it does differently, in a line (the Aviary). */
  readonly blurb: string;
  /** The journey milestone that opens it; null for the starting bird. */
  readonly unlock: UnlockId | null;
  /** Its own plumage, put on when the bird is picked. */
  readonly plumage: PlumageId;
  readonly shape: BirdShape;
  readonly tuning: (typeof Config.species)[SpeciesId];
  /** Self-lit glow inherent to the species (the Phoenix stays aglow even in another plumage). */
  readonly glow?: number;
}

export const SPECIES: readonly SpeciesDef[] = [
  {
    id: 'tern',
    name: 'Tern',
    blurb: 'The all-rounder. Balanced turns, steady glides, and effortless flight.',
    unlock: null,
    plumage: 'sea',
    shape: TERN_SHAPE,
    tuning: Config.species.tern,
  },
  {
    id: 'swallow',
    name: 'Swallow',
    blurb: 'Quick, sharp turns. Its roll darts aside, and it speeds up skimming water.',
    unlock: 'swallow',
    plumage: 'swallow',
    shape: SWALLOW_SHAPE,
    tuning: Config.species.swallow,
  },
  {
    id: 'crane',
    name: 'Crane',
    blurb: 'Slow, stately turns and long glides. It rides the rising air: thermals lift it high.',
    unlock: 'crane',
    plumage: 'crane',
    shape: CRANE_SHAPE,
    tuning: Config.species.crane,
  },
  {
    id: 'falcon',
    name: 'Falcon',
    blurb: 'Built to stoop. Its dive-bomb builds fierce speed and pulls out into a long climb.',
    unlock: 'falcon',
    plumage: 'falcon',
    shape: FALCON_SHAPE,
    tuning: Config.species.falcon,
  },
  {
    id: 'kingfisher',
    name: 'Kingfisher',
    blurb: 'Born to plunge. Glides deep under clouds and water, bursting out with speed.',
    unlock: 'kingfisher',
    plumage: 'kingfisher',
    shape: KINGFISHER_SHAPE,
    tuning: Config.species.kingfisher,
  },
  {
    id: 'owl',
    name: 'Owl',
    blurb: 'Calm, unhurried, and silent. Draws wisps from wider out and holds flow longer.',
    unlock: 'owl',
    plumage: 'owl',
    shape: OWL_SHAPE,
    tuning: Config.species.owl,
  },
  {
    id: 'kestrel',
    name: 'Kestrel',
    blurb: 'Nimble hoverer. Crisp, rapid wingbeats and barrel rolls that corkscrew upward.',
    unlock: 'kestrel',
    plumage: 'kestrel',
    shape: KESTREL_SHAPE,
    tuning: Config.species.kestrel,
  },
  {
    id: 'phoenix',
    name: 'Phoenix',
    blurb: 'The last bird. Blazing fast, trailing embers, aglow even at night.',
    unlock: 'phoenix',
    plumage: 'phoenix',
    shape: PHOENIX_SHAPE,
    tuning: Config.species.phoenix,
    glow: 0.45,
  },
];

export const DEFAULT_SPECIES: SpeciesId = 'tern';

export const isSpeciesId = (v: unknown): v is SpeciesId => SPECIES.some((s) => s.id === v);

export const speciesDef = (id: SpeciesId): SpeciesDef =>
  SPECIES.find((s) => s.id === id) ?? SPECIES[0];
