import { Config } from '../core/Config';
import { clamp, expDecay, smoothstep, springStep, type Spring } from '../core/math';
import {
  advanceTrick,
  createTrickState,
  startTrick,
  type TrickKind,
  type TrickState,
} from './Tricks';

/**
 * Pure arcade glide model. No Three.js, no DOM: state in, state out, so it is unit-tested.
 *
 * The bird always moves along its nose direction at `speed`. Instead of real lift/drag we use
 * an energy-like trade: pitching down converts height into speed and pitching up the reverse,
 * plus a gentle relaxation to cruise speed. On top of that sits `liftVy`, an extra vertical
 * velocity from flaps, updrafts, bounces and the soft altitude bounds, which decays over time.
 */
export interface FlightInput {
  steerX: number; // -1..1, +1 = turn right
  steerY: number; // -1..1, +1 = nose up
  flap: boolean; // held
  /** One-shot: a trick gesture this step (see Tricks). */
  trick?: TrickKind | null;
  /** The gesture is still held (extends a roll or a dive-bomb). */
  trickHeld?: boolean;
}

export interface FlightEnv {
  /** Ground height (terrain) at x,z. Water is handled separately via Config.world.waterLevel. */
  groundAt(x: number, z: number): number;
  /**
   * Above 0 inside a thermal column at a position (0..1, deeper toward its core). Flying into
   * one launches the bird (see `Config.thermals`); staying in it adds nothing more.
   */
  thermalAt(x: number, y: number, z: number): number;
  /**
   * 0..1: how far the surface at x,z is soft, something a dive can glide into (Sea of Clouds'
   * cloud sea, Coral Atolls' deep water). Missing or 0: the usual floor (solid ground, or water
   * skimmed and splashed off).
   */
  softAt?(x: number, z: number): number;
}

export type Contact = 'none' | 'ground' | 'water';

/**
 * How one bird flies, as multipliers on `Config.flight` and `Config.tricks` (a species' entry in
 * `Config.species`). The Tern is neutral: 1 for every factor, 0 for every addition, so its
 * arithmetic is exactly the model's. Every factor stays near 1 so the wisp planner's spacing and
 * climb assumptions hold for every bird.
 */
export interface FlightTuning {
  /** Turn rate and how quickly the turn answers the stick. */
  turn: number;
  flapLift: number;
  flapCooldown: number;
  /** How fast speed above cruise bleeds off (above 1: a dive doesn't carry as far). */
  bleed: number;
  /** Sideways distance a roll covers per turn (the Swallow's roll is a dart). */
  rollHop: number;
  /** m/s added as a roll starts. */
  rollBoost: number;
  /** m/s of upward lift added across each barrel-roll turn (the Kestrel corkscrews up). */
  rollLift: number;
  /** m/s^2 gained flying low over water (full at the surface, none at `flight.skimHeight`);
   *  such a bird also loses no speed touching water. 0: neither. */
  waterSkim: number;
  /** Multiplier on the upward bounce off regular water (the Kingfisher rebounds punchier). */
  waterBounce: number;
  /** How strongly a thermal's updraft launches it (the Crane rides them). */
  thermal: number;
  /** Multiplier on dive gravity (the Falcon accelerates harder nose-down). */
  diveGravity: number;
  /** Multiplier on `tricks.diveExtraSpeed` (the Falcon stoops deeper past maxSpeed). */
  diveExtraSpeed: number;
  /** Multiplier on `tricks.pullPitch` (stronger zoom-climb pull-out after a stoop). */
  pullPitch: number;
  /** Multiplier on `flight.cloudHold` (longer breath under soft cloud or deep water). */
  cloudHold: number;
  /** Multiplier on `flight.cloudDepth` (glides deeper under soft cloud or deep water). */
  cloudDepth: number;
  /** Multiplier on `flight.cloudDrag` (less drag inside soft cloud or deep water). */
  cloudDrag: number;
  /** m/s forward burst (+ modest upward pop) when emerging from cloud or deep water. */
  emergeBoost: number;
  /** Multiplier on climb wingbeat lift and boost (the Kestrel climbs briskly). */
  climbBeat: number;
  /** Multiplier on `wisps.magnetRadius` (the Owl draws wisps from wider out). */
  magnet: number;
  /** Multiplier on `flow.grace` (the Owl holds flow longer between pickups). */
  flowGrace: number;
  /** Cruise and minimum speed (the Phoenix is far faster than the rest). */
  speed: number;
  /** Top speed. */
  topSpeed: number;
}

