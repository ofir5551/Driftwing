import { describe, expect, it } from 'vitest';
import { BAYOU_KEYS, MODES } from '../src/audio/scales';
import { BAYOU_MUSIC } from '../src/audio/styles';
import { Config } from '../src/core/Config';
import { LEVEL_LIST } from '../src/levels';
import {
  BayouLayout,
  CABIN_TOP,
  DOCK_LEN,
  type Cabin,
  type Cypress,
  type Steamer,
} from '../src/world/bayou/BayouLayout';
import { BayouScatter, P, PROP_STRIDE, T } from '../src/world/bayou/BayouScatter';
import { BayouWorld } from '../src/world/bayou/BayouWorld';
import { TREE_HEIGHT } from '../src/world/bayou/shapes';
import { flyBot } from './helpers';

const L = new BayouLayout(1337);
const SEEDS = [1337, 42, 7, 2024];

describe('bayou layout', () => {
  it('is deterministic per seed', () => {
    const a = new BayouLayout(42);
    const b = new BayouLayout(42);
    expect(a.cabin(2, -1)).toEqual(b.cabin(2, -1));
    expect(a.cypress(30, 12)).toEqual(b.cypress(30, 12));
    expect(a.steamer(1, 2)).toEqual(b.steamer(1, 2));
    expect(a.flightGround(123, -456)).toBe(b.flightGround(123, -456));
  });

  it('starts the bird low over the home channel, forest either side, Moon Lake ahead', () => {
    for (const seed of SEEDS) {
      const l = new BayouLayout(seed);
      const s = l.spawn;
      expect(l.water(s.x, s.z)).toBeLessThan(-10);
      expect(l.flightGround(s.x, s.z)).toBeLessThan(s.y - 6);
      // Water all the way down the channel and out onto the lake.
      for (let z = 0; z < Config.bayou.homeAhead + Config.bayou.homeRadius * 0.8; z += 5) {
        const x = z < 330 ? l.homeX(z) : 0;
        if (Math.hypot(x - l.giant.x, z - l.giant.z) < l.giant.islet + 5) continue;
        expect(l.water(x, z), `z ${z}`).toBeLessThan(-4);
      }
      // Walls of forest either side of the channel for its first few hundred metres.
      let walls = 0;
      let n = 0;
      for (let z = -50; z < 300; z += 10)
        for (const side of [-1, 1]) {
          n++;
          if (l.flightGround(l.homeX(z) + side * 45, z) > 6) walls++;
        }
      expect(walls / n).toBeGreaterThan(0.8);
      // The Old Cypress stands ahead, the moon's way.
      const G = l.giant;
      expect(Math.abs(Math.atan2(G.x - s.x, G.z - s.z))).toBeLessThan(0.15);
      expect(l.flightGround(G.x, G.z)).toBeCloseTo(G.top, 5);
    }
  });

  it('winds channels through the forest and opens lakes and marsh, never wall to wall', () => {
    let wet = 0;
    let lake = 0;
    let marsh = 0;
    let n = 0;
    for (let z = -6000; z <= 6000; z += 97)
      for (let x = -6000; x <= 6000; x += 101) {
        n++;
        if (L.water(x, z) < 0) {
          wet++;
          if (L.wLake < 0) lake++;
        } else if (L.marsh(x, z) > 0.5) marsh++;
      }
    expect(wet / n).toBeGreaterThan(0.2);
    expect(wet / n).toBeLessThan(0.5);
    expect(lake / n).toBeGreaterThan(0.08);
    expect(marsh / n).toBeGreaterThan(0.08);
  });

  it("never lays ground flat at the water's height (the two would flicker against each other)", () => {
    const w = Config.world.waterLevel;
    const level = (l: BayouLayout, x: number, z: number) => Math.abs(l.height(x, z) - w) < 0.01;
    for (const seed of SEEDS) {
      const l = new BayouLayout(seed);
      let flat = 0;
      let n = 0;
      for (let z = -3000; z <= 3000; z += 7)
        for (let x = -3000; x <= 3000; x += 13) {
          n++;
          if (level(l, x, z) && level(l, x + 2, z) && level(l, x, z + 2)) flat++;
        }
      expect(flat / n).toBeLessThan(0.0003);
    }
  });

  it('stands cypresses out in the water, gathered into groves, off the opening', () => {
    const C = Config.bayou.cypressCell;
    const all: Cypress[] = [];
    for (let j = Math.floor(-3000 / C); j < 3000 / C; j++)
      for (let i = Math.floor(-3000 / C); i < 3000 / C; i++) {
        const c = L.cypress(i, j);
        if (c) all.push(c);
      }
    expect(all.length).toBeGreaterThan(300);
    for (const c of all) {
      expect(L.water(c.x, c.z)).toBeLessThan(-6);
      expect(L.openingDist(c.x, c.z)).toBeGreaterThan(40);
      // The crown is soft ground at the tree's own height.
      expect(L.flightGround(c.x, c.z)).toBeGreaterThanOrEqual(c.h - 0.01);
    }
  });

  it('sets cabins on the banks with open water before the porch, steamers out in the lakes', () => {
    for (const seed of SEEDS) {
      const l = new BayouLayout(seed);
      const cabins: Cabin[] = [];
      l.cabinsNear(0, 0, 6000, cabins);
      expect(cabins.length).toBeGreaterThan(60);
      for (const c of cabins) {
        const d = l.water(c.x, c.z);
        expect(d).toBeGreaterThan(-5);
        expect(d).toBeLessThan(3);
        const ex = c.x + Math.sin(c.yaw) * (DOCK_LEN + 6);
        const ez = c.z + Math.cos(c.yaw) * (DOCK_LEN + 6);
        expect(l.water(ex, ez)).toBeLessThan(-1);
        expect(l.flightGround(c.x, c.z)).toBeGreaterThanOrEqual(CABIN_TOP);
      }
      const steamers: Steamer[] = [];
      l.steamersNear(0, 0, 9000, steamers);
      expect(steamers.length).toBeGreaterThan(6);
      for (const s of steamers) expect(l.inLake(s.x, s.z, 10)).toBe(true);
    }
  });
});

