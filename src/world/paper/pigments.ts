/**
 * The six pigments the flowers of the Unpainted Valley hold (pure). A pigment is one strong
 * colour, the one on the bird's wings, and the small palette it stands for once it has soaked
 * into the land: two kinds of meadow, what the slopes and woods take, and an accent across the
 * wheel for roofs, boats and fields. Each palette is picked by hand, so no colour the bird
 * brings can clash with itself. Colours are plain sRGB 0..1: the paint is mixed in gamma space,
 * as paint looks to the eye.
 */
export interface Pigment {
  readonly name: string;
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
  name: string,
  hex: string,
  a: string,
  a2: string,
  b: string,
  c: string,
): Pigment => ({
  name,
  rgb: rgb(hex),
  palette: [rgb(a), rgb(a2), rgb(b), rgb(c)],
});

/** In the order the flowers take them (`PaperLayout.flower`): each next one a strong contrast. */
export const PIGMENTS: readonly Pigment[] = [
  pigment('Rose', '#ff5f8c', '#fba0b6', '#ffc9a3', '#cf5f9e', '#3fb3ad'),
  pigment('Jade', '#1fc08a', '#a6e29a', '#e2ea9a', '#2fae93', '#ff8d74'),
  pigment('Poppy', '#ff5436', '#ff9f78', '#ffd08a', '#e0506d', '#5bb7b0'),
  pigment('Wisteria', '#9270ff', '#c8b2fc', '#f5b9dc', '#7a6ddf', '#ffcc66'),
  pigment('Saffron', '#ffb11f', '#ffd564', '#f3e3a0', '#f08a40', '#4f8fd6'),
  pigment('Cornflower', '#2f9bfb', '#95d6f8', '#b5ecd6', '#4b88e6', '#ffa37d'),
];

/** What is on the bird's wings before it has found a flower: a wash of clear blue. */
export const FIRST_WASH = 5;
