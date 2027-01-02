import { describe, expect, it } from 'vitest';
import { Config } from '../src/core/Config';
import { Journey, parseJourney } from '../src/core/Journey';
import { LEVEL_LIST } from '../src/levels';
import {
  DiscoveryTracker,
  LEVEL_FINDS,
  isFindId,
  type DiscoveryDef,
} from '../src/world/Discoveries';
import { AtollLayout } from '../src/world/atoll/AtollLayout';
import { atollFinds } from '../src/world/atoll/finds';
import { CanyonLayout } from '../src/world/canyon/CanyonLayout';
import { canyonFinds } from '../src/world/canyon/finds';
import { CityLayout } from '../src/world/city/CityLayout';
import { cityFinds } from '../src/world/city/finds';
import { FjordLayout } from '../src/world/fjord/FjordLayout';
import { fjordFinds } from '../src/world/fjord/finds';
import { highlandsFinds } from '../src/world/highlands/finds';
import { JerusalemLayout } from '../src/world/jerusalem/JerusalemLayout';
import { jerusalemFinds } from '../src/world/jerusalem/finds';
import { KarstLayout, type Pillar } from '../src/world/karst/KarstLayout';
import { karstFinds } from '../src/world/karst/finds';
import { PeaksLayout } from '../src/world/peaks/PeaksLayout';
import { peaksFinds } from '../src/world/peaks/finds';
import { RingmoonLayout } from '../src/world/ringmoon/RingmoonLayout';
import { ringmoonFinds } from '../src/world/ringmoon/finds';
import { MapleLayout } from '../src/world/maple/MapleLayout';
import { SaltLayout } from '../src/world/salt/SaltLayout';
import { saltFinds } from '../src/world/salt/finds';
import { CoastLayout } from '../src/world/coast/CoastLayout';
import { coastFinds } from '../src/world/coast/finds';
import { DuneLayout } from '../src/world/dunes/DuneLayout';
import { campfire } from '../src/world/dunes/DuneScatter';
import { dunesFinds } from '../src/world/dunes/finds';
import { BayouLayout } from '../src/world/bayou/BayouLayout';
import { bayouFinds } from '../src/world/bayou/finds';
import { glacierFinds } from '../src/world/glacier/finds';
import { GlacierLayout } from '../src/world/glacier/GlacierLayout';
import { ivyFinds } from '../src/world/ivy/finds';
import { IvyLayout } from '../src/world/ivy/IvyLayout';
import { mapleFinds } from '../src/world/maple/finds';
import { EdenLayout, VENUE } from '../src/world/eden/EdenLayout';
import { OrbitLayout } from '../src/world/orbit/OrbitLayout';
import { orbitFinds } from '../src/world/orbit/finds';
import { DeepLayout } from '../src/world/deep/DeepLayout';
import { deepFinds } from '../src/world/deep/finds';
import { greatCranePose } from '../src/world/paper/cranes';
import { paperFinds } from '../src/world/paper/finds';
import { PaperLayout } from '../src/world/paper/PaperLayout';
import { quiltFinds } from '../src/world/quilt/finds';
import { CAT, QuiltLayout } from '../src/world/quilt/QuiltLayout';
import { hollowFinds } from '../src/world/hollow/finds';
import { HollowLayout } from '../src/world/hollow/HollowLayout';
import { gatesFinds } from '../src/world/gates/finds';
import { GatesLayout } from '../src/world/gates/GatesLayout';
import { edenFinds } from '../src/world/eden/finds';
import { createHeightField } from '../src/world/Terrain';
import { flyBot } from './helpers';

const SEED = Config.world.seed;
const STEP = Config.discoveries.every;

/** A tracker for one level's defs; `look` takes one look (a full interval) at a point. */
function tracker(defs: readonly DiscoveryDef[]) {
  const t = new DiscoveryTracker();
  t.setLevel(defs);
  const look = (x: number, y: number, z: number, stars = 0) => t.step(STEP, x, y, z, stars);
  return { t, look };
}

