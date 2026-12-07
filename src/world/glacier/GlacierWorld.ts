import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { Rumble, World } from '../../levels/World';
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
import { glacierDestinations } from './destinations';
import { Dust } from './Dust';
import { glacierFinds } from './finds';
import { GlacierDecor, type GlacierChunk } from './GlacierDecor';
import { GlacierLayout, type Berg, type Station } from './GlacierLayout';
import type { Ship } from './GlacierSites';
import { GlacierPlanner } from './GlacierWisps';
import { createGlacierGeometry, fillGlacier, glacierColor, withGlacierLand } from './land';
import { iceUniforms } from './materials';
import { setFallLight } from '../fjord/materials';
import { Calving } from './Calving';
import { GlacierLife } from './Life';
import { Whales } from './Whales';

const WHITE = new THREE.Color('#fff');
const DEEP = new THREE.Color('#2f8fd0');
const DEEP_NIGHT = new THREE.Color('#1c4f86');

/**
 * The Glacier Shelf as a World: the shelf streamed as terrain chunks on a fine lattice (its
 * cliffs painted as blue ice, its snow rippled and crevassed), the arches, bergs, stations
 * and life as instanced decor, whales blowing out at sea, diamond dust glinting in the air
 * round the bird, and sea smoke lying on the water. The cliffs are terrain, flown with the
 * city's look-ahead (it veers along the rift) and a glance off anything steep; arches, bergs
 * and masts are solids the bird glances off, slips under or skims.
 */
