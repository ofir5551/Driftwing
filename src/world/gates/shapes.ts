import * as THREE from 'three';
import { hash2 } from '../noise';
import { Shape, type V3 } from '../Shape';
import { TERRACE } from './GatesLayout';
import { PART } from './paint';

const BARK = '#6b4a33';
const WHITE = '#ffffff';
const STONE = '#b9ad98';

/** Two drawings of a thing: close to, and across the valley. */
export type Near = boolean;

/** A fan of leaves or fronds: each a bent strip from the middle outward. */
function fronds(
  s: Shape,
  at: V3,
  n: number,
  long: number,
  wide: number,
  rise: number,
  droop: number,
  hex: string,
  turn = 0,
  /** Joints along each. */
  steps = 3,
): void {
  for (let k = 0; k < n; k++) {
    const a = turn + (k / n) * Math.PI * 2 + (hash2(k, 5, Math.round(at[0] * 9)) - 0.5) * 0.4;
    const l = long * (0.85 + 0.3 * hash2(k, 9, 3));
    const P: number[] = [];
    const pt = (t: number, side: number): V3 => {
      const w = wide * (t < 0.3 ? 0.35 + t * 2.1 : (1 - t) * 1.35 + 0.05) * side;
      const r = l * t;
      const y = at[1] + rise * t * 2 - droop * t * t * 2 - Math.abs(side) * 0.18 * wide;
      return [
        at[0] + Math.sin(a) * r + Math.cos(a) * w,
        y,
        at[2] + Math.cos(a) * r - Math.sin(a) * w,
      ];
    };
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      for (const e of [-1, 1]) {
        const a0 = pt(t0, 0);
        const b0 = pt(t0, e);
        const a1 = pt(t1, 0);
        const b1 = pt(t1, e);
        if (e > 0) P.push(...a0, ...b0, ...a1, ...a1, ...b0, ...b1);
        else P.push(...a0, ...a1, ...b0, ...a1, ...b1, ...b0);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.computeVertexNormals();
    s.add(g, hex, PART.leaf, 0.2);
  }
}

/** A mushroom's cap: a dome with a glowing underside, spots on top. */
function cap(
  s: Shape,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  hex: string,
  sides: number,
  spots: number,
  part: number = PART.leaf,
): void {
  const far = [
    [0.001, h],
    [r * 0.72, h * 0.72],
    [r, 0],
  ];
  const fine = [
    [0.001, h],
    [r * 0.42, h * 0.93],
    [r * 0.78, h * 0.62],
    [r, 0.1 * h],
    [r * 0.97, -0.06 * h],
  ];
  const pts = (sides < 8 ? far : fine).map((p) => new THREE.Vector2(p[0], p[1]));
  s.add(new THREE.LatheGeometry(pts.reverse(), sides).translate(x, y, z), hex, part, 0.3);
  // Gills: a shallow cone underneath, lit from within.
  const gill = [
    new THREE.Vector2(r * 0.97, -0.06 * h),
    new THREE.Vector2(r * 0.1, h * 0.14),
  ].reverse();
  s.add(new THREE.LatheGeometry(gill, sides).translate(x, y, z), '#58e6ff', PART.glow);
  for (let k = 0; k < spots; k++) {
    const a = k * 2.4;
    const t = 0.25 + 0.5 * ((k * 0.37) % 1);
    const yy = h * Math.sqrt(Math.max(0, 1 - t * t * 0.95));
    s.puff(
      x + Math.sin(a) * r * t,
      y + yy * 0.97,
      z + Math.cos(a) * r * t,
      r * (0.07 + 0.05 * ((k * 0.61) % 1)),
      '#ffd0f4',
      PART.glow,
      0,
      0.6,
      0,
    );
  }
}

/** The broad tree of a spot, in each world: a round oak, a palm, a great mushroom, a fir. */
export const broad: readonly ((near: Near) => THREE.BufferGeometry)[] = [
  (near) => {
    const s = new Shape();
    const L = '#5c9c2c';
    if (!near)
      return s
        .puff(0, 6, 0, 4.1, L, PART.leaf, 0, 0.95, 0.5)
        .puff(1.8, 4.4, 1, 2.6, L, PART.leaf, 0, 0.9, 0.5)
        .build();
    return s
      .stick([0, -0.4, 0], [0.2, 4.4, 0], 0.55, 0.32, BARK)
      .puff(0, 6.6, 0, 3.5, L, PART.leaf, 1, 0.92, 0.5)
      .puff(2.3, 5, 0.9, 2.4, L, PART.leaf, 1, 0.9, 0.5)
      .puff(-2.1, 5.2, -0.8, 2.5, L, PART.leaf, 1, 0.9, 0.5)
      .puff(-0.3, 4.9, 2.3, 2.2, '#6eae34', PART.leaf, 1, 0.9, 0.5)
      .puff(0.5, 4.8, -2.3, 2.1, L, PART.leaf, 0, 0.9, 0.5)
      .build();
  },
  (near) => {
    const s = new Shape();
    const T: V3[] = [
      [0, -0.5, 0],
      [0.5, 3, 0.2],
      [1.5, 6, 0.5],
      [3, 8.8, 0.9],
    ];
    const sides = near ? 6 : 3;
    for (let k = 0; k < (near ? 3 : 1); k++)
      s.stick(T[k], near ? T[k + 1] : T[3], 0.42 - k * 0.06, 0.36 - k * 0.06, '#a98a62', 0, sides);
    if (near) {
      fronds(s, T[3], 9, 4.6, 0.62, 0.9, 1.6, '#4f9c34', 0);
      fronds(s, T[3], 5, 3.4, 0.5, 1.5, 0.9, '#74b840', 0.5);
      s.puff(3.3, 8.3, 1.1, 0.38, '#8a5a30', PART.plain, 0, 1, 0).puff(
        2.7,
        8.3,
        1.2,
        0.34,
        '#8a5a30',
        PART.plain,
        0,
        1,
        0,
      );
    } else fronds(s, T[3], 5, 4.5, 0.95, 0.9, 1.6, '#4f9c34', 0, 2);
    return s.build();
  },
  (near) => {
    const s = new Shape();
    s.stick([0, -0.6, 0], [0.5, 10.4, 0.2], 1.15, 0.62, '#d9c6ee', 0, near ? 9 : 4);
    cap(s, 0.5, 9.8, 0.2, 6.4, 4.6, '#d13f92', near ? 16 : 6, near ? 9 : 0);
    if (near) {
      s.stick([1.2, -0.4, 1.6], [2.5, 4, 2.8], 0.42, 0.28, '#d9c6ee', 0, 6);
      cap(s, 2.5, 3.7, 2.8, 2.3, 1.7, '#7a3fd0', 11, 4);
      // A frill round the stem.
      s.cone(1.9, 1, 9, 0.35, 7.1, 0.15, '#f2e6ff', PART.plain, 0.2);
    }
    return s.build();
  },
  (near) => {
    const s = new Shape();
    const L = '#3d6f5c';
    if (!near)
      return s
        .cone(3.3, 6.5, 5, 0, 0.8, 0, L, 1, 0.3)
        .cone(2.2, 5.6, 5, 0, 5, 0, L, 1, 0.3)
        .build();
    return s
      .stick([0, -0.4, 0], [0, 2, 0], 0.42, 0.36, BARK)
      .cone(3.6, 4.2, 9, 0, 1.1, 0, L, 1, 0.35)
      .cone(2.9, 3.8, 9, 0, 3.6, 0, L, 1, 0.35)
      .cone(2.2, 3.5, 8, 0, 6, 0, L, 1, 0.35)
      .cone(1.4, 3.1, 7, 0, 8.3, 0, L, 1, 0.35)
      .build();
  },
];

/** The slender tree of a spot: a poplar, a tall palm, a thin stalk of lights, a spire of a fir. */
export const slender: readonly ((near: Near) => THREE.BufferGeometry)[] = [
  (near) => {
    const s = new Shape();
    if (!near) return s.puff(0, 7.8, 0, 1.9, '#4a8a34', PART.leaf, 0, 3.7, 0.5).build();
    return s
      .stick([0, -0.4, 0], [0, 3, 0], 0.34, 0.24, BARK)
      .puff(0, 8, 0, 1.8, '#4a8a34', PART.leaf, 1, 3.5, 0.5)
      .puff(0.6, 5, 0.4, 1.2, '#5a9a3c', PART.leaf, 0, 2.4, 0.5)
      .build();
  },
  (near) => {
    const s = new Shape();
    s.stick([0, -0.5, 0], [-0.9, 6, 0.3], 0.36, 0.28, '#b09068', 0, near ? 6 : 3);
    s.stick([-0.9, 6, 0.3], [-1.3, 12.2, 0.5], 0.28, 0.2, '#b09068', 0, near ? 6 : 3);
    fronds(
      s,
      [-1.3, 12.2, 0.5],
      near ? 9 : 5,
      3.7,
      near ? 0.5 : 0.9,
      0.9,
      1.9,
      '#5aa438',
      0.2,
      near ? 3 : 2,
    );
    return s.build();
  },
  (near) => {
    const s = new Shape();
    const n = near ? 3 : 1;
    for (let k = 0; k < n; k++) {
      const a = k * 2.3;
      const d = k === 0 ? 0 : 1.7;
      const h = 12 - k * 3.1;
      const x = Math.sin(a) * d;
      const z = Math.cos(a) * d;
      const tx = x * 2 + 0.3;
      s.stick([x, -0.4, z], [tx, h, z * 1.8], 0.3, 0.16, '#bfa8ea', 0, near ? 6 : 3);
      cap(s, tx, h - 0.3, z * 1.8, 1.9 - k * 0.3, 3, '#3d6fe0', near ? 10 : 5, near ? 3 : 0);
    }
    return s.build();
  },
  (near) => {
    const s = new Shape();
    const L = '#35665a';
    if (!near) return s.cone(2, 14, 5, 0, 0.6, 0, L, 1, 0.35).build();
    return s
      .stick([0, -0.4, 0], [0, 2, 0], 0.32, 0.28, BARK)
      .cone(2.1, 5, 8, 0, 1, 0, L, 1, 0.35)
      .cone(1.7, 4.8, 8, 0, 4.2, 0, L, 1, 0.35)
      .cone(1.2, 4.4, 7, 0, 7.6, 0, L, 1, 0.35)
      .cone(0.75, 3.8, 6, 0, 11, 0, L, 1, 0.35)
      .build();
  },
];

/** The low growth of a spot: a bush in flower, an agave, a ring of little caps, ice and stones. */
export const low: readonly (() => THREE.BufferGeometry)[] = [
  () => {
    const s = new Shape()
      .puff(0, 0.7, 0, 1.3, '#5f9a30', PART.leaf, 1, 0.8, 0.5)
      .puff(1, 0.5, 0.5, 0.9, '#6ea836', PART.leaf, 0, 0.8, 0.5);
    for (let k = 0; k < 6; k++) {
      const a = k * 2.4;
      const r = 0.6 + (k % 3) * 0.42;
      s.add(
        new THREE.OctahedronGeometry(0.26).translate(
          Math.sin(a) * r,
          1.72 - r * 0.45,
          Math.cos(a) * r,
        ),
        k % 2 ? '#ff6a8a' : '#fff0f4',
        PART.clean,
      );
    }
    return s.build();
  },
  () => {
    const s = new Shape();
    fronds(s, [0, 0, 0], 8, 2.1, 0.42, 1.5, 0.5, '#6fb08a', 0, 2);
    s.stick([0, 0, 0], [0.2, 3, 0], 0.08, 0.05, '#8aa05c', 0, 4);
    s.puff(0.2, 3.1, 0, 0.42, '#ff8a3c', PART.clean, 0, 1.5, 0);
    return s.build();
  },
  () => {
    const s = new Shape();
    for (let k = 0; k < 5; k++) {
      const a = k * 1.9;
      const r = 0.5 + (k % 3) * 0.55;
      const h = 0.9 + ((k * 0.37) % 1) * 1.5;
      s.stick(
        [Math.sin(a) * r, -0.1, Math.cos(a) * r],
        [Math.sin(a) * r * 1.25, h, Math.cos(a) * r * 1.25],
        0.11,
        0.07,
        '#d9c6ee',
        0,
        3,
      );
      s.add(
        new THREE.SphereGeometry(
          0.42 + 0.12 * (k % 2),
          6,
          2,
          0,
          Math.PI * 2,
          0,
          Math.PI / 2,
        ).translate(Math.sin(a) * r * 1.25, h - 0.08, Math.cos(a) * r * 1.25),
        k % 2 ? '#ff5cc8' : '#4ce0ff',
        PART.glow,
      );
    }
    return s.build();
  },
  () => {
    const s = new Shape().puff(0, 0.5, 0, 1.5, '#8f98ac', PART.plain, 0, 0.7, 0.3);
    for (const [x, z, h, t] of [
      [1.2, 0.4, 2.6, 0.5],
      [0.9, -0.6, 1.8, 0.8],
      [1.7, -0.1, 1.4, 1.2],
    ] as const)
      s.stick([x, -0.2, z], [x + t * 0.5, h, z + t * 0.2], 0.34, 0.03, '#8fd4f4', PART.clean, 5);
    return s.build();
  },
];

const panes = (s: Shape, w: number, d: number, y: number): Shape => {
  for (const [x, z] of [
    [-w * 0.3, d / 2],
    [w * 0.3, d / 2],
    [0, -d / 2],
  ] as const)
    s.box(1.1, 1.2, 0.2, x, y, z, '#8fb0c0', PART.lamp);
  return s
    .box(0.2, 1.2, 1.1, w / 2, y, 0, '#8fb0c0', PART.lamp)
    .box(0.2, 1.2, 1.1, -w / 2, y, 0, '#8fb0c0', PART.lamp);
};

/** A house of each world: a cottage, white walls over the sea, a toadstool, a log cabin. */
export const house: readonly (() => THREE.BufferGeometry)[] = [
  () =>
    panes(
      new Shape()
        .box(7.4, 5, 5.6, 0, 1.4, 0, '#f6ead2')
        .gable(8.6, 4, 7, 3.8, WHITE, PART.hue)
        .box(0.9, 2.6, 0.9, 2.2, 6.7, -0.9, '#b98f72')
        .box(1.2, 2.2, 0.2, 0, 1.1, 2.85, '#6d4630'),
      7.4,
      5.7,
      2.1,
    ).build(),
  () => {
    const s = new Shape()
      .box(6.6, 4.4, 6, 0, 2.4, 0, '#fdf8ee')
      .box(4, 3, 4, 3.6, 1.6, 1.6, '#fdf8ee')
      .box(7, 0.4, 6.4, 0, 4.7, 0, '#fdf8ee')
      .add(
        new THREE.SphereGeometry(2.5, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(
          -0.6,
          4.8,
          0,
        ),
        WHITE,
        PART.hue,
      )
      .box(1.2, 2.2, 0.2, 0, 1.4, 3.05, '#2a6cb8')
      .box(9.4, 0.35, 8, 0.8, 0.1, 0, '#c8a878');
    for (const x of [-3, 1, 4.6])
      for (const z of [-3.2, 3.2]) s.stick([x, -11, z], [x, 0.2, z], 0.26, 0.26, '#a8865c', 0, 5);
    return panes(s, 6.6, 6.1, 3).build();
  },
  () => {
    const s = new Shape().stick([0, -0.6, 0], [0, 4.8, 0], 3.1, 2.4, '#efe2fb', 0, 12);
    cap(s, 0, 4.3, 0, 5.4, 4.4, WHITE, 16, 9, PART.hue);
    s.box(1.4, 2.4, 0.5, 0, 1.1, 2.75, '#5a3a72');
    for (const a of [0.8, -0.8, 2.4, -2.4])
      s.add(
        new THREE.CylinderGeometry(0.62, 0.62, 0.3, 10)
          .rotateX(Math.PI / 2)
          .translate(0, 2.5, 2.72)
          .rotateY(a),
        '#ffdf9a',
        PART.lamp,
      );
    return s.box(0.8, 2, 0.8, 2, 8.3, 0.4, '#8a6aa8').build();
  },
  () => {
    const s = new Shape()
      .gable(9.4, 4.6, 7.6, 3.2, '#c8ccd8')
      .box(1.1, 2.9, 1.1, -2.4, 6.6, -0.8, '#7c7a86');
    for (let k = 0; k < 5; k++)
      s.box(
        7.9 - (k % 2) * 0.5,
        0.84,
        6.1 + (k % 2) * 0.3,
        0,
        0.1 + k * 0.84,
        0,
        k % 2 ? '#8a5a38' : '#794c2e',
        PART.clean,
      );
    return panes(s.box(1.3, 2.3, 0.2, 0, 1.2, 3.2, '#3f5c7c'), 7.9, 6.3, 2.2).build();
  },
];

/** Where a mill's sails turn (its own frame). */
export const HUB = { y: 13.2, z: 3.6 };

/** What stands over a village: a windmill, a lighthouse, a tower of caps, a fir hung with lights. */
export const tower: readonly (() => THREE.BufferGeometry)[] = [
  () =>
    new Shape()
      .stick([0, -1, 0], [0, 12.4, 0], 4.1, 2.6, '#f6ead2', 0, 12)
      .cone(3.5, 3.9, 12, 0, 12.1, 0, WHITE, PART.hue)
      .stick([0, HUB.y, 1], [0, HUB.y, HUB.z + 0.3], 0.3, 0.3, BARK)
      .box(1.5, 2.6, 0.5, 0, 1.2, 3.8, '#6d4630')
      .box(1, 1.2, 0.4, 0, 6.6, 3.25, '#a8c4cf', PART.lamp)
      .box(0.4, 1.2, 1, 3.35, 5.2, 0, '#a8c4cf', PART.lamp)
      .box(0.4, 1.2, 1, -3.35, 5.2, 0, '#a8c4cf', PART.lamp)
      .build(),
  () => {
    const s = new Shape().stick([0, -12, 0], [0, 1.4, 0], 6.4, 5.2, '#c9b694', 0, 12);
    for (let k = 0; k < 5; k++) {
      const a = 3 - k * 0.24;
      s.stick(
        [0, 1 + k * 3.6, 0],
        [0, 4.6 + k * 3.6, 0],
        a,
        a - 0.24,
        k % 2 ? '#e0483c' : '#fdf8ee',
        PART.clean,
        14,
      );
    }
    return s
      .stick([0, 19, 0], [0, 19.5, 0], 2.7, 2.7, '#fdf8ee', 0, 14)
      .stick([0, 19.5, 0], [0, 21.8, 0], 1.3, 1.3, '#ffe9a8', PART.lamp, 10)
      .cone(1.9, 1.8, 12, 0, 21.8, 0, '#e0483c', PART.clean)
      .build();
  },
  () => {
    const s = new Shape().stick([0, -1, 0], [0.8, 21, 0.3], 2, 0.9, '#d9c6ee', 0, 10);
    cap(s, 0.8, 20.4, 0.3, 7, 5.4, '#c03aa0', 18, 11);
    cap(s, 0.55, 14.6, 0.2, 4.8, 2.4, '#5a48e0', 14, 6);
    cap(s, 0.3, 9, 0.1, 3.7, 1.9, '#2a8fd0', 12, 5);
    for (let k = 0; k < 7; k++) {
      const a = k * 0.9;
      s.puff(
        0.8 + Math.sin(a) * 5.4,
        18 - (k % 3) * 1.1,
        0.3 + Math.cos(a) * 5.4,
        0.42,
        '#ffd68a',
        PART.glow,
        0,
        1.2,
        0,
      );
    }
    return s.build();
  },
  () => {
    const s = new Shape().stick([0, -0.6, 0], [0, 3.4, 0], 0.8, 0.7, BARK, 0, 7);
    const L = '#2f6654';
    const tiers = [
      [6.6, 7, 2],
      [5.3, 6.4, 6],
      [4, 5.8, 10],
      [2.7, 5.2, 14],
      [1.5, 4.6, 18],
    ] as const;
    for (const [r, h, y] of tiers) s.cone(r, h, 11, 0, y, 0, L, 1, 0.35);
    const C = ['#ff6a4a', '#ffd24a', '#5ad0ff', '#ff7ad0', '#8aff8a'];
    let n = 0;
    for (const [r, , y] of tiers)
      for (let k = 0; k < Math.round(r * 1.9); k++) {
        const a = k * ((Math.PI * 2) / Math.round(r * 1.9)) + y;
        s.puff(
          Math.sin(a) * r * 0.97,
          y + 0.16 + (k % 2) * 0.3,
          Math.cos(a) * r * 0.97,
          0.34,
          C[n++ % C.length],
          PART.glow,
          0,
          1,
          0,
        );
      }
    return s.puff(0, 23.2, 0, 0.8, '#ffe08a', PART.glow, 0, 1.3, 0).build();
  },
];

/** Four sails about the origin, in the plane of x and y. */
export function sails(): THREE.BufferGeometry {
  const s = new Shape();
  for (let k = 0; k < 4; k++) {
    const g = new THREE.PlaneGeometry(1.9, 7.4).translate(1.05, 5.1, 0.06);
    const p = new THREE.BoxGeometry(0.24, 9, 0.2).translate(0, 4.4, 0);
    s.add(g.rotateZ((k * Math.PI) / 2), '#fff6e2', PART.clean);
    s.add(p.rotateZ((k * Math.PI) / 2), BARK, PART.clean);
  }
  return s.build();
}

export function sheep(): THREE.BufferGeometry {
  const s = new Shape()
    .puff(0, 1.15, 0, 0.9, '#fbf6ea', PART.clean, 1, 0.85, 0.25)
    .puff(0, 1.35, 0.9, 0.42, '#4a403c', PART.clean, 0, 1, 0);
  for (const x of [-0.4, 0.4])
    for (const z of [-0.45, 0.45])
      s.stick([x, 0, z], [x, 0.7, z], 0.1, 0.1, '#4a403c', PART.clean, 4);
  return s.build();
}

/** Under sail, heeling a little. */
export function sailboat(): THREE.BufferGeometry {
  const hull = new THREE.CylinderGeometry(1.25, 0.5, 1.3, 8, 1)
    .scale(1, 1, 3.1)
    .translate(0, 0.35, 0);
  const sail = (
    x0: number,
    z0: number,
    z1: number,
    h: number,
    lean: number,
  ): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    const p = [
      [0, 1.4, z0],
      [x0, 1.5, z1],
      [lean, h, z0 - 0.1],
    ];
    const mid = [x0 * 0.8 + 0.35, h * 0.42, (z0 + z1) / 2];
    const P = [p[0], p[1], mid, p[1], p[2], mid, p[2], p[0], mid].flat();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.computeVertexNormals();
    return g;
  };
  return new Shape()
    .add(hull, '#fdf6e6', PART.clean)
    .box(1.9, 0.14, 5.6, 0, 1, 0, '#b8824c', PART.clean)
    .stick([0, 0.8, 0.5], [0.2, 9.4, 0.4], 0.12, 0.08, '#b8824c', PART.clean, 5)
    .add(sail(0.9, 0.3, -3.4, 9.1, 0.2), WHITE, PART.hue)
    .add(sail(0.6, 0.7, 3.7, 7.6, 0.2), '#fff8ea', PART.clean)
    .build();
}

/** Nose along +z, for a leap about its own x axis. */
export function dolphin(): THREE.BufferGeometry {
  const s = new Shape()
    .puff(0, 0, 0, 0.72, '#4f7f9c', PART.clean, 1, 0.9, 0.5)
    .stick([0, 0, 0.2], [0, -0.1, 2.1], 0.66, 0.2, '#4f7f9c', PART.clean, 8)
    .stick([0, -0.1, 2], [0, -0.14, 2.7], 0.2, 0.08, '#6f9cb4', PART.clean, 6)
    .stick([0, 0, -0.1], [0, 0.1, -2.4], 0.68, 0.14, '#4f7f9c', PART.clean, 8);
  const fin = (P: number[]): void => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.computeVertexNormals();
    s.add(g, '#3f6a86', PART.clean);
  };
  fin([0, 0.55, 0.3, 0, 0.5, -0.6, 0, 1.25, -0.75]);
  fin([0, 0.1, -2.2, 1, 0.1, -3, 0, 0.1, -2.7]);
  fin([0, 0.1, -2.2, 0, 0.1, -2.7, -1, 0.1, -3]);
  fin([0.5, -0.2, 0.7, 1.4, -0.6, -0.1, 0.5, -0.2, 0.1]);
  fin([-0.5, -0.2, 0.7, -0.5, -0.2, 0.1, -1.4, -0.6, -0.1]);
  return s.build();
}

