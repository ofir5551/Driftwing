import { describe, expect, it } from 'vitest';
import { DEEP_KEYS, MODES } from '../src/audio/scales';
import { DEEP_MUSIC } from '../src/audio/styles';
import { Config } from '../src/core/Config';
import { LEVEL_LIST } from '../src/levels';
import { Deep } from '../src/levels/Deep';
import type { Spawn } from '../src/levels/World';
import {
  createFlightState,
  NEUTRAL_AIR,
  NEUTRAL_TUNING,
  stepFlight,
  type FlightInput,
} from '../src/player/FlightModel';
import { Breach } from '../src/world/deep/breach';
import {
  buoy,
  Currents,
  Drift,
  locate,
  type Stream,
  streamPoint,
} from '../src/world/deep/currents';
import {
  DeepLayout,
  siteDist,
  type Jelly,
  type Pod,
  type Site,
  type SiteKind,
} from '../src/world/deep/DeepLayout';
import { PLANT_STRIDE, scatterDeep, SCHOOL_STRIDE } from '../src/world/deep/DeepScatter';
import type { DeepWorld } from '../src/world/deep/DeepWorld';
import { avoid, glance } from '../src/world/orbit/collide';
import { flyBot } from './helpers';

const D = Config.deep;
const DT = 1 / 60;
const SEEDS = [1337, 42, 7];
const stick = (steerX = 0, steerY = 0): FlightInput => ({ steerX, steerY, flap: false });

const build = async (seed: number): Promise<{ world: DeepWorld; spawn: Spawn }> => {
  const { world, spawn } = (await Deep.load())(seed);
  return { world: world as DeepWorld, spawn };
};

const sites = (L: DeepLayout, R = 5000): Site[] => [...L.sitesNear(0, 0, R, [])];

