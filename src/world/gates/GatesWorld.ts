import * as THREE from 'three';
import { Config } from '../../core/Config';
import { expDecay, smoothstep } from '../../core/math';
import type { World } from '../../levels/World';
import { type Air, type FlightState, NEUTRAL_AIR } from '../../player/FlightModel';
import { ChunkManager } from '../ChunkManager';
import type { DayCycle } from '../DayCycle';
import type { DestinationSource } from '../Destinations';
import type { DiscoveryDef } from '../Discoveries';
import { createChunkGeometry, type HeightField } from '../Terrain';
import { Airs, airUniforms, bakeAir, clearAir, OPEN, openRings } from './air';
import { gatesDestinations } from './destinations';
import { gatesFinds } from './finds';
import { GatesDecor, REFILL } from './GatesDecor';
import { type Gate, GatesLayout } from './GatesLayout';
import type { ChunkScatter } from './GatesScatter';
import { GatesSky } from './GatesSky';
import { GatesPlanner } from './GatesWisps';
import { Motes } from './Motes';
import { landMaterial } from './paint';
import { FROST, GLOW, REALMS, TIDE, worldsOf } from './realms';
import { Seas } from './Seas';
import { Ways } from './Ways';

const STEP = 1 / 60;
/** m a hill may stand higher in one world than in the plain land the chunks are measured by. */
const TALLER = 60;

/** A chunk of land, drawn once for each world that shows on it. */
function landGeometry(res: number): THREE.BufferGeometry {
  const g = createChunkGeometry(res);
  for (let r = 0; r < REALMS; r++) g.addGroup(0, Infinity, r);
  return g;
}

/**
 * Worlds Ajar as a World: four worlds over the same hills, and rings of stone that lead from
 * each into the next. Which world a pixel shows is settled in the shaders (`WAYS`), which one
 * the bird is in by `Ways`; this keeps the two in step, draws only the worlds that show, and
 * passes on each crossing to the light, the air and the sound.
 */
