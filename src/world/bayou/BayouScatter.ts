import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { createNoise2D, hash2, type Noise2D } from '../noise';
import {
  CABIN_HALF,
  DOCK_LEN,
  type BayouLayout,
  type Cabin,
  type Cypress,
  type Steamer,
} from './BayouLayout';
import { TREE_HEIGHT } from './shapes';

/** Prop kinds (index into BayouDecor's meshes). */
export const P = {
  Cabin: 0,
  Dock: 1,
  Pirogue: 2,
  Post: 3,
  Steamer: 4,
  Knee: 5,
  Lily: 6,
  Reeds: 7,
  Egret: 8,
  Heron: 9,
  Gator: 10,
  Log: 11,
} as const;
export const KINDS = 12;
/** A prop record: kind, x, y, z, yaw, scale, roll, tint 0..1. */
export const PROP_STRIDE = 8;
/** A glow record: x, y, z, yaw, size, kind (0 a window pane, 1 a lantern's globe). */
export const GLOW_STRIDE = 6;
/** Tree types for `Trees`. */
export const T = { Cypress: 0, Oak: 1, Mangrove: 2, Palm: 3, Giant: 4 } as const;
/** A tree record's tint that leaves its height unstretched (Trees scales y by 0.9 + 0.3 t). */
const EXACT = 1 / 3;

export interface BayouChunk {
  ox: number;
  oz: number;
  /** Trees, as `Trees` records (type, x, y, z, scale, yaw, tint). */
  trees: number[];
  /** Big things drawn out to the prop distance: cabins, docks, boats, the steamers. */
  props: number[];
  /** Small things (knees, lilies, reeds, birds, gators, logs), scattered lazily. */
  small: number[] | null;
  glows: number[];
}

export class BayouScatter {
  private readonly nLily: Noise2D;
  private readonly cyps: Cypress[] = [];
  private readonly cabins: Cabin[] = [];
  private readonly steamers: Steamer[] = [];

  constructor(private readonly L: BayouLayout) {
    this.nLily = createNoise2D(L.seed + 811);
  }

  chunk(ox: number, oz: number, size: number): BayouChunk {
    const c: BayouChunk = { ox, oz, trees: [], props: [], small: null, glows: [] };
    this.forest(c, size);
    this.standing(c, size);
    this.sites(c, size);
    return c;
  }

  private inChunk(c: BayouChunk, size: number, x: number, z: number): boolean {
    return x >= c.ox && x < c.ox + size && z >= c.oz && z < c.oz + size;
  }