/** No change to the model: the Tern. */
export const NEUTRAL_TUNING: Readonly<FlightTuning> = Object.freeze({
  turn: 1,
  flapLift: 1,
  flapCooldown: 1,
  bleed: 1,
  rollHop: 1,
  rollBoost: 0,
  rollLift: 0,
  waterSkim: 0,
  waterBounce: 1,
  thermal: 1,
  diveGravity: 1,
  diveExtraSpeed: 1,
  pullPitch: 1,
  cloudHold: 1,
  cloudDepth: 1,
  cloudDrag: 1,
  emergeBoost: 0,
  climbBeat: 1,
  magnet: 1,
  flowGrace: 1,
  speed: 1,
  topSpeed: 1,
});

/**
 * How a level's air flies (`World.air`), on top of the bird's own tuning: thin air over the
 * Earth lets the bird coast fast and climb and dive steeply. Speeds are added to the bird's
 * factor rather than multiplied, so a bird that is fast everywhere (the Phoenix) doesn't run
 * away with it; the rest are factors.
 */
export interface Air {
  /** Added to the bird's cruise and minimum speed factor (0: none). */
  speed: number;
  /** Added to its top speed factor. */
  topSpeed: number;
  /** Turn rate (keeps the turning circle in hand at speed). */
  turn: number;
  /** How fast speed above cruise bleeds off (below 1: the bird coasts). */
  bleed: number;
  /** Speed traded between height and pace (below 1: a climb hardly slows it). */
  gravity: number;
  /** Steepest climb and dive. */
  climb: number;
  dive: number;
  /** How quickly the nose, the turn and the bank answer (below 1: softer, as through water). */
  ease: number;
  /** Pace of the wingbeats: flaps, their wait and the climb's beats (below 1: slower). */
  tempo: number;
  /** Lift of a flap and of a climb's beats. */
  lift: number;
  /**
   * m/s a flap pushes the bird on along its nose, swelling and fading over `strokeTime` s like a
   * swimmer's stroke. 0: an ordinary flap, its push at once.
   */
  stroke: number;
  strokeTime: number;
}

/** Ordinary air: no change to the model. */
export const NEUTRAL_AIR: Readonly<Air> = Object.freeze({
  speed: 0,
  topSpeed: 0,
  turn: 1,
  bleed: 1,
  gravity: 1,
  climb: 1,
  dive: 1,
  ease: 1,
  tempo: 1,
  lift: 1,
  stroke: 0,
  strokeTime: 0.5,
});

export interface FlightState {
  x: number;
  y: number;
  z: number;
  yaw: number; // heading; forward = (sin yaw, 0, cos yaw)
  pitch: number; // +up
  bank: number; // visual roll, +right wing down
  speed: number;
  liftVy: number;
  pitchSpring: Spring;
  turnSpring: Spring; // x = current yaw rate (rad/s), +left
  bankSpring: Spring;
  flapTimer: number; // cooldown remaining
  /** A press that came just before the cooldown ended: it flaps as soon as it does. */
  flapQueued: boolean;
  /** Seconds since the last flap; Bird uses it to animate the wing beat. */
  sinceFlap: number;
  /** Set during a step: what the bird touched (for SFX/FX). */
  contact: Contact;
  /** Strength (m/s into the surface) of this step's contact. */
  contactStrength: number;
  /** True only on the step a flap fired. */
  flapped: boolean;
  climbBeatTimer: number; // cooldown remaining
  /** Seconds since the last climb wingbeat; Bird animates it like a softer flap. */
  sinceClimbBeat: number;
  /** True only on the step a climb wingbeat fired. */
  climbBeat: boolean;
  trick: TrickState;
  /** Extra roll from a barrel roll, on top of `bank` (so the camera doesn't follow it). */
  spin: number;
  /** The bird's own flight (read every step, so the debug panel retunes it live). */
  tune: Readonly<FlightTuning>;
  /** The level's air (read every step, like `tune`). */
  air: Readonly<Air>;
  /** Metres the bird is under a soft surface (cloud or deep water; 0 out of it). */
  cloud: number;
  /** Seconds of the bird's breath under a soft surface used up (it recovers out of it). */
  cloudTime: number;
  /** Seconds since a thermal's updraft caught the bird (it pushes for `thermals.surgeTime`). */
  sinceUpdraft: number;
  /** Inside a thermal column this step (a launch fires on the way in). */
  inThermal: boolean;
  /** True only on the step an updraft caught the bird. */
  updrafted: boolean;
  /** 0..1 strength while `waterSkim` is actively accelerating the bird low over water. */
  waterSkimming: number;
  /** True while plunged past `cloudIn` under a soft surface (hysteresis for emergence). */
  inCloud: boolean;
  /** True only on the step the bird emerges from cloud or deep water with `emergeBoost > 0`. */
  emerged: boolean;
}

