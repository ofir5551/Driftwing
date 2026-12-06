import * as THREE from 'three';
import { Config } from '../../core/Config';
import type { World } from '../../levels/World';
import type { FlightInput, FlightState } from '../../player/FlightModel';
import { avoidSolids, glanceOffWall } from '../city/collide';
import { ChunkManager } from '../ChunkManager';
import type { DayCycle } from '../DayCycle';
import type { DestinationSource } from '../Destinations';
import type { DiscoveryDef } from '../Discoveries';
import { withGroundDetail } from '../GroundDetail';
import { mistUniforms, withMist } from '../Mist';
import { createNoise2D } from '../noise';
import { getToonGradient, type HeightField } from '../Terrain';
import { ivyDestinations } from './destinations';
import { ivyFinds } from './finds';
import { IvyDecor } from './IvyDecor';
import { BLOCK, IvyLayout } from './IvyLayout';
import type { IvyChunk } from './IvyScatter';
import { IvyPlanner } from './IvyWisps';
import { createIvyGeometry, fillIvy, ivyColor, withIvyLand } from './land';
import { ivyUniforms } from './materials';
import { Motes } from './Motes';
import { greatTreeGeometry, wheelGeometry } from './shapes';

const WHITE = new THREE.Color('#fff');

/**
 * Ivy City as a World: the street grid streamed as terrain chunks (the streets painted from
 * the layout's grid, the flooded ones under the shared water), every building and wall stub in
 * one box mesh, the woods, highways and the small things, the great tree on the Crown Tower and
 * the old Ferris wheel, seeds drifting by day and fireflies by night, and the morning's mist
 * lying in the streets. Buildings, decks and the wheel are solid but soft, flown with the
 * city's look-ahead and wall glance.
 */
