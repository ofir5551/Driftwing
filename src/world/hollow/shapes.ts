import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash2 } from '../noise';
import { PART } from './paint';

const c = new THREE.Color();
const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

type V3 = readonly [number, number, number];

/** Builds a shape from simple ones, each with its colour and what it is (`PART`). */
class Shape {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(
    g: THREE.BufferGeometry,
    color: string,
    part: number = PART.plain,
    /** Shaded from the shape's foot (dark) to its top (light), by this much. */
    grade = 0,
  ): this {
    const x = g.index ? g.toNonIndexed() : g;
    x.deleteAttribute('uv');
    const P = x.getAttribute('position');
    const n = P.count;
    const col = new Float32Array(n * 3);
    c.set(color);
    x.computeBoundingBox();
    const { min, max } = x.boundingBox!;
    for (let k = 0; k < n; k++) {
      const t = (P.getY(k) - min.y) / (max.y - min.y || 1);
      const s = 1 + grade * (t * 1.5 - 1);
      col.set([c.r * s, c.g * s, c.b * s], k * 3);
    }
    x.setAttribute('color', new THREE.BufferAttribute(col, 3));
    x.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
    this.parts.push(x);
    return this;
  }

  /** A soft round mass: an icosahedron with the light running round it. */
  puff(
    x: number,
    y: number,
    z: number,
    r: number,
    color: string,
    part: number,
    detail = 0,
    sy = 1,
    grade = 0.4,
  ): this {
    const g = new THREE.IcosahedronGeometry(r, detail);
    const P = g.getAttribute('position');
    const N = new Float32Array(P.count * 3);
    for (let k = 0; k < P.count; k++) {
      // A little lumpy (coincident corners alike, so it stays closed).
      const h = hash2(
        Math.round(P.getX(k) * 64 + P.getY(k) * 640),
        Math.round(P.getZ(k) * 64) + 7,
        Math.round(x * 8 + y * 64),
      );
      const s = detail > 0 ? 0.9 + h * 0.22 : 1;
      const l = Math.hypot(P.getX(k), P.getY(k), P.getZ(k));
      N.set([P.getX(k) / l, P.getY(k) / l, P.getZ(k) / l], k * 3);
      P.setXYZ(k, P.getX(k) * s, P.getY(k) * s * sy, P.getZ(k) * s);
    }
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.translate(x, y, z);
    return this.add(g, color, part, grade);
  }

  stick(a: V3, b: V3, ra: number, rb: number, color: string, part = 0, sides = 5): this {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    const g = new THREE.CylinderGeometry(rb, ra, len, sides, 1, true).translate(0, len / 2, 0);
    m.compose(
      new THREE.Vector3(...a),
      q.setFromUnitVectors(UP, d.normalize()),
      new THREE.Vector3(1, 1, 1),
    );
    return this.add(g.applyMatrix4(m), color, part);
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, hex: string, part = 0) {
    return this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex, part);
  }

  cone(
    r: number,
    h: number,
    sides: number,
    x: number,
    y: number,
    z: number,
    hex: string,
    part = 0,
    grade = 0,
  ) {
    return this.add(
      new THREE.ConeGeometry(r, h, sides, 1, true).translate(x, y + h / 2, z),
      hex,
      part,
      grade,
    );
  }

  /** A gabled roof: ridge along x. */
  gable(w: number, h: number, d: number, y: number, hex: string, part = 0): this {
    const a = w / 2;
    const b = d / 2;
    const t = [
      [-a, 0, b, a, 0, b, a, h, 0],
      [-a, 0, b, a, h, 0, -a, h, 0],
      [a, 0, -b, -a, 0, -b, -a, h, 0],
      [a, 0, -b, -a, h, 0, a, h, 0],
      [a, 0, b, a, 0, -b, a, h, 0],
      [-a, 0, -b, -a, 0, b, -a, h, 0],
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(t.flat(), 3));
    g.translate(0, y, 0);
    g.computeVertexNormals();
    return this.add(g, hex, part);
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts)!;
    for (const p of this.parts) p.dispose();
    return g;
  }
}

const BARK = '#6b4a33';
const LEAF = '#4f8f2e';
const WALL = '#f6ead2';
const STONE = '#cdbb9c';

/** Three drawings of a tree: close to, across the field, across the valley. */
export type Detail = 0 | 1 | 2;