describe('the sea floor', () => {
  it('is the same for a seed, and differs between seeds', () => {
    const all = (seed: number) => {
      const L = new DeepLayout(seed);
      return [
        sites(L, 2500),
        [...L.podsNear(0, 0, 2500, [])],
        [...L.jelliesNear(0, 0, 900, [])],
        Array.from({ length: 60 }, (_, i) => L.height(i * 91 - 2000, i * 57)),
      ];
    };
    expect(all(7)).toEqual(all(7));
    expect(all(7)).not.toEqual(all(8));
  });

  it('stays under the surface everywhere, with reef, terrace and abyss all to be found', () => {
    for (const seed of SEEDS) {
      const L = new DeepLayout(seed);
      let low = 0;
      let mid = 0;
      let high = 0;
      for (let x = -3000; x <= 3000; x += 75)
        for (let z = -3000; z <= 3000; z += 75) {
          const h = L.height(x, z);
          expect(h).toBeGreaterThan(Config.world.waterLevel);
          expect(h).toBeLessThan(D.surface - 30);
          const s = L.shallow(h);
          if (s < 0.2) low++;
          else if (s > 0.8) high++;
          else mid++;
        }
      const n = low + mid + high;
      for (const [k, v] of Object.entries({ low, mid, high }))
        expect(v / n, `${k}, seed ${seed}`).toBeGreaterThan(0.12);
    }
  });

  it('opens over the reef with a clear run through the arch, then the drop-off', () => {
    for (const seed of SEEDS) {
      const L = new DeepLayout(seed);
      const s = L.spawn;
      const y1 = L.homeArch.y + 15;
      for (let z = 0; z < 340; z += 5)
        expect(L.solid(0, s.y + (y1 - s.y) * Math.min(1, z / 240), z), `z ${z}`).toBeGreaterThan(5);
      expect(L.shallow(L.height(0, 150))).toBeGreaterThan(0.85);
      expect(L.shallow(L.height(0, 620))).toBeLessThan(0.3);
    }
  });

  it('has every kind of landmark, each on the ground and under the surface', () => {
    const seen = new Set<SiteKind>();
    for (const seed of SEEDS) {
      const L = new DeepLayout(seed);
      for (const s of sites(L)) {
        seen.add(s.kind);
        expect(Math.abs(s.y - L.height(s.x, s.z))).toBeLessThan(5);
        if (s.kind === 'spire') expect(s.y + s.h).toBeLessThan(D.surface - 12);
      }
    }
    expect([...seen].sort()).toEqual(['arch', 'bones', 'house', 'spire', 'temple', 'wreck']);
  });

  it('leaves the ways through open: an arch, a nave, the bones', () => {
    const L = new DeepLayout(1337);
    for (const s of sites(L)) {
      if (s.kind !== 'arch' && s.kind !== 'temple' && s.kind !== 'bones') continue;
      expect(siteDist(s, s.x, s.y + 14, s.z), s.kind).toBeGreaterThan(4);
    }
  });

  it('grows its gardens in the light, its lanterns in the dark, and fish over both', () => {
    const L = new DeepLayout(1337);
    const S = Config.world.chunkSize;
    const kinds = { reef: 0, dark: 0, lampsInLight: 0, fish: 0, kelp: 0 };
    for (let i = -8; i < 8; i++)
      for (let j = -8; j < 8; j++) {
        const c = scatterDeep(L, i * S, j * S, S);
        for (let k = 0; k < c.plants.length; k += PLANT_STRIDE) {
          const up = L.shallow(c.plants[k + 2]);
          if (c.plants[k] === 6) {
            if (up > 0.75) kinds.lampsInLight++;
            else kinds.dark++;
          } else if (up > 0.75) kinds.reef++;
        }
        kinds.kelp += c.kelp.length;
        for (let k = 0; k < c.schools.length; k += SCHOOL_STRIDE) {
          kinds.fish++;
          expect(c.schools[k + 1]).toBeLessThan(D.surface);
        }
      }
    expect(kinds.reef).toBeGreaterThan(1500);
    expect(kinds.dark).toBeGreaterThan(150);
    expect(kinds.lampsInLight).toBe(0);
    expect(kinds.fish).toBeGreaterThan(30);
    expect(kinds.kelp).toBeGreaterThan(500);
  });

  it('keeps the whales clear of rock and under water all the way round', () => {
    for (const seed of SEEDS) {
      const L = new DeepLayout(seed);
      const pods: Pod[] = [...L.podsNear(0, 0, 3500, [])];
      expect(pods.length).toBeGreaterThan(8);
      const w = { x: 0, y: 0, z: 0, yaw: 0, half: 0 };
      for (const p of pods)
        for (let t = 0; t < 200; t += 2)
          for (let k = 0; k < p.count; k++) {
            L.whale(p, k, w, t);
            expect(w.y).toBeLessThan(D.surface - 8);
            expect(L.groundDist(w.x, w.y, w.z)).toBeGreaterThan(5);
            expect(L.siteDist(w.x, w.y, w.z)).toBeGreaterThan(4);
          }
    }
  });
});

describe('collisions under the sea', () => {
  it('never stops a bird flown straight at a landmark: it slides round and flies on', () => {
    const L = new DeepLayout(1337);
    const env = { groundAt: (x: number, z: number) => L.height(x, z), thermalAt: () => 0 };
    let flown = 0;
    for (const site of sites(L)
      .filter((s) => s.kind !== 'bones')
      .slice(0, 26)) {
      const y = site.y + 14;
      const x = site.x;
      const z = site.z - 110;
      if (L.solid(x, y, z) < 12) continue;
      flown++;
      const s = createFlightState(x, y, z, 0, NEUTRAL_TUNING, D.air);
      let slowest = Infinity;
      for (let i = 0; i < 60 * 9; i++) {
        const inp = stick();
        avoid(s, inp, L);
        stepFlight(s, inp, env, DT);
        glance(s, L, 1.6);
        slowest = Math.min(slowest, s.speed);
        expect(Number.isFinite(s.x + s.y + s.z)).toBe(true);
        expect(L.solid(s.x, s.y, s.z), site.kind).toBeGreaterThan(-0.6);
      }
      expect(slowest, site.kind).toBeGreaterThan(Config.flight.minSpeed * 0.7);
      expect(Math.hypot(s.x - x, s.z - z), site.kind).toBeGreaterThan(50);
    }
    expect(flown).toBeGreaterThan(4);
  });

  it('pushes the eye off the surface, to the side it is on', async () => {
    const { world } = await build(1337);
    for (const [y, side] of [
      [D.surface + 0.1, 1],
      [D.surface - 0.1, -1],
    ]) {
      const p = { x: 0, y, z: 40 };
      world.pushPoint(p, 1.2);
      expect((p.y - D.surface) * side).toBeGreaterThan(0.5);
    }
    world.dispose();
  });
});

