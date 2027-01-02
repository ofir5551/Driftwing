import { Config } from '../../core/Config';
import { clamp, smoothstep } from '../../core/math';
import type { FlightState } from '../../player/FlightModel';
import type { Gate, GatesLayout } from './GatesLayout';
import { beyond, crossing, offAxis, wrapRealm } from './realms';

/** m a bird can't have flown in a step: it was put there. */
const JUMP = 60;

/**
 * Which world the bird is in (pure): one ring on, or back, from the one it was in. Nothing else
 * ever changes it. Also eases the bird clear of a ring's stone, to whichever side of it the bird
 * was making for, so that bird and eye never part ways at the rim.
 */
export class Ways {
  realm = 0;
  /** The ring gone through in the last step, and which way (1 on, -1 back; 0: none). */
  through: Gate | null = null;
  way = 0;
  /** Rings gone through the same way in a row, negative for backward. */
  run = 0;
  /** Times the same ring was gone through the same way in a row. */
  laps = 0;
  /** Steps since the bird last rose through a ring lying flat. */
  rose = Infinity;
  private last: Gate | null = null;
  private px = NaN;
  private py = NaN;
  private pz = NaN;
  private readonly near: Gate[] = [];

  constructor(private readonly L: GatesLayout) {}

  /** The bird moved to (x, y, z). */
  step(x: number, y: number, z: number): void {
    this.through = null;
    this.way = 0;
    this.rose++;
    const { px, py, pz } = this;
    this.px = x;
    this.py = y;
    this.pz = z;
    if (!(Math.abs(x - px) + Math.abs(y - py) + Math.abs(z - pz) < JUMP)) return;
    this.near.length = 0;
    this.L.gatesNear(x, z, 110, this.near);
    for (const g of this.near) {
      const way = crossing(g, px, py, pz, x, y, z);
      if (way === 0) continue;
      this.realm = wrapRealm(this.realm + way);
      this.through = g;
      this.way = way;
      if (g.flat && way > 0) this.rose = 0;
      this.laps = g === this.last && Math.sign(this.run) === way ? this.laps + 1 : 1;
      this.run = Math.sign(this.run) === way ? this.run + way : way;
      this.last = g;
    }
  }

  /** The world at a place reached from the bird in a straight line. */
  from(x: number, y: number, z: number): number {
    let k = this.realm;
    for (const g of this.near) k += crossing(g, this.px, this.py, this.pz, x, y, z);
    return wrapRealm(k);
  }

  /** m the bird is from the nearest opening it might go through (Infinity: none near). */
  toOpening(): number {
    let d = Infinity;
    for (const g of this.near) {
      const o = Math.max(0, offAxis(g, this.px, this.py, this.pz) - g.r);
      d = Math.min(d, Math.hypot(beyond(g, this.px, this.py, this.pz), o));
    }
    return d;
  }

  /** Eases the bird off the stone of a ring ahead (or one it is passing), inward or out. */
  guide(s: FlightState, dt: number): void {
    const K = Config.gates;
    for (const g of this.near) {
      const d = beyond(g, s.x, s.y, s.z);
      if (Math.abs(d) > K.rimAt) continue;
      const cp = Math.cos(s.pitch);
      const vx = Math.sin(s.yaw) * cp;
      const vy = Math.sin(s.pitch);
      const vz = Math.cos(s.yaw) * cp;
      const vn = vx * g.nx + vy * g.ny + vz * g.nz;
      // Where it will go by: straight on to the ring's plane (or where it is, if going along it).
      const t = vn * d < -0.15 * Math.abs(d) ? clamp(-d / vn, 0, K.rimAt) : 0;
      const ahead = offAxis(g, s.x + vx * t, s.y + vy * t, s.z + vz * t);
      const off = ahead - g.r;
      if (Math.abs(off) > K.rim + 3) continue;
      const o = offAxis(g, s.x, s.y, s.z);
      if (o < 1) continue;
      const out = off > 0.8 ? 1 : -1;
      const k =
        smoothstep(K.rim + 3, K.rim - 1, Math.abs(off)) *
        smoothstep(K.rimAt, K.rimAt * 0.5, Math.abs(d));
      const m = (out * k * K.rimPush * dt) / o;
      s.x += (s.x - g.x - g.nx * d) * m;
      s.y += (s.y - g.y - g.ny * d) * m;
      s.z += (s.z - g.z - g.nz * d) * m;
    }
  }

  /**
   * Keeps a point (the eye) going by a ring on the same side of its stone as the bird did: the
   * nearer the ring's plane, the closer it is held, so the eye is always in the bird's world.
   */
  keep(p: { x: number; y: number; z: number }): void {
    for (const g of this.near) {
      const d = beyond(g, p.x, p.y, p.z);
      const far = Math.abs(d);
      if (far > 14 || Math.abs(beyond(g, this.px, this.py, this.pz)) > 40) continue;
      const o = offAxis(g, p.x, p.y, p.z);
      if (o < 0.5) continue;
      const inside = offAxis(g, this.px, this.py, this.pz) < g.r;
      const most = g.r - 2 + Math.max(0, far - 1.5) * 0.9;
      const least = g.r + 3.2 - Math.max(0, far - 1.5) * 0.9;
      const want = inside ? Math.min(o, most) : Math.max(o, least);
      if (want === o) continue;
      const m = want / o - 1;
      p.x += (p.x - g.x - g.nx * d) * m;
      p.y += (p.y - g.y - g.ny * d) * m;
      p.z += (p.z - g.z - g.nz * d) * m;
    }
  }
}
