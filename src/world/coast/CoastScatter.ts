import { Config } from '../../core/Config';
import { hash2 } from '../noise';
import {
  PIER_OUT,
  PIER_W,
  PIER_Y,
  type CoastLayout,
  type Light,
  type Stack,
  type Village,
} from './CoastLayout';

/** Prop kinds (index into CoastDecor's meshes). */
export const P = {
  Wall: 0,
  Sheep: 1,
  Gorse: 2,
  Rock: 3,
  Cottage: 4,
  Turf: 5,
  Chapel: 6,
  Pier: 7,
  Rowboat: 8,
  Trawler: 9,
  Tower: 10,
  Keep: 11,
  Flag: 12,
} as const;
export const KINDS = 13;
/** A prop record: kind, x, y, z, yaw, scale x, y, z, tint 0..1, tilt (roll, radians). */
export const PROP_STRIDE = 10;
/** A glow record (a lit window or lamp): x, y, z, yaw, size. */
export const GLOW_STRIDE = 5;
/**
 * A shoreline segment for the surf: x0, z0, x1, z1, seaward normal x, z, cliff height, and the
 * face's lean (m it sets back inland per m up, low on the face: the crashes climb it).
 */
export const SURF_STRIDE = 8;
/** A flock record (seabirds wheeling round a stack): x, y, z. */
export const BIRD_STRIDE = 3;
/** Height of the lighthouse tower's unit geometry (others scale from it). */
export const TOWER_H = 19;

export interface CoastChunk {
  ox: number;
  oz: number;
  /** Big things drawn out to the prop distance: houses, piers, boats, towers. */
  props: number[];
  /** Small things (walls, sheep, gorse, sea rocks), scattered lazily within smallPropDistance. */
  small: number[] | null;
  stacks: Stack[];
  lights: Light[];
  glows: number[];
  surf: number[];
  birds: number[];
}

/** Marching-squares step (m) along which the shoreline is traced for the surf. */
const SURF_STEP = 8;

export class CoastScatter {
  private readonly gStacks: Stack[] = [];
  private readonly gVillages: Village[] = [];
  private readonly gLights: Light[] = [];
  private readonly grid = { u: 0, v: 0 };

  constructor(private readonly L: CoastLayout) {
    this.flagstones = this.walkFlags();
  }

  chunk(ox: number, oz: number, size: number): CoastChunk {
    const c: CoastChunk = {
      ox,
      oz,
      props: [],
      small: null,
      stacks: [],
      lights: [],
      glows: [],
      surf: [],
      birds: [],
    };
    const L = this.L;
    const cx = ox + size / 2;
    const cz = oz + size / 2;
    const reach = size * 0.75;
    for (const st of L.stacksNear(cx, cz, reach, this.gStacks))
      if (this.inChunk(c, size, st.x, st.z)) {
        c.stacks.push(st);
        if (st.home || hash2(Math.round(st.x), Math.round(st.z), 861) < 0.55) this.flock(c, st);
      }
    for (const lt of L.lightsNear(cx, cz, reach, this.gLights))
      if (this.inChunk(c, size, lt.x, lt.z)) this.lighthouse(c, lt);
    const T = L.tower;
    if (this.inChunk(c, size, T.x, T.z))
      this.prop(c.props, P.Keep, T.x, T.y0, T.z, L.spawn.yaw, 1, 1, 1, 0.5);
    for (const v of L.villagesNear(cx, cz, reach + Config.coast.villageReach, this.gVillages))
      this.village(c, v, size);
    this.trawlers(c, size);
    this.shoreline(c, size);
    for (const st of c.stacks) this.stackSurf(c, st);
    return c;
  }

  /**
   * A stack's waterline as shoreline too (an ellipse round its foot, turned to its yaw): the
   * surf rings it and the swell crashes up its seaward side.
   */
  private stackSurf(c: CoastChunk, st: Stack): void {
    const R = this.L.stackR(st, 0);
    const a = R * st.sq;
    const up = Math.min(st.top * 0.4, 40);
    const lean = Math.max(0, (R - this.L.stackR(st, up)) / up);
    const n = Math.max(12, Math.ceil((Math.PI * (a + R)) / SURF_STEP));
    const cy = Math.cos(st.yaw);
    const sy = Math.sin(st.yaw);
    let px = 0;
    let pz = 0;
    for (let k = 0; k <= n; k++) {
      const t = (k / n) * Math.PI * 2;
      const u = a * Math.cos(t);
      const v = R * Math.sin(t);
      const x = st.x + u * cy + v * sy;
      const z = st.z - u * sy + v * cy;
      if (k > 0) {
        const tm = ((k - 0.5) / n) * Math.PI * 2;
        const gu = Math.cos(tm) / a;
        const gv = Math.sin(tm) / R;
        const g = Math.hypot(gu, gv);
        c.surf.push(px, pz, x, z, (gu * cy + gv * sy) / g, (-gu * sy + gv * cy) / g, st.top, lean);
      }
      px = x;
      pz = z;
    }
  }

