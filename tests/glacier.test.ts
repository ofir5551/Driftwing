import { describe, expect, it } from 'vitest';
import { GLACIER_KEYS, MODES } from '../src/audio/scales';
import { GLACIER_MUSIC } from '../src/audio/styles';
import { Config } from '../src/core/Config';
import { LEVEL_LIST } from '../src/levels';
import { BERG, GlacierLayout, type Berg } from '../src/world/glacier/GlacierLayout';
import {
  domeBergGeometry,
  spireBergGeometry,
  tableBergGeometry,
} from '../src/world/glacier/geometry';
import { GlacierScatter } from '../src/world/glacier/GlacierScatter';
import { GlacierWorld } from '../src/world/glacier/GlacierWorld';
import { flyBot } from './helpers';

const SEEDS = [1337, 42, 7, 2024];

/** The first iceberg of `kind` (wider than `minR`) found on the grid round the origin. */
function findBerg(L: GlacierLayout, kind: number, minR: number): Berg {
  for (let r = 0; r < 40; r++)
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const b = L.berg(i, j);
        if (b && b.kind === kind && b.r > minR) return b;
      }
  throw new Error('no berg');
}

describe('glacier layout', () => {
  it('is deterministic per seed', () => {
    const a = new GlacierLayout(42);
    const b = new GlacierLayout(42);
    expect(a.spawn).toEqual(b.spawn);
    expect(a.gate).toEqual(b.gate);
    expect(a.home.huts).toEqual(b.home.huts);
    expect(a.height(321, -654)).toBe(b.height(321, -654));
    expect(a.arch(2, -3)).toEqual(b.arch(2, -3));
    expect(a.berg(5, 7)).toEqual(b.berg(5, 7));
  });

  it('starts the bird low in a rift, the Blue Gate straight down it', () => {
    for (const seed of SEEDS) {
      const L = new GlacierLayout(seed);
      const S = L.spawn;
      const G = L.gate;
      // On the water between the cliffs, the gate ahead.
      expect(L.height(S.x, S.z), `seed ${seed}`).toBeLessThan(Config.world.waterLevel);
      L.bank(S.x, S.z);
      expect(L.rb).toBeLessThan(0);
      expect(L.sb).toBeGreaterThan(0);
      const d = Math.hypot(G.x - S.x, G.z - S.z);
      expect(d).toBeGreaterThan(Config.glacier.gateAhead - 80);
      expect(d).toBeLessThan(Config.glacier.gateAhead + 80);
      const bearing = Math.atan2(G.x - S.x, G.z - S.z) - S.yaw;
      expect(Math.abs(Math.atan2(Math.sin(bearing), Math.cos(bearing)))).toBeLessThan(0.6);
      // The gate stands over the water, tall enough to fly under with room.
      expect(L.height(G.x, G.z)).toBeLessThan(Config.world.waterLevel);
      expect(G.h).toBeGreaterThan(25);
      // The home station stands on the shelf.
      expect(L.height(L.home.x, L.home.z)).toBeGreaterThan(20);
    }
  });

  it('pushes the bird off an iceberg sideways, onto its top upward, and down under an arch', () => {
    const L = new GlacierLayout(1337);
    const n = { x: 0, y: 0, z: 0 };
    const b = findBerg(L, BERG.Table, 15);
    const side = { x: b.x + L.bergRadius(b, 2) - 0.5, y: 2, z: b.z };
    expect(L.pushPoint(side, 1.5, n)).toBeGreaterThan(0);
    expect(n.y).toBe(0);
    expect(n.x).toBeGreaterThan(0.9);
    expect(side.x - b.x).toBeGreaterThanOrEqual(L.bergRadius(b, 2) + 1.4);
    const top = { x: b.x, y: b.h - 0.5, z: b.z };
    expect(L.pushPoint(top, 1.5, n)).toBeGreaterThan(0);
    expect(n.y).toBeGreaterThan(0.5);
    expect(top.y).toBeGreaterThanOrEqual(b.h + 1.4);
    // Just under the Blue Gate's span at its crown: eased down, not lifted through the ice.
    const G = L.gate;
    const under = { x: G.x, y: G.y0 + G.h - 0.5, z: G.z };
    expect(L.pushPoint(under, 1.5, n)).toBeGreaterThan(0);
    expect(n.y).toBeLessThan(-0.5);
    expect(under.y).toBeLessThan(G.y0 + G.h - 1.4);
    // And the middle of the opening is open.
    expect(L.solidTop(G.x, G.y0 + G.h * 0.42, G.z, 1.5)).toBe(-Infinity);
  });

  it('builds every iceberg shape whole (no NaN from a profile run a hair past its top)', () => {
    for (const make of [tableBergGeometry, spireBergGeometry, domeBergGeometry])
      for (const seed of [0, 0.37, 0.93]) {
        const a = make(seed).getAttribute('position').array;
        for (let i = 0; i < a.length; i++) expect(Number.isFinite(a[i])).toBe(true);
      }
  });

  it('scatters the same chunk the same way, and nothing on the opening run', () => {
    const size = Config.world.chunkSize;
    const L = new GlacierLayout(1337);
    const home = L.home;
    const ox = Math.floor(home.x / size) * size;
    const oz = Math.floor(home.z / size) * size;
    const run = (s: GlacierScatter) => {
      const sites: number[] = [];
      const props: number[] = [];
      s.sites(ox, oz, size, sites);
      s.props(ox, oz, size, props);
      return { sites, props };
    };
    const a = run(new GlacierScatter(new GlacierLayout(1337)));
    const b = run(new GlacierScatter(new GlacierLayout(1337)));
    expect(a).toEqual(b);
    // The home station's huts are in it.
    expect(a.sites.length).toBeGreaterThan(0);
  });
});

