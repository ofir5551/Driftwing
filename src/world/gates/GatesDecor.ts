import * as THREE from 'three';
import { Config } from '../../core/Config';
import type { ChunkDecor } from '../ChunkManager';
import { contactUniforms } from '../ContactShadows';
import { commitInstances } from '../instances';
import { SHADOW_LAYER } from '../ShadowCasters';
import { airUniforms, LIFT, WAYS } from './air';
import { Films } from './Films';
import type { Gate, GatesLayout } from './GatesLayout';
import { type ChunkScatter, scatterChunk, THING } from './GatesScatter';
import { ALL, propDepth, propMaterial, type PropOptions } from './paint';
import { FROST, GLOW, GREEN, REALMS, TIDE, worldsOf } from './realms';
import {
  broad,
  dolphin,
  floater,
  house,
  HUB,
  low,
  reindeer,
  ring,
  RING_R,
  sailboat,
  sails,
  sheep,
  slender,
  terrace,
  tower,
} from './shapes';
import { frameOf } from './frame';
import { Weavers } from './Weavers';

/** m the bird flies before the scenery is refilled round it. */
export const REFILL = 60;

const m = new THREE.Matrix4();
const m2 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const compose = (x: number, y: number, z: number, yaw: number, k: number): THREE.Matrix4 =>
  m.compose(p.set(x, y, z), q.setFromAxisAngle(UP, yaw), s.set(k, k, k));

/** Things picked out of each world's list so far (`Spots.look`). */
const picked = [0, 0, 0, 0];

type Four<T> = readonly [T, T, T, T];

interface Look {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  depth?: THREE.Material;
}

/**
 * One kind of spot, with what stands on it in each world (or nothing). The spots are the same in
 * every world, so one list of matrices serves all four shapes. Only the eye's own world is drawn
 * from it whole; of the others, just what shows through a ring, picked out anew every frame.
 */
class Spots {
  readonly meshes: THREE.Object3D[] = [];
  private readonly whole: (THREE.InstancedMesh | null)[] = [];
  private readonly seen: (THREE.InstancedMesh | null)[] = [];
  private n = 0;

  constructor(
    name: string,
    private readonly looks: Four<Look | null>,
    private readonly cap: number,
    /** Most of them seen through rings at once (0: a thing of the shadow pass only). */
    through: number,
    /** m round its middle such a thing takes up, and how high that middle is. */
    private readonly size: number,
    /** By its own height, not the land's. */
    private readonly fixed = false,
  ) {
    let shared: THREE.InstancedBufferAttribute | null = null;
    for (let r = 0; r < REALMS; r++) {
      const l = looks[r];
      if (!l) {
        this.whole.push(null);
        this.seen.push(null);
        continue;
      }
      const a: THREE.InstancedMesh = new THREE.InstancedMesh(l.geo, l.mat, shared ? 1 : cap);
      if (shared) a.instanceMatrix = shared;
      else shared = a.instanceMatrix;
      this.ready(a, `${name}-${r}`);
      this.whole.push(a);
      if (through > 0) {
        const b = new THREE.InstancedMesh(l.geo, l.mat, through);
        this.ready(b, `${name}-through-${r}`);
        b.visible = false;
        this.seen.push(b);
      } else {
        this.seen.push(null);
        a.layers.set(SHADOW_LAYER);
        a.castShadow = true;
        if (l.depth) a.customDepthMaterial = l.depth;
      }
    }
  }

  private ready(mesh: THREE.InstancedMesh, name: string): void {
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.name = name;
    this.meshes.push(mesh);
  }

  private get list(): THREE.InstancedMesh {
    return this.whole.find((x) => x !== null)!;
  }

  begin(): void {
    this.n = 0;
  }

  add(mat: THREE.Matrix4): void {
    if (this.n < this.cap) this.list.setMatrixAt(this.n++, mat);
  }

  end(): void {
    commitInstances(this.list, this.n);
    for (const w of this.whole) if (w) w.count = this.n;
  }

