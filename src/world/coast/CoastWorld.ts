import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { World } from '../../levels/World';
import type { FlightInput, FlightState } from '../../player/FlightModel';
import { avoidSolids, glanceOffWall } from '../city/collide';
import { ChunkManager } from '../ChunkManager';
import type { DayCycle } from '../DayCycle';
import type { DestinationSource } from '../Destinations';
import type { DiscoveryDef } from '../Discoveries';
import { beamGeometry, lampGeometry } from '../fjord/geometry';
import { withGroundDetail } from '../GroundDetail';
import { propTime } from '../highlands/materials';
import { mistUniforms, withMist } from '../Mist';
import { createNoise2D } from '../noise';
import { getToonGradient, type HeightField } from '../Terrain';
import { CoastDecor } from './CoastDecor';
import { CoastLayout, type Light, type Stack } from './CoastLayout';
import type { CoastChunk } from './CoastScatter';
import { TOWER_H } from './CoastScatter';
import { CoastPlanner } from './CoastWisps';
import { coastCover } from './cover';
import { coastDestinations } from './destinations';
import { coastFinds } from './finds';
import { coastColor, createCoastGeometry, fillCoast, withCoastLand } from './land';
import { beamMaterial, coastTime } from './materials';
import { Storm } from './Storm';
import { resetSwell, swellUniforms } from '../swell';
import { STEP } from '../../core/Loop';
import type { Weather } from '../../levels/World';

const WHITE = new THREE.Color('#fff');
const DAY_LAMP = new THREE.Color('#d8dde2');
const NIGHT_LAMP = new THREE.Color(5.5, 4.6, 2.8);
const BEAM = new THREE.Color('#ffe9b8');
/** Most lighthouses lit at once (the nearest). */
const LAMPS = 8;
const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const sc = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

/**
 * The Storm Coast as a World: the layout's coast streamed as terrain chunks painted as layered
 * shale and sandstone under a lip of turf, the stacks, tower, villages and fields as instanced
 * decor, the surf breaking along the shore, lighthouses sweeping their beams over the water
 * after dark, and a haze of spray over the sea. The cliffs are terrain, flown with the city's
 * look-ahead (it veers along the coast) and a glance off anything steep; stacks and towers are
 * solids the bird glances off.
 */
