import { Config } from '../../core/Config';
import { hash2, mulberry32 } from '../noise';
import { BK, BLOCK, type Building, type IvyLayout } from './IvyLayout';

/**
 * Ivy City's scenery per chunk, as plain number lists (pure: no Three.js, unit-tested): the
 * buildings of the blocks centred in the chunk (and the wall stubs of every fallen-in top), the
 * trees that took the city back (woods, parks, street trees, rooftop gardens, saplings out of
 * the broken tops), the highways' spans and columns (eager: seen from afar), and the small
 * things (lazy, within prop distance): rusted cars and buses, leaning lamps, rubble, lily pads,
 * deer, ivy curtains down the walls and water tanks on the roofs.
 */

/** Tree types in the shared Trees meshes. */
export const ROUND = 0;
export const POPLAR = 1;
export const BUSH = 2;
export const PINE = 3;

/** Prop kinds (one instanced mesh each). */
export const P = {
  Deck: 0,
  Column: 1,
  Slab: 2,
  Car: 3,
  Bus: 4,
  Lamp: 5,
  Rubble: 6,
  Lily: 7,
  Deer: 8,
  Grazer: 9,
  Tank: 10,
  Vine: 11,
} as const;
export const KINDS = 12;
/** Floats per prop record: kind, x, y, z, yaw, tilt, sx, sy, sz, tint. */
export const PROP_STRIDE = 10;
/**
 * Floats per box (a building, or a wall stub of a fallen-in top): centre x, base y, centre z,
 * width, height, depth, style, ivy, seed, stub (1 for a wall stub).
 */
export const BOX_STRIDE = 10;

/** One chunk's Ivy City scenery. */
export interface IvyChunk {
  ox: number;
  oz: number;
  /** Boxes (BOX_STRIDE) of the buildings centred in the chunk. */
  boxes: number[];
  /** Trees in the Trees stride: type, x, y, z, scale, rotY, tint. */
  trees: number[];
  /** Highway spans and columns (PROP_STRIDE), scattered when the chunk is built. */
  built: number[];
  /** Small things (PROP_STRIDE), scattered the first time the chunk comes within prop distance. */
  props: number[] | null;
}

function push(
  out: number[],
  kind: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  tilt: number,
  sx: number,
  sy: number,
  sz: number,
  tint: number,
): void {
  out.push(kind, x, y, z, yaw, tilt, sx, sy, sz, tint);
}

const inChunk = (x: number, z: number, ox: number, oz: number, size: number) =>
  x >= ox && x < ox + size && z >= oz && z < oz + size;

export class IvyScatter {
  constructor(private readonly L: IvyLayout) {}

