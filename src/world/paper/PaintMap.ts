import { clamp, smoothstep } from '../../core/math';

/** Cells per side of a stored tile. */
const TILE = 32;
/** Cells per side of the patches a tile is reckoned up in. */
export const PATCH = 8;
/** Tiles kept before the ones farthest from the bird are forgotten (each 4 kB). */
const MAX_TILES = 1600;

type Rgb = readonly [number, number, number];

/**
 * The shape of a front's mark: how much of it lands (0..1) at share `u` of its reach from the
 * middle, in direction `a` (rad). None: a plain disc.
 */
export type Mask = (u: number, a: number) => number;

/** A front of colour running out from a point: a flower's wave, or a drop's small blot. */
interface Front {
  x: number;
  z: number;
  /** How far it runs (m) and how long it takes (s). */
  reach: number;
  time: number;
  /** m over which the colour comes up behind its edge. */
  band: number;
  rgb: Rgb;
  mask: Mask | null;
  t: number;
  live: boolean;
}

const key = (i: number, j: number): number => (i + 0x80000) * 0x100000 + (j + 0x80000);

/**
 * Where the world has been painted, and with what (pure; no Three.js). A grid of cells `cell` m
 * wide holds a pigment and how much of it lies there, kept for the whole flight in tiles. A
 * square window of `size` cells round the bird is mirrored into `data`, laid out so that a cell
 * always lands on the same texel (it wraps like a tiling texture): the shaders read it with
 * world coordinates and nothing is ever copied as the bird flies, only the rows coming in.
 *
 * `data` is RGBA, the pigment multiplied by its cover (so a blend between painted and bare
 * cells keeps the pigment's hue) and the cover.
 */
export class PaintMap {
  readonly data: Uint8Array<ArrayBuffer>;
  /** The window changed since the owner last cleared this. */
  dirty = true;
  /** Cells painted (more than half covered) since the start. */
  painted = 0;
  private readonly tiles = new Map<number, Uint8Array>();
  private readonly fronts: Front[] = [];
  /** The window's lower corner, in cells. */
  private wx = NaN;
  private wz = NaN;
  private lastKey = NaN;
  private lastTile: Uint8Array | null = null;

  constructor(
    readonly size: number,
    readonly cell: number,
    fronts = 48,
  ) {
    this.data = new Uint8Array(size * size * 4);
    for (let i = 0; i < fronts; i++)
      this.fronts.push({
        x: 0,
        z: 0,
        reach: 0,
        time: 1,
        band: 1,
        rgb: [1, 1, 1],
        mask: null,
        t: 0,
        live: false,
      });
  }

  /** m the window spans. */
  get span(): number {
    return this.size * this.cell;
  }

  private tile(i: number, j: number, make: boolean): Uint8Array | null {
    const k = key(i >> 5, j >> 5);
    if (k === this.lastKey) return this.lastTile;
    let t = this.tiles.get(k) ?? null;
    if (!t && make) {
      t = new Uint8Array(TILE * TILE * 4);
      this.tiles.set(k, t);
    }
    if (t) {
      this.lastKey = k;
      this.lastTile = t;
    }
    return t;
  }

  /** A blank sheet again. */
  clear(): void {
    this.tiles.clear();
    this.lastKey = NaN;
    this.lastTile = null;
    this.data.fill(0);
    for (const f of this.fronts) f.live = false;
    this.painted = 0;
    this.dirty = true;
  }

  /** Move the window so it is centred on (x, z), filling in the rows that came into it. */
  recenter(x: number, z: number): void {
    const n = this.size;
    const wx = Math.floor(x / this.cell) - n / 2;
    const wz = Math.floor(z / this.cell) - n / 2;
    if (wx === this.wx && wz === this.wz) return;
    const dx = wx - this.wx;
    const dz = wz - this.wz;
    const all = !(Math.abs(dx) < n && Math.abs(dz) < n); // also the first time (NaN)
    this.wx = wx;
    this.wz = wz;
    if (all) this.fill(wx, wx + n, wz, wz + n);
    else {
      if (dx > 0) this.fill(wx + n - dx, wx + n, wz, wz + n);
      else if (dx < 0) this.fill(wx, wx - dx, wz, wz + n);
      if (dz > 0) this.fill(wx, wx + n, wz + n - dz, wz + n);
      else if (dz < 0) this.fill(wx, wx + n, wz, wz - dz);
    }
    this.dirty = true;
    if (this.tiles.size > MAX_TILES) this.forget(x, z);
  }

