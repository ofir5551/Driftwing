import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { nearestInReach, type ChunkDecor } from '../ChunkManager';
import { ContactShadows } from '../ContactShadows';
import type { DayCycle } from '../DayCycle';
import { lighthouseGeometry } from '../fjord/geometry';
import { propMaterial } from '../highlands/materials';
import { boatGeometry, flockBirdGeometry, sheepGeometry, wallGeometry } from '../highlands/shapes';
import { commitInstances } from '../instances';
import { ShadowCasters } from '../ShadowCasters';
import { PIER_OUT, PIER_W, PIER_Y, STACK_SHAPES, type CoastLayout } from './CoastLayout';
import {
  BIRD_STRIDE,
  CoastScatter,
  GLOW_STRIDE,
  KINDS,
  P,
  PROP_STRIDE,
  type CoastChunk,
} from './CoastScatter';
import { rockMaterial } from './materials';
import {
  chapelGeometry,
  cottageGeometry,
  fishingBoatGeometry,
  flagGeometry,
  glassGeometry,
  gorseGeometry,
  keepGeometry,
  pierGeometry,
  seaRockGeometry,
  stackGeometry,
  turfHouseGeometry,
} from './shapes';
import { Surf } from './Surf';
import { Crashes } from './Crashes';
import type { Stack } from './CoastLayout';

/** How far each prop kind is drawn: 0 always, 1 within propDistance, 2 within smallPropDistance. */
const RANGE = [2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 0, 0, 2];
/** Per kind: instance capacity. */
const CAP = [9000, 3000, 9000, 4000, 400, 300, 40, 40, 120, 200, 16, 2, 600];
/** Per kind: casts a sun shadow (high) through near-only proxies. */
const CASTS = [0, 0, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0];
/** Per kind: contact-shadow radius at scale 1 (0 = none). */
const BLOB = [0, 0.8, 1.3, 0, 4.2, 4.2, 5.5, 0, 0, 0, 3.4, 5, 0];
/** m within which a stack is drawn with its smooth, many-sided shape. */
const STACK_NEAR = 360;

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'YXZ');
const p = new THREE.Vector3();
const sc = new THREE.Vector3();
const col = new THREE.Color();
const DAY_PANE = new THREE.Color('#2f3742');
// HDR (> 1) so bloom halos the windows and lamps after dark.
const NIGHT_PANE = new THREE.Color(4.2, 2.7, 1.2);
const WHITE_BIRD = new THREE.Color(3.6, 3.6, 3.5);

/**
 * The Storm Coast's scenery as global instanced meshes refilled from the live chunks: the
 * stacks (three silhouettes, smooth near and coarse far), the villages' houses, chapels, piers
 * and boats, fishing boats offshore, lighthouses with their keepers' cottages, walls, sheep and
 * gorse up on the land, fallen rocks in the surf, gannets wheeling round the stacks, and the
 * surf itself. Windows and lamps glow after dark.
 */
export class CoastDecor implements ChunkDecor<CoastChunk> {
  readonly group = new THREE.Group();
  readonly surf = new Surf();
  readonly crashes: Crashes;
  private time = 0;
  private readonly material = propMaterial();
  private readonly rock = rockMaterial();
  private readonly paneMaterial = new THREE.MeshBasicMaterial({ color: DAY_PANE.clone() });
  private readonly scatterer: CoastScatter;
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly casters: (ShadowCasters | null)[] = [];
  private readonly counts = new Array<number>(KINDS).fill(0);
  private readonly stacks: THREE.InstancedMesh[] = [];
  private readonly farStacks: THREE.InstancedMesh[] = [];
  private readonly stackCasters: ShadowCasters[] = [];
  private readonly birds: THREE.InstancedMesh;
  private readonly panes: THREE.InstancedMesh;
  private readonly contact = new ContactShadows(3000);
  private readonly range2 = [Infinity, 0, 0];
  private px = 0;
  private pz = 0;

