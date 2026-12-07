import * as THREE from 'three';
import { Config } from '../../core/Config';
import { nearestInReach, type ChunkDecor } from '../ChunkManager';
import { ContactShadows } from '../ContactShadows';
import type { DayCycle } from '../DayCycle';
import { floeGeometry } from '../fjord/geometry';
import { fjordUniforms, propMaterial } from '../fjord/materials';
import type { Fall } from '../fjord/FjordSites';
import { birdGeometry, sealGeometry } from '../fjord/shapes';
import { Waterfalls } from '../fjord/Waterfalls';
import { commitInstances } from '../instances';
import { withMist } from '../Mist';
import { ShadowCasters } from '../ShadowCasters';
import { getToonGradient } from '../Terrain';
import { BERG, type Berg, type GlacierLayout, type IceArch } from './GlacierLayout';
import { GlacierScatter, P, PROP_KINDS, PROP_STRIDE } from './GlacierScatter';
import { SHIP, type Serac, type Ship } from './GlacierSites';
import {
  bitGeometry,
  domeBergGeometry,
  iceArchGeometry,
  seracGeometry,
  spireBergGeometry,
  tableBergGeometry,
} from './geometry';
import { iceMaterial } from './materials';
import {
  domeGeometry,
  drumsGeometry,
  flagGeometry,
  hutGeometry,
  icebreakerGeometry,
  lampGeometry,
  mastGeometry,
  penguinGeometry,
  sledGeometry,
  tentGeometry,
  wreckGeometry,
} from './shapes';

export interface GlacierChunk {
  ox: number;
  oz: number;
  /** Station parts and floes: placed eagerly (PROP_STRIDE records). */
  sites: number[];
  /** Penguins, seals and petrels, scattered the first time the chunk comes within reach. */
  props: number[] | null;
  bergs: Berg[];
  arches: IceArch[];
  seracs: Serac[];
  /** Ships whose middle is in the chunk. */
  ships: Ship[];
  /** Meltwater falls off the lips in the chunk. */
  falls: Fall[];
}

/** Per kind: 0 always drawn, 1 within propDistance, 2 within smallPropDistance. */
const RANGE = [0, 0, 0, 2, 1, 1, 2, 1, 0, 1, 1, 2, 2];
/** Per kind: instance capacity. */
const CAP = [160, 40, 40, 120, 400, 3200, 400, 400, 4000, 240, 120, 60, 1800];
/** Per kind: casts a sun shadow (through near-only proxies, on high). */
const CASTS = [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0];
/** Per kind: contact-shadow radius at scale 1 (0 = none). */
const BLOB = [6.4, 0, 6.2, 1.7, 0, 0.36, 1.1, 0, 0, 0.4, 2.2, 1.6, 0];
/** Per kind: animation mode in `aMove.w` (0 still, 2 a circling bird). */
const MODE = [0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0];
/** Tents' canvas: yellow, orange, red. */
const TENTS = ['#e8b830', '#e2772c', '#c8452f'].map((h) => new THREE.Color(h));
/** Most ships and seracs drawn. */
const MAX_SHIPS = 12;
const MAX_SERACS = 700;

/** The huts' paints: red, orange, yellow, a green, as stations are. */
const HUTS = ['#c8452f', '#e2772c', '#e3b23a', '#5d8a6c'].map((h) => new THREE.Color(h));
const RED = new THREE.Color('#c8452f');
const BLUE = new THREE.Color('#2f62ad');
const WHITE = new THREE.Color('#ffffff');
const DAY_WINDOW = new THREE.Color(0, 0, 0);
// HDR (> 1) so bloom halos the windows after dark.
const NIGHT_WINDOW = new THREE.Color(3.2, 2.1, 1.0);

const m = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const ax = new THREE.Vector3();
const e = new THREE.Euler();
const p = new THREE.Vector3();
const sc = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);
const col = new THREE.Color();

/**
 * The Glacier Shelf's scenery as global instanced meshes refilled from the live chunks: the
 * ice arches over the rifts (the Blue Gate among them), the icebergs (tables, spires and
 * domes), the stations (huts on stilts whose windows warm after dark, masts, radomes, drums
 * and flags), pans of sea ice with seals hauled out, emperor penguins in their huddles and
 * snow petrels wheeling along the cliffs. Arches, bergs and the stations cast sun shadows
 * through near-only proxies; huts, domes, drums, penguins and seals get contact shadows.
 */