describe('bayou scatter', () => {
  it('keeps every tree under the canopy the bird skims, the life where it belongs', () => {
    const S = new BayouScatter(L);
    const size = Config.world.chunkSize;
    let trees = 0;
    let lilies = 0;
    let gators = 0;
    for (let cz = -6; cz <= 6; cz++)
      for (let cx = -6; cx <= 6; cx++) {
        const c = S.chunk(cx * size, cz * size, size);
        for (let k = 0; k < c.trees.length; k += 7) {
          const type = c.trees[k];
          if (type === T.Giant) continue;
          trees++;
          const x = c.trees[k + 1];
          const z = c.trees[k + 3];
          const top =
            c.trees[k + 2] + TREE_HEIGHT[type] * c.trees[k + 4] * (0.9 + 0.3 * c.trees[k + 6]);
          expect(top).toBeLessThanOrEqual(L.flightGround(x, z) + 0.6);
        }
        S.props(c, size);
        for (let k = 0; k < c.small!.length; k += PROP_STRIDE) {
          const list = c.small!;
          const x = list[k + 1];
          const z = list[k + 3];
          if (list[k] === P.Lily) {
            lilies++;
            expect(L.water(x, z)).toBeLessThan(-2);
          }
          if (list[k] === P.Gator) {
            gators++;
            expect(L.water(x, z)).toBeLessThan(-4);
          }
        }
      }
    expect(trees).toBeGreaterThan(2000);
    expect(lilies).toBeGreaterThan(100);
    expect(gators).toBeGreaterThan(0);
  });
});

describe('bayou flight', () => {
  it('the bot follows the ribbons down the bayous and over the lakes without touching anything', () => {
    for (const seed of [1337, 42]) {
      const w = new BayouWorld(seed);
      let low = 0;
      let lowest = Infinity;
      const r = flyBot(
        w,
        w.layout.spawn,
        seed,
        120,
        (x, y, z) => y < w.layout.flightGround(x, z) - 0.5,
        undefined,
        (x, y, z) => {
          if (y - Math.max(w.layout.flightGround(x, z), 0) < 12) low++;
          lowest = Math.min(lowest, y);
        },
      );
      expect(r.inside).toBe(0);
      expect(r.got).toBeGreaterThan(150);
      expect(r.glances).toBeLessThanOrEqual(2);
      // Mostly low over the water and the canopy: it is a low level.
      expect(low / (120 * 60)).toBeGreaterThan(0.5);
      expect(lowest).toBeGreaterThan(0);
    }
  });
});

describe('bayou music', () => {
  it('has its own keys, voice and tempo', () => {
    expect(BAYOU_KEYS).toHaveLength(5);
    for (const k of BAYOU_KEYS) expect(MODES[k.mode]).toBeDefined();
    for (const l of LEVEL_LIST)
      if (l.id !== 'bayou')
        expect(l.music.bpm === BAYOU_MUSIC.bpm && l.music.voice === BAYOU_MUSIC.voice).toBe(false);
  });
});
