import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { World } from '../../levels/World';
import type { Air, FlightInput, FlightState } from '../../player/FlightModel';
import { avoid, glance } from './collide';
import type { DayCycle } from '../DayCycle';
import type { DestinationSource } from '../Destinations';
import type { DiscoveryDef } from '../Discoveries';
import { Dust } from '../glacier/Dust';
import type { HeightField } from '../Terrain';
import { Airglow } from './Airglow';
import { orbitDestinations } from './destinations';
import { orbitFinds } from './finds';
import { Orbiter } from './gravity';
import { OrbitDecor } from './OrbitDecor';
import { OrbitLayout } from './OrbitLayout';
import { OrbitPlanner } from './OrbitWisps';
import { Planet } from './Planet';

const STEP = 1 / 60;
/** m: the bird's own size against walls, and the lens'. */
const BIRD = 1.6;
const LENS = 1.4;
/** m under the bird a lantern's foot is taken to be, there being no ground (its orb hangs 11 up). */
const LANTERN_FOOT = 14;

/**
 * Quiet Orbit as a World. There is no terrain, water or sky of the shared kind: the Earth and
 * space are painted by `Planet`, the ground is the glowing top of the air (`Airglow`, soft: the
 * bird can dip into it), and everything else hangs free (`OrbitDecor`). The air is thin (`air`:
 * fast, coasting, steep), the small moons catch the bird into orbit (`gravity`), and nothing stops the bird.
 */
export class OrbitWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: OrbitLayout;
  readonly planner: OrbitPlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  readonly skimColor = new THREE.Color('#bfe6ff');
  readonly softSparks = new THREE.Color('#5dffc0');
  readonly air: Readonly<Air> = Config.orbit.air;
  sling = 0;
  gaze = 0;
  hush = 0.6;
  private readonly planet: Planet;
  private readonly airglow: Airglow;
  private readonly decor: OrbitDecor;
  private readonly dust: Dust;
  private readonly orbiter = new Orbiter();
  private readonly at = { x: 0, y: 0, z: 0 };

  constructor(seed: number) {
    const L = (this.layout = new OrbitLayout(seed));
    this.discoveries = orbitFinds(L);
    this.destinations = orbitDestinations(L);
    this.planner = new OrbitPlanner(L);
    this.field = {
      height: () => Config.orbit.deck,
      forest: () => 0,
      tint: () => 0,
    };
    this.planet = new Planet(seed);
    this.airglow = new Airglow(this.planet.tile);
    this.decor = new OrbitDecor(L, this.planet.sun, this.planet.tile);
    this.dust = new Dust(seed, Config.orbit.dust);
    this.at.y = L.spawn.y;
    this.group.add(this.planet.mesh, this.decor.group, this.airglow.group, this.dust.mesh);
  }

  flightGround(): number {
    return Config.orbit.deck;
  }

  /** All of it is light: a bird that dives in glides on through it and out again. */
  softGround(): number {
    return 1;
  }

  /**
   * Nothing under the bird takes its shadow. Asked from the sky (where to stand a lantern), the
   * answer is a little under the bird, so its orb hangs level with the flight.
   */
  surfaceBelow(_x: number, y: number, _z: number): number {
    return y === Infinity
      ? Math.max(this.at.y - LANTERN_FOOT, Config.orbit.deck)
      : Config.world.waterLevel - 1000;
  }

  wispFloor(): number {
    return Config.orbit.deck + 20;
  }

  prime(px: number, pz: number): void {
    this.decor.update(px, pz, true);
  }

  update(px: number, pz: number): void {
    this.decor.update(px, pz);
  }

  bird(x: number, y: number, z: number): void {
    this.at.x = x;
    this.at.y = y;
    this.at.z = z;
    // The wind is only heard low down, where there is air to hear it in.
    this.hush = 0.35 + 0.45 * smoothstep(20, 160, y - Config.orbit.deck);
  }

  frame(_dt: number, time: number, day: DayCycle): void {
    this.planet.frame(time, day, this.at.x, this.at.z);
    this.airglow.frame(time, day, this.at);
    this.decor.frame(time, day);
    this.dust.frame(time, day);
  }

  assist(s: FlightState, input: FlightInput): void {
    const k = this.orbiter.step(s, input, this.layout, STEP);
    if (k > 0) this.sling = k;
    this.gaze = this.orbiter.gaze;
    avoid(s, input, this.layout);
  }

  collide(s: FlightState): number {
    return glance(s, this.layout, BIRD);
  }

  pushPoint(p: THREE.Vector3): void {
    this.layout.push(p, LENS, lensNormal);
  }

  /** No warm ground, so no thermals: here the small moons fling the bird on. */
  thermalOk(): boolean {
    return false;
  }

  get chunkCount(): number {
    return 0;
  }

  get pending(): number {
    return 0;
  }

  dispose(): void {
    this.planet.dispose();
    this.airglow.dispose();
    this.decor.dispose();
    this.dust.dispose();
  }
}
const lensNormal = { x: 0, y: 1, z: 0 };
