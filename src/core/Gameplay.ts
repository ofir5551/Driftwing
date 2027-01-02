import * as THREE from 'three';
import { Config, QUALITY } from './Config';
import type { Game } from './Game';
import type { Turn } from '../levels/World';
import { Progress } from './Progress';
import { clamp, smoothstep } from './math';
import { BlobShadow } from '../fx/BlobShadow';
import { trickFamily, trickName, trickScale, type TrickKind } from '../player/Tricks';
import type { SpeciesDef } from '../player/Species';
import { Particles } from '../fx/Particles';
import { gust } from '../player/FlightModel';
import { Trails } from '../fx/Trails';
import type { TrailDef } from '../fx/TrailStyle';
import { Wind } from '../fx/Wind';
import { Hud } from '../ui/Hud';
import { Lanterns } from '../world/Lanterns';
import { Thermals } from '../world/Thermals';
import { Wisps } from '../world/Wisps';
import { DiscoveryTracker, type DiscoveryDef } from '../world/Discoveries';
import { Beacon } from '../world/Beacon';
import { Flock } from '../world/Flock';
import { LANTERN, PERCH_HEIGHT, Roost } from '../world/Roost';
import { DestinationTracker } from '../world/Destinations';
import { BeaconBearing, halfFovX } from '../world/beaconBearing';
import { BeaconHint } from '../ui/BeaconHint';
import { LANTERN_NOTES, NotePicker } from '../world/LanternNotes';
import { loadSeenNotes, saveSeenNotes } from './Settings';

const GOLD = new THREE.Color('#ffd27a');
const MOON = new THREE.Color('#a9e8ff');
const SPLASH = new THREE.Color('#eaf6ff');
const DUST = new THREE.Color('#e3cfa8');
const LEAF = new THREE.Color('#a6d17e');
const WHITE = new THREE.Color('#ffffff');
/** Rising air: cool and pale, never a beacon's warm light. */
const AIR = new THREE.Color('#e6f2ff');
/** Multiplier for cloud puffs in their own shade (a cool lilac, as the cloud sea's creases). */
const SHADE = new THREE.Color('#dedaf0');
const EMBER = new THREE.Color('#ff8a33');
const EMBER_HOT = new THREE.Color('#ffd27a');

/**
 * Gameplay layer on top of the flight sandbox: wisps, flow, thermals, lanterns and the
 * feedback that makes them feel good (particles, trails, wind, HUD).
 */
export class Gameplay {
  readonly progress = new Progress();
  readonly hud: Hud;
  readonly wisps: Wisps;
  readonly thermals: Thermals;
  /** The level's hidden finds (main.ts tells it which are already found). */
  readonly discoveries = new DiscoveryTracker();
  /** The flight's journeys: the destination ahead and those reached (main.ts restarts it). */
  readonly destinations = new DestinationTracker();
  private readonly beacon = new Beacon();
  /** Which way the beacon lies when it is out of view, and the edge glow that says so. */
  private readonly bearing = new BeaconBearing();
  private readonly hint: BeaconHint;
  private readonly camLocal = new THREE.Vector3();
  /** The birds gathered on the journeys (main.ts hands it the kept flock). */
  readonly flock = new Flock();
  private readonly roost = new Roost();
  /** Rising sparks round the cairn while its stray waits (accumulator). */
  private roostSpark = 0;
  private readonly lanterns = new Lanterns();
  /** What the lanterns hold; it remembers the notes shown lately, across flights. */
  private readonly notes = new NotePicker(LANTERN_NOTES, loadSeenNotes());
  private readonly glow = new Particles(2400, true);
  private readonly soft = new Particles(900, false);
  private readonly trails = new Trails();
  private readonly wind = new Wind();
  private readonly shadow = new BlobShadow();
  private readonly wispColor = new THREE.Color();
  /** The level's own wisp colour, parsed once per level (a hex string parse allocates). */
  private readonly levelWisp = new THREE.Color();
  private levelWispHex: string | undefined;
  private readonly vel = new THREE.Vector3();
  private readonly lanternTarget = new THREE.Vector3();
  private readonly tmp = new THREE.Color();
  private contactFx = 0;
  /** Seconds until the next puff of the wake churned up over a bird under the cloud. */
  private wakeTimer = 0;
  /** Puffs in the cloud's shade (lilac), mixed in so the churned cloud reads as heaped. */
  private readonly cloudShade = new THREE.Color();
  /** Embers owed but not yet shed (a fractional count carried between frames). */
  private emberDebt = 0;
  /** Swallow water-skim spray owed (a fractional count carried between frames). */
  private skimWakeDebt = 0;
  private skimSide = 1;
  /** Tracks dive-bomb pull-out edge so Phoenix emits an ember flare once per pull-out. */
  private wasPulling = false;
  /** Last species synced to wisps.magnetScale / progress.graceScale. */
  private syncedSpecies: SpeciesDef | null = null;
  /** Lowest trail opacity, so the Aviary can show the trail on a lazy glide (0 in play). */
  trailPreview = 0;
  /** Rising sparks round a lantern still to reach (bound once: no per-frame closure). */
  private readonly lanternSpark = (x: number, y: number, z: number): void =>
    this.glow.emit(x, y, z, 0, 4 + Math.random() * 3, 0, 2.4, 1.5, GOLD, -0.5, 0.3);
  /** What the blob shadow lands on: roofs and decks below the bird, else the ground. */
  private readonly shadowGround: (x: number, z: number) => number;