export class GlacierWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: GlacierLayout;
  readonly planner: GlacierPlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  /** A skim throws up a puff of powder snow. */
  readonly skimColor = new THREE.Color('#e6f0f8');
  private readonly chunks: ChunkManager<GlacierChunk>;
  private readonly decor: GlacierDecor;
  private readonly whales: Whales;
  private readonly dust: Dust;
  private readonly calving: Calving;
  private readonly life: GlacierLife;
  private readonly n = { x: 0, y: 0, z: 0 };
  private readonly bergs: Berg[] = [];
  private readonly stations: Station[] = [];
  private readonly ships: Ship[] = [];

  constructor(seed: number) {
    const L = (this.layout = new GlacierLayout(seed));
    this.discoveries = glacierFinds(L);
    const walk = glacierDestinations(L);
    // Down the rift the way the ribbon runs (the planner's trend), not the way the bird faces.
    this.destinations = {
      next: (x, z, yaw, first, skip) => walk.next(x, z, this.planner.trend(x, z, yaw), first, skip),
    };
    const tint = createNoise2D(seed + 1290);
    this.field = {
      height: (x, z) => L.height(x, z),
      forest: () => 0,
      tint: (x, z) => tint(x * 0.004, z * 0.004),
    };
    this.decor = new GlacierDecor(L);
    this.chunks = new ChunkManager(this.field, {
      decor: this.decor,
      material: withGlacierLand(
        withGroundDetail(
          withMist(
            new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
          ),
        ),
      ),
      color: (f, x, z, y, slope, out) => glacierColor(L, f, x, z, y, slope, out),
      createGeometry: createGlacierGeometry,
      fillExtra: (g, ox, oz, size, res) => fillGlacier(L, g, ox, oz, size, res),
      res: () => [Config.glacier.nearRes, Config.glacier.farRes],
    });
    this.planner = new GlacierPlanner(L);
    this.whales = new Whales(L);
    this.dust = new Dust(seed);
    this.calving = new Calving(L);
    this.life = new GlacierLife(L);
    this.group.add(
      this.chunks.group,
      this.whales.group,
      this.dust.mesh,
      this.calving.group,
      this.life.group,
    );
  }

  flightGround(x: number, z: number): number {
    return this.layout.ground(x, z);
  }

  surfaceBelow(x: number, y: number, z: number): number {
    const L = this.layout;
    let top = L.ground(x, z);
    for (const b of L.bergsNear(x, z, 0, this.bergs)) {
      const t = L.bergTop(b, Math.hypot(x - b.x, z - b.z));
      if (y >= t) top = Math.max(top, t);
    }
    for (const a of L.nearArches(x, z)) {
      const t = L.archTop(a, x, z);
      if (y >= t) top = Math.max(top, t);
    }
    return top;
  }

  /**
   * Generic wisp paths ride over the cliffs near their line, the bergs, arches and masts, and
   * well over the Blue Gate (a find: a ribbon must never cross its crown).
   */
  wispFloor(x: number, z: number): number {
    const L = this.layout;
    let g = L.ground(x, z);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      g = Math.max(g, L.ground(x + Math.sin(a) * 22, z + Math.cos(a) * 22) + 4);
    }
    for (const b of L.bergsNear(x, z, 24, this.bergs)) g = Math.max(g, b.h + 8);
    for (const a of L.nearArches(x, z)) {
      const t = L.archTop(a, x, z);
      if (t !== -Infinity) g = Math.max(g, t + (a.great ? 24 : 8));
    }
    const G = L.gate;
    if (Math.hypot(x - G.x, z - G.z) < G.r * 2) g = Math.max(g, G.y0 + G.h * 1.2 + 24);
    for (const s of L.stationsNear(x, z, 30, this.stations))
      g = Math.max(g, s.mast.y0 + s.mast.h + 8);
    if (L.sites.shipsNear(x, z, 20, this.ships).length > 0) g = Math.max(g, 40);
    return g;
  }

  /** A calving's boom, for the audio. */
  get rumble(): Rumble {
    return this.calving.rumble;
  }

  prime(px: number, pz: number): void {
    this.chunks.prime(px, pz);
    this.whales.update(px, pz);
    this.life.update(px, pz);
  }

  update(px: number, pz: number): void {
    this.chunks.update(px, pz);
    this.whales.update(px, pz);
    this.life.update(px, pz);
  }

  bird(x: number, y: number, z: number, yaw: number, speed: number): void {
    this.calving.bird(x, z, yaw);
    this.life.bird(x, y, z, yaw, speed);
  }

  frame(dt: number, time: number, day: DayCycle): void {
    const K = Config.glacier;
    const pal = day.palette;
    const night = smoothstep(0.08, 0.6, pal.stars);
    // Sea smoke: the cold air steaming off the open water, thickest in the polar night; a
    // clear, far-seeing haze by day.
    const u = mistUniforms;
    u.uMist.value = K.seaSmoke * (0.35 + 0.65 * night);
    u.uMistBase.value = 0;
    u.uMistTop.value = K.mistTop;
    u.uMistFar.value = K.haze;
    u.uMistColor.value.copy(pal.fog).lerp(pal.skyHorizon, 0.45);
    u.uMistTime.value = time;
    const I = iceUniforms;
    I.uIceSun.value.copy(day.sunDir);
    I.uIceSunColor.value.copy(pal.sun).multiplyScalar(pal.sunIntensity);
    I.uIceSky.value.copy(pal.skyTop).lerp(pal.skyHorizon, 0.35);
    I.uIceDeep.value.copy(DEEP).lerp(DEEP_NIGHT, night);
    I.uIceGlow.value = K.iceGlow;
    I.uGlints.value = K.glints * (1 - 0.6 * night);
    I.uIceTime.value = time;
    setFallLight(day, K.falls);
    this.decor.frame(day, time);
    this.whales.frame(time, day);
    this.dust.frame(time, day);
    this.calving.frame(dt, day);
    this.life.frame(dt, time);
  }

  assist(s: FlightState, input: FlightInput): void {
    avoidSolids(s, input, this.layout);
  }

  collide(s: FlightState): number {
    const n = this.n;
    const d = this.layout.pushPoint(s, Config.flight.clearance, n);
    if (d > 0) {
      if (n.y > 0.5) {
        // Skimming a berg's top or an arch's back: the same soft touch as the ground.
        s.liftVy = Math.max(s.liftVy, 2);
        if (s.pitchSpring.x < 0) {
          s.pitchSpring.x *= 0.5;
          s.pitchSpring.v = Math.max(s.pitchSpring.v, 0.8);
        }
      } else if (n.y < -0.5) {
        // Under an arch's span: ease the climb.
        s.liftVy = Math.min(s.liftVy, 0);
        if (s.pitchSpring.x > 0) {
          s.pitchSpring.x *= 0.5;
          s.pitchSpring.v = Math.min(s.pitchSpring.v, 0);
        }
      } else glanceOffWall(s, n.x, n.z);
      return 1 + d * 10;
    }
    if (s.contact !== 'ground') return 0;
    // Touched a cliff (the flight model lifted the bird onto it): glance off downhill.
    const L = this.layout;
    const e = 2;
    const gx = (L.height(s.x + e, s.z) - L.height(s.x - e, s.z)) / (2 * e);
    const gz = (L.height(s.x, s.z + e) - L.height(s.x, s.z - e)) / (2 * e);
    const g = Math.hypot(gx, gz);
    if (g < 0.9) return 0;
    glanceOffWall(s, -gx / g, -gz / g);
    return g;
  }

  pushPoint(pt: { x: number; y: number; z: number }, margin: number): void {
    this.layout.pushPoint(pt, margin, this.n);
  }

  /**
   * Updrafts rise where the wind spills off the ice: over the open water just off a calving
   * front, clear of the bergs, and far out on the shelf's flat top, clear of the peaks.
   */
  thermalOk(x: number, z: number, r: number): boolean {
    const L = this.layout;
    const b = L.bank(x, z);
    const S = L.spawn;
    if (Math.hypot(x - S.x, z - S.z) < Config.glacier.gateAhead + 200) return false;
    if (L.sb < 0) {
      if (L.sb > -(r + 15) || L.sb < -(r + 90)) return false;
      return L.bergsNear(x, z, r + 25, this.bergs).length === 0;
    }
    return b > 220 && L.peak(x, z, b) < 1;
  }

  get chunkCount(): number {
    return this.chunks.count;
  }

  get pending(): number {
    return this.chunks.pending;
  }

  dispose(): void {
    this.chunks.dispose();
    this.whales.dispose();
    this.dust.dispose();
    this.calving.dispose();
    this.life.dispose();
    mistUniforms.uMist.value = 0;
    mistUniforms.uMistFar.value = 0;
    mistUniforms.uMistColor.value.copy(WHITE);
  }
}
