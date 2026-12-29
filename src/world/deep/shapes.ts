import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lerp, smoothstep } from '../../core/math';
import { createNoise2D, mulberry32 } from '../noise';
import { colored, painted } from '../Trees';
import { ARCH_R, ARCH_TUBE, BONES, HOUSE, HULL, spireRadius, TEMPLE, WHALE } from './DeepLayout';

/**
 * Whalesong Deep's shapes, each built once and drawn instanced. Lengths in metres; the foot (or,
 * for what swims, the middle) at the origin, the long axis along +z. `solid` is toon-lit and
 * painted per vertex, `glow` (lamps, portholes, living light) is lit after dark and in the deep.
 */
export interface Shape {
  solid: THREE.BufferGeometry;
  glow: THREE.BufferGeometry | null;
}

type ColorAt = (x: number, y: number, z: number, out: THREE.Color) => void;

const UP = new THREE.Vector3(0, 1, 0);
const hex = (h: string): THREE.Color => new THREE.Color(h);

/** As `painted`, but keeping the shape's smooth normals (rock and flesh rather than facets). */
function smooth(g: THREE.BufferGeometry, colorAt: ColorAt): THREE.BufferGeometry {
  g.computeVertexNormals();
  const ng = g.index ? g.toNonIndexed() : g;
  const pos = ng.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    colorAt(pos.getX(i), pos.getY(i), pos.getZ(i), c);
    col.set([c.r, c.g, c.b], i * 3);
  }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.deleteAttribute('uv');
  return ng;
}

const merge = (list: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(list)!;

/** A tapered round bar between two points. */
function bar(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  r0: number,
  r1: number,
  color: string,
  sides = 5,
  open = false,
): THREE.BufferGeometry {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), sides, 1, open);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return colored(g, color);
}

const ROCK = hex('#6d6a86');
const ROCK_LOW = hex('#3f4568');
const ROCK_TOP = hex('#a79a94');

/** Reef rock: cool and dark at the foot, paler where the light falls. */
const rockPaint =
  (top: number): ColorAt =>
  (_x, y, _z, out) =>
    out
      .copy(ROCK_LOW)
      .lerp(ROCK, smoothstep(0, top * 0.4, y))
      .lerp(ROCK_TOP, smoothstep(top * 0.7, top, y) * 0.6);

/** The reef arch: a lumpy half ring, its feet driven well into the ground. */
export function archShape(seed: number): Shape {
  const noise = createNoise2D(seed + 1100);
  const g = new THREE.TorusGeometry(ARCH_R, ARCH_TUBE, 14, 46, Math.PI * 1.16);
  g.rotateZ(-Math.PI * 0.08);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const a = Math.atan2(y, x);
    const cx = Math.cos(a) * ARCH_R;
    const cy = Math.sin(a) * ARCH_R;
    const around = Math.atan2(z, Math.hypot(x, y) - ARCH_R);
    // Inside the collision's round tube but for a few knuckles; the feet spread.
    const n = noise(a * 4.2, Math.sin(around) * 1.4 + Math.cos(around) * 0.7);
    const n2 = noise(a * 13, around * 1.3);
    const k = 0.9 + 0.12 * n + 0.06 * n2 + 0.55 * smoothstep(8, -8, y);
    p.setXYZ(i, cx + (x - cx) * k, cy + (y - cy) * k, z * k);
  }
  const list = [smooth(g, rockPaint(ARCH_R + 6))];
  return { solid: merge(list), glow: null };
}

/** A spire one metre high (scaled up by its height), its shelves by `spireRadius`. */
export function spireGeometry(seed: number, shape: 0 | 1): Shape {
  const noise = createNoise2D(seed + 1110 + shape);
  const pts: THREE.Vector2[] = [];
  const ROWS = 34;
  for (let i = 0; i <= ROWS; i++) {
    const t = i / ROWS;
    pts.push(new THREE.Vector2(i === ROWS ? 0.01 : spireRadius(t, 1, shape), t));
  }
  const g = new THREE.LatheGeometry(pts, 20);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const a = Math.atan2(x, z);
    const k = 0.93 + 0.1 * noise(Math.cos(a) * 1.3 + y * 6, Math.sin(a) * 1.3 + 4);
    p.setXYZ(i, x * k, y, z * k);
  }
  // Painted on a metre of height: smooth normals come from the shape as it will stand.
  g.scale(1, 100, 1);
  const s = smooth(g, rockPaint(100));
  s.scale(1, 0.01, 1);
  // Undo the normals' stretch: three re-stretches them by the instance's own scale.
  return { solid: s, glow: null };
}

const PLANK = hex('#5d4a42');
const PLANK_LOW = hex('#33423f');
const MOSS = hex('#5f8a6a');

