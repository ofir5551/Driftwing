import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import { createNoise2D, fbm, hash2, type Noise2D } from '../noise';

/**
 * Ivy City's plan as one pure, seeded function of position (no Three.js, unit-tested): a city
 * long empty and taken back by the forest. A street grid (avenues along z every
 * `avenuePitch`, cross streets along x every `streetPitch`) over gently rolling land; low
 * districts have flooded, their streets turned into green canals between the blocks. Each
 * block is built (towers downtown, mid-rises, low houses; some with fallen-in tops, some with
 * gardens gone wild on their roofs), a wild wood with a ruin or two, or a park with a pond.
 * Elevated highways run down some avenues on columns, a span fallen here and there. Round the
 * opening: the flooded avenue straight ahead to the Crown Tower in its reflecting pool (a great
 * tree growing out of its broken top), and the old Ferris wheel in a park on the left.
 * The renderer, collisions and wisp planner all read it, so they agree on where things are.
 */

/** Building kinds. */
export const BK = { Tower: 0, Mid: 1, Low: 2 } as const;
/** Block kinds. */
export const BLOCK = { Built: 0, Park: 1, Wild: 2, Home: 3, Wheel: 4 } as const;

/** Facade styles (the building shader's palette): concrete, brick, glass, plaster. */
export const STYLES = 4;

export interface Building {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Base (below the ground, so no foot floats) and roof. */
  y0: number;
  y1: number;
  /** Highest solid point: the roof, its broken walls or its garden. */
  top: number;
  kind: number;
  /** Height (m) of the jagged walls of a fallen-in top (0: an intact roof). */
  crown: number;
  /** Shrubs and young trees on the roof. */
  garden: boolean;
  /** 0..1: how far up its walls the ivy has climbed. */
  ivy: number;
  style: number;
  /** Per-building random in [0, 1). */
  seed: number;
}

export interface Pond {
  x: number;
  z: number;
  rx: number;
  rz: number;
}

export interface Block {
  i: number;
  j: number;
  /** Interior, kerb to kerb. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  kind: number;
  /** The lot's level at the block's middle. */
  level: number;
  buildings: Building[];
  pond: Pond | null;
  /** Highest solid top in the block (-Infinity: none). */
  top: number;
}

/** The Crown Tower: the tallest ruin, standing on an island in its reflecting pool. */
export interface Crown {
  x: number;
  z: number;
  half: number;
  y0: number;
  y1: number;
  /** Top of the broken walls. */
  walls: number;
  /** The great tree's crown: its radius and top. */
  treeR: number;
  treeTop: number;
}

/** The old Ferris wheel (its rim in the x-y plane: it faces down the avenue). */
export interface Wheel {
  x: number;
  y: number;
  z: number;
  r: number;
  /** Ground under its feet. */
  ground: number;
}

const CACHE = 8000;
const key = (i: number, j: number) => (i + 0x8000) * 0x10000 + (j + 0x8000);
/** Hub's height over the rim's bottom, and the rim's clearance over the ground. */
const WHEEL_FOOT = 6;
/** The slab the wheel's rim and spokes stand in (half thickness, m). */
export const WHEEL_HALF = 1.6;

export class IvyLayout {
  readonly seed: number;
  readonly spawn = { x: 0, y: 14, z: 0, yaw: 0 };
  /** Grid constants (read once: the ground shader is built from the same numbers). */
  readonly PA: number;
  readonly PS: number;
  readonly hA: number;
  readonly hS: number;
  /** The home park round the Crown Tower: x within +-homeX, z in [homeZ0, homeZ1]. */
  readonly homeX: number;
  readonly homeZ0: number;
  readonly homeZ1: number;
  readonly crown: Crown;
  readonly wheel: Wheel;
  /** The last solid a query hit, as a box: x0, y0, z0, x1, y1, z1 (y0 = base, y1 = top). */
  readonly hit = new Float64Array(6);
  /** Scratch of `wetness()`: the lot level there. */
  lot = 0;
  private readonly nHills: Noise2D;
  private readonly nWet: Noise2D;
  private readonly nDist: Noise2D;
  private readonly nWood: Noise2D;
  private readonly blocks = new Map<number, Block>();
  private readonly highways = new Map<number, boolean>();