export function createFlightState(
  x = 0,
  y = 60,
  z = 0,
  yaw = 0,
  tune: Readonly<FlightTuning> = NEUTRAL_TUNING,
  air: Readonly<Air> = NEUTRAL_AIR,
): FlightState {
  return {
    x,
    y,
    z,
    yaw,
    pitch: 0,
    bank: 0,
    speed: Config.flight.cruiseSpeed * (tune.speed + air.speed),
    liftVy: 0,
    pitchSpring: { x: 0, v: 0 },
    turnSpring: { x: 0, v: 0 },
    bankSpring: { x: 0, v: 0 },
    flapTimer: 0,
    flapQueued: false,
    sinceFlap: 99,
    contact: 'none',
    contactStrength: 0,
    flapped: false,
    climbBeatTimer: 0,
    sinceClimbBeat: 99,
    climbBeat: false,
    trick: createTrickState(),
    spin: 0,
    tune,
    air,
    cloud: 0,
    cloudTime: 0,
    sinceUpdraft: 99,
    inThermal: false,
    updrafted: false,
    waterSkimming: 0,
    inCloud: false,
    emerged: false,
  };
}

export function surfaceAt(env: FlightEnv, x: number, z: number): number {
  return Math.max(env.groundAt(x, z), Config.world.waterLevel);
}

/**
 * 0 over water, 1 over land, blending across `shoreBlend` metres of terrain above the water so the
 * floor eases between the two at a shoreline instead of stepping by a couple of metres.
 */
export function landWeight(ground: number): number {
  return smoothstep(0, Config.flight.shoreBlend, ground - Config.world.waterLevel);
}

/** How far above the surface the bird's body is kept: a skim over water, a clear floor over land. */
export function floorMargin(ground: number): number {
  const c = Config.flight;
  return c.clearance + (c.groundHeight - c.clearance) * landWeight(ground);
}

/**
 * 1 where a soft surface is open to the bird: cloud always (it is soft wherever it is); water
 * only while the stick asks to go in (`breath`) or the bird is under it or still coming back
 * out (its breath not yet recovered), so level flight over deep water still skims and splashes.
 */
function softOpen(ground: number, breath: number, s: FlightState): number {
  if (ground >= Config.world.waterLevel) return 1;
  return breath > 0 || s.cloudTime > 0 ? 1 : 0;
}

