import { describe, expect, it } from 'vitest';
import { DUNES_KEYS, MODES } from '../src/audio/scales';
import { DUNES_MUSIC } from '../src/audio/styles';
import { Config } from '../src/core/Config';
import { LEVEL_LIST } from '../src/levels';
import { CAMEL_GAP, DuneLayout } from '../src/world/dunes/DuneLayout';
import { DuneScatter, P, PROP_STRIDE, T } from '../src/world/dunes/DuneScatter';
import { DuneWorld } from '../src/world/dunes/DuneWorld';
import { BASKET_DROP, DuneLife, ENVELOPE, type Balloon, type Herd } from '../src/world/dunes/life';
import { flyBot } from './helpers';

const L = new DuneLayout(1337);
const SEEDS = [1337, 42, 7, 2024];

describe('dune layout', () => {
  it('is deterministic per seed', () => {
    const a = new DuneLayout(42);
    const b = new DuneLayout(42);
    expect(a.oasis(2, -1)).toEqual(b.oasis(2, -1));
    expect(a.starDune(1, 3)).toEqual(b.starDune(1, 3));
    expect(a.ruin(-2, 1)).toEqual(b.ruin(-2, 1));
    expect(a.height(123, -456)).toBe(b.height(123, -456));
    expect(a.home).toEqual(b.home);
  });

  it('starts the bird low in its corridor, the home oasis straight ahead down it', () => {
    for (const seed of SEEDS) {
      const l = new DuneLayout(seed);
      const s = l.spawn;
      const { oasis, star, ruin } = l.home;
      expect(Math.abs(Math.atan2(oasis.x - s.x, oasis.z - s.z) - s.yaw)).toBeLessThan(0.05);
      // An open run to the oasis: never more than a low dune between.
      const d = Math.hypot(oasis.x - s.x, oasis.z - s.z);
      for (let k = 0; k < d - oasis.grove; k += 5) {
        const x = s.x + Math.sin(s.yaw) * k;
        const z = s.z + Math.cos(s.yaw) * k;
        expect(l.flightGround(x, z)).toBeLessThan(s.y - 2);
      }
      // The pool holds water; the Mother Dune towers behind on the left; the gate on the right.
      expect(l.height(oasis.x, oasis.z)).toBeLessThan(-1);
      expect(star.top).toBeGreaterThan(Config.dunes.homeStar * 0.9);
      expect(star.x).toBeGreaterThan(oasis.x);
      expect(star.z).toBeGreaterThan(oasis.z);
      expect(ruin.x).toBeLessThan(s.x);
    }
  });

  it('raises great ridges over gravel corridors, low fields and mountains of sand', () => {
    let floor = 0;
    let high = 0;
    let n = 0;
    let top = 0;
    for (let z = -6000; z <= 6000; z += 97)
      for (let x = -6000; x <= 6000; x += 101) {
        n++;
        const y = L.height(x, z);
        if (L.hDune < 2.6) floor++;
        if (L.hDune > 25) high++;
        top = Math.max(top, y);
      }
    expect(floor / n).toBeGreaterThan(0.12);
    expect(floor / n).toBeLessThan(0.75);
    expect(high / n).toBeGreaterThan(0.1);
    expect(top).toBeGreaterThan(90);
    expect(top).toBeLessThan(240);
    // No water out on the sand: only the oases' pools dip below it.
    for (let z = -3000; z <= 3000; z += 41)
      for (let x = -3000; x <= 3000; x += 43)
        if (L.height(x, z) < Config.world.waterLevel + 0.3) expect(L.oasisAt(x, z)).not.toBeNull();
  });

  it('puts oases on open floors, apart, each with a pool', () => {
    for (const seed of SEEDS) {
      const l = new DuneLayout(seed);
      const all = l.oasesNear(0, 0, 6000);
      expect(all.length).toBeGreaterThan(8);
      for (const o of all) {
        expect(l.height(o.x, o.z)).toBeLessThan(-1);
        for (const b of all)
          if (b !== o) expect(Math.hypot(o.x - b.x, o.z - b.z)).toBeGreaterThan(o.grove + b.grove);
      }
    }
  });

  it('walks caravans along the corridors, round the pools, the home one toward the oasis', () => {
    const at = { x: 0, z: 0, yaw: 0 };
    for (const seed of SEEDS) {
      const l = new DuneLayout(seed);
      const home = l.caravan(0, 0)!;
      expect(home.home).toBe(true);
      expect(l.camelAt(home, 0, 0, at)).toBe(true);
      expect(Math.abs(at.yaw)).toBeLessThan(0.5);
      for (const cv of [home, l.caravan(1, 1), l.caravan(-1, 2), l.caravan(2, -1)]) {
        if (!cv) continue;
        for (let t = 0; t < 2400; t += 7) {
          if (!l.camelAt(cv, 3, t, at)) continue;
          expect(l.height(at.x, at.z)).toBeGreaterThan(0.2);
        }
        // The line keeps its spacing.
        if (l.camelAt(cv, 0, 600, at)) {
          const x0 = at.x;
          const z0 = at.z;
          l.camelAt(cv, 1, 600, at);
          expect(Math.hypot(at.x - x0, at.z - z0)).toBeCloseTo(CAMEL_GAP, 0);
        }
      }
    }
  });
});

