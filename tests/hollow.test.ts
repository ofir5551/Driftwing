import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOLLOW_KEYS, mirrored, MODES } from '../src/audio/scales';
import { Config } from '../src/core/Config';
import { LEVEL_LIST } from '../src/levels';
import { Hollow } from '../src/levels/Hollow';
import { createFlightState, stepFlight, type FlightInput } from '../src/player/FlightModel';
import { HollowLayout, ringNoise, VILLAGE_R } from '../src/world/hollow/HollowLayout';
import { PIECE, scatterPiece, THING } from '../src/world/hollow/HollowScatter';
import { HollowWorld } from '../src/world/hollow/HollowWorld';
import { Pearls } from '../src/world/hollow/Pearls';
import {
  AROUND,
  bend,
  LightAir,
  nearest,
  type Point,
  RADIUS,
  Roll,
} from '../src/world/hollow/roll';
import { flyBot } from './helpers';

const SEEDS = [1337, 42];
const ceiling = Config.flight.maxAltitude;
beforeAll(() => {
  Config.flight.maxAltitude = Hollow.maxAltitude;
});
afterAll(() => {
  Config.flight.maxAltitude = ceiling;
});

/** A bird at a place, heading a way. */
const bird = (x: number, y: number, z: number, yaw = 0, pitch = 0) => {
  const s = createFlightState(x, y, z, yaw);
  s.pitch = s.pitchSpring.x = pitch;
  return s;
};

describe('the roll', () => {
  it('draws the land a quarter and half the way round at the side and overhead', () => {
    const out: Point = { x: 0, y: 0, z: 0 };
    const eye = { x: 0, y: 20, z: 0 };
    bend({ x: AROUND / 2, y: 0, z: 0 }, 0, eye, out);
    expect(Math.abs(out.x)).toBeLessThan(1e-6);
    expect(out.y).toBeCloseTo(2 * RADIUS);
    bend({ x: AROUND / 4, y: 0, z: 0 }, 0, eye, out);
    expect(out.x).toBeCloseTo(RADIUS);
    expect(out.y).toBeCloseTo(RADIUS);
    // Near the eye nothing is bent.
    bend({ x: 12, y: 3, z: 9 }, 0, eye, out);
    expect([out.x, out.y, out.z]).toEqual([12, 3, 9]);
  });

  it('turns the world over under a bird that climbs through the middle', () => {
    const roll = new Roll();
    const s = bird(0, 20, 0, 0, 0.7);
    roll.place(s);
    let at = NaN;
    for (let i = 0; i < 4000 && Number.isNaN(at); i++) {
      const [y0, z0] = [s.y, s.z];
      s.y += 0.3;
      s.z += 0.3;
      roll.step(s);
      if (roll.overs) {
        at = i;
        // Over the other side, as far from the axis as it was, and now on its way down.
        expect(Math.abs(nearest(s.x, 0))).toBeCloseTo(AROUND / 2);
        expect(RADIUS - s.y).toBeCloseTo(y0 + 0.3 - RADIUS);
        expect(s.z).toBeCloseTo(z0 + 0.3);
        expect(s.pitch).toBeCloseTo(-0.7);
      }
    }
    expect(at).toBeGreaterThan(0);
  });

  it('moves nothing in the picture as it turns: every place is seen where it was', () => {
    for (const side of [0, 30, -45]) {
      const roll = new Roll();
      const s = bird(0, RADIUS - 60, 500, 0.2, 0.5);
      roll.place(s);
      s.x = side;
      s.y = RADIUS + 20;
      const eye = { x: s.x, y: s.y, z: s.z };
      const axis = roll.axis;
      roll.step(s);
      expect(roll.turn.due).toBe(true);
      const a = roll.turn.angle;
      const seen = { x: 0, y: 0, z: 0 };
      const now = { x: 0, y: 0, z: 0 };
      for (let k = 0; k < 200; k++) {
        const p = {
          x: ((k * 137.5) % AROUND) - 800,
          y: (k * 7) % 90,
          z: 500 + ((k * 53) % 900) - 450,
        };
        bend(p, axis, eye, seen);
        bend(p, roll.axis, s, now);
        // About the axis, the old picture turned by the angle is the new one.
        const [u, v] = [seen.x - axis, seen.y - RADIUS];
        const c = Math.cos(a);
        const n = Math.sin(a);
        if (Math.hypot(seen.x - eye.x, seen.y - eye.y, seen.z - eye.z) < 161) continue;
        expect(now.x - roll.axis).toBeCloseTo(u * c + v * n, 4);
        expect(now.y - RADIUS).toBeCloseTo(v * c - u * n, 4);
      }
    }
  });

  it('carries what flies with the bird: a ribbon close by keeps its shape', () => {
    const roll = new Roll();
    const s = bird(0, RADIUS - 60, 0);
    roll.place(s);
    s.y = RADIUS + 20;
    const ahead = [4, 12, 20].map((d) => ({ x: d / 2, y: RADIUS + 20 - d, z: d }));
    const before = ahead.map((p) => Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z));
    roll.step(s);
    for (const p of ahead) roll.turn.point(p);
    ahead.forEach((p, k) =>
      expect(Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z)).toBeCloseTo(before[k]),
    );
    // What was under it (the axis side) is over it now.
    expect(ahead[2].y).toBeGreaterThan(s.y);
  });

  it('weighs the bird less and less up to the middle, and more again beyond', () => {
    const A = new LightAir();
    const g = [0, 40, 100, 180, RADIUS].map((y) => (A.step(y), A.air.gravity));
    for (let k = 1; k < g.length; k++) expect(g[k]).toBeLessThan(g[k - 1]);
    expect(g[0]).toBe(1);
    A.step(2 * RADIUS - 100);
    expect(A.air.gravity).toBeCloseTo(g[2]);
  });

  it('lets a bird climb right to the middle without a flap', () => {
    const w = new HollowWorld(1337);
    const s = createFlightState(0, 24, 0, 0, undefined, w.air);
    const env = { groundAt: (x: number, z: number) => w.flightGround(x, z), thermalAt: () => 0 };
    let t = 0;
    for (; t < 40 && !w.roll.overs; t += 1 / 60) {
      const inp: FlightInput = { steerX: 0, steerY: 0.7, flap: false };
      w.assist(s, inp);
      stepFlight(s, inp, env, 1 / 60);
      w.collide(s);
    }
    w.dispose();
    expect(t).toBeLessThan(30);
  });
});

