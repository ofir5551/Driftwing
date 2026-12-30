import { describe, expect, it } from 'vitest';
import { Config } from '../src/core/Config';
import { Paper } from '../src/levels/Paper';
import { LEVEL_LIST } from '../src/levels';
import { MODES } from '../src/audio/scales';
import { createFlightState, stepFlight, type FlightInput } from '../src/player/FlightModel';
import { type CranePose, cranePose, FLOCK, GREAT, greatCranePose } from '../src/world/paper/cranes';
import { Flowers } from '../src/world/paper/Flowers';
import { PaintMap } from '../src/world/paper/PaintMap';
import { PaperLayout, type Flower } from '../src/world/paper/PaperLayout';
import { meadow, scatterPiece, THING } from '../src/world/paper/PaperScatter';
import { PaperWorld } from '../src/world/paper/PaperWorld';
import { FIRST_WASH, PIGMENTS } from '../src/world/paper/pigments';
import { flyBot } from './helpers';

const SEEDS = [1337, 42];
const RED = [1, 0, 0] as const;
const BLUE = [0, 0, 1] as const;

describe('PaintMap', () => {
  const cellOf = (m: PaintMap, x: number, z: number): number[] => {
    const n = m.size - 1;
    const o = ((Math.floor(z / m.cell) & n) * m.size + (Math.floor(x / m.cell) & n)) * 4;
    return [...m.data.slice(o, o + 4)];
  };
  const run = (m: PaintMap, s: number): void => {
    for (let k = 0; k < s * 60; k++) m.step(1 / 60);
  };

  it('starts blank and takes colour where it is brushed, nowhere else', () => {
    const m = new PaintMap(64, 8);
    m.recenter(0, 0);
    expect(m.at(4, 4)).toBe(0);
    for (let k = 0; k < 60; k++) m.brush(4, 4, 30, RED, 2.5, 1 / 60);
    expect(m.at(4, 4)).toBeGreaterThan(0.95);
    expect(m.at(4, 60)).toBe(0);
    expect(cellOf(m, 4, 4)).toEqual([255, 0, 0, 255]);
  });

  it('runs a front out over its whole reach, near ground first, and no further', () => {
    const m = new PaintMap(128, 8);
    m.recenter(0, 0);
    m.spread(0, 0, 300, 4, 40, RED);
    run(m, 0.8);
    expect(m.at(20, 0)).toBeGreaterThan(0.95);
    expect(m.at(230, 0)).toBe(0);
    run(m, 4);
    for (let a = 0; a < 6.28; a += 0.2)
      for (let r = 0; r < 235; r += 11)
        expect(m.at(Math.sin(a) * r, Math.cos(a) * r), `${a} ${r}`).toBeGreaterThan(0.9);
    expect(m.at(312, 0)).toBe(0);
  });

  it('paints over with a new pigment', () => {
    const m = new PaintMap(64, 8);
    m.recenter(0, 0);
    m.spread(0, 0, 150, 2, 30, RED);
    run(m, 2.2);
    m.spread(0, 0, 150, 2, 30, BLUE);
    run(m, 2.2);
    const [r, , b, a] = cellOf(m, 20, 20);
    expect(a).toBe(255);
    expect(b).toBeGreaterThan(200);
    expect(r).toBeLessThan(55);
  });

  it('keeps the colours of land the bird left, and hands them back when it returns', () => {
    const m = new PaintMap(64, 8);
    m.recenter(-900, 700);
    for (let k = 0; k < 60; k++) m.brush(-900, 700, 30, RED, 2.5, 1 / 60);
    const before = cellOf(m, -900, 700);
    expect(before[3]).toBe(255);
    // A window away (the same texel now shows other land), by small steps and by a jump.
    for (let x = -900; x < 400; x += 13) m.recenter(x, 700);
    expect(cellOf(m, 400, 700)[3]).toBe(0);
    m.recenter(5000, 5000);
    m.recenter(-900, 700);
    expect(cellOf(m, -900, 700)).toEqual(before);
    m.clear();
    expect(m.at(-900, 700)).toBe(0);
    expect(cellOf(m, -900, 700)).toEqual([0, 0, 0, 0]);
  });
});