  constructor(
    private readonly game: Game,
    ui: HTMLElement,
  ) {
    this.hud = new Hud(ui);
    this.hint = new BeaconHint(ui);
    this.shadowGround = (x, z) => game.world.surfaceBelow(x, game.pose.y, z);
    this.thermals = new Thermals(
      (x, z) => game.field.height(x, z),
      (x, z, r) => game.world.thermalOk(x, z, r),
    );
    this.wisps = new Wisps(
      Config.world.seed,
      (x, z) => game.world.wispFloor(x, z),
      (x, z, r) => this.thermals.nearest(x, z, r),
    );
    this.wisps.planner = game.world.planner;
    this.thermals.setLook(game.world.updraft ?? null);
    game.setThermalSource((x, y, z) => this.thermals.lift(x, y, z));
    game.scene.add(
      this.wisps.mesh,
      this.thermals.group,
      this.lanterns.group,
      this.glow.points,
      this.soft.points,
      this.trails.group,
      this.wind.mesh,
      this.shadow.mesh,
      this.beacon.mesh,
      this.flock.mesh,
      this.roost.group,
    );
    this.thermals.update(game.flight.x, game.flight.z);
    this.discoveries.setLevel(game.world.discoveries);
    this.destinations.setSource(game.world.destinations ?? null);
    this.syncSpecies();

    game.onStep((dt) => this.step(dt));
    game.onFrame((dt, time) => this.frame(dt, time));
    game.events.on('contact', (e) => this.onContact(e.kind, e.x, e.y, e.z, e.strength));
    game.events.on('level', () => this.onLevel());
    game.events.on('turn', (e) => this.onTurn(e.turn));
    this.wrap();
    this.hud.setPale(game.level.pale ?? false);
    game.events.on('flap', () => {
      this.flock.flap();
      if (this.game.species.tuning.embers > 0) this.emitEmberBurst(14, 1.4, 4.5);
    });
    game.events.on('cloud', (e) =>
      e.water
        ? this.onWaterDive(e.inside, e.x, e.z, e.strength)
        : this.onCloud(e.inside, e.x, e.z, e.strength),
    );
  }

  /**
   * A burning bird (the Phoenix) sheds embers from behind its body. Each leaves with most of the
   * bird's velocity and light drag, so the embers fall back gently into a glowing wake and burn
   * out before they reach the camera; left standing in the world, the camera (6 m back, at 40
   * m/s) flew through them and they ballooned into blurs at the lens.
   */
  private shedEmbers(
    dt: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    density: number,
  ): void {
    const rate = this.game.species.tuning.embers;
    if (rate <= 0 || this.game.mode === 'paused') return;
    this.emberDebt += rate * density * dt;
    const bx = -Math.sin(yaw);
    const bz = -Math.cos(yaw);
    while (this.emberDebt >= 1) {
      this.emberDebt -= 1;
      const back = 0.8 + Math.random() * 1.6;
      const side = (Math.random() - 0.5) * 1.6;
      this.tmp.copy(EMBER).lerp(EMBER_HOT, Math.random());
      const v = this.vel;
      const carry = Config.species.phoenix.emberCarry;
      this.glow.emit(
        x + bx * back - bz * side,
        y + (Math.random() - 0.5) * 0.6,
        z + bz * back + bx * side,
        v.x * carry + (Math.random() - 0.5) * 1.5,
        v.y * carry + 0.8 + Math.random() * 1.2,
        v.z * carry + (Math.random() - 0.5) * 1.5,
        0.5 + Math.random() * 0.4,
        0.45 + Math.random() * 0.35,
        this.tmp,
        -1.2,
        0.25,
      );
    }
  }

  /** The wingtip trail's style (the Aviary). */
  setTrail(style: TrailDef): void {
    this.trails.setStyle(style);
  }

  /** Sync species-specific gameplay tuning (magnet reach, flow grace) with the active bird. */
  syncSpecies(): void {
    const sp = this.game.species;
    this.syncedSpecies = sp;
    this.wisps.magnetScale = sp.tuning.magnet;
    this.progress.graceScale = sp.tuning.flowGrace;
  }

  /**
   * A flare of embers kicked off by a Phoenix flap, barrel roll, or dive pull-out. Carries most
   * of the bird's velocity (like `shedEmbers`) so embers frame the bird instead of flying into
   * the chase camera's lens.
   */
  private emitEmberBurst(count: number, spread: number, speed: number): void {
    const s = this.game.flight;
    const n = Math.max(1, Math.round(count * this.glow.density));
    const cp = Math.cos(s.pitch);
    const carry = Config.species.phoenix.emberCarry * 0.88;
    const vx = Math.sin(s.yaw) * cp * s.speed * carry;
    const vy = Math.sin(s.pitch) * s.speed * carry;
    const vz = Math.cos(s.yaw) * cp * s.speed * carry;
    const bx = -Math.sin(s.yaw);
    const bz = -Math.cos(s.yaw);
    for (let i = 0; i < n; i++) {
      let dx = Math.random() * 2 - 1;
      let dy = Math.random() * 2 - 1;
      let dz = Math.random() * 2 - 1;
      const l = Math.hypot(dx, dy, dz) || 1;
      const sp = speed * (0.45 + Math.random() * 0.65);
      dx = (dx / l) * sp;
      dy = (dy / l) * sp;
      dz = (dz / l) * sp;
      this.tmp.copy(EMBER).lerp(EMBER_HOT, Math.random());
      this.glow.emit(
        s.x + bx * (0.6 + Math.random() * 0.9) + (Math.random() - 0.5) * spread,
        s.y + (Math.random() - 0.5) * (spread * 0.5),
        s.z + bz * (0.6 + Math.random() * 0.9) + (Math.random() - 0.5) * spread,
        vx + dx,
        vy + dy + 1.2,
        vz + dz,
        0.55 + Math.random() * 0.45,
        0.5 + Math.random() * 0.45,
        this.tmp,
        -1.4,
        0.35,
      );
    }
  }