describe('HollowLayout', () => {
  it('is the same country for the same seed, another for another', () => {
    const [a, b, c] = [new HollowLayout(1337), new HollowLayout(1337), new HollowLayout(42)];
    let differ = 0;
    for (let k = 0; k < 200; k++) {
      const [x, z] = [(k * 97) % 1600, k * 31];
      expect(a.height(x, z)).toBe(b.height(x, z));
      if (Math.abs(a.height(x, z) - c.height(x, z)) > 0.5) differ++;
    }
    expect(differ).toBeGreaterThan(100);
    expect(a.village(0, 2)).toEqual(b.village(0, 2));
  });

  it('closes on itself once round the valley, without a seam', () => {
    for (const seed of SEEDS) {
      const L = new HollowLayout(seed);
      for (let k = 0; k < 150; k++) {
        const [x, z] = [k * 11.7 - 400, k * 23 - 900];
        for (const q of [-AROUND, AROUND, 2 * AROUND]) {
          expect(L.height(x + q, z)).toBeCloseTo(L.height(x, z), 5);
          expect(L.wood(x + q, z)).toBeCloseTo(L.wood(x, z), 5);
          expect(L.field(x + q, z)).toBeCloseTo(L.field(x, z), 5);
          expect(L.flightGround(x + q, z)).toBeCloseTo(L.flightGround(x, z), 5);
        }
      }
      for (const z of [0, 330, 4000])
        expect(Math.abs(L.height(-0.01, z) - L.height(0.01, z))).toBeLessThan(0.1);
      expect(ringNoise(AROUND, 7, 50, seed)).toBeCloseTo(ringNoise(0, 7, 50, seed), 9);
    }
  });

  it('starts over the river with the way ahead open, and rivers meeting overhead', () => {
    for (const seed of SEEDS) {
      const L = new HollowLayout(seed);
      expect(L.bank(0, 0)).toBeLessThan(-8);
      for (let z = 0; z < 200; z += 10) expect(L.flightGround(0, z)).toBeLessThan(5);
      expect(L.bank(L.longX(1, 0), 0)).toBeLessThan(-8);
      for (const x of [0, 400, 800, 1200]) expect(L.bank(x, L.hoopZ(0, x))).toBeLessThan(-8);
    }
  });

  it('builds villages on dry, level land, one with a bell tower by every meeting of rivers', () => {
    for (const seed of SEEDS) {
      const L = new HollowLayout(seed);
      let n = 0;
      for (let j = 0; j < 12; j++)
        for (let q = 0; q < 4; q++) {
          const v = L.village(q, j);
          if (q % 2 === 0 && j % 2 === 0) expect(v?.heart).toBe('tower');
          if (!v) continue;
          n++;
          expect(v.houses.length).toBeGreaterThan(4);
          for (const h of v.houses) {
            expect(L.bank(h.x, h.z)).toBeGreaterThan(8);
            expect(Math.hypot(h.x - v.x, h.z - v.z)).toBeLessThan(VILLAGE_R);
            expect(Math.abs(L.height(h.x, h.z) - h.y)).toBeLessThan(1);
          }
        }
      expect(n).toBeGreaterThan(30);
    }
  });
});