const speck = (r: number, y: number, sy: number, hex: string): THREE.BufferGeometry => {
  const s = new Shape();
  const g = new THREE.OctahedronGeometry(r, 0);
  const P = g.getAttribute('position');
  const N = new Float32Array(P.count * 3);
  for (let k = 0; k < P.count; k++) N.set([P.getX(k) / r, P.getY(k) / r, P.getZ(k) / r], k * 3);
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.scale(1, sy, 1).translate(0, y, 0);
  return s.add(g, hex, PART.leaf, 0.4).build();
};

export function roundTree(d: Detail): THREE.BufferGeometry {
  if (d === 2) return speck(5, 5.6, 0.95, LEAF);
  const s = new Shape();
  if (d === 1) return s.puff(0, 5.8, 0, 4.3, LEAF, PART.leaf, 0, 1, 0.5).build();
  return s
    .stick([0, 0, 0], [0.2, 4.4, 0], 0.5, 0.3, BARK)
    .puff(0, 6.3, 0, 3.4, LEAF, PART.leaf, 2, 0.92, 0.5)
    .puff(2, 4.8, 0.9, 2.3, LEAF, PART.leaf, 1, 0.9, 0.5)
    .puff(-1.9, 5, -0.8, 2.4, LEAF, PART.leaf, 1, 0.9, 0.5)
    .puff(-0.3, 4.7, 2.1, 2.1, LEAF, PART.leaf, 1, 0.9, 0.5)
    .build();
}

export function poplar(d: Detail): THREE.BufferGeometry {
  const hex = '#3f8038';
  if (d === 2) return speck(2, 7.5, 3.6, hex);
  const s = new Shape();
  if (d === 1) return s.puff(0, 7.6, 0, 1.9, hex, PART.leaf, 0, 3.6, 0.5).build();
  return s
    .stick([0, 0, 0], [0, 3, 0], 0.34, 0.24, BARK)
    .puff(0, 7.9, 0, 1.75, hex, PART.leaf, 1, 3.5, 0.5)
    .build();
}

export function fruitTree(d: Detail): THREE.BufferGeometry {
  const hex = '#6aa23a';
  if (d === 2) return speck(3.4, 3.7, 0.8, hex);
  const s = new Shape();
  if (d === 1) return s.puff(0, 3.8, 0, 3, hex, PART.leaf, 0, 0.8, 0.5).build();
  s.stick([0, 0, 0], [0.3, 2.6, 0], 0.32, 0.22, BARK);
  s.puff(0.2, 4.1, 0, 2.5, hex, PART.leaf, 1, 0.8, 0.5);
  s.puff(1.5, 3.4, 1, 1.5, hex, PART.leaf, 0, 0.85, 0.5);
  s.puff(-1.5, 3.5, -0.6, 1.6, hex, PART.leaf, 0, 0.85, 0.5);
  return s.build();
}

export function fir(d: Detail): THREE.BufferGeometry {
  const hex = '#2f6b45';
  if (d === 2) return speck(2.7, 5.4, 2, hex);
  const s = new Shape();
  if (d === 1) return s.cone(2.9, 9.6, 5, 0, 1, 0, hex, PART.leaf, 0.35).build();
  return s
    .stick([0, 0, 0], [0, 2, 0], 0.34, 0.3, BARK)
    .cone(3, 4.4, 8, 0, 1.2, 0, hex, PART.leaf, 0.35)
    .cone(2.3, 4, 8, 0, 3.9, 0, hex, PART.leaf, 0.35)
    .cone(1.5, 3.6, 8, 0, 6.5, 0, hex, PART.leaf, 0.35)
    .build();
}

/** A cottage facing +z: white walls, a tall coloured roof, windows that light up. */
export function cottage(): THREE.BufferGeometry {
  return new Shape()
    .box(7.4, 4.4, 5.6, 0, 1.7, 0, WALL)
    .gable(8.6, 3.9, 7, 3.8, '#ffffff', PART.hue)
    .box(0.9, 2.6, 0.9, 2.2, 6.6, -0.9, '#b98f72')
    .box(1.1, 2.1, 0.2, 0, 1, 2.85, '#6d4630')
    .box(1.1, 1.1, 0.2, -2.3, 2.1, 2.85, '#a8c4cf', PART.lamp)
    .box(1.1, 1.1, 0.2, 2.3, 2.1, 2.85, '#a8c4cf', PART.lamp)
    .box(1.1, 1.1, 0.2, 0, 2.1, -2.85, '#a8c4cf', PART.lamp)
    .box(0.2, 1.1, 1.1, 3.75, 2.1, 0, '#a8c4cf', PART.lamp)
    .box(0.2, 1.1, 1.1, -3.75, 2.1, 0, '#a8c4cf', PART.lamp)
    .box(1.3, 0.3, 0.4, -2.3, 1.35, 3, '#ff7aa0', PART.petal)
    .box(1.3, 0.3, 0.4, 2.3, 1.35, 3, '#ff7aa0', PART.petal)
    .build();
}

