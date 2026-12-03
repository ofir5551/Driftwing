import type { UnlockId } from '../core/Journey';

/**
 * A plumage: the bird's colour roles (sRGB hex). The bird is built once and repainted from one
 * of these, so every palette reads through the same pattern: a pale body and underwing, a
 * darker mantle and cap, a dusky trailing edge, primaries that grade base -> mid -> tip.
 * Pure data: the menu reads it for swatches, `Bird` for vertex colours.
 */
export interface PlumageColors {
  belly: string;
  /** Warm flush on the breast, over the belly colour. */
  breast: string;
  /** Face and throat below the cap. */
  throat: string;
  back: string;
  cap: string;
  wingLead: string;
  wingTrail: string;
  covert: string;
  /** Trailing edge of the secondaries. */
  dusky: string;
  underwing: string;
  bill: string;
  billTip: string;
  primaryBase: string;
  primaryMid: string;
  primaryTip: string;
  tailBase: string;
  tailTip: string;
  feet: string;
}

export type PlumageId =
  | 'sea'
  | 'duskRose'
  | 'frost'
  | 'gilded'
  | 'swallow'
  | 'crane'
  | 'falcon'
  | 'kingfisher'
  | 'owl'
  | 'kestrel'
  | 'phoenix';

export interface PlumageDef {
  readonly id: PlumageId;
  readonly name: string;
  /** The journey milestone that opens it (a bird's own plumage opens with the bird); null for
   *  the starting plumage. */
  readonly unlock: UnlockId | null;
  readonly colors: PlumageColors;
  /** Self-lit glow (0 for none): the feathers shine with their own colour, enough for the
   *  brightest to bloom. Only the Phoenix's burns. */
  readonly glow?: number;
}

/**
 * Each is checked against every level at dawn, midday and night: the mantle and cap stay dark
 * enough to read against a bright sky, the belly pale enough to read against water and land.
 */