/** Flies a circle of radius r at height y round (cx, cz), in 36 looks; returns the finds made. */
function circle(
  look: (x: number, y: number, z: number) => DiscoveryDef | null,
  cx: number,
  cz: number,
  r: number,
  y: number,
  turns = 1.1,
): string[] {
  const out: string[] = [];
  const n = Math.ceil(36 * turns);
  for (let k = 0; k <= n; k++) {
    const a = (k / 36) * Math.PI * 2;
    const f = look(cx + Math.sin(a) * r, y, cz + Math.cos(a) * r);
    if (f) out.push(f.id);
  }
  return out;
}

const at = (id: string, test: DiscoveryDef['at']): DiscoveryDef => ({ id, name: id, at: test });

describe('DiscoveryTracker', () => {
  it('only looks every interval, and finds each place once', () => {
    const { t } = tracker([at('a', () => true)]);
    expect(t.step(STEP / 2, 0, 0, 0, 0)).toBeNull();
    expect(t.step(STEP / 2, 0, 0, 0, 0)?.id).toBe('a');
    expect(t.step(STEP, 0, 0, 0, 0)).toBeNull();
  });

  it('needs the dwell held unbroken', () => {
    const { look } = tracker([{ ...at('a', (x) => x > 0), dwell: 0.35 }]);
    expect([look(1, 0, 0), look(1, 0, 0), look(-1, 0, 0), look(1, 0, 0), look(1, 0, 0)]).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(look(1, 0, 0)).toBeNull();
    expect(look(1, 0, 0)?.id).toBe('a');
  });

  it('keeps night finds for the night', () => {
    const { look } = tracker([{ ...at('a', () => true), night: true }]);
    expect(look(0, 0, 0, 0.2)).toBeNull();
    expect(look(0, 0, 0, Config.discoveries.night)?.id).toBe('a');
  });

  it('skips what the journey already holds', () => {
    const { t, look } = tracker([at('a', () => true)]);
    t.known = (id) => id === 'a';
    expect(look(0, 0, 0)).toBeNull();
  });

  it('counts a full turn round the pivot, either way, and not a turn undone', () => {
    const orbit: DiscoveryDef = {
      id: 'o',
      name: 'o',
      around: (x, _y, z, p) => {
        p.x = 0;
        p.z = 0;
        return Math.hypot(x, z) < 50;
      },
    };
    expect(circle(tracker([orbit]).look, 0, 0, 30, 0, 0.9)).toEqual([]);
    expect(circle(tracker([orbit]).look, 0, 0, 30, 0)).toEqual(['o']);
    expect(circle(tracker([orbit]).look, 0, 0, -30, 0)).toEqual(['o']); // the other way round
    // Half a turn out and half back again.
    const { look } = tracker([orbit]);
    for (let k = 0; k <= 18; k++)
      look(Math.sin((k / 36) * 6.28) * 30, 0, Math.cos((k / 36) * 6.28) * 30);
    const back: (DiscoveryDef | null)[] = [];
    for (let k = 18; k >= -18; k--)
      back.push(look(Math.sin((k / 36) * 6.28) * 30, 0, Math.cos((k / 36) * 6.28) * 30));
    expect(back.every((f) => f === null)).toBe(true);
    // Leaving the band starts the turn again.
    const t2 = tracker([orbit]);
    for (let k = 0; k <= 30; k++)
      t2.look(Math.sin((k / 36) * 6.28) * 30, 0, Math.cos((k / 36) * 6.28) * 30);
    t2.look(500, 0, 0);
    expect(circle(t2.look, 0, 0, 30, 0, 0.5)).toEqual([]);
  });
});

