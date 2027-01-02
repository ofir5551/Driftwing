import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { Spawn } from '../../levels/World';
import { createNoise2D, fbm, hash2, type Noise2D } from '../noise';

/** A great wooden spool on its hill, waiting for wool. */
export interface Spool {
  /** Its grid cell (0, 0 is the home one, ahead of the spawn and to its right). */
  i: number;
  j: number;
  id: string;
  x: number;
  z: number;
  /** The ground at its foot. */
  y: number;
}

export interface Stead {
  x: number;
  y: number;
  z: number;
  yaw: number;
  s: number;
}

export interface Village {
  x: number;
  z: number;
  houses: Stead[];
  mill: Stead | null;
}

/** What is sewn (or sown) on a patch. */
export const KIND = { meadow: 0, crop: 1, flower: 2, orchard: 3, print: 4 } as const;
export const KINDS = 5;

/** Where a point lies on the quilt (filled by `patch`). */
export interface Patch {
  /** The patch's own number, 0..1. */
  id: number;
  kind: number;
  /** m along and across it, from its middle. */
  u: number;
  v: number;
  /** m to its nearest seam. */
  edge: number;
}

export const VILLAGE_R = 58;
/** The rows of patches lie at this angle to the compass. */
export const TILT = 0.38;
const COS = Math.cos(TILT);
const SIN = Math.sin(TILT);

/** The cat asleep to the left of the start: where, and how big it lies (m). */
export const CAT = { x: 318, z: 128, r: 27, top: 21, yaw: 2.35 } as const;
/** The home lake, beyond the first spool and to the left. */
const LAKE = { x: 150, z: 610, r: 125 };
/** Share of each kind of patch, summed. */
const KIND_TO = [0.34, 0.58, 0.74, 0.86, 1] as const;

/** The seams' slow wander, the same in the land's shader (`PATCH_PARS`). */
export const patchU = (a: number, b: number): number =>
  a + 15 * Math.sin(b * 0.0105 + 1.7) + 6 * Math.sin(b * 0.023);
export const patchV = (a: number, b: number): number =>
  b + 15 * Math.sin(a * 0.0093 + 0.4) + 6 * Math.sin(a * 0.021 + 2);

/**
 * The Patchwork Year's plan (pure): soft rolling hills under one great quilt, ribbons of river
 * and lake, a spool on a hill in most grid cells, villages, woods, and a cat asleep. Nothing is
 * solid: spools, crowns, roofs and the cat are all soft ground to glide over.
 */
export class QuiltLayout {
  readonly spawn: Spawn;
  private readonly nBroad: Noise2D;
  private readonly nHill: Noise2D;
  private readonly nRidge: Noise2D;
  private readonly nRiver: Noise2D;
  private readonly nWood: Noise2D;
  private readonly spools = new Map<number, Spool | null>();
  private readonly villages = new Map<number, Village | null>();
  /** Filled by `patch`. */
  readonly p: Patch = { id: 0, kind: 0, u: 0, v: 0, edge: 0 };

  constructor(readonly seed: number) {
    this.nBroad = createNoise2D(seed + 2100);
    this.nHill = createNoise2D(seed + 2101);
    this.nRidge = createNoise2D(seed + 2102);
    this.nRiver = createNoise2D(seed + 2103);
    this.nWood = createNoise2D(seed + 2104);
    this.spawn = { x: 0, y: Math.max(this.height(0, 0), 0) + 30, z: 0, yaw: 0 };
  }

  private river(x: number, z: number): number {
    return fbm(this.nRiver, x * 0.00088, z * 0.00088, 2);
  }