describe('PaperLayout', () => {
  it('is the same valley for the same seed', () => {
    const a = new PaperLayout(7);
    const b = new PaperLayout(7);
    for (let k = 0; k < 60; k++) {
      const x = Math.sin(k * 7.1) * 1500;
      const z = Math.cos(k * 3.3) * 1500;
      expect(a.height(x, z)).toBe(b.height(x, z));
    }
    expect(a.flower(2, -1)).toEqual(b.flower(2, -1));
    expect(a.village(1, 2)).toEqual(b.village(1, 2));
  });

  it('is folded flat: height is exactly the facet drawn there', () => {
    const L = new PaperLayout(1337);
    for (let i = -30; i < 30; i += 3)
      for (let j = -30; j < 30; j += 3)
        for (let k = 0; k < 2; k++) {
          L.facet(i, j, k);
          const t = [...L.tri];
          const mid = (o: number): number => (t[o] + t[o + 3] + t[o + 6]) / 3;
          expect(L.height(mid(0), mid(2))).toBeCloseTo(mid(1), 4);
        }
  });

  it('stands a flower in most cells, each unlike its neighbours, the home one ahead', () => {
    for (const seed of SEEDS) {
      const L = new PaperLayout(seed);
      const home = L.flower(0, 0)!;
      expect(home.x).toBe(0);
      expect(home.z).toBe(Config.paper.flowerAhead);
      let n = 0;
      for (let i = -4; i <= 4; i++)
        for (let j = -4; j <= 4; j++) {
          const f = L.flower(i, j);
          if (!f) continue;
          n++;
          expect(f.y).toBeGreaterThan(2);
          for (const [a, b] of [
            [1, 0],
            [0, 1],
            [1, 1],
            [1, -1],
          ]) {
            const g = L.flower(i + a, j + b);
            if (g) expect(g.pigment).not.toBe(f.pigment);
          }
        }
      expect(n).toBeGreaterThan(55);
    }
  });

  it('spawns over open meadow with a clear run to the home flower', () => {
    for (const seed of SEEDS) {
      const L = new PaperLayout(seed);
      const S = L.spawn;
      expect(S.y - L.flightGround(S.x, S.z)).toBeGreaterThan(20);
      for (let z = 0; z < 250; z += 10) {
        expect(L.height(0, z)).toBeGreaterThan(0.5);
        expect(L.height(0, z)).toBeLessThan(S.y - 8);
        expect(L.grove(0, z)).toBeLessThan(0.05);
      }
    }
  });

  it('builds villages on level dry land, houses clear of one another, one by the home flower', () => {
    const L = new PaperLayout(1337);
    expect(L.village(0, 0)!.houses.length).toBeGreaterThanOrEqual(5);
    expect(L.village(0, 0)!.wheels.length).toBeGreaterThan(0);
    let n = 0;
    for (let i = -4; i <= 4; i++)
      for (let j = -4; j <= 4; j++) {
        const v = L.village(i, j);
        if (!v) continue;
        n++;
        v.houses.forEach((h, a) => {
          expect(L.height(h.x, h.z)).toBeGreaterThan(1.5);
          expect(Math.hypot(h.x - v.x, h.z - v.z)).toBeLessThan(v.r);
          for (const g of v.houses.slice(a + 1))
            expect(Math.hypot(h.x - g.x, h.z - g.z)).toBeGreaterThan(14);
        });
      }
    expect(n).toBeGreaterThan(20);
  });

  it('plants trees on land and floats boats on water', () => {
    const L = new PaperLayout(42);
    const S = Config.paper.fold * Config.paper.chunk;
    let trees = 0;
    let boats = 0;
    for (let i = -4; i < 4; i++)
      for (let j = -4; j < 4; j++) {
        const s = scatterPiece(L, i * S, j * S, S);
        for (const t of s.trees)
          for (let o = 0; o < t.length; o += THING) {
            trees++;
            expect(t[o + 1]).toBeGreaterThan(1);
          }
        for (let o = 0; o < s.boats.length; o += THING) {
          boats++;
          expect(L.height(s.boats[o], s.boats[o + 2])).toBeLessThan(-2);
        }
      }
    expect(trees).toBeGreaterThan(1500);
    expect(boats).toBeGreaterThan(5);
    const tulips: number[] = [];
    const blades: number[] = [];
    for (let i = -6; i < 6; i++) meadow(L, i, 2, 32, tulips, blades);
    expect(tulips.length + blades.length).toBeGreaterThan(100);
  });
});