  constructor(seed: number) {
    this.seed = seed;
    const C = Config.ivy;
    this.PA = C.avenuePitch;
    this.PS = C.streetPitch;
    this.hA = C.avenueHalf;
    this.hS = C.streetHalf;
    this.nHills = createNoise2D(seed + 501);
    this.nWet = createNoise2D(seed + 502);
    this.nDist = createNoise2D(seed + 503);
    this.nWood = createNoise2D(seed + 504);
    // The home park: two blocks either side of avenue 0, two deep, round the crossing the
    // Crown Tower stands on (its avenue and street there turned to lawn).
    const H = Math.round(C.homeAhead / this.PS);
    this.homeX = this.PA - this.hA;
    this.homeZ0 = (H - 1) * this.PS + this.hS;
    this.homeZ1 = (H + 1) * this.PS - this.hS;
    const cz = H * this.PS;
    this.crown = {
      x: 0,
      z: cz,
      half: C.crownHalf,
      y0: -3,
      y1: C.crownHeight,
      walls: C.crownHeight + 9,
      treeR: 22,
      treeTop: C.crownHeight + C.crownTree,
    };
    // The wheel park: the block on the left of the opening avenue, a third of the way along.
    const wx = this.PA / 2;
    const wz = 3.5 * this.PS;
    const g = this.lotLevel(wx, wz);
    this.wheel = { x: wx, z: wz, r: C.wheelRadius, y: g + WHEEL_FOOT + C.wheelRadius, ground: g };
  }

  // --- Ground -----------------------------------------------------------------------------------

  /** Whether (x, z) is in the home park (no streets there: lawn, the pool, the tower). */
  inHome(x: number, z: number): boolean {
    return Math.abs(x) < this.homeX && z > this.homeZ0 && z < this.homeZ1;
  }

  /**
   * Signed distance (m) to the nearest kerb: negative in a street or avenue. Its pieces go in
   * `ka` / `ks` (distance past the avenue's and the street's kerb).
   */
  ka = 0;
  ks = 0;
  kerb(x: number, z: number): number {
    const ax = Math.abs(x - Math.round(x / this.PA) * this.PA) - this.hA;
    const sz = Math.abs(z - Math.round(z / this.PS) * this.PS) - this.hS;
    this.ka = ax;
    this.ks = sz;
    if (this.inHome(x, z)) return 40;
    return Math.min(ax, sz);
  }

  /** Rolling land under the city (m). */
  hills(x: number, z: number): number {
    return 1.5 + Config.ivy.hills * (0.5 + 0.5 * fbm(this.nHills, x * 0.0013, z * 0.0013, 3));
  }

  /** 0..1 how flooded the district is; leaves the lot level (the blocks' ground) in `lot`. */
  wetness(x: number, z: number): number {
    const C = Config.ivy;
    const n = fbm(this.nWet, x * C.wetScale, z * C.wetScale, 2);
    let w = smoothstep(C.wet, C.wet + 0.15, n);
    // The opening run stays flooded all the way to the Crown Tower's pool.
    const home =
      (1 - smoothstep(240, 330, Math.abs(x))) *
      smoothstep(-330, -240, z) *
      (1 - smoothstep(this.homeZ1 + 60, this.homeZ1 + 160, z));
    w = Math.max(w, home);
    this.lot = lerp(this.hills(x, z), 0.7, w);
    return w;
  }

  /** The blocks' ground level at (x, z), ignoring streets and ponds. */
  lotLevel(x: number, z: number): number {
    this.wetness(x, z);
    return this.lot;
  }