/** The bell tower where two rivers meet. */
export function bellTower(): THREE.BufferGeometry {
  const s = new Shape()
    .box(6.6, 3, 6.6, 0, 0.9, 0, STONE)
    .box(5.2, 15, 5.2, 0, 9, 0, WALL)
    .box(6, 0.7, 6, 0, 16.6, 0, STONE)
    .box(6, 0.7, 6, 0, 21.4, 0, STONE)
    .cone(5, 8.4, 4, 0, 21.7, 0, '#ffffff', PART.hue)
    .puff(0, 30.4, 0, 0.55, '#ffd27a', PART.lamp, 0, 1, 0)
    .puff(0, 18.6, 0, 1.3, '#e0a94a', PART.lamp, 0, 1.1, 0);
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const)
    s.box(0.8, 4.4, 0.8, x * 2.2, 19, z * 2.2, WALL);
  for (const [x, z] of [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ] as const)
    for (const y of [7, 12])
      s.box(x ? 0.2 : 1, 1.9, x ? 1 : 0.2, x * 2.65, y, z * 2.65, '#a8c4cf', PART.lamp);
  return s.build();
}

/** Where a mill's sails turn (its own frame). */
export const HUB = { y: 13.2, z: 3.6 };

export function mill(): THREE.BufferGeometry {
  return new Shape()
    .stick([0, -1, 0], [0, 12.4, 0], 4.1, 2.6, WALL, 0, 9)
    .cone(3.5, 3.9, 9, 0, 12.1, 0, '#ffffff', PART.hue)
    .stick([0, HUB.y, 1], [0, HUB.y, HUB.z + 0.3], 0.3, 0.3, BARK)
    .box(1.5, 2.6, 0.5, 0, 1.2, 3.8, '#6d4630')
    .box(1, 1.2, 0.4, 0, 6.6, 3.25, '#a8c4cf', PART.lamp)
    .box(0.4, 1.2, 1, 3.35, 5.2, 0, '#a8c4cf', PART.lamp)
    .box(0.4, 1.2, 1, -3.35, 5.2, 0, '#a8c4cf', PART.lamp)
    .build();
}

/** Four sails about the origin, in the plane of x and y. */
export function sails(): THREE.BufferGeometry {
  const s = new Shape();
  for (let k = 0; k < 4; k++) {
    const g = new THREE.PlaneGeometry(1.9, 7.4).translate(1.05, 5.1, 0.06);
    const p = new THREE.BoxGeometry(0.24, 9, 0.2).translate(0, 4.4, 0);
    s.add(g.rotateZ((k * Math.PI) / 2), '#fff6e2');
    s.add(p.rotateZ((k * Math.PI) / 2), BARK);
  }
  return s.build();
}

/** The great tree a village without a mill gathers under. */
export function greatTree(): THREE.BufferGeometry {
  const s = new Shape()
    .stick([0, -1, 0], [0.4, 9, 0.2], 1.7, 1.05, BARK, 0, 8)
    .stick([0.3, 7, 0], [6, 13, 2], 0.7, 0.4, BARK)
    .stick([0.3, 7.5, 0], [-5.4, 13.5, -2], 0.7, 0.4, BARK)
    .puff(0, 17.4, 0, 7.4, LEAF, PART.leaf, 2, 0.8, 0.5)
    .puff(6.4, 14, 2, 4.8, LEAF, PART.leaf, 1, 0.8, 0.5)
    .puff(-6.2, 14.4, -2.2, 5, LEAF, PART.leaf, 1, 0.8, 0.5)
    .puff(0.8, 13.6, 6, 4.3, LEAF, PART.leaf, 1, 0.8, 0.5)
    .puff(-1, 13.8, -6, 4.4, LEAF, PART.leaf, 1, 0.8, 0.5);
  // Paper lanterns hung from it.
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4;
    const r = 4 + (k % 3) * 2.2;
    s.puff(
      Math.sin(a) * r,
      8.6 + (k % 4) * 0.7,
      Math.cos(a) * r,
      0.5,
      '#ffc98a',
      PART.lamp,
      0,
      1.2,
      0,
    );
  }
  return s.build();
}