describe('swimming', () => {
  const env = { groundAt: () => 0, thermalAt: () => 0 };
  /** Speed at each step, with one flap at `at` s. */
  const speeds = (air: typeof NEUTRAL_AIR, seconds: number, at: number): number[] => {
    const s = createFlightState(0, 100, 0, 0, NEUTRAL_TUNING, air);
    const out: number[] = [];
    for (let i = 0; i < 60 * seconds; i++) {
      stepFlight(s, { ...stick(), flap: i === at * 60 }, env, DT);
      out.push(s.speed);
    }
    return out;
  };

  it('gives a stroke that gathers the bird up smoothly, then glides away for seconds', () => {
    const v = speeds(D.air, 8, 1);
    const rest = v[55];
    const top = Math.max(...v);
    expect(top).toBeGreaterThan(rest + 6);
    // No jolt: it takes a good part of the stroke to get there ...
    let most = 0;
    for (let i = 1; i < v.length; i++) most = Math.max(most, v[i] - v[i - 1]);
    expect(most).toBeLessThan(0.6);
    // ... still well under way two seconds on, and all but gone at the end.
    expect(v[60 * 3]).toBeGreaterThan(rest + 3);
    expect(v[v.length - 1]).toBeLessThan(rest + 2);
    // In ordinary air a flap's push is all at once.
    const air = speeds(NEUTRAL_AIR, 3, 1);
    expect(air[60] - air[59]).toBeGreaterThan(3);
  });

  it('climbs and dives steeply, never stalling', () => {
    for (const [id, tune] of Object.entries(Config.species))
      for (const y of [1, -1]) {
        const s = createFlightState(0, y > 0 ? 60 : 200, 0, 0, tune, D.air);
        for (let i = 0; i < 100; i++) stepFlight(s, stick(0, y), env, DT);
        expect(Math.abs(s.pitch), id).toBeGreaterThan(1);
        expect(s.speed, id).toBeGreaterThan(Config.flight.minSpeed * 0.8);
      }
  });

  it('drifts slowly up with the stick let go, and not out of the water', () => {
    const drift = (y: number, steer: number, seconds: number): number => {
      const s = createFlightState(0, y, 0, 0, NEUTRAL_TUNING, D.air);
      for (let i = 0; i < 60 * seconds; i++) {
        const inp = stick(0, steer);
        buoy(s, inp, DT);
        stepFlight(s, inp, env, DT);
      }
      return s.y - y;
    };
    expect(drift(100, 0, 10)).toBeGreaterThan(5);
    expect(drift(100, 0, 10)).toBeLessThan(12);
    expect(D.surface - 30 + drift(D.surface - 30, 0, 120)).toBeLessThan(D.surface);
    // A hand on the stick has the better of it.
    expect(drift(100, -0.3, 5)).toBeLessThan(-10);
  });
});

