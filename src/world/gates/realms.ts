import { smoothstep } from '../../core/math';

/**
 * Four worlds lie over the same hills, and the stone rings standing about are ways between them.
 * Through a ring one sees, and flies, into the next world; back through it, into this one again.
 *
 * Pure. Nothing remembers which world a place belongs to, because no place belongs to one: what
 * a line of sight arrives in depends on the rings it went through. So every wall of a world is
 * the same small sum, here for the bird and in `WAYS` (`air.ts`) for every pixel: count the
 * rings crossed on the way, forward and back.
 */
export const REALMS = 4;
export const GREEN = 0;
export const TIDE = 1;
export const GLOW = 2;
export const FROST = 3;

/** A ring: where its middle is, the way through it that leads on to the next world, its size. */
export interface Ring {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Unit vector: flown through this way, the next world; the other way, the one before. */
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  /** m, the opening's radius. */
  readonly r: number;
}

export const wrapRealm = (k: number): number => ((k % REALMS) + REALMS) % REALMS;

/** How far (m) a place lies beyond a ring's plane, along its way on (behind it: negative). */
export const beyond = (g: Ring, x: number, y: number, z: number): number =>
  (x - g.x) * g.nx + (y - g.y) * g.ny + (z - g.z) * g.nz;

/** m from a ring's axis. */
export function offAxis(g: Ring, x: number, y: number, z: number): number {
  const d = beyond(g, x, y, z);
  return Math.hypot(x - g.x - g.nx * d, y - g.y - g.ny * d, z - g.z - g.nz * d);
}

/** +1 or -1 if the way from a to b leads through the ring (on, or back), 0 if it does not. */
export function crossing(
  g: Ring,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const da = beyond(g, ax, ay, az);
  const db = beyond(g, bx, by, bz);
  // (A place exactly on the plane counts as beyond it, so no step is ever counted twice.)
  if (da < 0 === db < 0) return 0;
  const t = da / (da - db);
  const qx = ax + (bx - ax) * t - g.x;
  const qy = ay + (by - ay) * t - g.y;
  const qz = az + (bz - az) * t - g.z;
  if (qx * qx + qy * qy + qz * qz >= g.r * g.r) return 0;
  return da < 0 ? 1 : -1;
}

/**
 * Which worlds a round thing of radius `slack` may show in, seen from an eye in world `eye`, as
 * bits: one world for most, more for what stands in a ring's opening or behind its rim.
 */
export function worldsOf(
  rings: readonly Ring[],
  n: number,
  eye: number,
  ex: number,
  ey: number,
  ez: number,
  x: number,
  y: number,
  z: number,
  slack: number,
): number {
  let mask = 1 << eye;
  for (let i = 0; i < n; i++) {
    const g = rings[i];
    const da = beyond(g, ex, ey, ez);
    const db = beyond(g, x, y, z);
    const side = da < 0 ? 1 : -1;
    // (m past the ring's plane, from the eye's side of it.)
    const past = db * side;
    if (past < -slack) continue;
    const v = da - db;
    const t = Math.abs(v) < 1e-6 ? 1 : Math.min(1, Math.max(0, da / v));
    const o = Math.hypot(ex + (x - ex) * t - g.x, ey + (y - ey) * t - g.y, ez + (z - ez) * t - g.z);
    // (Seen aslant, a round thing covers more of the ring's plane, and unevenly.)
    const aslant = Math.abs(v) / (Math.hypot(x - ex, y - ey, z - ez) || 1);
    const s = (slack * Math.max(t, 0.05)) / Math.max(aslant * aslant, 0.02);
    if (o > g.r + s) continue;
    const on = side > 0 ? ((mask << 1) | (mask >> 3)) & 15 : ((mask >> 1) | (mask << 3)) & 15;
    mask = o < g.r - s && past > slack ? on : mask | on;
  }
  return mask;
}

/** How far the sea stands over the valleys in the second world (m the land lies lower there). */
export const DROWNED = 12;

/**
 * The same hills in each world (m): as they are; sunk into a sea; worn low under the great
 * mushrooms; and heaved up into mountains. `LIFT` in the shaders is the same.
 */
export function land(realm: number, h: number): number {
  if (realm === TIDE) return h - DROWNED;
  const up = h - 10;
  if (up <= 0) return h;
  if (realm === GLOW) return h - up * up * 0.3 * (1 / (up + 14));
  if (realm === FROST) return h + Math.min(up * up * 0.011, up * 0.9);
  return h;
}

/** 1 in the middle of a ring's opening .. 0 at `reach` m from it. */
export const nearRing = (g: Ring, x: number, y: number, z: number, reach: number): number => {
  const d = Math.abs(beyond(g, x, y, z));
  const o = Math.max(0, offAxis(g, x, y, z) - g.r);
  return 1 - smoothstep(reach * 0.2, reach, Math.hypot(d, o));
};