/** A bridge over a river along z (it spans x): three arches, `BRIDGE` m long. */
export const BRIDGE = 58;
export function bridge(): THREE.BufferGeometry {
  const s = new Shape();
  const top = (x: number): number => 3.4 + 2.6 * (1 - (x / (BRIDGE / 2)) ** 2);
  const n = 24;
  const P: number[] = [];
  const quad = (a: V3, b: V3, d: V3, e: V3): void => {
    P.push(...a, ...b, ...d, ...a, ...d, ...e);
  };
  const under = (x: number): number => {
    const w = 15;
    const u = (((x + w * 1.5) % w) + w) % w;
    const k = (u - w / 2) / (w / 2 - 1.4);
    return Math.abs(x) > w * 1.5 || Math.abs(k) >= 1 ? -5 : Math.sqrt(1 - k * k) * 4.4 - 1;
  };
  for (let k = 0; k < n * 2; k++) {
    const x0 = (k / (n * 2) - 0.5) * BRIDGE;
    const x1 = ((k + 1) / (n * 2) - 0.5) * BRIDGE;
    for (const z of [-2.6, 2.6]) {
      const a: V3 = [x0, Math.min(under(x0), top(x0) - 1), z];
      const b: V3 = [x1, Math.min(under(x1), top(x1) - 1), z];
      const d: V3 = [x1, top(x1) + 0.8, z];
      const e: V3 = [x0, top(x0) + 0.8, z];
      if (z > 0) quad(a, b, d, e);
      else quad(b, a, e, d);
    }
    quad([x0, top(x0), 2.6], [x1, top(x1), 2.6], [x1, top(x1), -2.6], [x0, top(x0), -2.6]);
    quad([x0, under(x0), -2.6], [x1, under(x1), -2.6], [x1, under(x1), 2.6], [x0, under(x0), 2.6]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  s.add(g, STONE);
  for (const x of [-14, 0, 14])
    for (const z of [-2.6, 2.6])
      s.puff(x, top(x) + 2.2, z, 0.42, '#ffd9a0', PART.lamp, 0, 1, 0).stick(
        [x, top(x), z],
        [x, top(x) + 2, z],
        0.1,
        0.1,
        BARK,
        0,
        3,
      );
  return s.build();
}

export function boat(): THREE.BufferGeometry {
  const s = new Shape();
  const hull = new THREE.BufferGeometry();
  const rim: V3[] = [];
  const keel: V3[] = [];
  for (let k = 0; k <= 6; k++) {
    const t = k / 6 - 0.5;
    const w = Math.sqrt(Math.max(0, 1 - (t * 2) ** 2)) * 1.15;
    rim.push([w, 0.75 + t * t * 1.6, t * 7.4]);
    keel.push([w * 0.45, -0.4 + t * t * 1.4, t * 6]);
  }
  const P: number[] = [];
  for (let k = 0; k < 6; k++)
    for (const sd of [1, -1]) {
      const f = ([x, y, z]: V3): V3 => [x * sd, y, z];
      const [a, b, d, e] = [f(rim[k]), f(rim[k + 1]), f(keel[k + 1]), f(keel[k])];
      P.push(...a, ...b, ...d, ...a, ...d, ...e);
    }
  hull.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  hull.computeVertexNormals();
  s.add(hull, '#8a5a3a');
  s.stick([0, 0, 0.5], [0, 6.6, 0.5], 0.13, 0.08, BARK, 0, 4);
  const sail = new THREE.BufferGeometry();
  sail.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 1.3, 0.4, 0, 6.4, 0.45, 0.7, 1.5, -3.1], 3),
  );
  sail.computeVertexNormals();
  s.add(sail, '#ffffff', PART.hue);
  s.puff(0, 1.5, 3.2, 0.32, '#ffd9a0', PART.lamp, 0, 1, 0);
  return s.build();
}