/** The galleon: a broken wooden hull on her side, masts askew, a light still in her stern. */
export function wreckShape(seed: number): Shape {
  const rand = mulberry32(seed + 1120);
  const L = HULL.a;
  // Half breadth and sheer along her length (u: -1 stern .. 1 bow).
  const breadth = (u: number): number =>
    HULL.h * (u > 0 ? Math.sqrt(1 - u ** 3.2) : 0.72 + 0.28 * Math.cos((u * Math.PI) / 2));
  const sheer = (u: number): number => 3.6 + 2.6 * u * u + (u < -0.55 ? 4.2 : 0);
  const keel = (u: number): number => -HULL.v * (1 - 0.35 * Math.max(0, u) ** 3) + 1;
  const strakes = (inside: boolean): THREE.BufferGeometry => {
    const N = 26;
    const M = 9;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      const u = -1 + (2 * i) / N;
      for (let s = 0; s < 2; s++)
        for (let j = 0; j <= M; j++) {
          const t = j / M;
          const b =
            breadth(Math.min(u, 0.995)) * Math.sin(Math.min(1, t * 1.35) * (Math.PI / 2)) ** 0.8;
          const y = lerp(keel(u), sheer(u), t ** 1.15);
          const k = inside ? 0.93 : 1;
          pos.push((s ? 1 : -1) * b * k, y + (inside ? 0.5 : 0), u * L * (inside ? 0.98 : 1));
        }
    }
    const at = (i: number, s: number, j: number): number => (i * 2 + s) * (M + 1) + j;
    for (let i = 0; i < N; i++)
      for (let s = 0; s < 2; s++)
        for (let j = 0; j < M; j++) {
          // She broke amidships and lost planks along the upper side.
          const gone = (i > 11 && i < 15 && j > 3) || (j > 5 && rand() < 0.2);
          if (gone) continue;
          const [a, b, c, d] = [at(i, s, j), at(i + 1, s, j), at(i + 1, s, j + 1), at(i, s, j + 1)];
          if (s === 1) idx.push(a, d, b, b, d, c);
          else idx.push(a, b, d, b, c, d);
        }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return painted(g, (_x, y, z, out) => {
      const plank = 0.86 + 0.26 * (Math.abs(Math.sin(y * 2.4 + z * 0.05)) > 0.35 ? 1 : 0);
      out
        .copy(PLANK_LOW)
        .lerp(PLANK, smoothstep(-8, 3, y))
        .multiplyScalar(plank * (inside ? 0.5 : 1));
      out.lerp(
        MOSS,
        0.35 * smoothstep(0.2, 0.9, Math.sin(z * 0.42) * Math.cos(y * 0.6 + z * 0.13)),
      );
    });
  };
  const list = [strakes(false), strakes(true)];
  // Ribs standing in the break, and the deck fore and aft of it.
  for (let k = 0; k < 7; k++) {
    const z = -8 + k * 2.7;
    const u = z / L;
    for (const s of [-1, 1]) {
      const b = breadth(u);
      list.push(bar([s * b * 0.62, -7, z], [s * b * 0.97, -1.5, z], 0.35, 0.32, '#4a3d38', 4));
      list.push(
        bar([s * b * 0.97, -1.5, z], [s * b * 0.93, 2.5 + rand() * 2, z], 0.32, 0.2, '#4a3d38', 4),
      );
    }
  }
  const deck = (z0: number, z1: number, y: number): THREE.BufferGeometry =>
    colored(
      new THREE.BoxGeometry(breadth((z0 + z1) / 2 / L) * 1.7, 0.5, z1 - z0).translate(
        0,
        0,
        (z0 + z1) / 2,
      ),
      '#6b5a4c',
      y,
    );
  list.push(deck(9, 27, 3), deck(-19, -10, 2.6), deck(-32, -19, 6.6));
  list.push(colored(new THREE.BoxGeometry(12.6, 7.4, 1).translate(0, 0, -31.6), '#5a463c', 4.4));
  // Masts: one standing, one snapped, the bowsprit; torn sails gone green.
  list.push(bar([0, 2, 17], [-1.5, 33, 15], 0.75, 0.35, '#54453d', 6));
  list.push(bar([-9.5, 21, 16.4], [8, 22.5, 15.4], 0.35, 0.35, '#54453d', 5));
  list.push(bar([0, 2, -14], [2, 13, -15], 0.8, 0.7, '#54453d', 6));
  list.push(bar([2, 12, -15], [20, 1, -21], 0.6, 0.35, '#54453d', 6));
  list.push(bar([0, 5, 30], [0, 13, 46], 0.55, 0.25, '#54453d', 5));
  const sail = new THREE.PlaneGeometry(15, 13, 5, 4);
  const sp = sail.getAttribute('position');
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    const y = sp.getY(i);
    const torn = y < -5 ? 3.4 * Math.abs(Math.sin(x * 1.9)) : 0;
    sp.setXYZ(i, x, y + torn, 1.8 * Math.cos(x * 0.2) * Math.cos(y * 0.16));
  }
  sail.translate(-1, 14.8, 16.2);
  list.push(
    painted(sail, (_x, y, _z, out) =>
      out.set('#93a596').multiplyScalar(0.7 + 0.35 * smoothstep(8, 21, y)),
    ),
  );
  const lean = (g: THREE.BufferGeometry): THREE.BufferGeometry =>
    g.rotateZ(HULL.lean).translate(0, 6, 0);
  const glow: THREE.BufferGeometry[] = [];
  for (const x of [-4, -1.35, 1.35, 4])
    glow.push(colored(new THREE.BoxGeometry(1.5, 2.1, 0.3).translate(x, 0, -32.2), '#8ff2d0', 5.2));
  glow.push(colored(new THREE.IcosahedronGeometry(0.7, 1).translate(0, 0, -33), '#ffd48a', 9.6));
  return { solid: lean(merge(list)), glow: lean(merge(glow)) };
}

const YELLOW = hex('#f2b63c');
const YELLOW_LOW = hex('#b8683a');

const shell: ColorAt = (_x, y, _z, out) =>
  out.copy(YELLOW_LOW).lerp(YELLOW, smoothstep(HOUSE.lift - 9, HOUSE.lift + 2, y));