  /**
   * Kingfisher bursting out of soft cloud or deep water with its emerge boost: an energetic
   * plume of droplets or mist streaming forward and skyward.
   */
  private onEmerge(): void {
    const g = this.game;
    const s = g.flight;
    const sea = Config.world.waterLevel;
    const water = g.flightGround(s.x, s.z) < sea;
    const col = water ? SPLASH : (g.world.softColor ?? WHITE);
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    const n = Math.max(1, Math.round(28 * this.soft.density));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.3;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const out = 2.5 + Math.random() * 5;
      const carry = 0.28 + Math.random() * 0.32;
      this.soft.emit(
        s.x + ca * 1.1,
        water ? Math.max(sea + 0.3, s.y - 0.5) : s.y - 0.6,
        s.z + sa * 1.1,
        fx * s.speed * carry + ca * out,
        (water ? 5.5 : 4.5) + Math.random() * 6,
        fz * s.speed * carry + sa * out,
        water ? 0.7 + Math.random() * 0.45 : 1 + Math.random() * 0.6,
        water ? 0.4 + Math.random() * 0.45 : 1.4 + Math.random() * 1.4,
        col,
        water ? 11 : -0.6,
        water ? 0.45 : 1.3,
      );
    }
    const gn = Math.max(1, Math.round(14 * this.glow.density));
    for (let i = 0; i < gn; i++) {
      const a = Math.random() * Math.PI * 2;
      const out = 2 + Math.random() * 4;
      this.glow.emit(
        s.x + Math.cos(a) * 0.9,
        s.y,
        s.z + Math.sin(a) * 0.9,
        fx * s.speed * 0.4 + Math.cos(a) * out,
        4 + Math.random() * 5,
        fz * s.speed * 0.4 + Math.sin(a) * out,
        0.55 + Math.random() * 0.35,
        0.35 + Math.random() * 0.25,
        water ? SPLASH : AIR,
        water ? 7 : -1.5,
        0.6,
      );
    }
  }

  /**
   * Kestrel's rising corkscrew barrel roll: an upward ring of airy motes spinning in the roll's
   * direction as the bird climbs.
   */
  private onRollLift(dir: 1 | -1): void {
    const s = this.game.flight;
    const cp = Math.cos(s.pitch);
    const carry = 0.5;
    const vx = Math.sin(s.yaw) * cp * s.speed * carry;
    const vy = Math.sin(s.pitch) * s.speed * carry;
    const vz = Math.cos(s.yaw) * cp * s.speed * carry;
    const n = Math.max(1, Math.round(20 * this.soft.density));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const r = 1.1 + Math.random() * 0.7;
      this.soft.emit(
        s.x + ca * r,
        s.y - 0.5 + (Math.random() - 0.5) * 0.4,
        s.z + sa * r,
        vx + (-sa * dir * 3.8 + ca * 2.4),
        vy + 4.5 + Math.random() * 3.5,
        vz + (ca * dir * 3.8 + sa * 2.4),
        0.85 + Math.random() * 0.4,
        0.55 + Math.random() * 0.4,
        AIR,
        -5,
        0.9,
      );
    }
    const gn = Math.max(1, Math.round(10 * this.glow.density));
    for (let i = 0; i < gn; i++) {
      const a = (i / gn) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      this.glow.emit(
        s.x + ca * 1.2,
        s.y - 0.2,
        s.z + sa * 1.2,
        vx + (-sa * dir * 3 + ca * 1.6),
        vy + 5.5 + Math.random() * 3,
        vz + (ca * dir * 3 + sa * 1.6),
        0.7 + Math.random() * 0.35,
        0.35 + Math.random() * 0.2,
        AIR,
        -4,
        0.8,
      );
    }
  }

  /**
   * Swallow water-skim wake: light mist and spray trailing off the wings across the water
   * surface while the speed cushion is accelerating the bird.
   */
  private frameSkimWake(dt: number, density: number): void {
    const g = this.game;
    const skim = g.flight.waterSkimming;
    if (skim <= 0.05 || dt <= 0) {
      this.skimWakeDebt = 0;
      return;
    }
    this.skimWakeDebt = Math.min(16, this.skimWakeDebt + (22 + 34 * skim) * density * dt);
    const pose = g.pose;
    const sea = Config.world.waterLevel;
    const fx = Math.sin(pose.yaw);
    const fz = Math.cos(pose.yaw);
    const rx = -fz;
    const rz = fx;
    while (this.skimWakeDebt >= 1) {
      this.skimWakeDebt -= 1;
      this.skimSide = -this.skimSide;
      const side = this.skimSide * (0.85 + Math.random() * 1.1);
      const back = 0.6 + Math.random() * 1.3;
      const spray = Math.random() < 0.55;
      const out = (1.2 + skim * 1.8) * (spray ? 1 : 0.7);
      this.soft.emit(
        pose.x - fx * back + rx * side,
        sea + 0.18 + Math.random() * 0.3,
        pose.z - fz * back + rz * side,
        rx * this.skimSide * out + fx * pose.speed * 0.18 + (Math.random() - 0.5) * 1.2,
        spray ? 2.2 + Math.random() * (2.6 + skim * 1.8) : 0.9 + Math.random() * 1.4,
        rz * this.skimSide * out + fz * pose.speed * 0.18 + (Math.random() - 0.5) * 1.2,
        spray ? 0.55 + Math.random() * 0.35 : 0.8 + Math.random() * 0.5,
        spray ? 0.32 + Math.random() * 0.3 : 0.75 + Math.random() * 0.55,
        SPLASH,
        spray ? 9.5 : 0.6,
        spray ? 0.55 : 1.1,
      );
    }
  }

  /** A new flight: the old journey ends; the first beacon of this one rises shortly. */
  newFlight(): void {
    this.destinations.restart();
    this.wisps.planner?.newFlight?.();
    this.endFlight();
  }

  /** The flight is over (Rest, the title): the beacon goes out and the ribbons wander freely. */
  endFlight(): void {
    this.beacon.hide();
    this.roost.hide();
    this.flock.clearPerch();
    this.wisps.setGoal(null);
  }

  /** The wisps' daytime colour: the level's own, else gold. */
  private levelWispColor(hex: string | undefined): THREE.Color {
    if (!hex) return GOLD;
    if (hex !== this.levelWispHex) {
      this.levelWisp.set(hex);
      this.levelWispHex = hex;
    }
    return this.levelWisp;
  }

  /** A level that bends space bends these too (a lantern lit since is new: asked every frame). */
  private wrap(): void {
    const w = this.game.world;
    this.beacon.bends = w.wrap !== undefined;
    if (!w.wrap) return;
    w.wrap(this.wisps.mesh);
    w.wrap(this.thermals.group);
    w.wrap(this.lanterns.group);
    w.wrap(this.glow.points);
    w.wrap(this.soft.points);
    w.wrap(this.beacon.mesh);
    w.wrap(this.flock.mesh);
    w.wrap(this.roost.group);
  }

  /** The world turned over: everything in the air round the bird goes with it. */
  private onTurn(t: Turn): void {
    this.wisps.turn(t);
    this.glow.turn(t);
    this.soft.turn(t);
    this.trails.turn(t);
    this.flock.turn(t);
    this.lanterns.wrap(this.game.flight.x, t.around);
  }

  /** New level: clear the old world's wisps, thermals and lanterns; the path restarts at the bird. */
  private onLevel(): void {
    const g = this.game;
    this.hud.setPale(g.level.pale ?? false);
    this.wisps.reset();
    this.wisps.planner = g.world.planner;
    this.wisps.setGoal(null);
    this.thermals.reset();
    this.thermals.setLook(g.world.updraft ?? null);
    this.thermals.update(g.flight.x, g.flight.z);
    this.lanterns.reset();
    this.discoveries.setLevel(g.world.discoveries);
    this.destinations.setSource(g.world.destinations ?? null);
    this.beacon.hide();
    this.roost.hide();
    this.flock.clearPerch();
    this.flock.snap();
    this.flock.dry();
    g.autopilotTarget = null;
  }

  private step(dt: number): void {
    const g = this.game;
    const s = g.flight;
    if (this.syncedSpecies !== g.species) this.syncSpecies();
    this.thermals.update(s.x, s.z);
    if (s.updrafted) this.updraft();
    if (s.emerged) this.onEmerge();
    if (g.world.sling) this.slung(g.world.sling);
    // In the menu the bot keeps collecting for the backdrop, but it doesn't score.
    const scoring = g.mode === 'playing';
    this.wisps.update(dt, s.x, s.y, s.z, s.yaw, (w) => {
      this.glow.burst(14, w.x, w.y, w.z, 7, 0.8, 0.45, this.wispColor, 0, 1);
      g.world.wisp?.(w.x, w.z);
      if (!scoring) return;
      const { lantern } = this.progress.collect();
      const p = this.progress;
      g.events.emit('wisp', {
        x: w.x,
        y: w.y,
        z: w.z,
        count: p.count,
        flow: p.flow,
        chain: p.chain,
      });
      this.hud.pulse();
      if (lantern) this.lightLantern();
    });
    if (scoring) this.progress.update(dt);
    const tr = s.trick;
    if (tr.started) {
      g.events.emit('trickStart', { kind: tr.started, x: s.x, y: s.y, z: s.z });
      if (tr.started === 'rollL' || tr.started === 'rollR') {
        if (s.tune.rollLift > 0) this.onRollLift(tr.started === 'rollR' ? 1 : -1);
        if (g.species.tuning.embers > 0) this.emitEmberBurst(20, 1.6, 6.5);
      }
    }
    const pulling = tr.kind === 'dive' && tr.pulling;
    if (pulling && !this.wasPulling && g.species.tuning.embers > 0)
      this.emitEmberBurst(24, 1.8, 7.5);
    this.wasPulling = pulling;
    // Live multiplier through the stoop and the pull-out (stoop freezes once pulling).
    if (scoring && tr.kind === 'dive') this.hud.stoop(trickScale('dive', tr.stoop));
    if (tr.finished) this.landTrick(tr.finished, tr.size, scoring);
    if (scoring) {
      const orb = this.lanterns.reach(s.x, s.y, s.z);
      if (orb) this.reachLantern(orb.x, orb.y, orb.z);
      const find = this.discoveries.step(dt, s.x, s.y, s.z, g.day.palette.stars);
      if (find) this.discover(find);
      const change = this.destinations.step(dt, s.x, s.y, s.z, s.yaw);
      if (change === 'set') this.beginJourney();
      else if (change === 'arrived') this.arrive();
    }
    // The bot prefers a lantern still to reach over the wisps (lanterns only light while scoring).
    const lantern = scoring ? this.lanterns.pending(s.x, s.z, Config.lantern.guide) : null;
    if (lantern) {
      this.lanternTarget.set(lantern.x, Math.max(s.y, lantern.y + 20), lantern.z);
      g.autopilotTarget = this.lanternTarget;
    } else {
      g.autopilotTarget = this.wisps.nextTarget(s.x, s.z, s.yaw);
    }
  }

  /** A small moon's pull swung the bird round and let it go: light streams off it as it flies. */
  private slung(strength: number): void {
    const g = this.game;
    const s = g.flight;
    g.world.sling = 0;
    this.glow.burst(
      Math.round(20 + 30 * strength),
      s.x,
      s.y,
      s.z,
      9,
      1.5,
      0.8,
      this.wispColor,
      0,
      0,
    );
    this.hud.pulse();
    g.events.emit('updraft', { x: s.x, y: s.y, z: s.z });
  }

  /** A thermal caught the bird: motes sweep up round it as it is launched. */
  private updraft(): void {
    const g = this.game;
    const s = g.flight;
    const big = s.tune.thermal > 1.2;
    this.soft.burst(
      big ? 40 : 26,
      s.x,
      s.y - 4,
      s.z,
      big ? 12 : 9,
      big ? 2.1 : 1.6,
      big ? 0.9 : 0.7,
      AIR,
      big ? -18 : -14,
      big ? 18 : 12,
    );
    this.glow.burst(
      big ? 28 : 18,
      s.x,
      s.y,
      s.z,
      big ? 8 : 6,
      big ? 1.6 : 1.2,
      big ? 0.55 : 0.45,
      AIR,
      big ? -14 : -10,
      big ? 13 : 8,
    );
    if (big) {
      // Taller swirling air helix so the Crane's 1.8x thermal launch reads unmistakably.
      const n = Math.max(1, Math.round(28 * this.soft.density));
      for (let i = 0; i < n; i++) {
        const u = i / n;
        const a = u * Math.PI * 4;
        const r = 2.4 + u * 3.8;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const swirl = 7 + u * 5;
        this.soft.emit(
          s.x + ca * r,
          s.y - 5 + u * 10,
          s.z + sa * r,
          -sa * swirl + ca * 2,
          14 + u * 12,
          ca * swirl + sa * 2,
          1.7 + Math.random() * 0.7,
          0.85 + Math.random() * 0.6,
          AIR,
          -16,
          0.6,
        );
        if (i % 2 === 0)
          this.glow.emit(
            s.x + ca * (r * 0.75),
            s.y - 3 + u * 8,
            s.z + sa * (r * 0.75),
            -sa * (swirl * 0.8),
            12 + u * 10,
            ca * (swirl * 0.8),
            1.4 + Math.random() * 0.5,
            0.45 + Math.random() * 0.3,
            AIR,
            -12,
            0.5,
          );
      }
    }
    g.events.emit('updraft', { x: s.x, y: s.y, z: s.z });
  }

  /** Flew through a lit lantern: full flow, a bonus, a surge of speed and lift, and a flare. */
  private reachLantern(x: number, y: number, z: number): void {
    const g = this.game;
    const s = g.flight;
    const points = this.progress.reachLantern();
    const c = Config.lantern;
    gust(s, c.boost, c.lift);
    this.glow.burst(50, s.x, s.y, s.z, 14, 1.4, 1.6, GOLD, -1, 4);
    this.glow.burst(40, x, y + 30, z, 20, 2.4, 2, WHITE, -2, 10);
    g.composer.flash = 0.45;
    // Light and a bell say it: the points go to the score, not the screen. The words are the
    // lantern's note (Eden keeps a quiet "Lantern reached").
    if (g.level.lanternNotes ?? true) {
      const L = Config.lantern;
      const note = this.notes.pick(L.noteGap, L.noteRare, Math.random);
      this.hud.note(note.text, L.noteSeconds, note.by);
      saveSeenNotes(this.notes.seen);
    } else {
      this.hud.trick('Lantern reached', 0);
    }
    this.hud.pulse();
    g.events.emit('lanternReached', { x, y, z, points });
  }

  /** A beacon rises over the next destination, and the ribbons start leaning toward it. */
  private beginJourney(): void {
    const g = this.game;
    const d = this.destinations.current!;
    this.beacon.show(d.x, d.y, d.z, d.beacon);
    const r = d.roost;
    if (r) {
      this.roost.show(r.x, r.y, r.z, r.yaw);
      this.flock.perchAt(r.x, r.y + PERCH_HEIGHT, r.z, r.yaw, d.tint);
    } else {
      this.roost.hide();
      this.flock.clearPerch();
    }
    this.wisps.setGoal(d.route);
    const first = this.destinations.reachedNames.length === 0;
    // Words only for where it leads; the column of light says the rest.
    this.hud.notice(first ? `A beacon rises over ${d.name}` : `Onward to ${d.name}`);
    g.events.emit('destination', { name: d.name, x: d.x, y: d.y, z: d.z, first });
  }

  /** Reached the journey's end: the beacon flares, light and a surge, and its name. */
  private arrive(): void {
    const g = this.game;
    const s = g.flight;
    const d = this.destinations.last!;
    const K = Config.destinations;
    this.beacon.arrive();
    this.wisps.setGoal(null);
    // The stray takes off from its cairn and joins (a puff of feathers as it goes). No cairn:
    // no bird joins (tint -1).
    const r = d.roost;
    const tint = r ? this.flock.join(s.x, s.y, s.z) : -1;
    if (r) this.soft.burst(10, r.x, r.y + PERCH_HEIGHT, r.z, 3, 0.9, 0.5, WHITE, -1, 1.5);
    gust(s, K.boost, K.lift);
    this.glow.burst(70, s.x, s.y, s.z, 16, 1.8, 2, GOLD, -0.8, 5);
    this.glow.burst(50, d.x, s.y + 20, d.z, 26, 2.8, 2.4, WHITE, 2, 12);
    g.composer.flash = Math.max(g.composer.flash, K.flash);
    this.progress.flow = 1;
    this.hud.toast(d.message ?? `${d.name} reached`, 3.5);
    this.hud.pulse();
    g.world.arrived?.(d.id);
    g.events.emit('arrival', { id: d.id, name: d.name, x: s.x, y: s.y, z: s.z, tint });
  }

  /** A hidden find: no words in flight (the Rest card names it), just light and a chime. */
  private discover(d: DiscoveryDef): void {
    const g = this.game;
    const s = g.flight;
    this.glow.burst(40, s.x, s.y, s.z, 10, 1.6, 1.8, GOLD, -0.6, 3);
    this.glow.burst(24, s.x, s.y + 6, s.z, 14, 2.2, 1.4, WHITE, 1.5, 5);
    g.composer.flash = Math.max(g.composer.flash, Config.discoveries.flash);
    this.hud.pulse();
    g.events.emit('discovery', { id: d.id, name: d.name, x: s.x, y: s.y, z: s.z });
  }

  private landTrick(kind: TrickKind, size: number, scoring: boolean): void {
    const g = this.game;
    const s = g.flight;
    this.glow.burst(16, s.x, s.y, s.z, 6, 0.9, 0.7, this.wispColor);
    if (g.species.tuning.embers > 0) this.emitEmberBurst(22, 1.8, 7);
    if (!scoring) return;
    const { points } = this.progress.trick(trickFamily(kind), trickScale(kind, size));
    this.hud.trick(trickName(kind, size), points);
    this.hud.pulse();
    g.events.emit('trick', { kind, size, points });
  }

  private lightLantern(): void {
    const g = this.game;
    const s = g.flight;
    // Ahead and a little to the side: it rises in view, and reaching it is a gentle turn away
    // from the wisp path, so it's a choice rather than something flown through by accident.
    const side = Math.random() < 0.5 ? -1 : 1;
    const a = s.yaw + side * 0.16;
    const x = s.x + Math.sin(a) * 170;
    const z = s.z + Math.cos(a) * 170;
    const orb = this.lanterns.ignite(x, g.world.surfaceBelow(x, Infinity, z), z);
    this.glow.burst(60, orb.x, orb.y, orb.z, 16, 2.2, 2.2, GOLD, -2, 6);
    this.glow.burst(30, orb.x, orb.y + 20, orb.z, 24, 2.6, 1.6, WHITE, 3, 8);
    g.composer.flash = 0.6;
    const n = this.progress.lanterns;
    // The first one says what lanterns are for; after that the sparks and beam say it.
    if (n === 1)
      this.hud.toast(
        (g.level.lanternNotes ?? true)
          ? 'A lantern awakens: something waits inside'
          : 'A lantern awakens: fly through its light',
      );
    g.events.emit('lantern', { x: orb.x, y: orb.y, z: orb.z, index: n });
  }

  private onContact(
    kind: 'ground' | 'water',
    x: number,
    y: number,
    z: number,
    strength: number,
  ): void {
    if (this.contactFx > 0) return;
    this.contactFx = 0.08;
    const g = this.game;
    const n = 5 + Math.min(14, strength * 1.5);
    if (kind === 'water') {
      const sy = Config.world.waterLevel + 0.2;
      for (let i = 0; i < n * this.soft.density; i++)
        this.soft.emit(
          x + (Math.random() - 0.5) * 2,
          sy,
          z + (Math.random() - 0.5) * 2,
          (Math.random() - 0.5) * 5,
          4 + Math.random() * 5,
          (Math.random() - 0.5) * 5,
          0.9,
          0.55,
          SPLASH,
          12,
          0.5,
        );
    } else {
      const ground = g.field.height(x, z);
      const leafy = g.flightGround(x, z) - ground > 2;
      const col = leafy ? LEAF : (g.world.skimColor ?? DUST);
      for (let i = 0; i < n * this.soft.density; i++)
        this.soft.emit(
          x + (Math.random() - 0.5) * 3,
          y - 1,
          z + (Math.random() - 0.5) * 3,
          (Math.random() - 0.5) * 4,
          1 + Math.random() * 2,
          (Math.random() - 0.5) * 4,
          1.4,
          leafy ? 0.35 : 1.4,
          col,
          leafy ? 2 : -0.3,
          1.2,
        );
    }
  }

  /**
   * Plunging into the cloud throws a crown of cloud up round the hole and out across the tops;
   * bursting out, vapour streams off the bird and trails it up into the air.
   */
  private onCloud(inside: boolean, x: number, z: number, strength: number): void {
    const g = this.game;
    if (g.world.softSparks) return this.onGlow(g.world.softSparks, strength);
    const col = g.world.softColor ?? WHITE;
    const shade = this.cloudShade.copy(col).multiply(SHADE);
    // Puffs sit a little over the tops: a flat sprite crossing the cloud's surface is cut sharp.
    const top = g.flightGround(x, z) + 1.2;
    const k = Math.min(1, 0.4 + strength / 18);
    const n = Math.round((14 + 22 * k) * this.soft.density);
    const s = g.flight;
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      if (inside) {
        // A ring rolling outward low over the tops, and a few thrown higher from the hole.
        const out = 3 + Math.random() * 6 * k;
        const high = i % 4 === 0;
        this.soft.emit(
          x + ca * 1.5,
          top + 0.6,
          z + sa * 1.5,
          ca * out + fx * s.speed * 0.15,
          high ? 5 + Math.random() * 6 * k : 1 + Math.random() * 2.5,
          sa * out + fz * s.speed * 0.15,
          1.3 + Math.random() * 0.8,
          high ? 2 + Math.random() * 1.5 : 3 + Math.random() * 2.5,
          i % 3 === 1 ? shade : col,
          high ? 3 : -0.2,
          1.6,
        );
      } else {
        // Vapour peeling off the bird as it rises: carried up with it, then left behind.
        const r = Math.random() * 2;
        const carry = 0.25 + Math.random() * 0.4;
        this.soft.emit(
          s.x + ca * r,
          Math.max(top + 0.4, s.y - Math.random() * 2),
          s.z + sa * r,
          fx * s.speed * carry + ca * 2,
          2 + Math.random() * 4 * k,
          fz * s.speed * carry + sa * 2,
          0.9 + Math.random() * 0.8,
          2 + Math.random() * 2,
          i % 3 === 1 ? shade : col,
          -0.4,
          1.8,
        );
      }
    }
  }

  /** Dipping into glowing air, or rising out of it: a fan of sparks thrown back off the wings. */
  private onGlow(color: THREE.Color, strength: number): void {
    const s = this.game.flight;
    const n = Math.round((18 + 14 * Math.min(1, strength / 18)) * this.glow.density);
    for (let i = 0; i < n; i++) this.glowSpark(s.x, s.y, s.z, s.yaw, s.speed, color, 1.6);
  }

  /** One spark off a wing in glowing air, carried along with most of the bird's speed. */
  private glowSpark(
    x: number,
    y: number,
    z: number,
    yaw: number,
    speed: number,
    color: THREE.Color,
    spread: number,
  ): void {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const side = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.8);
    const carry = speed * (0.72 + Math.random() * 0.2);
    this.glow.emit(
      x - fz * side,
      y + (Math.random() - 0.5) * 0.4,
      z + fx * side,
      fx * carry - fz * side * spread * 2,
      (Math.random() - 0.3) * spread * 2,
      fz * carry + fx * side * spread * 2,
      0.7 + Math.random() * 0.7,
      0.3 + Math.random() * 0.35,
      color,
      0,
      0.6,
    );
  }

  /**
   * Gliding under deep water: a splash and a ring of foam spreading on the surface; coming out,
   * droplets stream off the bird and fall back, over a smaller splash.
   */
  private onWaterDive(inside: boolean, x: number, z: number, strength: number): void {
    const g = this.game;
    const s = g.flight;
    const sea = Config.world.waterLevel;
    const k = Math.min(1, 0.4 + strength / 14);
    const n = Math.round((16 + 24 * k) * this.soft.density);
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      if (inside || i % 3 === 0) {
        // Spray thrown up round the hole (falling back), and a ring of foam on the water.
        const foam = i % 2 === 0;
        const out = foam ? 3 + Math.random() * 4 * k : 1.5 + Math.random() * 3;
        this.soft.emit(
          x + ca * 1.2,
          sea + (foam ? 0.25 : 0.4),
          z + sa * 1.2,
          ca * out + fx * s.speed * 0.1,
          foam ? 0.4 : (inside ? 5 : 3) + Math.random() * 5 * k,
          sa * out + fz * s.speed * 0.1,
          foam ? 1.2 + Math.random() * 0.6 : 0.7 + Math.random() * 0.4,
          foam ? 1.4 + Math.random() * 1.2 : 0.45 + Math.random() * 0.5,
          SPLASH,
          foam ? 0 : 12,
          foam ? 1.8 : 0.5,
        );
      } else {
        // Droplets streaming off the bird as it rises, carried a little, then falling.
        const r = Math.random() * 1.2;
        this.soft.emit(
          s.x + ca * r,
          Math.max(sea + 0.3, s.y - Math.random()),
          s.z + sa * r,
          fx * s.speed * (0.2 + Math.random() * 0.3) + ca,
          2 + Math.random() * 3,
          fz * s.speed * (0.2 + Math.random() * 0.3) + sa,
          0.6 + Math.random() * 0.5,
          0.3 + Math.random() * 0.35,
          SPLASH,
          12,
          0.4,
        );
      }
    }
  }

  /**
   * While the bird is under the cloud a trail of churned puffs rises over it, to follow it by;
   * under water, bubbles break the surface over it.
   */
  private frameWake(dt: number): void {
    const g = this.game;
    const s = g.flight;
    if (s.cloud <= Config.flight.cloudIn || dt <= 0) {
      this.wakeTimer = 0;
      return;
    }
    const sea = Config.world.waterLevel;
    if (g.flightGround(s.x, s.z) < sea) {
      this.wakeTimer -= dt;
      while (this.wakeTimer <= 0) {
        this.wakeTimer += 1 / (34 * this.soft.density + 1e-3);
        const spread = 0.8 + s.cloud * 0.12;
        this.soft.emit(
          s.x + (Math.random() - 0.5) * 2 * spread,
          sea + 0.15,
          s.z + (Math.random() - 0.5) * 2 * spread,
          (Math.random() - 0.5) * 0.6,
          0.2 + Math.random() * 0.4,
          (Math.random() - 0.5) * 0.6,
          0.5 + Math.random() * 0.5,
          0.15 + Math.random() * 0.25,
          SPLASH,
          0,
          1.2,
        );
      }
      return;
    }
    const sparks = g.world.softSparks;
    if (sparks) {
      const o = g.pose;
      this.wakeTimer -= dt;
      while (this.wakeTimer <= 0) {
        this.wakeTimer += 1 / (60 * this.glow.density + 1e-3);
        this.glowSpark(o.x, o.y, o.z, o.yaw, o.speed, sparks, 0.7);
      }
      return;
    }
    const col = g.world.softColor ?? WHITE;
    const shade = this.cloudShade.copy(col).multiply(SHADE);
    this.wakeTimer -= dt;
    let n = 0;
    while (this.wakeTimer <= 0) {
      this.wakeTimer += 1 / (30 * this.soft.density + 1e-3);
      const top = g.flightGround(s.x, s.z);
      // Deeper, the swell over the bird is broader and gentler.
      const spread = 1 + s.cloud * 0.25;
      this.soft.emit(
        s.x + (Math.random() - 0.5) * 2 * spread,
        top + 1.3,
        s.z + (Math.random() - 0.5) * 2 * spread,
        (Math.random() - 0.5) * 2,
        1 + Math.random() * 2,
        (Math.random() - 0.5) * 2,
        0.9 + Math.random() * 0.6,
        2 + Math.random() * 1.6 * spread,
        n++ % 3 === 1 ? shade : col,
        -0.2,
        1.4,
      );
    }
  }

  /**
   * The edge glow toward a beacon out of view. The beacon is taken at the camera's height, so
   * its bearing is the horizontal one whatever the bird's pitch (the column is 900 m tall:
   * only left and right matter).
   */
  private pointToBeacon(dt: number): void {
    const g = this.game;
    const cur = this.destinations.current;
    if (g.mode !== 'playing' || !this.hud.visible) {
      this.bearing.reset();
    } else {
      const cam = g.chase.camera;
      const v = this.camLocal;
      if (cur) {
        v.set(cur.x, cam.position.y, cur.z);
        if (g.world.drawnAt) g.world.drawnAt(v.setY(cur.y));
        v.applyMatrix4(cam.matrixWorldInverse);
      } else v.set(0, 0, -1);
      this.bearing.update(dt, v.x, -v.z, halfFovX(cam.fov, cam.aspect), cur !== null);
    }
    this.hint.update(this.bearing.side, this.bearing.strength, this.bearing.glow);
  }

  private frame(dt: number, time: number): void {
    const g = this.game;
    if (g.mode === 'paused') {
      this.pointToBeacon(0);
      this.hud.update(0, this.progress, true);
      return;
    }
    const pal = g.day.palette;
    const pose = g.pose;
    this.wrap();
    this.contactFx -= dt;
    const density = QUALITY[g.quality].particles;
    this.glow.density = this.soft.density = density;
    this.frameWake(dt);
    this.frameSkimWake(dt, density);

    // Wisps glow gold by day (or the level's own colour) and turn moonlit cyan as the stars
    // come out.
    this.wispColor
      .copy(this.levelWispColor(g.level.wispColor))
      .lerp(MOON, smoothstep(0.3, 0.9, pal.stars));
    this.wisps.render(time, this.wispColor, pose.x, pose.y, pose.z);
    if (dt > 0) {
      for (const w of this.wisps.list) {
        if (!w.alive) continue;
        w.sparkle -= dt * 6 * density;
        if (w.sparkle < 0) {
          w.sparkle += 1;
          this.glow.emit(
            w.x + (Math.random() - 0.5) * 1.5,
            w.y + (Math.random() - 0.5) * 1.5,
            w.z + (Math.random() - 0.5) * 1.5,
            0,
            -0.6,
            0,
            1.1,
            0.35,
            this.wispColor,
            0,
            0.5,
          );
        }
      }
    }
    const halfH = g.renderer.domElement.height * 0.5; // gl_PointSize is in drawing-buffer pixels
    this.glow.update(dt, halfH);
    this.soft.update(dt, halfH);
    this.thermals.render(time, halfH, this.tmp.copy(AIR).lerp(pal.fog, 0.25));
    this.lanterns.beams = g.level.beams ?? 1;
    this.lanterns.update(dt, time, this.lanternSpark, 14 * density);
    const sea = g.world.sea;
    const top = sea && !sea.eyeOut ? sea.surface : g.world.beamTop;
    this.beacon.update(dt, time, g.chase.camera, top);
    this.pointToBeacon(dt);
    this.roost.update(time, pal.stars);
    if (sea) this.flock.undersea(sea.surface, sea.lit, sea.sun);
    this.flock.update(dt, time, pose, g.world);
    // Sparks rise from the cairn's lantern while its stray waits, so it reads up close.
    const cur = this.destinations.current;
    const r = cur?.roost;
    if (r && dt > 0 && Math.hypot(r.x - pose.x, r.z - pose.z) < 300) {
      this.roostSpark -= dt * 5 * density;
      if (this.roostSpark < 0) {
        this.roostSpark += 1;
        // The lantern in the cairn's frame, turned by its yaw.
        const c = Math.cos(r.yaw);
        const sn = Math.sin(r.yaw);
        const L = LANTERN;
        this.lanternSpark(r.x + L.x * c + L.z * sn, r.y + L.y + 0.2, r.z - L.x * sn + L.z * c);
      }
    }

    const c = Config.flight;
    const speedT = clamp((pose.speed - g.chase.cruise) / (c.maxSpeed - c.cruiseSpeed), 0, 1);
    const cam = g.chase.camera.position;
    // Tricks draw bright ribbons: a roll leaves a spiral.
    const trailIntensity =
      g.flight.trick.kind !== null
        ? 0.9
        : Math.min(0.85, speedT * 0.7 + Math.abs(pose.bank) * 0.45);
    this.trails.update(
      dt,
      [g.bird.tipL, g.bird.tipR],
      cam,
      Math.max(trailIntensity, this.trailPreview),
      this.wispColor,
      this.progress.flow,
    );
    const cp = Math.cos(pose.pitch);
    this.vel
      .set(Math.sin(pose.yaw) * cp, Math.sin(pose.pitch), Math.cos(pose.yaw) * cp)
      .multiplyScalar(pose.speed);
    this.shedEmbers(dt, pose.x, pose.y, pose.z, pose.yaw, density);
    this.wind.update(
      cam,
      this.vel,
      speedT,
      time,
      this.tmp.copy(WHITE).lerp(pal.skyHorizon, 0.3),
      density,
    );
    this.shadow.update(pose.x, pose.y, pose.z, pose.yaw, this.shadowGround);
    this.hud.update(dt, this.progress, false);
  }
}