export class IvyWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: IvyLayout;
  readonly planner: IvyPlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  /** A skim throws up a green spray of leaves and water. */
  readonly skimColor = new THREE.Color('#cfdcb4');
  private readonly chunks: ChunkManager<IvyChunk>;
  private readonly decor: IvyDecor;
  private readonly motes: Motes;
  private readonly swarm: Motes;
  private readonly landmarks: THREE.Mesh[] = [];
  private readonly n = { x: 0, y: 0, z: 0 };

  constructor(seed: number) {
    const L = (this.layout = new IvyLayout(seed));
    this.discoveries = ivyFinds(L);
    this.destinations = ivyDestinations(L);
    const tint = createNoise2D(seed + 590);
    this.field = {
      height: (x, z) => L.height(x, z),
      forest: (x, z) => L.forest(x, z),
      tint: (x, z) => tint(x * 0.004, z * 0.004),
    };
    this.decor = new IvyDecor(L);
    this.chunks = new ChunkManager(this.field, {
      decor: this.decor,
      material: withIvyLand(
        withGroundDetail(
          withMist(
            new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
          ),
        ),
        L,
      ),
      color: (f, x, z, y, slope, out) => ivyColor(L, f, x, z, y, slope, out),
      createGeometry: createIvyGeometry,
      fillExtra: (g, ox, oz, size, res) => fillIvy(L, g, ox, oz, size, res),
    });
    // The two landmarks, always drawn: the great tree and the wheel.
    const mat = withMist(
      new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
    );
    const C = L.crown;
    const tree = new THREE.Mesh(greatTreeGeometry(C.half), mat);
    tree.position.set(C.x, C.y1, C.z);
    tree.name = 'great-tree';
    const W = L.wheel;
    const wheel = new THREE.Mesh(wheelGeometry(W.r, W.y - W.r - W.ground), mat);
    wheel.position.set(W.x, W.y, W.z);
    wheel.name = 'ferris-wheel';
    for (const mesh of [tree, wheel]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.landmarks.push(mesh);
    }
    const ground = (x: number, z: number) => Math.max(L.flightGround(x, z), 0);
    this.motes = new Motes(seed, ground);
    this.swarm = new Motes(seed, ground, { x: C.x, z: C.z, r: Config.ivy.pond }, 240);
    this.planner = new IvyPlanner(L);
    this.group.add(this.chunks.group, tree, wheel, this.motes.mesh, this.swarm.mesh);
  }

  flightGround(x: number, z: number): number {
    return this.layout.flightGround(x, z);
  }

  surfaceBelow(x: number, y: number, z: number): number {
    return Math.max(this.layout.flightGround(x, z), this.layout.roofAt(x, y, z));
  }

  /**
   * Generic wisp paths ride over any roof near their line, and well over the Crown Tower's
   * tree and the reflecting pool (hidden finds: a ribbon must never make them).
   */
  wispFloor(x: number, z: number): number {
    const L = this.layout;
    const C = L.crown;
    let y = Math.max(L.flightGround(x, z), L.skyline(x, z, 12) + 6);
    const r = Math.hypot(x - C.x, z - C.z);
    if (r < C.treeR + 30) y = Math.max(y, C.treeTop + 18);
    else if (r < Config.ivy.pond + 15) y = Math.max(y, 14);
    return y;
  }

  prime(px: number, pz: number): void {
    this.chunks.prime(px, pz);
  }

  update(px: number, pz: number): void {
    this.chunks.update(px, pz);
  }

  frame(_dt: number, time: number, day: DayCycle): void {
    const I = Config.ivy;
    const p = day.palette;
    // The night's rain leaves a mist in the streets at first light; it lifts by midday and
    // gathers again a little at dusk.
    const morning = Math.pow(0.5 + 0.5 * Math.cos(day.phase * Math.PI * 2), 2);
    const u = mistUniforms;
    u.uMist.value = I.mist * (0.25 + 0.75 * morning);
    u.uMistBase.value = 0;
    u.uMistTop.value = I.mistTop;
    u.uMistFar.value = I.haze;
    u.uMistColor.value.copy(p.fog).lerp(p.skyHorizon, 0.4);
    u.uMistTime.value = time;
    ivyUniforms.uIvySky.value.copy(p.skyHorizon).lerp(p.skyTop, 0.4);
    ivyUniforms.uIvyNight.value = p.stars;
    this.motes.frame(time, day);
    this.swarm.frame(time, day);
  }

  assist(s: FlightState, input: FlightInput): void {
    avoidSolids(s, input, this.layout);
  }

  collide(s: FlightState): number {
    const n = this.n;
    const d = this.layout.pushPoint(s, Config.flight.clearance, n);
    if (d <= 0) return 0;
    if (n.y > 0.5) {
      // Skimming a roof or the tree's crown: the same soft touch as the ground.
      s.liftVy = Math.max(s.liftVy, 2);
      if (s.pitchSpring.x < 0) {
        s.pitchSpring.x *= 0.5;
        s.pitchSpring.v = Math.max(s.pitchSpring.v, 0.8);
      }
      s.speed -= s.speed * Config.flight.skimSlowdown * (1 / 60);
    } else if (n.y < -0.5) {
      // Under a deck: ease the climb.
      s.liftVy = Math.min(s.liftVy, 0);
      if (s.pitchSpring.x > 0) {
        s.pitchSpring.x *= 0.5;
        s.pitchSpring.v = Math.min(s.pitchSpring.v, 0);
      }
    } else glanceOffWall(s, n.x, n.z);
    return 1 + d * 10;
  }

  pushPoint(p: { x: number; y: number; z: number }, margin: number): void {
    this.layout.pushPoint(p, margin, this.n);
  }

  /** Thermals rise off the parks and the wild woods, clear of every roof. */
  thermalOk(x: number, z: number, r: number): boolean {
    const L = this.layout;
    const b = L.blockAt(x, z);
    return (
      b !== null &&
      (b.kind === BLOCK.Park || b.kind === BLOCK.Wild) &&
      L.height(x, z) > 0.5 &&
      L.skyline(x, z, r + 15) === -Infinity
    );
  }

  get chunkCount(): number {
    return this.chunks.count;
  }

  get pending(): number {
    return this.chunks.pending;
  }

  dispose(): void {
    this.chunks.dispose();
    this.motes.dispose();
    this.swarm.dispose();
    for (const m of this.landmarks) {
      m.geometry.dispose();
    }
    (this.landmarks[0].material as THREE.Material).dispose();
    mistUniforms.uMist.value = 0;
    mistUniforms.uMistFar.value = 0;
    mistUniforms.uMistColor.value.copy(WHITE);
  }
}
