import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { World } from '../../levels/World';
import { ChunkManager } from '../ChunkManager';
import type { DayCycle } from '../DayCycle';
import type { DestinationSource } from '../Destinations';
import type { DiscoveryDef } from '../Discoveries';
import { withGroundDetail } from '../GroundDetail';
import { mistUniforms, withMist } from '../Mist';
import { createNoise2D } from '../noise';
import { getToonGradient, type HeightField } from '../Terrain';
import { glanceOffWall } from '../city/collide';
import type { FlightState } from '../../player/FlightModel';
import { Balloons } from './Balloons';
import { Caravans } from './Caravans';
import { DuneLife, ENVELOPE, type Balloon } from './life';
import { Wildlife } from './Wildlife';
import { dunesDestinations } from './destinations';
import { DuneDecor } from './DuneDecor';
import { DuneLayout } from './DuneLayout';
import type { DuneChunk } from './DuneScatter';
import { DunePlanner } from './DuneWisps';
import { dunesFinds } from './finds';
import { createDuneGeometry, duneColor, fillDunes, withDuneLand } from './land';
import { duneTime } from './materials';

const WHITE = new THREE.Color('#fff');

/**
 * The Dune Sea as a World: the sand sea streamed as terrain chunks (each quad split along its
 * crest), painted with the wind's ripples; palms, villages and fires at the oases, the buried
 * cities, acacias and rocks on the corridors' floors; caravans walking the corridors; a warm
 * haze over the sand by day. Nothing here is hard: palms, roofs and columns are soft ground the
 * bird skims, and the dunes are land it glides over.
 */