export class GlacierDecor implements ChunkDecor<GlacierChunk> {
  readonly group = new THREE.Group();
  private readonly prop = propMaterial();
  private readonly ice = iceMaterial();
  private readonly flat: THREE.MeshToonMaterial;
  private readonly scatterer: GlacierScatter;
  private readonly near: THREE.InstancedMesh[] = [];
  private readonly far: (THREE.InstancedMesh | null)[] = [];
  private readonly casters: (ShadowCasters | null)[] = [];
  private readonly moves: (THREE.InstancedBufferAttribute | null)[] = [];
  /** Bergs: two tables, a spire, a dome. */
  private readonly bergs: THREE.InstancedMesh[];
  private readonly bergCasters: ShadowCasters[];
  private readonly bc = [0, 0, 0, 0];
  private readonly arches: THREE.InstancedMesh;
  private readonly archCasters: ShadowCasters;
  private readonly seracs: THREE.InstancedMesh;
  private readonly seracCasters: ShadowCasters;
  private readonly ships: THREE.InstancedMesh[];
  private readonly shipCasters: ShadowCasters[];
  private readonly wreckIce: THREE.InstancedMesh;
  private readonly falls: Waterfalls;
  private readonly sc2 = [0, 0];
  private readonly contact = new ContactShadows(3600);
  private readonly nearCount = new Array<number>(PROP_KINDS).fill(0);
  private readonly farCount = new Array<number>(PROP_KINDS).fill(0);
  private px = 0;
  private pz = 0;
  private big2 = 0;
  private small2 = 0;
  private detail2 = 0;
  private readonly ground: (x: number, z: number) => number;

  constructor(private readonly layout: GlacierLayout) {
    this.ground = (x, z) => layout.height(x, z);
    this.scatterer = new GlacierScatter(layout);
    this.flat = withMist(
      new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
    );
    const near: THREE.BufferGeometry[] = [
      hutGeometry(),
      mastGeometry(),
      domeGeometry(),
      drumsGeometry(),
      flagGeometry(),
      penguinGeometry(),
      sealGeometry(),
      birdGeometry(),
      floeGeometry(14),
      lampGeometry(),
      tentGeometry(),
      sledGeometry(),
      bitGeometry(),
    ];
    const far: (THREE.BufferGeometry | null)[] = near.map(() => null);
    far[P.Floe] = floeGeometry(7);
    for (let k = 0; k < PROP_KINDS; k++) {
      const mat = k === P.Floe ? this.flat : k === P.Bit ? this.ice : this.prop;
      const move =
        mat === this.prop
          ? new THREE.InstancedBufferAttribute(new Float32Array(CAP[k] * 4), 4)
          : null;
      this.moves.push(move);
      this.near.push(this.make(near[k], mat, CAP[k], `glacier-${k}`, move));
      const fg = far[k];
      this.far.push(fg ? this.make(fg, mat, CAP[k], `glacier-${k}-far`, null) : null);
      this.casters.push(CASTS[k] ? new ShadowCasters(near[k], mat, Math.min(CAP[k], 80)) : null);
    }
    const bergs = [
      tableBergGeometry(3),
      tableBergGeometry(8),
      spireBergGeometry(5),
      domeBergGeometry(6),
    ];
    this.bergs = bergs.map((g, i) => this.make(g, this.ice, 300, `berg-${i}`, null));
    this.bergCasters = bergs.map((g) => new ShadowCasters(g, this.ice, 40));
    const arch = iceArchGeometry(0.37, 72, 16);
    this.arches = this.make(arch, this.ice, 40, 'ice-arches', null);
    this.archCasters = new ShadowCasters(arch, this.ice, 12);
    const serac = seracGeometry(0.61);
    this.seracs = this.make(serac, this.ice, MAX_SERACS, 'seracs', null);
    this.seracCasters = new ShadowCasters(serac, this.ice, 80);
    const ships = [icebreakerGeometry(), wreckGeometry()];
    this.ships = ships.map((g, k) => this.make(g, this.prop, MAX_SHIPS, `ships-${k}`, null));
    this.shipCasters = ships.map((g) => new ShadowCasters(g, this.prop, 4));
    // The fast ice a wreck is held in.
    this.wreckIce = this.make(floeGeometry(18), this.flat, MAX_SHIPS, 'wreck-ice', null);
    this.falls = new Waterfalls((f, k, out) => layout.sites.fallPath(f, k, out));
    this.group.add(
      ...this.casters.flatMap((c) => (c ? [c.mesh] : [])),
      ...this.bergCasters.map((c) => c.mesh),
      this.archCasters.mesh,
      this.seracCasters.mesh,
      ...this.shipCasters.map((c) => c.mesh),
      this.contact.mesh,
      this.falls.group,
    );
  }

