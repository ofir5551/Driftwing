import { describe, expect, it } from 'vitest';
import { Config } from '../src/core/Config';
import { CoastWorld } from '../src/world/coast/CoastWorld';
import { StormField, type Squall, type Strike } from '../src/world/coast/weather';
import { flicker } from '../src/world/coast/Storm';
import { swellCount, swellSet, swellUniforms } from '../src/world/swell';
import { flyBot } from './helpers';

const field = (seed: number) => new StormField(seed, Math.SQRT1_2, Math.SQRT1_2);

describe('coast storm', () => {
  it('is the same storm for a seed and a time', () => {
    const a = field(5)
      .squallsNear(0, 0, 120, 3000, [])
      .map((q) => [q.x, q.z, q.r, q.strength]);
    const b = field(5)
      .squallsNear(0, 0, 120, 3000, [])
      .map((q) => [q.x, q.z, q.r, q.strength]);
    expect(a.length).toBeGreaterThan(2);
    expect(a).toEqual(b);
  });

  it('blows along the coast, not into the cliffs', () => {
    for (const seed of [1, 2, 3, 4]) {
      const f = field(seed);
      expect(Math.abs(f.windX * Math.SQRT1_2 + f.windZ * Math.SQRT1_2)).toBeLessThan(0.45);
    }
  });

  it('rains hardest in a squall and not at all away from them', () => {
    const f = field(9);
    let hits = 0;
    let dry = 0;
    for (let t = 0; t < 600; t += 37) {
      const list = f.squallsNear(0, 0, t, 3500, []).map((v) => ({ ...v }));
      for (const q of list) {
        if (q.strength < 0.6) continue;
        expect(f.rainAt(q.x, q.z, t)).toBeGreaterThan(0.5);
        hits++;
      }
      for (let k = 0; k < 40; k++) {
        const x = Math.sin(k * 2.3) * 2000;
        const z = Math.cos(k * 1.7) * 2000;
        if (list.every((q) => Math.hypot(x - q.x, z - q.z) > q.r)) {
          expect(f.rainAt(x, z, t)).toBe(0);
          dry++;
        }
      }
    }
    expect(hits).toBeGreaterThan(5);
    expect(dry).toBeGreaterThan(100);
  });

  it('squalls drift and come and go', () => {
    const f = field(3);
    const a = f.squallsNear(0, 0, 0, 2000, []).map((q) => q.id);
    const b = f.squallsNear(0, 0, Config.coast.squallLife * 1.5, 2000, []).map((q) => q.id);
    expect(a.filter((id) => b.includes(id)).length).toBeLessThan(a.length);
  });

  it('strikes now and then, each once, inside its squall', () => {
    const f = field(11);
    const seen: Strike[] = [];
    for (let t = 0; t < 300; t += 1 / 30) {
      const list: Squall[] = f.squallsNear(0, 0, t + 1 / 30, 3200, []).map((v) => ({ ...v }));
      for (const s of f.strikes(0, 0, t, t + 1 / 30, 3000, [])) {
        expect(s.t).toBeGreaterThan(t);
        expect(s.t).toBeLessThanOrEqual(t + 1 / 30 + 1e-9);
        const q = list.find((v) => v.id === s.id)!;
        expect(Math.hypot(s.x - q.x, s.z - q.z)).toBeLessThan(q.r);
        seen.push({ ...s });
      }
    }
    expect(seen.length).toBeGreaterThan(10);
    const keys = new Set(seen.map((s) => `${s.id}:${s.t}`));
    expect(keys.size).toBe(seen.length);
  });

  it('gusts stay within bounds', () => {
    const f = field(2);
    let max = 0;
    for (let t = 0; t < 200; t += 0.37) {
      const g = f.gustAt(t * 13, -t * 7, t);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
      max = Math.max(max, g);
    }
    expect(max).toBeGreaterThan(0.3);
  });

  it('flashes in a few strokes and is dark after', () => {
    expect(flicker(-0.1)).toBe(0);
    expect(flicker(0)).toBeCloseTo(1);
    expect(flicker(0.16)).toBeGreaterThan(0.5);
    expect(flicker(1)).toBe(0);
  });
});

describe('coast swell', () => {
  it('counts one wave a period at a point, the sets between 0.35 and 1', () => {
    const u = swellUniforms;
    const period = (Math.PI * 2) / u.uSwellW.value;
    const a = swellCount(100, -40, 10);
    expect(swellCount(100, -40, 10 + period) - a).toBeCloseTo(1);
    // Further along the way it travels, the crest arrives later.
    expect(
      swellCount(100 + u.uSwellDir.value.x * 10, -40 + u.uSwellDir.value.y * 10, 10),
    ).toBeLessThan(a);
    for (let n = 0; n < 20; n++) {
      const s = swellSet(n, 30, 70);
      expect(s).toBeGreaterThanOrEqual(0.35);
      expect(s).toBeLessThanOrEqual(1);
    }
  });
});

describe('coast flight in the storm', () => {
  it('gusts lift and rock the bird but never into the rock', () => {
    for (const seed of [7, 1337]) {
      const w = new CoastWorld(seed);
      const l = w.layout;
      const r = flyBot(
        w,
        l.spawn,
        seed,
        120,
        (x, y, z) => l.solidTop(x, y, z, 0) > y,
        undefined,
        () => {
          w.time += 1 / 60;
        },
      );
      expect(r.inside, `seed ${seed}`).toBe(0);
      expect(r.got, `seed ${seed}`).toBeGreaterThan(150);
      expect(r.glances, `seed ${seed}`).toBeLessThanOrEqual(2);
    }
  });
});
