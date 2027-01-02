import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GATES_KEYS, MODES } from '../src/audio/scales';
import { Config } from '../src/core/Config';
import { LEVEL_LIST } from '../src/levels';
import { Gates } from '../src/levels/Gates';
import { createFlightState } from '../src/player/FlightModel';
import { type Gate, GatesLayout, VILLAGE_R } from '../src/world/gates/GatesLayout';
import { scatterChunk, THING } from '../src/world/gates/GatesScatter';
import { GatesWorld } from '../src/world/gates/GatesWorld';
import { SKIES } from '../src/world/gates/palettes';
import {
  beyond,
  crossing,
  DROWNED,
  FROST,
  GREEN,
  land,
  offAxis,
  REALMS,
  TIDE,
  worldsOf,
} from '../src/world/gates/realms';
import { Ways } from '../src/world/gates/Ways';
import { createNoise2D, hash2 } from '../src/world/noise';
import { flyBot } from './helpers';

const SEEDS = [1337, 42];
const ceiling = Config.flight.maxAltitude;
beforeAll(() => {
  Config.flight.maxAltitude = Gates.maxAltitude;
});
afterAll(() => {
  Config.flight.maxAltitude = ceiling;
});

const gatesOf = (L: GatesLayout, n = 5): Gate[] => {
  const out: Gate[] = [];
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) out.push(...L.cell(i, j));
  return out;
};

describe('the worlds behind the rings', () => {
  const g = { x: 0, y: 30, z: 0, nx: 0, ny: 0, nz: 1, r: 20 };

  it('a way through a ring leads on, back leads back, and past it leads nowhere', () => {
    expect(crossing(g, 0, 30, -5, 0, 30, 5)).toBe(1);
    expect(crossing(g, 0, 30, 5, 0, 30, -5)).toBe(-1);
    expect(crossing(g, 25, 30, -5, 25, 30, 5)).toBe(0);
    expect(crossing(g, 0, 30, -9, 0, 30, -5)).toBe(0);
    // In at the plane itself: counted once, whichever step it falls in.
    expect(crossing(g, 0, 30, -5, 0, 30, 0) + crossing(g, 0, 30, 0, 0, 30, 5)).toBe(1);
  });

  it('what shows of a place from an eye is one world, or more only at a rim', () => {
    const of = (x: number, z: number, s: number) =>
      worldsOf([g], 1, GREEN, 0, 30, -50, x, 30, z, s);
    expect(of(0, 60, 1)).toBe(1 << TIDE);
    expect(of(0, -20, 1)).toBe(1 << GREEN);
    expect(of(90, 60, 1)).toBe(1 << GREEN);
    // (Right behind the rim: both.)
    expect(of(44, 60, 3)).toBe((1 << GREEN) | (1 << TIDE));
    // From the far side the same ring leads back: to the last world of the four.
    expect(worldsOf([g], 1, GREEN, 0, 30, 50, 0, 30, -60, 1)).toBe(1 << FROST);
  });

  it('never misses a world that a pixel of a thing would show', () => {
    for (const seed of SEEDS) {
      const L = new GatesLayout(seed);
      const rings = [...L.home];
      for (let k = 0; k < 4000; k++) {
        const h = (n: number) => hash2(k, n, seed);
        const eye = [h(1) * 500 - 250, 10 + h(2) * 90, h(3) * 1100 - 60] as const;
        const c = [h(4) * 700 - 350, h(5) * 80, h(6) * 1300 - 100] as const;
        const r = 2 + h(7) * 30;
        const bits = worldsOf(rings, rings.length, GREEN, ...eye, ...c, r);
        // A point of the ball, and the world a line of sight to it ends in.
        const a = h(8) * 6.28;
        const q = h(9) * 2 - 1;
        const w = Math.sqrt(1 - q * q) * r * 0.98;
        const p = [c[0] + Math.cos(a) * w, c[1] + q * r * 0.98, c[2] + Math.sin(a) * w] as const;
        let world = GREEN as number;
        for (const ring of rings) world += crossing(ring, ...eye, ...p);
        expect(bits & (1 << ((world + REALMS * 4) % REALMS))).not.toBe(0);
      }
    }
  });

  it('round through the same ring four times is home again, and so is there and back', () => {
    const L = new GatesLayout(1337);
    const W = new Ways(L);
    const r = L.home[0];
    const at: number[] = [];
    for (let lap = 0; lap < 4; lap++) {
      for (const d of [-20, -8, 4, 16]) W.step(r.x, r.y, r.z + d);
      at.push(W.realm);
      // Back round outside the stone.
      for (const d of [16, 0, -20]) W.step(r.x + r.r + 20, r.y, r.z + d);
    }
    expect(at).toEqual([1, 2, 3, 0]);
    expect(W.laps).toBe(4);
    expect(W.run).toBe(4);
    W.step(r.x, r.y, r.z - 4);
    W.step(r.x, r.y, r.z + 4);
    W.step(r.x, r.y, r.z - 4);
    expect(W.realm).toBe(0);
    expect(W.laps).toBe(1);
    // Put somewhere else, it went through nothing.
    W.step(r.x, r.y, r.z + 600);
    expect(W.realm).toBe(0);
  });

  it('the eye stays in the world of the bird it follows, whatever line it takes past the stone', () => {
    const L = new GatesLayout(1337);
    for (const off of [0, 20, 30, 33, 35.5, 39, 50]) {
      const W = new Ways(L);
      const g0 = L.home[0];
      for (let d = -60; d < 60; d += 0.5) {
        W.step(g0.x + off, g0.y, g0.z + d);
        const eye = { x: g0.x + off * 0.94, y: g0.y + 3.4, z: g0.z + d - 11 };
        W.keep(eye);
        const between = W.from(eye.x, eye.y, eye.z);
        // Behind the ring still, or through it with the bird.
        const through = off < g0.r ? 1 : 0;
        expect(between).toBe(d - 11 >= 0 ? through : 0);
      }
    }
  });

  it('eases a bird off the stone, and leaves one on a clear line alone', () => {
    const L = new GatesLayout(1337);
    const g0 = L.home[0];
    const fly = (off: number): number => {
      const W = new Ways(L);
      const s = createFlightState(g0.x + off, g0.y, g0.z - 60, 0);
      let least = Infinity;
      for (let i = 0; i < 300; i++) {
        s.z += 26 / 60;
        W.step(s.x, s.y, s.z);
        W.guide(s, 1 / 60);
        if (Math.abs(beyond(g0, s.x, s.y, s.z)) < 2)
          least = Math.min(least, Math.abs(offAxis(g0, s.x, s.y, s.z) - g0.r - 2.5));
      }
      return least;
    };
    expect(fly(0)).toBeCloseTo(g0.r + 2.5, 3);
    for (const off of [g0.r - 1, g0.r + 2, g0.r + 4]) expect(fly(off)).toBeGreaterThan(3);
  });
});

