import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { ChunkDecor } from '../ChunkManager';
import { ContactShadows } from '../ContactShadows';
import type { DayCycle } from '../DayCycle';
import { commitInstances, markUsed } from '../instances';
import {
  spireShape,
  WHALE,
  type DeepLayout,
  type Jelly,
  type Pod,
  type Site,
  type SiteKind,
  type WhalePose,
} from './DeepLayout';
import {
  CORAL,
  KELP_STRIDE,
  PLANT_STRIDE,
  ROVER_STRIDE,
  scatterDeep,
  SCHOOL_STRIDE,
  type DeepChunk,
} from './DeepScatter';
import {
  bubbleMaterial,
  fishMaterial,
  glowMaterial,
  lampsLit,
  jellyMaterial,
  rockMaterial,
  siteMaterial,
  solidMaterial,
  swayMaterial,
  swimMaterial,
} from './materials';
import { seaUniforms } from './sea';
import {
  archShape,
  bonesShape,
  boulderGeometry,
  brainGeometry,
  fanGeometry,
  fishGeometry,
  houseShape,
  jellyGeometry,
  kelpGeometry,
  lanternCoral,
  mantaGeometry,
  spireGeometry,
  spongeGeometry,
  staghornGeometry,
  tableGeometry,
  templeShape,
  turtleGeometry,
  ventShape,
  whaleGeometry,
  wreckShape,
  type Shape,
} from './shapes';

const FISH_MAX = 3600;
const JELLY_MAX = 90;
const WHALE_MAX = 12;
const ROVER_MAX = 24;
const BUBBLE_MAX = 2000;
const KELP_NEAR = 170;
/** The scale over which each kind is one of the big ones, in the order of CORAL. */
const LARGE = [1.15, 1.1, 1.8, 1.25, 1.1, 1.6, 1.5];
/** Contact shadow under each kind at scale 1 (m; 0: none), in the order of CORAL. */
const BLOB = [1.9, 2.9, 1.5, 0, 1.4, 1.6, 0];
/** A warm vent's foot: where a column of bubbles rises (Thermals' grid; see DeepWorld). */
export interface Vent {
  x: number;
  y: number;
  z: number;
  r: number;
}

/** Coral in the light, and the last two for the lanternfish of the deep. */
const HUES = [
  '#ff7f97',
  '#ffa05e',
  '#ffd35c',
  '#b98cf0',
  '#5fd8c4',
  '#f0628c',
  '#84b2ff',
  '#fff0cc',
  '#63f0ff',
  '#a9ff9e',
].map((h) => new THREE.Color(h));

const m4 = new THREE.Matrix4();
const at = new THREE.Vector3();
const sc = new THREE.Vector3();
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'YXZ');
const Y = new THREE.Vector3(0, 1, 0);
const tint = new THREE.Color();
const pose: WhalePose = { x: 0, y: 0, z: 0, yaw: 0, half: 0 };

/** The parts of one kind of thing, drawn from one list of placements. */
class Kind {
  readonly meshes: THREE.InstancedMesh[] = [];
  n = 0;

  constructor(
    name: string,
    s: Shape,
    solid: THREE.Material,
    readonly max: number,
    glow: THREE.Material | null,
    group: THREE.Group,
    shadow = false,
  ) {
    const add = (g: THREE.BufferGeometry, m: THREE.Material, part: string): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(g, m, max);
      mesh.count = 0;
      mesh.frustumCulled = false; // its instances span the view
      mesh.name = `${name}${part}`;
      group.add(mesh);
      this.meshes.push(mesh);
      return mesh;
    };
    add(s.solid, solid, '').castShadow = shadow;
    if (s.glow && glow) add(s.glow, glow, '-glow');
  }

  put(m: THREE.Matrix4, color?: THREE.Color): void {
    if (this.n >= this.max) return;
    for (const mesh of this.meshes) {
      mesh.setMatrixAt(this.n, m);
      if (color) mesh.setColorAt(this.n, color);
    }
    this.n++;
  }

  commit(): void {
    for (const mesh of this.meshes) commitInstances(mesh, this.n);
  }
}

