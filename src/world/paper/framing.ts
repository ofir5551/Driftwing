import { clamp } from '../../core/math';
import { PATCH, type PaintMap } from './PaintMap';

/** Which piece of the valley a flight's picture shows: its middle, how wide, and how turned. */
export interface Framing {
  x: number;
  z: number;
  /** m along the picture's side. */
  span: number;
  /** rad: the compass direction at the top of the picture. */
  up: number;
}

/** The narrowest and the widest country a picture takes in (m). */
export const NARROW = 950;
export const WIDE = 3300;

/**
 * Frames what was painted (pure). A flight mostly goes somewhere, so its line is laid along the
 * sheet's diagonal, from the bottom left up, as a branch is drawn; the sheet takes in all the
 * colour if it can, and of a very long flight the most colourful stretch. Null: too little to
 * show. `trail` is x, z pairs, `n` of them.
 */
export function framePicture(paint: PaintMap, trail: readonly number[], n: number): Framing | null {
  const T: number[] = [];
  let sum = 0;
  let mx = 0;
  let mz = 0;
  // Round the patches at the rim: their own half, and a margin of bare paper.
  const half = (PATCH / 2) * paint.cell + 45;
  paint.eachPatch((x, z, c) => {
    T.push(x, z, c);
    sum += c;
    mx += x * c;
    mz += z * c;
  });
  if (sum < 250) return null;
  mx /= sum;
  mz /= sum;
  // The way the colour lies: its long axis, headed the way the bird went.
  let xx = 0;
  let zz = 0;
  let xz = 0;
  for (let k = 0; k < T.length; k += 3) {
    const dx = T[k] - mx;
    const dz = T[k + 1] - mz;
    xx += dx * dx * T[k + 2];
    zz += dz * dz * T[k + 2];
    xz += dx * dz * T[k + 2];
  }
  let along = 0.5 * Math.atan2(2 * xz, zz - xx);
  const gx = n > 1 ? trail[n * 2 - 2] - trail[0] : 0;
  const gz = n > 1 ? trail[n * 2 - 1] - trail[1] : 1;
  if (gx * Math.sin(along) + gz * Math.cos(along) < 0) along += Math.PI;
  // The picture's right is up - 90 deg (facing +z, right is -x), so its diagonal is up - 45.
  const up = along + Math.PI / 4;
  const ux = Math.sin(up);
  const uz = Math.cos(up);
  let r0 = Infinity;
  let r1 = -Infinity;
  let u0 = Infinity;
  let u1 = -Infinity;
  for (let k = 0; k < T.length; k += 3) {
    const r = -T[k] * uz + T[k + 1] * ux;
    const u = T[k] * ux + T[k + 1] * uz;
    r0 = Math.min(r0, r);
    r1 = Math.max(r1, r);
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
  }
  const span = clamp(Math.max(r1 - r0, u1 - u0) + half * 2, NARROW, WIDE);
  let r = (r0 + r1) / 2;
  let u = (u0 + u1) / 2;
  if (Math.max(r1 - r0, u1 - u0) + half * 2 > WIDE) {
    // Slide the sheet over the flight to where the most colour lies on it.
    let best = -1;
    // A few hundred places to try is plenty.
    const skip = 3 * Math.max(1, Math.floor(T.length / 900));
    for (let k = 0; k < T.length; k += skip) {
      const cr = -T[k] * uz + T[k + 1] * ux;
      const cu = T[k] * ux + T[k + 1] * uz;
      let on = 0;
      for (let m = 0; m < T.length; m += 3) {
        const a = -T[m] * uz + T[m + 1] * ux - cr;
        const b = T[m] * ux + T[m + 1] * uz - cu;
        if (Math.abs(a) < span * 0.46 && Math.abs(b) < span * 0.46) on += T[m + 2];
      }
      if (on > best) {
        best = on;
        r = cr;
        u = cu;
      }
    }
  }
  return { x: -r * uz + u * ux, z: r * ux + u * uz, span, up };
}