  /** The eager part of a chunk: buildings, trees, highways. */
  chunk(ox: number, oz: number, size: number): IvyChunk {
    const out: IvyChunk = { ox, oz, boxes: [], trees: [], built: [], props: null };
    const L = this.L;
    for (let j = Math.floor(oz / L.PS) - 1; j <= Math.floor((oz + size) / L.PS); j++)
      for (let i = Math.floor(ox / L.PA) - 1; i <= Math.floor((ox + size) / L.PA); i++) {
        const b = L.block(i, j);
        if (!inChunk((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, ox, oz, size)) continue;
        for (const B of b.buildings) this.building(B, out);
      }
    this.woods(ox, oz, size, out.trees);
    this.streetTrees(ox, oz, size, out.trees);
    this.highways(ox, oz, size, out.built);
    return out;
  }

  /** The Crown Tower's boxes: its shaft and the broken walls round the great tree's foot. */
  crownBoxes(): number[] {
    const C = this.L.crown;
    const out: IvyChunk = { ox: 0, oz: 0, boxes: [], trees: [], built: [], props: null };
    this.building(
      {
        x0: C.x - C.half,
        z0: C.z - C.half,
        x1: C.x + C.half,
        z1: C.z + C.half,
        y0: C.y0,
        y1: C.y1,
        top: C.walls,
        kind: BK.Tower,
        crown: C.walls - C.y1,
        garden: false,
        ivy: 0.75,
        style: 0,
        seed: 0.37,
      },
      out,
    );
    return out.boxes;
  }

  /** A building's box, its fallen-in top's wall stubs, its roof garden or saplings. */
  private building(B: Building, out: IvyChunk): void {
    const w = B.x1 - B.x0;
    const d = B.z1 - B.z0;
    const cx = (B.x0 + B.x1) / 2;
    const cz = (B.z0 + B.z1) / 2;
    out.boxes.push(cx, B.y0, cz, w, B.y1 - B.y0, d, B.style, B.ivy, B.seed, 0);
    const rand = mulberry32(Math.floor(B.seed * 1e9) + 7);
    if (B.crown > 0) {
      // The walls stand jagged round the break: each face in a few stubs of different heights,
      // some fallen away entirely; floors show as ledges inside.
      const t = 0.7;
      const faces: [number, number, number, number][] = [
        [B.x0, B.z0, B.x1, B.z0 + t],
        [B.x0, B.z1 - t, B.x1, B.z1],
        [B.x0, B.z0, B.x0 + t, B.z1],
        [B.x1 - t, B.z0, B.x1, B.z1],
      ];
      for (const [fx0, fz0, fx1, fz1] of faces) {
        const n = 2 + Math.floor(rand() * 3);
        const alongX = fx1 - fx0 > fz1 - fz0;
        for (let k = 0; k < n; k++) {
          if (rand() < 0.25) continue;
          const h = B.crown * (0.25 + 0.75 * rand());
          const a0 = k / n;
          const a1 = (k + 1) / n;
          const sx0 = alongX ? fx0 + (fx1 - fx0) * a0 : fx0;
          const sx1 = alongX ? fx0 + (fx1 - fx0) * a1 : fx1;
          const sz0 = alongX ? fz0 : fz0 + (fz1 - fz0) * a0;
          const sz1 = alongX ? fz1 : fz0 + (fz1 - fz0) * a1;
          out.boxes.push(
            (sx0 + sx1) / 2,
            B.y1 - 0.5,
            (sz0 + sz1) / 2,
            sx1 - sx0,
            h + 0.5,
            sz1 - sz0,
            B.style,
            Math.min(1, B.ivy + 0.3),
            (B.seed + k * 0.13) % 1,
            1,
          );
        }
      }
      // Saplings grown up out of the break.
      const nt = 1 + Math.floor(rand() * 3);
      for (let k = 0; k < nt; k++)
        out.trees.push(
          rand() < 0.5 ? ROUND : POPLAR,
          B.x0 + w * (0.25 + 0.5 * rand()),
          B.y1,
          B.z0 + d * (0.25 + 0.5 * rand()),
          0.55 + 0.4 * rand(),
          rand() * Math.PI * 2,
          rand(),
        );
    } else if (B.garden) {
      // A roof garden gone wild: bushes, a young tree or two.
      const n = 3 + Math.floor((w * d) / 260);
      for (let k = 0; k < n; k++)
        out.trees.push(
          rand() < 0.75 ? BUSH : ROUND,
          B.x0 + 2 + (w - 4) * rand(),
          B.y1,
          B.z0 + 2 + (d - 4) * rand(),
          0.5 + 0.45 * rand(),
          rand() * Math.PI * 2,
          rand(),
        );
    }
  }

  /** The woods, parks and courtyards: on a jittered grid, thick where the forest is. */
  private woods(ox: number, oz: number, size: number, out: number[]): void {
    const L = this.L;
    const cell = 8;
    const s = L.seed;
    const n = Math.round(size / cell);
    const gi = Math.round(ox / cell);
    const gj = Math.round(oz / cell);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = gi + i;
        const b = gj + j;
        const x = (a + 0.15 + 0.7 * hash2(a, b, s + 601)) * cell;
        const z = (b + 0.15 + 0.7 * hash2(a, b, s + 602)) * cell;
        const f = L.forest(x, z) * Config.ivy.trees;
        if (hash2(a, b, s + 603) > f * 0.85) continue;
        if (this.underDeck(x)) continue;
        const y = L.height(x, z);
        const r = hash2(a, b, s + 604);
        const type = r < 0.55 ? ROUND : r < 0.75 ? POPLAR : r < 0.9 ? BUSH : PINE;
        out.push(
          type,
          x,
          y,
          z,
          (0.75 + 0.6 * hash2(a, b, s + 605)) * (0.75 + 0.35 * f),
          hash2(a, b, s + 606) * Math.PI * 2,
          hash2(a, b, s + 607),
        );
      }
  }

