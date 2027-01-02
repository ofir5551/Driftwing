import { describe, expect, it } from 'vitest';
import { MODES } from '../src/audio/scales';
import { Config } from '../src/core/Config';
import { LEVEL_LIST } from '../src/levels';
import { Quilt } from '../src/levels/Quilt';
import { createFlightState, stepFlight, type FlightInput } from '../src/player/FlightModel';
import { CAT, KIND, QuiltLayout, type Spool, VILLAGE_R } from '../src/world/quilt/QuiltLayout';
import { meadow, scatterChunk, THING } from '../src/world/quilt/QuiltScatter';
import { QuiltWorld } from '../src/world/quilt/QuiltWorld';
import { Winder } from '../src/world/quilt/Winder';
import {
  AUTUMN,
  near,
  seasonIndex,
  shares,
  SPRING,
  SUMMER,
  WINTER,
  yearAt,
  yearOf,
} from '../src/world/quilt/year';
import { flyBot } from './helpers';

const SEEDS = [1337, 42];

describe('the year', () => {
  it('is a compass: right is later, left is earlier, a whole turn a whole year', () => {
    expect(yearOf(0)).toBeCloseTo(SPRING);
    expect(yearOf(-Math.PI / 2)).toBeCloseTo(SUMMER);
    expect(yearOf(Math.PI)).toBeCloseTo(AUTUMN);
    expect(yearOf(Math.PI / 2)).toBeCloseTo(WINTER);
    for (const y of [0.3, 2, -5]) expect(yearOf(y + Math.PI * 2)).toBeCloseTo(yearOf(y));
    expect([SPRING, SUMMER, AUTUMN, WINTER].map(seasonIndex)).toEqual([0, 1, 2, 3]);
    expect(seasonIndex(0.99)).toBe(0);
  });

  it('stands round the horizon: later to the right (-x when facing +z), the bird’s own ahead', () => {
    const at = (x: number, z: number): number => yearAt(x, z, 0, 0, 0, 1.5, 30, 260);
    expect(at(0, 900)).toBeCloseTo(0);
    expect(at(-600, 600)).toBeCloseTo(0.1875);
    expect(at(600, 600)).toBeCloseTo(1 - 0.1875);
    // Under the bird it is always the bird's.
    expect(at(-10, 3)).toBeCloseTo(0);
  });

  it('blends two neighbouring seasons at a time', () => {
    const out = [0, 0, 0, 0];
    for (let s = 0; s < 1; s += 0.013) {
      shares(s, out);
      expect(out.reduce((a, b) => a + b)).toBeCloseTo(1);
      expect(out.filter((v) => v > 0).length).toBeLessThanOrEqual(2);
    }
    expect(near(WINTER, WINTER)).toBe(1);
    expect(near(SUMMER, WINTER)).toBe(0);
  });
});

