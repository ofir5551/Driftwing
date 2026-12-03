import { describe, expect, it } from 'vitest';
import { Config } from '../src/core/Config';
import { UNLOCKS, unlockAt } from '../src/core/Journey';
import { Progress } from '../src/core/Progress';
import {
  createFlightState,
  NEUTRAL_TUNING,
  stepFlight,
  type FlightEnv,
  type FlightInput,
  type FlightTuning,
} from '../src/player/FlightModel';
import { startTrick } from '../src/player/Tricks';
import { SPECIES, speciesDef } from '../src/player/Species';
import { CanyonWorld } from '../src/world/canyon/CanyonWorld';
import { CityWorld } from '../src/world/city/CityWorld';
import { Wisps } from '../src/world/Wisps';
import { flyBot } from './helpers';

const DT = 1 / 60;
const flat = (h: number): FlightEnv => ({ groundAt: () => h, thermalAt: () => 0 });
const TERN = Config.species.tern;
const SWALLOW = Config.species.swallow;
const CRANE = Config.species.crane;
const FALCON = Config.species.falcon;
const KINGFISHER = Config.species.kingfisher;
const OWL = Config.species.owl;
const KESTREL = Config.species.kestrel;
const PHOENIX = Config.species.phoenix;

function fly(tune: FlightTuning, seconds: number, inp: FlightInput, y = 60, env = flat(-50)) {
  const s = createFlightState(0, y, 0, 0, tune);
  let water = 0;
  let flaps = 0;
  let maxSkim = 0;
  for (let t = 0; t < seconds; t += DT) {
    stepFlight(s, inp, env, DT);
    if (s.contact === 'water') water++;
    if (s.flapped) flaps++;
    maxSkim = Math.max(maxSkim, s.waterSkimming);
  }
  return { s, water, flaps, maxSkim };
}