/** A drifting bell of light, trailing threads. */
export function floater(): THREE.BufferGeometry {
  const s = new Shape().add(
    new THREE.SphereGeometry(1.5, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.6),
    '#ff9ae4',
    PART.glow,
  );
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    s.stick(
      [Math.sin(a) * 0.9, -0.3, Math.cos(a) * 0.9],
      [Math.sin(a + 0.6) * 0.6, -3.4 - (k % 2), Math.cos(a + 0.6) * 0.6],
      0.07,
      0.02,
      '#7ae8ff',
      PART.glow,
      3,
    );
  }
  return s.puff(0, 0.1, 0, 0.5, '#fff0c0', PART.glow, 0, 1, 0).build();
}

export function reindeer(): THREE.BufferGeometry {
  const B = '#8a6a50';
  const s = new Shape()
    .puff(0, 1.75, 0, 0.72, B, PART.clean, 1, 0.9, 0.3)
    .puff(0, 1.8, -0.7, 0.62, B, PART.clean, 0, 0.9, 0.3)
    .stick([0, 1.9, 0.5], [0, 2.8, 1.2], 0.34, 0.24, '#cdbba6', PART.clean, 6)
    .stick([0, 2.9, 1.1], [0, 2.65, 1.85], 0.25, 0.14, B, PART.clean, 6)
    .puff(0, 2.64, 1.9, 0.12, '#d8483c', PART.clean, 0, 1, 0);
  for (const x of [-0.34, 0.34])
    for (const z of [-0.8, 0.45])
      s.stick([x, 0, z], [x, 1.4, z], 0.09, 0.15, '#6a4e3a', PART.clean, 4);
  for (const e of [-1, 1]) {
    s.stick([e * 0.12, 3.1, 1.1], [e * 0.75, 3.9, 0.7], 0.06, 0.04, '#d8c8ae', PART.clean, 3);
    s.stick([e * 0.75, 3.9, 0.7], [e * 0.7, 4.7, 1], 0.05, 0.02, '#d8c8ae', PART.clean, 3);
    s.stick([e * 0.45, 3.5, 0.9], [e * 0.4, 4.2, 1.3], 0.05, 0.02, '#d8c8ae', PART.clean, 3);
  }
  return s.build();
}