/** The undersea house: a yellow dome on stout legs with pods all round, portholes, and its boat. */
export function houseShape(): Shape {
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const pane = (at: THREE.Vector3, out: THREE.Vector3, r: number, color: string): void => {
    const q = new THREE.Quaternion().setFromUnitVectors(UP, out);
    const ring = new THREE.TorusGeometry(r * 1.12, r * 0.2, 5, 14).rotateX(Math.PI / 2);
    solid.push(colored(ring.applyQuaternion(q).translate(at.x, at.y, at.z), '#d8d2c4'));
    const g = new THREE.CylinderGeometry(r, r, 0.3, 12).applyQuaternion(q);
    glow.push(colored(g.translate(at.x, at.y, at.z), color));
  };
  const globe = (x: number, y: number, z: number, r: number, panes: number, turn: number): void => {
    solid.push(smooth(new THREE.SphereGeometry(r * 0.985, 22, 14).translate(x, y, z), shell));
    // A belt and ribs, as a diving bell is built.
    solid.push(
      colored(
        new THREE.TorusGeometry(r, r * 0.05, 5, 26).rotateX(Math.PI / 2).translate(x, y, z),
        '#c8553d',
      ),
    );
    for (let k = 0; k < panes; k++) {
      const a = turn + (k / panes) * Math.PI * 2;
      const n = new THREE.Vector3(Math.sin(a), 0.34, Math.cos(a)).normalize();
      pane(new THREE.Vector3(x, y, z).addScaledVector(n, r * 0.985), n, r * 0.19, '#ffdc9a');
    }
    pane(new THREE.Vector3(x, y + r * 0.985, z), UP, r * 0.24, '#fff0cc');
  };
  const legs = (x: number, z: number, y: number, r: number, n: number): void => {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + 0.5;
      const sx = Math.sin(a);
      const cz = Math.cos(a);
      solid.push(
        bar(
          [x + sx * r * 0.6, y, z + cz * r * 0.6],
          [x + sx * r * 1.15, -4, z + cz * r * 1.15],
          r * 0.07,
          r * 0.09,
          '#8a5a48',
          6,
        ),
      );
    }
  };
  globe(0, HOUSE.lift, 0, HOUSE.dome, 9, 0.35);
  legs(0, 0, HOUSE.lift - 9, HOUSE.dome, 6);
  for (let k = 0; k < HOUSE.pods; k++) {
    const t = (k / HOUSE.pods) * Math.PI * 2;
    // `siteDist` measures the pods round the house from its long axis (+z), turning to +x.
    const x = Math.sin(t) * HOUSE.out;
    const z = Math.cos(t) * HOUSE.out;
    globe(x, HOUSE.lift - 2, z, HOUSE.pod, 6, t);
    legs(x, z, HOUSE.lift - 8, HOUSE.pod, 4);
    solid.push(
      bar(
        [x * 0.4, HOUSE.lift - 2, z * 0.4],
        [x * 0.78, HOUSE.lift - 2, z * 0.78],
        2.6,
        2.6,
        '#e2a13a',
        12,
      ),
    );
    for (const u of [0.46, 0.56, 0.66])
      glow.push(
        colored(
          new THREE.SphereGeometry(0.62, 8, 6).translate(x * u, HOUSE.lift + 0.3, z * u),
          '#ffe6b0',
        ),
      );
  }
  // The moon pool's light under the dome, and a mast with its lamp.
  glow.push(
    colored(
      new THREE.CylinderGeometry(4.6, 4.6, 0.4, 18),
      '#8ff0ff',
      HOUSE.lift - HOUSE.dome + 0.4,
    ),
  );
  solid.push(bar([0, HOUSE.lift + 12, 0], [0, HOUSE.lift + 24, 0], 0.4, 0.22, '#c8553d', 6));
  glow.push(colored(new THREE.IcosahedronGeometry(0.85, 1), '#ff9a6a', HOUSE.lift + 24.6));
  // The little submarine moored alongside.
  const at = new THREE.Vector3(-21, HOUSE.lift + 5, 6);
  const hull = new THREE.SphereGeometry(1, 16, 12).scale(2.3, 2.2, 4.4).translate(at.x, at.y, at.z);
  solid.push(
    smooth(hull, (_x, y, _z, out) =>
      out.set('#d8503c').lerp(hex('#f7e3bd'), y > at.y + 0.3 ? 1 : 0),
    ),
  );
  solid.push(
    colored(
      new THREE.CylinderGeometry(0.95, 1.1, 1.5, 10).translate(at.x, 0, at.z),
      '#d8503c',
      at.y + 2.5,
    ),
  );
  solid.push(
    colored(new THREE.TorusGeometry(1.2, 0.22, 5, 12).translate(at.x, at.y, at.z - 4.9), '#c9a24a'),
  );
  solid.push(
    colored(new THREE.BoxGeometry(0.25, 2.2, 1.6).translate(at.x, at.y, at.z - 4), '#c9a24a'),
  );
  glow.push(
    colored(
      new THREE.SphereGeometry(1.45, 10, 8).translate(at.x, at.y + 0.2, at.z + 3.3),
      '#fff0c0',
    ),
  );
  for (const s of [-1, 1])
    glow.push(
      colored(
        new THREE.SphereGeometry(0.5, 8, 6).translate(at.x + s * 2.1, at.y + 0.3, at.z + 0.4),
        '#ffe6b0',
      ),
    );
  return { solid: merge(solid), glow: merge(glow) };
}

const MARBLE = hex('#d5cfbe');
const MARBLE_LOW = hex('#6d8088');