describe('Flowers', () => {
  const still: FlightInput = { steerX: 0, steerY: 0, flap: false };
  const flyOver = (above: number, aside = 0): { flowers: Flowers; f: Flower; top: number } => {
    const L = new PaperLayout(1337);
    const flowers = new Flowers(L);
    const f = L.flower(0, 0)!;
    const s = createFlightState(f.x + aside, f.heart + above, f.z - 220, 0);
    const env = { groundAt: (): number => -200, thermalAt: (): number => 0 };
    let top = -Infinity;
    for (let k = 0; k < 60 * 14; k++) {
      flowers.step(s, 1 / 60);
      stepFlight(s, still, env, 1 / 60);
      top = Math.max(top, s.y);
    }
    return { flowers, f, top };
  };

  it('opens a flower the bird passes over, and its burst throws the bird up', () => {
    const { flowers, f, top } = flyOver(18);
    expect(flowers.state(f)!.open).toBe(1);
    expect(flowers.state(f)!.since).toBeGreaterThan(0);
    expect(top).toBeGreaterThan(f.heart + 18 + 9);
  });

  it('opens one passed by at its side, and leaves one far off or far below asleep', () => {
    expect(flyOver(18, 70).flowers.awake.length).toBe(1);
    expect(flyOver(18, 200).flowers.awake.length).toBe(0);
    expect(flyOver(150).flowers.awake.length).toBe(0);
  });

  it('bursts once, and shuts again only for a new flight', () => {
    const L = new PaperLayout(1337);
    const flowers = new Flowers(L);
    const f = L.flower(0, 0)!;
    const s = createFlightState(f.x, f.heart + 12, f.z, 0);
    let bursts = 0;
    for (let k = 0; k < 600; k++) {
      flowers.step(s, 1 / 60);
      if (flowers.burst) bursts++;
    }
    expect(bursts).toBe(1);
    expect(flowers.asleep(f)).toBe(false);
    flowers.reset();
    expect(flowers.asleep(f)).toBe(true);
  });
});

describe('Paper cranes', () => {
  it('sleep on the land, take off without a jump, and wheel clear of it', () => {
    const L = new PaperLayout(1337);
    const f = L.flower(0, 0)!;
    const a: CranePose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, wing: 0 };
    const b: CranePose = { ...a };
    const check = (pose: (t: number, o: CranePose) => void, floor: number, step: number): void => {
      pose(-1, a);
      for (let t = 0; t < 70; t += 0.1) {
        pose(t, b);
        expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), `at ${t}`).toBeLessThan(step);
        expect(b.y - Math.max(L.height(b.x, b.z), 0), `at ${t}`).toBeGreaterThan(floor);
        Object.assign(a, b);
      }
    };
    for (let k = 0; k < FLOCK; k++) check((t, o) => cranePose(L, f, k, t, o), 0, 3.6);
    check((t, o) => greatCranePose(L, t, o), 0, 4.5);
    expect(GREAT).toBeGreaterThan(10);
  });
});