  /** The land (m): every slope soft, as over something asleep. */
  height(x: number, z: number): number {
    const c = fbm(this.nBroad, x * 0.00095, z * 0.00095, 2);
    const h = fbm(this.nHill, x * 0.0036, z * 0.0036, 2);
    const back = smoothstep(420, 900, Math.hypot(x, z - 260));
    const r = 1 - Math.abs(this.nRidge(x * 0.0017, z * 0.0017));
    let y = 20 + c * 24 + h * 15 + smoothstep(0.1, 0.5, c) * r * r * 88 * back;
    // Rivers along a slow noise's zero contour: a broad meadow, then a bed under the water.
    const v = this.river(x, z);
    const gx = (this.river(x + 4, z) - v) / 4;
    const gz = (this.river(x, z + 4) - v) / 4;
    const d = Math.abs(v) / Math.max(Math.hypot(gx, gz), 0.0003);
    y = lerp(y, Math.min(y, 7 + h * 4), 1 - smoothstep(50, 200, d));
    y = lerp(Math.min(y, -4), y, smoothstep(17, 50, d));
    // The opening: open country from behind the spawn to past the first spool.
    const open = 1 - smoothstep(150, 400, Math.hypot(x - 30, z - clamp(z, -80, 420)));
    y = lerp(y, 11 + h * 8 + smoothstep(70, 260, Math.abs(x)) * 7, open);
    const l = Math.hypot(x - LAKE.x, (z - LAKE.z) * 0.85) + h * 16;
    y = lerp(Math.min(y, -5), y, smoothstep(LAKE.r * 0.66, LAKE.r * 1.15, l));
    return y;
  }

