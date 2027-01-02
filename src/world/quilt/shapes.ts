import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash2 } from '../noise';
import { LEAVES, YARN } from './palette';
import { PART } from './wool';

const c = new THREE.Color();
const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

/** Parts from here on are lamps (the crown's buttons; the month pegs, numbered). */
export const LAMP = 20;

/** Sews a shape together from simple ones, each with its colour and what it follows (`PART`). */
export class Sewing {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(
    g: THREE.BufferGeometry,
    color: string | number,
    part: number = PART.plain,
    at: readonly [number, number, number] = [0, 0, 0],
  ): this {
    const x = g.index ? g.toNonIndexed() : g;
    x.deleteAttribute('uv');
    const n = x.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    const own = new Float32Array(n * 4);
    // A number is a brightness: the colour itself is the part's own to choose.
    if (typeof color === 'number') c.setRGB(color, color > 1 ? 1 : 0, 0);
    else c.set(color);
    for (let k = 0; k < n; k++) {
      col.set([c.r, c.g, c.b], k * 3);
      own.set([at[0], at[1], at[2], part], k * 4);
    }
    x.setAttribute('color', new THREE.BufferAttribute(col, 3));
    x.setAttribute('aPart', new THREE.BufferAttribute(own, 4));
    this.parts.push(x);
    return this;
  }

  /** Gives the piece last sewn on a colour for every corner. */
  dye(col: number[]): this {
    const g = this.parts[this.parts.length - 1];
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return this;
  }

  /** A ball of wool (`sy`: how tall for its width). `other`: of the neighbouring wool. */
  ball(
    x: number,
    y: number,
    z: number,
    r: number,
    color: string | number,
    part: number,
    detail = 1,
    sy = 1,
    other = false,
  ): this {
    const g = smooth(new THREE.IcosahedronGeometry(r, detail));
    g.scale(1, sy, 1);
    g.translate(x, y, z);
    this.add(g, color, part, [x, y, z]);
    if (other) {
      const col = this.parts[this.parts.length - 1].getAttribute('color') as THREE.BufferAttribute;
      for (let k = 0; k < col.count; k++) col.setZ(k, 1);
    }
    return this;
  }

  /** A stick from a to b, `ra` thick at a and `rb` at b. */
  stick(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    ra: number,
    rb: number,
    color: string | number,
    part: number = PART.plain,
    sides = 5,
  ): this {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    const g = new THREE.CylinderGeometry(rb, ra, len, sides, 1, true);
    g.translate(0, len / 2, 0);
    m.compose(
      new THREE.Vector3(a[0], a[1], a[2]),
      q.setFromUnitVectors(UP, d.normalize()),
      new THREE.Vector3(1, 1, 1),
    );
    g.applyMatrix4(m);
    return this.add(g, color, part);
  }

  box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: string | number,
    part: number = PART.plain,
  ): this {
    return this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color, part);
  }

  /** Turned on a lathe from (radius, height) pairs. */
  lathe(
    rows: readonly (readonly [number, number])[],
    sides: number,
    color: string | number,
    part: number = PART.plain,
  ): this {
    return this.add(
      new THREE.LatheGeometry(
        rows.map(([r, y]) => new THREE.Vector2(r, y)),
        sides,
      ),
      color,
      part,
    );
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts)!;
    for (const p of this.parts) p.dispose();
    return g;
  }
}

