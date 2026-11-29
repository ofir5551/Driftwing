import { describe, expect, it } from 'vitest';
import { Config } from '../src/core/Config';
import { angleDelta, clamp } from '../src/core/math';
import { createFlightState, stepFlight, type FlightEnv } from '../src/player/FlightModel';
import { thermalRadius } from '../src/world/Thermals';
import { Wisps, type ThermalSpot } from '../src/world/Wisps';

// A flat meadow with one column ahead of the bird and a little to the side.
const GROUND = 5;
const COL: ThermalSpot = {
  x: 40,
  z: 330,
  r: 26,
  base: GROUND,
  top: GROUND + Config.thermals.height,
};
const near = (x: number, z: number, radius: number): ThermalSpot | null =>
  Math.hypot(x - COL.x, z - COL.z) < radius ? COL : null;
const env: FlightEnv = {
  groundAt: () => GROUND,
  thermalAt: (x, y, z) => {
    if (y > COL.top) return 0;
    const rad = thermalRadius(COL.r, clamp((y - COL.base) / (COL.top - COL.base), 0, 1));
    return Math.hypot(x - COL.x, z - COL.z) < rad ? 1 : 0;
  },
};

/** The title bot (as tests/helpers) flying a meadow's ribbons for `seconds`. */
function fly(seed: number, seconds: number) {
  const s = createFlightState(0, 30, 0);
  const wisps = new Wisps(seed, () => GROUND, near);
  const inp = { steerX: 0, steerY: 0, flap: false };
  let launchedAt = -1;
  let top = 0;
  let high = 0;
  for (let i = 0; i < 60 * seconds; i++) {
    const t = wisps.nextTarget(s.x, s.z, s.yaw);
    if (t) {
      inp.steerX = clamp(-angleDelta(s.yaw, Math.atan2(t.x - s.x, t.z - s.z)) * 2.2, -1, 1);
      inp.steerY = clamp((t.y - s.y) * 0.08, -0.8, 0.8);
    }
    stepFlight(s, inp, env, 1 / 60);
    if (s.updrafted && launchedAt < 0) launchedAt = i / 60;
    top = Math.max(top, s.y);
    wisps.update(1 / 60, s.x, s.y, s.z, s.yaw, (w) => {
      if (w.y > GROUND + 50) high++;
    });
  }
  return { launchedAt, top, high };
}

describe('updraft ribbons', () => {
  it('lead the bird into a column and up the launch it gets', () => {
    let rode = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const r = fly(seed, 25);
      // Launched about 50 m up, gathering the wisps laid up the climb on the way. (A seed whose
      // ribbon passes the column by may still clip it; the bot then dives back to its wisps.)
      if (r.launchedAt > 0 && r.top > GROUND + 70 && r.high >= 8) rode++;
    }
    // Most ribbons that meet a column ahead take the bird into it and up its launch.
    expect(rode).toBeGreaterThanOrEqual(6);
  });
});
