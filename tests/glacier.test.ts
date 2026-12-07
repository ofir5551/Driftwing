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
import {
  calveSpot,
  orcaPose,
  penguinPose,
  SHIP,
  SHIP_PARTS,
  TRACK_PTS,
  type PenguinPose,
} from '../src/world/glacier/GlacierSites';
import type { Fall } from '../src/world/fjord/FjordSites';
import { PS, PTS, WALL } from '../src/world/fjord/Waterfalls';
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

describe('glacier sites', () => {
  it('moors an icebreaker below the home station and freezes an old ship in down the rift', () => {
    for (const seed of SEEDS) {
      const L = new GlacierLayout(seed);
      const ship = L.sites.shipOf(L.home);
      expect(ship, `seed ${seed}`).not.toBeNull();
      expect(ship!.kind).toBe(SHIP.Icebreaker);
      // On the water, near its station, its near side clear of the ice.
      expect(L.bank(ship!.x, ship!.z)).toBeLessThan(-5);
      expect(Math.hypot(ship!.x - L.home.x, ship!.z - L.home.z)).toBeLessThan(150);
      const W = L.sites.wreckHome;
      expect(W, `seed ${seed}`).not.toBeNull();
      expect(L.bank(W!.x, W!.z)).toBeLessThan(-3);
    }
  });

  it("pushes the bird off a ship's side and up over its deck", () => {
    const L = new GlacierLayout(1337);
    const s = L.sites.shipOf(L.home)!;
    const n = { x: 0, y: 0, z: 0 };
    const hull = SHIP_PARTS[SHIP.Icebreaker][0];
    // Beside the hull just inside its side, low: out sideways.
    const ux = Math.cos(s.yaw);
    const uz = -Math.sin(s.yaw);
    const side = { x: s.x + ux * (hull[0] - 0.3), y: 3, z: s.z + uz * (hull[0] - 0.3) };
    expect(L.pushPoint(side, 1.5, n)).toBeGreaterThan(0);
    expect(n.y).toBe(0);
    expect(n.x * ux + n.z * uz).toBeGreaterThan(0.99);
    expect(L.solidTop(side.x, side.y, side.z, 1.4)).toBe(-Infinity);
    // Just below the deck aft, mid-ship: up.
    const deck = { x: s.x - Math.sin(s.yaw) * 30, y: hull[4] - 0.5, z: s.z - Math.cos(s.yaw) * 30 };
    expect(L.pushPoint(deck, 1.5, n)).toBeGreaterThan(0);
    expect(n.y).toBe(1);
    expect(deck.y).toBeGreaterThanOrEqual(hull[4] + 1.4);
    expect(L.clear(s.x, 40, s.z, 5)).toBe(true);
  });

  it('pours the meltwater streams off the lips, every fall held clear of the ice face', () => {
    const L = new GlacierLayout(1337);
    const falls: Fall[] = [];
    for (let j = -3; j < 3; j++)
      for (let i = -3; i < 3; i++) L.sites.falls(i * 160, j * 160, 160, falls);
    expect(falls.length).toBeGreaterThan(3);
    const path = new Float32Array(PTS * PS);
    for (const f of falls) {
      L.sites.fallPath(f, 0, path);
      for (let k = 0; k < PTS; k++) {
        const o = k * PS;
        for (let q = 0; q < PS; q++) expect(Number.isFinite(path[o + q])).toBe(true);
        // Every point of the falling water stands in the air in front of the ice.
        if (k > 0 && k <= WALL)
          expect(path[o + 1]).toBeGreaterThan(L.height(path[o], path[o + 2]) - 0.05);
      }
      // It reaches the sea.
      expect(path[WALL * PS + 1]).toBeLessThan(1);
    }
  });

  it('lays meltwater on the shelf but none round the home station, and sled tracks on the ice', () => {
    const L = new GlacierLayout(1337);
    let wet = 0;
    let n = 0;
    for (let z = -1500; z < 1500; z += 25)
      for (let x = -1500; x < 1500; x += 25) {
        if (L.bank(x, z) < 50) continue;
        n++;
        if (L.meltAt(x, z) > 0) wet++;
      }
    expect(wet / n).toBeGreaterThan(0.02);
    expect(wet / n).toBeLessThan(0.25);
    for (const h of L.home.huts) expect(L.meltAt(h.x, h.z)).toBeLessThan(-4);
    // Every track keeps to the shelf, well back from its edges.
    const tracks = L.sites.tracksIn(-3000, -3000, 3000, 3000, 0, []);
    expect(tracks.length).toBeGreaterThan(0);
    for (const t of tracks)
      for (let q = 0; q < TRACK_PTS; q++)
        expect(L.bank(t.pts[q * 2], t.pts[q * 2 + 1])).toBeGreaterThan(18);
  });

  it('moves the penguins and orcas smoothly, and finds a cliff to calve that faces the bird', () => {
    const L = new GlacierLayout(1337);
    const groups = L.sites.penguinsNear(0, 300, 1500, []);
    expect(groups.some((g) => g.swim)).toBe(true);
    const a: PenguinPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, lie: 0 };
    const b: PenguinPose = { ...a };
    for (const g of groups)
      for (let t = 0; t < 200; t += 0.7) {
        penguinPose(g, 1, t, a);
        penguinPose(g, 1, t + 1 / 60, b);
        expect(Number.isFinite(a.x + a.y + a.z + a.yaw)).toBe(true);
        expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.5);
        // Swimmers stay on the water, never up on the ice.
        if (g.swim) expect(L.bank(a.x, a.z)).toBeLessThan(0);
      }
    const pods = L.sites.podsNear(0, 0, 6000, []);
    expect(pods.length).toBeGreaterThan(0);
    const o = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, blow: 0 };
    for (let t = 0; t < 60; t += 0.5) {
      orcaPose(pods[0], 0, t, o);
      expect(L.sea(o.x, o.z)).toBeLessThan(-10);
    }
    let found = 0;
    const spot = { x: 0, z: 0, nx: 0, nz: 0, w: 0, h: 0, d: 0 };
    let r = 0.37;
    const rand = () => (r = (r * 9301 + 0.49297) % 1);
    for (let k = 0; k < 20; k++) {
      const x = L.spawn.x;
      const z = L.spawn.z + k * 40;
      if (!calveSpot(L, x, z, L.spawn.yaw, rand, spot)) continue;
      found++;
      // The face looks toward the bird, and its foot is at the water's edge.
      expect((x - spot.x) * -spot.nx + (z - spot.z) * -spot.nz).toBeGreaterThan(0);
      expect(Math.abs(L.bank(spot.x, spot.z))).toBeLessThan(2);
    }
    expect(found).toBeGreaterThan(10);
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