  constructor(private readonly layout: CoastLayout) {
    this.scatterer = new CoastScatter(layout);
    const near: Stack[] = [];
    this.crashes = new Crashes((x, z, out) => {
      // On a stack's waterline: its own normal (round its ellipse), height and lean.
      for (const st of layout.stacksNear(x, z, 12, near)) {
        const R = layout.stackR(st, 0);
        const a = R * st.sq;
        const cy = Math.cos(st.yaw);
        const sy = Math.sin(st.yaw);
        const dx = x - st.x;
        const dz = z - st.z;
        const u = dx * cy - dz * sy;
        const v = dx * sy + dz * cy;
        const e = Math.hypot(u / a, v / R);
        if (e < 0.7 || e > 1.4) continue;
        const gu = u / (a * a);
        const gv = v / (R * R);
        const g = Math.hypot(gu, gv) || 1;
        out.nx = (gu * cy + gv * sy) / g;
        out.nz = (-gu * sy + gv * cy) / g;
        out.cliff = st.top;
        const up = Math.min(st.top * 0.4, 40);
        out.lean = Math.min(Math.max(0, (R - layout.stackR(st, up)) / up), 1.2);
        return;
      }
      layout.coast(x, z);
      const g = Math.hypot(layout.cgx, layout.cgz) || 1;
      out.nx = -layout.cgx / g;
      out.nz = -layout.cgz / g;
      out.cliff = layout.cliffH(x, z);
      out.lean = Math.min(this.scatterer.lean(x, z, out.nx, out.nz, out.cliff), 1.2);
    });
    const geos: THREE.BufferGeometry[] = [
      wallGeometry(),
      sheepGeometry(),
      gorseGeometry(),
      seaRockGeometry(5),
      cottageGeometry(),
      turfHouseGeometry(),
      chapelGeometry(),
      pierGeometry(PIER_OUT, PIER_W, PIER_Y),
      boatGeometry(),
      fishingBoatGeometry('#2f5d8a'),
      lighthouseGeometry(19, 3.2),
      keepGeometry(),
      flagGeometry(),
    ];
    const names = [
      'wall',
      'sheep',
      'gorse',
      'sea-rock',
      'cottage',
      'turf-house',
      'chapel',
      'pier',
      'rowboat',
      'fishing-boat',
      'lighthouse',
      'tower',
      'flagstones',
    ];
    for (let k = 0; k < KINDS; k++) {
      this.meshes.push(this.make(geos[k], CAP[k], names[k], this.material));
      const caster = CASTS[k] ? new ShadowCasters(geos[k], this.material, CAP[k]) : null;
      this.casters.push(caster);
      if (caster) this.group.add(caster.mesh);
    }
    for (let s = 0; s < STACK_SHAPES.length; s++) {
      const near = stackGeometry(s, 0.3 + s * 0.21, 11);
      this.stacks.push(this.make(near, 60, `stack-${s}`, this.rock));
      this.farStacks.push(
        this.make(stackGeometry(s, 0.3 + s * 0.21, 7), 200, `stack-far-${s}`, this.rock),
      );
      const caster = new ShadowCasters(near, this.rock, 60);
      this.stackCasters.push(caster);
      this.group.add(caster.mesh);
    }
    this.birds = this.make(flockBirdGeometry(), 3000, 'gannets', this.material);
    this.panes = this.make(glassGeometry(), 1500, 'glow', this.paneMaterial);
    this.group.add(this.contact.mesh, this.surf.mesh, this.crashes.group);
  }

  private make(
    geo: THREE.BufferGeometry,
    cap: number,
    name: string,
    mat: THREE.Material,
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.name = name;
    this.group.add(mesh);
    return mesh;
  }

  scatter(ox: number, oz: number, size: number): CoastChunk {
    return this.scatterer.chunk(ox, oz, size);
  }

  private readonly bare = (c: CoastChunk): boolean => !c.small;

  prepare(items: CoastChunk[], px: number, pz: number, budget: number): boolean {
    const R = Config.render;
    if (R.smallPropDistance <= 0) return false;
    const size = Config.world.chunkSize;
    for (;;) {
      const c = nearestInReach(items, px, pz, R.smallPropDistance + size, this.bare);
      if (!c) return false;
      if (budget-- <= 0) return true;
      this.scatterer.props(c, size);
    }
  }