/** The drowned temple: two rows of columns along an open nave, some snapped, weed over all. */
export function templeShape(seed: number): Shape {
  const rand = mulberry32(seed + 1140);
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const stone: ColorAt = (x, y, z, out) => {
    const weed = Math.sin(x * 0.9 + z * 0.3) * Math.sin(y * 0.55 + z * 0.4);
    out
      .copy(MARBLE_LOW)
      .lerp(MARBLE, smoothstep(0, 22, y))
      .lerp(MOSS, 0.55 * smoothstep(0.35, 0.85, weed));
  };
  const put = (g: THREE.BufferGeometry): void => {
    solid.push(painted(g, stone));
  };
  const row = TEMPLE.nave + TEMPLE.row;
  // Steps, sunk a little in the silt.
  for (const [k, w] of [1.4, 0.7, 0].entries())
    put(
      new THREE.BoxGeometry((row + 5) * 2 + w * 3, 1.1, TEMPLE.half * 2 + 8 + w * 3).translate(
        0,
        k * 0.9 - 0.4,
        0,
      ),
    );
  const N = 8;
  for (const s of [-1, 1])
    for (let k = 0; k < N; k++) {
      const z = lerp(-TEMPLE.half + 3, TEMPLE.half - 3, k / (N - 1));
      const x = s * row;
      const whole = rand() < 0.68 || k === 0;
      const h = whole ? TEMPLE.top - 5.4 : 5 + rand() * 12;
      const shaft = new THREE.CylinderGeometry(1.75, 2.15, h, 9, 3).translate(x, 2 + h / 2, z);
      put(shaft);
      put(new THREE.BoxGeometry(5.4, 1.2, 5.4).translate(x, 2.4, z));
      if (whole) put(new THREE.CylinderGeometry(2.9, 1.8, 1.5, 8).translate(x, h + 2.4, z));
      else
        put(
          new THREE.CylinderGeometry(1.7, 1.9, 7, 8)
            .rotateX(Math.PI / 2 - 0.12)
            .rotateY(rand() * 3)
            .translate(x + s * 7, 2.4, z + 3),
        );
      // A brazier at each column's foot, burning cold with living light.
      if (k % 2 === 0) {
        put(new THREE.CylinderGeometry(0.95, 0.4, 1.4, 7).translate(x - s * 3.7, 3, z));
        glow.push(
          colored(new THREE.IcosahedronGeometry(0.7, 1).translate(x - s * 3.7, 0, z), '#6ff0e0', 4),
        );
      }
    }
  // What still stands of the architrave, and a gable at the far end.
  for (const s of [-1, 1])
    for (const [z0, z1] of [
      [-TEMPLE.half, -8],
      [6, 22],
    ])
      put(
        new THREE.BoxGeometry(6, 2.4, z1 - z0).translate(s * row, TEMPLE.top - 1.2, (z0 + z1) / 2),
      );
  return { solid: merge(solid), glow: merge(glow) };
}

/** The great whale's bones: a vault of ribs over the silt, its spine along the top, the skull. */
export function bonesShape(): Shape {
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const bone: ColorAt = (_x, y, _z, out) =>
    out.set('#7f9298').lerp(hex('#efe6d2'), smoothstep(0, 15, y));
  const N = 11;
  for (let k = 0; k < N; k++) {
    const t = k / (N - 1);
    const z = lerp(-BONES.half * 0.72, BONES.half * 0.86, t);
    const r = BONES.r * (0.62 + 0.38 * Math.sin(Math.PI * (0.18 + 0.72 * t)));
    const top = BONES.top - 0.6;
    for (const s of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const a = (i / 8) * 2.45;
        pts.push(
          new THREE.Vector3(
            s * Math.sin(a) * r,
            top / 2 + Math.cos(a) * (top / 2) - (a > 2 ? 1 : 0),
            z - 3.4 * Math.sin(a * 0.7),
          ),
        );
      }
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.62, 5);
      solid.push(smooth(g, bone));
      if (k % 2 === (s > 0 ? 0 : 1))
        glow.push(
          colored(
            new THREE.IcosahedronGeometry(0.42, 0).translate(
              pts[3 + (k % 3)].x,
              pts[3 + (k % 3)].y,
              pts[3 + (k % 3)].z,
            ),
            '#ff8fb4',
          ),
        );
    }
  }
  for (let k = 0; k < 24; k++) {
    const z = lerp(-BONES.half * 1.25, BONES.half * 0.98, k / 23);
    const drop = z < -BONES.half * 0.72 ? ((-z - BONES.half * 0.72) / 18) ** 2 * 9 : 0;
    const w = k < 5 ? 1 + k * 0.18 : 1.9;
    solid.push(
      painted(new THREE.BoxGeometry(w * 1.5, w * 1.1, 1.7).translate(0, BONES.top - drop, z), bone),
    );
    solid.push(
      painted(
        new THREE.BoxGeometry(0.4, w * 1.4, 0.8).translate(0, BONES.top - drop + w, z - 0.3),
        bone,
      ),
    );
  }
  // The skull: a broad crown and two long jaws laid on the silt.
  const zs = BONES.half + 4;
  solid.push(smooth(new THREE.SphereGeometry(1, 14, 10).scale(7, 6, 7).translate(0, 8, zs), bone));
  solid.push(
    smooth(new THREE.SphereGeometry(1, 12, 8).scale(3.4, 2.4, 15).translate(0, 7, zs + 13), bone),
  );
  for (const s of [-1, 1]) {
    const jaw = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 5.6, 5, zs),
      new THREE.Vector3(s * 9.4, 1.4, zs + 12),
      new THREE.Vector3(s * 1.2, 1, zs + 29),
    ]);
    solid.push(smooth(new THREE.TubeGeometry(jaw, 12, 0.95, 6), bone));
    solid.push(
      colored(new THREE.IcosahedronGeometry(1.5, 1).translate(s * 5.9, 8.6, zs + 2.6), '#23303c'),
    );
    glow.push(
      colored(new THREE.IcosahedronGeometry(0.55, 1).translate(s * 6.9, 8.8, zs + 3.4), '#8ff2ff'),
    );
  }
  return { solid: merge(solid), glow: merge(glow) };
}

// --- The reef's gardens ---------------------------------------------------------------------

/** Pale at the tips, as living coral is: instance colour does the rest. */
const tips =
  (h: number, dark = 0.55): ColorAt =>
  (_x, y, _z, out) =>
    out.setRGB(1, 1, 1).multiplyScalar(lerp(dark, 1.12, smoothstep(0, h, y)));

// `lite`: the shape the smaller plants take (there are many more of them).

