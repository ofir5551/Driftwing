/**
 * The six pigments the flowers of the Unpainted Valley hold (pure). A pigment is one strong
 * colour, the one on the bird's wings, and the small palette it stands for once it has soaked
 * into the land: two kinds of meadow, what the slopes and woods take, and an accent across the
 * wheel for roofs, boats and fields. Each palette is picked by hand, so no colour the bird
 * brings can clash with itself. Colours are plain sRGB 0..1: the paint is mixed in gamma space,
 * as paint looks to the eye.
 */
export interface Pigment {
  /** What its flowers are called; which one is up to the flower. */
  readonly names: readonly string[];
  readonly rgb: Rgb;
  readonly palette: readonly [Rgb, Rgb, Rgb, Rgb];
}
type Rgb = readonly [number, number, number];

const rgb = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];
const pigment = (
  names: readonly string[],
  hex: string,
  a: string,
  a2: string,
  b: string,
  c: string,
): Pigment => ({
  names,
  rgb: rgb(hex),
  palette: [rgb(a), rgb(a2), rgb(b), rgb(c)],
});

/** In the order the flowers take them (`PaperLayout.flower`): each next one a strong contrast. */
export const PIGMENTS: readonly Pigment[] = [
  pigment(
    ['Rose Lotus', 'Blush Lotus', 'Coral Lotus'],
    '#ff5f8c',
    '#fba0b6',
    '#ffc9a3',
    '#cf5f9e',
    '#3fb3ad',
  ),
  pigment(
    ['Jade Lily', 'Emerald Lily', 'Willow Lily'],
    '#1fc08a',
    '#a6e29a',
    '#e2ea9a',
    '#2fae93',
    '#ff8d74',
  ),
  pigment(
    ['Scarlet Poppy', 'Ember Poppy', 'Vermilion Poppy'],
    '#ff5436',
    '#ff9f78',
    '#ffd08a',
    '#e0506d',
    '#5bb7b0',
  ),
  pigment(
    ['Violet Bellflower', 'Lilac Bellflower', 'Twilight Bellflower'],
    '#9270ff',
    '#c8b2fc',
    '#f5b9dc',
    '#7a6ddf',
    '#ffcc66',
  ),
  pigment(
    ['Saffron Sunflower', 'Golden Sunflower', 'Honey Sunflower'],
    '#ffb11f',
    '#ffd564',
    '#f3e3a0',
    '#f08a40',
    '#4f8fd6',
  ),
  pigment(
    ['Azure Cornflower', 'Morning Cornflower', 'River Cornflower'],
    '#2f9bfb',
    '#95d6f8',
    '#b5ecd6',
    '#4b88e6',
    '#ffa37d',
  ),
];

/** The kind of flower that holds each pigment (an index into PIGMENTS). */
export const KIND = {
  lotus: 0,
  lily: 1,
  poppy: 2,
  bellflower: 3,
  sunflower: 4,
  cornflower: 5,
} as const;

/** What is on the bird's wings before it has found a flower: a wash of clear blue. */
export const FIRST_WASH = 5;
