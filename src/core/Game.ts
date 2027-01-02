import * as THREE from 'three';
import { AdaptiveScale } from './AdaptiveScale';
import { Config, QUALITY, type QualityLevel } from './Config';
import { Events } from './Events';
import { Input } from './Input';
import { Loop, STEP } from './Loop';
import { angleDelta, clamp, lerp, smoothstep, springStep, type Spring } from './math';
import { createDebugPanel } from './DebugPanel';
import { Bird, birdVeil, type Pose } from '../player/Bird';
import { ChaseCamera } from '../player/ChaseCamera';
import { DEFAULT_SPECIES, speciesDef, type SpeciesDef } from '../player/Species';
import {
  createFlightState,
  NEUTRAL_AIR,
  stepFlight,
  type FlightEnv,
  type FlightInput,
} from '../player/FlightModel';
import { Composer } from '../fx/Composer';
import { SunShadows } from '../fx/SunShadows';
import { MIRROR_LAYER, Mirror, mirrorUniforms, reflectInMirror } from '../fx/Mirror';
import { LEVELS } from '../levels';
import type { LevelBuilder, LevelDef, LevelId, Spawn, Turn, World } from '../levels/World';
import { Clouds } from '../world/Clouds';
import { DAY_SKY, DayCycle, presetPhase, type TimeOfDay } from '../world/DayCycle';
import { Sky } from '../world/Sky';
import type { HeightField } from '../world/Terrain';
import { Water } from '../world/Water';
import { cloudShadowStrength, updateCloudShadows } from '../world/CloudShadow';
import { contactUniforms } from '../world/ContactShadows';
import { prepareScenery } from '../world/LitScenery';

const params = new URLSearchParams(location.search);

export type Mode = 'menu' | 'playing' | 'paused';

/** Lightning's light (a storm's weather). */
const FLASH_LIGHT = new THREE.Color('#dfe6ff');