/** Staghorn: a thicket of forking branches, ~3.4 m high. */
export function staghornGeometry(seed: number, lite: boolean): THREE.BufferGeometry {
  const rand = mulberry32(seed + 1150);
  const list: THREE.BufferGeometry[] = [];
  const grow = (
    x: number,
    y: number,
    z: number,
    a: number,
    tilt: number,
    len: number,
    r: number,
    d: number,
  ): void => {
    const nx = x + Math.sin(a) * Math.sin(tilt) * len;
    const ny = y + Math.cos(tilt) * len;
    const nz = z + Math.cos(a) * Math.sin(tilt) * len;
    list.push(bar([x, y, z], [nx, ny, nz], r, r * 0.6, '#ffffff', 3, true));
    if (d <= 0) return;
    for (let k = 0; k < 2; k++)
      grow(
        nx,
        ny,
        nz,
        a + (k ? 1 : -1) * (0.7 + rand()),
        tilt * 0.55 + rand() * 0.35,
        len * 0.74,
        r * 0.66,
        d - 1,
      );
  };
  const n = lite ? 4 : 6;
  for (let k = 0; k < n; k++)
    grow(0, -0.3, 0, (k / 6) * 6.28 + rand(), 0.35 + rand() * 0.5, 1.45, 0.24, 1);
  return painted(merge(list), tips(3.2));
}

/** Table coral: broad plates on short stems, ~2.6 m high, 5 m across. */
export function tableGeometry(lite: boolean): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];
  for (const [x, y, z, r] of [
    [0, 2.5, 0, 2.6],
    [1.7, 1.5, 1, 1.8],
    [-1.5, 1.1, -0.9, 1.5],
  ]) {
    list.push(
      new THREE.CylinderGeometry(r, r * 0.78, 0.26, lite ? 7 : 10)
        .translate(x, y, z)
        .toNonIndexed(),
    );
    list.push(
      new THREE.CylinderGeometry(r * 0.62, 0.3, y * 0.9, 5, 1, true)
        .translate(x * 0.7, y * 0.5, z * 0.7)
        .toNonIndexed(),
    );
  }
  return painted(merge(list), (_x, y, _z, out) =>
    out.setRGB(1, 1, 1).multiplyScalar(lerp(0.5, 1.08, smoothstep(0.4, 2.5, y))),
  );
}

/** Brain coral: a grooved dome ~1.6 m across, scaled up to a room's size. */
export function brainGeometry(lite: boolean): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, lite ? 1 : 2);
  return painted(
    g.scale(1, 0.72, 1),
    (x, y, z, out) => {
      const groove =
        Math.sin(x * 9 + Math.sin(z * 7) * 1.6) * Math.sin(z * 8 + Math.sin(y * 9) * 1.4);
      out
        .setRGB(1, 1, 1)
        .multiplyScalar(lerp(0.6, 1.05, smoothstep(-0.5, 0.6, y)) * (groove > 0 ? 1.06 : 0.84));
    },
    0.25,
  );
}

/** A sea fan: a flat lace of ribs standing across the current, ~3.6 m high. */
export function fanGeometry(seed: number, lite: boolean): THREE.BufferGeometry {
  const rand = mulberry32(seed + 1160);
  const pos: number[] = [];
  const ribbon = (x0: number, y0: number, x1: number, y1: number, w0: number, w1: number): void => {
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / l;
    const ny = (x1 - x0) / l;
    const a = [x0 + nx * w0, y0 + ny * w0];
    const b = [x0 - nx * w0, y0 - ny * w0];
    const c = [x1 - nx * w1, y1 - ny * w1];
    const d = [x1 + nx * w1, y1 + ny * w1];
    for (const v of [a, b, c, a, c, d]) pos.push(v[0], v[1], 0.12 * Math.sin(v[0] * 1.4));
  };
  const grow = (x: number, y: number, a: number, len: number, w: number, d: number): void => {
    const nx = x + Math.sin(a) * len;
    const ny = y + Math.cos(a) * len;
    ribbon(x, y, nx, ny, w, w * 0.72);
    if (d <= 0) return;
    const n = d > 2 ? 3 : 2;
    for (let k = 0; k < n; k++)
      grow(
        nx,
        ny,
        a + (k - (n - 1) / 2) * 0.62 + (rand() - 0.5) * 0.24,
        len * 0.78,
        w * 0.7,
        d - 1,
      );
  };
  if (lite) grow(0, -0.2, 0, 1.2, 0.15, 3);
  else grow(0, -0.2, 0, 0.95, 0.13, 4);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return painted(g, tips(3.4, 0.7));
}

/** A cluster of tube sponges, open at the top, ~3 m high. */
export function spongeGeometry(seed: number, lite: boolean): THREE.BufferGeometry {
  const rand = mulberry32(seed + 1170);
  const list: THREE.BufferGeometry[] = [];
  const n = lite ? 3 : 5;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 6.28 + rand();
    const h = 1.5 + rand() * 1.7;
    const r = 0.28 + rand() * 0.16;
    const out = k ? 0.75 : 0;
    const g = new THREE.LatheGeometry(
      [
        [r * 0.7, -0.2],
        [r * 0.95, h * 0.4],
        [r * 1.25, h],
        [r * 0.85, h - 0.02],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      5,
    );
    g.rotateZ(-Math.sin(a) * 0.16 * (k ? 1 : 0)).rotateX(Math.cos(a) * 0.16 * (k ? 1 : 0));
    list.push(g.translate(Math.sin(a) * out, 0, Math.cos(a) * out).toNonIndexed());
  }
  return painted(merge(list), tips(2.6, 0.6));
}

