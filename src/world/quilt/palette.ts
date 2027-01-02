/** The quilt's cloth and wool, by season (pure data: sRGB hex; see `wool.ts`). */

/** Per season, per kind of patch (`KIND`), two cloths. */
export const CLOTH: readonly (readonly (readonly [string, string])[])[] = [
  [
    ['#93cf78', '#b5dc8a'],
    ['#8ccfae', '#d6e48c'],
    ['#f5a9c0', '#c9b2ec'],
    ['#a8dba0', '#f9d3dc'],
    ['#fbe08f', '#8fd3dc'],
  ],
  [
    ['#62ab4a', '#4a9a5c'],
    ['#ecc040', '#dca934'],
    ['#ea6a52', '#4f7fcb'],
    ['#3f8f58', '#86b23e'],
    ['#f6d768', '#36a0a0'],
  ],
  [
    ['#bd9136', '#93853a'],
    ['#9a5f33', '#c07a34'],
    ['#b8392c', '#7a3a63'],
    ['#d0812a', '#a3602c'],
    ['#e2a02f', '#5f4a63'],
  ],
  [
    ['#f4f6fb', '#e3ebf6'],
    ['#d6e0ee', '#eef2f8'],
    ['#ddd6ec', '#d2e2f2'],
    ['#eaf0f6', '#f6f1f1'],
    ['#b9cde4', '#efdde0'],
  ],
];

/** Per season: what is printed on the cloth, and the blossom on the meadows. */
export const PRINT: readonly string[] = ['#fff4f4', '#fff0b0', '#f4b552', '#a9c0dd'];
export const BLOSSOM: readonly (readonly [string, string, string])[] = [
  ['#f46f95', '#fff2f2', '#a884e0'],
  ['#ea4a38', '#ffd23e', '#4a74d8'],
  ['#d8762a', '#8c2f45', '#e8b23a'],
  ['#ffffff', '#ffffff', '#ffffff'],
];

/** Per tree (round, tall, orchard), per season: three wools. */
export const LEAVES: readonly (readonly (readonly [string, string, string])[])[] = [
  [
    ['#f79dbb', '#fbc9d6', '#a9da7c'],
    ['#57a047', '#7cb948', '#35885a'],
    ['#e2602a', '#f2a02e', '#b6302c'],
    ['#f6f9fe', '#eaf1fb', '#f6f9fe'],
  ],
  [
    ['#cdea84', '#a9d873', '#e9f2a6'],
    ['#5da349', '#3f8f55', '#86b84c'],
    ['#f8c634', '#ef9e2a', '#fbdc62'],
    ['#f6f9fe', '#eaf1fb', '#f6f9fe'],
  ],
  [
    ['#fff3f6', '#ffdfe8', '#f9bccd'],
    ['#4a9a50', '#6fb04a', '#3f8a4c'],
    ['#cf4f2c', '#e38c32', '#a8382c'],
    ['#f6f9fe', '#eaf1fb', '#f6f9fe'],
  ],
];
/** Share of their summer size the balls of wool on a tree keep, by season (winter: snow on bare boughs). */
export const FULL: readonly number[] = [0.9, 1, 0.94, 0.4];

/** What the air does to the haze and the light, by season (multipliers, linear). */
export const AIR: readonly (readonly [number, number, number])[] = [
  [1.0, 0.97, 0.99],
  [0.86, 1.0, 1.06],
  [1.12, 0.94, 0.72],
  [1.0, 1.04, 1.12],
];
export const LIGHT: readonly (readonly [number, number, number])[] = [
  [1.0, 1.0, 0.98],
  [1.06, 1.03, 0.94],
  [1.1, 0.97, 0.83],
  [0.8, 0.86, 0.99],
];

/** Cottage walls and roofs, one of each picked per house. */
export const WALLS: readonly string[] = ['#fbf0dc', '#f6d9c6', '#dfe8ee', '#f4e3a8'];
export const ROOFS: readonly string[] = ['#c4503f', '#3f7f96', '#d98a3a', '#6a5a9a'];

/** The wool a spool is wound with, by season. */
export const YARN: readonly string[] = ['#f585a8', '#4fae4e', '#f08a24', '#f4f8ff'];
/** The thread that holds the quilt together. */
export const THREAD = '#fff3da';
