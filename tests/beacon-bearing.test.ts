import { describe, expect, it } from 'vitest';
import { Config } from '../src/core/Config';
import { BeaconBearing, halfFovX } from '../src/world/beaconBearing';

const HALF = halfFovX(60, 0.5); // an upright phone: a narrow view
const DT = 1 / 60;

/** Fly `seconds` with the beacon at bearing `deg` (0 ahead, +90 right), `dist` m off. */
function run(b: BeaconBearing, deg: number, seconds: number, dist = 1500, active = true): void {
  const a = (deg * Math.PI) / 180;
  for (let t = 0; t < seconds; t += DT) {
    b.update(DT, Math.sin(a) * dist, Math.cos(a) * dist, HALF, active);
  }
}

describe('BeaconBearing', () => {
  it('stays dark while the beacon is in view', () => {
    const b = new BeaconBearing();
    run(b, 0, 10);
    expect(b.strength).toBe(0);
    run(b, (HALF * 180) / Math.PI - 2, 10);
    expect(b.strength).toBe(0);
  });

  it('waits before it shows, so a sweeping turn never lights it', () => {
    const b = new BeaconBearing();
    run(b, 120, Config.destinations.hintDelay * 0.8);
    expect(b.strength).toBe(0);
    run(b, 0, 1);
    run(b, 120, Config.destinations.hintDelay * 0.8);
    expect(b.strength).toBe(0);
  });

  it('glows on the side the beacon lies, brighter the farther round it is', () => {
    const b = new BeaconBearing();
    run(b, 70, 6);
    expect(b.side).toBe(1);
    expect(b.strength).toBeGreaterThan(0.9);
    const side = b.glow;
    expect(side).toBeGreaterThan(Config.destinations.hintGlowMin);
    run(b, 170, 6);
    expect(b.glow).toBeGreaterThan(side + 0.3);
    run(b, 70, 6);
    expect(b.glow).toBeCloseTo(side, 2);
    const l = new BeaconBearing();
    run(l, -70, 6);
    expect(l.side).toBe(-1);
  });

  it('keeps its side for a beacon straight behind', () => {
    const b = new BeaconBearing();
    run(b, 175, 6);
    expect(b.side).toBe(1);
    run(b, -178, 2);
    expect(b.side).toBe(1);
    run(b, -120, 2);
    expect(b.side).toBe(-1);
  });

  it('holds on just inside the edge, then fades once the beacon is well in view', () => {
    const b = new BeaconBearing();
    run(b, 80, 6);
    const edge = (HALF * 180) / Math.PI;
    run(b, edge * 0.9, 0.5);
    expect(b.strength).toBeGreaterThan(0.3);
    run(b, 0, 4);
    expect(b.strength).toBeLessThan(0.01);
  });

  it('fades with no beacon, or right beside it', () => {
    const b = new BeaconBearing();
    run(b, 120, 6);
    run(b, 120, 4, 1500, false);
    expect(b.strength).toBeLessThan(0.01);
    const near = new BeaconBearing();
    run(near, 120, 6, Config.destinations.hintNear * 0.5);
    expect(near.strength).toBe(0);
  });
});
