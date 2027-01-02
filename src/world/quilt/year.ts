import { angleDelta, clamp, smoothstep } from '../../core/math';

const TAU = Math.PI * 2;

/** The four seasons, in the order the year turns. */
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export const SPRING = 0;
export const SUMMER = 0.25;
export const AUTUMN = 0.5;
export const WINTER = 0.75;

const wrap = (v: number): number => v - Math.floor(v);

/**
 * The time of year a bird flying on heading `yaw` is in: 0 spring, 0.25 summer, 0.5 autumn,
 * 0.75 winter. The year is a compass: turning right (yaw falls) is the way time runs, a whole
 * circle is a whole year, and turning left winds it back. Nothing is remembered: a heading
 * always means the same season, so a season one likes can be flown along for as long as one likes.
 */
export function yearOf(yaw: number): number {
  return wrap(-yaw / TAU);
}

/**
 * The time of year where (x, z) lies, seen from (ex, ez) by a bird heading `yaw`. What is ahead
 * is in the bird's own season; what lies to the right is already later in the year, what lies to
 * the left earlier, the more so the further off (`near`..`far` m), so the whole turning year
 * stands round the horizon. (`seasonAt` in the shaders, `YEAR_PARS`, is the same.)
 */
export function yearAt(
  x: number,
  z: number,
  ex: number,
  ez: number,
  yaw: number,
  spread: number,
  near: number,
  far: number,
): number {
  const dx = x - ex;
  const dz = z - ez;
  const d = Math.hypot(dx, dz);
  const off = d > 1e-3 ? angleDelta(yaw, Math.atan2(dx, dz)) : 0;
  return wrap(yearOf(yaw) - (off * spread * smoothstep(near, far, d)) / TAU);
}

/** How near the year at `s` is to the season at `at` (1 at its height, 0 by the next ones'). */
export function near(s: number, at: number): number {
  const d = Math.abs(wrap(s - at + 0.5) - 0.5);
  return 1 - smoothstep(0.08, 0.17, d);
}

/** Which season's (0..3) half of the year `s` falls in. */
export function seasonIndex(s: number): number {
  return Math.floor(wrap(s + 0.125) * 4) % 4;
}

/** Blend of the four seasons at `s`: writes each one's share into `out` (they sum to 1). */
export function shares(s: number, out: number[]): number[] {
  const t = wrap(s) * 4;
  const a = Math.floor(t) % 4;
  const f = smoothstep(0.3, 0.7, clamp(t - Math.floor(t), 0, 1));
  out[0] = out[1] = out[2] = out[3] = 0;
  out[a] += 1 - f;
  out[(a + 1) % 4] += f;
  return out;
}
