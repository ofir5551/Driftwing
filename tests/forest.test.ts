import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Config } from '../src/core/Config';
import { ChunkManager } from '../src/world/ChunkManager';
import { TREE_STRIDE, Trees } from '../src/world/Trees';
import { hash2 } from '../src/world/noise';
import {
  cypressGeometry,
  mangroveGeometry,
  oakGeometry,
  palmGeometry,
} from '../src/world/bayou/trees';

/** A wood of `n` trees of two types within 700 m of (300, -200). */
function wood(n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = hash2(i, 1, 5) * Math.PI * 2;
    const r = Math.sqrt(hash2(i, 2, 5)) * 700;
    out.push(i % 2, 300 + Math.sin(a) * r, hash2(i, 3, 5) * 9, -200 + Math.cos(a) * r);
    out.push(0.5 + hash2(i, 4, 5), hash2(i, 5, 5) * 7, hash2(i, 6, 5));
  }
  return out;
}

const box = () => new THREE.BoxGeometry(2, 10, 2).translate(0, 5, 0);
const forest = (slices: number) => {
  const shapes = () => [box(), box()].map((g) => g.toNonIndexed());
  return new Trees(6000, shapes(), shapes(), shapes(), [], { slices });
};
const drawn = (t: Trees) =>
  t.group.children.filter(
    (o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && /^tree/.test(o.name),
  );
/** Every instance drawn, as text, so two forests can be compared whatever their meshes. */
function instances(t: Trees): string[] {
  const m = new THREE.Matrix4();
  const out: string[] = [];
  for (const mesh of drawn(t))
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      out.push(`${mesh.name} ${m.elements.map((v) => v.toFixed(3)).join(' ')}`);
    }
  return out.sort();
}

describe('a forest', () => {
  const list = wood(3000);

  it('places each tree by its record: turned about its trunk, scaled, taller by its tint', () => {
    const t = forest(1);
    t.rebuild([list.slice(0, TREE_STRIDE)], 300, -200, 2000, 0, 0);
    const got = new THREE.Matrix4();
    drawn(t)[0].getMatrixAt(0, got);
    const [, x, y, z, s, yaw, tint] = list;
    const want = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(s, s * (0.9 + tint * 0.3), s),
    );
    got.elements.forEach((v, i) => expect(v).toBeCloseTo(want.elements[i], 3));
  });

  it('draws the very same trees sliced as whole, each slice within its bounds', () => {
    const whole = forest(1);
    const sliced = forest(12);
    for (const t of [whole, sliced]) t.rebuild([list], 300, -200, 650, 200, 330);
    expect(instances(sliced)).toEqual(instances(whole));
    expect(instances(sliced).length).toBeGreaterThan(2000); // so the slices had to grow
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    for (const mesh of drawn(sliced)) {
      expect(mesh.frustumCulled).toBe(true);
      const b = new THREE.Box3().setFromBufferAttribute(
        mesh.geometry.getAttribute('position') as THREE.BufferAttribute,
      );
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        for (const p of [b.min, b.max])
          expect(mesh.boundingSphere!.containsPoint(v.copy(p).applyMatrix4(m))).toBe(true);
      }
    }
  });
});

describe('bayou trees', () => {
  it('keep their silhouette at every detail, for fewer triangles', () => {
    for (const make of [cypressGeometry, oakGeometry, mangroveGeometry, palmGeometry]) {
      const [far, mid, near] = [0, 1, 2].map((d) => {
        const g = make(d, 3);
        g.computeBoundingBox();
        return { size: g.boundingBox!, tris: g.getAttribute('position').count / 3 };
      });
      expect(far.tris).toBeLessThan(mid.tris * 0.75);
      expect(mid.tris).toBeLessThan(near.tris);
      // Mid and distant are one outline; the near crown's sprigs stand out of it by up to ~2 m.
      const alike = (a: typeof far, b: typeof far, slack: number) => {
        expect(Math.abs(a.size.max.y - b.size.max.y), make.name).toBeLessThan(0.9);
        for (const k of ['x', 'z'] as const)
          for (const end of ['min', 'max'] as const)
            expect(Math.abs(a.size[end][k] - b.size[end][k]), make.name).toBeLessThan(slack);
      };
      alike(far, mid, 1.2);
      alike(mid, near, 2.2);
    }
  });
});

describe('decor refresh', () => {
  const flown = (refresh?: () => number) => {
    let refills = 0;
    const chunks = new ChunkManager<null>(
      { height: () => 0, forest: () => 0, tint: () => 0 },
      {
        decor: { group: new THREE.Group(), scatter: () => null, rebuild: () => void refills++ },
        material: new THREE.MeshBasicMaterial(),
        refresh,
      },
    );
    chunks.prime(1, 1);
    refills = 0;
    // Across one chunk without leaving it.
    for (let x = 1; x < Config.world.chunkSize - 1; x += 2) chunks.update(x, 1, Infinity);
    chunks.dispose();
    return refills;
  };

  it('refills the decor every so many metres where a level asks, else only on new chunks', () => {
    expect(flown()).toBe(0);
    expect(flown(() => 60)).toBe(2);
  });
});
