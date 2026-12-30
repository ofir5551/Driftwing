import * as THREE from 'three';
import { Config } from '../../core/Config';
import { clamp, smoothstep } from '../../core/math';
import { Particles } from '../../fx/Particles';
import type { Song, World } from '../../levels/World';
import type { Air, FlightInput, FlightState } from '../../player/FlightModel';
import { ChunkManager } from '../ChunkManager';
import type { DayCycle } from '../DayCycle';
import type { DestinationSource } from '../Destinations';
import type { DiscoveryDef } from '../Discoveries';
import { avoid, glance } from '../orbit/collide';
import type { HeightField } from '../Terrain';
import { Breach } from './breach';
import { buoy, Currents, Drift } from './currents';
import { DeepDecor } from './DeepDecor';
import { DeepLayout, type Pod } from './DeepLayout';
import type { DeepChunk } from './DeepScatter';
import { DeepPlanner } from './DeepWisps';
import { deepDestinations } from './destinations';
import { deepFinds } from './finds';
import { deepCover, deepGround } from './land';
import { growthMaterial } from './materials';
import { Sea, withSea } from './sea';
import { Streams } from './Streams';
import { Waters } from './Waters';

const STEP = 1 / 60;
/** m: the bird's own size against walls (its helmet's, near enough), and the lens'. */
const BIRD = 1.6;
const LENS = 1.6;
/** m under the bird a lantern's foot is taken to be, over water too deep to stand it in. */
const LANTERN_FOOT = 16;
/** m the eye keeps clear of the sea's surface: at it, half the view is a line. */
const SKIN = 0.7;

const lensNormal = { x: 0, y: 1, z: 0 };
const vel = new THREE.Vector3();
const BUBBLE = new THREE.Color();
const SPRAY = new THREE.Color('#f2fbff');

/**
 * Whalesong Deep as a World: a flight under the sea in a diving helmet. The land, its gardens
 * and wrecks come from `DeepLayout`; `Sea` holds the light at every depth and `Waters` the
 * water itself. The bird swims rather than flies (`air`: long strokes and glides, up and down as
 * freely as along, borne up a little), currents carry it off (`Drift`), jellyfish toss it up like
 * updrafts, and a climb through the surface is a leap over it (`Breach`), with nothing ever stopping it.
 */