/** The ring itself, drawn for an opening of this radius (m) and scaled from it. */
export const RING_R = 30;
const STONES = 26;

/** A moon gate: a wheel of cut stones about a lip of light; the way on is +z. */
export function ring(): THREE.BufferGeometry {
  const s = new Shape();
  for (let k = 0; k < STONES; k++) {
    const key_ = k % (STONES / 2) === 0;
    const a0 = ((k - 0.5) / STONES) * Math.PI * 2 + 0.008;
    const a1 = ((k + 0.5) / STONES) * Math.PI * 2 - 0.008;
    const h = hash2(k, 3, 77);
    const ri = RING_R + 0.7;
    const ro = RING_R + 5 + h * 0.9 + (key_ ? 1.6 : 0);
    const d = 2.7 + hash2(k, 4, 77) * 0.35 + (key_ ? 0.6 : 0);
    const P: number[] = [];
    const at = (a: number, r: number, z: number): V3 => [Math.sin(a) * r, Math.cos(a) * r, z];
    const quad = (a: V3, b: V3, c: V3, e: V3): void => {
      P.push(...a, ...b, ...c, ...a, ...c, ...e);
    };
    // Eased edges: the outer corners are cut back, so each stone catches the light apart.
    const c = 0.55;
    const am = (a0 + a1) / 2;
    const arcs: [number, number][] = [
      [a0, am],
      [am, a1],
    ];
    for (const [p, q] of arcs) {
      quad(at(p, ro, -d + c), at(p, ro, d - c), at(q, ro, d - c), at(q, ro, -d + c));
      quad(at(p, ro, d - c), at(p, ro - c, d), at(q, ro - c, d), at(q, ro, d - c));
      quad(at(p, ro - c, -d), at(p, ro, -d + c), at(q, ro, -d + c), at(q, ro - c, -d));
      quad(at(p, ro - c, d), at(p, ri, d), at(q, ri, d), at(q, ro - c, d));
      quad(at(p, ri, -d), at(p, ro - c, -d), at(q, ro - c, -d), at(q, ri, -d));
      quad(at(p, ri, d), at(p, ri, -d), at(q, ri, -d), at(q, ri, d));
    }
    for (const [a, f] of [
      [a0, 1],
      [a1, -1],
    ] as const) {
      const q = [at(a, ri, -d), at(a, ri, d), at(a, ro - c, d), at(a, ro - c, -d)];
      if (f > 0) quad(q[0], q[1], q[2], q[3]);
      else quad(q[3], q[2], q[1], q[0]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.computeVertexNormals();
    s.add(g, h < 0.3 ? '#a89c88' : h < 0.7 ? STONE : '#cbc0ab');
    // A mark cut into every other stone, lit like the lip.
    if (k % 2 === 0)
      for (const z of [d + 0.02, -d - 0.02]) {
        const q = new THREE.CircleGeometry(key_ ? 1.15 : 0.55, key_ ? 12 : 4);
        if (z < 0) q.rotateY(Math.PI);
        s.add(q.translate(0, (ri + ro) / 2, z).rotateZ(-am), WHITE, PART.lip);
      }
  }
  // (The opening's edge lies inside this lip, so the seam between worlds is never bare.)
  s.add(new THREE.TorusGeometry(RING_R + 0.55, 0.75, 6, 72), WHITE, PART.lip);
  return s.build();
}

/** The round terrace under a ring: steps down to the grass, or to the sea. */
export function terrace(): THREE.BufferGeometry {
  const R = TERRACE.r;
  const T = TERRACE.top;
  const s = new Shape();
  const drum = (r: number, top: number, foot: number, hex: string): void => {
    s.add(
      new THREE.CylinderGeometry(r, r + 0.4, top - foot, 30, 1, true).translate(
        0,
        (top + foot) / 2,
        0,
      ),
      hex,
    );
    s.add(new THREE.CircleGeometry(r, 30).rotateX(-Math.PI / 2).translate(0, top, 0), hex);
  };
  drum(R, T, T - 1, '#c9bda8');
  drum(R + 2.4, T - 0.8, T - 2, '#b9ad98');
  drum(R + 4.8, T - 1.6, -17, '#a89c88');
  // Four lanterns on posts.
  for (const a of [0.62, -0.62, Math.PI - 0.62, Math.PI + 0.62]) {
    const x = Math.sin(a) * (R - 1.5);
    const z = Math.cos(a) * (R - 1.5);
    s.box(0.7, 1.7, 0.7, x, T + 0.8, z, '#a89c88')
      .box(1, 0.9, 1, x, T + 2, z, '#ffe2a8', PART.lamp)
      .cone(1, 0.8, 4, x, T + 2.4, z, '#8f8472');
  }
  return s.build();
}
