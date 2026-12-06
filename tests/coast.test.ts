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
    expect(a.tower).toEqual(b.tower);
    expect(a.oldMan).toEqual(b.oldMan);
    expect(a.homeLight).toEqual(b.homeLight);
    expect(a.stack(3, -2)).toEqual(b.stack(3, -2));
    expect(a.height(123, -456)).toBe(b.height(123, -456));
  });

  it('starts the bird low over the sea along a high wall, the Old Man ahead beyond a sound', () => {
    for (const seed of SEEDS) {
      const l = new CoastLayout(seed);
      const s = l.spawn;
      const O = l.oldMan;
      const fx = Math.sin(s.yaw);
      const fz = Math.cos(s.yaw);
      expect(l.height(s.x, s.z), `seed ${seed}`).toBeLessThan(0);
      const ahead = (O.x - s.x) * fx + (O.z - s.z) * fz;
      expect(ahead, `seed ${seed}`).toBeGreaterThan(280);
      // Nothing solid down the lane, past the Old Man and on.
      let close = 0;
      let n = 0;
      for (let d = 0; d < ahead + 150; d += 3) {
        const x = s.x + fx * d;
        const z = s.z + fz * d;
        expect(l.solidTop(x, 16, z, 3), `seed ${seed} at ${d}`).toBe(-Infinity);
        n++;
        if (l.coast(x, z) > -70) close++;
      }
      // A stone's throw off the wall nearly the whole way: the cliffs in sight on the left.
      expect(close / n, `seed ${seed}`).toBeGreaterThan(0.75);
      // The Old Man stands in the sea before a high wall, tall; the tower on the cliff top.
      expect(l.coast(O.x, O.z)).toBeLessThan(-30);
      expect(O.top).toBeGreaterThan(60);
      const p = { x: O.x, z: O.z };
      for (let k = 0; k < 8; k++) l.toShore(p.x, p.z, p);
      expect(l.cliffH(p.x, p.z), `seed ${seed}`).toBeGreaterThan(120);
      expect(l.coast(l.tower.x, l.tower.z)).toBeGreaterThan(10);
      expect(l.tower.y0).toBeGreaterThan(100);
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

  it('keeps the plateau smooth: no needles of rock standing out of the fields', () => {
    // The shore distance leaps where the noise's gradient vanishes inland; nothing in the land
    // may follow it point by point. (The face's own ribs jut a few metres: off the plateau.)
    let n = 0;
    for (let z = -1500; z <= 1500; z += 9)
      for (let x = -1500; x <= 1500; x += 9) {
        const y = L.height(x, z);
        if (y < 20 || L.coast(x, z) < 30) continue;
        const m = Math.max(
          L.height(x + 3, z),
          L.height(x - 3, z),
          L.height(x, z + 3),
          L.height(x, z - 3),
        );
        if (y - m > 3) n++;
      }
    expect(n).toBeLessThanOrEqual(1);
  });

  it('stands a few stacks close under the high walls, never out in open sea', () => {
    const ss = stacksAround(L, L.spawn.x, L.spawn.z, 3000);
    expect(ss.length).toBeGreaterThan(2);
    expect(ss.length).toBeLessThan(40);
    const p = { x: 0, z: 0 };
    for (const st of ss) {
      expect(L.coast(st.x, st.z)).toBeLessThan(-20);
      expect(L.coast(st.x, st.z)).toBeGreaterThan(-200);
      expect(L.nearRun(st.x, st.z, st.r + 6)).toBe(false);
      p.x = st.x;
      p.z = st.z;
      for (let k = 0; k < 8; k++) L.toShore(p.x, p.z, p);
      expect(L.cliffH(p.x, p.z)).toBeGreaterThan(Config.coast.stackCliff * 0.8);
      expect(st.top).toBeLessThan(125);
    }
  });

  it('tapers every stack silhouette from a flared foot to a narrower top', () => {
    for (let s = 0; s < STACK_SHAPES.length; s++) {
      expect(stackProfile(s, 0)).toBeGreaterThan(1);
      expect(stackProfile(s, 1)).toBeLessThan(1);
    }
  });

  it('pushes a point out of a stack: sideways off its end and its side, up on the top', () => {
    const st = stacksAround(L, L.spawn.x, L.spawn.z, 3000).find((q) => q.top > 30) ?? L.oldMan;
    const n = { x: 0, y: 0, z: 0 };
    const mid = st.y0 + (st.top - st.y0) * 0.4;
    const r = L.stackR(st, mid);
    // Its length runs along its yaw: just inside the end.
    const ax = Math.sin(st.yaw);
    const az = Math.cos(st.yaw);
    const end = { x: st.x + ax * (r - 1), y: mid, z: st.z + az * (r - 1) };
    expect(L.pushPoint(end, 1, n)).toBeGreaterThan(0);
    expect(n.x * ax + n.z * az).toBeGreaterThan(0.9);
    // Its side, across: the slab is narrower that way.
    const bx = Math.cos(st.yaw);
    const bz = -Math.sin(st.yaw);
    const w = r * st.sq;
    const side = { x: st.x + bx * (w - 1), y: mid, z: st.z + bz * (w - 1) };
    expect(L.pushPoint(side, 1, n)).toBeGreaterThan(0);
    expect(n.x * bx + n.z * bz).toBeGreaterThan(0.9);
    expect(Math.hypot(side.x - st.x, side.z - st.z)).toBeLessThan(w + 3);
    const top = { x: st.x, y: st.top - 0.5, z: st.z };
    L.pushPoint(top, 1, n);
    expect(n.y).toBe(1);
    expect(top.y).toBeGreaterThanOrEqual(st.top);
  });

  it('stands the tower solid on the cliff top', () => {
    const T = L.tower;
    const n = { x: 0, y: 0, z: 0 };
    const q = { x: T.x + T.r - 0.5, y: T.y0 + 4, z: T.z };
    expect(L.pushPoint(q, 1, n)).toBeGreaterThan(0);
    expect(n.x).toBeGreaterThan(0.9);
    expect(L.solidTop(T.x, T.y0 + 5, T.z, 0)).toBeGreaterThan(T.y0 + 5);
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