describe('PaperWorld', () => {
  it('colours the land where the bird flies, and floods it where a flower opens', () => {
    const { world, spawn } = build(1337);
    const f = world.layout.flower(0, 0)!;
    let first = NaN;
    let dipped = -1;
    expect(world.pigment).toBe(FIRST_WASH);
    const s = { t: 0 };
    flyBot(
      world,
      spawn,
      1337,
      45,
      () => false,
      undefined,
      () => {
        s.t += 1 / 60;
        if (Number.isNaN(first) && (world.flowers.state(f)?.since ?? -1) >= 0) {
          first = s.t;
          dipped = world.pigment;
        }
      },
    );
    // Delight within the first quarter minute.
    expect(first).toBeLessThan(15);
    expect(world.paint.at(0, 120)).toBeGreaterThan(0.9);
    for (const [x, z] of [
      [250, 300],
      [-250, 300],
      [0, 600],
    ])
      expect(world.paint.at(x, z)).toBeGreaterThan(0.9);
    // It carries the flower's pigment on.
    expect(dipped).toBe(f.pigment);
    expect(f.pigment).not.toBe(FIRST_WASH);
  });

  it('opens flower after flower for a bird that follows the wisps', () => {
    for (const seed of SEEDS) {
      const { world, spawn } = build(seed);
      const r = flyBot(world, spawn, seed, 120, (x, y, z) => y < world.layout.height(x, z));
      expect(r.inside).toBe(0);
      expect(r.glances).toBe(0);
      expect(r.got).toBeGreaterThan(150);
      const opened = world.flowers.awake.filter((w) => w.since >= 0);
      expect(opened.length, `seed ${seed}`).toBeGreaterThanOrEqual(4);
      expect(new Set(opened.map((w) => w.f.pigment)).size).toBeGreaterThanOrEqual(3);
    }
  });

  it('throws paint wide in a roll, and splashes the land under a dive', () => {
    const { world, spawn } = build(1337);
    const s = createFlightState(spawn.x, spawn.y, 60, 0);
    const none: FlightInput = { steerX: 0, steerY: 0, flap: false };
    s.trick.started = 'rollL';
    world.assist(s, none);
    s.trick.started = null;
    for (let k = 0; k < 300; k++) world.assist(s, none);
    let wide = 0;
    for (let z = 60; z < 260; z += 6)
      for (const x of [-60, 60]) if (world.paint.at(x, z) > 0.3) wide++;
    expect(wide).toBeGreaterThan(0);
    const before = world.paint.painted;
    s.x = -2000;
    s.trick.finished = 'dive';
    s.trick.size = 2;
    world.assist(s, none);
    s.trick.finished = null;
    for (let k = 0; k < 120; k++) world.assist(s, none);
    expect(world.paint.painted - before).toBeGreaterThan(500);
    world.dispose();
  });

  it('lays out a fresh sheet when a flight begins', () => {
    const { world, spawn } = build(1337);
    flyBot(world, spawn, 1337, 20, () => false);
    expect(world.paint.painted).toBeGreaterThan(100);
    world.planner.newFlight();
    const s = createFlightState(spawn.x, spawn.y, spawn.z, 0);
    for (let k = 0; k < 90; k++) world.assist(s, { steerX: 0, steerY: 0, flap: false });
    expect(world.paint.at(0, 600)).toBe(0);
    expect(world.flowers.asleep(world.layout.flower(0, 0)!)).toBe(true);
  });
});

describe('Paper level', () => {
  it('has a palette for every pigment and a music style of its own', () => {
    expect(PIGMENTS.length).toBe(6);
    const same = LEVEL_LIST.filter(
      (l) => l.music.voice === Paper.music.voice && l.music.bpm === Paper.music.bpm,
    );
    expect(same.map((l) => l.id)).toEqual(['paper']);
    expect(Paper.music.keys.length).toBe(5);
    for (const k of Paper.music.keys) expect(MODES[k.mode]).toBeDefined();
  });
});

function build(seed: number): { world: PaperWorld; spawn: PaperLayout['spawn'] } {
  const world = new PaperWorld(seed);
  return { world, spawn: { ...world.layout.spawn } };
}