  /**
   * Terrain: the lot level, streets a kerb lower (a flooded district's well under the water),
   * the parks' ponds and the reflecting pool dug in.
   */
  height(x: number, z: number): number {
    const w = this.wetness(x, z);
    const lot = this.lot;
    const d = this.kerb(x, z);
    const drop = 0.3 + (Config.ivy.canal + 0.4) * smoothstep(0.4, 0.6, w);
    let y = lot - drop * (1 - smoothstep(-1.2, 1.2, d));
    if (d > 0) {
      const b = this.blockAt(x, z);
      if (b && b.pond) {
        const p = b.pond;
        const e = Math.hypot((x - p.x) / p.rx, (z - p.z) / p.rz);
        y = Math.min(y, lerp(-1.6, y, smoothstep(0.82, 1.04, e)));
      }
    }
    if (this.inHome(x, z) || Math.abs(z - this.crown.z) < Config.ivy.pond + 10) {
      const C = this.crown;
      const r = Math.hypot(x - C.x, z - C.z);
      const R = Config.ivy.pond;
      y = Math.min(y, lerp(-1.8, y, smoothstep(R * 0.9, R * 1.05, r)));
      // The tower's island.
      y = Math.max(y, lerp(y, 1.1, 1 - smoothstep(C.half + 5, C.half + 11, r)));
    }
    return y;
  }

  /** 0..1 how wild the district is (forest on the streets, ruins), from the district noise. */
  district(x: number, z: number): number {
    return fbm(this.nDist, x * Config.ivy.districtScale, z * Config.ivy.districtScale, 2);
  }

  /** 0..1 how much the forest has taken the streets here. */
  wild(x: number, z: number): number {
    return 1 - smoothstep(-0.35, -0.12, this.district(x, z));
  }

  /**
   * 0..1 forest density (trees, ground colour, soft canopy): the parks and wild blocks thick,
   * a courtyard wood between the buildings, none on the water or in the buildings themselves.
   */
  forest(x: number, z: number): number {
    if (this.height(x, z) < 0.35) return 0;
    const n = 0.5 + 0.5 * fbm(this.nWood, x * 0.01, z * 0.01, 2);
    if (this.inHome(x, z)) {
      const r = Math.hypot(x - this.crown.x, z - this.crown.z);
      return 0.75 * smoothstep(Config.ivy.pond + 25, Config.ivy.pond + 55, r) * (0.6 + 0.4 * n);
    }
    const d = this.kerb(x, z);
    if (d < 0) {
      // Streets: young trees through the cracks, thickest where the city is wildest; never
      // down an avenue's middle (the flight lines).
      const wild = this.wild(x, z);
      const mid = this.ka < -this.hA * 0.45 ? 0.2 : 1;
      return clamp(wild * 0.55 * n * mid, 0, 1);
    }
    const b = this.blockAt(x, z);
    if (!b) return 0;
    if (this.inBuilding(b, x, z, 2)) return 0;
    switch (b.kind) {
      case BLOCK.Park:
        return 0.6 + 0.35 * n;
      case BLOCK.Wild:
        return 0.5 + 0.45 * n;
      case BLOCK.Wheel: {
        const W = this.wheel;
        const clearing = Math.abs(z - W.z) < 22 && Math.abs(x - W.x) < W.r + 18;
        return clearing ? 0 : 0.45 * n;
      }
      default:
        return 0.15 + 0.3 * n;
    }
  }

  /** Soft canopy height (m) over a thick wood. */
  canopy(x: number, z: number): number {
    return smoothstep(0.55, 0.85, this.forest(x, z)) * Config.ivy.canopy;
  }

  /** Terrain plus the soft canopy the bird skims (roofs are solids, not ground). */
  flightGround(x: number, z: number): number {
    const h = this.height(x, z);
    return h < 0.35 ? h : h + this.canopy(x, z);
  }

  // --- Blocks and buildings ----------------------------------------------------------------------

  /** The block whose interior holds (x, z), or null on a street. */
  blockAt(x: number, z: number): Block | null {
    const i = Math.floor(x / this.PA);
    const j = Math.floor(z / this.PS);
    const b = this.block(i, j);
    return x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 ? b : null;
  }

  /** Whether (x, z) is inside one of the block's buildings grown by `pad`. */
  inBuilding(b: Block, x: number, z: number, pad: number): boolean {
    for (const B of b.buildings)
      if (x > B.x0 - pad && x < B.x1 + pad && z > B.z0 - pad && z < B.z1 + pad) return true;
    return false;
  }