  /** The old street trees along the avenues' kerbs, grown huge (dry streets only). */
  private streetTrees(ox: number, oz: number, size: number, out: number[]): void {
    const L = this.L;
    const s = L.seed;
    const step = 17;
    for (let i = Math.ceil(ox / L.PA); i * L.PA < ox + size; i++) {
      const ax = i * L.PA;
      if (L.isHighway(i)) continue;
      for (let k = Math.ceil(oz / step); k * step < oz + size; k++)
        for (const side of [-1, 1]) {
          const x = ax + side * (L.hA - 2.2);
          const z = k * step + (hash2(i * 2 + side, k, s + 611) - 0.5) * 4;
          if (!inChunk(x, z, ox, oz, size) || hash2(i * 2 + side, k, s + 612) > 0.55) continue;
          // Not in a crossing, not in the water, not in the home park.
          if (Math.abs(z - Math.round(z / L.PS) * L.PS) < L.hS + 6 || L.inHome(x, z)) continue;
          const y = L.height(x, z);
          if (y < 0.4) continue;
          out.push(ROUND, x, y, z, 1.2 + 0.4 * hash2(i, k, s + 613), k * 1.7, hash2(k, i, s + 614));
        }
    }
  }

  private underDeck(x: number): boolean {
    const L = this.L;
    const i = Math.round(x / L.PA);
    return L.isHighway(i) && Math.abs(x - i * L.PA) < Config.ivy.deckHalf + 3;
  }

  /** The highways' spans (whole or fallen into the street) and their columns. */
  private highways(ox: number, oz: number, size: number, out: number[]): void {
    const L = this.L;
    const S = Config.ivy.span;
    for (let i = Math.ceil(ox / L.PA); i * L.PA < ox + size; i++) {
      if (!L.isHighway(i)) continue;
      const ax = i * L.PA;
      for (let k = Math.ceil(oz / S); k * S < oz + size; k++) {
        const z = k * S;
        const bot = L.deckBottom(i, z);
        const up = L.spanUp(i, k);
        if (up) push(out, P.Deck, ax, bot, z, 0, 0, 1, 1, 1, hash2(i, k, 621));
        else {
          // The span lies broken in the street: one end still on its column, the other down
          // in the street (slabs pitch about x: see IvyDecor).
          const g = L.height(ax, z + S / 2);
          const drop = bot - Math.max(g, -0.5) - 0.6;
          const tilt = Math.atan2(drop, S * 0.95);
          const flip = hash2(i, k, 622) < 0.5;
          push(out, P.Slab, ax, bot, flip ? z + S : z, flip ? Math.PI : 0, tilt, 1, 1, 1, 0.5);
        }
        if (up || L.spanUp(i, k - 1)) {
          const g = L.lotLevel(ax, z) - 3;
          push(out, P.Column, ax, g, z, 0, 0, 1, bot - g, 1, hash2(i, k, 623));
        }
      }
    }
  }