  private fill(i0: number, i1: number, j0: number, j1: number): void {
    const m = this.size - 1;
    for (let j = j0; j < j1; j++)
      for (let i = i0; i < i1; i++) {
        const o = ((j & m) * this.size + (i & m)) * 4;
        const t = this.tile(i, j, false);
        const s = ((j & 31) * TILE + (i & 31)) * 4;
        for (let c = 0; c < 4; c++) this.data[o + c] = t ? t[s + c] : 0;
      }
  }

  /** Very long flights: drop the tiles farthest behind. */
  private forget(x: number, z: number): void {
    const far = (k: number): number => {
      const i = Math.floor(k / 0x100000) - 0x80000;
      const j = (k % 0x100000) - 0x80000;
      const w = TILE * this.cell;
      return (i * w - x) ** 2 + (j * w - z) ** 2;
    };
    const keys = [...this.tiles.keys()].sort((a, b) => far(b) - far(a));
    for (const k of keys.slice(0, MAX_TILES / 4)) this.tiles.delete(k);
    this.lastKey = NaN;
    this.lastTile = null;
  }

  /** Bring cell (i, j) up to cover `a`, turning what lies there toward the pigment by `k`. */
  private put(i: number, j: number, rgb: Rgb, a: number, k: number): void {
    const t = this.tile(i, j, true)!;
    const s = ((j & 31) * TILE + (i & 31)) * 4;
    const was = t[s + 3] / 255;
    const now = Math.max(was, a);
    if (now <= 0) return;
    const turn = was <= 0 ? 1 : clamp(Math.max(k, (now - was) / now), 0, 1);
    let same = Math.round(now * 255) === t[s + 3];
    for (let c = 0; c < 3; c++) {
      const old = was > 0 ? t[s + c] / 255 / was : rgb[c];
      const v = Math.round((old + (rgb[c] - old) * turn) * now * 255);
      if (v !== t[s + c]) same = false;
      t[s + c] = Math.min(255, v);
    }
    if (same) return;
    if (was <= 0.5 && now > 0.5) this.painted++;
    t[s + 3] = Math.round(now * 255);
    const n = this.size;
    if (i < this.wx || j < this.wz || i >= this.wx + n || j >= this.wz + n) return;
    const o = ((j & (n - 1)) * n + (i & (n - 1))) * 4;
    for (let c = 0; c < 4; c++) this.data[o + c] = t[s + c];
    this.dirty = true;
  }