export const PLUMAGES: readonly PlumageDef[] = [
  {
    // The original bird: a pale tern, warm-grey mantle, dark cap, warm-to-dusky primaries.
    id: 'sea',
    name: 'Sea',
    unlock: null,
    colors: {
      belly: '#f7f1e8',
      throat: '#f7f1e8',
      breast: '#f6e6d6',
      back: '#aea6ae',
      cap: '#4b4253',
      wingLead: '#f3ebe1',
      wingTrail: '#ada4ab',
      covert: '#c6bec2',
      dusky: '#776a73',
      underwing: '#fbf6ef',
      bill: '#ef8a4a',
      billTip: '#3f2f33',
      primaryBase: '#d9c9b9',
      primaryMid: '#e7a37c',
      primaryTip: '#4e4458',
      tailBase: '#e9ddcf',
      tailTip: '#bf8f7b',
      feet: '#e2804f',
    },
  },
  {
    // Evening light: a rose breast, mauve mantle, plum cap and coral-tipped wings.
    id: 'duskRose',
    name: 'Dusk Rose',
    unlock: 'duskRosePlumage',
    colors: {
      belly: '#f9ece9',
      throat: '#f9ece9',
      breast: '#f4c9c2',
      back: '#b98fa0',
      cap: '#5a3a52',
      wingLead: '#f6e2e0',
      wingTrail: '#b48c9c',
      covert: '#d6aeb8',
      dusky: '#7a5068',
      underwing: '#fcf1ef',
      bill: '#e9887a',
      billTip: '#4a2c3a',
      primaryBase: '#e2bfc0',
      primaryMid: '#ee9a8e',
      primaryTip: '#5b3a5e',
      tailBase: '#f0d6d4',
      tailTip: '#c47f8e',
      feet: '#e07a6a',
    },
  },
  {
    // Winter: ice-white below, slate-blue above, a cold blue blush through the primaries.
    id: 'frost',
    name: 'Frost',
    unlock: 'frostPlumage',
    colors: {
      belly: '#f4f8fb',
      throat: '#f4f8fb',
      breast: '#e1ecf5',
      back: '#9fb4c8',
      cap: '#3f5170',
      wingLead: '#eef5fa',
      wingTrail: '#9db1c4',
      covert: '#c4d4e2',
      dusky: '#6b7f99',
      underwing: '#f8fbfd',
      bill: '#5d6f8a',
      billTip: '#2c3447',
      primaryBase: '#d3e1ec',
      primaryMid: '#9cc4e4',
      primaryTip: '#3e4e6e',
      tailBase: '#e2ecf4',
      tailTip: '#8eaacb',
      feet: '#9fb1c6',
    },
  },
  {
    // Late sun: cream and honey, a bronze mantle and cap, gold-dipped primaries.
    id: 'gilded',
    name: 'Gilded',
    unlock: 'gildedPlumage',
    colors: {
      belly: '#faf1dc',
      throat: '#faf1dc',
      breast: '#f5dcae',
      back: '#c9a46a',
      cap: '#6a4a2a',
      wingLead: '#f8ecd2',
      wingTrail: '#c39f68',
      covert: '#e0c48e',
      dusky: '#8c6638',
      underwing: '#fcf5e4',
      bill: '#e8b04a',
      billTip: '#4a3218',
      primaryBase: '#ecd3a0',
      primaryMid: '#f0b452',
      primaryTip: '#6e4a26',
      tailBase: '#f2e0b8',
      tailTip: '#c99245',
      feet: '#e3a24a',
    },
  },
  {
    // The Swallow's own: a steel-blue back and wings, a rust face and throat, a cream belly.
    // The blue stays a mid tone so the bird still reads against a night sea.
    id: 'swallow',
    name: 'Swallow',
    unlock: 'swallow',
    colors: {
      belly: '#f6ead6',
      breast: '#ecc3a0',
      throat: '#c0623a',
      back: '#3f5590',
      cap: '#30437a',
      wingLead: '#4e64a0',
      wingTrail: '#3b4f88',
      covert: '#4a5f9c',
      dusky: '#2c3b6c',
      underwing: '#f1e7d8',
      bill: '#2e2a33',
      billTip: '#17141c',
      primaryBase: '#465b98',
      primaryMid: '#3a4d86',
      primaryTip: '#26325e',
      tailBase: '#41568f',
      tailTip: '#29355f',
      feet: '#4a3c40',
    },
  },
  {
    // The Crane's own: pale ash grey, a black neck and face, a red crown, black fingertips.
    id: 'crane',
    name: 'Crane',
    unlock: 'crane',
    colors: {
      belly: '#eceef0',
      breast: '#e3e5e8',
      throat: '#2b2b31',
      back: '#b7bcc3',
      cap: '#c8352e',
      wingLead: '#e7e9eb',
      wingTrail: '#adb2b9',
      covert: '#cfd3d7',
      dusky: '#4b4c54',
      underwing: '#f2f3f4',
      bill: '#cbc4ae',
      billTip: '#6f6957',
      primaryBase: '#9a9fa7',
      primaryMid: '#4d4e57',
      primaryTip: '#232329',
      tailBase: '#a2a6ad',
      tailTip: '#3b3c43',
      feet: '#3d3c42',
    },
  },
  {
    // The Falcon's own: peregrine slate-blue back and wings, deep charcoal hood, pale cream
    // belly with warm buff breast, golden cere and talons.
    id: 'falcon',
    name: 'Falcon',
    unlock: 'falcon',
    colors: {
      belly: '#f5efe2',
      breast: '#e6d6bc',
      throat: '#f7f2e8',
      back: '#536278',
      cap: '#2e3646',
      wingLead: '#687890',
      wingTrail: '#4c5a70',
      covert: '#62728a',
      dusky: '#323b4d',
      underwing: '#f2eadb',
      bill: '#e2b548',
      billTip: '#2a303c',
      primaryBase: '#5d6c82',
      primaryMid: '#435066',
      primaryTip: '#262d3b',
      tailBase: '#5b6980',
      tailTip: '#29303e',
      feet: '#e5b340',
    },
  },
  {
    // The Kingfisher's own: iridescent turquoise and cobalt above, rich burnt-orange below,
    // pale cream throat, dark dagger bill.
    id: 'kingfisher',
    name: 'Kingfisher',
    unlock: 'kingfisher',
    colors: {
      belly: '#e87836',
      breast: '#d96228',
      throat: '#f6eee0',
      back: '#1f8ea3',
      cap: '#1d568c',
      wingLead: '#2ba4b8',
      wingTrail: '#1e7898',
      covert: '#269bb0',
      dusky: '#17486e',
      underwing: '#f09452',
      bill: '#2c3038',
      billTip: '#16181e',
      primaryBase: '#228fa6',
      primaryMid: '#1f6e9c',
      primaryTip: '#163c66',
      tailBase: '#1d6c9e',
      tailTip: '#143c68',
      feet: '#d95d32',
    },
  },
  {
    // The Owl's own: snowy and barn-owl warm ivory face and belly, soft tawny-ochre mantle
    // shaded to warm slate-umber wingtips, dark bill.
    id: 'owl',
    name: 'Owl',
    unlock: 'owl',
    colors: {
      belly: '#fbf6ea',
      breast: '#f3e5cc',
      throat: '#fdf9f0',
      back: '#b9966e',
      cap: '#8c6d50',
      wingLead: '#ebe0cc',
      wingTrail: '#b08e68',
      covert: '#cfb48e',
      dusky: '#6e5847',
      underwing: '#fdf9f2',
      bill: '#463f44',
      billTip: '#262126',
      primaryBase: '#d8c2a0',
      primaryMid: '#9c7c5c',
      primaryTip: '#53453c',
      tailBase: '#e4d3b6',
      tailTip: '#8c725a',
      feet: '#e8dcc8',
    },
  },
  {
    // The Kestrel's own: rufous-chestnut back, slate-blue cap and dark-banded tail, warm cream
    // belly, jewel-teal leading edge and crisp golden accents.
    id: 'kestrel',
    name: 'Kestrel',
    unlock: 'kestrel',
    colors: {
      belly: '#faefd8',
      breast: '#f0cfa0',
      throat: '#fcf6ea',
      back: '#b85a34',
      cap: '#567494',
      wingLead: '#4d8a88',
      wingTrail: '#b65c38',
      covert: '#5a8298',
      dusky: '#3b333d',
      underwing: '#fbf2e0',
      bill: '#e6b84a',
      billTip: '#343642',
      primaryBase: '#d89b4a',
      primaryMid: '#c46238',
      primaryTip: '#333747',
      tailBase: '#63809e',
      tailTip: '#2a2d3a',
      feet: '#ebb43c',
    },
  },
  {
    // The Phoenix's own, burning: a gold breast, a flame-orange mantle, a crimson crest, and
    // wings and plumes that run gold to orange to a rose-crimson tip. It glows, and blooms.
    id: 'phoenix',
    name: 'Phoenix',
    unlock: 'phoenix',
    glow: 0.45,
    colors: {
      belly: '#ffd36b',
      breast: '#ffb347',
      throat: '#ffcf5a',
      back: '#ff7a2e',
      cap: '#e8322c',
      wingLead: '#ffe08a',
      wingTrail: '#ff8a3a',
      covert: '#ffb54d',
      dusky: '#d8452f',
      underwing: '#ffe7a0',
      bill: '#ffe9b0',
      billTip: '#b8432a',
      primaryBase: '#ffc24a',
      primaryMid: '#ff6a2a',
      primaryTip: '#c2265a',
      tailBase: '#ffb13d',
      tailTip: '#c2306a',
      feet: '#ffb347',
    },
  },
];

export const DEFAULT_PLUMAGE: PlumageId = 'sea';

export const isPlumageId = (v: unknown): v is PlumageId => PLUMAGES.some((p) => p.id === v);

export const plumageDef = (id: PlumageId): PlumageDef =>
  PLUMAGES.find((p) => p.id === id) ?? PLUMAGES[0];