export class GatesWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: GatesLayout;
  readonly ways: Ways;
  readonly planner: GatesPlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  readonly skimColor = new THREE.Color();
  readonly haze = { near: 200, far: 900 };
  /** The air of the world the bird is in (eased from the last one's). */
  readonly air: Air = { ...NEUTRAL_AIR };
  readonly ambience = 'worlds';
  sling = 0;
  bloom = 0;
  /** The world just opened; 4 when it closed a round of all four. */
  bloomKind = 0;
  private readonly chunks: ChunkManager<ChunkScatter>;
  private readonly decor: GatesDecor;
  private readonly seas = new Seas();
  private readonly sky = new GatesSky();
  private readonly motes = new Motes();
  private readonly airs = new Airs();
  private readonly noise: THREE.DataTexture;
  /** The land's materials for each set of worlds (as bits) a chunk may show. */
  private readonly sets: THREE.Material[][] = [];
  private readonly none = new THREE.MeshBasicMaterial({ visible: false });
  private readonly open: Gate[] = [];
  private readonly eyeAt = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly view = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere();

  constructor(seed: number) {
    const L = (this.layout = new GatesLayout(seed));
    this.noise = bakeAir(seed);
    this.ways = new Ways(L);
    this.field = {
      height: (x, z) => L.height(x, z),
      forest: (x, z) => L.grove(x, z),
      tint: () => 0,
    };
    this.planner = new GatesPlanner(L);
    this.discoveries = gatesFinds(L, this.ways);
    this.destinations = gatesDestinations(L);
    this.decor = new GatesDecor(L);
    const lands = Array.from({ length: REALMS }, (_, r) => landMaterial(r));
    this.none.userData.cloudShadow = true;
    for (let bits = 0; bits < 1 << REALMS; bits++)
      this.sets.push(lands.map((m, r) => (bits & (1 << r) ? m : this.none)));
    this.chunks = new ChunkManager<ChunkScatter>(this.field, {
      decor: this.decor,
      material: lands,
      createGeometry: landGeometry,
      color: (f, x, _y, z, _s, out) => out.setRGB(f.forest(x, z), 0, 0),
      fillExtra: (g) => {
        if (g.boundingSphere) g.boundingSphere.radius += TALLER;
      },
      refresh: () => REFILL,
    });
    this.group.add(this.chunks.group, this.seas.group, this.sky.mesh, this.motes.mesh);
  }

  flightGround(x: number, z: number): number {
    return this.layout.ground(this.ways.realm, x, z);
  }

  surfaceBelow(x: number, _y: number, z: number): number {
    return this.layout.surface(this.ways.realm, x, z);
  }

  /** (A ribbon may lead on into any of them.) */
  wispFloor(x: number, z: number): number {
    return this.layout.highest(x, z);
  }

  prime(px: number, pz: number): void {
    this.chunks.prime(px, pz);
    this.airs.snap();
  }

  update(px: number, pz: number): void {
    this.chunks.update(px, pz);
  }

  assist(): void {}

  /** One step: keeps the bird off a ring's stone, and sees whether it went through. */
  collide(s: FlightState): number {
    const W = this.ways;
    W.guide(s, STEP);
    W.step(s.x, s.y, s.z);
    const K = Config.gates;
    const A = this.air;
    const k = expDecay(1.2, STEP);
    A.gravity += ((W.realm === GLOW ? K.glowWeight : 1) - A.gravity) * k;
    A.lift += ((W.realm === GLOW ? K.glowLift : 1) - A.lift) * k;
    A.bleed += ((W.realm === FROST ? K.frostBleed : 1) - A.bleed) * k;
    A.speed += ((W.realm === TIDE ? K.tideSpeed : 0) - A.speed) * k;
    if (W.through) {
      const round = W.run % K.round === 0;
      this.sling = round ? 1 : K.push;
      this.bloom = 1;
      this.bloomKind = round ? REALMS : W.realm;
    }
    // Nothing here is solid.
    return 0;
  }

  /** The eye goes by a ring on the same side of its stone as the bird. */
  pushPoint(p: { x: number; y: number; z: number }): void {
    this.ways.keep(p);
  }

  thermalOk(x: number, z: number, r: number): boolean {
    const L = this.layout;
    return L.height(x, z) > 4 && L.gateDist(x, z, 120 + r) > 95 + r && !L.villageNear(x, z, 80 + r);
  }

  /** The time of year the music goes by is the world the bird is in. */
  get season(): number {
    return this.ways.realm / REALMS;
  }

  eye(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.eyeAt.copy(camera.position);
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.view);
  }

  frame(dt: number, time: number, day: DayCycle): void {
    const K = Config.gates;
    const u = airUniforms;
    const E = this.eyeAt;
    const draw = Config.render.drawDistance;
    this.airs.frame(dt, this.ways.realm, day);
    this.skimColor.copy(day.palette.hemiGround).lerp(day.palette.sun, 0.4);
    const here = this.ways.from(E.x, E.y, E.z);
    this.haze.near = draw * K.hazeNear;
    this.haze.far = draw * 0.95;
    u.uTime.value = time;
    u.uHere.value = here;
    u.uHaze.value.set(this.haze.near, this.haze.far);
    u.uLamps.value = K.lamps;
    u.uTideClear.value = K.tide;
    u.uFilm.value = K.film;
    u.uCast.value = smoothstep(8, 45, this.ways.toOpening());

    // The rings the eye sees through: the nearest of those in view. Any more are closed panes.
    const open = this.open;
    open.length = 0;
    let show = K.show * draw;
    for (const g of this.decor.rings) {
      const d = Math.hypot(g.x - E.x, g.y - E.y, g.z - E.z);
      if (d > show) continue;
      this.ball.center.set(g.x, g.y, g.z);
      this.ball.radius = g.r + 1;
      if (!this.frustum.intersectsSphere(this.ball)) continue;
      // (They come nearest first.)
      if (open.length === OPEN) {
        show = d;
        break;
      }
      open.push(g);
    }
    const n = open.length;
    this.decor.films.show.value = show;
    openRings(open, n, E);

    // Which worlds each chunk of land shows, and so which are drawn at all.
    let seen = 1 << here;
    const size = Config.world.chunkSize;
    for (const c of this.chunks.group.children) {
      if (!(c instanceof THREE.Mesh) || c.userData.lod === undefined) continue;
      const x = c.position.x + size / 2;
      const z = c.position.z + size / 2;
      const bits = worldsOf(open, n, here, E.x, E.y, E.z, x, 20, z, size * 0.72 + 30);
      c.material = this.sets[bits];
      seen |= bits;
    }
    this.seas.update(E.x, E.z, seen);
    this.decor.look(open, n, here, seen, E);
    this.motes.frame(dt);
  }

  get chunkCount(): number {
    return this.chunks.count;
  }

  get pending(): number {
    return this.chunks.pending;
  }

  dispose(): void {
    this.chunks.dispose();
    this.none.dispose();
    this.seas.dispose();
    this.sky.dispose();
    this.motes.dispose();
    this.noise.dispose();
    clearAir();
  }
}