  /** The eye is in `here`: draw that world's whole. */
  stand(here: number): void {
    for (let r = 0; r < REALMS; r++) {
      const w = this.whole[r];
      if (w) w.visible = r === here;
    }
  }

  /**
   * Pick out what shows of the other worlds through the rings. `seen` says which of them might
   * show at all, as bits.
   */
  look(seen: number, rings: readonly Gate[], n: number, here: number, eye: THREE.Vector3): void {
    let want = 0;
    for (let r = 0; r < REALMS; r++) {
      const mesh = this.seen[r];
      if (!mesh) continue;
      mesh.visible = r !== here && (seen & (1 << r)) !== 0;
      if (mesh.visible) want |= 1 << r;
      picked[r] = 0;
    }
    if (want === 0) return;
    const A = this.list.instanceMatrix.array as Float32Array;
    const { size } = this;
    for (let i = 0; i < this.n; i++) {
      const o = i * 16;
      const y = A[o + 13];
      // (Between its heights in the four worlds, which are never far apart; the slack takes that.)
      const slack = size + (this.fixed ? 0 : 7);
      const mask =
        worldsOf(rings, n, here, eye.x, eye.y, eye.z, A[o + 12], y + size * 0.6, A[o + 14], slack) &
        want;
      if (mask === 0) continue;
      for (let r = 0; r < REALMS; r++) {
        if (!(mask & (1 << r))) continue;
        const to = this.seen[r]!.instanceMatrix;
        if (picked[r] >= to.count) continue;
        const B = to.array as Float32Array;
        const k = picked[r]++ * 16;
        for (let e = 0; e < 16; e++) B[k + e] = A[o + e];
      }
    }
    for (let r = 0; r < REALMS; r++) if (want & (1 << r)) commitInstances(this.seen[r]!, picked[r]);
  }

  dispose(): void {
    for (const l of this.looks) {
      l?.geo.dispose();
      l?.depth?.dispose();
    }
    for (const x of [...this.whole, ...this.seen]) x?.dispose();
  }
}

/** The shade at the foot of a thing, lying on the slope, in one world. */
function shadeMaterial(realm: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...airUniforms, ...contactUniforms },
    vertexShader: /* glsl */ `
varying vec2 vOn;
varying vec3 vAt;
${LIFT}
void main() {
  vOn = position.xz;
  vec3 root = instanceMatrix[3].xyz;
  // (The slope lies in the matrix: how much each side rises. The land's own stretch goes on top.)
  vAt = (instanceMatrix * vec4(position, 1.0)).xyz;
  vAt.y = landIn(${realm}, root.y) + (vAt.y - root.y) * steeperIn(${realm}, root.y) + 0.06;
  if (landIn(${realm}, root.y) < 0.4) vAt.y -= 50.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uShade;
uniform float uStrength;
uniform float uNearStrength;
uniform float uCast;
varying vec2 vOn;
varying vec3 vAt;
${WAYS}
void main() {
  float a = max(0.0, 1.0 - dot(vOn, vOn));
  float first;
  if (worldAt(vAt, first) != ${realm}) discard;
  float d = distance(vAt, cameraPosition);
  float k = mix(uStrength, uNearStrength, ${realm} == uHere ? uCast : 0.0);
  gl_FragColor = vec4(uShade, a * a * k * (1.0 - smoothstep(170.0, 250.0, d)));
}`,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
}

/**
 * Everything that stands in the four worlds, and the rings between them. Each spot has its tree,
 * house or herd in every world; which of them is drawn where is settled pixel by pixel by the
 * same sum as the land's.
 */
