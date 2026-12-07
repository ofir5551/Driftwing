import { smoothstep } from '../../core/math';
import { hash2 } from '../noise';
import type { Berg, Colony, GlacierLayout, Station } from './GlacierLayout';

/** Prop kinds (the decor's instanced meshes, in this order). */
export const P = {
  Hut: 0,
  Mast: 1,
  Dome: 2,
  Drums: 3,
  Flag: 4,
  Penguin: 5,
  Seal: 6,
  Bird: 7,
  Floe: 8,
} as const;
export const PROP_KINDS = 9;
/** Floats per prop record: kind, x, y, z, yaw, move, sx, sy, sz, tint. */
export const PROP_STRIDE = 10;

function push(
  out: number[],
  kind: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  move: number,
  sx: number,
  sy: number,
  sz: number,
  tint: number,
): void {
  out.push(kind, x, y, z, yaw, move, sx, sy, sz, tint);
}

/**
 * The Glacier Shelf's small things per chunk, pure and seeded (unit-tested): the stations
 * (huts on stilts, a mast, a radome, fuel drums and flags) and the pans of sea ice on the
 * water, placed eagerly; and, lazily within prop distance, the emperor penguins (each huddle a
 * tight crowd with stragglers and a line plodding to the edge), seals hauled out on the bigger
 * floes, and snow petrels wheeling along the cliffs.
 */
export class GlacierScatter {
  private readonly stations: Station[] = [];
  private readonly colonies: Colony[] = [];

  constructor(private readonly L: GlacierLayout) {}

  /** The stations' parts whose station stands in the chunk, and the chunk's floes. */
  sites(ox: number, oz: number, size: number, out: number[]): void {
    const L = this.L;
    const inChunk = (x: number, z: number) => x >= ox && x < ox + size && z >= oz && z < oz + size;
    for (const st of L.stationsNear(ox + size / 2, oz + size / 2, size, this.stations)) {
      if (!inChunk(st.x, st.z)) continue;
      this.station(st, out);
    }
    this.floes(ox, oz, size, (x, z, yaw, s) =>
      push(out, P.Floe, x, 0, z, yaw, 0, s, 1, s * 0.8, 0),
    );
  }

  /** One station's parts. */
  private station(st: Station, out: number[]): void {
    const L = this.L;
    const fx = Math.sin(st.yaw);
    const fz = Math.cos(st.yaw);
    for (const h of st.huts)
      push(out, P.Hut, h.x, h.y0, h.z, h.yaw, 0, h.w / 10, 1, h.d / 5.5, h.paint / 4 + 0.01);
    const M = st.mast;
    push(out, P.Mast, M.x, M.y0, M.z, st.yaw, 0, 1, 1, 1, 0);
    const D = st.dome;
    if (D) push(out, P.Dome, D.x, D.y0, D.z, st.yaw, 0, 1, 1, 1, 0);
    // Drums by the huts, flags at the row's ends and one at the cliff's lip.
    const n = st.huts.length;
    const first = st.huts[0];
    const last = st.huts[n - 1];
    for (let k = 0; k < 3; k++) {
      const h = hash2(k, Math.round(st.x), L.seed + 1181);
      const src = st.huts[Math.floor(h * n) % n];
      const x = src.x - fx * (src.d / 2 + 2.5) + Math.cos(st.yaw) * (h - 0.5) * 6;
      const z = src.z - fz * (src.d / 2 + 2.5) - Math.sin(st.yaw) * (h - 0.5) * 6;
      push(out, P.Drums, x, L.height(x, z), z, st.yaw + h * 2, 0, 1, 1, 1, k === 0 ? 0.3 : 0.75);
    }
    for (const [h, side] of [
      [first, -1],
      [last, 1],
    ] as const) {
      const x = h.x + Math.cos(h.yaw) * side * (h.w / 2 + 3) + fx * 3;
      const z = h.z - Math.sin(h.yaw) * side * (h.w / 2 + 3) + fz * 3;
      push(
        out,
        P.Flag,
        x,
        L.height(x, z),
        z,
        st.yaw - Math.PI / 2,
        0,
        1,
        1,
        1,
        side < 0 ? 0.1 : 0.6,
      );
    }
  }

  /** Pans of sea ice on the water: brash along the cliffs, wider pans out at sea. */
  floes(
    ox: number,
    oz: number,
    size: number,
    fn: (x: number, z: number, yaw: number, s: number) => void,
  ): void {
    const L = this.L;
    const seed = L.seed;
    const fc = 26;
    const S = L.spawn;
    for (let j = Math.ceil(oz / fc); j < Math.ceil((oz + size) / fc); j++)
      for (let i = Math.ceil(ox / fc); i < Math.ceil((ox + size) / fc); i++) {
        const x = (i + hash2(i, j, seed + 1191)) * fc;
        const z = (j + hash2(i, j, seed + 1192)) * fc;
        const b = L.bank(x, z);
        if (b > -4) continue;
        const sea = L.sb < 0;
        // Brash gathers at the foot of the cliffs; out at sea the pans are bigger and fewer.
        const p = sea ? 0.18 : 0.1 + 0.35 * (1 - smoothstep(-4, -22, b));
        if (hash2(i, j, seed + 1193) > p) continue;
        const h = hash2(i, j, seed + 1194);
        const s = sea ? 2.5 + 6 * h * h : 1.2 + 3 * h * h;
        if (L.bergsNear(x, z, s + 3, this.bergScratch).length > 0) continue;
        // Never right on the opening run's line (a pan under the first wisps reads as a target).
        if (Math.hypot(x - S.x, z - S.z) < 30) continue;
        fn(x, z, hash2(i, j, seed + 1195) * Math.PI * 2, s);
      }
  }

