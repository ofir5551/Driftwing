import * as THREE from 'three';
import { Config } from '../../core/Config';
import { angleDelta, clamp, smoothstep } from '../../core/math';
import type { Turn, Weather, World } from '../../levels/World';
import type { Air, FlightInput, FlightState } from '../../player/FlightModel';
import type { DayCycle } from '../DayCycle';
import type { DestinationSource } from '../Destinations';
import type { DiscoveryDef } from '../Discoveries';
import type { HeightField } from '../Terrain';
import { rollAll, setRoll, unroll } from './bend';
import { hollowDestinations } from './destinations';
import { hollowFinds } from './finds';
import { HollowDecor, REFILL } from './HollowDecor';
import { HollowLayout } from './HollowLayout';
import { HollowSky } from './HollowSky';
import { HollowPlanner } from './HollowWisps';
import { Land } from './Land';
import { Middle } from './Middle';
import { bakePaint, clearPaint, hollowFar, paintUniforms, SHOWERS } from './paint';
import { Pearls } from './Pearls';
import { riverUniforms } from './River';
import { AROUND, bend, LightAir, RADIUS, Roll } from './roll';

const STEP = 1 / 60;
const PINK = new THREE.Color('#ffd9e6');

/**
 * Hollow Sky as a World: a living valley rolled up into a tube, so that there is land overhead.
 * All the reckoning goes on over flat ground (`roll.ts`); only the drawing rolls it (`bend.ts`).
 * The bird weighs less the higher it climbs, and through the middle the world turns over.
 */