/** An instanced geometry whose placements live in its own attributes (the shader does the rest). */
function flock(
  shape: THREE.BufferGeometry,
  attrs: Record<string, number>,
  max: number,
): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.index = shape.index;
  for (const [k, a] of Object.entries(shape.attributes)) g.setAttribute(k, a);
  for (const [k, size] of Object.entries(attrs))
    g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(max * size), size));
  g.instanceCount = 0;
  return g;
}

const attr = (g: THREE.BufferGeometry, name: string): THREE.InstancedBufferAttribute =>
  g.getAttribute(name) as THREE.InstancedBufferAttribute;

/** Every few of `n` things, by the low-discrepancy sequence: for picking a share of a school. */
const golden = (i: number, k: number): number => (i * 0.6180339887 + k * 0.7548776662) % 1;

/**
 * Everything on the floor and in the water of Whalesong Deep, drawn: the landmarks, coral
 * gardens, kelp, and the life (fish, jellyfish, whales, rays, turtles). Refilled as the chunks
 * change; the life moves by the clock in its shaders, only the few large animals per frame.
 */
export class DeepDecor implements ChunkDecor<DeepChunk> {
  readonly group = new THREE.Group();
  /** Warm vents in reach (kept by the World as Thermals asks where its columns may stand). */
  readonly vents = new Map<string, Vent>();
  /** Where scenery starts to shrink with distance, and where it is gone (shared, live). */
  private readonly far = new THREE.Vector2(600, 700);
  private readonly mid = new THREE.Vector2(280, 330);
  private readonly small = new THREE.Vector2(150, 200);
  private readonly tall = new THREE.Vector2(400, 460);
  private readonly materials: THREE.Material[] = [];
  private readonly glow: THREE.MeshBasicMaterial;
  private readonly lamps: THREE.MeshBasicMaterial[];
  private readonly sites: Record<SiteKind, Kind[]>;
  private readonly vent: Kind;
  /** The gardens: each kind twice, the big ones seen from farther off than the small. */
  private readonly plants: Kind[];
  private readonly smalls: Kind[];
  private readonly contact = new ContactShadows(1600);
  private readonly ground = (x: number, z: number): number => this.L.height(x, z);
  private readonly kelpNear: Kind;
  private readonly kelpFar: Kind;
  private readonly fish: THREE.Mesh;
  private readonly jelly: THREE.Mesh;
  private readonly bubbles: THREE.Mesh;
  private readonly whales: THREE.InstancedMesh;
  private readonly rovers: THREE.InstancedMesh[];
  private readonly nearSites: Site[] = [];
  private readonly nearJellies: Jelly[] = [];
  private readonly nearPods: Pod[] = [];
  private readonly rounds: number[] = [];