describe('HollowScatter', () => {
  it('keeps trees off water, houses and the first run; boats afloat, clouds high', () => {
    for (const seed of SEEDS) {
      const L = new HollowLayout(seed);
      let trees = 0;
      for (let j = -1; j < 4; j++)
        for (let i = 0; i < 8; i++) {
          const p = scatterPiece(L, i, j);
          for (const list of p.trees)
            for (let k = 0; k < list.length; k += THING) {
              const [x, , z] = list.slice(k, k + 3);
              trees++;
              expect(L.bank(x, z)).toBeGreaterThan(6.9);
              expect(L.villageNear(x, z, VILLAGE_R)).toBeNull();
              if (z > -60 && z < 420) expect(Math.abs(nearest(x, 0))).toBeGreaterThanOrEqual(16);
            }
          for (let k = 0; k < p.boats.length; k += THING)
            expect(L.bank(p.boats[k], p.boats[k + 2])).toBeLessThan(-10);
          for (let k = 0; k < p.clouds.length; k += THING)
            expect(p.clouds[k + 1]).toBeGreaterThan(100);
        }
      expect(trees / 40).toBeGreaterThan(20);
      expect(AROUND % PIECE).toBe(0);
    }
  });
});

describe('Pearls', () => {
  it('burst once, when flown through, and the land on ahead comes into flower for good', () => {
    const L = new HollowLayout(1337);
    const roll = new Roll();
    const P = new Pearls(L, roll);
    const z = L.pearlZ(0);
    roll.place({ x: 0, y: RADIUS, z });
    P.step(0, RADIUS - Config.hollow.pearl - 5, z, 0, 1 / 60);
    expect(P.burst).toBeNull();
    P.step(0, RADIUS - 5, z, 0, 1 / 60);
    expect(P.burst).toBe(0);
    P.step(0, RADIUS, z, 0, 1 / 60);
    expect(P.burst).toBeNull();
    expect(P.threaded).toBe(1);
    // Not before the rain is down.
    expect(P.bloomAt(z)).toBe(0);
    for (let t = 0; t < 1200; t++) P.step(0, 20, z, 0, 1 / 60);
    for (const d of [-60, 0, 300, 450]) expect(P.bloomAt(z + d)).toBe(1);
    expect(P.bloomAt(z - 300)).toBe(0);
    expect(P.bloomAt(z + 700)).toBe(0);
    P.reset();
    expect(P.bloomAt(z)).toBe(0);
  });
});

describe('the bot in Hollow Sky', () => {
  it('gathers wisps, and is led up through a pearl and down the other side', () => {
    for (const seed of SEEDS) {
      const world = new HollowWorld(seed);
      let t = 0;
      let first = NaN;
      let burst = 0;
      const r = flyBot(
        world,
        world.layout.spawn,
        seed,
        120,
        (x, y, z) => y < world.layout.height(x, z) || y > 2 * RADIUS,
        undefined,
        () => {
          t += 1 / 60;
          if (world.pearls.burst !== null) burst++;
          if (Number.isNaN(first) && world.roll.overs) first = t;
        },
      );
      expect(r.inside).toBe(0);
      expect(r.glances).toBe(0);
      expect(r.got).toBeGreaterThan(150);
      expect(first).toBeLessThan(30);
      expect(burst).toBeGreaterThanOrEqual(2);
      expect(world.roll.overs).toBeGreaterThanOrEqual(2);
      // A new flight: the land as it was.
      world.planner.newFlight();
      expect(world.pearls.showers.length).toBe(0);
    }
  });
});

describe('Hollow level', () => {
  it('has a music of its own: a tune and its mirror, both in the scale', () => {
    const same = LEVEL_LIST.filter(
      (l) => l.music.voice === Hollow.music.voice && l.music.bpm === Hollow.music.bpm,
    );
    expect(same.map((l) => l.id)).toEqual(['hollow']);
    expect(Hollow.music.keys.length).toBe(5);
    for (const k of HOLLOW_KEYS) expect(MODES[k.mode]).toBeDefined();
    expect(Hollow.music.mirror).toBeGreaterThan(0);
    for (const d of [-3, 0, 4, 9]) {
      expect(mirrored(mirrored(d, 1), 1)).toBe(d);
      expect(mirrored(d + 1, 1)).toBe(mirrored(d, 1) - 1);
    }
  });
});