export class DuneWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: DuneLayout;
  readonly planner: DunePlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  /** A skim throws up a puff of orange sand. */
  readonly skimColor = new THREE.Color('#e9b47a');
  private readonly chunks: ChunkManager<DuneChunk>;
  private readonly decor: DuneDecor;
  private readonly caravans: Caravans;
  readonly life: DuneLife;
  private readonly balloons: Balloons;
  private readonly wildlife: Wildlife;
  private readonly near: Balloon[] = [];
  private readonly at = { x: 0, y: 0, z: 0 };
  /** The level's clock (s), for where the balloons have drifted to. */
  private time = 0;
  private px = 0;
  private pz = 0;

  constructor(seed: number) {
    const L = (this.layout = new DuneLayout(seed));
    this.discoveries = dunesFinds(L);
    this.destinations = dunesDestinations(L);
    const tint = createNoise2D(seed + 720);
    this.field = {
      height: (x, z) => L.height(x, z),
      forest: (x, z) => L.palms(x, z),
      tint: (x, z) => tint(x * 0.004, z * 0.004),
    };
    this.decor = new DuneDecor(L);
    this.chunks = new ChunkManager(this.field, {
      decor: this.decor,
      material: withDuneLand(
        // No brush strokes (on sand they read as lines) and softer bumps (sand is smooth).
        withGroundDetail(
          withMist(
            new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
          ),
          { strokes: 0, bump: 0.4 },
        ),
      ),
      color: (f, x, z, y, slope, out) => duneColor(L, f, x, z, y, slope, out),
      createGeometry: createDuneGeometry,
      fillExtra: (g, ox, oz, size, res) => fillDunes(L, g, ox, oz, size, res),
    });
    this.caravans = new Caravans(L);
    this.life = new DuneLife(L);
    this.balloons = new Balloons(this.life);
    this.wildlife = new Wildlife(L, this.life);
    this.planner = new DunePlanner(L, this.life);
    this.group.add(
      this.chunks.group,
      this.caravans.group,
      this.balloons.group,
      this.wildlife.group,
    );
  }

  flightGround(x: number, z: number): number {
    return this.layout.flightGround(x, z);
  }

  surfaceBelow(x: number, _y: number, z: number): number {
    return this.layout.flightGround(x, z);
  }

  /**
   * Generic wisp paths ride over the soft ground, and well over the Mother Dune's summit (a
   * hidden find: a ribbon must never skim it).
   */
  wispFloor(x: number, z: number): number {
    const g = this.layout.flightGround(x, z);
    const s = this.layout.home.star;
    if (Math.hypot(x - s.x, z - s.z) < 70) return Math.max(g, s.top + 18);
    return g;
  }

  prime(px: number, pz: number): void {
    this.chunks.prime(px, pz);
    this.px = px;
    this.pz = pz;
  }

  update(px: number, pz: number): void {
    this.chunks.update(px, pz);
    this.px = px;
    this.pz = pz;
  }

  bird(x: number, y: number, z: number, yaw: number, speed: number): void {
    this.wildlife.bird(x, y, z, yaw, speed);
  }

  frame(dt: number, time: number, day: DayCycle): void {
    duneTime.value = time;
    this.time = time;
    this.planner.time = time;
    const p = day.palette;
    // A warm haze over the sand fades the far ridges into the horizon's colour; a breath of
    // cool mist pools in the corridors at first light.
    const morning = Math.pow(0.5 + 0.5 * Math.cos(day.phase * Math.PI * 2), 4);
    const u = mistUniforms;
    u.uMist.value = 0.15 * morning;
    u.uMistBase.value = 0;
    u.uMistTop.value = 14;
    u.uMistFar.value = Config.dunes.haze;
    u.uMistColor.value.copy(p.fog).lerp(p.skyHorizon, 0.4);
    u.uMistTime.value = time;
    this.decor.frame(day, time);
    this.caravans.update(this.px, this.pz, time, day);
    this.balloons.update(this.px, this.pz, time, day);
    this.wildlife.update(this.px, this.pz, dt, time);
  }

  /**
   * Faces to surf: steep sand (the slip faces fully, the small dunes' lee faces a little),
   * never the oases' hollows or a buried city's floor.
   */
  surfAt(x: number, z: number): number {
    const L = this.layout;
    const h = L.height(x, z);
    const o = L.oasisAt(x, z);
    if (o && L.oE < 1.3) return 0;
    const gx = (L.height(x + 3, z) - h) / 3;
    const gz = (L.height(x, z + 3) - h) / 3;
    return smoothstep(0.22, 0.5, Math.hypot(gx, gz));
  }

  assist(): void {}

  /**
   * The balloons are the only things the bird can bump: it glances off an envelope (softly,
   * turning away along it) and is kept just outside it. Everything else here is soft ground.
   */
  collide(s: FlightState): number {
    const near = this.near;
    near.length = 0;
    this.life.balloonsNear(s.x, s.z, 60, near);
    let hit = 0;
    const R = ENVELOPE + Config.flight.clearance;
    for (const b of near) {
      this.life.balloonAt(b, this.time, this.at);
      const dx = s.x - this.at.x;
      const dy = (s.y - this.at.y) / 1.1;
      const dz = s.z - this.at.z;
      const d = Math.hypot(dx, dy, dz);
      if (d >= R || d < 1e-3) continue;
      // Out along the normal to the envelope's skin; sideways it turns the bird away.
      const k = R / d;
      s.x = this.at.x + dx * k;
      s.y = this.at.y + dy * k * 1.1;
      s.z = this.at.z + dz * k;
      const h = Math.hypot(dx, dz) || 1;
      glanceOffWall(s, dx / h, dz / h);
      hit = Math.max(hit, (R - d) * 2 + 1);
    }
    return hit;
  }

  /** Keep the camera out of the balloons' envelopes. */
  pushPoint(p: { x: number; y: number; z: number }, margin: number): void {
    const near = this.near;
    near.length = 0;
    this.life.balloonsNear(p.x, p.z, 60, near);
    const R = ENVELOPE + margin;
    for (const b of near) {
      this.life.balloonAt(b, this.time, this.at);
      const dx = p.x - this.at.x;
      const dy = p.y - this.at.y;
      const dz = p.z - this.at.z;
      const d = Math.hypot(dx, dy, dz);
      if (d >= R || d < 1e-3) continue;
      const k = R / d;
      p.x = this.at.x + dx * k;
      p.y = this.at.y + dy * k;
      p.z = this.at.z + dz * k;
    }
  }

  /** Thermals rise off the hot corridor floors, not over the oases or the ruins. */
  thermalOk(x: number, z: number, r: number): boolean {
    const L = this.layout;
    return (
      L.skyline(x, z, r + 20) < Config.dunes.floor + 14 &&
      L.oasesNear(x, z, r + 40).length === 0 &&
      L.ruinsNear(x, z, r + 30).length === 0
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
    this.caravans.dispose();
    this.balloons.dispose();
    this.wildlife.dispose();
    mistUniforms.uMist.value = 0;
    mistUniforms.uMistFar.value = 0;
    mistUniforms.uMistColor.value.copy(WHITE);
  }
}
