import { describe, expect, it } from 'vitest';
import { MODES, ORBIT_KEYS } from '../src/audio/scales';
import { ORBIT_MUSIC } from '../src/audio/styles';
import { Config } from '../src/core/Config';
import { LEVEL_LIST } from '../src/levels';
import { Orbit } from '../src/levels/Orbit';
import type { Spawn, World } from '../src/levels/World';
import {
  createFlightState,
  NEUTRAL_AIR,
  NEUTRAL_TUNING,
  stepFlight,
  type FlightInput,
  type FlightTuning,
} from '../src/player/FlightModel';
import { avoid, glance } from '../src/world/orbit/collide';
import { Orbiter, orbitRadius } from '../src/world/orbit/gravity';
import { bakeNoiseTile, TILE } from '../src/world/orbit/noiseTile';
import { OrbitLayout, bodyDist, type Body } from '../src/world/orbit/OrbitLayout';
import { flyBot } from './helpers';

const O = Config.orbit;
const DT = 1 / 60;
const env = { groundAt: () => O.deck, thermalAt: () => 0 };
const stick = (steerX = 0, steerY = 0): FlightInput => ({ steerX, steerY, flap: false });

const build = async (seed: number): Promise<{ world: World; spawn: Spawn }> =>
  (await Orbit.load())(seed);

describe('orbit layout', () => {
  it('is the same for a seed, and differs between seeds', () => {
    const all = (seed: number): (Body | null)[] => {
      const L = new OrbitLayout(seed);
      const out: (Body | null)[] = [];
      for (let i = -6; i < 6; i++) for (let j = -6; j < 6; j++) out.push(L.body(i, j));
      return out;
    };
    expect(all(7)).toEqual(all(7));
    expect(all(7)).not.toEqual(all(8));
  });

  it('opens on empty sky with a clear run through the garden ring', () => {
    for (const seed of [1337, 42, 7]) {
      const L = new OrbitLayout(seed);
      const s = L.spawn;
      for (let z = 0; z < L.homeRing.z + 60; z += 5) {
        const y = s.y + (L.homeRing.y - s.y) * Math.min(1, z / 300);
        expect(L.solid(s.x, y, z), `z ${z}`).toBeGreaterThan(8);
      }
    }
  });

  it('keeps every body in its own cell, over the deck and under the ceiling', () => {
    const L = new OrbitLayout(1337);
    for (let i = -15; i < 15; i++)
      for (let j = -15; j < 15; j++) {
        const b = L.body(i, j);
        if (!b) continue;
        const r = b.kind === 'moon' ? b.r : b.kind === 'ring' ? O.ringR : 40;
        expect(Math.abs(b.x - i * O.cell) + r).toBeLessThan(O.cell / 2 + 1);
        expect(Math.abs(b.z - j * O.cell) + r).toBeLessThan(O.cell / 2 + 1);
        expect(b.y - (b.kind === 'moon' || b.kind === 'ring' ? r : 13)).toBeGreaterThan(O.deck);
        expect(b.y).toBeLessThan(O.ceiling);
        // Garden rings stand alone.
        if (b.kind === 'ring')
          for (const [di, dj] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ])
            expect(L.body(i + di, j + dj)?.kind).not.toBe('ring');
      }
  });

  it('leaves the ice river open down its middle', () => {
    const L = new OrbitLayout(1337);
    let lumps = 0;
    for (let i = -40; i < 40; i++)
      for (let j = -40; j < 40; j++)
        for (const c of L.iceCell(i, j)) {
          lumps++;
          const d = Math.abs(L.lane(c.x, c.z));
          if (d < O.iceLane) expect(L.laneY(c.x, c.z) - c.y - c.r).toBeGreaterThan(6);
          expect(L.dist(c.x, c.y, c.z)).toBeGreaterThan(c.r);
        }
    expect(lumps).toBeGreaterThan(500);
  });

  it('measures its bodies: open through a ring, solid in its band, round a moon', () => {
    const L = new OrbitLayout(1337);
    const R = L.homeRing;
    expect(bodyDist(R, R.x, R.y, R.z)).toBeGreaterThan(80);
    expect(bodyDist(R, R.x, R.y - O.ringR, R.z)).toBeLessThan(0);
    const m = L.homeMoon;
    expect(bodyDist(m, m.x, m.y + m.r + 5, m.z)).toBeCloseTo(5);
  });
});