describe('currents', () => {
  const L = new DeepLayout(1337);
  const C = new Currents(L);
  const all = [...C.near(0, 0, 2200, [])];
  const env = { groundAt: (x: number, z: number) => L.height(x, z), thermalAt: () => 0 };
  const p = { x: 0, y: 0, z: 0 };
  const q = { x: 0, y: 0, z: 0 };
  /** A bird at the `i`th point of a stream, turned `turn` from its way. */
  const at = (st: Stream, i: number, turn = 0, tune = NEUTRAL_TUNING) => {
    streamPoint(st, i, p);
    streamPoint(st, i + 1, q);
    return createFlightState(p.x, p.y, p.z, Math.atan2(q.x - p.x, q.z - p.z) + turn, tune, D.air);
  };

  it('are the same for a seed, and there is one through the first arch on every seed', () => {
    expect(all.length).toBeGreaterThan(30);
    const again = new Currents(new DeepLayout(1337)).near(0, 0, 2200, []);
    expect(again.map((s) => s.x + s.n)).toEqual(all.map((s) => s.x + s.n));
    for (const seed of [...SEEDS, 1, 2, 3, 4, 5, 2024]) {
      const K = new DeepLayout(seed);
      const h = K.homeArch;
      const home = new Currents(K).near(h.x, h.z, 5, []);
      expect(
        home.some((st) => locate(st, h.x, h.y + 15.5, h.z, { at: 0, d: 0 }).d < 6),
        `seed ${seed}`,
      ).toBe(true);
    }
  });

  it('run in open water, bending no more than a bird can follow', () => {
    for (const st of all)
      for (let i = 0; i < st.n; i++) {
        const k = i * 3;
        const [x, y, z] = [st.pts[k], st.pts[k + 1], st.pts[k + 2]];
        expect(L.solid(x, y, z)).toBeGreaterThan(D.currentRadius);
        expect(y).toBeLessThan(D.surface - 12);
        if (i > 0) expect(Math.abs(y - st.pts[k - 2])).toBeLessThan(8);
      }
  });

  it('carry every bird from start to end hands off, faster than it flies, touching nothing', () => {
    for (const [id, tune] of Object.entries(Config.species))
      for (const st of all.slice(0, 24)) {
        const s = at(st, 1, 0.4, tune);
        const d = new Drift();
        let caught = 0;
        let near = Infinity;
        let top = 0;
        // (Where two run side by side, whichever has it.)
        let on = st;
        for (let i = 0; i < 60 * 40 && (d.stream || !caught); i++) {
          const inp = stick();
          if (d.step(s, inp, C, DT)) caught++;
          on = d.stream ?? on;
          stepFlight(s, inp, env, DT);
          near = Math.min(near, L.solid(s.x, s.y, s.z));
          top = Math.max(top, s.speed);
        }
        streamPoint(on, on.n - 1, q);
        expect(caught, id).toBe(1);
        expect(near, id).toBeGreaterThan(2);
        expect(Math.hypot(q.x - s.x, q.z - s.z), id).toBeLessThan(60);
        if (on.n > 25)
          expect(top, id).toBeGreaterThan(
            Math.min(D.currentTop, Config.flight.cruiseSpeed * (tune.speed + D.air.speed) * 1.45) -
              1,
          );
      }
  });

  it('let go of a bird that steers out, and leave it be until it is clear', () => {
    for (const out of [stick(1), stick(-1), stick(0, 1), stick(0, -1)]) {
      const st = all.find((s) => s.n > 40)!;
      const s = at(st, 6);
      const d = new Drift();
      let gone = 0;
      for (let i = 0; i < 60 * 8; i++) {
        const inp = i < 120 || gone ? stick() : { ...out };
        d.step(s, inp, C, DT);
        if (i === 119) expect(d.stream).toBe(st);
        if (i > 120 && !d.stream && !gone) gone = i - 120;
        if (gone && i < 120 + gone + 30) expect(d.stream).toBeNull();
        stepFlight(s, inp, env, DT);
      }
      expect(gone).toBeGreaterThan(0);
      expect(gone * DT).toBeLessThan(3);
    }
  });

  it('take only a bird going roughly their way', () => {
    const st = all.find((s) => s.n > 40)!;
    for (const [turn, caught] of [
      [0, true],
      [0.8, true],
      [Math.PI, false],
      [1.5, false],
    ] as const) {
      const d = new Drift();
      d.step(at(st, 10, turn), stick(), C, DT);
      expect(d.stream !== null, `${turn}`).toBe(caught);
    }
  });
});

describe('leaping out of the sea', () => {
  const env = { groundAt: () => 0, thermalAt: () => 0 };
  /** Climbs out at full stick for `hold` s, then lets go; what the leap was like. */
  const leap = (input: FlightInput, tune = NEUTRAL_TUNING) => {
    const s = createFlightState(0, D.surface - 40, 0, 0, tune, D.air);
    const b = new Breach();
    const r = { height: 0, time: 0, slowest: Infinity, leaps: 0, end: s };
    let was = false;
    for (let t = 0; t < 14; t += DT) {
      const inp = r.leaps > 0 && !b.out ? stick() : { ...input };
      b.step(s, inp, D.surface, DT);
      stepFlight(s, inp, env, DT);
      const out = s.y > D.surface;
      if (out && !was) r.leaps++;
      was = out;
      if (out) {
        r.time += DT;
        r.height = Math.max(r.height, s.y - D.surface);
        r.slowest = Math.min(r.slowest, s.speed);
      }
    }
    return r;
  };

  it('carries every bird up over the water and back in, never stalling it', () => {
    for (const [id, tune] of Object.entries(Config.species)) {
      const r = leap(stick(0, 1), tune);
      expect(r.leaps, id).toBe(1);
      expect(r.height, id).toBeGreaterThan(5);
      expect(r.height, id).toBeLessThan(36);
      expect(r.time, id).toBeGreaterThan(1.4);
      expect(r.time, id).toBeLessThan(6);
      expect(r.slowest, id).toBeGreaterThan(Config.flight.minSpeed * 0.8);
      expect(r.end.y, id).toBeLessThan(D.surface);
    }
  });

  it('goes higher the harder the bird comes up, and never into the ceiling', () => {
    const slow = leap(stick(0, 0.45));
    const hard = leap(stick(0, 1));
    expect(hard.height).toBeGreaterThan(slow.height + 2);
    expect(D.surface + hard.height).toBeLessThan(D.ceiling);
  });
});