/** The axis the world turns over about (`World.turn`), and scratch for it. */
const FORWARD = new THREE.Vector3(0, 0, 1);
const turned = new THREE.Vector3();
const hung = new THREE.Quaternion();

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly events = new Events();
  readonly input: Input;
  readonly day: DayCycle;
  /** The level being flown and its streamed world (swapped by setLevel). */
  level!: LevelDef;
  world!: World;
  /** Where the current level starts the bird (screenshot scripts frame views from it). */
  spawn!: Spawn;
  readonly flight = createFlightState(0, 45, 0, 0);
  readonly pose: Pose = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    bank: 0,
    speed: 0,
    spin: 0,
  };
  readonly chase: ChaseCamera;
  readonly bird = new Bird();
  /** The bird being flown (Gameplay reads its embers). */
  species: SpeciesDef = speciesDef(DEFAULT_SPECIES);
  readonly composer: Composer;
  private readonly prev = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    bank: 0,
    speed: 0,
    spin: 0,
  };
  private readonly sky = new Sky();
  private readonly water = new Water();
  private readonly clouds: Clouds;
  private readonly sun = new THREE.DirectionalLight('#fff', 2);
  private readonly hemi = new THREE.HemisphereLight('#fff', '#888', 1.4);
  private readonly shadows: SunShadows;
  /** A level's mirror of the sky (a flooded salt flat; idle on every other level). */
  private readonly mirror: Mirror;
  /** Frames until the next pass that lets newly streamed meshes receive shadows. */
  private sceneryTimer = 0;
  private readonly loop: Loop;
  private readonly env: FlightEnv;
  /** The bird is under the top of soft cloud (with hysteresis: in at `cloudIn`, out at the top). */
  private inCloud = false;
  /** In a level flown under the sea: 1 in the water, -1 out of it; 0 elsewhere. */
  private atSea = 0;
  /**
   * rad the eye and the bird still hang over from the last time the world turned (`World.turn`),
   * easing to 0: they are drawn as they were, and the land comes round under them.
   */
  private readonly hang: Spring = { x: 0, v: 0 };
  /** The pose the bird and the camera are worked out from while they hang over. */
  private readonly rig: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0, speed: 0, spin: 0 };
  /** Systems that want a fixed-step tick or a per-frame update hook in (M3+). */
  private readonly stepHooks: ((dt: number) => void)[] = [];
  private readonly frameHooks: ((dt: number, time: number) => void)[] = [];
  mode: Mode = 'menu';
  time = 0;
  quality: QualityLevel = 'high';
  pixelRatio = 1;
  /** Adaptive resolution: scales the post-processing targets, never the canvas. */
  private readonly adaptive = new AdaptiveScale();
  /** When true, sustained slow frames also step the preset down (high -> medium -> low). */
  autoQuality = true;
  /** True once a frozen frame has been drawn while paused; cleared on resize/settings/unpause. */
  private pauseDrawn = false;
  private readonly debugMode = params.has('debug');
  private readonly camGround = (x: number, z: number): number => this.world.field.height(x, z);
  private readonly camPush = (p: THREE.Vector3): void => this.world.pushPoint(p, 1.2);
  readonly autopilot = params.has('autopilot');
  private timeOfDay: TimeOfDay = 'auto';
  /** Autopilot steering target, set by gameplay (wisps) when available. */
  autopilotTarget: { x: number; y: number; z: number } | null = null;

  constructor(
    container: HTMLElement,
    ui: HTMLElement,
    levelId: LevelId,
    build: LevelBuilder,
    timeOfDay: TimeOfDay = 'auto',
    initialQuality: QualityLevel | 'auto' = 'auto',
  ) {
    this.timeOfDay = timeOfDay;
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.info.autoReset = false; // the composer renders several passes; count the whole frame
    container.appendChild(this.renderer.domElement);

    Config.world.seed = Number(params.get('seed') ?? Config.world.seed);
    this.day = new DayCycle(params.has('time') ? Number(params.get('time')) : 0.06);
    this.chase = new ChaseCamera(innerWidth / innerHeight);
    this.input = new Input(this.renderer.domElement, ui);
    this.clouds = new Clouds(Config.world.seed, QUALITY.high.clouds);
    this.composer = new Composer(this.renderer, this.scene, this.chase.camera);
    this.shadows = new SunShadows(this.renderer, this.sun);
    this.mirror = new Mirror(this.renderer);
    this.env = {
      groundAt: (x, z) => this.world.flightGround(x, z),
      thermalAt: () => 0,
      softAt: (x, z) => (this.world.softGround ? this.world.softGround(x, z) : 0),
    };

    this.scene.fog = new THREE.Fog('#fff', 200, 1000);
    this.scene.add(
      this.sky.mesh,
      this.sun,
      this.sun.target,
      this.hemi,
      this.bird.root,
      this.water.mesh,
      this.clouds.mesh,
    );
    // What a mirror level reflects of the shared scene (the level adds its own big shapes).
    reflectInMirror(this.sky.mesh);
    reflectInMirror(this.clouds.mesh);
    // Lights only light what a camera shares their layer with: the mirrored eye needs them too.
    this.sun.layers.enable(MIRROR_LAYER);
    this.hemi.layers.enable(MIRROR_LAYER);
    const q = params.get('quality');
    const chosen: QualityLevel =
      q === 'low' || q === 'medium' || q === 'high'
        ? q
        : initialQuality === 'low' || initialQuality === 'medium' || initialQuality === 'high'
          ? initialQuality
          : this.defaultQuality();
    this.autoQuality = !q && initialQuality === 'auto';
    this.setQuality(chosen);
    this.bird.setSpeciesGlow(this.species.glow ?? 0);
    this.setLevel(levelId, build);

    addEventListener('resize', () => this.resize());
    // Mobile browsers report the new size a moment after rotation.
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 250));
    this.loop = new Loop(
      (dt) => this.step(dt),
      (alpha, frameDt) => this.render(alpha, frameDt),
    );
    if (params.has('debug'))
      void createDebugPanel((gui) => {
        const stats = { fps: 0, chunks: 0, pending: 0, quality: this.quality };
        const f = gui.addFolder('stats');
        f.add(stats, 'fps').listen().disable();
        f.add(stats, 'chunks').listen().disable();
        f.add(stats, 'pending').listen().disable();
        f.add(stats, 'quality', ['low', 'medium', 'high']).onChange((v: QualityLevel) =>
          this.setQuality(v),
        );
        f.add(this.day, 'phase', 0, 1, 0.001).listen();
        setInterval(() => {
          stats.fps = Math.round(1000 / this.loop.frameMs);
          stats.chunks = this.world.chunkCount;
          stats.pending = this.world.pending;
        }, 500);
      });
  }

  private defaultQuality(): QualityLevel {
    const coarse = matchMedia('(pointer: coarse)').matches;
    return coarse ? 'medium' : 'high';
  }

  setQuality(level: QualityLevel): void {
    this.quality = level;
    const q = QUALITY[level];
    Config.render.drawDistance = q.drawDistance;
    Config.render.treeDistance = q.treeDistance;
    Config.render.treeDetail = q.treeDetail;
    Config.render.treeFar = q.treeFar;
    Config.render.shadows = q.shadows;
    Config.render.contactShadows = q.contactShadows;
    Config.render.cloudShadows = q.cloudShadows;
    Config.render.lightShafts = q.lightShafts;
    Config.render.coverDistance = q.coverDistance;
    Config.render.coverDensity = q.coverDensity;
    Config.render.propDistance = q.propDistance;
    Config.render.smallPropDistance = q.smallPropDistance;
    Config.render.propDetail = q.propDetail;
    Config.render.heroDetail = q.heroDetail;
    Config.render.hoodooDetail = q.hoodooDetail;
    Config.render.rockDetail = q.rockDetail;
    Config.render.mirror = q.mirror;
    Config.render.clouds = q.clouds;
    this.composer.setBloomEnabled(q.bloom);
    this.applyLightToggles();
    this.pixelRatio = Math.min(devicePixelRatio, q.maxPixelRatio);
    this.adaptive.reset();
    this.resize();
  }

  /** Turns the bird into another species: its body, its way of flying, its camera and its
   *  wingbeat tempo. Menu time (the bird is rebuilt), never mid-step. */
  setSpecies(def: SpeciesDef): void {
    this.species = def;
    this.bird.setShape(def.shape);
    this.bird.setSpeciesGlow(def.glow ?? 0);
    this.flight.tune = def.tuning;
    this.chase.distanceScale = def.tuning.camera;
    this.syncBeat();
    this.pauseDrawn = false;
  }

  /** The species' wingbeat, slowed by a level whose air (or water) is thick. */
  private syncBeat(): void {
    this.bird.beatTempo = this.species.tuning.beat / this.flight.air.tempo;
  }

  /**
   * Swap the world for another level: dispose the old scenery, build the new one around its
   * spawn point, put the bird there and reset time of day. Gameplay and audio follow the
   * 'level' event. `build` is the level's own, already loaded (`LevelDef.load`), so the swap
   * itself never waits.
   */
  setLevel(id: LevelId, build: LevelBuilder): void {
    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.dispose();
    }
    this.level = LEVELS[id];
    Config.flight.maxAltitude = this.level.maxAltitude;
    const { world, spawn } = build(Config.world.seed);
    this.world = world;
    this.spawn = spawn;
    this.inCloud = false;
    this.atSea = world.sea ? 1 : 0;
    this.hang.x = this.hang.v = 0;
    this.bird.setUndersea(this.level.undersea ?? false);
    this.scene.add(world.group);
    // The bird flies on as the same species.
    Object.assign(
      this.flight,
      createFlightState(spawn.x, spawn.y, spawn.z, spawn.yaw, this.flight.tune, world.air),
    );
    this.syncBeat();
    world.prime(spawn.x, spawn.z);
    this.copyPrev();
    this.chase.snap();
    this.day.setKeys(this.level.sky ?? DAY_SKY, this.level.sunTurn);
    this.setTimeOfDay(this.timeOfDay);
    this.sky.backdrop = this.level.backdrop;
    const space = this.level.space ?? false;
    this.composer.shadowTint = this.level.shadowTint ?? 1;
    this.sky.mesh.visible = this.water.mesh.visible = this.clouds.mesh.visible = !space;
    // Half of what a level's thin air adds to the cruise widens the view, not all of it.
    this.chase.cruise = Config.flight.cruiseSpeed * (1 + (world.air ?? NEUTRAL_AIR).speed * 0.6);
    this.clouds.lift = this.level.cloudLift ?? 0;
    this.mirror.setActive((this.level.mirror ?? 0) > 0);
    this.applyLightToggles();
    prepareScenery(world.group);
    this.pauseDrawn = false;
    this.events.emit('level', { id });
  }

  /**
   * Pick the time of day: 'auto' runs the level's own cycle from its start phase, anything else
   * holds that keyframe. A `?time=` URL flag overrides this for debugging and screenshots.
   */
  setTimeOfDay(t: TimeOfDay): void {
    this.timeOfDay = t;
    if (params.has('time')) return;
    this.day.frozen = t !== 'auto';
    const dawn = t === 'dawn' ? this.level.dawnPhase : undefined;
    this.day.setPhase(t === 'auto' ? this.level.startPhase : (dawn ?? presetPhase(t)));
    this.pauseDrawn = false;
  }

  /** This level's strengths of the shared lighting (Config.levelLight). */
  private get levelLight() {
    return Config.levelLight[this.level.id];
  }

  /**
   * Switch the shared lighting on or off for the preset and level. Turning the shadow map on
   * or off recompiles lit materials, so this runs only on a preset or level change (the sun
   * fades shadows in and out by intensity, see SunShadows).
   */
  private applyLightToggles(): void {
    if (!this.level) return;
    this.shadows.setEnabled(Config.render.shadows > 0 && this.levelLight.shadows > 0);
  }

  /** Bare terrain of the current level. */
  get field(): HeightField {
    return this.world.field;
  }

  /** Soft ground for flight: terrain plus canopy (see World.flightGround). */
  flightGround(x: number, z: number): number {
    return this.world.flightGround(x, z);
  }

  onStep(fn: (dt: number) => void): void {
    this.stepHooks.push(fn);
  }

  onFrame(fn: (dt: number, time: number) => void): void {
    this.frameHooks.push(fn);
  }

  setThermalSource(fn: (x: number, y: number, z: number) => number): void {
    this.env.thermalAt = fn;
  }

  start(): void {
    this.loop.start();
  }

  setMode(mode: Mode): void {
    this.mode = mode;
    this.pauseDrawn = false;
    this.input.enabled = mode === 'playing';
    this.input.touch.setVisible(mode === 'playing');
    if (mode !== 'playing') this.input.releasePointerLock();
  }

  get frameMs(): number {
    return this.loop.frameMs;
  }

  private copyPrev(): void {
    const s = this.flight;
    const p = this.prev;
    p.x = s.x;
    p.y = s.y;
    p.z = s.z;
    p.yaw = s.yaw;
    p.pitch = s.pitch;
    p.bank = s.bank;
    p.speed = s.speed;
    p.spin = s.spin;
  }

  private step(dt: number): void {
    if (this.mode === 'paused') return;
    this.copyPrev();
    const inp = this.input.update();
    if (this.hang.x !== 0) {
      // Hanging over, the stick still means what it looks like: up is up the screen. (Halfway
      // round it says nothing, for a moment, rather than swinging the bird aside.)
      const k = Math.cos(this.hang.x);
      inp.steerX *= k;
      inp.steerY *= k;
    }
    if (this.mode === 'menu' || this.autopilot) this.autopilotInput(inp);
    const s = this.flight;
    this.world.assist(s, inp);
    stepFlight(s, inp, this.env, dt);
    const hit = this.world.collide(s);
    if (hit > 0 && s.contact === 'none') {
      s.contact = 'ground';
      s.contactStrength = Math.max(s.contactStrength, hit);
    }
    if (this.world.turn?.due) this.turnOver(this.world.turn);
    this.stepCloud();
    this.stepBreach();
    if (s.flapped) this.events.emit('flap', { x: s.x, y: s.y, z: s.z });
    if (s.climbBeat) this.events.emit('wingbeat', { x: s.x, y: s.y, z: s.z });
    // Water splashes; the ground only makes a sound or dust when the level reports a solid strike
    // (`hit`, a wall glance). Gliding along the ground floor is silent, so nothing seems to bump.
    if (s.contact === 'water' || (s.contact === 'ground' && hit > 0))
      this.events.emit('contact', {
        kind: s.contact,
        x: s.x,
        y: s.y,
        z: s.z,
        strength: s.contactStrength,
      });
    for (const fn of this.stepHooks) fn(dt);
  }

  /** The world turned over: what was drawn last moves with it, and the eye is left hanging. */
  private turnOver(t: Turn): void {
    t.due = false;
    const p = this.prev;
    t.point(p);
    const cp = Math.cos(p.pitch);
    turned.set(Math.sin(p.yaw) * cp, Math.sin(p.pitch), Math.cos(p.yaw) * cp);
    t.dir(turned);
    p.yaw = Math.atan2(turned.x, turned.z);
    p.pitch = Math.asin(clamp(turned.y, -1, 1));
    p.bank *= Math.cos(t.angle);
    const h = this.hang;
    h.x -= t.angle;
    // (Turning on while still coming round: the short way back.)
    if (Math.abs(h.x) > Math.PI * 1.25) h.x -= Math.sign(h.x) * Math.PI * 2;
    this.events.emit('turn', { turn: t });
  }

  /**
   * The bird and the eye worked out as if neither had turned yet, from the way the bird would
   * then be heading; `hangOver` then turns the two of them, as one, about the bird.
   */
  private upright(o: Pose): Pose {
    const a = this.hang.x;
    if (a === 0) return o;
    const r = this.rig;
    const cp = Math.cos(o.pitch);
    const x = Math.sin(o.yaw) * cp;
    const y = Math.sin(o.pitch);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const vx = x * c + y * s;
    const vy = y * c - x * s;
    r.x = o.x;
    r.y = o.y;
    r.z = o.z;
    r.yaw = Math.atan2(vx, Math.cos(o.yaw) * cp);
    r.pitch = Math.asin(clamp(vy, -1, 1));
    r.bank = o.bank * c;
    r.speed = o.speed;
    r.spin = o.spin;
    return r;
  }

  private hangOver(o: Pose): void {
    const a = this.hang.x;
    if (a === 0) return;
    hung.setFromAxisAngle(FORWARD, a);
    this.bird.root.quaternion.premultiply(hung);
    const cam = this.chase.camera;
    turned.set(o.x, o.y, o.z);
    cam.position.sub(turned).applyQuaternion(hung).add(turned);
    cam.quaternion.premultiply(hung);
  }

  /** Plunging into soft cloud and bursting out: the event, and the level's ripple. */
  private stepCloud(): void {
    const s = this.flight;
    const inside = this.inCloud ? s.cloud > 0 : s.cloud > Config.flight.cloudIn;
    if (inside === this.inCloud) return;
    this.inCloud = inside;
    const vy = Math.sin(s.pitch) * s.speed + s.liftVy;
    const strength = Math.abs(vy);
    this.world.plunge?.(s.x, s.z, clamp(0.35 + strength / 16, 0.35, 1));
    const water = this.world.flightGround(s.x, s.z) < Config.world.waterLevel;
    this.events.emit('cloud', { inside, x: s.x, y: s.y, z: s.z, strength, water });
  }

  /** Leaping out through the sea's surface and splashing back in: the event, once each way. */
  private stepBreach(): void {
    const sea = this.world.sea;
    if (!sea) return;
    const s = this.flight;
    const out = s.y > sea.surface;
    if (out === (this.atSea === -1)) return;
    this.atSea = out ? -1 : 1;
    const strength = Math.abs(Math.sin(s.pitch) * s.speed + s.liftVy);
    this.events.emit('breach', { out, x: s.x, y: sea.surface, z: s.z, strength });
  }

  /** The bird melts into the soft cloud it glides into, or is tinted under water (Bird's veil). */
  private updateVeil(o: Pose): void {
    const w = this.world;
    w.swim?.(o.x, o.z, o.yaw, this.flight.cloud);
    const soft = w.softGround && w.softColor ? w.softGround(o.x, o.z) : 0;
    birdVeil.uVeil.value = soft;
    birdVeil.uVeilBody.value = 0;
    if (soft <= 0 || !w.softColor) return;
    const ground = w.flightGround(o.x, o.z);
    const c = Config.flight;
    birdVeil.uVeilTime.value = this.time;
    birdVeil.uVeilColor.value.copy(w.softColor);
    const water = Config.world.waterLevel;
    if (ground < water) {
      // Under clear water the bird stays in sight: what is under the surface takes the water's
      // tint at once (`waterTint`), and the whole bird more of it the deeper it goes; nothing
      // dissolves. The water plane over it adds its own veil and, at grazing angles, its mirror.
      birdVeil.uVeil.value = soft * c.waterTint;
      birdVeil.uVeilY.value = water - 0.2;
      birdVeil.uVeilBand.value = 0.6;
      birdVeil.uVeilBody.value = soft * c.waterDeepTint * smoothstep(0, c.cloudDepth, water - o.y);
      birdVeil.uVeilDissolve.value = 0;
      return;
    }
    const top = ground;
    birdVeil.uVeilDissolve.value = 1;
    // The whole bird melts into the mist over the last metres above the top and is gone a little
    // under it; it comes back the same way, so it never pops in or out.
    birdVeil.uVeilBody.value = soft * smoothstep(c.cloudFade, -c.cloudFade, o.y - top);
    birdVeil.uVeilY.value = top;
    birdVeil.uVeilBand.value = Config.flight.cloudVeil;
  }

  /**
   * Bot steering for the menu backdrop and ?autopilot screenshots: heads for the gameplay
   * target when there is one, otherwise drifts in lazy S-curves at a comfortable height.
   */
  private autopilotInput(inp: FlightInput): void {
    const s = this.flight;
    const t = this.autopilotTarget;
    if (t) {
      const desired = Math.atan2(t.x - s.x, t.z - s.z);
      inp.steerX = clamp(-angleDelta(s.yaw, desired) * 2.2, -1, 1);
      inp.steerY = clamp((t.y - s.y) * 0.08, -0.8, 0.8);
    } else {
      inp.steerX = Math.sin(this.time * 0.23) * 0.55 + Math.sin(this.time * 0.61) * 0.2;
      const ground = Math.max(this.flightGround(s.x, s.z), Config.world.waterLevel);
      inp.steerY = clamp((ground + 30 - s.y) * 0.05, -0.6, 0.6);
    }
    inp.flap = this.mode === 'menu' ? false : inp.flap;
  }

  private render(alpha: number, frameDt: number): void {
    if (this.mode === 'paused' && this.pauseDrawn && !this.debugMode) {
      // Keep input/audio/HUD hooks responsive without burning GPU behind the pause card.
      for (const fn of this.frameHooks) fn(0, this.time);
      return;
    }
    this.renderer.info.reset();
    const dt = this.mode === 'paused' ? 0 : frameDt;
    this.adaptQuality(frameDt);
    this.time += dt;
    const s = this.flight;
    const p = this.prev;
    const o = this.pose;
    o.x = lerp(p.x, s.x, alpha);
    o.y = lerp(p.y, s.y, alpha);
    o.z = lerp(p.z, s.z, alpha);
    o.yaw = p.yaw + angleDelta(p.yaw, s.yaw) * alpha;
    o.pitch = lerp(p.pitch, s.pitch, alpha);
    o.bank = lerp(p.bank, s.bank, alpha);
    o.speed = lerp(p.speed, s.speed, alpha);
    // The roll's spin wraps back to 0 when it ends (a whole turn), so interpolate the short way.
    o.spin = p.spin + angleDelta(p.spin, s.spin) * alpha;

    this.day.update(dt, Config.world.dayLength * this.level.dayScale);
    if (this.hang.x !== 0) {
      springStep(this.hang, 0, Config.camera.hangOmega, dt);
      if (Math.abs(this.hang.x) < 1e-3 && Math.abs(this.hang.v) < 1e-3)
        this.hang.x = this.hang.v = 0;
    }
    const rig = this.upright(o);
    this.bird.update(
      rig,
      s.sinceFlap + alpha * STEP,
      s.sinceClimbBeat + alpha * STEP,
      this.time,
      dt,
    );
    // Over soft cloud the camera keeps above where it rides while the bird skims the tops.
    this.chase.soft = this.world.softGround ? this.world.softGround(o.x, o.z) : 0;
    this.chase.gaze = this.world.gaze ?? 0;
    this.chase.update(rig, Math.max(dt, 1e-4), this.camGround, this.camPush);
    this.hangOver(o);
    this.world.update(o.x, o.z);
    this.world.bird?.(o.x, o.y, o.z, o.yaw, o.speed);
    const cam = this.chase.camera;
    const sea = this.world.sea;
    if (sea) sea.eyeOut = cam.position.y > sea.surface;
    this.world.eye?.(cam);
    this.world.frame(dt, this.time, this.day);
    if (sea) {
      // A leap out of the water is under the shared sky, the only time this level draws it.
      this.sky.mesh.visible = this.clouds.mesh.visible = sea.eyeOut;
      const stroke = Math.min(s.sinceFlap, s.sinceClimbBeat) + alpha * STEP;
      this.bird.undersea(dt, this.time, o.y < sea.surface, stroke, sea.lit, sea.sun);
    }
    this.updateVeil(o);
    this.applyPalette();
    this.sky.update(this.day, cam, this.time);
    this.water.update(
      this.day,
      cam,
      this.time,
      this.level.waterClarity ?? 0,
      this.level.rough ?? 0,
    );
    this.clouds.update(this.day, cam.position, this.time);
    for (const fn of this.frameHooks) fn(dt, this.time);
    this.reflect(cam);
    this.composer.render(this.day, this.time, dt, this.level.saturation ?? 1);
    if (this.mode === 'paused') this.pauseDrawn = true;
  }

  /**
   * A mirror level's reflection pass, before the frame: the mirror layer seen from the eye
   * reflected in the water, at a fraction of the resolution. The sky dome follows that eye for
   * the pass (its horizon paintings are placed from the eye's height).
   */
  private reflect(cam: THREE.PerspectiveCamera): void {
    const strength = this.level.mirror ?? 0;
    mirrorUniforms.uMirror.value = strength;
    if (strength <= 0) return;
    const eye = this.mirror.aim(cam, Config.world.waterLevel);
    if (!eye) return;
    // The bird's rig is rebuilt when the species changes: opt it in every frame (a few nodes).
    reflectInMirror(this.bird.root);
    this.sky.update(this.day, eye, this.time);
    this.mirror.draw(
      this.scene,
      Config.render.mirror * this.adaptive.scale,
      Config.world.waterLevel + Config.render.mirrorFloor,
    );
    this.sky.update(this.day, cam, this.time);
  }

  private applyPalette(): void {
    const pal = this.day.palette;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(pal.fog);
    fog.far = Config.render.drawDistance * 0.95;
    fog.near = fog.far * Config.render.fogStart;
    const haze = this.world.haze;
    if (haze) {
      fog.near = haze.near;
      fog.far = haze.far;
    }
    this.sun.color.copy(pal.sun);
    this.sun.intensity = pal.sunIntensity;
    this.sun.position.copy(this.day.sunDir).multiplyScalar(100).add(this.bird.root.position);
    this.sun.target.position.copy(this.bird.root.position);
    this.shadows.update(this.bird.root.position, this.day.sunDir, this.levelLight.shadows);
    // Contact shadows are lighter where the shadow map draws the real ones (they're only the
    // occlusion at the foot there), and full again where those have faded out with distance.
    const L = Config.light;
    const contact = Config.render.contactShadows > 0 ? L.contactStrength : 0;
    contactUniforms.uStrength.value = contact;
    contactUniforms.uNearStrength.value =
      contact > 0 && this.shadows.enabled ? L.contactWithShadows : contact;
    contactUniforms.uMapFade.value.set(
      L.shadowRange * L.shadowFadeStart,
      L.shadowRange * L.shadowFadeEnd,
    );
    contactUniforms.uFar.value = L.contactRange;
    this.composer.shaftsFrom = this.world.shine ?? null;
    this.composer.shaftStrength = this.levelLight.shafts * Config.render.lightShafts;
    const ll = this.levelLight;
    updateCloudShadows(
      cloudShadowStrength(ll.clouds, Config.render.cloudShadows, this.day.sunDir.y),
      this.time,
      'cover' in ll ? ll.cover : Config.light.cloudCover,
      'drift' in ll ? ll.drift : 1,
    );
    if (--this.sceneryTimer <= 0) {
      this.sceneryTimer = 60;
      prepareScenery(this.world.group);
    }
    this.hemi.color.copy(pal.hemiSky);
    this.hemi.groundColor.copy(pal.hemiGround);
    this.hemi.intensity = pal.hemiIntensity;
    // A storm's weather: a squall overhead dims the light (the sun most), lightning lights
    // everything cold and white for a moment.
    const w = this.world.weather;
    if (w) {
      this.sun.intensity *= 1 - w.gloom * 1.4;
      this.hemi.intensity *= 1 - w.gloom * 0.5;
      this.hemi.color.lerp(FLASH_LIGHT, Math.min(1, w.flash * 0.7));
      this.hemi.intensity += w.flash * 1.6;
      fog.color.lerp(FLASH_LIGHT, w.flash * 0.18);
    }
    // Under the sea: the water veils what is far, and has taken its share of the light by here.
    const sea = this.world.sea;
    if (sea) {
      if (!sea.eyeOut) {
        fog.color.copy(sea.color);
        fog.near = sea.near;
        fog.far = sea.far;
      }
      this.sun.intensity *= sea.sun;
      this.hemi.intensity *= sea.sky;
    }
    const cam = this.chase.camera;
    const far = Config.render.drawDistance * 1.3;
    if (cam.far !== far) {
      cam.far = far;
      cam.updateProjectionMatrix();
    }
  }

  /** Resolution multiplier from adaptive quality (Config.adaptive.floor..1). */
  get renderScale(): number {
    return this.adaptive.scale;
  }

  /**
   * Adaptive resolution (see AdaptiveScale): when frames stay slow, render the scene and post
   * into smaller targets; when they have been fast for a while, creep back up. At the floor,
   * auto mode drops a quality preset instead. Runs before the frame is drawn and only resizes
   * the composer's targets: resizing the canvas clears it, and a canvas cleared after its frame
   * was drawn is presented blank (the picture cut out for a frame at every change).
   */
  private adaptQuality(frameDt: number): void {
    if (this.mode !== 'playing') return;
    const action = this.adaptive.frame(frameDt);
    if (action === 'scale') this.rescale();
    else if (action === 'preset' && this.autoQuality && this.quality !== 'low')
      this.setQuality(this.quality === 'high' ? 'medium' : 'low');
  }

  /** The composer's targets follow the render scale; its last pass upscales onto the canvas. */
  private rescale(): void {
    this.composer.setSize(innerWidth, innerHeight, this.pixelRatio * this.adaptive.scale);
  }

  resize(): void {
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(innerWidth, innerHeight);
    this.rescale();
    this.chase.camera.aspect = innerWidth / innerHeight;
    this.chase.camera.updateProjectionMatrix();
    this.pauseDrawn = false;
  }

  /** Small hook for automated screenshots/tests. */
  info(): Record<string, number | string> {
    const s = this.flight;
    return {
      x: s.x | 0,
      y: s.y | 0,
      z: s.z | 0,
      speed: +s.speed.toFixed(1),
      fps: +(1000 / this.loop.frameMs).toFixed(0),
      mode: this.mode,
      phase: +this.day.phase.toFixed(3),
      level: this.level.id,
      chunks: this.world.chunkCount,
      calls: this.renderer.info.render.calls,
      tris: this.renderer.info.render.triangles,
    };
  }
}