describe('Discoveries', () => {
  it('gives every level three finds with unique ids', () => {
    const ids = LEVEL_LIST.flatMap((l) => LEVEL_FINDS[l.id].map((f) => f.id));
    expect(ids.length).toBe(LEVEL_LIST.length * 3);
    expect(new Set(ids).size).toBe(ids.length);
    for (const l of LEVEL_LIST)
      expect(LEVEL_FINDS[l.id].every((f) => f.id.startsWith(`${l.id}.`))).toBe(true);
  });

  it('are saved in the journey, once each, and unknown ids are dropped', () => {
    const j = new Journey();
    expect(j.discover('fjord.berg')).toBe(true);
    expect(j.discover('fjord.berg')).toBe(false);
    expect(j.discover('nowhere.at-all')).toBe(false);
    expect(j.flightFinds).toEqual(['fjord.berg']);
    expect(j.foundIn('fjord')).toBe(1);
    const back = new Journey(
      parseJourney({ ...JSON.parse(JSON.stringify(j.toData())), found: ['fjord.berg', 'x.y', 3] }),
    );
    expect(back.hasFound('fjord.berg')).toBe(true);
    expect(back.toData().found).toEqual(['fjord.berg']);
    expect(back.flightFinds).toEqual([]);
    expect(parseJourney({ light: 3 }).found).toEqual([]);
    expect(isFindId('city.shore')).toBe(true);
  });

  // Following the wisps must never stumble on a find: they are for the curious.
  it.each(LEVEL_LIST.flatMap((l) => [[l.id, 'day', l] as const, [l.id, 'night', l] as const]))(
    'are not on the ribbons the bot follows in %s (%s)',
    async (_id, when, level) => {
      Config.flight.maxAltitude = level.maxAltitude;
      const { world, spawn } = (await level.load())(SEED);
      const { look } = tracker(world.discoveries);
      const stars = when === 'night' ? 1 : 0;
      const made: string[] = [];
      flyBot(
        world,
        spawn,
        SEED,
        60,
        () => false,
        undefined,
        (x, y, z) => {
          const f = look(x, y, z, stars);
          if (f) made.push(f.id);
        },
      );
      expect(made).toEqual([]);
    },
    60_000,
  );
});

/** Whether a single look at (x, y, z) makes the find `key` among `defs`. */
function makes(
  defs: readonly DiscoveryDef[],
  key: string,
  x: number,
  y: number,
  z: number,
  stars = 0,
): boolean {
  const { look } = tracker(defs.filter((d) => d.id.endsWith(`.${key}`)));
  return look(x, y, z, stars) !== null;
}