export class CoastWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: CoastLayout;
  readonly planner: CoastPlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  /** A skim throws up a puff of spray-green turf. */
  readonly skimColor = new THREE.Color('#9fbf7a');
  private readonly chunks: ChunkManager<CoastChunk>;
  private readonly decor: CoastDecor;
  private readonly lamps: THREE.InstancedMesh;
  private readonly beams: THREE.InstancedMesh;
  private readonly lit: Light[] = [];
  private readonly n = { x: 0, y: 0, z: 0 };
  private lx = NaN;
  private lz = NaN;
  private readonly storm: Storm;
  /** The storm's clock (the game's time, set each frame; the gusts read it each step). */
  time = 0;
  private bx = 0;
  private by = 0;
  private bz = 0;

  constructor(seed: number) {
    const L = (this.layout = new CoastLayout(seed));
    this.discoveries = coastFinds(L);
    this.destinations = coastDestinations(L);
    const tint = createNoise2D(seed + 820);
    this.field = {
      height: (x, z) => L.height(x, z),
      forest: () => 0,
      tint: (x, z) => tint(x * 0.004, z * 0.004),
    };
    this.decor = new CoastDecor(L);
    this.chunks = new ChunkManager(this.field, {
      decor: this.decor,
      material: withCoastLand(
        withGroundDetail(
          withMist(
            new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
          ),
        ),
        L.fieldYaw,
      ),
      color: (f, x, z, y, slope, out) => coastColor(L, f, x, z, y, slope, out),
      createGeometry: createCoastGeometry,
      fillExtra: (g, ox, oz, size, res) => fillCoast(L, g, ox, oz, size, res),
      cover: coastCover(),
      res: () => [Config.coast.nearRes, Config.coast.farRes],
    });
    this.planner = new CoastPlanner(L);

    this.lamps = new THREE.InstancedMesh(
      lampGeometry(TOWER_H, 3.2),
      new THREE.MeshBasicMaterial({ color: DAY_LAMP.clone() }),
      LAMPS,
    );
    this.lamps.name = 'lighthouse-lamps';
    this.beams = new THREE.InstancedMesh(beamGeometry(190, 10), beamMaterial(BEAM.clone()), LAMPS);
    this.beams.name = 'lighthouse-beams';
    for (const mesh of [this.lamps, this.beams]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
    }
    this.storm = new Storm(seed, L.inlandX, L.inlandZ, (x, z) => L.ground(x, z));
    this.group.add(this.chunks.group, this.lamps, this.beams, this.storm.group);
  }

  get weather(): Weather {
    return this.storm.weather;
  }

  bird(x: number, y: number, z: number): void {
    this.bx = x;
    this.by = y;
    this.bz = z;
  }

  flightGround(x: number, z: number): number {
    return this.layout.ground(x, z);
  }

  surfaceBelow(x: number, y: number, z: number): number {
    const L = this.layout;
    let top = L.ground(x, z);
    for (const st of L.stacksNear(x, z, 0, this.stackScratch))
      if (y >= st.top && Math.hypot(x - st.x, z - st.z) < st.r * st.sq * 0.8)
        top = Math.max(top, st.top);
    return top;
  }

  private readonly stackScratch: Stack[] = [];

  /** Generic wisp paths ride over the cliffs near their line rather than into them. */
  wispFloor(x: number, z: number): number {
    const L = this.layout;
    let g = L.ground(x, z);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      g = Math.max(g, L.height(x + Math.sin(a) * 22, z + Math.cos(a) * 22) + 4);
    }
    for (const st of L.stacksNear(x, z, 24, this.stackScratch)) g = Math.max(g, st.top + 8);
    // Well over the Old Man's top (a find: a ribbon must never cross it).
    const O = L.oldMan;
    if (Math.hypot(x - O.x, z - O.z) < 60) g = Math.max(g, O.top + 22);
    return g;
  }

  prime(px: number, pz: number): void {
    this.chunks.prime(px, pz);
    this.refreshLamps(px, pz);
  }

  update(px: number, pz: number): void {
    this.chunks.update(px, pz);
    if (Math.hypot(px - this.lx, pz - this.lz) > 40) this.refreshLamps(px, pz);
  }

  /** The nearest lighthouses get a lamp and a beam (refreshed as the bird moves on). */
  private refreshLamps(px: number, pz: number): void {
    this.lx = px;
    this.lz = pz;
    const list = this.layout.lightsNear(px, pz, Config.render.drawDistance + 200, this.lit);
    list.sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz));
    if (list.length > LAMPS) list.length = LAMPS;
    for (let k = 0; k < list.length; k++) {
      const L = list[k];
      m.compose(p.set(L.x, L.y0, L.z), q.identity(), sc.set(1, L.h / TOWER_H, 1));
      this.lamps.setMatrixAt(k, m);
    }
    this.lamps.count = list.length;
    this.lamps.instanceMatrix.needsUpdate = true;
  }

  frame(dt: number, time: number, day: DayCycle): void {
    const K = Config.coast;
    const pal = day.palette;
    const night = smoothstep(0.08, 0.6, pal.stars);
    this.time = time;
    coastTime.value = time;
    propTime.value = time;
    // The swell rolls in from the open sea, a little across the coast as a whole.
    const L = this.layout;
    const sw = swellUniforms;
    const turn = 0.25;
    sw.uSwellDir.value.set(
      L.inlandX * Math.cos(turn) + L.inlandZ * Math.sin(turn),
      -L.inlandX * Math.sin(turn) + L.inlandZ * Math.cos(turn),
    );
    sw.uSwellK.value = (Math.PI * 2) / K.swellLength;
    sw.uSwellW.value = Math.sqrt(9.8 * sw.uSwellK.value);
    sw.uSwellAmp.value = K.swell;
    this.storm.bird(this.bx, this.by, this.bz, dt);
    this.storm.frame(dt, time, day);
    const rain = this.storm.weather.rain;
    // Spray hangs over the sea as a haze, a little thicker low over the water; at first light a
    // breath of mist lies in the coves. In a squall the rain closes the view in, grey.
    const u = mistUniforms;
    const morning = Math.pow(0.5 + 0.5 * Math.cos(day.phase * Math.PI * 2), 4);
    u.uMist.value = 0.03 + 0.12 * morning + 0.35 * rain;
    u.uMistBase.value = 0;
    u.uMistTop.value = 10 + 220 * rain;
    u.uMistFar.value = K.haze + 0.3 * rain;
    u.uMistColor.value
      .copy(pal.fog)
      .lerp(pal.skyHorizon, 0.35 * (1 - rain))
      .multiplyScalar(1 - 0.3 * rain);
    u.uMistTime.value = time;
    this.decor.frame(day, time);
    const F = this.storm.field;
    this.decor.crashes.frame(time, this.bx, this.bz, F.windX * K.wind, F.windZ * K.wind);
    (this.lamps.material as THREE.MeshBasicMaterial).color
      .copy(DAY_LAMP)
      .lerp(NIGHT_LAMP, night * K.lights);
    const beam = (this.beams.material as THREE.ShaderMaterial).uniforms.uOpacity;
    // Close to a lamp its beams fill half the view: thin them there, so they stay light and
    // never a sheet laid over the land.
    const near =
      this.lamps.count > 0 ? Math.hypot(this.lit[0].x - this.lx, this.lit[0].z - this.lz) : 1e3;
    beam.value = K.beam * night * K.lights * (0.35 + 0.65 * smoothstep(25, 120, near));
    const n = beam.value > 0.005 ? this.lamps.count : 0;
    for (let k = 0; k < n; k++) {
      const L = this.lit[k];
      // Each light turns at its own phase (they are not in step down the coast).
      q.setFromAxisAngle(Y, time * K.beamSpeed + L.x * 0.013 + L.z * 0.007);
      m.compose(p.set(L.x, L.y0 + L.h - 2.85 * (L.h / TOWER_H), L.z), q, sc.set(1, 1, 1));
      this.beams.setMatrixAt(k, m);
    }
    this.beams.count = n;
    if (n > 0) this.beams.instanceMatrix.needsUpdate = true;
  }

  assist(s: FlightState, input: FlightInput): void {
    this.gust(s, input);
    avoidSolids(s, input, this.layout);
  }

  /**
   * The storm's gusts: they lift (never push down), carry the bird a little along the wind (it
   * blows along the coast, so never into the cliffs) and rock it, more round the squalls.
   */
  private gust(s: FlightState, input: FlightInput): void {
    const K = Config.coast;
    if (K.gust <= 0) return;
    const F = this.storm.field;
    const g = F.gustAt(s.x, s.z, this.time) * K.gust;
    if (g <= 0.01) return;
    const lift = K.gustLift * g;
    if (s.liftVy < lift) s.liftVy = Math.min(lift, s.liftVy + lift * 2.5 * STEP);
    s.x += F.windX * K.gustDrift * g * STEP;
    s.z += F.windZ * K.gustDrift * g * STEP;
    input.steerX += Math.sin(this.time * 2.3 + s.x * 0.013) * Math.sin(this.time * 0.9) * 0.18 * g;
  }

  collide(s: FlightState): number {
    const n = this.n;
    const d = this.layout.pushPoint(s, Config.flight.clearance, n);
    if (d > 0) {
      if (n.y > 0.5) s.liftVy = Math.max(s.liftVy, 2);
      else glanceOffWall(s, n.x, n.z);
      return 1 + d * 10;
    }
    if (s.contact !== 'ground') return 0;
    // Touched a cliff face (the flight model lifted the bird onto it): glance off downhill.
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
   * Updrafts rise where the wind meets the cliffs: over the sea just off a high face (the
   * column hugs the rock without touching it), never in the opening run or round a stack.
   */
  thermalOk(x: number, z: number, r: number): boolean {
    const L = this.layout;
    const d = L.coast(x, z);
    if (d > -(r + 12) || d < -(r + 70)) return false;
    if (L.cliffH(x, z) < 35 || L.nearRun(x, z, r + 40)) return false;
    return L.stacksNear(x, z, r + 20, this.stackScratch).length === 0;
  }

  get chunkCount(): number {
    return this.chunks.count;
  }

  get pending(): number {
    return this.chunks.pending;
  }

  dispose(): void {
    this.chunks.dispose();
    this.storm.dispose();
    resetSwell();
    for (const mesh of [this.lamps, this.beams]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.lamps.dispose();
    this.beams.dispose();
    mistUniforms.uMist.value = 0;
    mistUniforms.uMistFar.value = 0;
    mistUniforms.uMistColor.value.copy(WHITE);
  }
}