describe('Species', () => {
  it('flies the Tern exactly as the bare model', () => {
    for (const k of Object.keys(NEUTRAL_TUNING) as (keyof FlightTuning)[])
      expect(TERN[k]).toBe(NEUTRAL_TUNING[k]);
    const inp: FlightInput = { steerX: 0.6, steerY: 0.3, flap: true };
    expect(fly(TERN, 4, inp).s).toEqual({ ...fly(NEUTRAL_TUNING, 4, inp).s, tune: TERN });
  });

  it('keeps every bird within reach of the wisp planner', () => {
    for (const b of SPECIES) {
      // What reaches a wisp is the turning circle (speed / turn rate), not either alone: the
      // Phoenix's speed is matched by its turn, and nimble hoverers (Kestrel) turn tighter still.
      const circle = b.tuning.speed / b.tuning.turn;
      expect(circle, b.id).toBeGreaterThanOrEqual(0.75);
      expect(circle, b.id).toBeLessThanOrEqual(1.25);
      for (const k of ['flapLift', 'bleed'] as const) {
        expect(b.tuning[k], `${b.id}.${k}`).toBeGreaterThanOrEqual(0.75);
        expect(b.tuning[k], `${b.id}.${k}`).toBeLessThanOrEqual(1.25);
      }
      expect(b.tuning.flapCooldown, `${b.id}.flapCooldown`).toBeGreaterThanOrEqual(0.65);
      expect(b.tuning.flapCooldown, `${b.id}.flapCooldown`).toBeLessThanOrEqual(1.25);
    }
  });

  it('cruises each bird at its own speed, with the Phoenix far faster than the rest', () => {
    const inp: FlightInput = { steerX: 0, steerY: 0, flap: false };
    const cruise = (tune: FlightTuning) => fly(tune, 10, inp).s.speed;
    for (const b of SPECIES) {
      const target = Config.flight.cruiseSpeed * b.tuning.speed;
      expect(cruise(b.tuning), b.id).toBeCloseTo(target, 0);
      expect(createFlightState(0, 60, 0, 0, b.tuning).speed, b.id).toBeCloseTo(target, 5);
    }
    const others = SPECIES.filter((b) => b.id !== 'phoenix').map((b) => cruise(b.tuning));
    expect(cruise(PHOENIX)).toBeGreaterThan(Math.max(...others) * 1.4);
    expect(cruise(PHOENIX)).toBeGreaterThan(Config.flight.cruiseSpeed * 1.5);
  });

  it('turns the Swallow sharper than the Tern', () => {
    const inp: FlightInput = { steerX: 1, steerY: 0, flap: false };
    const tern = fly(TERN, 1, inp).s;
    const swallow = fly(SWALLOW, 1, inp).s;
    expect(Math.abs(swallow.yaw)).toBeGreaterThan(Math.abs(tern.yaw) * 1.15);
  });

  it("darts the Swallow's roll further aside, with a burst of speed", () => {
    const roll = (tune: FlightTuning) => {
      const s = createFlightState(0, 60, 0, 0, tune);
      const env = flat(-50);
      expect(startTrick(s, 'rollR', env)).toBe(true);
      const v0 = s.speed;
      let minX = 0;
      for (let t = 0; t < 1.2; t += DT) {
        stepFlight(s, { steerX: 0, steerY: 0, flap: false }, env, DT);
        minX = Math.min(minX, s.x);
      }
      return { side: -minX, kick: v0 - Config.flight.cruiseSpeed }; // right of +z is -x
    };
    const tern = roll(TERN);
    const swallow = roll(SWALLOW);
    expect(tern.kick).toBe(0);
    expect(swallow.kick).toBe(SWALLOW.rollBoost);
    expect(swallow.side).toBeGreaterThan(tern.side * 2);
  });

  it('speeds the Swallow up low over water, reports waterSkimming, and only over water', () => {
    // Nose down over open water: the bird runs along just above it, bouncing off now and then.
    const inp: FlightInput = { steerX: 0, steerY: -0.8, flap: false };
    const tern = fly(TERN, 6, inp, 12, flat(-30));
    const swallow = fly(SWALLOW, 6, inp, 12, flat(-30));
    expect(swallow.s.speed).toBeGreaterThan(tern.s.speed + 8);
    expect(swallow.s.speed).toBeLessThanOrEqual(Config.flight.maxSpeed);
    expect(tern.maxSkim).toBe(0);
    expect(swallow.maxSkim).toBeGreaterThan(0.5);
    // A long skim settles instead of running away to top speed.
    expect(fly(SWALLOW, 30, inp, 12, flat(-30)).s.speed).toBeLessThan(Config.flight.maxSpeed - 8);
    // Over land the same flight gains nothing from it.
    const land = Config.world.waterLevel + 1;
    const overLand = fly(SWALLOW, 6, inp, 12, flat(land));
    expect(overLand.s.speed).toBeLessThan(swallow.s.speed - 8);
    expect(overLand.maxSkim).toBe(0);
  });

  it('lifts the Crane far higher than the Tern in the same thermal', () => {
    const column: FlightEnv = { groundAt: () => -50, thermalAt: () => 1 };
    const inp: FlightInput = { steerX: 0, steerY: 0, flap: false };
    const climb = (tune: FlightTuning) => fly(tune, 4, inp, 60, column).s.y - 60;
    expect(climb(TERN)).toBeGreaterThan(2);
    expect(climb(CRANE)).toBeGreaterThan(climb(TERN) * 1.5);
    // Out of a thermal it climbs like any bird.
    expect(fly(CRANE, 3, inp).s.y).toBeCloseTo(fly(TERN, 3, inp).s.y, 0);
  });

  it('carries dive speed further on the Crane, less far on the Swallow', () => {
    const after = (tune: FlightTuning) => {
      const s = createFlightState(0, 60, 0, 0, tune);
      s.speed = 55;
      for (let t = 0; t < 3; t += DT)
        stepFlight(s, { steerX: 0, steerY: 0, flap: false }, flat(-50), DT);
      return s.speed;
    };
    expect(after(CRANE)).toBeGreaterThan(after(TERN) + 1.5);
    expect(after(SWALLOW)).toBeLessThan(after(TERN) - 1);
  });

  it('stoops the Falcon faster and pulls out steeper into a zoom climb', () => {
    const stoop = (tune: FlightTuning) => {
      const s = createFlightState(0, 280, 0, 0, tune);
      const env = flat(0);
      const inp: FlightInput = {
        steerX: 0,
        steerY: 0,
        flap: false,
        trick: 'dive',
        trickHeld: true,
      };
      let peakSpeed = 0;
      let peakPullPitch = -Infinity;
      let contacts = 0;
      let minY = s.y;
      for (let t = 0; t < 7; t += DT) {
        stepFlight(s, inp, env, DT);
        inp.trick = null;
        peakSpeed = Math.max(peakSpeed, s.speed);
        if (s.trick.pulling) peakPullPitch = Math.max(peakPullPitch, s.pitch);
        if (s.contact !== 'none') contacts++;
        minY = Math.min(minY, s.y);
      }
      return { peakSpeed, peakPullPitch, zoomGain: s.y - minY, contacts };
    };
    const tern = stoop(TERN);
    const falcon = stoop(FALCON);
    expect(falcon.contacts).toBe(0);
    expect(falcon.peakSpeed).toBeGreaterThan(tern.peakSpeed + 12);
    expect(falcon.peakPullPitch).toBeGreaterThan(tern.peakPullPitch * 1.8);
    expect(falcon.zoomGain).toBeGreaterThan(tern.zoomGain * 2);
  });

  it('lets the Kingfisher plunge deeper and longer, burst out on emergence, and bounce higher off water', () => {
    const softCloud: FlightEnv = { groundAt: () => 40, thermalAt: () => 0, softAt: () => 1 };
    const plunge = (tune: FlightTuning) => {
      const s = createFlightState(0, 70, 0, 0, tune);
      let deepest = 0;
      let run = 0;
      let longest = 0;
      let emergedCount = 0;
      let speedAtEmerge = 0;
      let liftAtEmerge = 0;
      let speedBeforeEmerge = 0;
      for (let t = 0; t < 14; t += DT) {
        const prevSpeed = s.speed;
        stepFlight(s, { steerX: 0, steerY: -1, flap: false }, softCloud, DT);
        deepest = Math.max(deepest, s.cloud);
        run = s.cloud > Config.flight.cloudIn ? run + DT : 0;
        longest = Math.max(longest, run);
        if (s.emerged) {
          emergedCount++;
          speedBeforeEmerge = prevSpeed;
          speedAtEmerge = s.speed;
          liftAtEmerge = s.liftVy;
        }
      }
      return { deepest, longest, emergedCount, speedBeforeEmerge, speedAtEmerge, liftAtEmerge };
    };
    const tern = plunge(TERN);
    const kf = plunge(KINGFISHER);
    expect(kf.deepest).toBeGreaterThan(tern.deepest + 1.5);
    expect(kf.longest).toBeGreaterThan(tern.longest * 1.6);
    expect(tern.emergedCount).toBe(0);
    expect(kf.emergedCount).toBeGreaterThanOrEqual(1);
    expect(kf.speedAtEmerge).toBeGreaterThan(kf.speedBeforeEmerge + KINGFISHER.emergeBoost * 0.8);
    expect(kf.liftAtEmerge).toBeGreaterThan(3);

    // Regular water contact rebounds punchier on the Kingfisher.
    const bounce = (tune: FlightTuning) => {
      const s = createFlightState(
        0,
        Config.world.waterLevel + Config.flight.clearance + 0.05,
        0,
        0,
        tune,
      );
      s.pitchSpring.x = -0.5;
      s.pitch = -0.5;
      stepFlight(s, { steerX: 0, steerY: -1, flap: false }, flat(-30), DT);
      expect(s.contact).toBe('water');
      return s.liftVy;
    };
    expect(bounce(KINGFISHER)).toBeGreaterThan(bounce(TERN) * 1.25);
  });

  it('glides the Owl calmly and slowly, draws wisps wider, and holds flow longer', () => {
    // Slower calm cruise and tighter turning circle.
    const owl = fly(OWL, 8, { steerX: 0, steerY: 0, flap: false }).s;
    const tern = fly(TERN, 8, { steerX: 0, steerY: 0, flap: false }).s;
    expect(owl.speed).toBeLessThan(tern.speed - 3);
    expect(OWL.speed / OWL.turn).toBeLessThan(TERN.speed / TERN.turn);
    // Forgiving climb authority even at its slower cruise speed.
    const owlClimb = fly(OWL, 4, { steerX: 0, steerY: 1, flap: false }, 80).s;
    expect(owlClimb.y).toBeGreaterThan(100);
    expect(owlClimb.speed).toBeGreaterThan(Config.flight.minSpeed * OWL.speed * 0.85);

    // Wider wisp magnet radius via Wisps.magnetScale.
    const pullTest = (magnetScale: number) => {
      const wisps = new Wisps(
        7,
        () => 0,
        () => null,
      );
      wisps.magnetScale = magnetScale;
      // Place one alive wisp at 1.25x base magnetRadius (outside Tern's reach, inside Owl's 1.5x).
      const dist = Config.wisps.magnetRadius * 1.25;
      const w = wisps.list[0];
      w.alive = true;
      w.x = 0;
      w.y = 60;
      w.z = dist;
      w.grow = 1;
      wisps.update(0.1, 0, 60, 0, 0, () => {});
      return dist - Math.hypot(w.x, w.y - 60, w.z);
    };
    expect(pullTest(TERN.magnet)).toBeCloseTo(0, 5);
    expect(pullTest(OWL.magnet)).toBeGreaterThan(0.5);

    // Longer flow grace via Progress.graceScale.
    const drainTest = (graceScale: number) => {
      const p = new Progress();
      p.graceScale = graceScale;
      for (let i = 0; i < 10; i++) p.collect();
      const before = p.flow;
      // Step just past normal grace but still inside Owl's 1.6x grace.
      const wait = Config.flow.grace * 1.3;
      for (let t = 0; t < wait; t += 0.1) p.update(0.1);
      return before - p.flow;
    };
    expect(drainTest(TERN.flowGrace)).toBeGreaterThan(0);
    expect(drainTest(OWL.flowGrace)).toBe(0);
  });

  it('flaps the Kestrel rapidly, climbs strongly, and corkscrews upward on barrel rolls', () => {
    // Rapid flaps.
    const ternFlap = fly(TERN, 3, { steerX: 0, steerY: 0, flap: true });
    const kestrelFlap = fly(KESTREL, 3, { steerX: 0, steerY: 0, flap: true });
    expect(kestrelFlap.flaps).toBeGreaterThan(ternFlap.flaps + 1);
    // Stronger climb wingbeats without flapping.
    const ternClimb = fly(TERN, 4, { steerX: 0, steerY: 1, flap: false }, 80).s;
    const kestrelClimb = fly(KESTREL, 4, { steerX: 0, steerY: 1, flap: false }, 80).s;
    expect(kestrelClimb.y).toBeGreaterThan(ternClimb.y + 3);
    // Rising corkscrew barrel roll with a tighter sideways hop.
    const roll = (tune: FlightTuning) => {
      const s = createFlightState(0, 100, 0, 0, tune);
      const env = flat(-50);
      expect(startTrick(s, 'rollR', env)).toBe(true);
      let minX = 0;
      let maxY = s.y;
      for (let t = 0; t < 1.5; t += DT) {
        stepFlight(s, { steerX: 0, steerY: 0, flap: false }, env, DT);
        minX = Math.min(minX, s.x);
        maxY = Math.max(maxY, s.y);
      }
      return { side: -minX, rise: maxY - 100 };
    };
    const ternRoll = roll(TERN);
    const kestrelRoll = roll(KESTREL);
    expect(kestrelRoll.side).toBeLessThan(ternRoll.side * 0.75);
    expect(kestrelRoll.rise).toBeGreaterThan(ternRoll.rise + 5);
  });

  it('lets every bird fly the open canyons as well as the Tern, and Neon Bay at all', () => {
    // A fresh world for every flight: a world's wisp planner keeps state between flights.
    const solid = () => false;
    const run = (make: () => CityWorld | CanyonWorld, tune: FlightTuning) => {
      const w = make();
      return flyBot(w, w.layout.spawn, 42, 90, solid, tune).got;
    };
    const canyon = () => new CanyonWorld(42);
    const tern = run(canyon, TERN);
    for (const b of SPECIES) expect(run(canyon, b.tuning), b.id).toBeGreaterThan(tern * 0.8);
    // Neon Bay is the skill level: its runs change lanes and turn tight, so a slow turner pays
    // (the Crane gathers ~45-65 % of the Tern's there). Every bird must still gather a fair
    // share, pooled over three seeds (one seed's route is chaotic: a different tower ahead sends
    // the bot somewhere else entirely).
    const cities = [42, 2024, 99].map((seed) => () => new CityWorld(seed));
    const pooled = (tune: FlightTuning) => cities.reduce((sum, city) => sum + run(city, tune), 0);
    const cityTern = pooled(TERN);
    for (const b of SPECIES) expect(pooled(b.tuning), b.id).toBeGreaterThan(cityTern * 0.4);
  });

  it('makes the Phoenix the last thing on the journey', () => {
    const last = [...UNLOCKS].sort((a, b) => unlockAt(a.id) - unlockAt(b.id)).at(-1);
    expect(last?.id).toBe('phoenix');
    for (const b of SPECIES)
      if (b.unlock && b.id !== 'phoenix')
        expect(unlockAt(b.unlock)).toBeLessThan(unlockAt('phoenix'));
  });

  it('dresses each bird in its own plumage by default', () => {
    expect(speciesDef('tern').plumage).toBe('sea');
    expect(speciesDef('swallow').plumage).toBe('swallow');
    expect(speciesDef('crane').plumage).toBe('crane');
    expect(speciesDef('falcon').plumage).toBe('falcon');
    expect(speciesDef('kingfisher').plumage).toBe('kingfisher');
    expect(speciesDef('owl').plumage).toBe('owl');
    expect(speciesDef('kestrel').plumage).toBe('kestrel');
    expect(speciesDef('phoenix').plumage).toBe('phoenix');
  });
});