describe('dune scatter', () => {
  it('stands palms and houses at the oases, columns in the ruins, acacias on the floors', () => {
    const S = new DuneScatter(L);
    const size = Config.world.chunkSize;
    let palms = 0;
    let acacias = 0;
    let houses = 0;
    let columns = 0;
    for (let cz = -4; cz <= 14; cz++)
      for (let cx = -6; cx <= 6; cx++) {
        const c = S.chunk(cx * size, cz * size, size);
        for (let k = 0; k < c.trees.length; k += 7) {
          const x = c.trees[k + 1];
          const z = c.trees[k + 3];
          if (c.trees[k] === T.Palm) {
            palms++;
            expect(L.oasisAt(x, z)).not.toBeNull();
            expect(L.height(x, z)).toBeGreaterThan(0);
          } else acacias++;
        }
        S.props(c, size);
        for (const list of [c.props, c.small!])
          for (let k = 0; k < list.length; k += PROP_STRIDE) {
            const x = list[k + 1];
            const z = list[k + 3];
            if (list[k] === P.House) {
              houses++;
              expect(L.oasisAt(x, z)).not.toBeNull();
            }
            if (list[k] === P.Column || list[k] === P.Stump) columns++;
          }
      }
    expect(palms).toBeGreaterThan(150);
    expect(acacias).toBeGreaterThan(5);
    expect(houses).toBeGreaterThan(10);
    expect(columns).toBeGreaterThan(5);
  });
});

describe('dune life', () => {
  it('hangs balloons well over the sand, two in sight of the opening', () => {
    const life = new DuneLife(L);
    const near: Balloon[] = [];
    life.balloonsNear(0, 0, 5000, near);
    expect(near.length).toBeGreaterThan(10);
    expect(near.filter((b) => b.home)).toHaveLength(2);
    const at = { x: 0, y: 0, z: 0 };
    for (const b of near)
      for (let t = 0; t < 600; t += 37) {
        life.balloonAt(b, t, at);
        expect(at.y - BASKET_DROP - 2).toBeGreaterThan(L.skyline(at.x, at.z, 20) + 15);
      }
  });

  it('runs gazelles round loops on the open floor, never jumping', () => {
    const life = new DuneLife(L);
    const herds: Herd[] = [];
    life.herdsNear(0, 0, 6000, herds);
    expect(herds.length).toBeGreaterThan(5);
    const g = { x: 0, z: 0, yaw: 0, bound: 0, run: 0 };
    for (const hd of herds) {
      let px = NaN;
      let pz = NaN;
      for (let t = 0; t < 120; t += 0.1) {
        life.gazelleAt(hd, 2, t, g);
        expect(L.height(g.x, g.z)).toBeGreaterThan(0.5);
        if (!Number.isNaN(px)) expect(Math.hypot(g.x - px, g.z - pz)).toBeLessThan(2);
        px = g.x;
        pz = g.z;
      }
    }
  });
});

describe('dune flight', () => {
  it('the bot follows the ribbons over the dunes without touching sand', () => {
    for (const seed of [1337, 42]) {
      const w = new DuneWorld(seed);
      // The balloons stand still in a headless flight (the world's clock runs on frames).
      const near: Balloon[] = [];
      const at = { x: 0, y: 0, z: 0 };
      let closest = Infinity;
      const r = flyBot(
        w,
        w.layout.spawn,
        seed,
        120,
        (x, y, z) => y < w.layout.height(x, z),
        undefined,
        (x, y, z) => {
          near.length = 0;
          w.life.balloonsNear(x, z, 40, near);
          for (const b of near) {
            w.life.balloonAt(b, 0, at);
            closest = Math.min(closest, Math.hypot(x - at.x, y - at.y, z - at.z));
          }
        },
      );
      expect(closest).toBeGreaterThan(ENVELOPE);
      expect(r.inside).toBe(0);
      expect(r.got).toBeGreaterThan(150);
      expect(r.glances).toBeLessThanOrEqual(2);
    }
  });
});

describe('dune music', () => {
  it('has its own keys, voice and tempo', () => {
    expect(DUNES_KEYS).toHaveLength(5);
    for (const k of DUNES_KEYS) expect(MODES[k.mode]).toBeDefined();
    for (const l of LEVEL_LIST)
      if (l.id !== 'dunes')
        expect(l.music.bpm === DUNES_MUSIC.bpm && l.music.voice === DUNES_MUSIC.voice).toBe(false);
  });
});