describe('GatesLayout', () => {
  it('is the same for a seed, and not for another', () => {
    const a = new GatesLayout(1337);
    const b = new GatesLayout(1337);
    const c = new GatesLayout(42);
    for (const [x, z] of [
      [300, -700],
      [-1400, 220],
    ]) {
      expect(a.height(x, z)).toBe(b.height(x, z));
      expect(a.height(x, z)).not.toBe(c.height(x, z));
    }
    expect(gatesOf(a)).toEqual(gatesOf(b));
    expect(scatterChunk(a, 320, 480, 160)).toEqual(scatterChunk(b, 320, 480, 160));
  });

  it('opens on four rings in a row, seen one through another', () => {
    for (const seed of SEEDS) {
      const L = new GatesLayout(seed);
      const row = L.home.slice(0, REALMS);
      const s = L.spawn;
      for (const g of row) {
        expect(g.x).toBe(s.x);
        // On level ground, over the sea's reach in the drowned world.
        expect(g.y - g.r).toBeGreaterThan(5);
        // All four fit in the first one's opening, from the spawn.
        const t = (row[0].z - s.z) / (g.z - s.z);
        expect(Math.abs(s.y + (g.y - s.y) * t - row[0].y) + g.r * t).toBeLessThan(row[0].r + 1);
      }
      for (let z = 0; z < 1000; z += 20)
        expect(L.highest(0, z), `${seed} ${z}`).toBeLessThan(s.y - 12);
    }
  });

  it('stands its rings on dry, level land clear of woods and villages', () => {
    for (const seed of SEEDS) {
      const L = new GatesLayout(seed);
      const G = gatesOf(L);
      expect(G.length).toBeGreaterThan(70);
      const flat = G.filter((g) => g.flat).length / G.length;
      expect(flat).toBeGreaterThan(0.06);
      expect(flat).toBeLessThan(0.3);
      for (const g of G) {
        expect(Math.hypot(g.nx, g.ny, g.nz)).toBeCloseTo(1, 6);
        expect(g.foot).toBeGreaterThan(3);
        if (g.flat) continue;
        expect(L.grove(g.x, g.z)).toBe(0);
        expect(L.villageNear(g.x, g.z, VILLAGE_R + 20)).toBeNull();
        // Its opening stands clear of the ground in every world.
        for (let r = 0; r < REALMS; r++) expect(g.y - g.r).toBeGreaterThan(land(r, g.foot) - 1);
      }
    }
  });

  it('is one land in all four worlds: drowned in one, heaved up in another', () => {
    const L = new GatesLayout(1337);
    const noise = createNoise2D(3);
    let sea = 0;
    for (let k = 0; k < 600; k++) {
      const x = noise(k * 0.7, 1) * 2000;
      const z = noise(1, k * 0.7) * 2000;
      const h = L.height(x, z);
      expect(Number.isFinite(h)).toBe(true);
      expect(land(TIDE, h)).toBe(h - DROWNED);
      expect(land(FROST, h)).toBeGreaterThanOrEqual(h);
      if (land(TIDE, h) < 0) sea++;
      const top = L.highest(x, z);
      for (let r = 0; r < REALMS; r++) expect(top).toBeGreaterThanOrEqual(L.ground(r, x, z));
    }
    expect(sea / 600).toBeGreaterThan(0.25);
    expect(sea / 600).toBeLessThan(0.75);
  });

  it('scatters nothing in a ring or a village', () => {
    const L = new GatesLayout(42);
    let n = 0;
    for (let j = -4; j < 8; j++)
      for (let i = -4; i < 4; i++) {
        const c = scatterChunk(L, i * 160, j * 160, 160);
        for (const t of [c.broad, c.slender, c.low])
          for (let o = 0; o < t.length; o += THING) {
            n++;
            expect(L.gateDist(t[o], t[o + 2], 60)).toBeGreaterThan(20);
            const v = L.villageNear(t[o], t[o + 2], 200);
            if (v) expect(Math.hypot(v.x - t[o], v.z - t[o + 2])).toBeGreaterThan(VILLAGE_R - 6);
          }
      }
    expect(n).toBeGreaterThan(1500);
  });
});