  /** The steepest the land rises over `r` m round x,z (rise per metre). */
  private slope(x: number, z: number, r: number): number {
    const h = this.height(x, z);
    let s = 0;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      s = Math.max(s, Math.abs(this.height(x + Math.sin(a) * r, z + Math.cos(a) * r) - h) / r);
    }
    return s;
  }

  /** The patch x,z lies on (into `this.p`). `PATCH_PARS` in the shader is the same. */
  patch(x: number, z: number): Patch {
    const P = Config.quilt.patch;
    const a = x * COS + z * SIN;
    const b = z * COS - x * SIN;
    const u0 = patchU(a, b);
    const v0 = patchV(a, b);
    const j = Math.floor(v0 / P);
    const W = P * 1.3;
    // Every row is laid a little further along, as bricks are, so no seam runs on for ever.
    const u1 = u0 + hash2(j, 31, 5) * W;
    const i = Math.floor(u1 / W);
    let u = u1 - (i + 0.5) * W;
    let v = v0 - (j + 0.5) * P;
    let hu = W / 2;
    let hv = P / 2;
    let su = 0;
    let sv = 0;
    // Some patches are two: halved across or along.
    const cut = hash2(i, j, 11);
    if (cut < 0.34) {
      su = u < 0 ? 0 : 1;
      hu /= 2;
      u += su ? -hu : hu;
    } else if (cut < 0.5) {
      sv = v < 0 ? 0 : 1;
      hv /= 2;
      v += sv ? -hv : hv;
    }
    const out = this.p;
    out.id = hash2(i * 2 + su, j * 2 + sv, 17);
    const k = hash2(i * 2 + su, j * 2 + sv, 23);
    out.kind = 0;
    while (k >= KIND_TO[out.kind]) out.kind++;
    out.u = u;
    out.v = v;
    out.edge = Math.min(hu - Math.abs(u), hv - Math.abs(v));
    return out;
  }

  /** The spool of grid cell (i, j), if its land suits one. */
  spool(i: number, j: number): Spool | null {
    const k = (i + 0x8000) * 0x10000 + (j + 0x8000);
    let f = this.spools.get(k);
    if (f === undefined) {
      f = this.stand(i, j);
      this.spools.set(k, f);
    }
    return f;
  }

  private stand(i: number, j: number): Spool | null {
    const K = Config.quilt;
    const C = K.spoolCell;
    const cx = i * C - K.ring;
    const cz = j * C + K.spoolAhead;
    let x = cx;
    let z = cz;
    let y = this.height(x, z);
    if (i !== 0 || j !== 0) {
      let best = -Infinity;
      for (let n = 0; n < 9; n++) {
        const px = cx + (hash2(i * 9 + n + 41, j + 5, this.seed + 20) - 0.5) * C * 0.42;
        const pz = cz + (hash2(i + 3, j * 9 + n + 77, this.seed + 21) - 0.5) * C * 0.42;
        const h = this.height(px, pz);
        if (h < 5 || h > 62 || Math.hypot(px - CAT.x, pz - CAT.z) < 170) continue;
        const score = h - this.slope(px, pz, 40) * 110;
        if (score > best) {
          best = score;
          x = px;
          z = pz;
          y = h;
        }
      }
      if (best === -Infinity) return null;
    }
    return { i, j, id: `spool:${i},${j}`, x, z, y };
  }

  /** Spools within `R` of x,z, pushed into `out`. */
  spoolsNear(x: number, z: number, R: number, out: Spool[]): void {
    const C = Config.quilt.spoolCell;
    const A = Config.quilt.spoolAhead;
    for (let j = Math.round((z - A - R) / C); j <= Math.round((z - A + R) / C); j++)
      for (let i = Math.round((x - R) / C); i <= Math.round((x + R) / C); i++) {
        const f = this.spool(i, j);
        if (f && (f.x - x) ** 2 + (f.z - z) ** 2 < R * R) out.push(f);
      }
  }

  /** The nearest spool to x,z within `R`, or null. */
  spoolNear(x: number, z: number, R: number): Spool | null {
    const C = Config.quilt.spoolCell;
    const ci = Math.round((x + Config.quilt.ring) / C);
    const cj = Math.round((z - Config.quilt.spoolAhead) / C);
    let best: Spool | null = null;
    let bd = R * R;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const f = this.spool(i, j);
        if (!f) continue;
        const d = (f.x - x) ** 2 + (f.z - z) ** 2;
        if (d < bd) {
          bd = d;
          best = f;
        }
      }
    return best;
  }

  spoolDist(x: number, z: number): number {
    const f = this.spoolNear(x, z, 1e5);
    return f ? Math.hypot(f.x - x, f.z - z) : 1e5;
  }

  /** The village of grid cell (i, j), if there is one. */
  village(i: number, j: number): Village | null {
    const k = (i + 0x8000) * 0x10000 + (j + 0x8000);
    let v = this.villages.get(k);
    if (v === undefined) {
      v = this.settle(i, j);
      this.villages.set(k, v);
    }
    return v;
  }

  private settle(i: number, j: number): Village | null {
    const K = Config.quilt;
    const C = K.villageCell;
    const s = this.seed;
    const home = i === 0 && j === 0;
    if (!home && hash2(i + 61, j + 17, s + 30) > K.villages) return null;
    let x = 128;
    let z = 372;
    if (!home) {
      let best = 0.26;
      let ok = false;
      for (let n = 0; n < 6; n++) {
        const px = i * C + (hash2(i * 7 + n + 5, j + 91, s + 31) - 0.5) * C * 0.6;
        const pz = j * C + (hash2(i + 83, j * 7 + n + 3, s + 32) - 0.5) * C * 0.6;
        const y = this.height(px, pz);
        if (y < 5 || y > 48) continue;
        const sl = this.slope(px, pz, 40);
        if (sl >= best || this.spoolDist(px, pz) < VILLAGE_R + 75) continue;
        if (Math.hypot(px - CAT.x, pz - CAT.z) < 150) continue;
        best = sl;
        x = px;
        z = pz;
        ok = true;
      }
      if (!ok || Math.hypot(x, z - 150) < 190) return null;
    }
    const v: Village = { x, z, houses: [], mill: null };
    const n = 7 + Math.floor(hash2(i + 7, j + 5, s + 33) * 6);
    const turn = hash2(i, j + 3, s + 34) * 6;
    for (let k = 0; k < n * 2 && v.houses.length < n; k++) {
      // A sunflower's spiral, loosened: close together, never touching.
      const r = 10 + Math.sqrt(k / (n * 2)) * (VILLAGE_R - 18);
      const a = turn + k * 2.4 + (hash2(k, i * 31 + j, s + 35) - 0.5) * 0.5;
      const hx = x + Math.sin(a) * r;
      const hz = z + Math.cos(a) * r;
      const y = this.height(hx, hz);
      if (y < 2.5 || this.slope(hx, hz, 6) > 0.4) continue;
      if (v.houses.some((h) => Math.hypot(h.x - hx, h.z - hz) < 15.5)) continue;
      v.houses.push({
        x: hx,
        y: y - 0.5,
        z: hz,
        yaw: a + (hash2(k + 9, i + j * 13, s + 37) - 0.5) * 0.9,
        s: 0.9 + hash2(k, i * 17 + j * 5, s + 36) * 0.4,
      });
    }
    if (v.houses.length < 3) return null;
    for (let k = 0; k < 5 && !v.mill; k++) {
      const a = turn + 1.1 + k * 1.3;
      const mx = x + Math.sin(a) * (VILLAGE_R + 4);
      const mz = z + Math.cos(a) * (VILLAGE_R + 4);
      const y = this.height(mx, mz);
      if (y > 4 && !v.houses.some((h) => Math.hypot(h.x - mx, h.z - mz) < 18))
        v.mill = { x: mx, y: y - 0.4, z: mz, yaw: a, s: 1 };
    }
    return v;
  }

  /** The nearest village within `R` of x,z, or null. */
  villageNear(x: number, z: number, R: number): Village | null {
    const C = Config.quilt.villageCell;
    const ci = Math.round(x / C);
    const cj = Math.round(z / C);
    let best: Village | null = null;
    let bd = R;
    for (let j = cj - 1; j <= cj + 1; j++)
      for (let i = ci - 1; i <= ci + 1; i++) {
        const v = this.village(i, j);
        if (!v) continue;
        const d = Math.hypot(v.x - x, v.z - z);
        if (d < bd) {
          bd = d;
          best = v;
        }
      }
    return best;
  }

  /** 0..1: how wooded the land is at x,z. */
  grove(x: number, z: number): number {
    const g = smoothstep(0.02, 0.34, fbm(this.nWood, x * 0.0048, z * 0.0048, 2));
    if (g <= 0) return 0;
    const y = this.height(x, z);
    if (y < 1.5) return 0;
    let k = g * smoothstep(1.5, 4, y);
    k *= this.clearing(x, z);
    return k;
  }

  /** 0..1: how far trees may stand here: not round a spool or the cat, in a village or the first run. */
  clearing(x: number, z: number): number {
    let k = smoothstep(Config.quilt.ring + 12, Config.quilt.ring + 34, this.spoolDist(x, z));
    k *= smoothstep(34, 62, Math.hypot(x - CAT.x, z - CAT.z));
    k *= smoothstep(20, 48, Math.hypot(x, z - clamp(z, -40, 320)));
    if (k <= 0) return 0;
    const v = this.villageNear(x, z, VILLAGE_R + 24);
    if (v) k *= smoothstep(VILLAGE_R - 4, VILLAGE_R + 20, Math.hypot(v.x - x, v.z - z));
    return k;
  }

  /** The cat's back over x,z (m above the ground it lies on; 0 beside it). */
  cat(x: number, z: number): number {
    const q = ((x - CAT.x) ** 2 + (z - CAT.z) ** 2) / (CAT.r * CAT.r);
    return q < 1 ? CAT.top * Math.sqrt(1 - q) : 0;
  }

  /** What the bird's shadow falls on: the land (or water), a wood's crowns, the cat. */
  surface(x: number, z: number): number {
    const y = this.height(x, z);
    if (y <= 0) return 0;
    return y + Config.quilt.canopy * smoothstep(0.15, 0.55, this.grove(x, z)) + this.cat(x, z);
  }

  /** The ground the bird's floor follows: land, woods, roofs, the cat and the spools. */
  flightGround(x: number, z: number): number {
    const K = Config.quilt;
    let y = this.height(x, z);
    if (y > 0) y += K.canopy * smoothstep(0.15, 0.55, this.grove(x, z));
    const v = this.villageNear(x, z, VILLAGE_R + 30);
    if (v) {
      const d = Math.hypot(v.x - x, v.z - z);
      y += K.roofs * (1 - smoothstep(VILLAGE_R, VILLAGE_R + 30, d));
    }
    const c = Math.hypot(x - CAT.x, z - CAT.z);
    if (c < CAT.r + 30) y += CAT.top * (1 - smoothstep(CAT.r * 0.5, CAT.r + 30, c));
    const f = this.spoolNear(x, z, 34);
    if (f) {
      const d = Math.hypot(f.x - x, f.z - z);
      y = Math.max(y, lerp(f.y + K.spoolTop + 4, y, smoothstep(9, 34, d)));
    }
    return y;
  }
}
