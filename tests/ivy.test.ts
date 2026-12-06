import { describe, expect, it } from 'vitest';
import { IVY_KEYS, MODES } from '../src/audio/scales';
import { IVY_MUSIC } from '../src/audio/styles';
import { Config } from '../src/core/Config';
import { LEVEL_LIST } from '../src/levels';
import { BK, BLOCK, IvyLayout } from '../src/world/ivy/IvyLayout';
import { IvyScatter, PROP_STRIDE } from '../src/world/ivy/IvyScatter';
import { IvyWorld } from '../src/world/ivy/IvyWorld';
import { flyBot } from './helpers';

const L = new IvyLayout(1337);
const SEEDS = [1337, 42, 7, 2024];

describe('ivy layout', () => {
  it('is deterministic per seed', () => {
    const a = new IvyLayout(42);
    const b = new IvyLayout(42);
    expect(a.block(3, -2)).toEqual(b.block(3, -2));
    expect(a.height(123, -456)).toBe(b.height(123, -456));
    expect(a.crown).toEqual(b.crown);
    expect(a.wheel).toEqual(b.wheel);
  });

  it('starts the bird low over a flooded avenue, the Crown Tower straight down it', () => {
    for (const seed of SEEDS) {
      const l = new IvyLayout(seed);
      const s = l.spawn;
      const C = l.crown;
      expect(Math.abs(Math.atan2(C.x - s.x, C.z - s.z) - s.yaw)).toBeLessThan(0.05);
      // Open water all the way to the pool: nothing solid near the bird's line.
      for (let z = s.z + 20; z < C.z - Config.ivy.pond - 30; z += 5) {
        expect(l.height(s.x, z), `seed ${seed} z ${z}`).toBeLessThan(Config.world.waterLevel);
        expect(l.flightGround(s.x, z)).toBeLessThan(s.y - 4);
        expect(l.solidTop(s.x, s.y, z, 6)).toBe(-Infinity);
      }
      // The tower stands on its island in the pool, tallest of all.
      expect(l.height(C.x, C.z)).toBeGreaterThan(0);
      expect(l.height(C.x, C.z - C.half - 20)).toBeLessThan(0);
      expect(C.treeTop).toBeGreaterThan(C.y1);
      // The wheel stands clear of the ground.
      const W = l.wheel;
      expect(W.y - W.r).toBeGreaterThan(W.ground + 2);
    }
  });

  it('keeps buildings off the streets, inside their blocks', () => {
    let towers = 0;
    let parks = 0;
    for (let j = -6; j <= 6; j++)
      for (let i = -6; i <= 6; i++) {
        const b = L.block(i, j);
        if (b.kind === BLOCK.Park || b.kind === BLOCK.Wild) parks++;
        for (const B of b.buildings) {
          if (B.kind === BK.Tower) towers++;
          expect(B.x0).toBeGreaterThanOrEqual(b.x0);
          expect(B.x1).toBeLessThanOrEqual(b.x1);
          expect(B.z0).toBeGreaterThanOrEqual(b.z0);
          expect(B.z1).toBeLessThanOrEqual(b.z1);
          expect(B.top).toBeGreaterThanOrEqual(B.y1);
          expect(B.y0).toBeLessThanOrEqual(L.height((B.x0 + B.x1) / 2, (B.z0 + B.z1) / 2));
        }
      }
    expect(towers).toBeGreaterThan(10);
    expect(parks).toBeGreaterThan(5);
    // Every crossing is street: no block holds it.
    for (let j = -6; j <= 6; j++)
      for (let i = -6; i <= 6; i++) expect(L.blockAt(i * L.PA, j * L.PS)).toBeNull();
  });

  it('pushes the bird out of a wall sideways and onto a roof upward', () => {
    let done = false;
    for (let j = 0; j < 6 && !done; j++)
      for (let i = 0; i < 6 && !done; i++)
        for (const B of L.block(i, j).buildings) {
          if (B.y1 - B.y0 < 30 || B.x1 - B.x0 < 12 || B.z1 - B.z0 < 12) continue;
          const n = { x: 0, y: 0, z: 0 };
          const wall = { x: B.x0 + 0.5, y: (B.y0 + B.y1) / 2, z: (B.z0 + B.z1) / 2 };
          expect(L.pushPoint(wall, 1.5, n)).toBeGreaterThan(0);
          expect(n).toEqual({ x: -1, y: 0, z: 0 });
          expect(wall.x).toBeLessThanOrEqual(B.x0 - 1.5);
          const roof = { x: (B.x0 + B.x1) / 2, y: B.top - 0.5, z: (B.z0 + B.z1) / 2 };
          expect(L.pushPoint(roof, 1.5, n)).toBeGreaterThan(0);
          expect(n.y).toBe(1);
          expect(roof.y).toBeGreaterThanOrEqual(B.top + 1.5);
          done = true;
          break;
        }
    expect(done).toBe(true);
  });

  it('scatters the same chunk the same way, with nothing in the opening canal', () => {
    const a = new IvyScatter(new IvyLayout(1337)).chunk(-60, 300, 120);
    const b = new IvyScatter(new IvyLayout(1337)).chunk(-60, 300, 120);
    expect(a).toEqual(b);
    const s = new IvyScatter(L);
    const c = s.chunk(-60, 300, 120);
    s.props(c, 120);
    for (const list of [c.built, c.props!])
      for (let k = 0; k < list.length; k += PROP_STRIDE) {
        const x = list[k + 1];
        const y = list[k + 2];
        // Anything on the bird's line stays well under it (lily pads on the water).
        if (Math.abs(x) < 5) expect(y).toBeLessThan(L.spawn.y - 6);
      }
  });
});

describe('ivy flight', () => {
  it('the bot follows the ribbons through the streets, never into a wall', () => {
    // Runs down streets and canals, quarter turns at crossings and swings round towers ask
    // for steering: over two minutes on five seeds the bot gathers ~1.6 wisps/s and glances
    // off a wall about once in two minutes (when it overshoots a turn and loses the ribbon).
    const seeds = [1337, 42, 7, 2024, 99];
    let got = 0;
    let glances = 0;
    for (const seed of seeds) {
      const w = new IvyWorld(seed);
      const r = flyBot(
        w,
        w.layout.spawn,
        seed,
        120,
        (x, y, z) => w.layout.solidTop(x, y, z, 0) !== -Infinity,
      );
      expect(r.inside, `seed ${seed}`).toBe(0);
      got += r.got;
      glances += r.glances;
    }
    expect(got).toBeGreaterThan(160 * seeds.length);
    expect(glances).toBeLessThanOrEqual(2 * seeds.length);
  });
});

describe('ivy music', () => {
  it('has its own keys, voice and tempo', () => {
    expect(IVY_KEYS).toHaveLength(5);
    for (const k of IVY_KEYS) expect(MODES[k.mode]).toBeDefined();
    for (const l of LEVEL_LIST)
      if (l.id !== 'ivy')
        expect(l.music.bpm === IVY_MUSIC.bpm && l.music.voice === IVY_MUSIC.voice).toBe(false);
  });
});
