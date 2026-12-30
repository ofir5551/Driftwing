import * as THREE from 'three';
import { Config } from '../../core/Config';
import { clamp, smoothstep } from '../../core/math';
import type { World } from '../../levels/World';
import type { FlightInput, FlightState } from '../../player/FlightModel';
import type { DayCycle } from '../DayCycle';
import type { DestinationSource } from '../Destinations';
import type { DiscoveryDef } from '../Discoveries';
import type { HeightField } from '../Terrain';
import { Blossoms } from './Blossoms';
import { CraneFlock } from './CraneFlock';
import { paperDestinations } from './destinations';
import { Drops } from './Drops';
import { paperFinds } from './finds';
import { Flowers } from './Flowers';
import { Land } from './Land';
import { foldLine, FRONTS, PaintTextures, paintUniforms } from './paint';
import { PaintMap } from './PaintMap';
import { PaperDecor } from './PaperDecor';
import { PaperLayout } from './PaperLayout';
import { PaperSky } from './PaperSky';
import { PaperWater } from './PaperWater';
import { PaperPlanner } from './PaperWisps';
import { FIRST_WASH, PIGMENTS } from './pigments';

const STEP = 1 / 60;
/** s the colours take to fade when a new flight lays out a fresh sheet. */
const FADE = 0.9;

/**
 * The Unpainted Valley as a World: a country folded from white paper, and a map of where it has
 * been painted (`PaintMap`) that everything in it reads. The bird is the brush: colour runs
 * under it, drops fly from its wings, and each giant flower it opens floods the land round it
 * and leaves its pigment on the bird. The paper paints its own sky, water and clouds.
 */
export class PaperWorld implements World {
  readonly group = new THREE.Group();
  readonly field: HeightField;
  readonly layout: PaperLayout;
  readonly flowers: Flowers;
  readonly paint: PaintMap;
  readonly planner: PaperPlanner;
  readonly discoveries: readonly DiscoveryDef[];
  readonly destinations: DestinationSource;
  /** A skim throws up scraps of paper. */
  readonly skimColor = new THREE.Color('#fff8ea');
  sling = 0;
  /** A flower burst just now (0..1, how near): the audio sounds it, and clears it. */
  bloom = 0;
  /** The pigment on the bird's wings (an index into PIGMENTS). */
  pigment = FIRST_WASH;
  private readonly textures: PaintTextures;
  private readonly land: Land;
  private readonly decor: PaperDecor;
  private readonly blossoms: Blossoms;
  private readonly cranes: CraneFlock;
  private readonly drops: Drops;
  private readonly sky = new PaperSky();
  private readonly water = new PaperWater();
  private readonly at = { x: 0, z: 0, yaw: 0 };
  private drip = 0;
  /** s left of the fade to a fresh sheet (0: none). */
  private fading = 0;

  constructor(seed: number) {
    const L = (this.layout = new PaperLayout(seed));
    const K = Config.paper;
    this.flowers = new Flowers(L);
    this.paint = new PaintMap(K.cells, K.cell);
    this.textures = new PaintTextures(this.paint, seed);
    this.field = {
      height: (x, z) => L.height(x, z),
      forest: (x, z) => L.grove(x, z),
      tint: () => 0,
    };
    this.planner = new PaperPlanner(L, this.flowers, () => this.freshSheet());
    this.discoveries = paperFinds(L, () => this.flowers.state(L.flower(0, 0)!)?.since ?? -1);
    this.destinations = paperDestinations(L, this.flowers);
    this.land = new Land(L);
    this.decor = new PaperDecor(L);
    this.blossoms = new Blossoms(L, this.flowers);
    this.cranes = new CraneFlock(L, this.flowers);
    this.drops = new Drops(L, this.paint);
    this.group.add(
      this.land.group,
      this.decor.group,
      this.blossoms.group,
      this.cranes.mesh,
      this.drops.group,
      this.water.mesh,
      this.sky.mesh,
    );
  }

  /** Play: the colours of the title's flight fade, and the valley is blank paper again. */
  private freshSheet(): void {
    if (this.paint.painted === 0 && this.flowers.awake.length === 0) return;
    this.flowers.reset();
    this.drops.clear();
    this.pigment = FIRST_WASH;
    this.fading = FADE;
  }

  flightGround(x: number, z: number): number {
    return this.layout.flightGround(x, z);
  }

  surfaceBelow(x: number, _y: number, z: number): number {
    return this.layout.surface(x, z);
  }

  /** Generic paths ride well over the flowers' crowns too. */
  wispFloor(x: number, z: number): number {
    return this.layout.flightGround(x, z);
  }

  prime(px: number, pz: number): void {
    this.land.update(px, pz, true);
    this.follow(px, pz, true);
  }

  update(px: number, pz: number): void {
    this.land.update(px, pz);
    this.follow(px, pz);
  }

  private follow(px: number, pz: number, force = false): void {
    this.decor.update(px, pz, this.land, force);
    this.blossoms.update(px, pz);
    this.water.update(px, pz);
  }

  bird(x: number, _y: number, z: number, yaw: number): void {
    this.at.x = x;
    this.at.z = z;
    this.at.yaw = yaw;
  }