/** An icosahedron's faces share no corners; a ball of wool wants the light to run round it. */
function smooth(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const n = new Float32Array(p.count * 3);
  for (let k = 0; k < p.count; k++) {
    const l = Math.hypot(p.getX(k), p.getY(k), p.getZ(k)) || 1;
    n.set([p.getX(k) / l, p.getY(k) / l, p.getZ(k) / l], k * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return g;
}

const BARK = '#8a6248';
const WOOD = '#c99a62';

/** The round tree: a pom-pom crown on a trunk, its boughs bare but for snow in winter. 12 m tall. */
export function roundTree(near: boolean): THREE.BufferGeometry {
  const s = new Sewing();
  const balls: readonly (readonly [number, number, number, number, number])[] = near
    ? [
        [0, 9.2, 0, 3, 1],
        [2.5, 7.3, 0.7, 2.6, 0.95],
        [-1.1, 7.1, 2.4, 2.6, 0.92],
        [-2.3, 7.5, -1.1, 2.6, 0.96],
        [1, 7, -2.4, 2.5, 0.9],
        [0.3, 5.7, 0.4, 2.7, 0.82],
      ]
    : [
        [0, 8.9, 0, 3.3, 1],
        [2, 6.9, 0.9, 3, 0.92],
        [-1.8, 6.8, 1, 3, 0.9],
        [-0.2, 6.9, -2, 3, 0.9],
      ];
  const fork = [0, 4.2, 0] as const;
  s.stick([0, -0.8, 0], fork, 0.62, 0.42, BARK, PART.plain, near ? 6 : 3);
  balls.forEach(([x, y, z, r, b], k) => {
    if (near) s.stick(fork, [x, y, z], 0.26, 0.09, BARK, PART.plain, 3);
    s.ball(x, y, z, r, b, PART.leaf, near ? 1 : 0, 0.94, k % 4 === 1);
  });
  return s.build();
}

/** The tall tree: a stack of balls, as a child would draw a poplar. 16 m tall. */
export function tallTree(near: boolean): THREE.BufferGeometry {
  const s = new Sewing();
  s.stick([0, -0.8, 0], [0, near ? 14 : 5, 0], 0.5, 0.12, BARK, PART.plain, near ? 5 : 3);
  const rows: readonly (readonly [number, number, number])[] = near
    ? [
        [4.3, 2.05, 0.84],
        [7.2, 2.35, 0.9],
        [10.3, 2.05, 0.96],
        [13, 1.55, 1],
      ]
    : [
        [5.2, 2.4, 0.88],
        [9, 2.3, 0.94],
        [12.6, 1.8, 1],
      ];
  rows.forEach(([y, r, b], k) =>
    s.ball(
      k % 2 ? 0.25 : -0.2,
      y,
      k % 2 ? -0.2 : 0.2,
      r,
      b,
      PART.leaf,
      near ? 1 : 0,
      1.15,
      k === 2,
    ),
  );
  return s.build();
}

/** A fruit tree: low and round, apples in the back half of the year. 7 m tall. */
export function orchardTree(near: boolean): THREE.BufferGeometry {
  const s = new Sewing();
  const fork = [0, 2.3, 0] as const;
  s.stick([0, -0.6, 0], fork, 0.42, 0.3, BARK, PART.plain, near ? 5 : 3);
  if (!near)
    return s
      .ball(0.5, 4.7, 0.3, 2.5, 0.96, PART.leaf, 0)
      .ball(-0.9, 4.2, -0.6, 2.2, 0.9, PART.leaf, 0)
      .build();
  const at = [
    [0, 5.5, 0, 2.1],
    [1.6, 4.2, 0.6, 1.9],
    [-1, 4.1, 1.4, 1.9],
    [-0.9, 4.3, -1.4, 1.9],
  ] as const;
  for (const [x, y, z, r] of at) {
    s.stick(fork, [x, y, z], 0.2, 0.08, BARK, PART.plain, 3);
    s.ball(x, y, z, r, 0.9 + y * 0.02, PART.leaf, 1);
  }
  for (let k = 0; k < 7; k++) {
    const a = k * 2.4;
    const y = 3.3 + (k % 4) * 0.85;
    const r = 2.95 - Math.abs(y - 4.3) * 0.5;
    s.ball(Math.sin(a) * r, y, Math.cos(a) * r, 0.36, '#d43a2c', PART.fruit, 0);
  }
  return s.build();
}

/** A fir of felt skirts, green all year, snow on them in winter. 14 m tall. */
export function fir(near: boolean): THREE.BufferGeometry {
  const s = new Sewing();
  const n = near ? 9 : 5;
  const rows = near
    ? [
        [1.4, 3.7, 4.6, '#2f6b4f'],
        [4.1, 3.1, 4.3, '#357757'],
        [6.9, 2.4, 3.9, '#3d8460'],
        [9.5, 1.6, 4, '#48916a'],
      ]
    : [
        [1.4, 3.6, 6.4, '#326f52'],
        [6, 2.6, 7.4, '#3f8662'],
      ];
  if (near) s.stick([0, -0.6, 0], [0, 2, 0], 0.5, 0.45, BARK, PART.plain, 5);
  for (const [y, r, h, col] of rows as [number, number, number, string][])
    s.add(new THREE.ConeGeometry(r, h, n, 1, true).translate(0, y + h / 2, 0), col);
  return s.build();
}

/** A felt cottage: soft walls, a steep quilted roof, a chimney, a round door. ~8 m wide. */
export function cottage(): THREE.BufferGeometry {
  const s = new Sewing();
  const w = 3.5;
  const d = 4.4;
  const h = 4;
  const top = 8.3;
  s.box(w * 2, h + 1, d * 2, 0, h / 2 - 0.5, 0, 1, PART.wall);
  // Gables.
  for (const z of [d, -d]) {
    const g = new THREE.BufferGeometry();
    const p = z > 0 ? [-w, h, z, w, h, z, 0, top, z] : [w, h, z, -w, h, z, 0, top, z];
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    s.add(g, 0.97, PART.wall);
  }
  // Two thick slabs of roof, overhanging.
  const len = Math.hypot(w + 0.9, top - h + 1) + 0.3;
  const a = Math.atan2(top - h + 1, w + 0.9);
  for (const side of [1, -1]) {
    const g = new THREE.BoxGeometry(len, 0.55, d * 2 + 1.7, 1, 1, 1);
    g.rotateZ(-side * a);
    g.translate(side * (w + 0.9) * 0.5, (top + h - 1) / 2 + 0.35, 0);
    s.add(g, side > 0 ? 1 : 0.9, PART.roof);
  }
  s.box(1.1, 3, 1.1, 1.8, 7.5, -2.2, '#b98a72');
  s.add(new THREE.CircleGeometry(0.95, 10).translate(0, 1.5, d + 0.06), '#7a4a34');
  s.box(1.9, 1.6, 0.1, 0, 0.7, d + 0.04, '#7a4a34');
  return s.build();
}

/** The cottage's round windows (they light up by themselves). */
export function cottageWindows(): THREE.BufferGeometry {
  const s = new Sewing();
  const disc = (x: number, y: number, z: number, turn: number, r: number): void => {
    s.add(new THREE.CircleGeometry(r, 10).rotateY(turn).translate(x, y, z), '#ffffff');
  };
  disc(2, 2.3, 4.47, 0, 0.62);
  disc(-2, 2.3, 4.47, 0, 0.62);
  disc(0, 5.5, 4.47, 0, 0.62);
  disc(0, 4.9, -4.47, Math.PI, 0.7);
  disc(1.9, 2.2, -4.47, Math.PI, 0.62);
  for (const z of [-1.9, 1.9]) {
    disc(3.57, 2.3, z, Math.PI / 2, 0.66);
    disc(-3.57, 2.3, z, -Math.PI / 2, 0.66);
  }
  return s.build();
}

/** The height and reach of the windmill's hub. */
export const HUB = { y: 13.4, z: 3.1 } as const;

export function mill(): THREE.BufferGeometry {
  return new Sewing()
    .lathe(
      [
        [4.2, -0.8],
        [3.7, 4],
        [2.7, 12],
        [0, 12],
      ],
      10,
      1,
      PART.wall,
    )
    .add(new THREE.ConeGeometry(3.5, 5.4, 10, 1).translate(0, 14.6, 0), 1, PART.roof)
    .stick([0, HUB.y, 2], [0, HUB.y, HUB.z], 0.4, 0.34, WOOD)
    .add(new THREE.CircleGeometry(1.1, 10).translate(0, 2, 4.06), '#7a4a34')
    .build();
}

/** Four sails of striped cloth, turning about their own z axis. */
export function sails(): THREE.BufferGeometry {
  const s = new Sewing();
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const arm = new THREE.BoxGeometry(0.28, 9.4, 0.2).translate(0, 4.7, 0);
    s.add(arm.rotateZ(a), WOOD, PART.clean);
    for (let n = 0; n < 4; n++)
      s.add(
        new THREE.BoxGeometry(1.9, 1.85, 0.07).translate(1.05, 2.3 + n * 1.9, 0.08).rotateZ(a),
        n % 2 ? '#fff6e6' : '#d8604c',
        PART.clean,
      );
  }
  s.ball(0, 0, 0.1, 0.62, '#f0b23c', PART.clean, 1);
  return s.build();
}

/** A sheep: a ball of wool on four legs. */
export function sheep(): THREE.BufferGeometry {
  const s = new Sewing();
  const wool = '#fbf4e6';
  s.ball(0, 1.35, 0.1, 0.95, wool, PART.clean, 1, 0.9);
  s.ball(0, 1.45, -0.75, 0.75, wool, PART.clean, 0);
  s.ball(0, 1.5, 0.85, 0.66, wool, PART.clean, 0);
  s.ball(0, 1.5, 1.5, 0.4, '#3a3038', PART.clean, 0, 1.15);
  for (const [x, z] of [
    [0.45, 0.7],
    [-0.45, 0.7],
    [0.45, -0.7],
    [-0.45, -0.7],
  ] as const)
    s.stick([x, -0.1, z], [x, 0.9, z], 0.12, 0.14, '#3a3038', PART.clean, 3);
  return s.build();
}

/** A snowman with a hat, a scarf and a carrot. Only there in winter. */
export function snowman(): THREE.BufferGeometry {
  const snow = '#f7faff';
  return new Sewing()
    .ball(0, 1.1, 0, 1.35, snow, PART.clean)
    .ball(0, 2.9, 0, 1, snow, PART.clean)
    .ball(0, 4.3, 0, 0.72, snow, PART.clean)
    .add(
      new THREE.TorusGeometry(0.66, 0.2, 5, 10).rotateX(Math.PI / 2).translate(0, 3.72, 0),
      '#d0392f',
      PART.clean,
    )
    .box(0.34, 1.3, 0.16, 0.42, 3.05, 0.95, '#d0392f', PART.clean)
    .add(
      new THREE.CylinderGeometry(0.95, 0.95, 0.12, 10).translate(0, 4.85, 0),
      '#33415e',
      PART.clean,
    )
    .add(new THREE.CylinderGeometry(0.55, 0.6, 0.9, 10).translate(0, 5.3, 0), '#33415e', PART.clean)
    .stick([0, 4.3, 0.6], [0, 4.25, 1.5], 0.14, 0.02, '#ef8a2a', PART.clean, 4)
    .stick([0.8, 3.1, 0], [2.1, 4, 0.2], 0.09, 0.05, BARK, PART.clean, 3)
    .stick([-0.8, 3.1, 0], [-2.1, 3.7, 0.3], 0.09, 0.05, BARK, PART.clean, 3)
    .ball(0.25, 4.5, 0.64, 0.1, '#22252e', PART.clean, 0)
    .ball(-0.25, 4.5, 0.64, 0.1, '#22252e', PART.clean, 0)
    .build();
}

/** A stook of corn and a few pumpkins. Only there in autumn. */
export function stook(): THREE.BufferGeometry {
  const s = new Sewing();
  s.add(new THREE.CylinderGeometry(0.4, 1.35, 2.5, 7, 1, true).translate(0, 1.2, 0), '#d9a441');
  s.add(new THREE.CylinderGeometry(1, 0.4, 1, 7, 1, true).translate(0, 2.9, 0), '#edc15c');
  s.add(
    new THREE.TorusGeometry(0.46, 0.12, 4, 8).rotateX(Math.PI / 2).translate(0, 2.4, 0),
    '#b04a34',
  );
  for (const [x, z, r] of [
    [1.9, 0.5, 0.75],
    [1.3, 1.6, 0.55],
    [-1.7, 1, 0.66],
  ] as const) {
    s.ball(x, r * 0.6, z, r, '#e87a22', PART.plain, 1, 0.76);
    s.stick([x, r, z], [x + 0.1, r * 1.45, z], 0.09, 0.06, '#5c7a3a', PART.plain, 3);
  }
  return s.build();
}

/** Three sunflowers, taller than a sheep. Only there in summer. */
export function sunflowers(): THREE.BufferGeometry {
  const s = new Sewing();
  for (const [x, z, h, a] of [
    [0, 0, 3.4, 0.2],
    [0.9, 0.5, 2.7, -0.5],
    [-0.7, 0.6, 2.9, 0.8],
  ] as const) {
    s.stick([x, -0.2, z], [x, h, z], 0.1, 0.08, '#4f8f3c', PART.clean, 3);
    const face = (r: number, d: number): THREE.BufferGeometry =>
      new THREE.CylinderGeometry(r, r * 0.9, 0.14, 9)
        .rotateX(Math.PI / 2 - 0.35)
        .translate(0, 0, d)
        .rotateY(a)
        .translate(x, h + 0.2, z);
    s.add(face(0.85, 0), '#ffc62e', PART.clean);
    s.add(face(0.42, 0.1), '#6b3f22', PART.clean);
  }
  return s.build();
}

/** A flower of the meadow: a small ball of wool on a stem. */
export function flower(): THREE.BufferGeometry {
  return new Sewing()
    .stick([0, -0.1, 0], [0, 0.95, 0], 0.06, 0.05, 0.001, PART.blossom, 3)
    .ball(0, 1.05, 0, 0.36, 1, PART.blossom, 0, 0.85)
    .build();
}

/** A tuft of corn. */
export function corn(): THREE.BufferGeometry {
  const s = new Sewing();
  for (let k = 0; k < 4; k++) {
    const a = k * 1.9;
    const r = 0.5;
    const g = new THREE.ConeGeometry(0.2, 1.9, 3, 1, true);
    g.rotateZ(0.16).rotateY(a);
    g.translate(Math.sin(a) * r, 0.85, Math.cos(a) * r);
    s.add(g, 0.82 + (k % 3) * 0.1, PART.corn);
  }
  return s.build();
}

/** A little felt boat with a striped sail (pulled ashore in winter). */
export function boat(): THREE.BufferGeometry {
  const s = new Sewing();
  const hull = new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  hull.scale(1.5, 1.35, 3.6).translate(0, 0.75, 0);
  s.add(hull, '#b8503f', PART.clean);
  s.add(
    new THREE.CircleGeometry(1, 8)
      .rotateX(-Math.PI / 2)
      .scale(1.44, 1, 3.5)
      .translate(0, 0.72, 0),
    '#e9c48e',
    PART.clean,
  );
  s.stick([0, 0.5, 0.4], [0, 7.4, 0.4], 0.12, 0.08, WOOD, PART.clean, 4);
  for (let k = 0; k < 4; k++) {
    const y0 = 1.5 + k * 1.4;
    const y1 = y0 + 1.4;
    const w = (y: number): number => 3.5 * (1 - (y - 1.5) / 5.7);
    const g = new THREE.BufferGeometry();
    const p = [0, y0, 0.3, 0.3, y0, 0.3 - w(y0), 0.3, y1, 0.3 - w(y1)];
    p.push(0, y0, 0.3, 0.3, y1, 0.3 - w(y1), 0, y1, 0.3);
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    s.add(g, k % 2 ? '#e5664f' : '#fff6e6', PART.clean);
  }
  return s.build();
}

/** Where the spool's wool goes: from the lower disc to the upper (m over its foot). */
export const BOBBIN = { from: 13.6, to: 33.4, core: 3.1, full: 9.4 } as const;

/** The great wooden spool. 38 m tall. */
export function spool(): THREE.BufferGeometry {
  const s = new Sewing();
  s.lathe(
    [
      [0, 1.6],
      [6.6, 1.6],
      [7.2, 0.9],
      [7.2, -3],
    ].reverse() as [number, number][],
    22,
    '#b9834e',
  );
  s.lathe(
    [
      [3, 1.5],
      [2.3, 4],
      [2.3, 9.5],
      [3.2, 11.6],
    ],
    14,
    '#cd9c62',
  );
  const disc = (y: number, h: number, r: number): void => {
    s.lathe(
      [
        [2, y],
        [r - 0.5, y],
        [r, y + h * 0.35],
        [r, y + h * 0.65],
        [r - 0.5, y + h],
        [0, y + h],
      ],
      26,
      '#dcb079',
    );
  };
  disc(11.4, 2.2, 10.4);
  s.lathe(
    [
      [BOBBIN.core, BOBBIN.from - 0.2],
      [BOBBIN.core, BOBBIN.to + 0.2],
    ],
    14,
    '#c08f58',
  );
  disc(33.4, 2.2, 10.4);
  // Painted bands round the discs, as a good spool has.
  for (const [y, col] of [
    [11.75, '#d8604c'],
    [33.75, '#3f8fa6'],
  ] as const)
    s.lathe(
      [
        [10.46, y],
        [10.46, y + 1.5],
      ],
      26,
      col,
    );
  s.lathe(
    [
      [2.6, 35.4],
      [2.9, 36.6],
      [1.9, 37.8],
      [0, 38],
    ],
    12,
    '#b9834e',
  );
  return s.build();
}

/** The wool on it: a unit tube (x, z round, y up it), shaped as it is wound. */
export function woundTube(): THREE.BufferGeometry {
  return new Sewing()
    .add(
      new THREE.CylinderGeometry(1, 1, 1, 22, 42, true).translate(0, 0.5, 0),
      '#ffffff',
      PART.clean,
    )
    .build();
}

/**
 * The great tree's crown, every season at once: bands of each winding down round it, three
 * wools to a band, and buttons of gold sewn on between them that light up after dark.
 */
export function greatCrown(): THREE.BufferGeometry {
  const s = new Sewing();
  const n = 84;
  for (let k = 0; k < n; k++) {
    const y = 1 - ((k + 0.5) / n) * 1.72;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const a = k * 2.39996;
    const h = hash2(k, 5, 3);
    // Wound like the wool was: each season one band, once round from the crown's top to its foot.
    const quarter = Math.floor((a / (Math.PI * 2) + y * 0.55 + 0.1 * h + 8) * 4) % 4;
    const wool =
      quarter === 3 ? LEAVES[0][3][k % 2] : LEAVES[quarter === 2 ? 0 : k % 2][quarter][k % 3];
    c.set(wool).multiplyScalar(0.88 + 0.12 * y + 0.06 * h);
    s.ball(
      Math.sin(a) * r * 20,
      32 + y * 16.5,
      Math.cos(a) * r * 20,
      3.7 + h * 1.8,
      `#${c.getHexString()}`,
      PART.clean,
      1,
    );
  }
  s.ball(0, 33, 0, 17, '#c9b48c', PART.clean, 1);
  for (let k = 0; k < 30; k++) {
    const y = 1 - ((k + 0.5) / 30) * 1.65;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const a = k * 2.39996 + 1.1;
    s.ball(Math.sin(a) * r * 24, 32 + y * 20.5, Math.cos(a) * r * 24, 0.85, '#ffc24a', LAMP, 0);
  }
  return s.build();
}

/** Twelve pegs round the upper disc, a month each, where the bird flies by in that month. */
export function monthPegs(): THREE.BufferGeometry {
  const s = new Sewing();
  for (let k = 0; k < 12; k++) {
    // On the circle with the spool on its right, a bird on heading h is at bearing h + 90 deg.
    const a = Math.PI / 2 - (k / 12) * Math.PI * 2;
    const q4 = Math.round(k / 3) % 4;
    s.ball(Math.sin(a) * 10.5, 34.5, Math.cos(a) * 10.5, 1.5, YARN[q4], LAMP + k, 1, 0.9);
  }
  return s.build();
}

/** A puff of wool thrown out by the burst. */
export const puff = (): THREE.BufferGeometry =>
  new Sewing().ball(0, 0, 0, 0.8, '#ffffff', PART.clean, 1).build();

/** Which way the cat's face is turned, in its own frame. */
const FACE = 1.15;

/** The cat asleep: curled nose to tail, its back to the sky. About 50 m across, lying at y 0. */
export function cat(): THREE.BufferGeometry {
  const s = new Sewing();
  const GINGER = new THREE.Color('#f2a355');
  const DARK = new THREE.Color('#cf6f2c');
  const CREAM = new THREE.Color('#fbe6c8');
  /** A tube of wool along an arc of the circle it lies in, striped round. */
  const coil = (
    from: number,
    to: number,
    R: (t: number) => number,
    rad: (t: number) => number,
    rings: number,
    stripes: number,
    lift: number,
  ): void => {
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const sides = 14;
    const at = (i: number, k: number, p: number[], nn: number[], cc: number[]): void => {
      const t = i / rings;
      const a = from + (to - from) * t;
      const b = (k / sides) * Math.PI * 2;
      const r = rad(t);
      const o = Math.cos(b);
      const u = Math.sin(b);
      const d = R(t) + o * r;
      p.push(Math.sin(a) * d, Math.max(-1, r * lift + u * r * 0.92), Math.cos(a) * d);
      nn.push(Math.sin(a) * o, u, Math.cos(a) * o);
      const band = Math.sin(t * stripes * Math.PI * 2);
      const x = band > 0.35 && u > -0.3 ? DARK : u < -0.55 ? CREAM : GINGER;
      cc.push(x.r, x.g, x.b);
    };
    for (let i = 0; i < rings; i++)
      for (let k = 0; k < sides; k++)
        for (const [a, b] of [
          [i, k],
          [i, k + 1],
          [i + 1, k],
          [i + 1, k],
          [i, k + 1],
          [i + 1, k + 1],
        ])
          at(a, b, pos, nor, col);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    s.add(g, '#ffffff', PART.clean).dye(col);
  };
  // The body, haunch to shoulder, and the tail wrapped round in front of it all.
  coil(
    -2.9,
    1.5,
    () => 13,
    (t) => 11.4 * Math.sqrt(Math.max(0.02, Math.sin(Math.PI * (0.1 + 0.84 * t)))),
    40,
    9,
    0.86,
  );
  coil(
    -2.9,
    1.05,
    (t) => 24.5 - 2 * Math.sin(t * 3),
    (t) => 3.6 * (1 - 0.3 * t) * Math.sqrt(Math.min(1, (1 - t) * 9 + 0.02)),
    36,
    10,
    0.85,
  );
  // The head, laid on the tail, turned to the one who comes by.
  const head = new THREE.Vector3(Math.sin(1.95) * 16, 7.6, Math.cos(1.95) * 16);
  const put = (x: number, y: number, z: number): [number, number, number] => [
    head.x + Math.cos(FACE) * x + Math.sin(FACE) * z,
    head.y + y,
    head.z - Math.sin(FACE) * x + Math.cos(FACE) * z,
  ];
  s.ball(...put(0, 0, 0), 8.6, '#f2a355', PART.clean, 3, 0.86);
  for (const e of [1, -1]) {
    s.ball(...put(e * 2.3, -2.4, 6.6), 2.7, '#fbe6c8', PART.clean, 2, 0.8);
    const ear = new THREE.ConeGeometry(2.7, 5.6, 7).rotateZ(-e * 0.34).rotateY(FACE);
    s.add(ear.translate(...put(e * 4.6, 7.6, 0)), '#f2a355', PART.clean);
    const inner = new THREE.ConeGeometry(1.6, 3.8, 6).rotateZ(-e * 0.34).rotateY(FACE);
    s.add(inner.translate(...put(e * 4.5, 7.4, 1.4)), '#f6b9b4', PART.clean);
    // Eyes shut: two smiles.
    const lid = new THREE.TorusGeometry(1.35, 0.26, 5, 9, Math.PI).rotateZ(Math.PI).rotateX(-0.18);
    s.add(lid.rotateY(e * 0.42 + FACE).translate(...put(e * 3.4, 1.2, 7.7)), '#4a2c20', PART.clean);
    for (const w of [0, 1, 2])
      s.stick(
        put(e * 3.4, -2.2 - w * 0.5, 7.6),
        put(e * 11.5, -1 - w * 2.1, 6.4),
        0.13,
        0.05,
        '#fff6e6',
        PART.clean,
        3,
      );
  }
  s.ball(...put(0, -0.9, 8.6), 1, '#d8707a', PART.clean, 1, 0.7);
  for (const k of [-1, 0, 1])
    s.stick(put(k * 1.5, 6.9, 3.2), put(k * 2, 6.2, -3.6), 0.6, 0.4, '#cf6f2c', PART.clean, 5);
  // A paw under the chin.
  s.ball(...put(-4.8, -5.6, 6.2), 3.1, '#fbe6c8', PART.clean, 2, 0.7);
  return s.build();
}

/** The ball of wool it was playing with. 7 m. */
export function yarnBall(): THREE.BufferGeometry {
  const s = new Sewing();
  s.ball(0, 6.2, 0, 7, '#5a86c8', PART.clean, 2);
  for (let k = 0; k < 9; k++) {
    const g = new THREE.TorusGeometry(6.95 - (k % 3) * 0.25, 0.5, 5, 30);
    g.rotateX(k * 1.1)
      .rotateY(k * 2.3)
      .translate(0, 6.2, 0);
    s.add(g, k % 2 ? '#6f9ada' : '#4a74b4', PART.clean);
  }
  // Its loose end, wandering off over the grass.
  for (let k = 0; k < 16; k++) {
    const p = (i: number): [number, number, number] => [7 + i * 1.5, 0.5, Math.sin(i * 0.55) * 3.4];
    s.stick(p(k), p(k + 1), 0.45, 0.45, '#6f9ada', PART.clean, 4);
  }
  return s.build();
}