  private inChunk(c: CoastChunk, size: number, x: number, z: number): boolean {
    return x >= c.ox && x < c.ox + size && z >= c.oz && z < c.oz + size;
  }

  private prop(
    list: number[],
    kind: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    sx: number,
    sy: number,
    sz: number,
    tint: number,
    tilt = 0,
  ): void {
    list.push(kind, x, y, z, yaw, sx, sy, sz, tint, tilt);
  }

  /** Gannets wheeling round a stack's top, a loose flock. */
  private flock(c: CoastChunk, st: Stack): void {
    const n = 5 + Math.floor(hash2(Math.round(st.x), Math.round(st.z), 862) * 6);
    for (let k = 0; k < n; k++) {
      const h = hash2(Math.round(st.x) + k, Math.round(st.z), 863);
      c.birds.push(
        st.x + (h - 0.5) * 14,
        st.top * 0.75 + 8 + hash2(k, Math.round(st.z), 864) * 14,
        st.z + (hash2(k, Math.round(st.x), 865) - 0.5) * 14,
      );
    }
  }

  /** A lighthouse: its tower and the keeper's cottage behind it, inland. */
  private lighthouse(c: CoastChunk, lt: Light): void {
    c.lights.push(lt);
    this.prop(c.props, P.Tower, lt.x, lt.y0, lt.z, 0, 1, lt.h / TOWER_H, 1, 0.5);
    const bx = lt.x - Math.sin(lt.yaw) * 11;
    const bz = lt.z - Math.cos(lt.yaw) * 11;
    const y = this.L.height(bx, bz) - 0.4;
    this.prop(c.props, P.Cottage, bx, y, bz, lt.yaw + Math.PI / 2, 0.9, 1, 0.9, 0.3);
    c.glows.push(bx + Math.cos(lt.yaw) * 2.6, y + 1.7, bz - Math.sin(lt.yaw) * 2.6, lt.yaw, 0.75);
  }

  /** A village's houses, chapel, pier and boats that stand in this chunk. */
  private village(c: CoastChunk, v: Village, size: number): void {
    const L = this.L;
    const yaw = Math.atan2(v.nx, v.nz);
    if (this.inChunk(c, size, v.x, v.z)) {
      this.prop(c.props, P.Pier, v.x, 0, v.z, yaw, 1, 1, 1, 0.5);
      const ex = v.x + v.nx * (PIER_OUT - 1) + v.nz * (PIER_W - 0.5);
      const ez = v.z + v.nz * (PIER_OUT - 1) - v.nx * (PIER_W - 0.5);
      c.glows.push(ex, PIER_Y + 4.4, ez, 0, 0.5);
      // Boats moored alongside the pier, rowing boats drawn up on the beach.
      for (let k = 0; k < 4; k++) {
        const h = hash2(v.id, k, 871);
        if (h < 0.3) continue;
        const side = k % 2 ? 1 : -1;
        const a = 12 + k * 7 + h * 3;
        const b = side * (PIER_W + 3);
        const bx = v.x + v.nx * a + v.nz * b;
        const bz = v.z + v.nz * a - v.nx * b;
        const hull = Math.floor(hash2(v.id, k, 872) * 4);
        this.prop(
          c.props,
          P.Trawler,
          bx,
          0,
          bz,
          yaw + (side > 0 ? 0 : Math.PI),
          1,
          1,
          1,
          hull / 4 + 0.05,
        );
      }
      for (let k = 0; k < 3; k++) {
        const b = (k - 1) * 5 + 10;
        const bx = v.x - v.nx * 3 + v.nz * b;
        const bz = v.z - v.nz * 3 - v.nx * b;
        this.prop(
          c.props,
          P.Rowboat,
          bx,
          Math.max(L.height(bx, bz), 0) + 0.1,
          bz,
          yaw + 0.3 * k,
          1,
          1,
          1,
          0.4,
        );
      }
    }
    for (const h of L.houses(v)) {
      if (!this.inChunk(c, size, h.x, h.z)) continue;
      const kind = h.kind === 2 ? P.Chapel : h.kind === 1 ? P.Turf : P.Cottage;
      const sx = h.kind === 2 ? 1 : h.w / 2.75;
      const sz = h.kind === 2 ? 1 : h.l / 4;
      // The geometry's front is its +x side: turn it to face the sea.
      this.prop(c.props, kind, h.x, h.y, h.z, h.yaw - Math.PI / 2, sx, 1, sz, h.tint);
      if (h.kind !== 1 || h.tint > 0.5) {
        const f = (h.kind === 2 ? 3.4 : h.w) + 0.08;
        c.glows.push(
          h.x + Math.sin(h.yaw) * f,
          h.y + (h.kind === 2 ? 2.4 : 1.7),
          h.z + Math.cos(h.yaw) * f,
          h.yaw,
          0.7,
        );
      }
    }
  }