  private make(
    g: THREE.BufferGeometry,
    mat: THREE.Material,
    cap: number,
    name: string,
    move: THREE.InstancedBufferAttribute | null,
  ): THREE.InstancedMesh {
    if (mat === this.prop) {
      if (!g.getAttribute('aFx'))
        g.setAttribute(
          'aFx',
          new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3), 3),
        );
      // Every prop mesh carries its motion (zeros: still), never left to the attribute default.
      g.setAttribute(
        'aMove',
        move ?? new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4),
      );
    }
    const mesh = new THREE.InstancedMesh(g, mat, cap);
    mesh.count = 0;
    mesh.frustumCulled = false; // instances span the view
    mesh.name = name; // shows up in scripts/level-shots.mjs's triangle report
    mesh.setColorAt(0, col.set('#fff'));
    this.group.add(mesh);
    return mesh;
  }

  scatter(ox: number, oz: number, size: number): GlacierChunk {
    const L = this.layout;
    const out: GlacierChunk = {
      ox,
      oz,
      sites: [],
      props: null,
      bergs: [],
      arches: [],
      seracs: [],
      ships: [],
      falls: [],
    };
    this.scatterer.sites(ox, oz, size, out.sites);
    L.sites.seracsIn(ox, oz, size, out.seracs);
    for (const sh of L.sites.shipsNear(ox + size / 2, oz + size / 2, size * 0.75, [])) {
      if (sh.x >= ox && sh.x < ox + size && sh.z >= oz && sh.z < oz + size) out.ships.push(sh);
    }
    L.sites.falls(ox, oz, size, out.falls);
    const inChunk = (x: number, z: number) => x >= ox && x < ox + size && z >= oz && z < oz + size;
    const C = Config.glacier.bergCell;
    for (let j = Math.floor(oz / C); j <= Math.floor((oz + size) / C); j++)
      for (let i = Math.floor(ox / C); i <= Math.floor((ox + size) / C); i++) {
        const b = L.berg(i, j);
        if (b && inChunk(b.x, b.z)) out.bergs.push(b);
      }
    const G = L.gate;
    if (inChunk(G.x, G.z)) out.arches.push(G);
    const A = Config.glacier.archCell;
    for (let j = Math.floor(oz / A); j <= Math.floor((oz + size) / A); j++)
      for (let i = Math.floor(ox / A); i <= Math.floor((ox + size) / A); i++) {
        const a = L.arch(i, j);
        if (a && inChunk(a.x, a.z)) out.arches.push(a);
      }
    return out;
  }

  private readonly bare = (c: GlacierChunk): boolean => !c.props;

  /** Props scatter lazily, the first time their chunk comes within reach: one chunk a frame. */
  prepare(items: GlacierChunk[], px: number, pz: number, budget: number): boolean {
    const R = Config.render;
    if (R.propDistance <= 0) return false;
    const size = Config.world.chunkSize;
    for (;;) {
      const c = nearestInReach(items, px, pz, R.propDistance + size, this.bare);
      if (!c) return false;
      if (budget-- <= 0) return true;
      c.props = [];
      this.scatterer.props(c.ox, c.oz, size, c.props);
    }
  }

  rebuild(items: GlacierChunk[], px: number, pz: number): void {
    const R = Config.render;
    const size = Config.world.chunkSize;
    const reach = R.propDistance + size;
    for (const c of items)
      if (!c.props && R.propDistance > 0) {
        const dx = Math.max(0, Math.abs(c.ox + size / 2 - px) - size / 2);
        const dz = Math.max(0, Math.abs(c.oz + size / 2 - pz) - size / 2);
        if (dx * dx + dz * dz < reach * reach) {
          c.props = [];
          this.scatterer.props(c.ox, c.oz, size, c.props);
        }
      }
    this.px = px;
    this.pz = pz;
    this.big2 = R.propDistance ** 2;
    this.small2 = R.smallPropDistance ** 2;
    this.detail2 = R.propDetail ** 2;
    this.nearCount.fill(0);
    this.farCount.fill(0);
    for (const c of this.casters) c?.begin(px, pz, size);
    for (const c of this.bergCasters) c.begin(px, pz, size);
    this.archCasters.begin(px, pz, size);
    this.seracCasters.begin(px, pz, size);
    for (const c of this.shipCasters) c.begin(px, pz, size);
    this.contact.begin(px, pz);
    this.falls.begin();
    this.bc.fill(0);
    this.sc2.fill(0);
    let na = 0;
    let ns = 0;
    let nw = 0;
    for (const c of items) {
      for (const f of c.falls) this.falls.add(f);
      for (const s of c.seracs) {
        if (ns >= MAX_SERACS) break;
        // Turned, then leaned toward the water about the level axis across its lean.
        q.setFromAxisAngle(up, s.yaw);
        q2.setFromAxisAngle(ax.set(s.lz, 0, -s.lx), s.lean);
        q.premultiply(q2);
        m.compose(p.set(s.x, s.y0, s.z), q, sc.set(s.w, s.h, s.d));
        this.seracs.setMatrixAt(ns++, m);
        this.seracCasters.add(s.x, s.z, m);
      }
      for (const sh of c.ships) {
        const k = sh.kind;
        if (this.sc2[k] >= MAX_SHIPS) continue;
        if (k === SHIP.Wreck) {
          // Listing in the ice that holds it, a little down by the head.
          e.set(0.035 - 0.07 * sh.seed, sh.yaw, (sh.seed < 0.5 ? 1 : -1) * 0.09, 'YXZ');
          q.setFromEuler(e);
          m.compose(p.set(sh.x, 0.4, sh.z), q, sc.set(1, 1, 1));
          q.setFromAxisAngle(up, sh.yaw + 0.4);
          m2.compose(p.set(sh.x, 0.05, sh.z), q, sc.set(17, 1.4, 27));
          this.wreckIce.setMatrixAt(nw++, m2);
        } else {
          q.setFromAxisAngle(up, sh.yaw);
          m.compose(p.set(sh.x, 0, sh.z), q, sc.set(1, 1, 1));
        }
        this.ships[k].setMatrixAt(this.sc2[k]++, m);
        this.shipCasters[k].add(sh.x, sh.z, m);
      }
      this.place(c.sites);
      if (c.props) this.place(c.props);
      for (const b of c.bergs) {
        const k = b.kind === BERG.Table ? (b.seed < 0.5 ? 0 : 1) : b.kind === BERG.Spire ? 2 : 3;
        const mesh = this.bergs[k];
        if (this.bc[k] >= mesh.instanceMatrix.count) continue;
        q.setFromAxisAngle(up, b.yaw);
        m.compose(p.set(b.x, 0, b.z), q, sc.set(b.r, b.h, b.r));
        mesh.setMatrixAt(this.bc[k]++, m);
        this.bergCasters[k].add(b.x, b.z, m);
      }
      for (const a of c.arches) {
        if (na >= this.arches.instanceMatrix.count) break;
        // The unit arch faces along z, its span across x: turn it so the way through is `yaw`.
        q.setFromAxisAngle(up, a.yaw);
        m.compose(p.set(a.x, a.y0, a.z), q, sc.set(a.r, a.h, a.d));
        this.arches.setMatrixAt(na++, m);
        this.archCasters.add(a.x, a.z, m);
      }
    }
    for (let k = 0; k < this.bergs.length; k++) commitInstances(this.bergs[k], this.bc[k]);
    commitInstances(this.arches, na);
    commitInstances(this.seracs, ns);
    for (let k = 0; k < 2; k++) {
      commitInstances(this.ships[k], this.sc2[k]);
      this.shipCasters[k].end();
    }
    commitInstances(this.wreckIce, nw);
    this.seracCasters.end();
    this.falls.end();
    for (let k = 0; k < PROP_KINDS; k++) {
      commitInstances(this.near[k], this.nearCount[k]);
      const mv = this.moves[k];
      if (mv) mv.needsUpdate = true;
      const f = this.far[k];
      if (f) commitInstances(f, this.farCount[k]);
      this.casters[k]?.end();
    }
    for (const c of this.bergCasters) c.end();
    this.archCasters.end();
    this.contact.end();
  }

  /** Instance every record of a chunk list that is in range. */
  private place(list: readonly number[]): void {
    for (let k = 0; k < list.length; k += PROP_STRIDE) {
      const kind = list[k];
      const x = list[k + 1];
      const y = list[k + 2];
      const z = list[k + 3];
      const d2 = (x - this.px) ** 2 + (z - this.pz) ** 2;
      const range = RANGE[kind];
      if ((range === 1 && d2 > this.big2) || (range === 2 && d2 > this.small2)) continue;
      const farMesh = this.far[kind];
      const useFar = farMesh !== null && d2 > this.detail2;
      const mesh = useFar ? farMesh : this.near[kind];
      const counts = useFar ? this.farCount : this.nearCount;
      const idx = counts[kind];
      if (idx >= mesh.instanceMatrix.count) continue;
      q.setFromAxisAngle(up, list[k + 4]);
      const s = list[k + 6];
      m.compose(p.set(x, y, z), q, sc.set(s, list[k + 7], list[k + 8]));
      mesh.setMatrixAt(idx, m);
      const t = list[k + 9];
      if (kind === P.Hut) col.copy(HUTS[Math.floor(t * 4) % 4]);
      else if (kind === P.Drums || kind === P.Flag) col.copy(t < 0.5 ? BLUE : RED);
      else if (kind === P.Floe) col.setRGB(0.95 + t * 0.1, 0.97 + t * 0.06, 1.0);
      else if (kind === P.Tent) col.copy(TENTS[Math.floor(t * 3) % 3]);
      else if (kind === P.Sled) col.copy(TENTS[Math.floor(t * 3) % 3]).lerp(BLUE, 0.3);
      else col.copy(WHITE);
      mesh.setColorAt(idx, col);
      if (!useFar) {
        const mv = this.moves[kind];
        if (mv) {
          const r = list[k + 5];
          const a = mv.array as Float32Array;
          a[idx * 4] = Math.abs(r);
          a[idx * 4 + 1] = r < 0 ? -1 : 1;
          a[idx * 4 + 2] = kind === P.Bird ? 5 : 0;
          a[idx * 4 + 3] = MODE[kind];
        }
      }
      counts[kind] = idx + 1;
      this.casters[kind]?.add(x, z, m);
      if (BLOB[kind] > 0)
        this.contact.add(x, y + 0.05, z, BLOB[kind] * s, kind === P.Penguin ? this.ground : null);
    }
  }

  /** Window glass: dark by day, warm lamplight as the light goes. */
  frame(day: DayCycle, time: number): void {
    const night =
      Math.min(Math.max((day.palette.stars - 0.08) / 0.52, 0), 1) * Config.glacier.windows;
    fjordUniforms.uWindow.value.copy(DAY_WINDOW).lerp(NIGHT_WINDOW, night);
    fjordUniforms.uFjTime.value = time;
  }

  dispose(): void {
    for (const mesh of [
      ...this.near,
      ...this.bergs,
      this.arches,
      this.seracs,
      ...this.ships,
      this.wreckIce,
    ]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const mesh of this.far) {
      mesh?.geometry.dispose();
      mesh?.dispose();
    }
    for (const c of this.casters) c?.dispose();
    for (const c of this.bergCasters) c.dispose();
    this.archCasters.dispose();
    this.seracCasters.dispose();
    for (const c of this.shipCasters) c.dispose();
    this.falls.dispose();
    this.contact.dispose();
    this.prop.dispose();
    this.ice.dispose();
    this.flat.dispose();
  }
}