  /** Block (i, j): between avenues i and i + 1, streets j and j + 1. Cached; pure. */
  block(i: number, j: number): Block {
    const k = key(i, j);
    let b = this.blocks.get(k);
    if (b) return b;
    if (this.blocks.size > CACHE) this.blocks.clear();
    b = this.makeBlock(i, j);
    this.blocks.set(k, b);
    return b;
  }

  private makeBlock(i: number, j: number): Block {
    const C = Config.ivy;
    const s = this.seed;
    const x0 = i * this.PA + this.hA;
    const x1 = (i + 1) * this.PA - this.hA;
    const z0 = j * this.PS + this.hS;
    const z1 = (j + 1) * this.PS - this.hS;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const b: Block = {
      i,
      j,
      x0,
      z0,
      x1,
      z1,
      kind: BLOCK.Built,
      level: this.lotLevel(cx, cz),
      buildings: [],
      pond: null,
      top: -Infinity,
    };
    if (this.inHome(cx, cz)) {
      b.kind = BLOCK.Home;
      return b;
    }
    if (i === 0 && j === 3) {
      b.kind = BLOCK.Wheel;
      return b;
    }
    // The blocks along the opening canal: tall, so the first view is down a green canyon.
    const opening = (i === 0 || i === -1) && j >= -2 && j < Math.round(C.homeAhead / this.PS) - 1;
    let dist = this.district(cx, cz);
    if (opening) dist = Math.max(dist, 0.2);
    const wild = dist < -0.22;
    const r = hash2(i, j, s + 510);
    if (!opening && r < (wild ? 0.3 : C.parkChance)) {
      b.kind = BLOCK.Park;
      if (hash2(i, j, s + 511) < 0.65) {
        const w = x1 - x0;
        const d = z1 - z0;
        b.pond = {
          x: cx + (hash2(i, j, s + 512) - 0.5) * w * 0.2,
          z: cz + (hash2(i, j, s + 513) - 0.5) * d * 0.2,
          rx: w * (0.18 + 0.14 * hash2(i, j, s + 514)),
          rz: d * (0.18 + 0.14 * hash2(i, j, s + 515)),
        };
      }
      return b;
    }
    if (wild) b.kind = BLOCK.Wild;
    const dense = smoothstep(0.05, 0.4, dist);
    const h = (n: number) => hash2(i * 7 + n, j * 13 - n, s + 520);
    let nu: number;
    let nv: number;
    if (wild) {
      nu = 2;
      nv = 2;
    } else if (dense > 0.6) {
      nu = h(1) < 0.55 ? 1 : 2;
      nv = h(2) < 0.6 ? 1 : 2;
    } else {
      nu = 1 + Math.floor(h(1) * 3);
      nv = 1 + Math.floor(h(2) * 2);
    }
    // Lot lines, jittered.
    const us = [x0];
    for (let k = 1; k < nu; k++) us.push(lerp(x0, x1, (k + (h(10 + k) - 0.5) * 0.3) / nu));
    us.push(x1);
    const vs = [z0];
    for (let k = 1; k < nv; k++) vs.push(lerp(z0, z1, (k + (h(20 + k) - 0.5) * 0.3) / nv));
    vs.push(z1);
    for (let a = 0; a < nu; a++)
      for (let c = 0; c < nv; c++) {
        const n = 30 + a * 5 + c;
        // A wild block keeps only a ruin or two in its wood.
        if (wild && h(n) < 0.6) continue;
        const gap = 1.5 + 3 * h(n + 1);
        let bx0 = us[a] + (a === 0 ? C.setback : gap);
        let bx1 = us[a + 1] - (a === nu - 1 ? C.setback : gap);
        let bz0 = vs[c] + (c === 0 ? C.setback : gap);
        let bz1 = vs[c + 1] - (c === nv - 1 ? C.setback : gap);
        // Wild ruins are smaller than their lots.
        if (wild) {
          const sh = 0.2 + 0.2 * h(n + 2);
          const wx = (bx1 - bx0) * sh;
          const wz = (bz1 - bz0) * sh;
          bx0 += wx;
          bx1 -= wx;
          bz0 += wz;
          bz1 -= wz;
        }
        const box = [bx0, bz0, bx1, bz1];
        if (!this.clipPlazas(box, i, j)) continue;
        [bx0, bz0, bx1, bz1] = box;
        const side = Math.min(bx1 - bx0, bz1 - bz0);
        if (side < 9) continue;
        const r1 = h(n + 3);
        const r2 = h(n + 4);
        let kind: number;
        if (!wild && side >= 22 && r1 < dense * 0.9) kind = BK.Tower;
        else if (!wild && (dist > -0.1 || r1 < 0.5)) kind = BK.Mid;
        else kind = BK.Low;
        let y1: number;
        if (kind === BK.Tower)
          y1 = C.towerMin + (C.towerMax - C.towerMin) * Math.pow(r2, 1.6) * (0.6 + 0.4 * dense);
        else if (kind === BK.Mid) y1 = 14 + 28 * r2;
        else y1 = 6 + 9 * r2;
        const lot = Math.min(
          this.lotLevel(bx0, bz0),
          this.lotLevel(bx1, bz0),
          this.lotLevel(bx0, bz1),
          this.lotLevel(bx1, bz1),
        );
        y1 += lot;
        const r3 = h(n + 5);
        const brokenShare = kind === BK.Tower ? C.broken : kind === BK.Mid ? 0.25 : 0.5;
        const broken = wild || r3 < brokenShare;
        const crown = !broken ? 0 : kind === BK.Tower ? 6 + 8 * h(n + 6) : 2.5 + 3.5 * h(n + 6);
        // A fallen-in top loses its upper floors: the walls stand jagged round the break.
        if (broken && kind !== BK.Tower) y1 -= crown * 0.5;
        const garden = !broken && kind !== BK.Tower && h(n + 7) < 0.55;
        const top = y1 + (crown > 0 ? crown * 0.85 : garden ? 3 : 0);
        const ivy = clamp(
          (kind === BK.Tower ? 0.12 + 0.35 * h(n + 8) : 0.3 + 0.6 * h(n + 8)) + (wild ? 0.3 : 0),
          0,
          1,
        );
        const r4 = h(n + 9);
        const style =
          kind === BK.Tower ? (r4 < 0.55 ? 2 : r4 < 0.8 ? 0 : 3) : r4 < 0.4 ? 1 : r4 < 0.7 ? 0 : 3;
        b.buildings.push({
          x0: bx0,
          z0: bz0,
          x1: bx1,
          z1: bz1,
          y0: lot - 3,
          y1,
          top,
          kind,
          crown,
          garden,
          ivy,
          style,
          seed: h(n + 10),
        });
        b.top = Math.max(b.top, top);
      }
    return b;
  }