export class HollowWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: HollowLayout;
  readonly roll = new Roll();
  readonly pearls: Pearls;
  readonly planner: HollowPlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  readonly skimColor = PINK;
  /** What is soft here sheds petals. */
  readonly haze = { near: 300, far: 1300 };
  /** (Or it would cross the middle and stand on its head on the other side.) */
  readonly beamTop = RADIUS;
  readonly shine = new THREE.Vector3(0, 0, 1);
  /** Only its rain is used: the hiss of it on the bird. */
  readonly weather: Weather = {
    flash: 0,
    gloom: 0,
    rain: 0,
    wind: 0,
    thunder: 0,
    thunderNear: 0,
  };
  sling = 0;
  /** A pearl burst just now: the audio sounds it, and clears it. */
  bloom = 0;
  bloomKind = 0;
  /** The bird in the middle is free of every ground: the air goes quiet (0..1). */
  hush = 0;
  /** Times round the valley, in one go, along the ground (signed). */
  lap = 0;
  private readonly lightness = new LightAir();
  private readonly land: Land;
  private readonly decor: HollowDecor;
  private readonly middle: Middle;
  private readonly sky = new HollowSky();
  private readonly noise: THREE.DataTexture;
  private readonly at = { x: 0, y: 0, z: 0, yaw: 0 };
  /** Where the scenery was last refilled. */
  private readonly filled = { x: NaN, y: 0, z: 0, pieces: -1 };
  private readonly light = new THREE.Color();
  private birdZ = NaN;
  private lapX = NaN;
  private lapZ = 0;

  constructor(seed: number) {
    const L = (this.layout = new HollowLayout(seed));
    this.noise = bakePaint(seed);
    this.pearls = new Pearls(L, this.roll);
    this.field = {
      height: (x, z) => L.height(x, z),
      forest: (x, z) => L.wood(x, z),
      tint: () => 0,
    };
    this.planner = new HollowPlanner(
      L,
      this.pearls,
      () => this.fresh(),
      () => this.lightness.light,
    );
    this.discoveries = hollowFinds(L, {
      lap: () => this.lap,
      threaded: () => this.pearls.threaded,
    });
    this.destinations = hollowDestinations(L);
    this.land = new Land(L);
    this.decor = new HollowDecor(L);
    this.middle = new Middle(L, this.pearls);
    this.group.add(this.land.group, this.decor.group, this.middle.group, this.sky.mesh);
    // (The blobs of shade under things are the game's own, and so are their materials.)
    rollAll(this.decor.group);
    this.roll.place(L.spawn);
  }

  /** A new flight: the land as it was before any rain. */
  private fresh(): void {
    this.pearls.reset();
    this.roll.overs = 0;
    this.lapX = NaN;
    this.lap = 0;
  }

  get air(): Air {
    return this.lightness.air;
  }

  get turn(): Turn {
    return this.roll.turn;
  }

  wrap(o: THREE.Object3D): void {
    rollAll(o);
  }

  drawnAt(p: { x: number; y: number; z: number }): void {
    bend(p, this.roll.axis, this.at, p);
  }

  flightGround(x: number, z: number): number {
    return this.layout.flightGround(x, z);
  }

  surfaceBelow(x: number, _y: number, z: number): number {
    return this.layout.height(x, z);
  }

  wispFloor(x: number, z: number): number {
    return this.layout.flightGround(x, z);
  }

  prime(px: number, pz: number): void {
    const A = this.at;
    A.x = px;
    A.z = pz;
    this.land.update(pz, A.yaw, Infinity);
    this.decor.prepare(pz, 400);
    this.fill();
  }

  private fill(): void {
    const A = this.at;
    const F = this.filled;
    F.x = A.x;
    F.y = A.y;
    F.z = A.z;
    F.pieces = this.decor.pending;
    this.decor.fill(A.x, A.y, A.z);
  }

  update(px: number, pz: number): void {
    const K = Config.hollow;
    const A = this.at;
    const F = this.filled;
    this.land.update(pz, A.yaw, K.buildMs);
    const was = this.decor.pending;
    this.decor.prepare(pz, this.land.pending ? 0 : 1);
    const moved = (px - F.x) ** 2 + (A.y - F.y) ** 2 + (pz - F.z) ** 2 > REFILL * REFILL;
    if (!(moved || (was > 0 && this.decor.pending === 0))) return;
    A.x = px;
    A.z = pz;
    this.fill();
  }

  bird(x: number, y: number, z: number, yaw: number): void {
    const A = this.at;
    // Put down somewhere else (the title, a screenshot): nothing of the old place holds.
    if (!(Math.abs(z - this.birdZ) < 60)) this.roll.place({ x, y, z });
    this.birdZ = z;
    A.x = x;
    A.y = y;
    A.z = z;
    A.yaw = yaw;
    if (!this.roll.core) this.roll.axis = x;
    this.land.look(x, y, z, yaw);
  }

  assist(s: FlightState, input: FlightInput): void {
    const K = Config.hollow;
    this.lightness.step(s.y);
    const k = this.lightness.light;
    this.roll.goal = this.planner.goalX;
    if (k < 0.3 || !this.roll.core) return;
    // In the middle every way but along is across: it turns the bird gently to one end.
    const end = Math.cos(s.yaw) >= 0 ? 0 : Math.PI;
    const off = angleDelta(s.yaw, end);
    const want = clamp(-off * 1.4, -1, 1);
    const free = smoothstep(0.35, 0.9, Math.abs(off)) * K.align;
    input.steerX = clamp(input.steerX + want * free, -1, 1);
  }

  /** Nothing here is solid; but this is where the world may turn over. */
  collide(s: FlightState): number {
    this.roll.step(s);
    if (this.roll.turn.due) {
      this.planner.turned(this.roll.turn);
      this.lapX = NaN;
    }
    this.pearls.step(s.x, s.y, s.z, s.yaw, STEP);
    if (this.pearls.burst !== null) {
      this.bloom = 1;
      this.bloomKind = Math.abs(this.pearls.burst) % 6;
      this.sling = 0.6;
    }
    this.round(s);
    return 0;
  }

  /** How far round the valley the bird has come, going one way near the ground. */
  private round(s: FlightState): void {
    if (this.roll.core || Number.isNaN(this.lapX) || Math.abs(s.z - this.lapZ) > 260) {
      this.lapX = this.roll.core ? NaN : s.x;
      this.lapZ = s.z;
      this.lap = 0;
      return;
    }
    this.lap = (s.x - this.lapX) / AROUND;
  }

  pushPoint(): void {}

  /** No columns of warm air: here one rises of oneself. */
  thermalOk(): boolean {
    return false;
  }

  frame(_dt: number, time: number, day: DayCycle): void {
    const K = Config.hollow;
    const A = this.at;
    const pal = day.palette;
    const far = hollowFar();
    const axis = this.roll.axis;
    setRoll(axis, far * 1.02);
    // The light falls from the axis all round alike, and a little from the end the sun hangs at:
    // on the flat that is one direction everywhere, whatever the hour.
    const e = 0.62 + 0.5 * clamp(day.sunDir.y, 0, 1);
    day.sunDir.set(0.16, Math.sin(e), Math.cos(e)).normalize();
    const dark = smoothstep(0.3, 0.95, pal.stars);
    const P = paintUniforms;
    P.uTime.value = time;
    P.uDark.value = dark;
    P.uLamps.value = K.lamps;
    P.uHaze.value.copy(pal.skyHorizon);
    P.uBack.value.copy(pal.fog);
    P.uGlow.value.copy(pal.sun).multiplyScalar(0.9 - 0.45 * dark);
    this.shine.set(axis - A.x, RADIUS - A.y, far).normalize();
    P.uSunAt.value.copy(this.shine);
    riverUniforms.uWater.value.copy(pal.water);
    P.uAxis.value = axis;
    this.haze.near = far * K.hazeNear;
    this.haze.far = far * 0.96;
    this.showers(A.z);
    this.weather.rain = this.pearls.rainAt(A.y, A.z);
    this.hush = this.lightness.light * 0.5;
    this.light.copy(pal.sun).multiplyScalar(pal.sunIntensity * 0.2);
    this.light.r += pal.hemiSky.r * pal.hemiIntensity * 0.2;
    this.light.g += pal.hemiSky.g * pal.hemiIntensity * 0.2;
    this.light.b += pal.hemiSky.b * pal.hemiIntensity * 0.2;
    // (Not bent, so not brought inside the far plane either: they come up small before it.)
    const clear = Math.min(far, Config.render.drawDistance * 1.25);
    this.middle.frame(axis, A.z, clear, this.light);
  }

  /** The nearest showers, for the land to flower by. */
  private showers(z: number): void {
    const out = paintUniforms.uShowers.value;
    const S = this.pearls.showers;
    for (let i = 0; i < SHOWERS; i++) out[i].set(0, -1000);
    if (S.length > SHOWERS) S.sort((a, b) => Math.abs(b.z - z) - Math.abs(a.z - z));
    for (let i = 0; i < Math.min(S.length, SHOWERS); i++) {
      const s = S[S.length - 1 - i];
      out[i].set(this.pearls.middle(s), this.pearls.reach(s));
    }
  }

  get chunkCount(): number {
    return this.land.count;
  }

  get pending(): number {
    return this.land.pending + this.decor.pending;
  }

  dispose(): void {
    unroll();
    clearPaint();
    this.land.dispose();
    this.decor.dispose();
    this.middle.dispose();
    this.sky.dispose();
    this.noise.dispose();
  }
}