  /** One step of the level's own business: flowers, brush and drops (it never steers the bird). */
  assist(s: FlightState, _input: FlightInput): void {
    const K = Config.paper;
    if (this.fading > 0) {
      this.fading -= STEP;
      if (this.fading > 0) return;
      this.fading = 0;
      this.paint.clear();
    }
    this.flowers.step(s, STEP);
    const f = this.flowers.burst;
    if (f) {
      this.paint.spread(f.x, f.z, K.wave, K.waveTime, K.waveBand, PIGMENTS[f.pigment].rgb);
      const d = Math.hypot(f.x - s.x, f.z - s.z);
      const near = 1 - smoothstep(60, 420, d);
      this.drops.burst(f.x, f.heart, f.z, f.pigment, 0.3 + 0.7 * near);
      this.bloom = Math.max(0.25, near);
      // The bird that opened it dips its wings in the colour.
      if (d < K.wake) {
        this.pigment = f.pigment;
        this.sling = 1;
      }
    }
    const rgb = PIGMENTS[this.pigment].rgb;
    const over = Math.max(0, s.y - Math.max(this.layout.height(s.x, s.z), 0));
    // From on high the colour spreads wider, and thins away toward the clouds.
    const rate = K.brushRate * (1 - 0.7 * smoothstep(120, 220, over));
    this.paint.brush(
      s.x,
      s.z,
      clamp(K.brush + over * K.brushHigh, K.brush, K.brushMax),
      rgb,
      rate,
      STEP,
    );
    if (s.flapped) this.drops.flap(s.x, s.y, s.z, s.yaw, s.speed, this.pigment);
    // Tricks throw it about: a roll flings it wide, a dive's pull-out splashes the land below.
    const tr = s.trick;
    if (tr.started === 'rollL' || tr.started === 'rollR')
      this.drops.roll(s.x, s.y, s.z, s.yaw, s.speed, this.pigment);
    if (tr.finished === 'dive') {
      const r = K.splash * (0.55 + 0.45 * clamp(tr.size / 1.6, 0, 1));
      this.paint.spread(s.x, s.z, r, 1.6, r * 0.4, rgb);
    }
    // Between beats a little still runs off the wingtips.
    this.drip -= STEP;
    if (this.drip <= 0) {
      this.drip = 0.22;
      const side = Math.random() < 0.5 ? 1 : -1;
      this.drops.drop(
        s.x + Math.cos(s.yaw) * side * 1.7,
        s.y,
        s.z - Math.sin(s.yaw) * side * 1.7,
        Math.sin(s.yaw) * s.speed * 0.85,
        0.5,
        Math.cos(s.yaw) * s.speed * 0.85,
        this.pigment,
        0.3,
      );
    }
    this.drops.step(STEP);
    this.paint.step(STEP);
  }

  /** A gathered wisp bursts into a little of the colour the bird carries. */
  wisp(x: number, z: number): void {
    if (this.fading > 0) return;
    const K = Config.paper;
    this.paint.spread(x, z, K.wispReach, 1.1, K.wispReach * 0.6, PIGMENTS[this.pigment].rgb);
  }

  collide(): number {
    return 0;
  }

  pushPoint(): void {}

  /** Thermals rise off the open meadows, clear of the flowers. */
  thermalOk(x: number, z: number, r: number): boolean {
    const L = this.layout;
    return L.height(x, z) > 3 && L.flowerDist(x, z) > 90 + r && !L.villageNear(x, z, 80 + r);
  }

  frame(dt: number, time: number, day: DayCycle): void {
    const K = Config.paper;
    const u = paintUniforms;
    const pal = day.palette;
    const dark = smoothstep(0.25, 0.9, pal.stars);
    this.paint.recenter(this.at.x, this.at.z);
    this.textures.update();
    u.uPaintAt.value.set(this.at.x, this.at.z);
    u.uPaintTime.value = time;
    u.uTint.value = K.tint;
    u.uShine.value = K.glow * dark;
    u.uPaintFade.value = this.fading > 0 ? this.fading / FADE : 1;
    foldLine.value = K.crease;
    // The two latest waves still running shine along their edge.
    let n = 0;
    const A = this.flowers.awake;
    for (let k = A.length - 1; k >= 0 && n < FRONTS; k--) {
      const w = A[k];
      const v = w.since / K.waveTime;
      if (v < 0 || v > 1) continue;
      const r = PaintMap.run(v) * (K.wave + K.waveBand) - K.waveBand * 0.45;
      const glow = K.front * (0.45 + 0.55 * dark) * smoothstep(0, 0.05, v) * (1 - v) ** 1.2;
      u.uFront.value[n].set(w.f.x, w.f.z, r, glow);
      const c = PIGMENTS[w.f.pigment].rgb;
      u.uFrontColor.value[n++].setRGB(
        0.2 + 0.8 * c[0] * c[0],
        0.2 + 0.8 * c[1] * c[1],
        0.2 + 0.8 * c[2] * c[2],
      );
    }
    for (; n < FRONTS; n++) u.uFront.value[n].set(0, 0, -1e4, 0);
    this.decor.frame(day);
    this.blossoms.frame(time, day);
    this.cranes.frame(this.at.x, this.at.z);
    this.drops.frame(dt, 1 - 0.35 * dark, this.at.x, this.at.z, this.at.yaw);
    this.sky.frame(day, this.at.x, this.at.z);
  }

  get chunkCount(): number {
    return this.land.pieces.length;
  }

  get pending(): number {
    return this.land.pending;
  }

  dispose(): void {
    this.land.dispose();
    this.decor.dispose();
    this.blossoms.dispose();
    this.cranes.dispose();
    this.drops.dispose();
    this.sky.dispose();
    this.water.dispose();
    this.textures.dispose();
  }
}