export function sheep(): THREE.BufferGeometry {
  return new Shape()
    .puff(0, 1, 0, 0.85, '#fff8ea', 0, 0, 0.85, 0.25)
    .puff(0, 1.35, 0.95, 0.36, '#4a3b34', 0, 0, 1, 0)
    .box(0.9, 0.7, 1.1, 0, 0.35, 0, '#54443c')
    .build();
}

export function stook(): THREE.BufferGeometry {
  return new Shape()
    .cone(1.3, 2.6, 6, 0, 0, 0, '#e8b84e', 0, 0.3)
    .cone(0.7, 0.9, 6, 0, 2.9, 0, '#f2cd6a', 0, 0.2)
    .build();
}

/** A bank of cloud, flat below. */
export function cloud(): THREE.BufferGeometry {
  const s = new Shape();
  for (const [x, y, z, r] of [
    [0, 3, 0, 15],
    [15, 1, 3, 10.5],
    [-15, 1, -3, 11.5],
    [5, 1, 10, 9],
    [-6, 1, -10, 9],
    [26, -1, 0, 6.5],
    [-26, -1, 1, 6.5],
  ] as const)
    s.puff(x, y, z, r, '#cfd4dc', PART.cloud, 1, 0.62, 0.16);
  return s.build();
}

/** A kite flying into the wind along -x, its tail behind it. */
export function kite(): THREE.BufferGeometry {
  const s = new Shape();
  const f = (v: number[], hex: string, part: number): void => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    s.add(g, hex, part);
  };
  f(
    [0, 3.4, 0, -2.3, 0.6, 0, 0, 0.6, 0.5, 0, -3.6, 0, 2.3, 0.6, 0, 0, 0.6, 0.5],
    '#ffffff',
    PART.hue,
  );
  f([0, 3.4, 0, 0, 0.6, 0.5, 2.3, 0.6, 0, 0, -3.6, 0, 0, 0.6, 0.5, -2.3, 0.6, 0], '#fff3d6', 0);
  for (let k = 0; k < 5; k++) {
    const y = -4.6 - k * 1.5;
    const x = Math.sin(k * 1.3) * 0.7;
    f(
      [
        x,
        y,
        0,
        x - 0.8,
        y + 0.5,
        0,
        x - 0.8,
        y - 0.5,
        0,
        x,
        y,
        0,
        x + 0.8,
        y - 0.5,
        0,
        x + 0.8,
        y + 0.5,
        0,
      ],
      '#ffffff',
      PART.hue,
    );
  }
  return s.build();
}

/** A kite's line: 1 m up, hair thin. */
export function line(): THREE.BufferGeometry {
  return new Shape().stick([0, 0, 0], [0, 1, 0], 0.045, 0.045, '#fff8ea', 0, 3).build();
}

export function tuft(): THREE.BufferGeometry {
  const P: number[] = [];
  for (let k = 0; k < 7; k++) {
    const a = k * 2.4;
    const r = 0.16 + (k % 3) * 0.16;
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const h = 0.55 + (k % 4) * 0.16;
    const w = 0.07;
    P.push(
      x - Math.cos(a) * w,
      0,
      z + Math.sin(a) * w,
      x + Math.cos(a) * w,
      0,
      z - Math.sin(a) * w,
    );
    P.push(x * 2.1, h, z * 2.1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  // (Lit like the ground they stand on.)
  const N = new Float32Array(P.length);
  for (let k = 1; k < N.length; k += 3) N[k] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  return new Shape().add(g, '#7fa03a', PART.leaf, 0.3).build();
}

/** Flowers that are only there after the rain. */
export function flowers(): THREE.BufferGeometry {
  const s = new Shape();
  for (let k = 0; k < 7; k++) {
    const a = k * 2.4;
    const r = 0.25 + (k % 4) * 0.28;
    const h = 0.55 + (k % 3) * 0.24;
    const g = new THREE.CircleGeometry(0.3, 5).rotateX(-Math.PI / 2 + 0.3);
    s.add(g.rotateY(a).translate(Math.sin(a) * r, h, Math.cos(a) * r), '#ffffff', PART.petal);
    const t = new THREE.PlaneGeometry(0.05, h).translate(Math.sin(a) * r, h / 2, Math.cos(a) * r);
    s.add(t, '#5f9a3a', PART.leaf);
  }
  return s.build();
}
