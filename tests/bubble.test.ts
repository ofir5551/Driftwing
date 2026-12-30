import { describe, expect, it } from 'vitest';
import { Bird } from '../src/player/Bird';
import { Bubble } from '../src/player/Bubble';
import { SPECIES } from '../src/player/Species';

const DT = 1 / 60;

describe("the bubble round a bird's head", () => {
  it('holds the whole head, bill and all, whatever the species', () => {
    for (const { id, shape } of SPECIES) {
      const { mesh } = new Bubble(shape.head);
      const { skull, bill } = shape.head;
      const inside = (y: number, z: number): number =>
        Math.hypot((y - mesh.position.y) / mesh.scale.y, (z - mesh.position.z) / mesh.scale.z);
      expect(inside(bill.pos[1], bill.pos[2] + bill.length / 2), id).toBeLessThan(1);
      expect(inside(0, skull.z - skull.r * skull.scale[2]), id).toBeLessThan(1);
      expect(inside(skull.r * skull.scale[1], skull.z), id).toBeLessThan(1);
    }
  });

  it('bursts as the bird leaves the water and gathers again, wobbling, as it comes back', () => {
    const b = new Bubble(SPECIES[0].shape.head);
    const rest = b.mesh.scale.x;
    let t = 0;
    const run = (seconds: number, under: boolean, each?: () => void): void => {
      for (let i = 0; i < seconds * 60; i++) {
        b.update(DT, (t += DT), under, 9, 1);
        each?.();
      }
    };
    run(2, true);
    expect(b.mesh.visible).toBe(true);
    expect(b.mesh.scale.x).toBeCloseTo(rest, 2);
    run(0.3, false);
    expect(b.mesh.visible).toBe(false);
    let most = 0;
    run(3, true, () => (most = Math.max(most, b.mesh.scale.x)));
    expect(b.mesh.visible).toBe(true);
    expect(most).toBeGreaterThan(rest * 1.1);
    expect(most).toBeLessThan(rest * 2);
    expect(b.mesh.scale.x).toBeCloseTo(rest, 2);
  });

  it('trembles at a stroke of the wings, and settles', () => {
    const b = new Bubble(SPECIES[0].shape.head);
    const rest = b.mesh.scale.z;
    let most = 0;
    for (let i = 0; i < 240; i++) {
      b.update(DT, i * DT, true, i * DT, 1);
      most = Math.max(most, Math.abs(b.mesh.scale.z / rest - 1));
    }
    expect(most).toBeGreaterThan(0.03);
    expect(Math.abs(b.mesh.scale.z / rest - 1)).toBeLessThan(0.01);
  });

  it('is worn under the sea only, and kept through a change of species', () => {
    const bird = new Bird(SPECIES[0].shape);
    const worn = (): number => {
      let n = 0;
      bird.root.traverse((o) => (n += o.name === 'bubble' ? 1 : 0));
      return n;
    };
    expect(worn()).toBe(0);
    bird.setUndersea(true);
    bird.setShape(SPECIES[1].shape);
    expect(worn()).toBe(1);
    bird.setUndersea(false);
    expect(worn()).toBe(0);
  });
});
