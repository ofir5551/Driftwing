import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import { hash2 } from '../noise';
import type { Flower, PaperLayout } from './PaperLayout';
import { KIND } from './pigments';

/** Folded cranes asleep round each flower. */
export const FLOCK = 7;
/** How much bigger the great crane is than its paper model (3.4 m across). */
export const GREAT = 15;
/** m/s the small cranes and the great one fly at. */
const PACE = 13;
const GREAT_PACE = 16;
/** The great crane's round: its radius and height over the lake (m). */
const ROUND = 185;
const ROUND_Y = 96;

/** Where a crane is, which way it heads, how it banks and how its wings stand (rad). */
export interface CranePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  bank: number;
  wing: number;
}

/**
 * Crane `k` of a flower's flock, `since` s after its colour burst out (< 0: asleep, wings folded
 * up over its back). One after another they lift off, wind up out of the flower's lee and
 * wheel over it. Pure: a pose from the time alone.
 */
export function cranePose(L: PaperLayout, f: Flower, k: number, since: number, o: CranePose): void {
  const h = hash2(f.i * 11 + k, f.j * 7 + 3, L.seed + 90);
  const bell = f.pigment === KIND.bellflower;
  const a0 = f.yaw + (k / FLOCK) * Math.PI * 2 + h * (bell ? 0.12 : 0.5);
  const r0 = 24 + h * 16;
  // A bellflower's leave all at once, to wind out together.
  const t = since - (bell ? 0.5 : 1.1 + k * 0.55);
  if (t <= 0) {
    o.x = f.x + Math.sin(a0) * r0;
    o.z = f.z + Math.cos(a0) * r0;
    o.y = Math.max(L.height(o.x, o.z), 0) + 0.35;
    o.yaw = a0 + 1.9 + h;
    o.bank = 0;
    // It stretches its wings a moment before it goes.
    o.wing = 1.35 - 0.7 * smoothstep(-0.7, 0, t);
    return;
  }
  if (f.pigment === KIND.bellflower) {
    spiral(L, f, k, a0, r0, t, o);
    return;
  }
  const up = smoothstep(0, 9, t);
  const R = lerp(r0, 44 + k * 7, smoothstep(0, 7, t));
  // Constant pace round a widening ring (the angle's integral, near enough for paper).
  const a = a0 + (PACE * t) / (44 + k * 7) + 1.2 * smoothstep(0, 5, t);
  o.x = f.x + Math.sin(a) * R;
  o.z = f.z + Math.cos(a) * R;
  const ground = Math.max(L.height(f.x + Math.sin(a0) * r0, f.z + Math.cos(a0) * r0), 0) + 0.35;
  o.y = lerp(ground, f.heart + 26 + k * 4.5 + 3 * Math.sin(t * 0.5 + k), up);
  o.yaw = a + Math.PI / 2;
  o.bank = -0.32 * smoothstep(0, 3, t);
  // Hard strokes on the way up, then a few beats and a long glide.
  const rest = 0.25 + 0.75 * smoothstep(-0.2, 0.6, Math.sin(t * 0.6 + k * 1.7));
  o.wing = 0.14 + Math.sin(t * 8.5 + k) * 0.75 * lerp(rest, 1, 1 - up);
}

/**
 * A bellflower's cranes: they wind outward evenly, low enough that the colour falling from them
 * is seen to land, and keep to the wide ring they come to.
 */
function spiral(
  L: PaperLayout,
  f: Flower,
  k: number,
  a0: number,
  r0: number,
  t: number,
  o: CranePose,
): void {
  const K = Config.paper;
  const T = K.spiralTime;
  const u = clamp(t / T, 0, 1);
  const s = u * u * (3 - 2 * u);
  const ds = (6 * u * (1 - u)) / T;
  const R = lerp(r0, K.spiral, s);
  const a = a0 + K.spiralTurn * s + (PACE / K.spiral) * t;
  o.x = f.x + Math.sin(a) * R;
  o.z = f.z + Math.cos(a) * R;
  const ground = Math.max(L.height(f.x + Math.sin(a0) * r0, f.z + Math.cos(a0) * r0), 0) + 0.35;
  const y = lerp(ground, f.heart + 24 + (k % 3) * 5, smoothstep(0, 5, t));
  o.y = Math.max(y, L.height(o.x, o.z) + lerp(0.35, 12, smoothstep(0, 2, t)));
  // Nose along the path: out along the spoke, and round.
  o.yaw = a + Math.atan2(R * (K.spiralTurn * ds + PACE / K.spiral), (K.spiral - r0) * ds);
  o.bank = -0.2 * smoothstep(0, 2, t);
  o.wing = 0.12 + Math.sin(t * 8 + k) * lerp(0.75, 0.3, smoothstep(T * 0.6, T + 4, t));
}

/** The great crane, asleep on its lake until `since` >= 0, then on its round over the valley. */
export function greatCranePose(L: PaperLayout, since: number, o: CranePose): void {
  const N = L.nest;
  const t = since - 2.5;
  if (t <= 0) {
    o.x = N.x;
    o.y = N.y + 2.4;
    o.z = N.z;
    o.yaw = N.yaw;
    o.bank = 0;
    o.wing = 1.28 - 0.5 * smoothstep(-2, 0, t);
    return;
  }
  // It leaves on the tangent of a small ring round its nest that widens into the round.
  const go = smoothstep(0, 16, t);
  const R = lerp(0.5, ROUND, go);
  const a = N.yaw - Math.PI / 2 + (GREAT_PACE / ROUND) * t + 1.5 * clamp(t / 16, 0, 1);
  o.x = N.x + Math.sin(a) * R;
  o.z = N.z + Math.cos(a) * R;
  o.y = N.y + 2.4 + (ROUND_Y + 7 * Math.sin(t * 0.11)) * smoothstep(0, 18, t);
  o.yaw = a + Math.PI / 2 - 0.7 * (1 - go);
  o.bank = -0.16 * go;
  o.wing = 0.16 + Math.sin(t * 2.1) * lerp(0.62, 0.34, go);
}