export class GatesDecor implements ChunkDecor<ChunkScatter> {
  readonly group = new THREE.Group();
  readonly films = new Films(40);
  readonly weavers = new Weavers();
  /** Rings within reach, nearest first. */
  readonly rings: Gate[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly all: Spots[] = [];
  private readonly broadNear: Spots;
  private readonly broadFar: Spots;
  private readonly slenderNear: Spots;
  private readonly slenderFar: Spots;
  private readonly low: Spots;
  private readonly houses: Spots;
  private readonly towers: Spots;
  private readonly sails: Spots;
  private readonly herd: Spots;
  private readonly boats: Spots;
  private readonly dolphins: Spots;
  private readonly floaters: Spots;
  private readonly shade: Spots;
  private readonly broadCast: Spots;
  private readonly slenderCast: Spots;
  private readonly houseCast: Spots;
  private readonly towerCast: Spots;
  private readonly ring: THREE.InstancedMesh;
  private readonly terrace: THREE.InstancedMesh;

  constructor(private readonly L: GatesLayout) {
    const made = new Map<string, THREE.MeshLambertMaterial>();
    const mat = (o: PropOptions, two = false): THREE.MeshLambertMaterial => {
      const k = JSON.stringify(o) + two;
      let x = made.get(k);
      if (!x) {
        x = propMaterial(o, two);
        made.set(k, x);
        this.materials.push(x);
      }
      return x;
    };
    /** How each world's trees are: bending in the wind, or some of the spots left bare. */
    const TREES: Four<PropOptions> = [
      { realm: GREEN, sway: 0.0022 },
      { realm: TIDE, sway: 0.005 },
      { realm: GLOW, sway: 0.0012, share: 0.6 },
      { realm: FROST },
    ];
    const LOW: Four<PropOptions> = [
      { realm: GREEN, sway: 0.03 },
      { realm: TIDE },
      { realm: GLOW },
      { realm: FROST, share: 0.45 },
    ];
    const PLAIN: Four<PropOptions> = [
      { realm: GREEN },
      { realm: TIDE, stilts: true },
      { realm: GLOW },
      { realm: FROST },
    ];
    const SAIL: PropOptions = { realm: GREEN, spin: 0.9 };
    const look = (
      geos: readonly (() => THREE.BufferGeometry)[],
      opts: Four<PropOptions>,
      two: Four<boolean>,
      depth = false,
    ): Four<Look | null> =>
      [0, 1, 2, 3].map((r) => ({
        geo: geos[r](),
        mat: mat(opts[r], two[r]),
        depth: depth ? propDepth(opts[r]) : undefined,
      })) as unknown as Four<Look | null>;
    const only = (r: number, l: Look): Four<Look | null> =>
      [0, 1, 2, 3].map((k) => (k === r ? l : null)) as unknown as Four<Look | null>;
    const near = (f: readonly ((n: boolean) => THREE.BufferGeometry)[], n: boolean) =>
      f.map((g) => () => g(n));
    const T: Four<boolean> = [false, true, false, false];
    const F: Four<boolean> = [false, false, false, false];
    const add = (x: Spots): Spots => {
      this.all.push(x);
      return x;
    };
    this.broadNear = add(new Spots('gates-broad', look(near(broad, true), TREES, T), 700, 260, 9));
    this.broadFar = add(
      new Spots('gates-broad-far', look(near(broad, false), TREES, T), 3600, 900, 9),
    );
    this.slenderNear = add(
      new Spots('gates-slender', look(near(slender, true), TREES, T), 460, 200, 9),
    );
    this.slenderFar = add(
      new Spots('gates-slender-far', look(near(slender, false), TREES, T), 2200, 600, 9),
    );
    this.low = add(new Spots('gates-low', look(low, LOW, T), 900, 300, 2.5));
    this.houses = add(new Spots('gates-house', look(house, PLAIN, F), 260, 90, 8));
    this.towers = add(new Spots('gates-tower', look(tower, PLAIN, F), 24, 24, 15));
    this.sails = add(
      new Spots('gates-sails', only(GREEN, { geo: sails(), mat: mat(SAIL, true) }), 24, 24, 11),
    );
    this.herd = add(
      new Spots(
        'gates-herd',
        [{ geo: sheep(), mat: mat(PLAIN[0]) }, null, null, { geo: reindeer(), mat: mat(PLAIN[3]) }],
        420,
        160,
        2.5,
      ),
    );
    this.boats = add(
      new Spots(
        'gates-boat',
        only(TIDE, { geo: sailboat(), mat: mat({ realm: TIDE, fixed: true, rock: true }, true) }),
        200,
        120,
        9,
        true,
      ),
    );
    this.dolphins = add(
      new Spots(
        'gates-dolphin',
        only(TIDE, { geo: dolphin(), mat: mat({ realm: TIDE, fixed: true, leap: true }, true) }),
        240,
        120,
        12,
        true,
      ),
    );
    this.floaters = add(
      new Spots(
        'gates-floater',
        only(GLOW, { geo: floater(), mat: mat({ realm: GLOW, rise: true }, true) }),
        200,
        130,
        50,
      ),
    );
    const disc = new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2);
    const shades = [0, 1, 2, 3].map(shadeMaterial);
    this.materials.push(...shades);
    this.shade = add(
      new Spots(
        'gates-shade',
        shades.map((x) => ({ geo: disc, mat: x })) as unknown as Four<Look>,
        900,
        360,
        4,
      ),
    );
    this.broadCast = add(
      new Spots('gates-broad-cast', look(near(broad, false), TREES, T, true), 1500, 0, 9),
    );
    this.slenderCast = add(
      new Spots('gates-slender-cast', look(near(slender, false), TREES, T, true), 900, 0, 9),
    );
    this.houseCast = add(new Spots('gates-house-cast', look(house, PLAIN, F, true), 200, 0, 8));
    this.towerCast = add(new Spots('gates-tower-cast', look(tower, PLAIN, F, true), 16, 0, 15));

    const stone = mat({ realm: ALL });
    this.ring = new THREE.InstancedMesh(ring(), stone, 40);
    this.terrace = new THREE.InstancedMesh(terrace(), stone, 40);
    this.ring.name = 'gates-ring';
    this.terrace.name = 'gates-terrace';
    for (const x of [this.ring, this.terrace]) {
      x.frustumCulled = false;
      x.castShadow = true;
      x.customDepthMaterial = propDepth({ realm: ALL });
    }
    this.group.add(
      ...this.all.flatMap((x) => x.meshes),
      this.ring,
      this.terrace,
      this.films.mesh,
      this.weavers.mesh,
    );
  }