  /**
   * The forest on the land: mangroves along the water, cypress and oak behind, a palm here and
   * there, each sized to stand just under the canopy the bird skims at that spot.
   */
  private forest(c: BayouChunk, size: number): void {
    const L = this.L;
    const cell = Config.bayou.forestCell;
    const n = Math.ceil(size / cell);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(c.ox / cell) + i;
        const gz = Math.floor(c.oz / cell) + j;
        const x = (gx + 0.15 + hash2(gx, gz, 71) * 0.7) * cell;
        const z = (gz + 0.15 + hash2(gx, gz, 72) * 0.7) * cell;
        if (!this.inChunk(c, size, x, z)) continue;
        const f = L.forest(x, z);
        if (f <= 0.05 || hash2(gx, gz, 73) > f * 0.85) continue;
        const d = L.water(x, z);
        const top = L.canopy(x, z);
        if (top < 2.5) continue;
        const r = hash2(gx, gz, 74);
        let type: number;
        if (d < 11) type = r < 0.8 ? T.Mangrove : T.Cypress;
        else if (d < 30) type = r < 0.55 ? T.Cypress : r < 0.88 ? T.Oak : T.Palm;
        else type = r < 0.35 ? T.Cypress : r < 0.85 ? T.Oak : T.Palm;
        const t = hash2(gx, gz, 77);
        const y = L.height(x, z);
        // Just under the canopy: its height over this tree's own ground, less a little.
        const want = top * (0.82 + 0.16 * hash2(gx, gz, 75));
        const s = want / (TREE_HEIGHT[type] * (0.9 + 0.3 * t));
        // Too small a tree for its kind would be a sapling: leave the spot to the others.
        if (s < 0.4) continue;
        const sc = Math.min(s, type === T.Palm ? 1.1 : 1.5);
        c.trees.push(type, x, y - 0.1, z, sc, hash2(gx, gz, 76) * Math.PI * 2, t);
      }
    // The Old Cypress.
    const G = L.giant;
    if (this.inChunk(c, size, G.x, G.z))
      c.trees.push(T.Giant, G.x, L.height(G.x, G.z) - 0.2, G.z, 1, 0.4, EXACT);
  }

  /** The cypresses standing out in the water, each to its crown's height. */
  private standing(c: BayouChunk, size: number): void {
    const L = this.L;
    const cs = this.cyps;
    cs.length = 0;
    L.cypressesNear(c.ox + size / 2, c.oz + size / 2, size * 0.75, cs);
    for (const cy of cs) {
      if (!this.inChunk(c, size, cy.x, cy.z)) continue;
      const y = L.height(cy.x, cy.z);
      // Crown top at `h` over the water: the shape is 20 m tall at scale 1 from its foot.
      c.trees.push(
        T.Cypress,
        cy.x,
        y,
        cy.z,
        (cy.h - y) / TREE_HEIGHT[T.Cypress],
        cy.t * 6.28,
        EXACT,
      );
    }
  }

  /** Cabins with their docks, boats and lights, and the steamers. */
  private sites(c: BayouChunk, size: number): void {
    const L = this.L;
    const mid = size / 2;
    const cabins = this.cabins;
    cabins.length = 0;
    L.cabinsNear(c.ox + mid, c.oz + mid, size, cabins);
    const H = L.homeCabin;
    if (Math.hypot(H.x - c.ox - mid, H.z - c.oz - mid) < size && !cabins.includes(H))
      cabins.push(H);
    for (const C of cabins) this.cabin(c, size, C);
    const st = this.steamers;
    st.length = 0;
    L.steamersNear(c.ox + mid, c.oz + mid, size, st);
    for (const S of st)
      if (this.inChunk(c, size, S.x, S.z))
        this.prop(c.props, P.Steamer, S.x, -0.7, S.z, S.yaw, 1, S.roll, 0.5);
  }

  private cabin(c: BayouChunk, size: number, C: Cabin): void {
    const fx = Math.sin(C.yaw);
    const fz = Math.cos(C.yaw);
    const rx = Math.cos(C.yaw);
    const rz = -Math.sin(C.yaw);
    const at = (a: number, b: number): [number, number] => [
      C.x + rx * a + fx * b,
      C.z + rz * a + fz * b,
    ];
    const tint = hash2(Math.round(C.x), Math.round(C.z), 91);
    if (this.inChunk(c, size, C.x, C.z)) {
      this.prop(c.props, P.Cabin, C.x, 0, C.z, C.yaw, 1, 0, tint);
      // Windows: two either side of the door, one in each side wall; the porch lantern.
      for (const [a, b, turn] of [
        [-1.6, 1.13, 0],
        [-4.05, -1.2, -Math.PI / 2],
        [4.05, -1.2, Math.PI / 2],
      ] as const) {
        const [x, z] = at(a, b);
        c.glows.push(x, 3.4, z, C.yaw + turn, 1, 0);
      }
      const [lx, lz] = at(-0.4, CABIN_HALF - 0.7);
      c.glows.push(lx, 4.3, lz, 0, 1, 1);
    }
    const [dx, dz] = at(1.9, CABIN_HALF - 0.6);
    if (this.inChunk(c, size, dx, dz)) this.prop(c.props, P.Dock, dx, 0, dz, C.yaw, 1, 0, tint);
    const [px, pz] = at(1.9 + 0.3, CABIN_HALF - 0.6 + DOCK_LEN - 0.2);
    if (this.inChunk(c, size, px, pz)) {
      this.prop(c.props, P.Post, px, 0.95, pz, C.yaw, 1, 0, 0);
      const [gx, gz] = at(1.9 + 0.5, CABIN_HALF - 0.6 + DOCK_LEN - 0.2);
      c.glows.push(gx, 3.05, gz, 0, 0.8, 1);
    }
    const [bx, bz] = at(3.5, CABIN_HALF + DOCK_LEN * 0.55);
    if (this.inChunk(c, size, bx, bz))
      this.prop(c.props, P.Pirogue, bx, -0.05, bz, C.yaw + 0.08, 1, 0.03, tint);
  }

  /** Small things, the first time their chunk comes within reach. */
  props(c: BayouChunk, size: number): void {
    const L = this.L;
    const B = Config.bayou;
    const list: number[] = [];
    const cell = 6;
    const n = Math.ceil(size / cell);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(c.ox / cell) + i;
        const gz = Math.floor(c.oz / cell) + j;
        const x = (gx + hash2(gx, gz, 101)) * cell;
        const z = (gz + hash2(gx, gz, 102)) * cell;
        const d = L.water(x, z);
        const lake = L.wLake;
        const h = hash2(gx, gz, 103);
        const yaw = hash2(gx, gz, 104) * Math.PI * 2;
        const t = hash2(gx, gz, 105);
        if (d > -0.6 && d < 2.2) {
          // Cattails and sawgrass along the water's edge, thickest by the marsh.
          const m = L.marsh(x, z);
          if (h < 0.18 + 0.5 * m)
            this.prop(list, P.Reeds, x, L.height(x, z) - 0.1, z, yaw, 0.8 + t * 0.6, 0, t);
          continue;
        }
        if (d >= 0) continue;
        if (L.openingDist(x, z) < 22) continue;
        // Lily pads where the water lies still: the lakes and the wide channels, in patches.
        const lp = smoothstep(0.1, 0.5, this.nLily(x * 0.02, z * 0.02));
        if (d < -3 && lp > 0 && h < lp * 0.55 * B.lilies * (lake < 0 ? 1 : 0.5)) {
          this.prop(list, P.Lily, x, 0, z, yaw, 0.8 + t * 0.7, 0, t);
          continue;
        }
        const h2 = hash2(gx, gz, 106);
        if (d > -6 && h2 < 0.012 * B.egrets) {
          const heron = h2 < 0.004 * B.egrets;
          this.prop(list, heron ? P.Heron : P.Egret, x, L.height(x, z), z, yaw, 1, 0, t);
          continue;
        }
        if (L.wChan < -5 && h2 > 1 - 0.004 * B.gators) {
          this.prop(
            list,
            P.Gator,
            x,
            -0.22,
            z,
            L.chanHeading(x, z, yaw) + (t - 0.5) * 0.6,
            0.9 + t * 0.3,
            0,
            t,
          );
          continue;
        }
        if (d < -4 && h2 > 0.5 && h2 < 0.503)
          this.prop(list, P.Log, x, -0.12, z, yaw, 0.8 + t * 0.5, 0, t);
      }
    // Knees round the cypresses standing in the water.
    const cs = this.cyps;
    cs.length = 0;
    L.cypressesNear(c.ox + size / 2, c.oz + size / 2, size * 0.75, cs);
    for (const cy of cs) {
      if (!this.inChunk(c, size, cy.x, cy.z)) continue;
      const k = 3 + Math.floor(cy.t * 5);
      for (let q = 0; q < k; q++) {
        const a = cy.t * 40 + q * 2.1;
        const r = 2.2 + ((q * 0.37 + cy.t) % 1) * 3;
        const x = cy.x + Math.sin(a) * r;
        const z = cy.z + Math.cos(a) * r;
        this.prop(list, P.Knee, x, -0.4, z, a, 0.7 + ((q * 0.61) % 1) * 0.7, 0, cy.t);
      }
    }
    c.small = list;
  }

  private prop(
    out: number[],
    kind: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    s: number,
    roll: number,
    tint: number,
  ): void {
    out.push(kind, x, y, z, yaw, s, roll, tint);
  }
}