  private readonly bergScratch: Berg[] = [];

  /** Penguins, seals and petrels in the chunk (lazily, within prop distance). */
  props(ox: number, oz: number, size: number, out: number[]): void {
    const L = this.L;
    const seed = L.seed;
    const inChunk = (x: number, z: number) => x >= ox && x < ox + size && z >= oz && z < oz + size;
    for (const c of L.coloniesNear(ox + size / 2, oz + size / 2, size, this.colonies))
      if (inChunk(c.x, c.z)) this.huddle(c, out);
    // A seal hauled out on some of the bigger pans.
    this.floes(ox, oz, size, (x, z, yaw, s) => {
      if (s < 4 || hash2(Math.round(x), Math.round(z), seed + 1201) > 0.4) return;
      push(out, P.Seal, x + Math.cos(yaw) * s * 0.2, 0.22, z, yaw + 1.2, 0, 1, 1, 1, 0);
    });
    // Snow petrels wheel along the cliffs, over the lip.
    const bc = 110;
    for (let j = Math.ceil(oz / bc); j < Math.ceil((oz + size) / bc); j++)
      for (let i = Math.ceil(ox / bc); i < Math.ceil((ox + size) / bc); i++) {
        if (hash2(i, j, seed + 1202) > 0.35) continue;
        const x = (i + hash2(i, j, seed + 1203)) * bc;
        const z = (j + hash2(i, j, seed + 1204)) * bc;
        const b = L.bank(x, z);
        if (b < -40 || b > 12) continue;
        const n = 2 + Math.floor(hash2(i, j, seed + 1205) * 4);
        for (let k = 0; k < n; k++) {
          const h = hash2(k, i * 31 + j, seed + 1206);
          const r = 9 + 16 * h;
          push(
            out,
            P.Bird,
            x + (h - 0.5) * 20,
            L.top(x, z) + 6 + 18 * hash2(k, j, seed + 1207),
            z + (hash2(k, i, seed + 1208) - 0.5) * 20,
            0,
            h > 0.5 ? r : -r,
            0.85,
            0.85,
            0.85,
            0,
          );
        }
      }
  }

  /**
   * An emperor huddle: a tight crowd packed shoulder to shoulder (all facing one way, out of
   * the wind), stragglers round it, and a line plodding off toward the edge.
   */
  private huddle(c: Colony, out: number[]): void {
    const L = this.L;
    const seed = L.seed + Math.round(c.seed * 1000);
    const core = c.r * 0.55;
    const sp = 0.62;
    const wind = c.seed * Math.PI * 2;
    let n = 0;
    for (let j = -Math.ceil(core / sp); j <= Math.ceil(core / sp); j++)
      for (let i = -Math.ceil(core / sp); i <= Math.ceil(core / sp); i++) {
        const x0 = (i + (j & 1) * 0.5) * sp;
        const z0 = j * sp * 0.87;
        if (Math.hypot(x0, z0) > core) continue;
        const h = hash2(i, j, seed + 1211);
        const x = c.x + x0 + (h - 0.5) * 0.2;
        const z = c.z + z0 + (hash2(j, i, seed + 1212) - 0.5) * 0.2;
        if (n++ > 260) return;
        push(
          out,
          P.Penguin,
          x,
          L.height(x, z),
          z,
          wind + (h - 0.5) * 0.5,
          0,
          1,
          0.92 + 0.16 * h,
          1,
          0,
        );
      }
    // Stragglers in the ring round the crowd.
    for (let k = 0; k < 24; k++) {
      const a = hash2(k, 1, seed + 1213) * Math.PI * 2;
      const r = core + 1 + (c.r - core) * hash2(k, 2, seed + 1213);
      const x = c.x + Math.sin(a) * r;
      const z = c.z + Math.cos(a) * r;
      push(out, P.Penguin, x, L.height(x, z), z, hash2(k, 3, seed + 1213) * 6.28, 0, 1, 1, 1, 0);
    }
    // A line toward the nearest edge, one behind the other.
    const e = 4;
    const gx = L.bank(c.x + e, c.z) - L.bank(c.x - e, c.z);
    const gz = L.bank(c.x, c.z + e) - L.bank(c.x, c.z - e);
    const g = Math.hypot(gx, gz) || 1;
    const dx = -gx / g;
    const dz = -gz / g;
    const yaw = Math.atan2(dx, dz);
    for (let k = 0; k < 9; k++) {
      const d = c.r + 4 + k * 1.7 + hash2(k, 4, seed + 1214) * 0.6;
      const x = c.x + dx * d + (hash2(k, 5, seed + 1214) - 0.5) * 0.6;
      const z = c.z + dz * d;
      if (L.bank(x, z) < 6) break;
      push(out, P.Penguin, x, L.height(x, z), z, yaw, 0, 1, 1, 1, 0);
    }
  }
}