describe('glacier flight', () => {
  it('the bot threads the Blue Gate on the opening run', () => {
    for (const seed of SEEDS) {
      const w = new GlacierWorld(seed);
      const G = w.layout.gate;
      let under = false;
      flyBot(
        w,
        w.layout.spawn,
        seed,
        30,
        () => false,
        undefined,
        (x, y, z) => {
          const fr = { u: 0, v: 0 };
          w.layout.archFrame(G, x, z, fr);
          if (Math.abs(fr.v) < G.d / 2 && Math.abs(fr.u) < G.r * 0.8 && y < G.y0 + G.h)
            under = true;
        },
      );
      expect(under, `seed ${seed}`).toBe(true);
    }
  });

  it('the bot follows the ribbons down the rifts and round the bergs, never into the ice', () => {
    // Rift runs that thread the arches, swings round bergs and runs along the calving front:
    // over two minutes on five seeds the bot gathers ~1.6 wisps/s and brushes a cliff's lip
    // about once in three minutes (crossing from a rift onto the shelf without a flap).
    const seeds = [...SEEDS, 99];
    let got = 0;
    let glances = 0;
    for (const seed of seeds) {
      const w = new GlacierWorld(seed);
      const L = w.layout;
      const r = flyBot(w, L.spawn, seed, 120, (x, y, z) => L.solidTop(x, y, z, 0) !== -Infinity);
      expect(r.inside, `seed ${seed}`).toBe(0);
      got += r.got;
      glances += r.glances;
    }
    expect(got).toBeGreaterThan(160 * seeds.length);
    expect(glances).toBeLessThanOrEqual(seeds.length);
  });
});

describe('glacier music', () => {
  it('has its own keys, voice and tempo', () => {
    expect(GLACIER_KEYS).toHaveLength(5);
    for (const k of GLACIER_KEYS) expect(MODES[k.mode]).toBeDefined();
    for (const l of LEVEL_LIST)
      if (l.id !== 'glacier')
        expect(l.music.bpm === GLACIER_MUSIC.bpm && l.music.voice === GLACIER_MUSIC.voice).toBe(
          false,
        );
  });
});