  constructor(private readonly L: DeepLayout) {
    const g = this.group;
    const seed = L.seed;
    const keep = <T extends THREE.Material>(m: T): T => {
      this.materials.push(m);
      return m;
    };
    const rock = keep(rockMaterial(this.far));
    const washed = (color: string, k: number) => keep(siteMaterial(this.far, color, k));
    const old = washed('#a8dce0', 0.5);
    const grown = (range: THREE.Vector2) => ({
      garden: keep(solidMaterial(range)),
      stone: keep(rockMaterial(range)),
      sway: keep(swayMaterial(range, 0.34)),
      lamps: keep(glowMaterial(range)),
    });
    const big = grown(this.mid);
    const little = grown(this.small);
    const weed = keep(swayMaterial(this.tall, 9));
    this.glow = keep(glowMaterial(this.far));
    this.lamps = [big.lamps, little.lamps];
    const site = (name: string, s: Shape, m: THREE.Material, max = 12): Kind =>
      new Kind(name, s, m, max, this.glow, g, true);
    this.sites = {
      arch: [site('arch', archShape(seed), rock)],
      spire: [0, 1].map((k) => site('spire', spireGeometry(seed, k as 0 | 1), rock)),
      wreck: [site('wreck', wreckShape(seed), old)],
      house: [site('house', houseShape(), washed('#ffdca8', 0.8))],
      temple: [site('temple', templeShape(seed), washed('#7fe8e0', 0.34))],
      bones: [site('bones', bonesShape(), washed('#d8d0ff', 0.36))],
    };
    this.vent = site('vent', ventShape(seed), old, 16);
    const plain = (s: THREE.BufferGeometry): Shape => ({ solid: s, glow: null });
    const plant = (m: ReturnType<typeof grown>, lite: boolean): Kind[] => {
      const shapes: Record<(typeof CORAL)[number], [Shape, THREE.Material, number]> = {
        staghorn: [plain(staghornGeometry(seed, lite)), m.garden, 500],
        table: [plain(tableGeometry(lite)), m.garden, 400],
        brain: [plain(brainGeometry(lite)), m.garden, 400],
        fan: [plain(fanGeometry(seed, lite)), m.sway, 500],
        sponge: [plain(spongeGeometry(seed, lite)), m.garden, 400],
        boulder: [plain(boulderGeometry(seed)), m.stone, 400],
        lantern: [lanternCoral(seed, lite), m.garden, 500],
      };
      return CORAL.map((k) => new Kind(k, ...shapes[k], m.lamps, g));
    };
    this.plants = plant(big, false);
    this.smalls = plant(little, true);
    g.add(this.contact.mesh);
    this.kelpNear = new Kind('kelp', plain(kelpGeometry(34)), weed, 1100, null, g);
    this.kelpFar = new Kind('kelp-far', plain(kelpGeometry(15)), weed, 2600, null, g);

    const own = (geo: THREE.BufferGeometry, m: THREE.Material, name: string): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, keep(m));
      mesh.frustumCulled = false;
      mesh.name = name;
      g.add(mesh);
      return mesh;
    };
    this.fish = own(
      flock(fishGeometry(), { aHome: 4, aFish: 4, aHue: 4, aRound: 3 }, FISH_MAX),
      fishMaterial(),
      'fish',
    );
    this.jelly = own(
      flock(jellyGeometry(), { aJelly: 4, aOwn: 1 }, JELLY_MAX),
      jellyMaterial(),
      'jellyfish',
    );
    this.jelly.renderOrder = 2;
    this.bubbles = own(
      flock(new THREE.PlaneGeometry(2, 2), { aStream: 4, aBub: 4 }, BUBBLE_MAX),
      bubbleMaterial(),
      'bubbles',
    );
    this.bubbles.renderOrder = 5;
    const swimmer = (
      geo: THREE.BufferGeometry,
      kind: 'whale' | 'manta' | 'turtle',
      max: number,
      beat: number,
    ): THREE.InstancedMesh => {
      const own = new Float32Array(max * 2);
      for (let i = 0; i < max; i++) own.set([i * 2.4, beat * (0.9 + 0.2 * golden(i, 1))], i * 2);
      geo.setAttribute('aSwim', new THREE.InstancedBufferAttribute(own, 2));
      const mesh = new THREE.InstancedMesh(geo, keep(swimMaterial(kind)), max);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = kind === 'whale';
      mesh.name = kind;
      g.add(mesh);
      return mesh;
    };
    this.whales = swimmer(whaleGeometry(), 'whale', WHALE_MAX, 0.95);
    this.rovers = [
      swimmer(mantaGeometry(), 'manta', ROVER_MAX, 1.7),
      swimmer(turtleGeometry(), 'turtle', ROVER_MAX, 1.9),
    ];
  }

  scatter(ox: number, oz: number, size: number): DeepChunk {
    return scatterDeep(this.L, ox, oz, size);
  }

  private reach(): void {
    const R = Config.render.drawDistance * Config.deep.reach;
    this.far.set(R * 0.86, R);
    const prop = Math.min(R, 170 + Config.render.propDistance * 0.3);
    this.mid.set(prop * 0.8, prop);
    this.small.set(prop * 0.38, prop * 0.5);
    this.tall.set(prop * 1.15, prop * 1.4);
  }

  rebuild(chunks: DeepChunk[], px: number, pz: number): void {
    this.reach();
    const slack = Config.world.chunkSize * 0.5;
    this.fillSites(px, pz, this.far.y + slack);
    this.fillPlants(chunks, px, pz, this.mid.y + slack);
    this.fillFish(chunks, px, pz, this.tall.y + slack);
    this.fillJellies(px, pz, this.tall.y + slack);
    this.fillBubbles(chunks, px, pz, this.mid.y + slack);
  }

  private fillSites(px: number, pz: number, R: number): void {
    const all = [...Object.values(this.sites).flat(), this.vent];
    for (const k of all) k.n = 0;
    for (const s of this.L.sitesNear(px, pz, R, this.nearSites)) {
      q.setFromAxisAngle(Y, s.yaw);
      m4.compose(at.set(s.x, s.y, s.z), q, sc.set(1, s.kind === 'spire' ? s.h : 1, 1));
      this.sites[s.kind][s.kind === 'spire' ? spireShape(s.n) : 0].put(m4);
    }
    for (const v of this.vents.values()) {
      if (Math.hypot(v.x - px, v.z - pz) > R) continue;
      q.setFromAxisAngle(Y, v.x);
      this.vent.put(m4.compose(at.set(v.x, v.y, v.z), q, sc.setScalar(1)));
    }
    for (const k of all) k.commit();
  }

  private fillPlants(chunks: DeepChunk[], px: number, pz: number, R: number): void {
    for (const k of this.plants) k.n = 0;
    for (const k of this.smalls) k.n = 0;
    this.contact.begin(px, pz);
    const near = this.small.y + Config.world.chunkSize * 0.5;
    this.kelpNear.n = this.kelpFar.n = 0;
    const T = this.tall.y + Config.world.chunkSize * 0.5;
    for (const c of chunks) {
      const P = c.plants;
      for (let i = 0; i < P.length; i += PLANT_STRIDE) {
        const d = Math.hypot(P[i + 1] - px, P[i + 3] - pz);
        const k = P[i + 4];
        const kind = P[i];
        const large = k > LARGE[kind];
        if (d > (large ? R : near)) continue;
        q.setFromAxisAngle(Y, P[i + 5]);
        m4.compose(at.set(P[i + 1], P[i + 2], P[i + 3]), q, sc.setScalar(k));
        tint.copy(HUES[P[i + 6]]).multiplyScalar(P[i + 7]);
        // Boulders wear their own paint; a lamp's stem and light share its colour.
        if (kind === 5) tint.setScalar(P[i + 7]);
        (large ? this.plants : this.smalls)[kind].put(m4, tint);
        if (BLOB[kind] > 0)
          this.contact.add(P[i + 1], P[i + 2], P[i + 3], BLOB[kind] * k, this.ground);
      }
      const K = c.kelp;
      for (let i = 0; i < K.length; i += KELP_STRIDE) {
        const d = Math.hypot(K[i] - px, K[i + 2] - pz);
        if (d > T) continue;
        q.setFromAxisAngle(Y, K[i + 4]);
        m4.compose(at.set(K[i], K[i + 1], K[i + 2]), q, sc.set(1.25, K[i + 3], 1.25));
        tint.setScalar(K[i + 5]);
        const close = d < KELP_NEAR && this.kelpNear.n < this.kelpNear.max;
        (close ? this.kelpNear : this.kelpFar).put(m4, tint);
      }
    }
    for (const k of this.plants) k.commit();
    for (const k of this.smalls) k.commit();
    this.contact.end();
    this.kelpNear.commit();
    this.kelpFar.commit();
  }

  private fillFish(chunks: DeepChunk[], px: number, pz: number, R: number): void {
    const g = this.fish.geometry as THREE.InstancedBufferGeometry;
    const [home, fish, hue, round] = ['aHome', 'aFish', 'aHue', 'aRound'].map((k) => attr(g, k));
    const share = 0.45 + 0.55 * Math.min(1, Config.render.coverDensity);
    let n = 0;
    for (const c of chunks) {
      const S = c.schools;
      for (let i = 0; i < S.length; i += SCHOOL_STRIDE) {
        if (Math.hypot(S[i] - px, S[i + 2] - pz) > R) continue;
        const count = Math.round(S[i + 4] * share);
        const ball = S[i + 8];
        const col = HUES[S[i + 5]];
        const r = S[i + 3];
        for (let k = 0; k < count && n < FISH_MAX; k++, n++) {
          const u = golden(k, 1);
          const v = golden(k, 2);
          const w = golden(k, 3);
          home.setXYZW(n, S[i], S[i + 1], S[i + 2], r);
          // A ball whirls round whole; a school strings out along a stretch of its round.
          if (ball) {
            const up = (v * 2 - 1) * r * 0.8;
            const wide = Math.sqrt(Math.max(0, 1 - (v * 2 - 1) ** 2));
            fish.setXYZW(n, u * 6.283, (wide * (0.55 + 0.6 * w) - 1) * r, up, w);
          } else fish.setXYZW(n, u * (15 / r + 0.3), (v - 0.5) * 12, (w - 0.5) * 8, golden(k, 5));
          hue.setXYZW(n, col.r, col.g, col.b, S[i + 5] >= 8 ? 1 : 0);
          round.setXYZ(n, S[i + 6], S[i + 7], ball);
        }
      }
    }
    g.instanceCount = n;
    for (const a of [home, fish, hue, round]) markUsed(a, n);
  }

  private fillJellies(px: number, pz: number, R: number): void {
    const g = this.jelly.geometry as THREE.InstancedBufferGeometry;
    const J = attr(g, 'aJelly');
    const O = attr(g, 'aOwn');
    // Far ones first, so the near ones are laid over them.
    const list = this.L.jelliesNear(px, pz, R, this.nearJellies).sort(
      (a, b) => Math.hypot(b.x - px, b.z - pz) - Math.hypot(a.x - px, a.z - pz),
    );
    let n = 0;
    for (let i = Math.max(0, list.length - JELLY_MAX); i < list.length; i++, n++) {
      const b = list[i];
      J.setXYZW(n, b.x, b.y, b.z, b.r);
      O.setX(n, b.n);
    }
    g.instanceCount = n;
    markUsed(J, n);
    markUsed(O, n);
  }

  private fillBubbles(chunks: DeepChunk[], px: number, pz: number, R: number): void {
    const g = this.bubbles.geometry as THREE.InstancedBufferGeometry;
    const S = attr(g, 'aStream');
    const B = attr(g, 'aBub');
    let n = 0;
    const top = Config.deep.surface;
    const stream = (
      x: number,
      y: number,
      z: number,
      count: number,
      wide: number,
      size: number,
    ): void => {
      if (Math.hypot(x - px, z - pz) > R) return;
      const high = Math.min(150, top - y);
      for (let k = 0; k < count && n < BUBBLE_MAX; k++, n++) {
        const a = golden(k, 1) * 6.283;
        const r = Math.sqrt(golden(k, 2)) * wide;
        S.setXYZW(n, x, y, z, high);
        B.setXYZW(n, Math.sin(a) * r, Math.cos(a) * r, golden(k, 4), size * (0.4 + golden(k, 3)));
      }
    };
    for (const v of this.vents.values()) stream(v.x, v.y, v.z, 230, v.r * 0.8, 0.42);
    for (const s of this.nearSites) {
      if (s.kind === 'house') stream(s.x, s.y + 30, s.z, 60, 1.2, 0.26);
      if (s.kind === 'wreck') stream(s.x + 3, s.y + 6, s.z, 34, 1, 0.22);
    }
    for (const c of chunks) {
      // A slow leak of bubbles from under a coral, in every third chunk or so.
      const P = c.plants;
      if (P.length && Math.abs(Math.round((c.ox + c.oz * 3) / Config.world.chunkSize)) % 3 === 0)
        stream(P[1] + 2, P[2], P[3] + 1, 26, 0.5, 0.2);
    }
    g.instanceCount = n;
    markUsed(S, n);
    markUsed(B, n);
  }

  /** Per frame: lamps by the light, whales and rovers along their rounds. */
  frame(
    time: number,
    day: DayCycle,
    gloom: number,
    px: number,
    pz: number,
    near: readonly DeepChunk[],
  ): void {
    const night = smoothstep(0.2, 0.7, day.palette.stars);
    // (Never quite out: lit walls keep the reds that the water over them has taken.)
    lampsLit.value = Math.max(0.3, night, smoothstep(0.35, 0.85, gloom));
    // Portholes glow in the deep by day too.
    this.glow.color.setScalar(0.95 + Config.deep.windows * lampsLit.value);
    for (const m of this.lamps)
      m.color.setScalar(
        0.45 + Config.deep.glow * 0.85 * Math.max(night, smoothstep(0.3, 0.85, gloom)),
      );

    let n = 0;
    for (const p of this.L.podsNear(px, pz, this.far.y, this.nearPods))
      for (let k = 0; k < p.count && n < WHALE_MAX; k++, n++) {
        const w = this.L.whale(p, k, pose, time);
        e.set(-0.04 * Math.sin(time * 0.21 + k), w.yaw, -0.1 * p.turn);
        m4.compose(at.set(w.x, w.y, w.z), q.setFromEuler(e), sc.setScalar(w.half / WHALE.half));
        this.whales.setMatrixAt(n, m4);
      }
    commitInstances(this.whales, n);

    this.rounds[0] = this.rounds[1] = 0;
    for (const c of near) {
      const V = c.rovers;
      for (let i = 0; i < V.length; i += ROVER_STRIDE) {
        const kind = V[i];
        const k = this.rounds[kind];
        if (k >= ROVER_MAX || Math.hypot(V[i + 1] - px, V[i + 3] - pz) > this.mid.y) continue;
        const r = V[i + 4];
        const turn = V[i + 5];
        const a = V[i + 6] + (turn * time * (kind === 0 ? 6.5 : 2.6)) / r;
        const y = V[i + 2] + 2.5 * Math.sin(time * 0.24 + V[i + 6]);
        e.set(-0.08 * Math.cos(time * 0.24 + V[i + 6]), a + (turn * Math.PI) / 2, -0.28 * turn);
        at.set(V[i + 1] + Math.sin(a) * r, y, V[i + 3] + Math.cos(a) * r);
        m4.compose(at, q.setFromEuler(e), sc.setScalar(kind === 0 ? 1.5 : 1.2));
        this.rovers[kind].setMatrixAt(k, m4);
        this.rounds[kind]++;
      }
    }
    for (let k = 0; k < 2; k++) commitInstances(this.rovers[k], this.rounds[k]);
  }

  /** A bird has sprung off this bell: it dents, and flares. */
  spring(b: Jelly): void {
    const u = (this.jelly.material as THREE.ShaderMaterial).uniforms.uHit.value as THREE.Vector4;
    u.set(b.x, b.y, b.z, seaUniforms.uSeaTime.value);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    this.contact.dispose();
    for (const m of this.materials) m.dispose();
  }
}
