import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { mulberry32 } from '../noise';
import { colored, jitter, limb, lobe, painted, topLit } from '../Trees';

/**
 * Ivy City's props, built in metres from primitives and painted with vertex colours: the
 * highways' deck spans and columns, rusted cars and buses with moss on their roofs, leaning
 * street lamps, deer, rubble, lily pads, rooftop water tanks, ivy curtains, the trees that have
 * taken the city back, the great tree on the Crown Tower and the old Ferris wheel.
 */

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(parts)!;

const box = (w: number, h: number, d: number, hex: string, x = 0, y = 0, z = 0) =>
  colored(new THREE.BoxGeometry(w, h, d), hex).translate(x, y + h / 2, z);

/** A highway span: the deck between two columns, parapets, a strip of grass along the top. */
export function deckGeometry(): THREE.BufferGeometry {
  const C = Config.ivy;
  const w = C.deckHalf * 2;
  const L = C.span - 0.4;
  const t = C.deckThick;
  const slab = t * 0.6;
  return merge([
    box(w, slab, L, '#a9a499', 0, 0, L / 2),
    // Beams under it, so it reads as a bridge from below.
    box(1.2, 0.8, L, '#8f8a80', -w * 0.3, -0.8, L / 2),
    box(1.2, 0.8, L, '#8f8a80', w * 0.3, -0.8, L / 2),
    box(0.4, t - slab + 0.5, L, '#b9b3a6', -w / 2 + 0.2, slab, L / 2),
    box(0.4, t - slab + 0.5, L, '#b9b3a6', w / 2 - 0.2, slab, L / 2),
    // Soil and grass where the lanes were.
    box(w * 0.55, 0.12, L * 0.9, '#6f9348', w * 0.08, slab, L / 2),
    box(w * 0.2, 0.1, L * 0.6, '#83a556', -w * 0.3, slab, L * 0.4),
  ]);
}

/** A highway column (unit height: the instance stretches it to the deck) with its cap. */
export function columnGeometry(): THREE.BufferGeometry {
  const c = colored(new THREE.CylinderGeometry(1.1, 1.3, 1, 8), '#a7a296').translate(0, 0.5, 0);
  return painted(c, (_x, y, _z, out) =>
    out.set('#6e8a4c').lerp(new THREE.Color('#a7a296'), smoothstep(-0.5, 0.0, y - 0.5 + 0.35)),
  );
}

/** A car: body, cabin, wheels sunk in weeds, moss on the roof. White body, tinted per instance. */
export function carGeometry(): THREE.BufferGeometry {
  return topLit(
    merge([
      box(1.8, 0.75, 4.2, '#d9d4cc', 0, 0.3),
      box(1.6, 0.6, 2.2, '#cfcac2', 0, 1.05, -0.2),
      box(1.62, 0.1, 1.6, '#6f8f45', 0, 1.65, -0.3),
      box(1.9, 0.35, 0.8, '#4a4744', 0, 0.05, 1.3),
      box(1.9, 0.35, 0.8, '#4a4744', 0, 0.05, -1.3),
      box(1.4, 0.04, 1.0, '#2f3a3c', 0, 1.0, 0.95),
    ]),
    0.75,
    1.05,
  );
}

/** A bus: long body, a band of dark windows, moss along its roof. */
export function busGeometry(): THREE.BufferGeometry {
  return topLit(
    merge([
      box(2.5, 2.2, 11, '#dcd5c8', 0, 0.4),
      box(2.52, 0.9, 10.2, '#38403f', 0, 1.6, 0.2),
      box(2.0, 0.14, 7, '#6d8c44', 0, 2.6, -0.5),
      box(2.6, 0.5, 1.2, '#454240', 0, 0, 3.6),
      box(2.6, 0.5, 1.2, '#454240', 0, 0, -3.6),
    ]),
    0.75,
    1.05,
  );
}

