import * as THREE from 'three';
import { Config } from '../../core/Config';
import type { World } from '../../levels/World';
import { MIRROR_LAYER } from '../../fx/Mirror';
import { ChunkManager } from '../ChunkManager';
import type { DayCycle } from '../DayCycle';
import type { DestinationSource } from '../Destinations';
import type { DiscoveryDef } from '../Discoveries';
import { withGroundDetail } from '../GroundDetail';
import { mistUniforms, withMist } from '../Mist';
import { createNoise2D } from '../noise';
import { getToonGradient, type HeightField } from '../Terrain';
import { saltDestinations } from './destinations';
import { saltFinds } from './finds';
import { Lagoons } from './Lagoons';
import { createSaltGeometry, fillSalt, saltColor, withSaltLand } from './land';
import { saltTime } from './materials';
import { SaltDecor } from './SaltDecor';
import { SaltLayout } from './SaltLayout';
import type { SaltChunk } from './SaltScatter';
import { SaltPlanner } from './SaltWisps';

const WHITE = new THREE.Color('#fff');

/**
 * Salt Mirror as a World: the flooded salt flat streamed as terrain chunks under the shared
 * water (which mirrors the sky here: see fx/Mirror), the islands' land and cacti, the red
 * lagoons with their flamingos, the salt works and the sites, and a thin haze over the salt.
 * Nothing here is hard: cacti, heaps and roofs are soft ground the bird skims, and the islands
 * are land it glides over.
 */
export class SaltWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: SaltLayout;
  readonly planner: SaltPlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  /** A skim throws up white spray off the film (and salt dust off the crust). */
  readonly skimColor = new THREE.Color('#f4f1ec');
  private readonly chunks: ChunkManager<SaltChunk>;
  private readonly decor: SaltDecor;
  private readonly lagoons: Lagoons;

  constructor(seed: number) {
    const L = (this.layout = new SaltLayout(seed));
    this.discoveries = saltFinds(L);
    this.destinations = saltDestinations(L);
    const tint = createNoise2D(seed + 620);
    this.field = {
      height: (x, z) => L.height(x, z),
      forest: (x, z) => L.cactus(x, z),
      tint: (x, z) => tint(x * 0.004, z * 0.004),
    };
    this.decor = new SaltDecor(L);
    this.chunks = new ChunkManager(this.field, {
      decor: this.decor,
      material: withSaltLand(
        withGroundDetail(
          withMist(
            new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
          ),
        ),
      ),
      color: (f, x, z, y, slope, out) => saltColor(L, f, x, z, y, slope, out),
      createGeometry: createSaltGeometry,
      fillExtra: (g, ox, oz, size, res) => fillSalt(L, g, ox, oz, size, res),
      // The islands stand in the mirror (the flats themselves face away from the mirrored eye).
      layer: MIRROR_LAYER,
    });
    this.lagoons = new Lagoons(L);
    this.planner = new SaltPlanner(L);
    this.group.add(this.chunks.group, this.lagoons.group);
  }

  flightGround(x: number, z: number): number {
    return this.layout.flightGround(x, z);
  }

  surfaceBelow(x: number, _y: number, z: number): number {
    return this.layout.flightGround(x, z);
  }

  /**
   * Generic wisp paths ride over the soft ground, and well over the home island's summit (a
   * hidden find: a ribbon must never skim it).
   */
  wispFloor(x: number, z: number): number {
    const g = this.layout.flightGround(x, z);
    const home = this.layout.island(0, 0)!;
    if (Math.hypot(x - home.tx, z - home.tz) < 60) return Math.max(g, home.top + 16);
    return g;
  }

  prime(px: number, pz: number): void {
    this.chunks.prime(px, pz);
    this.lagoons.update(px, pz);
  }

  update(px: number, pz: number): void {
    this.chunks.update(px, pz);
    this.lagoons.update(px, pz);
  }

  frame(_dt: number, time: number, day: DayCycle): void {
    saltTime.value = time;
    const S = Config.salt;
    const p = day.palette;
    // A haze over the salt fades the far islands into the horizon's colour; a breath of mist
    // lies on the water at first light.
    const morning = Math.pow(0.5 + 0.5 * Math.cos(day.phase * Math.PI * 2), 4);
    const u = mistUniforms;
    u.uMist.value = 0.2 * morning;
    u.uMistBase.value = 0;
    u.uMistTop.value = 10;
    u.uMistFar.value = S.haze;
    u.uMistColor.value.copy(p.fog).lerp(p.skyHorizon, 0.5);
    u.uMistTime.value = time;
    this.decor.frame(day);
    this.lagoons.frame(day, time);
  }

  assist(): void {}

  collide(): number {
    return 0;
  }

  pushPoint(): void {}

  /** Thermals rise off the open salt, not over the islands, lagoons or works. */
  thermalOk(x: number, z: number, r: number): boolean {
    const L = this.layout;
    return (
      !L.onIsland(x, z) &&
      L.skyline(x, z, r + 30) < 1 &&
      L.lagoonAt(x, z) === null &&
      L.worksAt(x, z, r) === null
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
    this.lagoons.dispose();
    mistUniforms.uMist.value = 0;
    mistUniforms.uMistFar.value = 0;
    mistUniforms.uMistColor.value.copy(WHITE);
  }
}