describe('lantern jellyfish', () => {
  it('toss a bird that comes down on one, once, like an updraft', async () => {
    const { world } = await build(1337);
    const L = world.layout;
    const bells: Jelly[] = [...L.jelliesNear(0, 900, 1500, [])];
    expect(bells.length).toBeGreaterThan(10);
    const b = bells.find((j) => L.solid(j.x, j.y + 60, j.z - 40) > 40)!;
    const s = createFlightState(b.x, b.y + b.r + 14, b.z - 30, 0, NEUTRAL_TUNING, D.air);
    const env = { groundAt: (x: number, z: number) => L.height(x, z), thermalAt: () => 0 };
    let tossed = 0;
    let top = 0;
    for (let i = 0; i < 60 * 6; i++) {
      const inp = stick(0, tossed ? 0 : -0.6);
      world.assist(s, inp);
      stepFlight(s, inp, env, DT);
      world.collide(s);
      if (s.updrafted) {
        tossed++;
        s.updrafted = false;
      }
      top = Math.max(top, s.y);
    }
    expect(tossed).toBe(1);
    expect(top).toBeGreaterThan(b.y + b.r + 20);
    world.dispose();
  });
});

describe('flight in the deep', () => {
  for (const seed of SEEDS)
    it(`the bot follows the ribbons without touching anything (seed ${seed})`, async () => {
      const { world, spawn } = await build(seed);
      const L = new DeepLayout(seed);
      let low = Infinity;
      let high = 0;
      let leaps = 0;
      let was = false;
      const r = flyBot(
        world,
        spawn,
        seed,
        150,
        (x, y, z) => L.solid(x, y, z) < 0,
        undefined,
        (_x, y) => {
          // The whales swim on as it flies.
          world.layout.time += DT;
          L.time = world.layout.time;
          low = Math.min(low, y);
          high = Math.max(high, y);
          const out = y > D.surface;
          if (out && !was) leaps++;
          was = out;
        },
      );
      expect(r.inside).toBe(0);
      expect(r.got).toBeGreaterThan(150);
      expect(r.glances).toBeLessThanOrEqual(2);
      // From over the surface down into the dark, and out again now and then.
      expect(high).toBeGreaterThan(D.surface + 2);
      expect(high).toBeLessThan(D.surface + 20);
      expect(low).toBeLessThan(110);
      expect(leaps).toBeGreaterThanOrEqual(1);
      expect(leaps).toBeLessThan(9);
    });

  it('suits every bird', async () => {
    for (const bird of Object.keys(Config.species) as (keyof typeof Config.species)[]) {
      const { world, spawn } = await build(1337);
      const L = world.layout;
      const inSolid = (x: number, y: number, z: number): boolean => L.solid(x, y, z) < 0;
      const r = flyBot(world, spawn, 1337, 90, inSolid, Config.species[bird]);
      expect(r.got, bird).toBeGreaterThan(bird === 'crane' ? 45 : 75);
      expect(r.glances, bird).toBeLessThanOrEqual(4);
    }
  });
});

describe('deep music', () => {
  it('has its own keys, voice and tempo', () => {
    expect(DEEP_KEYS).toHaveLength(5);
    for (const k of DEEP_KEYS) expect(MODES[k.mode]).toBeDefined();
    for (const l of LEVEL_LIST)
      if (l.id !== 'deep')
        expect(l.music.bpm === DEEP_MUSIC.bpm && l.music.voice === DEEP_MUSIC.voice).toBe(false);
  });
});