/** Deep coral: bare curling whips, each with a lantern of living light at its tip. */
export function lanternCoral(seed: number, lite: boolean): Shape {
  const rand = mulberry32(seed + 1180);
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const n = lite ? 5 : 7;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 6.28 + rand() * 0.6;
    const h = 2.2 + rand() * 3.6;
    const out = 0.5 + rand() * 1.7;
    const mid: [number, number, number] = [
      Math.sin(a) * out * 0.35,
      h * 0.6,
      Math.cos(a) * out * 0.35,
    ];
    const top: [number, number, number] = [Math.sin(a) * out, h, Math.cos(a) * out];
    solid.push(
      bar([0, -0.3, 0], mid, 0.13, 0.1, '#7a6f9a', 3, true),
      bar(mid, top, 0.1, 0.05, '#9d8fc0', 3, true),
    );
    glow.push(
      colored(
        new THREE.IcosahedronGeometry(0.2 + rand() * 0.16, 0).translate(top[0], 0, top[2]),
        '#ffffff',
        top[1],
      ),
    );
  }
  return { solid: merge(solid), glow: merge(glow) };
}

/** A boulder ~2 m across. */
export function boulderGeometry(seed: number): THREE.BufferGeometry {
  const noise = createNoise2D(seed + 1190);
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.2 * noise(p.getX(i) * 1.3 + 5, p.getZ(i) * 1.3 + p.getY(i));
    p.setXYZ(i, p.getX(i) * k * 1.15, p.getY(i) * k * 0.8, p.getZ(i) * k);
  }
  return painted(g, rockPaint(0.9), 0.15);
}