  rebuild(items: CoastChunk[], px: number, pz: number): void {
    const R = Config.render;
    const size = Config.world.chunkSize;
    const reach = R.smallPropDistance + size;
    for (const c of items)
      if (!c.small && R.smallPropDistance > 0) {
        const dx = Math.max(0, Math.abs(c.ox + size / 2 - px) - size / 2);
        const dz = Math.max(0, Math.abs(c.oz + size / 2 - pz) - size / 2);
        if (dx * dx + dz * dz < reach * reach) this.scatterer.props(c, size);
      }
    this.px = px;
    this.pz = pz;
    this.range2[1] = R.propDistance ** 2;
    this.range2[2] = R.smallPropDistance ** 2;
    this.counts.fill(0);
    for (const c of this.casters) c?.begin(px, pz, size);
    for (const c of this.stackCasters) c.begin(px, pz, size);
    this.contact.begin(px, pz);
    const sn = [0, 0, 0];
    const sf = [0, 0, 0];
    let nb = 0;
    let np = 0;
    const birdMax2 = R.smallPropDistance > 0 ? (R.smallPropDistance + 200) ** 2 : 0;
    for (const c of items) {
      this.place(c.props);
      if (c.small) this.place(c.small);
      for (const st of c.stacks) {
        const d2 = (st.x - px) ** 2 + (st.z - pz) ** 2;
        const near = d2 < STACK_NEAR * STACK_NEAR;
        const list = near ? this.stacks : this.farStacks;
        const counts = near ? sn : sf;
        const mesh = list[st.shape];
        if (counts[st.shape] >= mesh.instanceMatrix.count) continue;
        e.set(0, st.yaw, 0);
        q.setFromEuler(e);
        // Unit block: x across (squeezed to its width), z along its yaw.
        m.compose(p.set(st.x, st.y0, st.z), q, sc.set(st.r * st.sq, st.top - st.y0, st.r));
        mesh.setMatrixAt(counts[st.shape], m);
        // Each a slightly different stone: greyer, warmer or darker.
        mesh.setColorAt(
          counts[st.shape],
          col.setRGB(0.92 + st.seed * 0.12, 0.92 + st.seed * 0.08, 0.95),
        );
        counts[st.shape]++;
        if (near) this.stackCasters[st.shape].add(st.x, st.z, m);
      }
      const B = c.birds;
      for (let k = 0; k < B.length && nb < 3000; k += BIRD_STRIDE) {
        if ((B[k] - px) ** 2 + (B[k + 2] - pz) ** 2 > birdMax2) continue;
        m.makeTranslation(B[k], B[k + 1], B[k + 2]);
        this.birds.setMatrixAt(nb, m);
        this.birds.setColorAt(nb, WHITE_BIRD);
        nb++;
      }
      const G = c.glows;
      for (let k = 0; k < G.length && np < 1500; k += GLOW_STRIDE) {
        if ((G[k] - px) ** 2 + (G[k + 2] - pz) ** 2 > this.range2[1]) continue;
        const s = G[k + 4];
        q.setFromAxisAngle(p.set(0, 1, 0), G[k + 3]);
        m.compose(p.set(G[k], G[k + 1], G[k + 2]), q, sc.set(s, s, 0.12));
        this.panes.setMatrixAt(np++, m);
      }
    }
    for (let k = 0; k < KINDS; k++) {
      commitInstances(this.meshes[k], this.counts[k]);
      this.casters[k]?.end();
    }
    for (let s = 0; s < STACK_SHAPES.length; s++) {
      commitInstances(this.stacks[s], sn[s]);
      commitInstances(this.farStacks[s], sf[s]);
      this.stackCasters[s].end();
    }
    commitInstances(this.birds, nb);
    commitInstances(this.panes, np);
    this.contact.end();
    this.surf.rebuild(items, px, pz);
    this.crashes.rebuild(items, px, pz, this.time);
  }

  private readonly ground = (x: number, z: number): number => this.layout.height(x, z);

  private place(list: readonly number[]): void {
    for (let k = 0; k < list.length; k += PROP_STRIDE) {
      const kind = list[k];
      const x = list[k + 1];
      const y = list[k + 2];
      const z = list[k + 3];
      const d2 = (x - this.px) ** 2 + (z - this.pz) ** 2;
      if (d2 > this.range2[RANGE[kind]]) continue;
      const mesh = this.meshes[kind];
      const idx = this.counts[kind];
      if (idx >= mesh.instanceMatrix.count) continue;
      e.set(0, list[k + 4], list[k + 9]);
      q.setFromEuler(e);
      m.compose(p.set(x, y, z), q, sc.set(list[k + 5], list[k + 6], list[k + 7]));
      mesh.setMatrixAt(idx, m);
      const t = list[k + 8];
      if (kind === P.Trawler) {
        // Hulls in the harbour's colours: blue, red, green, black.
        const h = Math.floor(t * 4);
        col.setRGB(h === 1 ? 2.4 : 1, h === 2 ? 1.25 : 1, h === 1 ? 0.45 : 1);
        if (h === 3) col.setRGB(0.55, 0.55, 0.55);
      } else col.setRGB(0.94 + t * 0.1, 0.94 + t * 0.08, 0.94 + (1 - t) * 0.08);
      mesh.setColorAt(idx, col);
      this.counts[kind] = idx + 1;
      this.casters[kind]?.add(x, z, m);
      if (BLOB[kind] > 0) this.contact.add(x, y, z, BLOB[kind] * list[k + 5], this.ground);
    }
  }

  /** Windows and lamps: dark by day, glowing warm as the light goes. */
  frame(day: DayCycle, time: number): void {
    const night = smoothstep(0.08, 0.6, day.palette.stars) * Config.coast.lights;
    this.paneMaterial.color.copy(DAY_PANE).lerp(NIGHT_PANE, night);
    this.surf.frame(time, day);
    this.crashes.light(
      this.surf.lit,
      this.surf.shade,
      day.palette.water,
      smoothstep(0.2, 0.85, day.palette.stars),
    );
    this.time = time;
  }

  dispose(): void {
    for (const mesh of [
      ...this.meshes,
      ...this.stacks,
      ...this.farStacks,
      this.birds,
      this.panes,
    ]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const c of this.casters) c?.dispose();
    for (const c of this.stackCasters) c.dispose();
    this.contact.dispose();
    this.material.dispose();
    this.rock.dispose();
    this.paneMaterial.dispose();
    this.surf.dispose();
    this.crashes.dispose();
  }
}