describe('orbit collisions', () => {
  const L = new OrbitLayout(1337);
  const m = L.homeMoon;

  it('pushes out along the surface it touched, whichever way that faces', () => {
    const n = { x: 0, y: 1, z: 0 };
    for (const [dx, dy, dz] of [
      [1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0.6, 0, -0.8],
    ]) {
      const k = m.r - 3;
      const p = { x: m.x + dx * k, y: m.y + dy * k, z: m.z + dz * k };
      expect(L.push(p, 2, n)).toBeCloseTo(5, 1);
      expect([n.x, n.y, n.z].map((v) => +v.toFixed(2))).toEqual([dx, dy, dz]);
      expect(L.solid(p.x, p.y, p.z)).toBeCloseTo(2, 1);
    }
    // Even from its very middle it comes out finite.
    const p = { x: m.x, y: m.y, z: m.z };
    L.push(p, 2, n);
    expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
  });

  it('never stops a bird flown straight at a moon: it slides round and flies on', () => {
    for (const off of [0, 6, -20]) {
      const s = createFlightState(m.x + off, m.y, m.z - 200, 0, NEUTRAL_TUNING, O.air);
      let slowest = Infinity;
      for (let i = 0; i < 60 * 9; i++) {
        const inp = stick();
        avoid(s, inp, L);
        stepFlight(s, inp, env, DT);
        glance(s, L, 1.6);
        slowest = Math.min(slowest, s.speed);
        expect(L.solid(s.x, s.y, s.z)).toBeGreaterThan(0);
      }
      expect(slowest).toBeGreaterThan(Config.flight.minSpeed);
      expect(Math.hypot(s.x - m.x, s.y - m.y, s.z - m.z)).toBeGreaterThan(m.r + 60);
    }
  });
});