export function stepFlight(s: FlightState, input: FlightInput, env: FlightEnv, dt: number): void {
  const c = Config.flight;
  const m = s.tune;
  const air = s.air;
  const water = Config.world.waterLevel;
  // The bird's own flap, shared by flaps, climb beats and their cap.
  const flapLift = c.flapLift * m.flapLift * air.lift;
  const flapCooldown = (c.flapCooldown * m.flapCooldown) / air.tempo;
  // The bird's own speed envelope (the Tern's is the model's).
  const cruise = c.cruiseSpeed * (m.speed + air.speed);
  const minSpeed = c.minSpeed * (m.speed + air.speed);
  const maxSpeed = c.maxSpeed * (m.topSpeed + air.topSpeed);
  const maxClimb = c.maxClimb * air.climb;
  const maxDive = c.maxDive * air.dive;
  s.flapped = false;
  s.climbBeat = false;
  s.updrafted = false;
  s.waterSkimming = 0;
  s.emerged = false;
  s.contact = 'none';
  s.contactStrength = 0;
  s.sinceFlap += dt;
  s.sinceClimbBeat += dt;
  advanceTrick(s, input.trickHeld ?? false, env, dt);
  if (input.trick) startTrick(s, input.trick, env);
  const tr = s.trick;
  const diving = tr.kind === 'dive';

  // --- Pitch -------------------------------------------------------------------------------
  // Climb authority fades out as speed approaches minSpeed, so holding "up" can never stall the
  // bird: it simply levels off and the nose drifts down until speed recovers. Slower birds keep a
  // proportionally forgiving fade band so calm glides still climb easily.
  const climbAuthority = smoothstep(minSpeed, minSpeed + 7 * Math.min(1, m.speed), s.speed);
  const steerY = clamp(input.steerY, -1, 1);
  let targetPitch = steerY > 0 ? steerY * maxClimb * climbAuthority : steerY * maxDive;
  if (s.speed < minSpeed) targetPitch -= (minSpeed - s.speed) * 0.04;
  // A dive-bomb holds the nose down, then pulls out firmly (terrain assist still applies).
  if (diving)
    targetPitch = tr.pulling
      ? Config.tricks.pullPitch * m.pullPitch * (1 - tr.t / Config.tricks.pullTime)
      : -Config.tricks.divePitch;

  // The stick asking for a descent (or a dive-bomb): that is what opens a soft surface.
  const descend = diving ? 1 : smoothstep(0.05, 0.25, -steerY);
  const cloudDepth = c.cloudDepth * m.cloudDepth;
  const cloudHold = c.cloudHold * m.cloudHold;

  // Terrain assist: sample the surface where we will be shortly and lift the nose if it would
  // put us underground. Forgiving by design; the player should rarely notice it working.
  const fx = Math.sin(s.yaw);
  const fz = Math.cos(s.yaw);
  const ahead = Math.max(1, s.speed * c.terrainLookahead);
  // Each sample asks for its own margin: a wide berth over land (the floor plus room to level out),
  // the old skim margin over water.
  // Over a soft surface it asks for nothing (soft water only while the stick asks to go in).
  let needed = -Infinity;
  for (let k = 1; k <= 2; k++) {
    const ax = s.x + fx * ahead * (k / 2);
    const az = s.z + fz * ahead * (k / 2);
    const g = env.groundAt(ax, az);
    let margin = c.clearance * 3 + (c.groundHeight * 1.5 - c.clearance * 3) * landWeight(g);
    if (env.softAt)
      margin += (-cloudDepth - margin) * env.softAt(ax, az) * (g >= water ? 1 : descend);
    needed = Math.max(needed, Math.max(g, water) + margin);
  }
  const shortfall = needed - s.y;
  if (shortfall > 0) {
    targetPitch = Math.max(targetPitch, Math.min(maxClimb, (shortfall / ahead) * c.terrainAssist));
  }

  // Ground cushion: over land the nose-down allowance shrinks to zero as the bird nears its floor
  // (`groundHeight`), so a dive flattens into a glide along the ground instead of running into it.
  // Water is left out on purpose: skimming and splashing there is part of the game.
  const here = env.groundAt(s.x, s.z);
  const land = landWeight(here);
  // A soft surface (0..1 here; its top is the cloud, or the water over the seabed): the bird
  // glides into it. While the stick asks for a descent, its cushion's floor drops from the
  // resting skim (over cloud `cloudSkim`, brushing the tops; over water the usual skim) to
  // `cloudDepth` under the top, so any descent slips in and levels out inside. It allows the
  // bird a breath (`cloudHold` s under); then, or as soon as the stick is let go, that floor rises
  // back to the skim and the bird is eased up through it, a shallow climb that levels at the top.
  const softTop = Math.max(here, water);
  const breath = descend * (1 - smoothstep(cloudHold * 0.5, cloudHold, s.cloudTime));
  // Soft water is soft only while the bird goes in or is coming back out: otherwise level flight
  // over it skims and splashes off it as over any water. Cloud is soft wherever it is.
  const soft = (env.softAt ? env.softAt(s.x, s.z) : 0) * softOpen(here, breath, s);
  const skim = floorMargin(here);
  const rest = skim + (c.cloudSkim - skim) * soft * land;
  // The cushion's floor over the top here, m above it (under it in the soft surface).
  const cushion = rest - (rest + cloudDepth) * breath * soft;
  // Full strength wherever the surface is soft at all: softness already sets how deep it lets
  // the bird (a shallower lagoon, a shallower dive), so a half-soft cushion would only half level.
  const opened = smoothstep(0, 0.15, soft);
  const cushioned = Math.max(land, opened);
  if (cushioned > 0) {
    // Judge the height we will have in `groundLead` seconds at the current sink rate, not the one
    // we have now: the pitch spring lags, so a steep dive must start easing out well before the floor.
    const sink = Math.max(0, -(Math.sin(s.pitch) * s.speed + s.liftVy));
    const free = smoothstep(0, c.groundCushion, s.y - softTop - cushion - sink * c.groundLead);
    targetPitch = Math.max(targetPitch, -maxDive * (1 - cushioned * (1 - free)));
  }
  // Under that floor (the breath running out, or a dive carried past it) the nose lifts with the
  // distance, but only to `cloudClimb`: the bird rises gently and levels as it reaches the floor,
  // with no leap out of the cloud.
  // Judged `cloudLead` s ahead at the current climb, so the nose is already level as it arrives
  // (the pitch spring lags; judged where it is now, the bird would overshoot the tops).
  const climb = Math.max(0, Math.sin(s.pitch) * s.speed + s.liftVy);
  const under = soft > 0 ? softTop + cushion - s.y - climb * c.cloudLead : 0;
  if (under > 0)
    targetPitch = Math.max(targetPitch, soft * Math.min(c.cloudClimb, under * c.cloudPitch));
  // Coming back out (the breath spent or the stick let go, and not asking to climb), the nose
  // is held to the line that brings the bird level at its skim, down as well as up: left to
  // relax on its own after the climb out, it carried the bird metres past the top.
  if (soft > 0 && s.cloudTime > 0 && breath <= 0 && steerY <= 0 && !diving) {
    // (Aimed a little over the skim: settling a hair under it, the water's floor would catch
    // the bird with a splash and a hop as soon as the surface closed again.)
    const hold = clamp((under + 0.3) * c.cloudPitch, -c.cloudClimb, c.cloudClimb);
    targetPitch += (hold - targetPitch) * soft;
  }

  // Soft altitude bounds bias the nose too, so the push feels like a gentle hand, not a wall.
  const over = s.y - (water + c.maxAltitude);
  if (over > 0) targetPitch = Math.min(targetPitch, -over * 0.01);

  springStep(s.pitchSpring, targetPitch, c.pitchOmega * air.ease * (diving ? 1.5 : 1), dt);
  const pitchMin = diving ? -Config.tricks.divePitch - 0.1 : -maxDive - 0.1;
  s.pitch = clamp(s.pitchSpring.x, pitchMin, maxClimb + 0.1);

  // --- Turning & bank ------------------------------------------------------------------------
  // The yaw *rate* follows the input through a critically damped spring: turns ease in and out
  // with no overshoot, and releasing input naturally levels the wings because bank is derived
  // from the current turn rate.
  const steerX = clamp(input.steerX, -1, 1);
  const turn = m.turn * air.turn;
  springStep(s.turnSpring, -steerX * c.maxTurnRate * turn, c.turnOmega * turn * air.ease, dt);
  s.yaw += s.turnSpring.x * dt;
  const targetBank = clamp(-s.turnSpring.x * c.bankPerTurn, -c.maxBank, c.maxBank);
  springStep(s.bankSpring, targetBank, c.bankOmega * air.ease, dt);
  s.bank = s.bankSpring.x;

  // --- Speed ---------------------------------------------------------------------------------
  // dv/dt = -g*sin(pitch) (dive gains, climb loses) + relaxation toward cruise. Nose-down gets a
  // stronger pull and speed above cruise bleeds off slowly, so a dive builds real speed (about
  // 70 m/s flat out vs 26 cruise) and that speed carries through the pull-up into a zoom climb.
  // A dive-bomb pulls harder and may run past the usual top speed.
  const g =
    c.gravityAlongPath *
    air.gravity *
    (s.pitch < 0 ? c.diveGravity * m.diveGravity * (diving ? Config.tricks.diveGravity : 1) : 1);
  const top = maxSpeed + (diving ? Config.tricks.diveExtraSpeed * m.diveExtraSpeed : 0);
  const relax = s.speed > cruise ? c.speedRelaxFast * m.bleed * air.bleed : c.speedRelax;
  let accel = -g * Math.sin(s.pitch) + (cruise - s.speed) * relax;
  if (s.speed > top) accel -= (s.speed - top) * 1.5;
  if (s.speed < minSpeed) accel += (minSpeed - s.speed) * 2;
  // A skimming bird (the Swallow) draws speed from the air cushion low over water, more the
  // lower it flies. The relaxation above balances it near twice cruise, so a long skim settles
  // rather than runs away; it never pushes past the usual top speed.
  if (m.waterSkim > 0 && s.speed < maxSpeed && s.y >= water && env.groundAt(s.x, s.z) < water) {
    const h = s.y - water - c.clearance;
    if (h < c.skimHeight) {
      const k = 1 - Math.max(0, h) / c.skimHeight;
      accel += m.waterSkim * k;
      s.waterSkimming = k;
    }
  }
  s.speed = Math.max(minSpeed * 0.6, s.speed + accel * dt);

  // --- Flap ----------------------------------------------------------------------------------
  // Taper the lift near the ceiling so mashing flap cannot punch through it.
  const ceilingFade = 1 - smoothstep(c.maxAltitude - 30, c.maxAltitude, s.y - water);
  // A press in the last flapBuffer s of the cooldown is kept, not dropped: rhythmic tapping is
  // never quite in step with the cooldown, and a lost tap reads as the game ignoring you. Earlier
  // presses are still dropped, so a flap never comes long after the tap that asked for it.
  const flapCap = c.flapSpeedCap * (m.speed + air.speed);
  if (input.flap && s.flapTimer > 0 && s.flapTimer <= c.flapBuffer) s.flapQueued = true;
  s.flapTimer = Math.max(0, s.flapTimer - dt);
  if ((input.flap || s.flapQueued) && s.flapTimer <= 0) {
    s.flapQueued = false;
    s.flapTimer = flapCooldown;
    s.sinceFlap = 0;
    s.flapped = true;
    s.liftVy = Math.min(s.liftVy + flapLift * ceilingFade, flapLift * 1.6);
    // Past the cap a flap only lifts: it never takes speed away, it just stops adding it.
    if (air.stroke <= 0 && s.speed < flapCap) s.speed = Math.min(s.speed + c.flapBoost, flapCap);
  }
  // A stroke's push swells and dies away over its time (6u(1-u) adds up to 1), so it gathers the
  // bird up instead of jolting it, and leaves it with a long glide.
  if (air.stroke > 0 && s.sinceFlap < air.strokeTime && s.speed < flapCap) {
    const u = s.sinceFlap / air.strokeTime;
    s.speed = Math.min(s.speed + ((air.stroke * 6 * u * (1 - u)) / air.strokeTime) * dt, flapCap);
  }

  // --- Climb wingbeats -----------------------------------------------------------------------
  // Steering up with the nose up, the bird works for its height: steady beats, each a small lift
  // and push, stronger the steeper the climb. Much softer than a flap (which still matters), and
  // skipped right after one so the two never stack into a double beat.
  s.climbBeatTimer = Math.max(0, s.climbBeatTimer - dt);
  if (
    steerY > 0.15 &&
    tr.kind === null &&
    s.pitch > c.climbBeatPitch &&
    s.climbBeatTimer <= 0 &&
    s.sinceFlap > flapCooldown
  ) {
    s.climbBeatTimer = c.climbBeatInterval / air.tempo;
    s.sinceClimbBeat = 0;
    s.climbBeat = true;
    const steep = smoothstep(c.climbBeatPitch, maxClimb, s.pitch);
    s.liftVy = Math.min(
      s.liftVy + c.climbBeatLift * air.lift * m.climbBeat * (0.5 + 0.5 * steep) * ceilingFade,
      flapLift * 1.6,
    );
    s.speed += c.climbBeatBoost * m.climbBeat;
  }

  // --- Vertical extras: updrafts and soft bounds ---------------------------------------------
  // A column is crossed in about a second at cruise and is narrower than the bird's turn, so a
  // lift felt only while inside it barely registers. Instead the way in latches a launch: a
  // timed push that carries on after the bird has flown out the far side.
  const T = Config.thermals;
  const inThermal = env.thermalAt(s.x, s.y, s.z) > 0;
  if (inThermal && !s.inThermal && s.sinceUpdraft > T.cooldown) {
    s.sinceUpdraft = 0;
    s.updrafted = true;
    s.speed = Math.min(s.speed + T.boost, maxSpeed + T.boost);
  }
  s.inThermal = inThermal;
  if (s.sinceUpdraft < T.surgeTime) {
    // Swells in over a fifth of the surge (a jolt reads as a hit, not a lift), holds, then
    // eases off over the last half so the climb rounds over into a glide.
    const u = s.sinceUpdraft / T.surgeTime;
    const swell = smoothstep(0, 0.2, u) * (1 - smoothstep(0.5, 1, u));
    s.liftVy += T.surge * m.thermal * swell * ceilingFade * dt;
  }
  s.sinceUpdraft += dt;
  // A hovering climber (the Kestrel) corkscrews upward as it barrel-rolls: `rollLift` m/s of
  // upward lift spread smoothly across each full turn (proportional to spin progress).
  if ((tr.kind === 'rollL' || tr.kind === 'rollR') && m.rollLift > 0)
    s.liftVy = Math.min(
      s.liftVy + ((m.rollLift * tr.rate) / (Math.PI * 2)) * ceilingFade * dt,
      flapLift * 1.6,
    );
  const minY = water + c.minAltitude;
  // (Not while a soft surface is open: under deep water it would build up and fling the bird out.)
  if (s.y < minY) s.liftVy += (minY - s.y) * c.boundsPush * 20 * dt * (1 - opened);
  if (over > 0) s.liftVy -= over * c.boundsPush * 20 * dt;
  if (soft > 0 && s.y < softTop) {
    // Inside, cloud and water are thick: they soak up the bird's sinking, so a dive slows into a
    // glide rather than plunging, and damp any extra lift (a flap's) so nothing throws it out.
    const drag = c.cloudDrag * m.cloudDrag;
    s.liftVy -= s.liftVy * soft * expDecay(drag, dt);
    const sinking = Math.sin(s.pitch) * s.speed + s.liftVy;
    if (sinking < 0) s.liftVy -= sinking * soft * expDecay(drag, dt);
  }
  s.liftVy -= s.liftVy * expDecay(c.liftDecay, dt);

  // --- Integrate -----------------------------------------------------------------------------
  const cp = Math.cos(s.pitch);
  const vy = Math.sin(s.pitch) * s.speed + s.liftVy;
  // A roll hops sideways (to its own side) by rollHop per turn.
  const along = cp * s.speed;
  let side = 0;
  if (tr.kind === 'rollL' || tr.kind === 'rollR')
    side =
      ((tr.kind === 'rollR' ? 1 : -1) * Config.tricks.rollHop * m.rollHop * tr.rate) /
      (Math.PI * 2);
  // Right of the heading is (-cos yaw, 0, sin yaw).
  s.x += (fx * along - fz * side) * dt;
  s.z += (fz * along + fx * side) * dt;
  s.y += vy * dt;

  // --- Floor ---------------------------------------------------------------------------------
  // Never a crash. Over land the cushion above should keep the bird off its floor; if a steep
  // slope still catches it, it is simply carried up and along with no bounce and no lost speed, so
  // it reads as gliding over the ground, never into it. The level's collide() may still glance it
  // off a steep wall (that is what the 'ground' flag is for); the FX for it come from there.
  // Water keeps the old soft bounce, splash and slowdown: skimming it is part of the game.
  const ground = env.groundAt(s.x, s.z);
  const surface = Math.max(ground, water);
  const softNow = (env.softAt ? env.softAt(s.x, s.z) : 0) * softOpen(ground, breath, s);
  // A soft surface lets the bird under its top, down to `cloudDip` at most (a backstop: the
  // cushion turns it well before), and under water never onto the seabed.
  const margin = floorMargin(ground);
  let floor = surface + margin - (margin + c.cloudDip) * softNow;
  if (ground < water) floor = Math.max(floor, ground + c.clearance);
  s.cloud = softNow > 0 ? Math.max(0, surface - s.y) : 0;
  // Hysteresis matches Game.stepCloud: a real plunge crosses `cloudIn`, and surfacing clears it.
  // A plunger (the Kingfisher) bursts out with forward speed and a modest upward pop.
  if (s.cloud > c.cloudIn) {
    s.inCloud = true;
  } else if (s.inCloud && s.cloud <= 0) {
    s.inCloud = false;
    if (m.emergeBoost > 0) {
      s.emerged = true;
      s.speed = Math.min(s.speed + m.emergeBoost, maxSpeed + m.emergeBoost);
      s.liftVy = Math.min(s.liftVy + m.emergeBoost * 0.45 * ceilingFade, flapLift * 1.6);
    }
  }
  // The breath is spent under the surface and comes back out of it.
  if (s.cloud > 0) s.cloudTime += dt;
  else s.cloudTime = Math.max(0, s.cloudTime - dt * c.cloudRecover);
  if (s.y < floor && s.y < water) {
    // Under water and down at the seabed's clearance: carried along it, no splash or bounce.
    s.y = floor;
    if (s.pitchSpring.x < 0) {
      s.pitchSpring.x *= 0.5;
      s.pitchSpring.v = Math.max(s.pitchSpring.v, 0.8);
    }
  } else if (s.y < floor) {
    const onLand = ground >= water;
    s.contact = onLand ? 'ground' : 'water';
    s.contactStrength = Math.max(0, -vy);
    s.y = floor;
    // Either way the nose comes up a little, so the bird levels out instead of grinding down.
    if (s.pitchSpring.x < 0) {
      s.pitchSpring.x *= 0.5;
      s.pitchSpring.v = Math.max(s.pitchSpring.v, 0.8);
    }
    if (!onLand) {
      s.liftVy = Math.max(s.liftVy, (s.contactStrength * c.bounce + 1.5) * m.waterBounce);
      // A skimming bird touches water without losing speed.
      if (m.waterSkim <= 0) s.speed -= s.speed * c.skimSlowdown * dt;
    }
  }
}

/** Unit forward vector of the nose, written into `out` (no allocation). */
export function forwardOf(s: FlightState, out: { x: number; y: number; z: number }): void {
  const cp = Math.cos(s.pitch);
  out.x = Math.sin(s.yaw) * cp;
  out.y = Math.sin(s.pitch);
  out.z = Math.cos(s.yaw) * cp;
}

/**
 * A push from outside the bird (a reached lantern): a forward surge and some lift. The surge
 * bleeds off through the usual over-maxSpeed drag, and lift shares the flap cap so a gust on
 * top of flaps never launches the bird.
 */
export function gust(s: FlightState, boost: number, lift: number): void {
  const c = Config.flight;
  const top = c.maxSpeed * (s.tune.topSpeed + s.air.topSpeed);
  s.speed = Math.min(s.speed + boost, top + boost);
  s.liftVy = Math.min(s.liftVy + lift, c.flapLift * s.tune.flapLift * 1.6);
}