describe('QuiltLayout', () => {
  it('is the same country for the same seed, another for another', () => {
    const [a, b, c] = [new QuiltLayout(1337), new QuiltLayout(1337), new QuiltLayout(42)];
    let differs = 0;
    for (let k = 0; k < 60; k++) {
      const x = (k * 347) % 4000;
      const z = (k * 911) % 4000;
      expect(a.height(x, z)).toBe(b.height(x, z));
      if (Math.abs(a.height(x, z) - c.height(x, z)) > 1) differs++;
    }
    expect(differs).toBeGreaterThan(30);
    expect(a.spool(2, 1)).toEqual(b.spool(2, 1));
  });

  it('starts in the open, with a spool ahead to the right and the cat off to the left', () => {
    for (const seed of SEEDS) {
      const L = new QuiltLayout(seed);
      const s = L.spawn;
      for (let z = -40; z < 260; z += 10)
        expect(L.flightGround(0, z), `seed ${seed} z ${z}`).toBeLessThan(s.y - 6);
      const f = L.spool(0, 0)!;
      // Flying straight on grazes the circle the thread holds to.
      expect(f.x).toBe(-Config.quilt.ring);
      expect(f.z).toBe(Config.quilt.spoolAhead);
      expect(CAT.x).toBeGreaterThan(200);
      expect(L.height(CAT.x, CAT.z)).toBeGreaterThan(2);
      expect(L.surface(CAT.x, CAT.z)).toBeGreaterThan(L.height(CAT.x, CAT.z) + 15);
    }
  });

  it('stands spools on dry land, apart from each other, the villages and the cat', () => {
    for (const seed of SEEDS) {
      const L = new QuiltLayout(seed);
      const all: Spool[] = [];
      L.spoolsNear(0, 0, 3000, all);
      expect(all.length).toBeGreaterThan(40);
      for (const f of all) {
        expect(f.y).toBeGreaterThan(2);
        for (const g of all)
          if (g !== f) expect(Math.hypot(f.x - g.x, f.z - g.z)).toBeGreaterThan(200);
        const v = L.villageNear(f.x, f.z, 600);
        if (v) expect(Math.hypot(v.x - f.x, v.z - f.z)).toBeGreaterThan(VILLAGE_R + 50);
        expect(Math.hypot(f.x - CAT.x, f.z - CAT.z)).toBeGreaterThan(160);
      }
    }
  });

  it('cuts the land into patches, each of one kind to its seams', () => {
    const L = new QuiltLayout(1337);
    const kinds = new Set<number>();
    for (let k = 0; k < 900; k++) {
      const x = (k % 30) * 37 - 500;
      const z = Math.floor(k / 30) * 41 - 500;
      const p = { ...L.patch(x, z) };
      kinds.add(p.kind);
      expect(p.edge).toBeGreaterThanOrEqual(0);
      if (p.edge < 1) continue;
      const q = L.patch(x + 0.4, z + 0.3);
      expect([q.id, q.kind]).toEqual([p.id, p.kind]);
    }
    expect([...kinds].sort()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('QuiltScatter', () => {
  it('keeps trees off water, spools, houses, the cat and the first run; boats afloat', () => {
    for (const seed of SEEDS) {
      const L = new QuiltLayout(seed);
      let trees = 0;
      let boats = 0;
      for (let cz = -4; cz < 6; cz++)
        for (let cx = -4; cx < 5; cx++) {
          const c = scatterChunk(L, cx * 128, cz * 128, 128);
          for (const t of c.trees)
            for (let o = 0; o < t.length; o += THING) {
              trees++;
              const [x, y, z] = [t[o], t[o + 1], t[o + 2]];
              expect(y).toBeGreaterThan(Config.world.waterLevel);
              expect(L.spoolDist(x, z)).toBeGreaterThan(Config.quilt.ring);
              expect(Math.hypot(x - CAT.x, z - CAT.z)).toBeGreaterThan(CAT.r);
              if (Math.abs(x) < 15) expect(z < -40 || z > 320).toBe(true);
            }
          for (let o = 0; o < c.boats.length; o += THING) {
            boats++;
            expect(L.height(c.boats[o], c.boats[o + 2])).toBeLessThan(-2);
          }
        }
      expect(trees).toBeGreaterThan(300);
      expect(boats).toBeGreaterThan(3);
    }
  });

  it('sows corn on the fields and flowers elsewhere', () => {
    const L = new QuiltLayout(1337);
    const flowers: number[] = [];
    const corn: number[] = [];
    for (let j = -6; j < 6; j++) for (let i = -6; i < 6; i++) meadow(L, i, j, 32, flowers, corn);
    expect(flowers.length / THING).toBeGreaterThan(300);
    expect(corn.length / THING).toBeGreaterThan(300);
    for (let o = 0; o < corn.length; o += THING)
      expect(L.patch(corn[o], corn[o + 2]).kind).toBe(KIND.crop);
  });
});

describe('Winder', () => {
  /** Flies from `x`, heading +z past the home spool, holding `steer` from `after` s on. */
  const fly = (x: number, seconds: number, steer = 0, after = 0) => {
    const L = new QuiltLayout(1337);
    const W = new Winder(L);
    const f = L.spool(0, 0)!;
    const s = createFlightState(x, f.y + 26, 90, 0);
    const inp: FlightInput = { steerX: 0, steerY: 0, flap: false };
    const env = { groundAt: (a: number, b: number) => W.ground(a, b), thermalAt: () => 0 };
    const months: number[] = [];
    let bursts = 0;
    let top = 0;
    let wild = 0;
    for (let k = 0; k < seconds * 60; k++) {
      inp.steerX = k / 60 >= after ? steer : 0;
      inp.steerY = 0;
      W.step(s, inp, 1 / 60);
      const yaw = s.yaw;
      stepFlight(s, inp, env, 1 / 60);
      wild = Math.max(wild, Math.abs(s.yaw - yaw) * 60);
      if (W.month) months.push(W.month);
      if (W.burst) bursts++;
      if (bursts) top = Math.max(top, s.y - f.y);
    }
    return { W, f, s, months, bursts, top, wild };
  };

  it('catches the bird flying by, hands off, and winds a year onto the spool in one lap', () => {
    const r = fly(0, 22);
    expect(r.bursts).toBe(1);
    // Every month in turn, each once.
    expect(r.months).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(r.W.bare(r.f)).toBe(false);
    expect(r.W.rewound).toBe(false);
    // Thrown up over the new tree.
    expect(r.top).toBeGreaterThan(45);
    // Held, never yanked.
    expect(r.wild).toBeLessThan(Config.flight.maxTurnRate * 1.05);
  });

  it('winds the year back when flown round to the left', () => {
    const r = fly(-88, 24);
    expect(r.bursts).toBe(1);
    expect(r.W.state(r.f)!.turn).toBe(1);
    expect(r.W.rewound).toBe(true);
  });

  it('lets go when the bird steers away, keeps what is wound, and winds on another time', () => {
    // (Any longer and it comes full circle, to be caught from the other side.)
    const r = fly(0, 9, -1, 7);
    expect(r.W.spool).toBeNull();
    expect(r.bursts).toBe(0);
    const w = r.W.state(r.f)!;
    expect(w.share).toBeGreaterThan(0.03);
    expect(w.share).toBeLessThan(0.7);
    expect(r.W.bare(r.f)).toBe(true);
    r.W.reset();
    expect(r.W.wound.length).toBe(0);
    expect(r.W.state(r.f)).toBeUndefined();
  });

  it('leaves a bird alone that flies high over or well clear of it', () => {
    expect(fly(60, 14).W.wound.length).toBe(0);
    const L = new QuiltLayout(1337);
    const W = new Winder(L);
    const f = L.spool(0, 0)!;
    const s = createFlightState(0, f.y + 120, f.z - 60, 0);
    const inp: FlightInput = { steerX: 0.2, steerY: 0.1, flap: false };
    W.step(s, inp, 1 / 60);
    expect(W.spool).toBeNull();
    expect(inp).toEqual({ steerX: 0.2, steerY: 0.1, flap: false });
  });
});

describe('the bot on the Patchwork Year', () => {
  it('gathers wisps, goes through all the seasons and winds spool after spool', () => {
    for (const seed of SEEDS) {
      const world = new QuiltWorld(seed);
      let first = NaN;
      let t = 0;
      const time = [0, 0, 0, 0];
      let prev: number | null = null;
      let px = 0;
      let pz = 0;
      const r = flyBot(
        world,
        world.layout.spawn,
        seed,
        120,
        (x, y, z) => y < world.layout.height(x, z),
        undefined,
        (x, _y, z) => {
          t += 1 / 60;
          if (Number.isNaN(first) && world.winder.burst) first = t;
          if (prev !== null) time[seasonIndex(yearOf(Math.atan2(x - px, z - pz)))] += 1 / 60;
          prev = t;
          px = x;
          pz = z;
        },
      );
      expect(r.inside).toBe(0);
      expect(r.glances).toBe(0);
      expect(r.got).toBeGreaterThan(150);
      // The first tree within half a minute, more to come, none of them wound backwards.
      expect(first).toBeLessThan(25);
      expect(world.winder.wound.filter((w) => w.since >= 0).length).toBeGreaterThanOrEqual(2);
      expect(world.winder.rewound).toBe(false);
      for (const k of time) expect(k).toBeGreaterThan(5);
    }
  });

  it('unwinds every spool when a new flight begins', () => {
    const world = new QuiltWorld(1337);
    flyBot(world, world.layout.spawn, 1337, 25, () => false);
    expect(world.winder.wound.length).toBeGreaterThan(0);
    world.planner.newFlight();
    expect(world.winder.wound.length).toBe(0);
  });
});

describe('Quilt level', () => {
  it('has a music of its own, one tonic with a mode for every season', () => {
    const same = LEVEL_LIST.filter(
      (l) => l.music.voice === Quilt.music.voice && l.music.bpm === Quilt.music.bpm,
    );
    expect(same.map((l) => l.id)).toEqual(['quilt']);
    const K = Quilt.music.keys;
    expect(K.length).toBe(5);
    expect(new Set(K.map((k) => k.root)).size).toBe(1);
    expect(new Set(K.map((k) => k.mode)).size).toBe(5);
    for (const k of K) expect(MODES[k.mode]).toBeDefined();
  });
});
