import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { World } from '../../levels/World';
import { ChunkManager } from '../ChunkManager';
import type { DayCycle } from '../DayCycle';
import type { DestinationSource } from '../Destinations';
import type { DiscoveryDef } from '../Discoveries';
import { withGroundDetail } from '../GroundDetail';
import { Motes } from '../ivy/Motes';
import { mistUniforms, withMist } from '../Mist';
import { createNoise2D } from '../noise';
import { getToonGradient, type HeightField } from '../Terrain';
import { BayouDecor } from './BayouDecor';
import { BayouLayout } from './BayouLayout';
import type { BayouChunk } from './BayouScatter';
import { BayouPlanner } from './BayouWisps';
import { bayouDestinations } from './destinations';
import { bayouFinds } from './finds';
import { bayouColor, createBayouGeometry, fillBayou } from './land';
import { bayouCover } from './cover';

const WHITE = new THREE.Color('#fff');

/**
 * Firefly Bayou as a World: the swamp streamed as terrain chunks under the shared water (its
 * channels and lakes), the forest and the cypresses standing in the water, the Old Cypress on
 * its islet, the cabins and the sunk steamers, fireflies round the bird after dark and a swarm
 * of them round the Old Cypress, and a low mist on the water through the night and first light.
 * Nothing here is hard: the canopy, the crowns, the roofs and the steamers are soft ground.
 */
export class BayouWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: BayouLayout;
  readonly planner: BayouPlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  /** A skim throws up dark water and duckweed. */
  readonly skimColor = new THREE.Color('#b9c4a4');
  private readonly chunks: ChunkManager<BayouChunk>;
  private readonly decor: BayouDecor;
  private readonly motes: Motes;
  private readonly swarm: Motes;

  constructor(seed: number) {
    const L = (this.layout = new BayouLayout(seed));
    this.discoveries = bayouFinds(L);
    this.destinations = bayouDestinations(L);
    const tint = createNoise2D(seed + 720);
    this.field = {
      height: (x, z) => L.height(x, z),
      forest: (x, z) => L.forest(x, z),
      tint: (x, z) => tint(x * 0.005, z * 0.005),
    };
    this.decor = new BayouDecor(L);
    this.chunks = new ChunkManager(this.field, {
      decor: this.decor,
      material: withGroundDetail(
        withMist(
          new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
        ),
      ),
      color: (f, x, z, y, slope, out) => bayouColor(L, f, x, z, y, slope, out),
      createGeometry: createBayouGeometry,
      fillExtra: (g, ox, oz, size, res) => fillBayou(L, g, ox, oz, size, res),
      cover: bayouCover(),
      refresh: () => Config.bayou.refresh,
    });
    const ground = (x: number, z: number) => Math.max(L.height(x, z), Config.world.waterLevel);
    const fireflies = () => Config.bayou.fireflies;
    this.motes = new Motes(seed + 3, ground, null, Config.bayou.motes, fireflies);
    const G = L.giant;
    this.swarm = new Motes(seed + 4, ground, { x: G.x, z: G.z, r: G.islet + 22 }, 300, fireflies);
    this.planner = new BayouPlanner(L);
    this.group.add(this.chunks.group, this.motes.mesh, this.swarm.mesh);
  }

  flightGround(x: number, z: number): number {
    return this.layout.flightGround(x, z);
  }

  surfaceBelow(x: number, _y: number, z: number): number {
    return this.layout.flightGround(x, z);
  }

  /**
   * Generic wisp paths ride over the soft ground, and well over the Old Cypress (a hidden
   * find: a ribbon must never cross its crown).
   */
  wispFloor(x: number, z: number): number {
    const g = this.layout.flightGround(x, z);
    const G = this.layout.giant;
    if (Math.hypot(x - G.x, z - G.z) < G.r + 30) return Math.max(g, G.top + 16);
    return g;
  }

  prime(px: number, pz: number): void {
    this.chunks.prime(px, pz);
  }

  update(px: number, pz: number): void {
    this.chunks.update(px, pz);
  }

  frame(_dt: number, time: number, day: DayCycle): void {
    const B = Config.bayou;
    const p = day.palette;
    // A low mist on the water: thickest in the night and at first light, all but gone by day.
    const night = smoothstep(0.2, 0.9, p.stars);
    const morning = Math.pow(0.5 + 0.5 * Math.cos(day.phase * Math.PI * 2), 6);
    const u = mistUniforms;
    u.uMist.value = B.mist * Math.max(night, morning, 0.15);
    u.uMistBase.value = 0;
    u.uMistTop.value = B.mistTop;
    u.uMistFar.value = B.haze;
    u.uMistColor.value.copy(p.fog).lerp(p.skyHorizon, 0.35);
    u.uMistTime.value = time;
    this.decor.frame(day, time);
    this.motes.frame(time, day);
    this.swarm.frame(time, day);
  }

  assist(): void {}

  collide(): number {
    return 0;
  }

  pushPoint(): void {}

  /** Thermals rise off the open marsh and the lakes' open water, not out of the forest. */
  thermalOk(x: number, z: number, r: number): boolean {
    const L = this.layout;
    const G = L.giant;
    if (Math.hypot(x - G.x, z - G.z) < G.r + r + 40) return false;
    return L.skyline(x, z, r + 20) < 3;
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
    mistUniforms.uMist.value = 0;
    mistUniforms.uMistFar.value = 0;
    mistUniforms.uMistColor.value.copy(WHITE);
  }
}