export class DeepWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: DeepLayout;
  readonly planner: DeepPlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  readonly skimColor = new THREE.Color('#d8cfae');
  readonly air: Readonly<Air> = Config.deep.air;
  readonly sea = new Sea();
  readonly song: Song = { loud: 0, phrase: 0 };
  /** The water hushes the wind's rush, less so in a current's. */
  hush = 0.55;
  /** A current has just caught the bird (shown by Gameplay). */
  sling = 0;
  readonly currents: Currents;
  private readonly drift = new Drift();
  private readonly streams: Streams;
  private readonly chunks: ChunkManager<DeepChunk>;
  private readonly decor: DeepDecor;
  private readonly waters: Waters;
  private readonly breach = new Breach();
  private readonly bubbles = new Particles(700, true);
  private readonly spray = new Particles(700, false);
  private readonly items: DeepChunk[] = [];
  private readonly at = new THREE.Vector3();
  private readonly was = new THREE.Vector3();
  private readonly dir = new THREE.Vector3(0, 0, 1);
  private readonly pods: Pod[] = [];
  private speed = 0;
  private time = 0;
  private halfHeight = 400;
  private puff = 0;
  private singIn = 5;
  /** Bubbles owed for a stroke of the wings, or the sea closing over the bird. */
  private burst = 0;
  private lastOut = false;
  /** Where the bird was a step ago. */
  private px = 0;
  private py = 0;
  private pz = 0;

  constructor(seed: number) {
    const L = (this.layout = new DeepLayout(seed));
    this.currents = new Currents(L);
    this.streams = new Streams(this.currents);
    this.discoveries = deepFinds(L);
    this.destinations = deepDestinations(L);
    this.planner = new DeepPlanner(L, this.currents);
    this.field = {
      height: (x, z) => L.height(x, z),
      forest: () => 0,
      tint: () => 0,
    };
    const decor = (this.decor = new DeepDecor(L));
    // The chunks in the scene, for the animals that rove over them.
    const items = this.items;
    this.chunks = new ChunkManager<DeepChunk>(this.field, {
      decor: {
        group: decor.group,
        scatter: (ox, oz, size) => decor.scatter(ox, oz, size),
        rebuild: (list, px, pz) => {
          items.length = 0;
          for (const c of list) items.push(c);
          decor.rebuild(list, px, pz);
        },
        dispose: () => decor.dispose(),
      },
      color: deepGround(L),
      material: growthMaterial(true),
      cover: deepCover(L),
      // The far ground stands in the water's veil: a coarse lattice is all that can be seen of it.
      res: () => [Config.world.chunkRes, Math.min(Config.world.farRes, Config.deep.farRes)],
      refresh: () => 60,
    });
    this.waters = new Waters(seed);
    this.at.set(L.spawn.x, L.spawn.y, L.spawn.z);
    this.was.copy(this.at);
    this.bubbles.points.name = 'breath';
    this.spray.points.name = 'spray';
    this.bubbles.points.onBeforeRender = (r) => {
      this.halfHeight = r.domElement.height * 0.5;
    };
    this.group.add(this.streams.group);
    this.group.add(this.waters.group, this.chunks.group, this.bubbles.points, this.spray.points);
    // The ground cover's own material, too, belongs under the sea.
    this.chunks.group.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.MeshToonMaterial) withSea(m);
    });
  }

  flightGround(x: number, z: number): number {
    return this.layout.height(x, z);
  }

  /**
   * The floor, where it is near enough to matter. Asked from the sky (where to stand a
   * lantern), a little under the bird over deep water, so its orb hangs level with the flight.
   */
  surfaceBelow(x: number, y: number, z: number): number {
    const h = this.layout.height(x, z);
    if (y !== Infinity) return h;
    return Math.max(h, Math.min(this.at.y, Config.deep.surface - 20) - LANTERN_FOOT);
  }

  wispFloor(x: number, z: number): number {
    return this.layout.height(x, z);
  }

  prime(px: number, pz: number): void {
    this.chunks.prime(px, pz);
  }

  update(px: number, pz: number): void {
    this.chunks.update(px, pz);
  }

  bird(x: number, y: number, z: number, yaw: number, speed: number): void {
    this.was.copy(this.at);
    this.at.set(x, y, z);
    this.speed = speed;
    vel.subVectors(this.at, this.was);
    const moved = vel.length();
    // The way it looks: its path, or its heading while it stands still (paused, a new flight).
    if (moved > 0.02 && moved < 8) this.dir.copy(vel).divideScalar(moved);
    else this.dir.set(Math.sin(yaw), 0, Math.cos(yaw));
  }

  frame(dt: number, time: number, day: DayCycle): void {
    this.time = time;
    this.layout.time = time;
    this.sea.frame(dt, time, day, this.at, this.dir);
    this.waters.frame(dt, time, day, this.sea, this.at, this.dir);
    this.decor.frame(time, day, this.sea.gloom, this.at.x, this.at.z, this.items);
    this.streams.frame(this.at.x, this.at.z, this.drift.hold);
    this.hush = 0.55 - 0.4 * this.drift.hold;
    this.breathe(dt);
    this.sing(dt);
    this.bubbles.update(dt, this.halfHeight);
    this.spray.update(dt, this.halfHeight);
  }

  /** Bubbles from the helmet's valve, a breath at a time, and more with every stroke. */
  private breathe(dt: number): void {
    const D = Config.deep;
    if (dt <= 0) return;
    const under = this.at.y < D.surface - 0.5;
    BUBBLE.copy(this.sea.color).lerp(SPRAY, 0.3).multiplyScalar(0.75);
    // In and out: a breath every few seconds.
    const out = Math.max(0, Math.sin(this.time * 1.5)) ** 2;
    this.puff += D.bubbles * 2 * out * dt;
    let n = under ? Math.floor(this.puff) + this.burst : 0;
    this.puff %= 1;
    this.burst = 0;
    for (; n > 0; n--) {
      const s = (Math.random() - 0.5) * 0.5;
      this.bubbles.emit(
        this.at.x + s,
        this.at.y + 0.3 + Math.random() * 0.3,
        this.at.z + (Math.random() - 0.5) * 0.5,
        this.dir.x * this.speed * 0.42 + (Math.random() - 0.5) * 1.6,
        this.dir.y * this.speed * 0.42 + 1 + Math.random() * 1.6,
        this.dir.z * this.speed * 0.42 + (Math.random() - 0.5) * 1.6,
        1.3 + Math.random() * 1.1,
        0.14 + 0.24 * Math.random() ** 2,
        BUBBLE,
        -3.4,
        1.1,
      );
    }
  }

  /** The nearest pod's song: a phrase, a rest, and now and then an answer. */
  private sing(dt: number): void {
    const D = Config.deep;
    this.singIn -= dt;
    if (this.singIn > 0) return;
    let near = Infinity;
    for (const p of this.layout.podsNear(this.at.x, this.at.z, D.songNear, this.pods))
      near = Math.min(
        near,
        Math.abs(Math.hypot(this.at.x - p.x, this.at.z - p.z) - p.r) +
          Math.abs(this.at.y - p.y) * 0.5,
      );
    this.singIn = D.songEvery * (0.6 + 0.8 * Math.random());
    // Far off, still faintly there: the deep is never quite silent.
    this.song.loud = 0.16 + 0.84 * smoothstep(D.songNear, 30, near);
    this.song.phrase = Math.random();
  }

  assist(s: FlightState, input: FlightInput): void {
    // A bird put down elsewhere (a new flight) is out of any stream.
    const far = Math.abs(s.x - this.px) + Math.abs(s.y - this.py) + Math.abs(s.z - this.pz) > 30;
    if (far) this.drift.reset();
    this.px = s.x;
    this.py = s.y;
    this.pz = s.z;
    if (this.drift.step(s, input, this.currents, STEP)) {
      this.sling = 0.3;
      this.burst += 14;
    }
    if (!this.drift.stream) buoy(s, input, STEP);
    avoid(s, input, this.layout);
    this.breach.step(s, input, Config.deep.surface, STEP);
  }

  collide(s: FlightState): number {
    const D = Config.deep;
    if (s.flapped) this.burst += 9;
    const out = s.y > D.surface;
    if (out !== this.lastOut) {
      this.lastOut = out;
      this.splash(s, out);
    }
    // A jellyfish's bell is a springboard: the same launch an updraft gives.
    if (s.sinceUpdraft > Config.thermals.cooldown) {
      const b = this.layout.bellAt(s.x, s.y, s.z);
      if (b) {
        s.sinceUpdraft = 0;
        s.updrafted = true;
        this.decor.spring(b);
        this.burst += 16;
      }
    }
    return glance(s, this.layout, BIRD);
  }

  /** Through the surface, either way: water thrown up over it, a cloud of bubbles under it. */
  private splash(s: FlightState, out: boolean): void {
    const y = Config.deep.surface;
    const vy = Math.abs(Math.sin(s.pitch) * s.speed + s.liftVy);
    const k = clamp(0.35 + vy / 20, 0.35, 1.1);
    this.waters.ripple(s.x, s.z, this.time, k);
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    const n = Math.round((out ? 46 : 70) * k);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const wide = out ? 1 + Math.random() * 3 : 2 + Math.random() * 6;
      const carry = s.speed * (out ? 0.5 + Math.random() * 0.4 : 0.22 * Math.random());
      this.spray.emit(
        s.x + Math.cos(a) * 1.1,
        y + 0.3,
        s.z + Math.sin(a) * 1.1,
        Math.cos(a) * wide + fx * carry,
        3 + Math.random() * (out ? vy * 0.8 + 3 : 9) * k,
        Math.sin(a) * wide + fz * carry,
        0.8 + Math.random() * 0.8,
        0.3 + Math.random() * 0.55,
        SPRAY,
        12,
        0.35,
      );
    }
    if (out) return;
    BUBBLE.set('#bfeaf2');
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 1.6;
      const v = s.speed * (0.25 + 0.55 * Math.random());
      const cp = Math.cos(s.pitch);
      this.bubbles.emit(
        s.x + Math.cos(a) * r,
        y - 0.6 - Math.random() * 1.5,
        s.z + Math.sin(a) * r,
        fx * cp * v + Math.cos(a) * 2,
        Math.sin(s.pitch) * v - 2 * Math.random(),
        fz * cp * v + Math.sin(a) * 2,
        1.2 + Math.random() * 1.3,
        0.2 + Math.random() * 0.45,
        BUBBLE,
        -4.5,
        1.3,
      );
    }
  }

  pushPoint(p: { x: number; y: number; z: number }, margin: number): void {
    this.layout.push(p, Math.max(margin, LENS), lensNormal);
    // The eye is over the water or under it, never sliced by it.
    const y = p.y - Config.deep.surface;
    if (Math.abs(y) < SKIN) p.y = Config.deep.surface + (y >= 0 ? SKIN : -SKIN);
  }

  /** Warm water rises from the floor of the deep, well off the landmarks and the whales' ways. */
  thermalOk(x: number, z: number, r: number): boolean {
    const L = this.layout;
    const y = L.height(x, z);
    const id = `${Math.round(x)},${Math.round(z)}`;
    if (L.siteDist(x, y + 20, z, 60) < r + 20 || L.podPathDist(x, y + 130, z) < 60) return false;
    if (this.decor.vents.size > 200) this.decor.vents.clear();
    this.decor.vents.set(id, { x, y, z, r });
    return true;
  }

  get chunkCount(): number {
    return this.chunks.count;
  }

  get pending(): number {
    return this.chunks.pending;
  }

  dispose(): void {
    this.chunks.dispose();
    this.waters.dispose();
    this.streams.dispose();
    for (const p of [this.bubbles, this.spray]) {
      p.points.geometry.dispose();
      (p.points.material as THREE.Material).dispose();
    }
  }
}