  /**
   * Keep a footprint (x0, z0, x1, z1 in `box`) out of every crossing's plaza: a corner within
   * `plaza` of a crossing is pulled back along whichever side costs less. False if too little
   * is left.
   */
  private clipPlazas(box: number[], i: number, j: number): boolean {
    const R = Config.ivy.plaza;
    for (const cxI of [i, i + 1])
      for (const czJ of [j, j + 1]) {
        const cx = cxI * this.PA;
        const cz = czJ * this.PS;
        const nx = cxI === i ? box[0] : box[2];
        const nz = czJ === j ? box[1] : box[3];
        const dx = Math.abs(nx - cx);
        const dz = Math.abs(nz - cz);
        if (dx * dx + dz * dz >= R * R) continue;
        const needX = Math.sqrt(R * R - dz * dz) - dx;
        const needZ = Math.sqrt(R * R - dx * dx) - dz;
        if (needX < needZ) {
          if (cxI === i) box[0] += needX;
          else box[2] -= needX;
        } else if (czJ === j) box[1] += needZ;
        else box[3] -= needZ;
      }
    return box[2] - box[0] > 8 && box[3] - box[1] > 8;
  }

  /** Calls `fn` for every block whose interior lies within `r` of (x, z). */
  forBlocks(x: number, z: number, r: number, fn: (b: Block) => void): void {
    const i0 = Math.floor((x - r) / this.PA);
    const i1 = Math.floor((x + r) / this.PA);
    const j0 = Math.floor((z - r) / this.PS);
    const j1 = Math.floor((z + r) / this.PS);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(this.block(i, j));
  }

