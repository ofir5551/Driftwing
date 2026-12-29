import { Config } from '../../core/Config';
import { angleDelta, clamp } from '../../core/math';
import type { FlightInput, FlightState } from '../../player/FlightModel';
import { glanceOffWall } from '../city/collide';

type Vec = { x: number; y: number; z: number };

/**
 * A level whose solids are one signed distance, met from every side (Quiet Orbit's bodies,
 * Whalesong Deep's reefs and wrecks).
 */
export interface Solids {
  /** Signed distance (m) to anything solid (< 0 inside). */
  solid(x: number, y: number, z: number): number;
  /** The unit way out at a point, into `out`. */
  normal(x: number, y: number, z: number, out: Vec): unknown;
  /** Moves a point out to `margin` m clear; `out` gets the way it was pushed. */
  push(p: Vec, margin: number, out: Vec): unknown;
}

const n: Vec = { x: 0, y: 1, z: 0 };

/**
 * Look about a second ahead along the bird's own line; if something solid lies there, ease the
 * nose along its surface, up or down as well as to the side (the outward direction of the
 * distance field says which way is out). Strength grows as it nears. Pure, like `glance`.
 */
export function avoid(s: FlightState, input: FlightInput, L: Solids): void {
  const cp = Math.cos(s.pitch);
  const fx = Math.sin(s.yaw) * cp;
  const fy = Math.sin(s.pitch);
  const fz = Math.cos(s.yaw) * cp;
  const range = Math.max(28, s.speed * 1.1);
  // March the distance field: each step as long as the field says is safe.
  let t = 0;
  let hit = false;
  while (t < range) {
    const d = L.solid(s.x + fx * t, s.y + fy * t, s.z + fz * t);
    if (d < 2.6) {
      hit = true;
      break;
    }
    t += clamp(d - 1.5, 2, 24);
  }
  if (!hit) return;
  L.normal(s.x + fx * t, s.y + fy * t, s.z + fz * t, n);
  const k = 1 - t / range;
  const pull = clamp(k * 1.9, 0, 1);
  // Sideways: turn toward the side the surface faces. Head on, keep to the way already turning.
  const rx = -Math.cos(s.yaw);
  const rz = Math.sin(s.yaw);
  let side = n.x * rx + n.z * rz;
  if (Math.abs(side) < 0.12 && Math.abs(n.y) < 0.4) side = s.turnSpring.x > 0 ? -0.5 : 0.5;
  input.steerX = clamp(
    input.steerX + Math.sign(side) * Math.min(1, Math.abs(side) * 2) * pull,
    -1,
    1,
  );
  input.steerY = clamp(input.steerY + clamp(n.y * 1.6, -1, 1) * pull, -1, 1);
}

/** Out of anything touched, and along it: never a stop. Returns the contact's strength. */
export function glance(s: FlightState, L: Solids, size: number): number {
  if (L.solid(s.x, s.y, s.z) >= size) return 0;
  L.push(s, size, n);
  const flat = Math.hypot(n.x, n.z);
  if (flat > 0.25) glanceOffWall(s, n.x / flat, n.z / flat);
  if (Math.abs(n.y) > 0.25) {
    // Off a floor or a ceiling: the nose comes round to run along it.
    const want = n.y > 0 ? Math.max(s.pitch, 0.12 * n.y) : Math.min(s.pitch, 0.12 * n.y);
    s.pitchSpring.x += angleDelta(s.pitch, want) * 0.4;
    s.pitch = clamp(s.pitchSpring.x, -Config.flight.maxDive * 1.5, Config.flight.maxClimb * 2);
  }
  return 0.35;
}