describe('the bot in Worlds Ajar', () => {
  for (const seed of SEEDS)
    it(`gathers wisps and is led through ring after ring (seed ${seed})`, () => {
      const world = new GatesWorld(seed);
      const seen = new Set<number>();
      const times: number[] = [];
      let t = 0;
      let flat = 0;
      let laps = 0;
      const r = flyBot(
        world,
        world.layout.spawn,
        seed,
        120,
        (x, y, z) => {
          if (y < world.layout.highest(x, z)) return true;
          const near: Gate[] = [];
          world.layout.gatesNear(x, z, 120, near);
          return near.some(
            (g) => Math.abs(beyond(g, x, y, z)) < 5 && Math.abs(offAxis(g, x, y, z) - g.r - 3) < 4,
          );
        },
        undefined,
        () => {
          t += 1 / 60;
          const W = world.ways;
          seen.add(W.realm);
          laps = Math.max(laps, W.laps);
          if (W.through) times.push(t);
          if (W.through?.flat) flat++;
        },
      );
      expect(r.inside).toBe(0);
      expect(r.glances).toBe(0);
      expect(r.got).toBeGreaterThan(150);
      expect(times[0]).toBeLessThan(12);
      expect(seen.size).toBe(REALMS);
      expect(times.length).toBeGreaterThanOrEqual(6);
      // Those are for the curious.
      expect(flat).toBe(0);
      expect(laps).toBeLessThan(4);
    });
});

describe('Worlds Ajar level', () => {
  it('plays one tune on one tonic, with an instrument for each world', () => {
    const same = LEVEL_LIST.filter(
      (l) => l.music.voice === Gates.music.voice && l.music.bpm === Gates.music.bpm,
    );
    expect(same.map((l) => l.id)).toEqual(['gates']);
    expect(Gates.music.keys.length).toBe(5);
    expect(Gates.music.voices?.length).toBe(5);
    expect(new Set(Gates.music.voices?.slice(0, REALMS)).size).toBe(REALMS);
    expect(new Set(GATES_KEYS.map((k) => k.root)).size).toBe(1);
    for (const k of GATES_KEYS) expect(MODES[k.mode]).toBeDefined();
  });

  it('has a sky for every world, hour for hour with the day', () => {
    expect(SKIES.length).toBe(REALMS);
    for (const s of SKIES) expect(s.map((k) => k.name)).toEqual(SKIES[0].map((k) => k.name));
  });
});