  scatter(ox: number, oz: number, size: number): ChunkScatter {
    return scatterChunk(this.L, ox, oz, size);
  }

  rebuild(items: ChunkScatter[], x: number, z: number): void {
    const R = Config.render;
    const K = Config.gates;
    const reach = K.reach * R.drawDistance;
    const near2 = (K.detail * (R.treeDetail / 280)) ** 2;
    const cast = R.shadows > 0 ? Config.light.shadowRange * Config.light.shadowFadeEnd + REFILL : 0;
    // Gone by `reach` less a refill's flight, so nothing appears at the edge of the fill.
    airUniforms.uRise.value.set((reach - REFILL) * 0.84, reach - REFILL);
    for (const k of this.all) k.begin();
    const S = Config.world.chunkSize;
    const small = R.smallPropDistance;
    for (const sc of items) {
      const d = Math.hypot(sc.ox + S / 2 - x, sc.oz + S / 2 - z);
      if (d > reach + S * 0.75) continue;
      for (const [t, near, far, caster, foot] of [
        [sc.broad, this.broadNear, this.broadFar, this.broadCast, 4.2],
        [sc.slender, this.slenderNear, this.slenderFar, this.slenderCast, 2.5],
      ] as const)
        for (let o = 0; o < t.length; o += THING) {
          const d2 = (t[o] - x) ** 2 + (t[o + 2] - z) ** 2;
          if (d2 > reach * reach) continue;
          compose(t[o], t[o + 1], t[o + 2], t[o + 3], t[o + 4]);
          (d2 < near2 ? near : far).add(m);
          if (d2 < cast * cast) caster.add(m);
          if (d2 < 250 * 250) this.shadeAt(t, o, foot * t[o + 4]);
        }
      this.put(this.low, sc.low, x, z, small * 0.85);
      this.put(this.herd, sc.herd, x, z, small + 90, 1.5);
      this.put(this.floaters, sc.floaters, x, z, small + 200);
      this.put(this.boats, sc.boats, x, z, reach);
      this.put(this.dolphins, sc.dolphins, x, z, small + 200);
    }
    this.fillVillages(x, z, reach, cast);
    for (const k of this.all) k.end();
    this.fillRings(x, z);
  }

