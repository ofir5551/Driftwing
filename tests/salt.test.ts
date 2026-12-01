import { describe, expect, it } from 'vitest';
import { MODES, SALT_KEYS } from '../src/audio/scales';
import { SALT_MUSIC } from '../src/audio/styles';
import { Config } from '../src/core/Config';
import { LEVEL_LIST } from '../src/levels';
import { SaltLayout, type Island } from '../src/world/salt/SaltLayout';
import { P, PROP_STRIDE, SaltScatter } from '../src/world/salt/SaltScatter';
import { SaltWorld } from '../src/world/salt/SaltWorld';
import { flyBot } from './helpers';

const L = new SaltLayout(1337);
const SEEDS = [1337, 42, 7, 2024];

/** Every island centred in a square round the origin. */
function islandsAround(layout: SaltLayout, half: number): Island[] {
  const C = Config.salt.islandCell;
  const out: Island[] = [];
  for (let j = Math.floor(-half / C); j <= Math.ceil(half / C); j++)
    for (let i = Math.floor(-half / C); i <= Math.ceil(half / C); i++) {
      const I = layout.island(i, j);
      if (I) out.push(I);
    }
  return out;
}

describe('salt layout', () => {
  it('is deterministic per seed', () => {
    const a = new SaltLayout(42);
    const b = new SaltLayout(42);
    expect(a.island(2, -1)).toEqual(b.island(2, -1));
    expect(a.lagoon(1, 3)).toEqual(b.lagoon(1, 3));
    expect(a.height(123, -456)).toBe(b.height(123, -456));
    expect(a.train).toEqual(b.train);
  });

  it('starts the bird over the mirror, the home island straight ahead across open water', () => {
    for (const seed of SEEDS) {
      const l = new SaltLayout(seed);
      const s = l.spawn;
      const home = l.island(0, 0)!;
      expect(home.home).toBe(true);
      expect(Math.abs(Math.atan2(home.tx - s.x, home.tz - s.z) - s.yaw)).toBeLessThan(0.2);
      expect(home.top).toBeGreaterThan(40);
      // Flooded all the way to the island's ring of salt: the first view is all mirror.
      const shore = home.z - l.reach(home);
      for (let d = 0; d < shore; d += 4) expect(l.height(s.x, s.z + d)).toBeLessThan(0);
      expect(l.flightGround(s.x, s.z)).toBeLessThan(s.y - 6);
    }
  });

  it('keeps the islands apart, each rising from a ring of dry salt', () => {
    for (const seed of SEEDS) {
      const l = new SaltLayout(seed);
      const isles = islandsAround(l, 5000);
      expect(isles.length).toBeGreaterThan(25);
      for (const a of isles) {
        expect(a.top).toBeGreaterThan(12);
        expect(l.height(a.tx, a.tz)).toBeCloseTo(a.top, 5);
        for (const b of isles)
          if (a !== b)
            expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(l.reach(a) + l.reach(b) * 0.6);
        // The ring: dry salt just past the shore all the way round.
        for (let k = 0; k < 12; k++) {
          const th = (k / 12) * Math.PI * 2;
          const r = l.shoreR(a, th) * (1 + Config.salt.apron * 0.4);
          expect(l.height(a.x + Math.sin(th) * r, a.z + Math.cos(th) * r)).toBeGreaterThan(0);
        }
      }
    }
  });

  it('floods most of the flats and leaves patches of dry crust', () => {
    let wet = 0;
    let n = 0;
    for (let z = -6000; z <= 6000; z += 97)
      for (let x = -6000; x <= 6000; x += 101) {
        if (L.islandAt(x, z) || L.lagoonAt(x, z)) continue;
        n++;
        if (L.height(x, z) < 0) wet++;
      }
    expect(wet / n).toBeGreaterThan(0.5);
    expect(wet / n).toBeLessThan(0.85);
  });

  it("never lays ground flat at the water's height (the two would flicker against each other)", () => {
    const w = Config.world.waterLevel;
    const level = (l: SaltLayout, x: number, z: number) => Math.abs(l.height(x, z) - w) < 0.01;
    for (const seed of SEEDS) {
      const l = new SaltLayout(seed);
      let flat = 0;
      let n = 0;
      for (let z = -3000; z <= 3000; z += 7)
        for (let x = -3000; x <= 3000; x += 13) {
          n++;
          // Level with the water and flat there: a patch, not the waterline crossing a slope.
          if (level(l, x, z) && level(l, x + 2, z) && level(l, x, z + 2)) flat++;
        }
      expect(flat / n).toBeLessThan(0.0003);
    }
  });

  it('cuts red lagoons into the salt, clear of the islands and the opening run', () => {
    const home = L.lagoon(0, 0)!;
    expect(home.home).toBe(true);
    // Ahead and on the left of the spawn (the bird's left is +x facing +z).
    expect(home.x).toBeGreaterThan(200);
    let lagoons = 0;
    for (let j = -4; j <= 4; j++)
      for (let i = -4; i <= 4; i++) {
        const g = L.lagoon(i, j);
        if (!g) continue;
        lagoons++;
        expect(L.height(g.x, g.z)).toBeLessThan(-Config.salt.film - 0.8);
        expect(L.homeRun(g.x, g.z)).toBeGreaterThan(Math.max(g.rx, g.rz));
        const near: Island[] = [];
        L.islandsNear(g.x, g.z, Math.max(g.rx, g.rz) * 1.2, near);
        expect(near).toEqual([]);
      }
    expect(lagoons).toBeGreaterThan(20);
  });

  it("parks the old train on dry crust and the lodge on the home island's salt", () => {
    for (const seed of SEEDS) {
      const l = new SaltLayout(seed);
      const T = l.train;
      expect(l.height(T.x, T.z)).toBeGreaterThan(0);
      expect(l.islandAt(T.x, T.z)).toBeNull();
      expect(l.lagoonAt(T.x, T.z)).toBeNull();
      expect(Math.hypot(T.x, T.z)).toBeGreaterThan(500);
      const Lo = l.lodge;
      expect(l.islandAt(Lo.x, Lo.z)?.home).toBe(true);
      expect(l.iS).toBeGreaterThan(1);
      expect(l.height(Lo.x, Lo.z)).toBeGreaterThan(0);
      expect(l.flightGround(Lo.x, Lo.z)).toBeCloseTo(Lo.top, 5);
    }
  });
});