/** A street lamp: pole, arm and dead head; often leaning (the instance's tilt). */
export function lampGeometry(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.CylinderGeometry(0.11, 0.16, 7, 5), '#5c5f5c').translate(0, 3.5, 0),
    box(0.12, 0.12, 1.6, '#5c5f5c', 0, 6.85, 0.75),
    box(0.4, 0.22, 0.7, '#4c4f4c', 0, 6.7, 1.5),
    // Ivy creeping up from the foot.
    colored(new THREE.CylinderGeometry(0.2, 0.26, 2.4, 5), '#5f8a3f').translate(0, 1.2, 0),
  ]);
}

/** A deer, a little larger than life so it reads from the bird; head down grazing if `graze`. */
export function deerGeometry(graze: boolean): THREE.BufferGeometry {
  const coat = '#a8754a';
  const dark = '#6e4a30';
  const parts = [
    box(0.42, 0.5, 1.15, coat, 0, 0.85),
    box(0.3, 0.3, 0.2, '#efe6d6', 0, 0.95, -0.62),
  ];
  for (const [x, z] of [
    [-0.13, 0.42],
    [0.13, 0.42],
    [-0.13, -0.42],
    [0.13, -0.42],
  ])
    parts.push(box(0.09, 0.88, 0.09, dark, x, 0, z));
  if (graze) {
    parts.push(
      box(0.18, 0.18, 0.6, coat, 0, 0.6, 0.75).rotateX(0.0),
      box(0.2, 0.22, 0.34, coat, 0, 0.32, 1.05),
    );
  } else {
    parts.push(
      box(0.18, 0.62, 0.2, coat, 0, 1.1, 0.55),
      box(0.22, 0.24, 0.4, coat, 0, 1.68, 0.68),
      box(0.04, 0.4, 0.04, dark, 0.12, 1.9, 0.6),
      box(0.04, 0.4, 0.04, dark, -0.12, 1.9, 0.6),
    );
  }
  return topLit(merge(parts), 0.8, 1.05).scale(1.4, 1.4, 1.4);
}

/** A heap of fallen concrete and brick at a ruin's foot. */
export function rubbleGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rand = mulberry32(31);
  for (let k = 0; k < 5; k++) {
    const r = 0.7 + rand() * 0.9;
    const g = jitter(new THREE.IcosahedronGeometry(r, 0), r * 0.4, 40 + k);
    g.scale(1, 0.55, 1);
    parts.push(
      colored(g, rand() < 0.3 ? '#9a6a52' : '#a19c92').translate(
        (rand() - 0.5) * 2.6,
        r * 0.2,
        (rand() - 0.5) * 2.6,
      ),
    );
  }
  parts.push(box(2.6, 0.25, 0.4, '#b0aa9e', 0.4, 0.5, 0.2).rotateZ(0.3));
  return topLit(merge(parts), 0.7, 1.05);
}

/** A raft of lily pads on still water (flat, a hand above the surface), with a flower or two. */
export function lilyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rand = mulberry32(17);
  for (let k = 0; k < 7; k++) {
    const r = 0.5 + rand() * 0.6;
    parts.push(
      colored(new THREE.CircleGeometry(r, 7, 0.3, Math.PI * 2 - 0.6), k % 2 ? '#5f8d42' : '#4d7a3a')
        .rotateX(-Math.PI / 2)
        .translate((rand() - 0.5) * 4, 0.04 + k * 0.004, (rand() - 0.5) * 4),
    );
  }
  parts.push(
    box(0.35, 0.2, 0.35, '#f3e7ef', 0.6, 0.05, -0.4),
    box(0.3, 0.18, 0.3, '#f2d27a', -1, 0.05, 0.8),
  );
  return merge(parts);
}

/** A water tank on legs, from a roof. */
export function tankGeometry(): THREE.BufferGeometry {
  const parts = [
    colored(new THREE.CylinderGeometry(1.6, 1.6, 3, 8), '#8f6e57').translate(0, 3.5, 0),
    colored(new THREE.ConeGeometry(1.75, 0.9, 8), '#6f5444').translate(0, 5.45, 0),
  ];
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ])
    parts.push(box(0.16, 2, 0.16, '#575350', x, 0, z));
  return topLit(merge(parts), 0.75, 1.05);
}

/**
 * An ivy curtain: a strip a metre wide hanging from y = 0 down to y = -1 (the instance stretches
 * it), leafy lobes along a ragged lower edge, bellied out from the wall (+z) a little.
 */