describe('Each level’s finds can be made', () => {
  it('Highlands: above the clouds; atop and beneath an isle', () => {
    const isle = { x: 100, y: 200, z: 0, r: 40, depth: 60, mesh: null };
    const defs = highlandsFinds(() => [isle]);
    expect(makes(defs, 'clouds', 0, 300, 0)).toBe(true);
    expect(makes(defs, 'clouds', 0, 200, 0)).toBe(false);
    expect(makes(defs, 'isle', 110, 205, 0)).toBe(true);
    expect(makes(defs, 'under', 100, 120, 0)).toBe(true);
    expect(makes(defs, 'under', 100, 300, 0)).toBe(false);
  });

  it('Neon Bay: across the bay', () => {
    const L = new CityLayout(SEED);
    expect(makes(cityFinds(L), 'shore', 0, 20, L.shoreFar(0) + 60)).toBe(true);
    expect(makes(cityFinds(L), 'shore', L.spawn.x, L.spawn.y, L.spawn.z)).toBe(false);
  });

  it('Jade River: on a pavilion summit and round a tall pillar', () => {
    const L = new KarstLayout(SEED);
    const defs = karstFinds(L);
    let pav: Pillar | null = null;
    let tall: Pillar | null = null;
    for (let j = -12; j <= 12 && !(pav && tall); j++)
      for (let i = -12; i <= 12; i++)
        for (const p of L.cell(i, j)) {
          if (p.pavilion && !pav) pav = p;
          if (p.h >= 80 && !tall) tall = p;
        }
    expect(pav).not.toBeNull();
    expect(tall).not.toBeNull();
    expect(makes(defs, 'pavilion', pav!.x + pav!.lx, pav!.top + 5, pav!.z + pav!.lz)).toBe(true);
    const p = tall!;
    const { look } = tracker(defs.filter((d) => d.id === 'karst.pillar'));
    expect(
      circle(look, p.x + p.lx * 0.5, p.z + p.lz * 0.5, p.reach + 15, p.y0 + p.h * 0.5),
    ).toEqual(['karst.pillar']);
  });

  it('Aurora Fjords: round the lighthouse, and the ceiling only at night', () => {
    const L = new FjordLayout(SEED);
    const defs = fjordFinds(L);
    const h = L.lighthouse;
    const { look } = tracker(defs);
    expect(circle(look, h.x, h.z, 40, h.y0 + 20)).toEqual(['fjord.lighthouse']);
    const y = Config.flight.maxAltitude - 10;
    expect(makes(defs, 'aurora', 0, y, 0, 0)).toBe(false);
    expect(makes(defs, 'aurora', 0, y, 0, 1)).toBe(true);
  });

  it('City of Gold: over the dome, not beside it', () => {
    const L = new JerusalemLayout(SEED);
    const d = L.dome;
    expect(makes(jerusalemFinds(L), 'dome', d.x, d.top + 6, d.z)).toBe(true);
    expect(makes(jerusalemFinds(L), 'dome', d.x + 60, d.top + 6, d.z)).toBe(false);
  });

  it('Red Canyons: over the Great Arch', () => {
    const L = new CanyonLayout(SEED);
    const G = L.great;
    const top = L.archTop(G, G.x, G.z);
    expect(Number.isFinite(top)).toBe(true);
    expect(makes(canyonFinds(L), 'great', G.x, top + 5, G.z)).toBe(true);
    expect(makes(canyonFinds(L), 'great', G.x, G.y0 + G.h * 0.4, G.z)).toBe(false); // threading it
  });

  it('Sea of Clouds: at the monastery', () => {
    const L = new PeaksLayout(SEED);
    const m = L.gate[0];
    expect(makes(peaksFinds(L), 'monastery', m.x + m.lx, m.top + 5, m.z + m.lz)).toBe(true);
    expect(makes(peaksFinds(L), 'stars', 0, Config.flight.maxAltitude - 10, 0, 1)).toBe(true);
  });

  it("Coral Atolls: at the fang's summit, and round it by moonlight", () => {
    const L = new AtollLayout(SEED);
    const I = L.atoll(0, 0)!.island!;
    const defs = atollFinds(L);
    expect(makes(defs, 'fang', I.tx, I.th + 5, I.tz)).toBe(true);
    const moon = defs.filter((d) => d.id === 'atoll.moonlit');
    const day = tracker(moon);
    expect(circle((x, y, z) => day.look(x, y, z, 0), I.tx, I.tz, I.tr + 60, I.th / 2)).toEqual([]);
    const night = tracker(moon);
    expect(circle((x, y, z) => night.look(x, y, z, 1), I.tx, I.tz, I.tr + 60, I.th / 2)).toEqual([
      'atoll.moonlit',
    ]);
  });

  it('Jade River: the paddies, at night', () => {
    const L = new KarstLayout(SEED);
    let spot: [number, number] | null = null;
    for (let r = 100; r < 4000 && !spot; r += 25)
      for (let a = 0; a < 6.28 && !spot; a += 0.1) {
        const x = Math.sin(a) * r;
        const z = Math.cos(a) * r;
        if (L.river(x, z) > 60 && L.paddy(x, z) > 0.7) spot = [x, z];
      }
    expect(spot).not.toBeNull();
    const [x, z] = spot!;
    const y = L.height(x, z) + 10;
    expect(makes(karstFinds(L), 'paddies', x, y, z, 0)).toBe(false);
    expect(makes(karstFinds(L), 'paddies', x, y, z, 1)).toBe(true);
  });

  it('Ringmoon Shallows: round the ship and along its back', () => {
    const L = new RingmoonLayout(SEED);
    const S = L.ship;
    const defs = ringmoonFinds(L);
    expect(makes(defs, 'back', S.x, L.shipTop(S.x, S.z) + 4, S.z)).toBe(true);
    const { look } = tracker(defs.filter((d) => d.id === 'ringmoon.ship'));
    expect(circle(look, S.x, S.z, 160, 40)).toEqual(['ringmoon.ship']);
  });

  it('Maple Valley: round the pavilion, a pagoda’s spire, and the lanterns only at night', () => {
    const L = new MapleLayout(SEED);
    const defs = mapleFinds(L);
    const P = L.pavilion;
    const { look } = tracker(defs.filter((d) => d.id === 'maple.pavilion'));
    expect(circle(look, P.x, P.z, 45, 12)).toEqual(['maple.pavilion']);
    const t = L.home!;
    expect(makes(defs, 'pagoda', t.px, t.top + 4, t.pz)).toBe(true);
    expect(makes(defs, 'pagoda', t.px, t.top + 16, t.pz)).toBe(false);
    const x = L.lake.x;
    const z = L.lake.z;
    expect(makes(defs, 'lanterns', x, 3, z, 1)).toBe(true);
    expect(makes(defs, 'lanterns', x, 3, z, 0)).toBe(false);
    expect(makes(defs, 'lanterns', x, 9, z, 1)).toBe(false);
  });

  it('Salt Mirror: atop the home island, round the train, and the mirror skim only at night', () => {
    const L = new SaltLayout(SEED);
    const defs = saltFinds(L);
    const I = L.island(0, 0)!;
    expect(makes(defs, 'summit', I.tx, I.top + 4, I.tz)).toBe(true);
    expect(makes(defs, 'summit', I.tx, I.top + 16, I.tz)).toBe(false);
    const T = L.train;
    const { look } = tracker(defs.filter((d) => d.id === 'salt.train'));
    expect(circle(look, T.x, T.z, 60, 20)).toEqual(['salt.train']);
    // Over open water by the spawn: a skim at the mirror, held a few seconds, after dark.
    const skim = (y: number, stars: number, seconds: number) => {
      const t = tracker(defs.filter((d) => d.id === 'salt.stars'));
      let found = false;
      for (let k = 0; k * STEP < seconds; k++) found ||= t.look(0, y, 60 + k * 2.5, stars) !== null;
      return found;
    };
    expect(skim(2, 1, 4)).toBe(true);
    expect(skim(2, 1, 1.5)).toBe(false);
    expect(skim(2, 0, 4)).toBe(false);
    expect(skim(6, 1, 4)).toBe(false);
  });

  it('Dune Sea: atop the Mother Dune, round the gate, and round the campfire only at night', () => {
    const L = new DuneLayout(SEED);
    const defs = dunesFinds(L);
    const { star, ruin, oasis } = L.home;
    expect(makes(defs, 'summit', star.x, star.top + 4, star.z)).toBe(true);
    expect(makes(defs, 'summit', star.x, star.top + 16, star.z)).toBe(false);
    const gate = tracker(defs.filter((d) => d.id === 'dunes.gate'));
    expect(circle(gate.look, ruin.x, ruin.z, 50, L.height(ruin.x, ruin.z) + 15)).toEqual([
      'dunes.gate',
    ]);
    const f = campfire(oasis);
    const y = L.height(f.x, f.z) + 10;
    const night = tracker(defs.filter((d) => d.id === 'dunes.fire'));
    expect(circle((x, yy, z) => night.look(x, yy, z, 1), f.x, f.z, 30, y)).toEqual(['dunes.fire']);
    const day = tracker(defs.filter((d) => d.id === 'dunes.fire'));
    expect(circle(day.look, f.x, f.z, 30, y)).toEqual([]);
  });

  it('Storm Coast: atop the Old Man, round the tower, and round the lighthouse only at night', () => {
    const L = new CoastLayout(SEED);
    const defs = coastFinds(L);
    const O = L.oldMan;
    expect(makes(defs, 'oldman', O.x, O.top + 4, O.z)).toBe(true);
    expect(makes(defs, 'oldman', O.x, O.top + 16, O.z)).toBe(false);
    const T = L.tower;
    const tower = tracker(defs.filter((d) => d.id === 'coast.tower'));
    expect(circle(tower.look, T.x, T.z, 50, T.y0 + T.h + 20)).toEqual(['coast.tower']);
    const H = L.homeLight;
    const y = H.y0 + H.h + 10;
    const night = tracker(defs.filter((d) => d.id === 'coast.lighthouse'));
    expect(circle((x, yy, z) => night.look(x, yy, z, 1), H.x, H.z, 40, y)).toEqual([
      'coast.lighthouse',
    ]);
    const day = tracker(defs.filter((d) => d.id === 'coast.lighthouse'));
    expect(circle(day.look, H.x, H.z, 40, y)).toEqual([]);
  });

  it('Ivy City: atop the great tree, round the wheel, and low over the pool only at night', () => {
    const L = new IvyLayout(SEED);
    const defs = ivyFinds(L);
    const C = L.crown;
    expect(makes(defs, 'crown', C.x, C.treeTop + 4, C.z)).toBe(true);
    expect(makes(defs, 'crown', C.x, C.treeTop + 20, C.z)).toBe(false);
    const W = L.wheel;
    const wheel = tracker(defs.filter((d) => d.id === 'ivy.wheel'));
    expect(circle(wheel.look, W.x, W.z, 50, W.y)).toEqual(['ivy.wheel']);
    // A glide low round the pool, held a few seconds, after dark.
    const skim = (y: number, stars: number, seconds: number) => {
      const t = tracker(defs.filter((d) => d.id === 'ivy.fireflies'));
      let found = false;
      for (let k = 0; k * STEP < seconds; k++) {
        const a = k * 0.05;
        found ||= t.look(C.x + Math.sin(a) * 50, y, C.z + Math.cos(a) * 50, stars) !== null;
      }
      return found;
    };
    expect(skim(3, 1, 4)).toBe(true);
    expect(skim(3, 1, 1.5)).toBe(false);
    expect(skim(3, 0, 4)).toBe(false);
    expect(skim(12, 1, 4)).toBe(false);
  });

  it('Glacier Shelf: atop the Blue Gate, round the huddle, and the sea smoke only at night', () => {
    const L = new GlacierLayout(SEED);
    const defs = glacierFinds(L);
    const G = L.gate;
    const crown = G.y0 + G.h * 1.2;
    expect(makes(defs, 'gate', G.x, crown + 3, G.z)).toBe(true);
    expect(makes(defs, 'gate', G.x, crown + 20, G.z)).toBe(false);
    // Under the span is the opening, not its crown.
    expect(makes(defs, 'gate', G.x, G.y0 + G.h * 0.42, G.z)).toBe(false);
    const H = L.huddle;
    const round = tracker(defs.filter((d) => d.id === 'glacier.huddle'));
    expect(circle(round.look, H.x, H.z, 40, H.y + 12)).toEqual(['glacier.huddle']);
    // A glide low over the open sea, held a few seconds, after dark.
    let sx = 0;
    let sz = 0;
    for (let r = 200; r < 6000 && L.sea(sx, sz) > -200; r += 100)
      for (let a = 0; a < 6.28 && L.sea(sx, sz) > -200; a += 0.3) {
        sx = Math.sin(a) * r;
        sz = Math.cos(a) * r;
      }
    expect(L.sea(sx, sz)).toBeLessThan(-200);
    const skim = (y: number, stars: number, seconds: number) => {
      const t = tracker(defs.filter((d) => d.id === 'glacier.smoke'));
      let found = false;
      for (let k = 0; k * STEP < seconds; k++)
        found ||= t.look(sx + k * 0.5, y, sz, stars) !== null;
      return found;
    };
    expect(skim(3, 1, 4)).toBe(true);
    expect(skim(3, 1, 1.5)).toBe(false);
    expect(skim(3, 0, 4)).toBe(false);
    expect(skim(12, 1, 4)).toBe(false);
  });

  it('Firefly Bayou: atop the Old Cypress, round the steamer, and round a cabin only at night', () => {
    const L = new BayouLayout(SEED);
    const defs = bayouFinds(L);
    const G = L.giant;
    expect(makes(defs, 'cypress', G.x, G.top + 3, G.z)).toBe(true);
    expect(makes(defs, 'cypress', G.x, G.top + 20, G.z)).toBe(false);
    // Swinging round it below the crown (the opening's way) is not its top.
    expect(makes(defs, 'cypress', G.x + G.r + 14, 16, G.z)).toBe(false);
    const S = L.homeSteamer;
    const round = tracker(defs.filter((d) => d.id === 'bayou.steamer'));
    expect(circle(round.look, S.x, S.z, 45, 12)).toEqual(['bayou.steamer']);
    const C = L.homeCabin;
    const lit = (stars: number) => {
      const t = tracker(defs.filter((d) => d.id === 'bayou.cabin'));
      return circle((x, y, z) => t.look(x, y, z, stars), C.x, C.z, 30, 10);
    };
    expect(lit(1)).toEqual(['bayou.cabin']);
    expect(lit(0)).toEqual([]);
  });

  it('Quiet Orbit: at the old probe, all the way round a moon, and in the aurora only at night', () => {
    const L = new OrbitLayout(SEED);
    const defs = orbitFinds(L);
    const P = L.probe;
    expect(makes(defs, 'probe', P.x + 14, P.y, P.z)).toBe(true);
    expect(makes(defs, 'probe', P.x + 80, P.y, P.z)).toBe(false);
    const M = L.homeMoon;
    const { look } = tracker(defs.filter((d) => d.id === 'orbit.moon'));
    expect(circle(look, M.x, M.z, M.r + 30, M.y)).toEqual(['orbit.moon']);
    const swim = (stars: number): string | null => {
      const { look: l } = tracker(defs.filter((d) => d.id === 'orbit.glow'));
      let made: string | null = null;
      for (let i = 0; i < 20 && !made; i++)
        made = l(40, Config.orbit.deck - 4, 40, stars)?.id ?? null;
      return made;
    };
    expect(swim(1)).toBe('orbit.glow');
    expect(swim(0)).toBeNull();
  });

  it('Whalesong Deep: in the bones, a turn round a whale, and a leap at the stars only at night', () => {
    const L = new DeepLayout(SEED);
    const defs = deepFinds(L);
    const B = L.sitesNear(0, 0, 6000, []).find((s) => s.kind === 'bones')!;
    expect(makes(defs, 'bones', B.x, B.y + 9, B.z)).toBe(true);
    expect(makes(defs, 'bones', B.x, B.y + 30, B.z)).toBe(false);
    const W = L.whale(L.homePod, 0, { x: 0, y: 0, z: 0, yaw: 0, half: 0 });
    const { look } = tracker(defs.filter((d) => d.id === 'deep.waltz'));
    expect(circle(look, W.x, W.z, 34, W.y)).toEqual(['deep.waltz']);
    const jump = (y: number, stars: number): boolean => {
      const { look: l } = tracker(defs.filter((d) => d.id === 'deep.leap'));
      for (let i = 0; i < 6; i++) if (l(0, Config.deep.surface + y, 0, stars)) return true;
      return false;
    };
    expect(jump(24, 1)).toBe(true);
    expect(jump(24, 0)).toBe(false);
    expect(jump(12, 1)).toBe(false);
  });

  it('Unpainted Valley: beside the great crane once it flies, round the pinwheel, up in the stars', () => {
    const L = new PaperLayout(SEED);
    let since = -1;
    const defs = paperFinds(L, () => since);
    const p = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, wing: 0 };
    const beside = (): boolean => {
      greatCranePose(L, since, p);
      const { look } = tracker(defs.filter((d) => d.id === 'paper.crane'));
      for (let i = 0; i < 40; i++) if (look(p.x + 20, p.y + 5, p.z)) return true;
      return false;
    };
    expect(beside()).toBe(false); // asleep on its lake
    since = 40;
    expect(beside()).toBe(true);
    const W = L.village(0, 0)!.wheels.reduce((a, b) => (b.s > a.s ? b : a));
    const { look } = tracker(defs.filter((d) => d.id === 'paper.wheel'));
    expect(circle(look, W.x, W.z, 26, W.y + 14)).toEqual(['paper.wheel']);
    const high = (y: number, stars: number): boolean => {
      const { look: l } = tracker(defs.filter((d) => d.id === 'paper.stars'));
      for (let i = 0; i < 60; i++) if (l(0, y, 0, stars)) return true;
      return false;
    };
    expect(high(180, 1)).toBe(true);
    expect(high(180, 0)).toBe(false);
    expect(high(120, 1)).toBe(false);
  });

  it('Patchwork Year: round the cat, a year backwards, high in the winter of a night', () => {
    const L = new QuiltLayout(SEED);
    let back = false;
    let yaw = 0;
    const defs = quiltFinds(
      () => back,
      () => yaw,
    );
    const only = (id: string): DiscoveryDef[] => defs.filter((d) => d.id === id);
    const { look } = tracker(only('quilt.cat'));
    expect(circle(look, CAT.x, CAT.z, 48, L.height(CAT.x, CAT.z) + 34)).toEqual(['quilt.cat']);
    const { look: wind } = tracker(only('quilt.rewound'));
    expect(wind(0, 30, 0)).toBeNull();
    back = true;
    expect(wind(0, 30, 0)).not.toBeNull();
    const up = (y: number, stars: number, heading: number): boolean => {
      yaw = heading;
      const { look: l } = tracker(only('quilt.lights'));
      for (let i = 0; i < 60; i++) if (l(0, y, 0, stars)) return true;
      return false;
    };
    // Winter is a quarter turn to the left of the start.
    expect(up(180, 1, Math.PI / 2)).toBe(true);
    expect(up(180, 1, -Math.PI / 2)).toBe(false);
    expect(up(180, 0, Math.PI / 2)).toBe(false);
    expect(up(110, 1, Math.PI / 2)).toBe(false);
  });

  it('Hollow Sky: once round the world, three pearls in a row, and round a bell tower by night', () => {
    const L = new HollowLayout(SEED);
    let lap = 0;
    let threaded = 0;
    const defs = hollowFinds(L, { lap: () => lap, threaded: () => threaded });
    const only = (id: string): DiscoveryDef[] => defs.filter((d) => d.id === id);
    const { look: round } = tracker(only('hollow.lap'));
    lap = 0.9;
    expect(round(0, 20, 0)).toBeNull();
    lap = -1.01;
    expect(round(0, 20, 0)?.id).toBe('hollow.lap');
    const { look: string } = tracker(only('hollow.string'));
    threaded = 2;
    expect(string(0, 250, 0)).toBeNull();
    threaded = 3;
    expect(string(0, 250, 0)?.id).toBe('hollow.string');
    const v = [0, 1, 2, 3].map((q) => L.village(q, 0)).find((w) => w?.heart === 'tower')!;
    const turn = (stars: number): string[] => {
      const { look } = tracker(only('hollow.bell'));
      return circle((x, y, z) => look(x, y, z, stars), v.x, v.z, 40, v.y + 34);
    };
    expect(turn(1)).toEqual(['hollow.bell']);
    expect(turn(0)).toEqual([]);
  });

  it('Worlds Ajar: round through one ring, up through a flat one, over the Great Ring by night', () => {
    const L = new GatesLayout(SEED);
    const ways = { laps: 0, rose: Infinity };
    const defs = gatesFinds(L, ways);
    const only = (id: string): DiscoveryDef[] => defs.filter((d) => d.id === id);
    const { look: round } = tracker(only('gates.round'));
    ways.laps = 3;
    expect(round(0, 30, 0)).toBeNull();
    ways.laps = 4;
    expect(round(0, 30, 0)?.id).toBe('gates.round');
    const { look: hole } = tracker(only('gates.hole'));
    expect(hole(0, 30, 0)).toBeNull();
    ways.rose = 4;
    expect(hole(0, 30, 0)?.id).toBe('gates.hole');
    const g = L.home.find((h) => h.id === 'great')!;
    const over = (y: number, stars: number) =>
      tracker(only('gates.great')).look(g.x, y, g.z, stars)?.id;
    expect(over(g.y + g.r + 12, 1)).toBe('gates.great');
    expect(over(g.y + g.r + 12, 0)).toBeUndefined();
    expect(over(g.y + g.r - 10, 1)).toBeUndefined();
  });

  it('Eden: the pier, round the chuppah, and the lanterns only at night', () => {
    const L = new EdenLayout(createHeightField(SEED), SEED);
    const defs = edenFinds(L);
    const y = L.venue.y;
    const pier = L.toWorld(VENUE.pier.u, VENUE.pier.v);
    expect(makes(defs, 'pier', pier.x, y + 2.5, pier.z)).toBe(true);
    expect(makes(defs, 'pier', pier.x, y + 12, pier.z)).toBe(false);
    const ch = L.toWorld(VENUE.chuppah.u, VENUE.chuppah.v);
    const { look } = tracker(defs.filter((d) => d.id === 'eden.chuppah'));
    expect(circle(look, ch.x, ch.z, 25, y + 12)).toEqual(['eden.chuppah']);
    const pool = L.toWorld(VENUE.pool.u, VENUE.pool.v);
    const { look: night } = tracker(defs.filter((d) => d.id === 'eden.lanterns'));
    let made: string | null = null;
    for (let i = 0; i < 20 && !made; i++) made = night(pool.x, y + 90, pool.z, 1)?.id ?? null;
    expect(made).toBe('eden.lanterns');
    const { look: day } = tracker(defs.filter((d) => d.id === 'eden.lanterns'));
    for (let i = 0; i < 20; i++) expect(day(pool.x, y + 90, pool.z, 0)).toBeNull();
  });
});