describe('salt scatter', () => {
  it('stands cacti on the islands only, heaps in the works and flamingos in the lagoons', () => {
    const S = new SaltScatter(L);
    const size = Config.world.chunkSize;
    let cacti = 0;
    let heaps = 0;
    let birds = 0;
    for (let cz = -6; cz <= 6; cz++)
      for (let cx = -6; cx <= 6; cx++) {
        const c = S.chunk(cx * size, cz * size, size);
        for (let k = 0; k < c.trees.length; k += 7) {
          cacti++;
          expect(L.islandAt(c.trees[k + 1], c.trees[k + 3])).not.toBeNull();
          expect(L.iS).toBeLessThan(1);
        }
        S.props(c, size);
        for (const list of [c.props, c.small!])
          for (let k = 0; k < list.length; k += PROP_STRIDE) {
            const x = list[k + 1];
            const z = list[k + 3];
            if (list[k] === P.Mound) {
              heaps++;
              expect(L.worksAt(x, z, 1)).not.toBeNull();
            }
            if (list[k] === P.Flamingo || list[k] === P.Feeding) {
              birds++;
              expect(L.lagoonAt(x, z)).not.toBeNull();
              expect(L.lS).toBeLessThan(1);
            }
          }
      }
    expect(cacti).toBeGreaterThan(300);
    expect(heaps).toBeGreaterThan(100);
    expect(birds).toBeGreaterThan(40);
  });
});

describe('salt flight', () => {
  it('the bot follows the ribbons over the mirror without touching land', () => {
    for (const seed of [1337, 42]) {
      const w = new SaltWorld(seed);
      let low = 0;
      let longest = 0;
      const r = flyBot(
        w,
        w.layout.spawn,
        seed,
        120,
        (x, y, z) => y < w.layout.height(x, z),
        undefined,
        (x, y, z) => {
          // Never long as low as the night's skim (a hidden find) while following the ribbons.
          low = y < 2.5 && w.layout.height(x, z) < 0 ? low + 1 : 0;
          longest = Math.max(longest, low);
        },
      );
      expect(r.inside).toBe(0);
      expect(r.got).toBeGreaterThan(150);
      expect(r.glances).toBeLessThanOrEqual(2);
      expect(longest).toBeLessThan(60);
    }
  });
});

describe('salt music', () => {
  it('has its own keys, voice and tempo', () => {
    expect(SALT_KEYS).toHaveLength(5);
    for (const k of SALT_KEYS) expect(MODES[k.mode]).toBeDefined();
    for (const l of LEVEL_LIST)
      if (l.id !== 'salt')
        expect(l.music.bpm === SALT_MUSIC.bpm && l.music.voice === SALT_MUSIC.voice).toBe(false);
  });
});
