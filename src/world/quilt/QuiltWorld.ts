import * as THREE from 'three';
import { Config } from '../../core/Config';
import { angleDelta, expDecay, smoothstep } from '../../core/math';
import type { World } from '../../levels/World';
import type { FlightInput, FlightState } from '../../player/FlightModel';
import { ChunkManager } from '../ChunkManager';
import type { DayCycle } from '../DayCycle';
import type { DestinationSource } from '../Destinations';
import type { DiscoveryDef } from '../Discoveries';
import type { HeightField } from '../Terrain';
import { quiltDestinations } from './destinations';
import { quiltFinds } from './finds';
import { Flurry } from './Flurry';
import { QuiltDecor, REFILL } from './QuiltDecor';
import { QuiltLayout } from './QuiltLayout';
import type { ChunkScatter } from './QuiltScatter';
import { QuiltSky } from './QuiltSky';
import { QuiltWater } from './QuiltWater';
import { QuiltPlanner } from './QuiltWisps';
import { Spools } from './Spools';
import { softLight, updraftMaterial } from './updraft';
import { Winder } from './Winder';
import { bakeWool, clearWool, quiltMaterial, yearUniforms } from './wool';
import { yearOf } from './year';

const STEP = 1 / 60;

/**
 * The Patchwork Year as a World: a country under one great quilt, where the way the bird flies
 * is the time of year. Everything works its season out for itself from the bird's heading and
 * where it stands (`wool.ts`), so the World has little to do: it says which way the bird looks,
 * winds the spools (`Winder`) and passes on what is due to the sound.
 */
export class QuiltWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: QuiltLayout;
  readonly winder: Winder;
  readonly planner: QuiltPlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  /** A skim throws up fluff. */
  readonly skimColor = new THREE.Color('#fff6e6');
  readonly updraft = updraftMaterial();
  sling = 0;
  /** A spool burst into its tree just now (0..1, how near): the audio sounds it, and clears it. */
  bloom = 0;
  bloomKind = 0;
  /** The time of year the bird is in (0..1). */
  season = 0;
  /** A month of a winding went by (1..12): the audio sounds it, and clears it. */
  month = 0;
  private readonly chunks: ChunkManager<ChunkScatter>;
  private readonly decor: QuiltDecor;
  private readonly spools: Spools;
  private readonly water = new QuiltWater();
  private readonly sky = new QuiltSky();
  private readonly flurry = new Flurry();
  private readonly wool: THREE.DataTexture;
  private readonly light = new THREE.Color();
  private readonly at = { x: 0, y: 0, z: 0, yaw: 0 };
  /** The heading the year is drawn by: the bird's, a breath behind. */
  private look = 0;
  private yaw = 0;

  constructor(seed: number) {
    const L = (this.layout = new QuiltLayout(seed));
    this.wool = bakeWool(seed);
    this.winder = new Winder(L);
    this.field = {
      height: (x, z) => L.height(x, z),
      forest: (x, z) => L.grove(x, z),
      tint: () => 0,
    };
    this.planner = new QuiltPlanner(L, this.winder, () => this.winder.reset());
    this.discoveries = quiltFinds(
      () => this.winder.rewound,
      () => this.yaw,
    );
    this.destinations = quiltDestinations(L, this.winder);
    this.decor = new QuiltDecor(L);
    this.chunks = new ChunkManager<ChunkScatter>(this.field, {
      decor: this.decor,
      material: quiltMaterial(Config.quilt.patch),
      color: (_f, _x, _y, _z, _s, out) => out.setRGB(1, 1, 1),
      refresh: () => REFILL,
    });
    this.spools = new Spools(L, this.winder);
    this.group.add(
      this.chunks.group,
      this.spools.group,
      this.water.mesh,
      this.sky.mesh,
      this.flurry.mesh,
    );
  }

  flightGround(x: number, z: number): number {
    return this.winder.ground(x, z);
  }

  surfaceBelow(x: number, _y: number, z: number): number {
    return this.layout.surface(x, z);
  }

  wispFloor(x: number, z: number): number {
    return this.winder.ground(x, z);
  }

  prime(px: number, pz: number): void {
    this.chunks.prime(px, pz);
    this.spools.update(px, pz, true);
    this.water.update(px, pz);
  }

  update(px: number, pz: number): void {
    this.chunks.update(px, pz);
    this.spools.update(px, pz);
    this.water.update(px, pz);
  }

  bird(x: number, y: number, z: number, yaw: number): void {
    const A = this.at;
    // A jump (the title, a new flight) is no turn: the year doesn't race round to it.
    if ((x - A.x) ** 2 + (z - A.z) ** 2 > 80 * 80 || Math.abs(angleDelta(A.yaw, yaw)) > 1)
      this.look = yaw;
    A.x = x;
    A.y = y;
    A.z = z;
    A.yaw = yaw;
  }

  /** One step of the winding: near a bare spool the thread has a say in the steering. */
  assist(s: FlightState, input: FlightInput): void {
    this.yaw = s.yaw;
    this.winder.step(s, input, STEP);
    if (this.winder.month) this.month = this.winder.month;
    const f = this.winder.burst;
    if (!f) return;
    this.bloom = 1;
    this.sling = 1;
    this.bloomKind = Math.floor(this.season * 6) % 6;
  }

  get gaze(): number {
    return this.winder.gaze * Config.quilt.gaze;
  }

  /** Nothing here is solid. */
  collide(): number {
    return 0;
  }

  pushPoint(): void {}

  /** Thermals rise off the open fields, clear of spools and villages. */
  thermalOk(x: number, z: number, r: number): boolean {
    const L = this.layout;
    return L.height(x, z) > 3 && L.spoolDist(x, z) > 110 + r && !L.villageNear(x, z, 80 + r);
  }

  frame(dt: number, time: number, day: DayCycle): void {
    const K = Config.quilt;
    const A = this.at;
    const u = yearUniforms;
    this.look += angleDelta(this.look, A.yaw) * expDecay(K.yearEase, dt);
    this.season = yearOf(this.look);
    u.uYear.value = this.season;
    u.uYearEye.value.set(A.x, A.z);
    u.uYearLook.value.set(Math.sin(this.look), Math.cos(this.look));
    u.uYearSpread.value = K.spread;
    u.uYearNear.value.set(K.spreadNear, K.spreadFar);
    u.uWoolTime.value = time;
    u.uFuzz.value = K.fuzz;
    u.uPuff.value = K.puff;
    u.uStitch.value = K.stitch;
    this.sky.frame(day);
    const dark = smoothstep(0.25, 0.9, day.palette.stars);
    softLight(this.light, day);
    (this.updraft.uniforms.uLight.value as THREE.Color).copy(this.light);
    this.decor.frame(day);
    this.spools.frame(time, A.x, A.y, A.z, A.yaw, dark);
    this.flurry.frame(dt, this.light);
  }

  get chunkCount(): number {
    return this.chunks.count;
  }

  get pending(): number {
    return this.chunks.pending;
  }

  dispose(): void {
    this.chunks.dispose();
    this.spools.dispose();
    this.water.dispose();
    this.sky.dispose();
    this.flurry.dispose();
    this.updraft.dispose();
    this.wool.dispose();
    clearWool();
  }
}