  private shadeAt(t: readonly number[], o: number, r: number): void {
    if (Config.render.contactShadows <= 0) return;
    const gx = t[o + 5] * r;
    const gz = t[o + 6] * r;
    // prettier-ignore
    m2.set(
      r,  0, 0,  t[o],
      gx, 1, gz, t[o + 1],
      0,  0, r,  t[o + 2],
      0,  0, 0,  1,
    );
    this.shade.add(m2);
  }

  private put(k: Spots, t: number[], x: number, z: number, r: number, foot = 0): void {
    for (let o = 0; o < t.length; o += THING) {
      const d2 = (t[o] - x) ** 2 + (t[o + 2] - z) ** 2;
      if (d2 > r * r) continue;
      k.add(compose(t[o], t[o + 1], t[o + 2], t[o + 3], t[o + 4]));
      if (foot > 0 && d2 < 250 * 250) this.shadeAt(t, o, foot * t[o + 4]);
    }
  }

  private readonly spot = [0, 0, 0, 0, 0, 0, 0];

  private fillVillages(x: number, z: number, reach: number, cast: number): void {
    const C = Config.gates.villageCell;
    const n = Math.ceil(reach / C);
    const ci = Math.round(x / C);
    const cj = Math.round(z / C);
    for (let j = cj - n; j <= cj + n; j++)
      for (let i = ci - n; i <= ci + n; i++) {
        const v = this.L.village(i, j);
        if (!v) continue;
        const d = Math.hypot(v.x - x, v.z - z);
        if (d > reach + 70) continue;
        for (const h of v.houses) {
          compose(h.x, h.h, h.z, h.yaw, h.s);
          this.houses.add(m);
          if (d < cast) this.houseCast.add(m);
          this.spot[0] = h.x;
          this.spot[1] = h.h + 0.5;
          this.spot[2] = h.z;
          this.shadeAt(this.spot, 0, 6.6 * h.s);
        }
        if (v.tower) {
          const w = v.tower;
          compose(w.x, w.h, w.z, w.yaw, w.s);
          this.towers.add(m);
          if (d < cast) this.towerCast.add(m);
          m.multiply(m2.makeTranslation(0, HUB.y, HUB.z));
          this.sails.add(m);
        }
      }
  }

  private fillRings(x: number, z: number): void {
    const show = Config.gates.show * Config.render.drawDistance;
    const L = this.rings;
    L.length = 0;
    this.L.gatesNear(x, z, show + REFILL, L);
    L.sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - (b.x - x) ** 2 - (b.z - z) ** 2);
    let n = 0;
    let t = 0;
    for (const g of L) {
      if (n >= 40) break;
      frameOf(g, m);
      m.scale(s.setScalar(g.r / RING_R));
      this.ring.setMatrixAt(n++, m);
      if (g.flat || g.r > 60) continue;
      this.terrace.setMatrixAt(t++, compose(g.x, g.foot, g.z, g.yaw, 1));
    }
    commitInstances(this.ring, n);
    commitInstances(this.terrace, t);
    this.films.fill(L, frameOf);
    this.films.show.value = show;
    this.weavers.fill(L);
  }

  /** What shows in each world: all of the eye's own, and of the rest what the rings frame. */
  look(rings: readonly Gate[], n: number, here: number, seen: number, eye: THREE.Vector3): void {
    for (const k of this.all) {
      k.stand(here);
      k.look(seen, rings, n, here, eye);
    }
  }

  dispose(): void {
    for (const k of this.all) k.dispose();
    for (const x of [this.ring, this.terrace]) {
      x.geometry.dispose();
      x.customDepthMaterial?.dispose();
      x.dispose();
    }
    this.films.dispose();
    this.weavers.dispose();
    for (const x of this.materials) x.dispose();
  }
}