describe('thin air', () => {
  const run = (air: typeof O.air, y: number, seconds: number, inp: FlightInput) => {
    const s = createFlightState(0, y, 0, 0, NEUTRAL_TUNING, air);
    for (let t = 0; t < seconds; t += DT) stepFlight(s, inp, env, DT);
    return s;
  };

  it('cruises much faster, climbs much steeper, and hardly slows doing it', () => {
    const here = run(O.air, 60, 4, stick(0, 1));
    const there = run({ ...NEUTRAL_AIR }, 60, 4, stick(0, 1));
    expect(run(O.air, 200, 4, stick()).speed).toBeGreaterThan(Config.flight.cruiseSpeed * 1.5);
    expect(here.pitch).toBeGreaterThan(1);
    expect(here.y).toBeGreaterThan(there.y + 60);
    expect(here.speed).toBeGreaterThan(there.speed * 1.4);
  });

  it('is ordinary air everywhere else', () => {
    const a = createFlightState(0, 90, 0, 0);
    expect(a.air).toEqual({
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
  });
});

describe('gravity', () => {
  const L = new OrbitLayout(1337);
  const m = L.homeMoon;
  const cruise = Config.flight.cruiseSpeed * (1 + O.air.speed);

  /** Flies past the home moon `aside` m off its surface; `stickAt` steers, by time and state. */
  const pass = (
    aside: number,
    stickAt: (t: number, g: Orbiter) => FlightInput,
    seconds: number,
    tune: FlightTuning = NEUTRAL_TUNING,
    dy = 0,
  ) => {
    // On its +x side facing +z, so the moon lies to the right: steering left is away.
    const s = createFlightState(m.x + m.r + aside, m.y + dy, m.z - 240, 0, tune, O.air);
    const g = new Orbiter();
    const r = {
      s,
      slung: 0,
      laps: 0,
      near: Infinity,
      wide: 0,
      touched: 0,
      left: 0,
      low: 0,
      high: 0,
    };
    for (let t = 0; t < seconds; t += DT) {
      const inp = stickAt(t, g);
      const k = g.step(s, inp, L, DT);
      if (k > 0 && r.slung === 0) {
        r.slung = k;
        r.left = s.speed;
      }
      avoid(s, inp, L);
      stepFlight(s, inp, env, DT);
      if (glance(s, L, 1.6) > 0) r.touched++;
      if (g.moon) r.laps = Math.max(r.laps, g.swept / (Math.PI * 2));
      if (g.moon && g.swept > Math.PI) {
        const d = Math.hypot(s.x - m.x, s.y - m.y, s.z - m.z);
        r.near = Math.min(r.near, d);
        r.wide = Math.max(r.wide, d);
        r.low = Math.min(r.low, s.y - m.y);
        r.high = Math.max(r.high, s.y - m.y);
      }
    }
    return r;
  };

  it('catches a passing bird into a steady orbit, hands off', () => {
    for (const aside of [20, 40, 70]) {
      const r = pass(aside, () => stick(), 24);
      expect(r.laps, `aside ${aside}`).toBeGreaterThan(1.5);
      expect(r.near).toBeGreaterThan(orbitRadius(m.r) - 7);
      expect(r.wide).toBeLessThan(orbitRadius(m.r) + 14);
      expect(r.touched).toBe(0);
      expect(r.s.speed).toBeGreaterThan(cruise * 1.2);
    }
  });

  it('holds every bird, the widest turner and the fastest', () => {
    for (const bird of ['swallow', 'crane', 'falcon', 'owl', 'phoenix'] as const) {
      const r = pass(35, () => stick(), 24, Config.species[bird]);
      expect(r.laps, bird).toBeGreaterThan(1.2);
      expect(r.touched, bird).toBe(0);
      expect(r.wide, bird).toBeLessThan(orbitRadius(m.r) + 22);
    }
  });

  it('lets go when steered away, and flings harder the longer it went round', () => {
    const after = (laps: number) => {
      let t0 = Infinity;
      return pass(
        30,
        (t, g) => {
          if (g.swept > laps * Math.PI * 2) t0 = Math.min(t0, t);
          return stick(t >= t0 && t < t0 + 1.2 ? -0.7 : 0);
        },
        34,
      );
    };
    const short = after(0.6);
    const long = after(2.5);
    expect(short.slung).toBeGreaterThan(0);
    expect(long.slung).toBeGreaterThan(short.slung);
    expect(long.left).toBeGreaterThan(short.left + 6);
    // And it is really gone, not caught again by the same moon.
    expect(Math.hypot(long.s.x - m.x, long.s.z - m.z)).toBeGreaterThan(m.r * O.catchReach);
  });

  it('never keeps a bird: hands off, it lets go by itself after its laps', () => {
    const r = pass(30, () => stick(), 48);
    expect(r.slung).toBeCloseTo(1);
    expect(r.laps).toBeGreaterThan(O.orbitLaps - 0.2);
    expect(Math.hypot(r.s.x - m.x, r.s.z - m.z)).toBeGreaterThan(m.r * O.catchReach);
  });

  it('leaves alone a bird steering past', () => {
    const r = pass(40, () => stick(-0.6), 4);
    expect(r.slung).toBe(0);
    expect(r.laps).toBe(0);
    expect(r.s.speed).toBeLessThan(cruise * 1.1);
  });

  it('is shaped by the stick: in draws closer, up and down tip it over the moon', () => {
    const level = pass(30, () => stick(), 22);
    const tight = pass(30, (_t, g) => stick(g.moon ? 0.8 : 0), 22);
    expect(tight.near).toBeLessThan(level.near - 4);
    expect(tight.touched).toBe(0);
    const tipped = pass(30, (t) => stick(0, t > 7 && t < 8.5 ? 1 : 0), 24);
    expect(tipped.high - tipped.low).toBeGreaterThan(m.r);
    expect(tipped.touched).toBe(0);
  });

  it('does nothing out in the open', () => {
    const s = createFlightState(0, 176, 0, 0, NEUTRAL_TUNING, O.air);
    const inp = stick(0.3, 0.1);
    expect(new Orbiter().step(s, inp, L, DT)).toBe(0);
    expect(inp).toEqual(stick(0.3, 0.1));
  });
});

describe('orbit flight', () => {
  for (const seed of [1337, 42, 7])
    it(`the bot follows the ribbons without touching anything (seed ${seed})`, async () => {
      const { world, spawn } = await build(seed);
      const L = new OrbitLayout(seed);
      let low = Infinity;
      let high = 0;
      const r = flyBot(
        world,
        spawn,
        seed,
        120,
        (x, y, z) => L.solid(x, y, z) < 0,
        undefined,
        (_x, y) => {
          low = Math.min(low, y);
          high = Math.max(high, y);
        },
      );
      expect(r.inside).toBe(0);
      expect(r.got).toBeGreaterThan(150);
      expect(r.glances).toBeLessThanOrEqual(2);
      // The ribbons use the whole sky, up and down.
      expect(high - low).toBeGreaterThan(120);
    });

  it('suits every bird, the fastest included', async () => {
    for (const bird of ['swallow', 'crane', 'falcon', 'owl', 'phoenix'] as const) {
      const { world, spawn } = await build(1337);
      const L = new OrbitLayout(1337);
      const inSolid = (x: number, y: number, z: number): boolean => L.solid(x, y, z) < 0;
      const r = flyBot(world, spawn, 1337, 90, inSolid, Config.species[bird]);
      // The Crane turns wide in every level (42-93 in Salt Mirror over the same time).
      expect(r.got, bird).toBeGreaterThan(bird === 'crane' ? 50 : 90);
      expect(r.glances, bird).toBeLessThanOrEqual(4);
    }
  });

  it('stands a lantern near the flight, there being no ground', async () => {
    const { world } = await build(1337);
    world.bird?.(0, 250, 0, 0, 40);
    const foot = world.surfaceBelow(0, Infinity, 0);
    expect(foot).toBeGreaterThan(225);
    expect(foot).toBeLessThan(250);
    world.dispose();
  });
});

describe('the Earth', () => {
  it('is painted from a tile with no seam', () => {
    const t = bakeNoiseTile(3);
    expect(t).toHaveLength(TILE * TILE * 4);
    let inside = 0;
    let seam = 0;
    for (let y = 0; y < TILE; y++) {
      const row = y * TILE * 4;
      seam += Math.abs(t[row] - t[row + (TILE - 1) * 4]);
      inside += Math.abs(t[row + 400] - t[row + 404]);
    }
    expect(seam).toBeLessThan(inside * 2.5);
  });
});

describe('orbit music', () => {
  it('has its own keys, voice and tempo', () => {
    expect(ORBIT_KEYS).toHaveLength(5);
    for (const k of ORBIT_KEYS) expect(MODES[k.mode]).toBeDefined();
    for (const l of LEVEL_LIST)
      if (l.id !== 'orbit')
        expect(l.music.bpm === ORBIT_MUSIC.bpm && l.music.voice === ORBIT_MUSIC.voice).toBe(false);
  });
});