export function vineGeometry(detail: boolean): THREE.BufferGeometry {
  const n = detail ? 6 : 3;
  const pos: number[] = [];
  const col: number[] = [];
  const rand = mulberry32(detail ? 5 : 6);
  const c0 = new THREE.Color('#3f6a33');
  const c1 = new THREE.Color('#6f9a48');
  const c = new THREE.Color();
  const ends: number[] = [];
  for (let k = 0; k <= n; k++) ends.push(0.55 + rand() * 0.45);
  for (let k = 0; k < n; k++) {
    const x0 = -0.5 + k / n;
    const x1 = -0.5 + (k + 1) / n;
    const b0 = -ends[k];
    const b1 = -ends[k + 1];
    const bm = -Math.max(ends[k], ends[k + 1]) - 0.08;
    const quad = [
      [x0, 0, 0.02, x1, 0, 0.02, x0, b0, 0.12],
      [x1, 0, 0.02, x1, b1, 0.12, x0, b0, 0.12],
      [x0, b0, 0.12, x1, b1, 0.12, (x0 + x1) / 2, bm, 0.15],
    ];
    for (const tri of quad)
      for (let v = 0; v < 3; v++) {
        pos.push(tri[v * 3], tri[v * 3 + 1], tri[v * 3 + 2]);
        c.copy(c0).lerp(c1, 0.3 + 0.5 * rand());
        // Lighter where the leaves catch the sky at the top.
        c.multiplyScalar(0.8 + 0.3 * (1 + tri[v * 3 + 1]));
        col.push(c.r, c.g, c.b);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// --- Trees ---------------------------------------------------------------------------------------

/** A tall, narrow poplar-like tree (the self-sown pioneers on the streets). */
export function poplarGeometry(detail: boolean): THREE.BufferGeometry {
  const parts = [
    colored(new THREE.CylinderGeometry(0.18, 0.3, 4, 5), '#6a5a48').translate(0, 2, 0),
    lobe(1.7, 0, 4.8, 0, '#6f9a45', 11, 1.5),
    lobe(1.4, 0.3, 7.4, 0.1, '#82aa52', 12, 1.5),
  ];
  if (detail)
    parts.push(
      lobe(1.0, -0.2, 9.2, -0.1, '#8fb55c', 13, 1.4),
      lobe(1.2, -0.5, 6.0, 0.4, '#6a9442', 14, 1.3),
    );
  return topLit(merge(parts));
}

/** A low bush of two or three lobes (rooftop gardens, the edges of the woods). */
export function bushGeometry(detail: boolean): THREE.BufferGeometry {
  const parts = [
    lobe(1.3, 0, 0.9, 0, '#5d8a3e', 21, 0.75),
    lobe(1.0, 1.0, 0.7, 0.3, '#73a04a', 22, 0.7),
  ];
  if (detail)
    parts.push(
      lobe(0.9, -0.8, 0.6, -0.5, '#6a9744', 23, 0.7),
      lobe(0.6, 0.2, 1.6, -0.2, '#86b05a', 24, 0.8),
    );
  return topLit(merge(parts), 0.7, 1.1);
}

/**
 * The great tree on the Crown Tower's broken top: a thick trunk out of the break, roots
 * spilling over the walls and down the faces, and a vast crown of lobes, ~22 m round.
 */
export function greatTreeGeometry(half: number): THREE.BufferGeometry {
  const bark = '#6b5a47';
  const parts: THREE.BufferGeometry[] = [
    colored(new THREE.CylinderGeometry(1.6, 3.2, 12, 8), bark).translate(0, 6, 0),
    limb(7, 8, 16, 2, 1.2, bark),
    limb(-6, 8, 15, -3, 1.1, bark),
    limb(2, 9, 17, -7, 1.0, bark),
    limb(-3, 9, 16, 6, 1.0, bark),
  ];
  // Roots over the walls and down the faces.
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.3;
    const x = Math.sin(a) * (half + 0.6);
    const z = Math.cos(a) * (half + 0.6);
    parts.push(limb(x * 0.9, 1.5, -1, z * 0.9, 0.7, bark));
    const len = 10 + (k % 3) * 7;
    parts.push(
      colored(new THREE.CylinderGeometry(0.35, 0.6, len, 5), bark).translate(x, -len / 2 + 1, z),
    );
  }
  const rand = mulberry32(77);
  const greens = ['#4e7f3a', '#5f9143', '#6fa04c', '#80ad56'];
  for (let k = 0; k < 16; k++) {
    const a = rand() * Math.PI * 2;
    const r = rand() * 13;
    const y = 15 + rand() * 9 - r * 0.25;
    parts.push(
      lobe(6 + rand() * 4, Math.sin(a) * r, y, Math.cos(a) * r, greens[k % 4], 90 + k, 0.7),
    );
  }
  return topLit(merge(parts), 0.6, 1.12);
}

/**
 * The old Ferris wheel, standing on its A-frame legs: the rim (two rings joined by struts) and
 * spokes in the x-y plane round the hub (at the origin), gondolas hanging at the rim, ivy
 * climbing the legs. The hub stands `foot + r` over the ground.
 */
export function wheelGeometry(r: number, foot: number): THREE.BufferGeometry {
  const white = '#ddd6c8';
  const rust = '#a3644a';
  const parts: THREE.BufferGeometry[] = [];
  const ring = (rr: number, z: number) =>
    colored(new THREE.TorusGeometry(rr, 0.32, 4, 40), white).translate(0, 0, z);
  parts.push(ring(r, 0.9), ring(r, -0.9), ring(r * 0.45, 0.6), ring(r * 0.45, -0.6));
  const n = 16;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    for (const z of [0.7, -0.7]) {
      const g = colored(new THREE.BoxGeometry(0.22, r, 0.22), k % 4 === 0 ? rust : white);
      g.translate(0, r / 2, z).rotateZ(a);
      parts.push(g);
    }
    // Struts across the rim, and a gondola hanging under each.
    const x = Math.sin(a) * r;
    const y = Math.cos(a) * r;
    parts.push(colored(new THREE.BoxGeometry(0.25, 0.25, 2), white).translate(x, y, 0));
    const tint = ['#c6604b', '#d4a64a', '#5f8fa0', '#86a35a'][k % 4];
    parts.push(
      box(1.7, 1.6, 1.5, tint, x, y - 2.5, 0),
      box(1.9, 0.18, 1.7, '#5b5752', x, y - 0.95, 0),
      box(0.1, 0.9, 0.1, '#5b5752', x, y - 1.0, 0),
    );
  }
  parts.push(colored(new THREE.CylinderGeometry(1.2, 1.2, 3.2, 10), rust).rotateX(Math.PI / 2));
  // A-frame legs from the hub to the ground on both faces.
  const h = foot + r;
  for (const z of [2.2, -2.2])
    for (const s of [-1, 1]) {
      const dx = s * r * 0.42;
      const len = Math.hypot(dx, h);
      const g = painted(new THREE.BoxGeometry(0.7, len, 0.7), (_x, y, _z, out) =>
        out.set(white).lerp(new THREE.Color('#5c8a3e'), 1 - smoothstep(-len / 2, -len / 2 + 6, y)),
      );
      g.translate(0, len / 2, 0)
        .rotateZ(Math.atan2(dx, h))
        .translate(dx, -h, z);
      parts.push(g);
    }
  return topLit(merge(parts), 0.8, 1.05);
}

/**
 * The trees beyond render.treeFar, ~20 triangles each: one crown in its type's colour on no
 * trunk (too far to see one). Also the woods' sun-shadow casters. Types as IvyScatter's.
 */
export function distantTreeGeometries(): THREE.BufferGeometry[] {
  const crown = (r: number, sx: number, sy: number, hex: string, y: number) =>
    topLit(colored(new THREE.IcosahedronGeometry(r, 0).scale(sx, sy, sx), hex, y), 0.7, 1.1);
  return [
    crown(3, 1, 1, '#94c56d', 5.6),
    crown(1.6, 1, 2.6, '#76a24c', 6),
    crown(1.3, 1.3, 0.7, '#66943f', 0.9),
    topLit(colored(new THREE.ConeGeometry(2.6, 8, 5), '#55957a', 6), 0.7, 1.1),
  ];
}