  /**
   * The brush: colour comes up under (x, z) out to `r` m, by `rate` per second at most, and
   * works into paint already there by `turn` per second.
   */
  brush(x: number, z: number, r: number, rgb: Rgb, rate: number, dt: number, turn = 2.2): void {
    const c = this.cell;
    for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++)
      for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) {
        const d = Math.hypot((i + 0.5) * c - x, (j + 0.5) * c - z);
        if (d >= r) continue;
        const want = smoothstep(r, r * 0.45, d);
        const was = this.cover(i, j);
        this.put(i, j, rgb, Math.min(want, was + rate * dt), want * dt * turn);
      }
  }

  /** Colour runs out from (x, z) to `reach` m over `time` s, fast at first. */
  spread(
    x: number,
    z: number,
    reach: number,
    time: number,
    band: number,
    rgb: Rgb,
    mask: Mask | null = null,
  ): void {
    // A free one, else the one furthest along (it is all but done).
    let f = this.fronts[0];
    for (const g of this.fronts) {
      if (!g.live) {
        f = g;
        break;
      }
      if (g.t / g.time > f.t / f.time) f = g;
    }
    Object.assign(f, { x, z, reach, time, band, rgb, mask, t: 0, live: true });
  }

  /** How far a front has run, `u` (0..1) of the way through its time. */
  static run(u: number): number {
    const v = 1 - clamp(u, 0, 1);
    return 1 - v * v;
  }

  step(dt: number): void {
    for (const f of this.fronts) {
      if (!f.live) continue;
      f.t += dt;
      // It runs a band past its reach, so that the colour comes up fully behind it.
      const edge = PaintMap.run(f.t / f.time) * (f.reach + f.band);
      this.ring(f, edge, dt);
      if (f.t >= f.time) f.live = false;
    }
  }

  /** The cells the front is passing over: those within its band, not the whole disc. */
  private ring(f: Front, edge: number, dt: number): void {
    const c = this.cell;
    const hi = Math.min(edge, f.reach);
    // What the edge covered since the last step is still coming up behind it.
    const lo = Math.max(0, edge - f.band - c * 2);
    const j0 = Math.floor((f.z - hi) / c);
    const j1 = Math.floor((f.z + hi) / c);
    for (let j = j0; j <= j1; j++) {
      const dz = (j + 0.5) * c - f.z;
      const w = Math.sqrt(Math.max(0, hi * hi - dz * dz));
      const inner = Math.abs(dz) < lo ? Math.sqrt(lo * lo - dz * dz) : -1;
      for (let i = Math.floor((f.x - w) / c); i <= Math.floor((f.x + w) / c); i++) {
        const dx = (i + 0.5) * c - f.x;
        if (Math.abs(dx) < inner) {
          // Skip across the middle of the ring.
          i = Math.max(i, Math.floor((f.x + inner) / c) - 1);
          continue;
        }
        const d = Math.hypot(dx, dz);
        if (d > hi) continue;
        // The rim of its reach thins out, so its last edge is ragged, not a drawn circle.
        let thin = smoothstep(f.reach, f.reach * 0.82, d);
        if (f.mask) thin *= f.mask(d / f.reach, Math.atan2(dx, dz));
        if (thin <= 0) continue;
        this.put(i, j, f.rgb, clamp((edge - d) / f.band, 0, 1) * thin, thin * dt * 5);
      }
    }
  }

  /**
   * Every patch of PATCH x PATCH cells with paint on it: its middle (m) and how many of its
   * cells are painted.
   */
  eachPatch(visit: (x: number, z: number, painted: number) => void): void {
    const c = this.cell;
    for (const [k, t] of this.tiles) {
      const i0 = (Math.floor(k / 0x100000) - 0x80000) * TILE;
      const j0 = ((k % 0x100000) - 0x80000) * TILE;
      for (let b = 0; b < TILE; b += PATCH)
        for (let a = 0; a < TILE; a += PATCH) {
          let n = 0;
          for (let j = b; j < b + PATCH; j++)
            for (let i = a; i < a + PATCH; i++) if (t[(j * TILE + i) * 4 + 3] > 127) n++;
          if (n > 0) visit((i0 + a + PATCH / 2) * c, (j0 + b + PATCH / 2) * c, n);
        }
    }
  }

  /** The paint at (x, z) as the shaders see it, blended between cells, into `out` (0..1). */
  sample(x: number, z: number, out: Float32Array): void {
    const u = x / this.cell - 0.5;
    const v = z / this.cell - 0.5;
    const i = Math.floor(u);
    const j = Math.floor(v);
    out.fill(0);
    for (let k = 0; k < 4; k++) {
      const a = i + (k & 1);
      const b = j + (k >> 1);
      const t = this.tile(a, b, false);
      if (!t) continue;
      const w = (k & 1 ? u - i : 1 - u + i) * (k >> 1 ? v - j : 1 - v + j);
      const s = ((b & 31) * TILE + (a & 31)) * 4;
      for (let c = 0; c < 4; c++) out[c] += (t[s + c] / 255) * w;
    }
  }

  private cover(i: number, j: number): number {
    const t = this.tile(i, j, false);
    return t ? t[((j & 31) * TILE + (i & 31)) * 4 + 3] / 255 : 0;
  }

  /** 0..1: how painted the world is at (x, z), blended between cells as the shaders see it. */
  at(x: number, z: number): number {
    const u = x / this.cell - 0.5;
    const v = z / this.cell - 0.5;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fu = u - i;
    const fv = v - j;
    const a = this.cover(i, j) * (1 - fu) + this.cover(i + 1, j) * fu;
    const b = this.cover(i, j + 1) * (1 - fu) + this.cover(i + 1, j + 1) * fu;
    return a * (1 - fv) + b * fv;
  }
}