  /** The small things of a chunk, scattered the first time it comes within prop distance. */
  props(c: IvyChunk, size: number): void {
    const L = this.L;
    const out: number[] = [];
    const { ox, oz } = c;
    const s = L.seed;
    const rand = mulberry32(Math.floor(hash2(ox, oz, s + 630) * 1e9));
    // Cars and buses abandoned down the streets; lamps along the avenues' kerbs.
    for (let i = Math.ceil(ox / L.PA); i * L.PA < ox + size; i++) {
      const ax = i * L.PA;
      for (let k = Math.ceil(oz / 11); k * 11 < oz + size; k++) {
        const z = k * 11;
        if (L.inHome(ax, z)) continue;
        const r = hash2(i, k, s + 631);
        if (r < 0.22 && Math.abs(z - Math.round(z / L.PS) * L.PS) > L.hS + 4) {
          const lane = (hash2(k, i, s + 632) - 0.5) * L.hA * 1.4;
          const x = ax + lane;
          const g = L.height(x, z);
          const bus = r < 0.03;
          const sunk = g < 0 ? Math.max(g, -1.4) - 0.2 : g;
          push(
            out,
            bus ? P.Bus : P.Car,
            x,
            sunk,
            z,
            (hash2(i, k, s + 633) < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 0.6,
            (rand() - 0.5) * 0.1,
            1,
            1,
            1,
            rand(),
          );
        }
        if (k % 3 === 0)
          for (const side of [-1, 1]) {
            if (hash2(i * 2 + side, k, s + 634) < 0.3) continue;
            const x = ax + side * (L.hA - 0.8);
            const g = L.height(x, z);
            if (g < 0.2) continue;
            const lean =
              hash2(i * 2 + side, k, s + 635) < 0.3 ? 0.15 + rand() * 0.35 : rand() * 0.05;
            push(
              out,
              P.Lamp,
              x,
              g,
              z,
              side > 0 ? -Math.PI / 2 : Math.PI / 2,
              lean,
              1,
              1,
              1,
              rand(),
            );
          }
      }
    }
    for (let j = Math.ceil(oz / L.PS); j * L.PS < oz + size; j++) {
      const sz = j * L.PS;
      for (let k = Math.ceil(ox / 13); k * 13 < ox + size; k++) {
        const x = k * 13;
        if (hash2(k, j, s + 636) > 0.12 || L.inHome(x, sz)) continue;
        if (Math.abs(x - Math.round(x / L.PA) * L.PA) < L.hA + 4) continue;
        const z = sz + (hash2(j, k, s + 637) - 0.5) * L.hS * 1.2;
        const g = L.height(x, z);
        push(
          out,
          P.Car,
          x,
          g < 0 ? Math.max(g, -1.4) - 0.2 : g,
          z,
          Math.PI / 2 + (rand() - 0.5) * 0.5,
          0,
          1,
          1,
          1,
          rand(),
        );
      }
    }
    // Blocks: rubble at the ruins' feet, tanks on roofs, ivy curtains, deer, lilies on ponds.
    for (let j = Math.floor(oz / L.PS) - 1; j <= Math.floor((oz + size) / L.PS); j++)
      for (let i = Math.floor(ox / L.PA) - 1; i <= Math.floor((ox + size) / L.PA); i++) {
        const b = L.block(i, j);
        if (!inChunk((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, ox, oz, size)) continue;
        for (const B of b.buildings) {
          const w = B.x1 - B.x0;
          const d = B.z1 - B.z0;
          const br = mulberry32(Math.floor(B.seed * 1e9) + 99);
          if (B.crown > 0)
            for (let k = 0; k < 3; k++) {
              const side = Math.floor(br() * 4);
              const along = br();
              const x = side < 2 ? B.x0 + w * along : side === 2 ? B.x0 - 2 : B.x1 + 2;
              const z = side >= 2 ? B.z0 + d * along : side === 0 ? B.z0 - 2 : B.z1 + 2;
              const g = L.height(x, z);
              if (g > 0)
                push(
                  out,
                  P.Rubble,
                  x,
                  g,
                  z,
                  br() * 6.28,
                  0,
                  0.8 + br() * 0.8,
                  0.8 + br() * 0.6,
                  0.8 + br() * 0.8,
                  br(),
                );
            }
          else if (B.kind === BK.Mid && !B.garden && br() < 0.5)
            push(
              out,
              P.Tank,
              B.x0 + w * (0.2 + 0.6 * br()),
              B.y1,
              B.z0 + d * (0.2 + 0.6 * br()),
              br() * 6.28,
              0,
              1,
              1,
              1,
              br(),
            );
          // Ivy curtains from the roof's edge down the walls.
          const nv = Math.floor(B.ivy * 6 * Config.ivy.ivy);
          const roof = B.y1 + (B.crown > 0 ? 0 : 0.2);
          for (let k = 0; k < nv; k++) {
            const side = Math.floor(br() * 4);
            const along = 0.08 + 0.84 * br();
            const len = Math.min(B.y1 - B.y0 - 4, (B.y1 - B.y0) * (0.25 + 0.6 * br()) + 4);
            const wd = 3 + br() * 6;
            const x = side < 2 ? B.x0 + w * along : side === 2 ? B.x0 : B.x1;
            const z = side >= 2 ? B.z0 + d * along : side === 0 ? B.z0 : B.z1;
            const yaw =
              side === 0 ? Math.PI : side === 1 ? 0 : side === 2 ? -Math.PI / 2 : Math.PI / 2;
            push(out, P.Vine, x, roof, z, yaw, 0, wd, len, 1 + br() * 0.6, br());
          }
        }
        if (b.pond) {
          const p = b.pond;
          const n = 3 + Math.floor(rand() * 4);
          for (let k = 0; k < n; k++) {
            const a = rand() * Math.PI * 2;
            const r = 0.3 + 0.5 * rand();
            push(
              out,
              P.Lily,
              p.x + Math.sin(a) * p.rx * r,
              0,
              p.z + Math.cos(a) * p.rz * r,
              rand() * 6.28,
              0,
              1,
              1,
              1,
              rand(),
            );
          }
        }
        // A small herd grazing in a park or a wild wood (or, now and then, a built block's yard).
        const herd = b.kind === BLOCK.Park || b.kind === BLOCK.Wild ? 0.45 : 0.08;
        if (hash2(i, j, s + 640) < herd * Config.ivy.deer) {
          const hx = b.x0 + (b.x1 - b.x0) * (0.2 + 0.6 * hash2(i, j, s + 641));
          const hz = b.z0 + (b.z1 - b.z0) * (0.2 + 0.6 * hash2(i, j, s + 642));
          const n = 2 + Math.floor(rand() * 5);
          const facing = rand() * Math.PI * 2;
          for (let k = 0; k < n; k++) {
            const x = hx + (rand() - 0.5) * 22;
            const z = hz + (rand() - 0.5) * 22;
            if (L.inBuilding(b, x, z, 1)) continue;
            const g = L.height(x, z);
            if (g < 0.3) continue;
            push(
              out,
              rand() < 0.6 ? P.Grazer : P.Deer,
              x,
              g,
              z,
              facing + (rand() - 0.5) * 1.2,
              0,
              1,
              1,
              1,
              rand(),
            );
          }
        }
      }
    // Lily pads in the flooded streets and the reflecting pool.
    for (let k = 0; k < 10; k++) {
      const x = ox + rand() * size;
      const z = oz + rand() * size;
      if (L.height(x, z) > -0.8 || L.kerb(x, z) > -2) continue;
      if (Math.abs(x - Math.round(x / L.PA) * L.PA) < 4) continue; // the canal's middle stays open
      push(
        out,
        P.Lily,
        x,
        0,
        z,
        rand() * 6.28,
        0,
        0.8 + rand() * 0.6,
        1,
        0.8 + rand() * 0.6,
        rand(),
      );
    }
    c.props = out;
  }
}