  // --- Highways ----------------------------------------------------------------------------------

  /** Whether avenue i carries an elevated highway (avenue -1, on the right of the opening, does). */
  isHighway(i: number): boolean {
    let v = this.highways.get(i);
    if (v !== undefined) return v;
    v =
      i === -1 || (i !== 0 && i !== 1 && hash2(i, 77, this.seed + 530) < Config.ivy.highwayChance);
    this.highways.set(i, v);
    return v;
  }

  /** Whether span k (between columns k and k + 1) of avenue i's highway still stands. */
  spanUp(i: number, k: number): boolean {
    const z = (k + 0.5) * Config.ivy.span;
    if (Math.abs(z) < 420) return true;
    return hash2(i, k, this.seed + 531) >= Config.ivy.spanGone;
  }

  /** Underside of avenue i's deck at z: over the street, following the land. */
  deckBottom(i: number, z: number): number {
    return Math.max(this.lotLevel(i * this.PA, z), 0.7) + Config.ivy.deckClear;
  }

  // --- Solids --------------------------------------------------------------------------------------

  /** What the last solid query hit: 0 building, 1 deck, 2 column, 3 crown tower, 4 tree, 5 wheel. */
  private hk = 0;

  private setHit(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const H = this.hit;
    H[0] = x0;
    H[1] = y0;
    H[2] = z0;
    H[3] = x1;
    H[4] = y1;
    H[5] = z1;
  }