  /** Fishing boats riding out the swell offshore, one now and then. */
  private trawlers(c: CoastChunk, size: number): void {
    const L = this.L;
    const C = 520;
    for (let j = Math.floor(c.oz / C); j <= Math.floor((c.oz + size) / C); j++)
      for (let i = Math.floor(c.ox / C); i <= Math.floor((c.ox + size) / C); i++) {
        if (hash2(i + 7919, j + 4513, L.seed + 880) > 0.35) continue;
        const x = (i + hash2(i, j, L.seed + 881)) * C;
        const z = (j + hash2(i, j, L.seed + 882)) * C;
        if (!this.inChunk(c, size, x, z) || L.coast(x, z) > -90 || L.nearRun(x, z, 80)) continue;
        if (L.stacksNear(x, z, 30, this.gStacks).length > 0) continue;
        this.prop(
          c.props,
          P.Trawler,
          x,
          0,
          z,
          hash2(i, j, L.seed + 883) * 6.28,
          1,
          1,
          1,
          hash2(i, j, 884),
        );
      }
  }

  /**
   * The shoreline through this chunk, by marching squares on the shore distance: segments the
   * surf breaks along, each with its seaward normal and the cliff's height there.
   */
  private shoreline(c: CoastChunk, size: number): void {
    const L = this.L;
    const n = Math.round(size / SURF_STEP);
    const d = new Float32Array((n + 1) * (n + 1));
    let any = false;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const v = L.coast(c.ox + i * SURF_STEP, c.oz + j * SURF_STEP);
        d[j * (n + 1) + i] = v;
        if (Math.abs(v) < SURF_STEP * 2) any = true;
      }
    if (!any) return;
    const pts: number[] = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = d[j * (n + 1) + i];
        const b = d[j * (n + 1) + i + 1];
        const cc = d[(j + 1) * (n + 1) + i];
        const dd = d[(j + 1) * (n + 1) + i + 1];
        pts.length = 0;
        const x0 = c.ox + i * SURF_STEP;
        const z0 = c.oz + j * SURF_STEP;
        // Edge crossings: bottom (a-b), right (b-dd), top (cc-dd), left (a-cc).
        if (a > 0 !== b > 0) pts.push(x0 + (a / (a - b)) * SURF_STEP, z0);
        if (b > 0 !== dd > 0) pts.push(x0 + SURF_STEP, z0 + (b / (b - dd)) * SURF_STEP);
        if (cc > 0 !== dd > 0) pts.push(x0 + (cc / (cc - dd)) * SURF_STEP, z0 + SURF_STEP);
        if (a > 0 !== cc > 0) pts.push(x0, z0 + (a / (a - cc)) * SURF_STEP);
        for (let k = 0; k + 3 < pts.length; k += 4) {
          const mx = (pts[k] + pts[k + 2]) / 2;
          const mz = (pts[k + 1] + pts[k + 3]) / 2;
          L.coast(mx, mz);
          const g = Math.hypot(L.cgx, L.cgz) || 1;
          const nx = -L.cgx / g;
          const nz = -L.cgz / g;
          const cliff = L.cliffH(mx, mz);
          c.surf.push(
            pts[k],
            pts[k + 1],
            pts[k + 2],
            pts[k + 3],
            nx,
            nz,
            cliff,
            this.lean(mx, mz, nx, nz, cliff),
          );
        }
      }
  }

  /** How far the face sets back per metre up, found by walking inland till the rock is that high. */
  lean(x: number, z: number, nx: number, nz: number, cliff: number): number {
    const y = Math.min(cliff * 0.4, 40);
    if (y < 6) return 0;
    for (let d = 0; d <= 36; d += 1.5) if (this.L.height(x - nx * d, z - nz * d) >= y) return d / y;
    return 36 / y;
  }

  /** The small things of a chunk (walls, sheep, gorse, sea rocks), on first need. */
  props(c: CoastChunk, size: number): void {
    const list: number[] = (c.small = []);
    this.walls(c, list, size);
    this.gorse(c, list, size);
    this.rocks(c, list, size);
    for (let k = 0; k < this.flagstones.length; k += 4) {
      const F = this.flagstones;
      if (this.inChunk(c, size, F[k], F[k + 2]))
        this.prop(list, P.Flag, F[k], F[k + 1], F[k + 2], F[k + 3], 1, 1, 1, hash2(k, 3, 931));
    }
  }

  /**
   * The flagstone fence along the cliff path either side of the tower (as at Moher): slabs on
   * edge a few metres back from the lip, each x, y, z, yaw. Walked once along the coast.
   */
  private readonly flagstones: number[];

  private walkFlags(): number[] {
    const L = this.L;
    const out: number[] = [];
    const T = L.tower;
    const p = { x: T.x, z: T.z };
    for (let k = 0; k < 8; k++) L.toShore(p.x, p.z, p);
    for (const dir of [1, -1]) {
      let x = p.x;
      let z = p.z;
      let h = L.along(x, z, L.spawn.yaw + (dir > 0 ? 0 : Math.PI));
      for (let s = 0; s < 260; s += 1.25) {
        h = L.along(x, z, h);
        x += Math.sin(h) * 1.25;
        z += Math.cos(h) * 1.25;
        L.toShore(x, z, p);
        x = p.x;
        z = p.z;
        L.coast(x, z);
        const g = Math.hypot(L.cgx, L.cgz) || 1;
        const back = Config.coast.wall + 10;
        const fx = x + (L.cgx / g) * back;
        const fz = z + (L.cgz / g) * back;
        // A gap now and then where a slab has fallen.
        if (hash2(Math.round(s * 4), dir, 932) < 0.06) continue;
        out.push(
          fx,
          L.height(fx, fz) - 0.35,
          fz,
          h + (hash2(Math.round(s * 4), dir, 933) - 0.5) * 0.12,
        );
      }
    }
    return out;
  }

  /** Dry-stone walls round the fields (with gaps), sheep grazing inside. */
  private walls(c: CoastChunk, list: number[], size: number): void {
    const L = this.L;
    const K = Config.coast;
    const C = K.fieldCell;
    const ang = L.fieldYaw;
    const co = Math.cos(ang);
    const si = Math.sin(ang);
    const PIECE = 7.5;
    // The grid's lines through the chunk: u = const runs along (si, co), v = const along (co, -si).
    const corners = [
      [c.ox, c.oz],
      [c.ox + size, c.oz],
      [c.ox, c.oz + size],
      [c.ox + size, c.oz + size],
    ];
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const [x, z] of corners) {
      L.fieldGrid(x, z, this.grid);
      u0 = Math.min(u0, this.grid.u);
      u1 = Math.max(u1, this.grid.u);
      v0 = Math.min(v0, this.grid.v);
      v1 = Math.max(v1, this.grid.v);
    }
    for (let dir = 0; dir < 2; dir++) {
      const a0 = Math.ceil(dir ? v0 : u0);
      const a1 = Math.floor(dir ? v1 : u1);
      const b0 = (dir ? u0 : v0) * C;
      const b1 = (dir ? u1 : v1) * C;
      // Along a u-line: (si, co); along a v-line: (co, -si).
      const fx = dir ? co : si;
      const fz = dir ? -si : co;
      const yaw = Math.atan2(-fz, fx);
      for (let a = a0; a <= a1; a++)
        for (let b = Math.floor(b0 / PIECE) * PIECE; b < b1; b += PIECE) {
          // World point at line a, distance b along it: invert the grid's rotation.
          const uu = dir ? b / C : a;
          const vv = dir ? a : b / C;
          const x = (uu * co + vv * si) * C;
          const z = (-uu * si + vv * co) * C;
          if (!this.inChunk(c, size, x, z)) continue;
          const y = L.height(x, z);
          if (L.field(x, z, y) < 0.45) continue;
          // A gate or a tumbled gap now and then, a whole side missing sometimes.
          if (hash2(a * 3 + dir, Math.floor(b / C), L.seed + 891) < 0.12) continue;
          if (hash2(Math.round(x), Math.round(z), L.seed + 892) < 0.06) continue;
          const ya = L.height(x - fx * PIECE * 0.5, z - fz * PIECE * 0.5);
          const yb = L.height(x + fx * PIECE * 0.5, z + fz * PIECE * 0.5);
          const tilt = Math.atan2(yb - ya, PIECE);
          // Never on steep ground: a straight piece across a bend in the slope hangs in the air
          // at one end. Nor across it (the wall leans off the hillside).
          const yc = L.height(x + fz * 2, z - fx * 2);
          const yd = L.height(x - fz * 2, z + fx * 2);
          if (Math.abs(tilt) > 0.22 || Math.abs(yc - yd) > 1.4) continue;
          if (Math.abs((ya + yb) / 2 - y) > 0.35) continue;
          this.prop(
            list,
            P.Wall,
            x,
            y - 0.12,
            z,
            yaw,
            PIECE + 0.4,
            1,
            1,
            hash2(Math.round(x), 7, 893),
            tilt,
          );
        }
    }
    // Sheep in small flocks, a field now and then.
    const S = 13;
    for (let j = 0; j < size / S; j++)
      for (let i = 0; i < size / S; i++) {
        const gx = Math.floor(c.ox / S) + i;
        const gz = Math.floor(c.oz / S) + j;
        const x = (gx + hash2(gx, gz, L.seed + 894)) * S;
        const z = (gz + hash2(gx, gz, L.seed + 895)) * S;
        if (!this.inChunk(c, size, x, z)) continue;
        const y = L.height(x, z);
        const field = L.field(x, z, y);
        const flock = hash2(Math.floor(x / 60), Math.floor(z / 60), L.seed + 896);
        if (hash2(gx, gz, L.seed + 897) > (field > 0.5 ? 0.35 : 0.06) * (flock < 0.45 ? 1 : 0))
          continue;
        if (L.coast(x, z) < 12) continue;
        this.prop(list, P.Sheep, x, y, z, hash2(gx, gz, 898) * 6.28, 1, 1, 1, hash2(gx, gz, 899));
      }
  }

  /** Gorse on the rough ground. */
  private gorse(c: CoastChunk, list: number[], size: number): void {
    const L = this.L;
    const S = 8;
    for (let j = 0; j < size / S; j++)
      for (let i = 0; i < size / S; i++) {
        const gx = Math.floor(c.ox / S) + i;
        const gz = Math.floor(c.oz / S) + j;
        const x = (gx + 0.1 + 0.8 * hash2(gx, gz, L.seed + 901)) * S;
        const z = (gz + 0.1 + 0.8 * hash2(gx, gz, L.seed + 902)) * S;
        if (!this.inChunk(c, size, x, z)) continue;
        const g = L.gorse(x, z);
        if (g <= 0 || hash2(gx, gz, L.seed + 903) > g * 0.7) continue;
        const s = 0.7 + 0.8 * hash2(gx, gz, 904);
        this.prop(
          list,
          P.Gorse,
          x,
          L.height(x, z) - 0.2,
          z,
          hash2(gx, gz, 905) * 6.28,
          s,
          s,
          s,
          hash2(gx, gz, 906),
        );
      }
  }

  /** Fallen rocks in the surf at the foot of the higher cliffs. */
  private rocks(c: CoastChunk, list: number[], size: number): void {
    const L = this.L;
    const S = 9;
    for (let j = 0; j < size / S; j++)
      for (let i = 0; i < size / S; i++) {
        const gx = Math.floor(c.ox / S) + i;
        const gz = Math.floor(c.oz / S) + j;
        const x = (gx + hash2(gx, gz, L.seed + 911)) * S;
        const z = (gz + hash2(gx, gz, L.seed + 912)) * S;
        if (!this.inChunk(c, size, x, z)) continue;
        const d = L.coast(x, z);
        if (d > -1 || d < -16 || hash2(gx, gz, L.seed + 913) > 0.4) continue;
        if (L.cliffH(x, z) < 18 || L.nearRun(x, z, 30)) continue;
        const s = 1.4 + 2.6 * hash2(gx, gz, 914) * (1 + d / 20);
        this.prop(
          list,
          P.Rock,
          x,
          -0.8 - s * 0.2,
          z,
          hash2(gx, gz, 915) * 6.28,
          s,
          s * 0.9,
          s,
          hash2(gx, gz, 916),
        );
      }
  }
}
