import { describe, expect, it } from 'vitest';
import { COAST_KEYS, MODES } from '../src/audio/scales';
import { COAST_MUSIC } from '../src/audio/styles';
import { Config } from '../src/core/Config';
import {
  CoastLayout,
  type Stack,
  stackProfile,
  STACK_SHAPES,
} from '../src/world/coast/CoastLayout';
import { CoastScatter, KINDS, PROP_STRIDE } from '../src/world/coast/CoastScatter';
import { CoastWorld } from '../src/world/coast/CoastWorld';
import { flyBot } from './helpers';

const SEEDS = [1337, 42, 7, 2024];
const L = new CoastLayout(1337);

/** Every stack centred in a square around (x, z). */
function stacksAround(l: CoastLayout, x: number, z: number, half: number): Stack[] {
  const C = Config.coast.stackCell;
  const out: Stack[] = [];
  for (let j = Math.floor((z - half) / C); j <= Math.floor((z + half) / C); j++)
    for (let i = Math.floor((x - half) / C); i <= Math.floor((x + half) / C); i++) {
      const st = l.stack(i, j);
      if (st) out.push(st);
    }
  return out;
}

describe('coast layout', () => {
  it('is deterministic per seed', () => {
    const a = new CoastLayout(42);
    const b = new CoastLayout(42);
    expect(a.spawn).toEqual(b.spawn);
    expect(a.arch).toEqual(b.arch);
    expect(a.oldMan).toEqual(b.oldMan);
    expect(a.homeLight).toEqual(b.homeLight);
    expect(a.stack(3, -2)).toEqual(b.stack(3, -2));
    expect(a.height(123, -456)).toBe(b.height(123, -456));
  });

  it('starts the bird over the sea off high cliffs, the Great Arch ahead down an open run', () => {
    for (const seed of SEEDS) {
      const l = new CoastLayout(seed);
      const s = l.spawn;
      const A = l.arch;
      expect(l.height(s.x, s.z), `seed ${seed}`).toBeLessThan(0);
      const ahead = (A.x - s.x) * Math.sin(s.yaw) + (A.z - s.z) * Math.cos(s.yaw);
      expect(ahead, `seed ${seed}`).toBeGreaterThan(200);
      // Nothing solid for the first stretch of the run.
      for (let d = 0; d < 150; d += 3) {
        const x = s.x + Math.sin(s.yaw) * d;
        const z = s.z + Math.cos(s.yaw) * d;
        expect(l.solidTop(x, s.y, z, 3), `seed ${seed} at ${d}`).toBe(-Infinity);
      }
      // The arch stands in the sea beside high cliffs.
      expect(l.height(A.x, A.z)).toBeLessThan(0);
      expect(l.cliffH(A.x, A.z)).toBeGreaterThan(50);
      // The Old Man stands in the sea too, tall.
      expect(l.coast(l.oldMan.x, l.oldMan.z)).toBeLessThan(-30);
      expect(l.oldMan.top).toBeGreaterThan(60);
    }
  });

  it('is a coast: about half land, the rest open sea', () => {
    let land = 0;
    let n = 0;
    for (let z = -3000; z <= 3000; z += 100)
      for (let x = -3000; x <= 3000; x += 100) {
        n++;
        if (L.height(x, z) > 0) land++;
      }
    expect(land / n).toBeGreaterThan(0.3);
    expect(land / n).toBeLessThan(0.75);
  });

  it('stands its stacks in the sea, off the cliffs and out of the opening run', () => {
    const ss = stacksAround(L, L.spawn.x, L.spawn.z, 1500);
    expect(ss.length).toBeGreaterThan(15);
    for (const st of ss) {
      expect(L.coast(st.x, st.z)).toBeLessThan(-st.r);
      expect(L.nearRun(st.x, st.z, st.r + 6)).toBe(false);
      expect(st.top).toBeLessThan(Config.coast.stackMax * 6);
    }
  });

  it('tapers every stack silhouette from a flared foot to a narrower top', () => {
    for (let s = 0; s < STACK_SHAPES.length; s++) {
      expect(stackProfile(s, 0)).toBeGreaterThan(1);
      expect(stackProfile(s, 1)).toBeLessThan(1);
    }
  });

  it('pushes a point out of a stack: sideways on the flank, up on the top', () => {
    const st = stacksAround(L, L.spawn.x, L.spawn.z, 1500).find((q) => q.top > 30)!;
    const n = { x: 0, y: 0, z: 0 };
    const mid = st.y0 + (st.top - st.y0) * 0.4;
    const r = L.stackR(st, mid);
    const flank = { x: st.x + r - 1, y: mid, z: st.z };
    expect(L.pushPoint(flank, 1, n)).toBeGreaterThan(0);
    expect(n.x).toBeGreaterThan(0.9);
    const top = { x: st.x, y: st.top - 0.5, z: st.z };
    L.pushPoint(top, 1, n);
    expect(n.y).toBe(1);
    expect(top.y).toBeGreaterThanOrEqual(st.top);
  });

  it('eases a point under the arch out downward, and over its back upward', () => {
    const A = L.arch;
    const n = { x: 0, y: 0, z: 0 };
    // Just under the span's crown (inside the rock by a hair).
    const under = { x: A.x, y: A.y0 + A.h + 0.2, z: A.z };
    if (L.inArch(under.x, under.y, under.z, 1)) {
      L.pushPoint(under, 1, n);
      expect(n.y).toBeLessThan(0);
    }
    const back = { x: A.x, y: L.archTop - 0.3, z: A.z };
    L.pushPoint(back, 1, n);
    expect(n.y).toBeGreaterThan(0.5);
    // The way through is open.
    expect(L.inArch(A.x, A.y0 + A.h * 0.4, A.z, 2)).toBe(false);
  });

  it('scatters props per chunk deterministically, all known kinds', () => {
    const a = new CoastScatter(L).chunk(L.spawn.x - 80, L.spawn.z - 80, 160);
    const b = new CoastScatter(new CoastLayout(1337)).chunk(L.spawn.x - 80, L.spawn.z - 80, 160);
    expect(a.props).toEqual(b.props);
    for (let k = 0; k < a.props.length; k += PROP_STRIDE) {
      expect(a.props[k]).toBeGreaterThanOrEqual(0);
      expect(a.props[k]).toBeLessThan(KINDS);
    }
  });
});

describe('coast flight', () => {
  it('ribbons never sit inside rock, and an autopilot flies them along the coast', () => {
    for (const seed of [7, 1337]) {
      const w = new CoastWorld(seed);
      const l = w.layout;
      const r = flyBot(w, l.spawn, seed, 120, (x, y, z) => l.solidTop(x, y, z, 0) > y);
      expect(r.inside, `seed ${seed}`).toBe(0);
      expect(r.got, `seed ${seed}`).toBeGreaterThan(150);
      expect(r.glances, `seed ${seed}`).toBeLessThanOrEqual(2);
    }
  });
});

describe('coast music', () => {
  it('plays a key per time of day in known modes', () => {
    expect(COAST_KEYS).toHaveLength(5);
    for (const k of COAST_KEYS) expect(MODES[k.mode]).toBeDefined();
    expect(COAST_MUSIC.voice).toBe('whistle');
    expect(COAST_MUSIC.beat).toBe('bodhran');
  });
});