/** A stalk of giant kelp one metre high (stretched to its height): blades all the way up. */
export function kelpGeometry(blades: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const low = hex('#3d5a34');
  const mid = hex('#8a8f3a');
  const top = hex('#d3b04c');
  const c = new THREE.Color();
  const v = (x: number, y: number, z: number, k: number): void => {
    pos.push(x, y, z);
    c.copy(low)
      .lerp(mid, smoothstep(0, 0.5, y))
      .lerp(top, smoothstep(0.55, 1, y) * 0.8);
    c.multiplyScalar(k);
    col.push(c.r, c.g, c.b);
  };
  const tri = (a: number[], b: number[], d: number[], k: number): void => {
    v(a[0], a[1], a[2], k);
    v(b[0], b[1], b[2], k);
    v(d[0], d[1], d[2], k);
  };
  // The stem, two crossed ribbons.
  for (const [x, z] of [
    [0.16, 0],
    [0, 0.16],
  ])
    for (let i = 0; i < 6; i++) {
      const y0 = i / 6;
      const y1 = (i + 1) / 6;
      tri([-x, y0, -z], [x, y0, z], [x, y1, z], 0.6);
      tri([-x, y0, -z], [x, y1, z], [-x, y1, -z], 0.6);
    }
  for (let i = 0; i < blades; i++) {
    const t = (i + 0.6) / blades;
    const y = t ** 0.86;
    const a = i * 2.4;
    const l = lerp(2.6, 4.6, Math.sin(t * Math.PI)) * (t > 0.93 ? 1.5 : 1);
    const sx = Math.sin(a);
    const cz = Math.cos(a);
    const w = 0.6;
    const droop = 0.012 + 0.03 * (1 - t);
    const base = [sx * 0.12, y, cz * 0.12];
    const m0 = [sx * l * 0.5 + cz * w, y + 0.016, cz * l * 0.5 - sx * w];
    const m1 = [sx * l * 0.5 - cz * w, y + 0.01, cz * l * 0.5 + sx * w];
    const end = [sx * l, y - droop + (t > 0.93 ? 0.05 : 0), cz * l];
    const k = 0.85 + 0.3 * ((i * 0.618) % 1);
    tri(base, m0, m1, k);
    tri(m0, end, m1, k * 1.12);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // Lit as a mass, not as flat blades: normals lean out and up.
  const nor = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const n = new THREE.Vector3(pos[i], 1.1, pos[i + 2]).normalize();
    nor.set([n.x, n.y, n.z], i);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

/** A warm vent's chimneys, their throats aglow: the foot of a column of bubbles. */
export function ventShape(seed: number): Shape {
  const rand = mulberry32(seed + 1200);
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * 6.28 + rand() * 0.5;
    const d = 15 + rand() * 9;
    const h = 5 + rand() * 9;
    const x = Math.sin(a) * d;
    const z = Math.cos(a) * d;
    const g = new THREE.CylinderGeometry(0.9, 2.9 + rand(), h, 8, 4).translate(x, h / 2 - 1.6, z);
    solid.push(
      painted(g, (_x, y, _z, out) =>
        out.set('#3a3550').lerp(hex('#b08a74'), smoothstep(h * 0.3, h, y)),
      ),
    );
    glow.push(
      colored(
        new THREE.CylinderGeometry(0.62, 0.72, 0.5, 8).translate(x, 0, z),
        '#ff9a5c',
        h - 1.6,
      ),
    );
  }
  return { solid: merge(solid), glow: merge(glow) };
}

// --- What swims -----------------------------------------------------------------------------

/** One reef fish, ~1 m long, nose along +z: deep body, forked tail; white parts take its colour. */
export function fishGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const v = (p: number[], k: number): void => {
    pos.push(p[0], p[1], p[2]);
    col.push(k, k, k);
  };
  const tri = (a: number[], b: number[], c: number[], k: number): void => {
    v(a, k);
    v(b, k);
    v(c, k);
  };
  const nose = [0, 0, 0.5];
  const back = [0, 0.21, 0.08];
  const belly = [0, -0.19, 0.1];
  const tail = [0, 0.01, -0.34];
  for (const s of [-1, 1]) {
    const side = [s * 0.085, 0, 0.14];
    tri(nose, s > 0 ? back : side, s > 0 ? side : back, 0.95);
    tri(nose, s > 0 ? side : belly, s > 0 ? belly : side, 1.12);
    tri(tail, s > 0 ? side : back, s > 0 ? back : side, 0.8);
    tri(tail, s > 0 ? belly : side, s > 0 ? side : belly, 1);
  }
  tri(tail, [0, 0.19, -0.56], [0, 0.0, -0.45], 0.7);
  tri(tail, [0, 0.0, -0.45], [0, -0.17, -0.56], 0.7);
  tri(back, [0, 0.3, -0.1], [0, 0.1, -0.18], 0.62);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** A humpback: long flippers, a grooved pale throat, broad flukes. `half` long each way. */
export function whaleGeometry(): THREE.BufferGeometry {
  const H = WHALE.half;
  const G = WHALE.girth;
  const N = 30;
  const M = 20;
  // Girth along the body from the flukes' root (t 0) to the snout (t 1).
  const girth = (t: number): number =>
    G *
    (0.13 + 0.87 * smoothstep(0, 0.55, t)) *
    Math.sqrt(1 - smoothstep(0.74, 1.0, t) ** 2.2 * 0.985);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const z = lerp(-H * 0.84, H, t);
    const r = girth(t);
    for (let j = 0; j < M; j++) {
      const a = (j / M) * Math.PI * 2;
      const c = Math.cos(a);
      let x = Math.sin(a) * r * 0.96;
      let y = c * r;
      // A flat, broad rostrum over a full throat; the tail stock is taller than wide.
      const head = smoothstep(0.66, 0.95, t);
      y *= c > 0 ? 1 - 0.42 * head : 1 + 0.12 * smoothstep(0.45, 0.75, t) * (1 - head * 0.6);
      x *= 1 - 0.45 * (1 - smoothstep(0, 0.3, t));
      y += 0.5 * smoothstep(0.35, 0, t);
      pos.push(x, y, z);
    }
  }
  for (let i = 0; i < N; i++)
    for (let j = 0; j < M; j++) {
      const a = i * M + j;
      const b = i * M + ((j + 1) % M);
      idx.push(a, a + M, b, b, a + M, b + M);
    }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  body.setIndex(idx);
  const back = hex('#3b4a68');
  const pale = hex('#cfd8dc');
  const skin = createNoise2D(77);
  const paintSkin: ColorAt = (x, y, z, out) => {
    const throat = smoothstep(-H * 0.05, H * 0.4, z);
    const line = lerp(-G * 0.8, -G * 0.05, throat);
    out
      .copy(back)
      .lerp(pale, smoothstep(line + 0.35, line - 0.5, y + skin(x * 0.4, z * 0.3) * 0.5));
    // The throat's grooves, and scattered barnacle scars.
    if (y < line && z > 0) out.multiplyScalar(Math.sin(x * 5.2) > 0.2 ? 0.8 : 1);
    if (skin(x * 1.6 + 9, z * 1.4 + y) > 0.72) out.lerp(pale, 0.55);
    if (y > G * 0.35) out.multiplyScalar(1.12);
  };
  const list = [smooth(body, paintSkin)];
  const slab = (pts: number[][], thick: number): THREE.BufferGeometry => {
    // A fin from an outline (fan about its first point), given a little thickness.
    const p: number[] = [];
    const mid = [0, 1, 2].map((k) => pts.reduce((s, q) => s + q[k], 0) / pts.length);
    for (const up of [thick, -thick])
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const m = [mid[0], mid[1] + up, mid[2]];
        p.push(...m, ...(up > 0 ? a : b), ...(up > 0 ? b : a));
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    return g;
  };
  const tz = -H * 0.84;
  for (const s of [-1, 1]) {
    const flip = [
      [s * 3.2, -1.5, H * 0.42],
      [s * 7, -3.0, H * 0.3],
      [s * 11.2, -4.6, H * 0.02],
      [s * 11.6, -4.9, -H * 0.09],
      [s * 7.2, -3.3, H * 0.08],
      [s * 3.2, -1.7, H * 0.24],
    ];
    list.push(
      painted(slab(s > 0 ? flip : flip.reverse(), 0.3), (x, _y, _z, out) =>
        out.copy(back).lerp(pale, smoothstep(3, 9, Math.abs(x)) * 0.75),
      ),
    );
    const fluke = [
      [0, 0.5, tz + 1.8],
      [s * 3.4, 0.5, tz - 0.4],
      [s * 6.6, 0.7, tz - 4],
      [s * 3.4, 0.5, tz - 2.9],
      [0, 0.5, tz - 1.9],
    ];
    list.push(
      painted(slab(s > 0 ? fluke : fluke.reverse(), 0.22), (_x, _y, _z, out) => out.copy(back)),
    );
    list.push(
      colored(new THREE.IcosahedronGeometry(0.24, 1).translate(s * 3.15, 0.2, H * 0.62), '#0d1420'),
    );
  }
  const dorsal = new THREE.ConeGeometry(0.9, 1.5, 4)
    .scale(0.35, 1, 1.5)
    .translate(0, G * 0.86, -H * 0.24);
  list.push(colored(dorsal, '#34425e'));
  return merge(list);
}