  /**
   * Top of the first solid containing the point grown by `margin`, or -Infinity. Its bounds
   * go in `hit` (the city's contract, so its look-ahead and wall glance are shared).
   */
  solidTop(x: number, y: number, z: number, m: number): number {
    // Buildings: at most the four blocks the grown point touches.
    const i0 = Math.floor((x - m) / this.PA);
    const i1 = Math.floor((x + m) / this.PA);
    const j0 = Math.floor((z - m) / this.PS);
    const j1 = Math.floor((z + m) / this.PS);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const b = this.block(i, j);
        if (y > b.top + m) continue;
        for (const B of b.buildings) {
          if (x < B.x0 - m || x > B.x1 + m || z < B.z0 - m || z > B.z1 + m) continue;
          if (y < B.y0 || y > B.top + m) continue;
          this.hk = 0;
          this.setHit(B.x0, B.y0, B.z0, B.x1, B.top, B.z1);
          return B.top;
        }
      }
    // A highway's deck and columns.
    const ai = Math.round(x / this.PA);
    const ax = ai * this.PA;
    if (this.isHighway(ai) && Math.abs(x - ax) < Config.ivy.deckHalf + m) {
      const S = Config.ivy.span;
      const k = Math.floor(z / S);
      const bot = this.deckBottom(ai, z);
      const top = bot + Config.ivy.deckThick;
      if (y > bot - m && y < top + m) {
        // The deck, where its span stands (a margin's reach into a fallen neighbour counts).
        const kk = this.spanUp(ai, k)
          ? k
          : z - k * S < m
            ? k - 1
            : (k + 1) * S - z < m
              ? k + 1
              : NaN;
        if (!Number.isNaN(kk) && this.spanUp(ai, kk)) {
          this.hk = 1;
          const half = Config.ivy.deckHalf;
          this.setHit(ax - half, bot, kk * S, ax + half, top, (kk + 1) * S);
          return top;
        }
      }
      // Columns at every joint with a span standing beside it.
      const kc = Math.round(z / S);
      const cz = kc * S;
      const cw = 1.3;
      if (
        Math.abs(x - ax) < cw + m &&
        Math.abs(z - cz) < cw + m &&
        y < bot + m &&
        (this.spanUp(ai, kc) || this.spanUp(ai, kc - 1))
      ) {
        this.hk = 2;
        const g = this.lotLevel(ax, cz) - 3;
        this.setHit(ax - cw, g, cz - cw, ax + cw, bot, cz + cw);
        return bot;
      }
    }
    // The Crown Tower and its tree.
    const C = this.crown;
    if (Math.abs(z - C.z) < C.treeR + m + 2 && Math.abs(x - C.x) < C.treeR + m + 2) {
      if (
        Math.abs(x - C.x) < C.half + m &&
        Math.abs(z - C.z) < C.half + m &&
        y > C.y0 &&
        y < C.walls + m
      ) {
        this.hk = 3;
        this.setHit(C.x - C.half, C.y0, C.z - C.half, C.x + C.half, C.walls, C.z + C.half);
        return C.walls;
      }
      if (y > C.y1 && y < C.treeTop + m && Math.hypot(x - C.x, z - C.z) < C.treeR + m) {
        this.hk = 4;
        this.setHit(C.x - C.treeR, C.y0, C.z - C.treeR, C.x + C.treeR, C.treeTop, C.z + C.treeR);
        return C.treeTop;
      }
    }
    // The wheel: a slab its rim and spokes stand in.
    const W = this.wheel;
    if (
      Math.abs(z - W.z) < WHEEL_HALF + m &&
      Math.abs(x - W.x) < W.r + 2 + m &&
      Math.hypot(x - W.x, y - W.y) < W.r + 1 + m
    ) {
      this.hk = 5;
      this.setHit(
        W.x - W.r,
        W.ground,
        W.z - WHEEL_HALF,
        W.x + W.r,
        W.y + W.r + 1,
        W.z + WHEEL_HALF,
      );
      return W.y + W.r + 1;
    }
    return -Infinity;
  }

  /**
   * Push a point out of whatever solid holds it (grown by margin): out through the nearest
   * face of a box (up onto a roof, down under a deck), straight out from the great tree's
   * trunk or up onto its crown. Returns the distance moved; the normal goes in `n`.
   */
  pushPoint(
    p: { x: number; y: number; z: number },
    m: number,
    n: { x: number; y: number; z: number },
  ): number {
    let total = 0;
    for (let iter = 0; iter < 2; iter++) {
      if (this.solidTop(p.x, p.y, p.z, m) === -Infinity) break;
      const H = this.hit;
      if (this.hk === 4) {
        // The tree: up onto its crown, or out from its trunk, whichever is nearer.
        const C = this.crown;
        let dx = p.x - C.x;
        let dz = p.z - C.z;
        let d = Math.hypot(dx, dz);
        if (d < 1e-3) {
          dx = 1;
          dz = 0;
          d = 1;
        }
        const side = C.treeR + m - d;
        const up = C.treeTop + m - p.y;
        if (up <= side) {
          if (up <= 0) break;
          p.y += up;
          n.x = n.z = 0;
          n.y = 1;
          total += up;
        } else {
          if (side <= 0) break;
          p.x += (dx / d) * side;
          p.z += (dz / d) * side;
          n.x = dx / d;
          n.z = dz / d;
          n.y = 0;
          total += side;
        }
        continue;
      }
      // A box: the smallest way out (down only from under a deck's middle).
      let best = 0;
      let d = p.x - (H[0] - m);
      let v = H[3] + m - p.x;
      if (v < d) {
        d = v;
        best = 1;
      }
      v = p.z - (H[2] - m);
      if (v < d) {
        d = v;
        best = 2;
      }
      v = H[5] + m - p.z;
      if (v < d) {
        d = v;
        best = 3;
      }
      v = H[4] + m - p.y;
      if (v < d) {
        d = v;
        best = 4;
      }
      v = this.hk === 1 && p.y < (H[1] + H[4]) / 2 ? p.y - (H[1] - m) : Infinity;
      if (v < d) {
        d = v;
        best = 5;
      }
      if (!(d > 0) || d === Infinity) break;
      n.x = n.y = n.z = 0;
      if (best === 0) {
        p.x -= d;
        n.x = -1;
      } else if (best === 1) {
        p.x += d;
        n.x = 1;
      } else if (best === 2) {
        p.z -= d;
        n.z = -1;
      } else if (best === 3) {
        p.z += d;
        n.z = 1;
      } else if (best === 4) {
        p.y += d;
        n.y = 1;
      } else {
        p.y -= d;
        n.y = -1;
      }
      total += d;
    }
    return total;
  }

  /** Highest solid top of anything within `r` of (x, z), or -Infinity. */
  skyline(x: number, z: number, r: number): number {
    let best = -Infinity;
    const i0 = Math.floor((x - r) / this.PA);
    const i1 = Math.floor((x + r) / this.PA);
    const j0 = Math.floor((z - r) / this.PS);
    const j1 = Math.floor((z + r) / this.PS);
    const r2 = r * r;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const b = this.block(i, j);
        if (b.top <= best) continue;
        for (const B of b.buildings) {
          if (B.top <= best) continue;
          const dx = Math.max(B.x0 - x, 0, x - B.x1);
          const dz = Math.max(B.z0 - z, 0, z - B.z1);
          if (dx * dx + dz * dz <= r2) best = B.top;
        }
      }
    const ai = Math.round(x / this.PA);
    if (this.isHighway(ai) && Math.abs(x - ai * this.PA) < Config.ivy.deckHalf + r) {
      const S = Config.ivy.span;
      const k0 = Math.floor((z - r) / S);
      const k1 = Math.floor((z + r) / S);
      for (let k = k0; k <= k1; k++)
        if (this.spanUp(ai, k)) {
          best = Math.max(best, this.deckBottom(ai, z) + Config.ivy.deckThick);
          break;
        }
    }
    const C = this.crown;
    if (Math.hypot(x - C.x, z - C.z) < C.treeR + r) best = Math.max(best, C.treeTop);
    const W = this.wheel;
    if (Math.abs(z - W.z) < WHEEL_HALF + r && Math.abs(x - W.x) < W.r + r)
      best = Math.max(best, W.y + W.r + 1);
    return best;
  }

  /** Top of the roof (or deck) under (x, z) at or below y, or -Infinity (shadows, lanterns). */
  roofAt(x: number, y: number, z: number): number {
    const b = this.blockAt(x, z);
    let best = -Infinity;
    if (b)
      for (const B of b.buildings)
        if (x > B.x0 && x < B.x1 && z > B.z0 && z < B.z1 && B.y1 <= y + 0.5)
          best = Math.max(best, B.y1);
    const ai = Math.round(x / this.PA);
    if (this.isHighway(ai) && Math.abs(x - ai * this.PA) < Config.ivy.deckHalf) {
      const k = Math.floor(z / Config.ivy.span);
      const t = this.deckBottom(ai, z) + Config.ivy.deckThick;
      if (this.spanUp(ai, k) && t <= y + 0.5) best = Math.max(best, t);
    }
    const C = this.crown;
    if (Math.abs(x - C.x) < C.half && Math.abs(z - C.z) < C.half && C.y1 <= y + 0.5)
      best = Math.max(best, C.y1);
    return best;
  }

  /** Clearance check for planning: at least `margin` from solids, the ground and the water. */
  clear(x: number, y: number, z: number, margin: number): boolean {
    return (
      y > Math.max(this.flightGround(x, z), Config.world.waterLevel) + margin &&
      this.solidTop(x, y, z, margin) === -Infinity
    );
  }

  /** The tallest tower within `r` of (x, z) at least `minH` over its foot, or null. */
  towerNear(x: number, z: number, r: number, minH: number): Building | null {
    let best: Building | null = null;
    let bh = -Infinity;
    this.forBlocks(x, z, r, (b) => {
      for (const B of b.buildings) {
        if (B.kind !== BK.Tower || B.y1 - B.y0 - 3 < minH) continue;
        const d = Math.hypot((B.x0 + B.x1) / 2 - x, (B.z0 + B.z1) / 2 - z);
        if (d < r && B.top > bh) {
          bh = B.top;
          best = B;
        }
      }
    });
    return best;
  }
}