/** A manta ray, ~7 m from tip to tip: a broad diamond, horns by its mouth, a whip of a tail. */
export function mantaGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const push = (...p: number[][]): void => p.forEach((q) => pos.push(q[0], q[1], q[2]));
  const edge = (t: number): [number, number] => [lerp(1.7, -0.5, t ** 1.5), lerp(-1.5, -0.9, t)];
  const N = 6;
  for (const s of [-1, 1])
    for (let i = 0; i < N; i++) {
      const t0 = i / N;
      const t1 = (i + 1) / N;
      const x0 = s * t0 * 3.6;
      const x1 = s * t1 * 3.6;
      const [a0, b0] = edge(t0);
      const [a1, b1] = edge(t1);
      const th = (t: number): number => 0.34 * (1 - t) ** 1.4;
      for (const up of [1, -1]) {
        const q = [
          [x0, 0, a0],
          [x1, 0, a1],
          [x1, up * th(t1), (a1 + b1) / 2],
          [x0, up * th(t0), (a0 + b0) / 2],
          [x1, 0, b1],
          [x0, 0, b0],
        ];
        const f = up * s > 0;
        const tri = (a: number[], b: number[], c: number[]): void =>
          f ? push(a, b, c) : push(a, c, b);
        tri(q[0], q[1], q[2]);
        tri(q[0], q[2], q[3]);
        tri(q[3], q[2], q[4]);
        tri(q[3], q[4], q[5]);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const list = [
    painted(g, (x, y, z, out) => {
      out.set(y >= 0 ? '#2f3d5c' : '#e6ecec');
      if (y >= 0 && Math.abs(Math.abs(x) - 0.9) < 0.6 && z > 0.3) out.set('#a9b8c4');
    }),
    bar([0, 0, -1.4], [0, 0.1, -5], 0.09, 0.02, '#2f3d5c', 4),
  ];
  for (const s of [-1, 1])
    list.push(bar([s * 0.55, 0, 1.5], [s * 0.42, -0.08, 2.4], 0.16, 0.06, '#2f3d5c', 4));
  return merge(list);
}

/** A green turtle, ~2.4 m long. */
export function turtleGeometry(): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];
  const dome = new THREE.SphereGeometry(1, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(
    0.92,
    0.46,
    1.15,
  );
  list.push(
    painted(dome, (x, y, z, out) => {
      const plate = Math.sin(x * 6) * Math.sin(z * 5.2);
      out
        .set('#6d7a3e')
        .lerp(hex('#b48a4a'), plate > 0 ? 0.55 : 0.1)
        .multiplyScalar(0.8 + y * 0.7);
    }),
  );
  list.push(
    colored(
      new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(
        0.88,
        0.2,
        1.1,
      ),
      '#e8dcae',
    ),
  );
  list.push(
    colored(
      new THREE.IcosahedronGeometry(0.3, 1).scale(0.85, 0.8, 1.25).translate(0, 0.08, 1.42),
      '#8f9a5c',
    ),
  );
  for (const s of [-1, 1]) {
    const fore = new THREE.SphereGeometry(1, 8, 5)
      .scale(0.95, 0.06, 0.27)
      .rotateY(s * 0.5)
      .translate(s * 1.45, 0, 0.62);
    const hind = new THREE.SphereGeometry(1, 6, 4)
      .scale(0.4, 0.05, 0.2)
      .rotateY(s * -0.6)
      .translate(s * 0.85, 0, -0.95);
    list.push(colored(fore, '#8f9a5c'), colored(hind, '#7f8a50'));
  }
  return merge(list);
}

/**
 * A lantern jellyfish with a bell of radius 1 (rim at y 0). `aArm` is 0 on the bell and runs
 * 0..1 down its frilled arms and trailing threads, which the shader swings.
 */
export function jellyGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const arm: number[] = [];
  const SEG = 18;
  const rows: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * (Math.PI / 2);
    rows.push([Math.sin(a), Math.cos(a) * 0.78]);
  }
  rows.push([0.95, -0.12], [0.8, -0.05]);
  const tri = (a: number[], b: number[], c: number[]): void => {
    for (const p of [a, b, c]) {
      pos.push(p[0], p[1], p[2]);
      arm.push(p[3] ?? 0);
    }
  };
  const at = (r: number, y: number, k: number): number[] => {
    const a = (k / SEG) * Math.PI * 2;
    const scallop = y < 0.05 ? 1 + 0.05 * Math.cos(k * Math.PI) : 1;
    return [Math.sin(a) * r * scallop, y, Math.cos(a) * r * scallop];
  };
  for (let i = 0; i < rows.length - 1; i++)
    for (let k = 0; k < SEG; k++) {
      const [r0, y0] = rows[i];
      const [r1, y1] = rows[i + 1];
      if (r0 > 0) tri(at(r0, y0, k), at(r1, y1, k), at(r0, y0, k + 1));
      tri(at(r0, y0, k + 1), at(r1, y1, k), at(r1, y1, k + 1));
    }
  const strand = (a: number, r: number, len: number, w: number, n: number): void => {
    const sx = Math.sin(a);
    const cz = Math.cos(a);
    for (let i = 0; i < n; i++) {
      const t0 = i / n;
      const t1 = (i + 1) / n;
      const p = (t: number, s: number): number[] => {
        const ww = w * (1 - t * 0.75) * (1 + 0.35 * Math.sin(t * 22)) * s;
        return [
          sx * r * (1 - t * 0.35) + cz * ww,
          0.05 - t * len,
          cz * r * (1 - t * 0.35) - sx * ww,
          t,
        ];
      };
      tri(p(t0, -1), p(t1, -1), p(t0, 1));
      tri(p(t0, 1), p(t1, -1), p(t1, 1));
    }
  };
  for (let k = 0; k < 4; k++) strand((k / 4) * 6.283 + 0.4, 0.26, 2.5, 0.17, 9);
  for (let k = 0; k < 12; k++)
    strand((k / 12) * 6.283, 0.9, 2.1 + ((k * 0.618) % 1) * 1.5, 0.018, 7);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aArm', new THREE.Float32BufferAttribute(arm, 1));
  // Round, not faceted: the glow at its rim follows the bell's curve.
  const nor = new Float32Array(pos.length);
  for (let i = 0; i < arm.length; i++) {
    const n =
      arm[i] > 0
        ? new THREE.Vector3(pos[i * 3], 0.1, pos[i * 3 + 2])
        : new THREE.Vector3(pos[i * 3], Math.max(pos[i * 3 + 1], 0) * 1.5 + 0.05, pos[i * 3 + 2]);
    n.normalize();
    nor.set([n.x, n.y, n.z], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}
