import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { soften } from '../jerusalem/geometry';
import { mulberry32 } from '../noise';
import { colored, limb, lobe, painted, topLit } from '../Trees';

/**
 * Firefly Bayou's forest, in metres, standing on y = 0: bald cypress, live oak, mangrove on its
 * prop roots and sabal palm, all but the palm hung with Spanish moss, and the Old Cypress.
 *
 * Each kind has one plan of its crown (where its lobes sit, how big, what colour), and its three
 * details are that same crown drawn with fewer triangles: the near one adds limbs, sprigs at the
 * rim and more moss, the distant one has eight-sided lobes. So a tree keeps its silhouette as the
 * bird comes up to it, where three separately drawn shapes changed into one another in sight.
 */

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
};

/** Nominal heights (m at scale 1) of the tree types, so the scatter can fit them under the canopy. */
export const TREE_HEIGHT = [20, 12.5, 7, 10, 1];

const BARK = '#6e5d50';
const BARK_PALE = '#8a7a6a';
const MOSS = new THREE.Color('#a6ac94');
const MOSS_DARK = new THREE.Color('#7f8770');

/** One mass of leaves: radius, centre, height over width, colour. */
interface Lobe {
  r: number;
  x: number;
  y: number;
  z: number;
  squash: number;
  hex: string;
  seed: number;
}

/** Turns an octahedron from standing on a corner to lying on a face. */
const ON_A_FACE = new THREE.Quaternion().setFromUnitVectors(
  new THREE.Vector3(1, 1, 1).normalize(),
  new THREE.Vector3(0, 1, 0),
);

/**
 * A lobe at a detail: the lumpy icosahedron of `Trees` near and mid, an octahedron (8 triangles)
 * far off, resting on a face: flat on top as a crown is (on a corner it made spruces of them),
 * and stretched to fill the same outline. Its normals are rounded, so it takes the
 * light as one soft mass at every detail, not as facets that change with the triangle count.
 */
function leaves(l: Lobe, detail: number): THREE.BufferGeometry {
  const k = Config.bayou.leafSoft;
  if (detail > 0)
    return soften(
      lobe(l.r, l.x, l.y, l.z, l.hex, l.seed, l.squash),
      l.x,
      l.y,
      l.z,
      l.r,
      l.r * l.squash,
      l.r,
      k,
    );
  const r = l.r * 1.15;
  const h = l.r * l.squash * 1.4;
  const c = new THREE.Color(l.hex);
  const cool = new THREE.Color(l.hex).offsetHSL(0.03, 0.02, -0.08);
  const g = new THREE.OctahedronGeometry(1, 0)
    .applyQuaternion(ON_A_FACE)
    .rotateX(0.36) // a little off the level, each its own way, or a crown is a stack of slabs
    .rotateY(l.seed * 1.7)
    .scale(r, h, r);
  const o = painted(
    g,
    (_x, y, _z, out) => out.copy(cool).lerp(c, smoothstep(-h * 0.6, h * 0.4, y)),
    l.y,
  ).translate(l.x, 0, l.z);
  return soften(o, l.x, l.y, l.z, r, h, r, k);
}

/**
 * Sprigs standing out of the crown's rim (near only): flat four-pointed leaves of foliage, each
 * tilted its own way, that fray the outline the smooth lobes would leave.
 */
function sprigs(crown: readonly Lobe[], per: number, seed: number, out: THREE.BufferGeometry[]) {
  const rand = mulberry32(seed);
  const c = new THREE.Color();
  const under = new THREE.Color();
  for (const l of crown)
    for (let i = 0; i < per; i++) {
      const a = ((i + rand() * 0.7) / per) * Math.PI * 2;
      const r = l.r * (0.3 + 0.16 * rand());
      const h = r * 0.42;
      const d = l.r * 0.84;
      const x = l.x + Math.sin(a) * d;
      const y = l.y + (rand() - 0.3) * l.r * l.squash * 0.7;
      const z = l.z + Math.cos(a) * d;
      c.set(l.hex).offsetHSL(0, 0.02, 0.03);
      under.set(l.hex).offsetHSL(0.03, 0.02, -0.06);
      const g = new THREE.OctahedronGeometry(1, 0)
        .scale(r * 0.85, h, r)
        .rotateX((rand() - 0.35) * 0.7)
        .rotateY(a);
      const o = painted(g, (_x, py, _z, q) => q.copy(under).lerp(c, smoothstep(-h, h, py)), y);
      out.push(soften(o.translate(x, 0, z), l.x, l.y, l.z, l.r, l.r * l.squash, l.r, 0.9));
    }
}

/**
 * Spanish moss: a strand hanging from (x, y, z), a thin three-sided cone point down, pale
 * grey-green, darker toward its tip.
 */
export function moss(
  x: number,
  y: number,
  z: number,
  len: number,
  r: number,
): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, len, 3, 1, true).rotateX(Math.PI);
  return painted(g, (_x, py, _z, o) =>
    o.copy(MOSS_DARK).lerp(MOSS, smoothstep(-len / 2, len / 2, py)),
  ).translate(x, y - len / 2, z);
}

/**
 * `n` moss strands hung under the crown's lobes, near their rims. Strand `i` hangs in the same
 * place whatever `n` is, so a farther detail keeps the first few of the nearer one's.
 */
function hang(
  crown: readonly Lobe[],
  n: number,
  len: number,
  seed: number,
  out: THREE.BufferGeometry[],
): void {
  const rand = mulberry32(seed);
  const count = Math.round(n * Config.bayou.moss);
  for (let i = 0; i < count; i++) {
    const l = crown[i % crown.length];
    const a = rand() * Math.PI * 2;
    const d = l.r * (0.45 + 0.45 * rand());
    const long = len * (0.5 + 0.7 * rand());
    const w = 0.2 + 0.18 * rand();
    out.push(
      moss(l.x + Math.sin(a) * d, l.y - l.r * l.squash * 0.3, l.z + Math.cos(a) * d, long, w),
    );
  }
}

/** How many moss strands hang from a tree at each detail (distant, mid, near). */
const STRANDS = [0, 5, 13];

/**
 * A bald cypress (~20 m at scale 1): a buttressed foot flaring out of the water, a straight
 * tapering trunk, and a flat-topped crown of feathery tiers hung with moss.
 */
export function cypressGeometry(detail: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const hues = ['#556f3c', '#5e7a42', '#678449', '#5a7440'];
  const crown: Lobe[] = [];
  for (let i = 0; i < 4; i++) {
    const u = i / 3;
    // Small tiers wind up the trunk, out to its sides, under the broad flat top that is an old
    // cypress's silhouette.
    const a = i * 2.3 + rand() * 0.7;
    const off = (1 - u) * (2 + rand() * 0.9) + 0.3;
    crown.push({
      r: 2.4 + u * 1.5 + rand() * 0.5,
      x: Math.sin(a) * off,
      y: 11.6 + 6.3 * Math.pow(u, 0.8),
      z: Math.cos(a) * off,
      squash: 0.44,
      hex: hues[i],
      seed: seed * 7 + i,
    });
  }
  const parts: THREE.BufferGeometry[] = [];
  if (detail === 0) {
    // One tapered three-sided stem: buttress and trunk together, a few pixels wide.
    parts.push(colored(new THREE.CylinderGeometry(0.3, 1.0, 16, 3, 1, true), BARK, 8));
  } else {
    // The buttress: wide at the waterline, fluted.
    parts.push(
      painted(
        new THREE.CylinderGeometry(0.55, 1.6, 3.4, detail === 2 ? 7 : 4, 1, true),
        (x, y, z, o) => {
          const a = Math.atan2(x, z) * 4;
          o.set(BARK).lerp(new THREE.Color(BARK_PALE), 0.3 + 0.3 * Math.cos(a) + y * 0.05);
        },
        1.7,
      ),
      colored(
        // Its foot sunk in the buttress: end to end, the water showed through the seam.
        new THREE.CylinderGeometry(0.3, 0.58, 12.6, detail === 2 ? 5 : 3, 1, true),
        BARK_PALE,
        9.1,
      ),
    );
  }
  // The broad top is the tree against the sky: it keeps its full shape however far off.
  crown.forEach((l, i) => parts.push(leaves(l, i === 3 ? Math.max(1, detail) : detail)));
  if (detail === 2) {
    for (const l of crown.slice(0, 2)) parts.push(limb(l.x, l.y - 1.6, l.y, l.z, 0.2, BARK));
    sprigs(crown, 3, seed + 31, parts);
  }
  hang(crown, STRANDS[detail], 3.6, seed + 11, parts);
  return topLit(merge(parts), 0.66, 1.1);
}

/**
 * A live oak (~12.5 m tall, ~18 m across at scale 1): a short thick trunk, heavy limbs
 * spreading low (near only), a broad domed crown of dark lobes, draped with moss.
 */
export function oakGeometry(detail: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const hues = ['#435f34', '#4c6a39', '#55733e', '#4a6538'];
  const crown: Lobe[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rand() * 0.6;
    const out = 4.4 + rand() * 1.8;
    crown.push({
      r: 3.7 + rand() * 1,
      x: Math.sin(a) * out,
      y: 7.7 + rand() * 1.1,
      z: Math.cos(a) * out,
      squash: 0.55,
      hex: hues[i],
      seed: seed * 5 + i,
    });
  }
  // The crown's top closes over the four: an oak is a dome, not a ring.
  crown.push({ r: 4.2, x: 0.4, y: 10.2, z: -0.3, squash: 0.5, hex: '#5a7a42', seed: seed * 5 + 9 });
  const parts: THREE.BufferGeometry[] = [
    colored(
      new THREE.CylinderGeometry(0.6, 0.95, detail ? 5.4 : 7, [3, 4, 6][detail], 1, true),
      BARK,
      detail ? 2.7 : 3.5,
    ),
  ];
  for (const l of crown) parts.push(leaves(l, detail));
  if (detail === 2) {
    for (const l of crown.slice(0, 4))
      parts.push(limb(l.x * 0.85, 3.4, l.y - 0.6, l.z * 0.85, 0.42, BARK));
    sprigs(crown, 3, seed + 33, parts);
  }
  hang(crown, STRANDS[detail], 3.8, seed + 21, parts);
  return topLit(merge(parts), 0.64, 1.1);
}

/**
 * A red mangrove (~7 m): a broad dome of glossy dark leaves on a short trunk standing on a cage
 * of arching prop roots that reach out into the water (fewer of them farther off).
 */
export function mangroveGeometry(detail: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const hues = ['#3b6434', '#44703a', '#4d7a3f'];
  const crown: Lobe[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + rand();
    crown.push({
      r: 2.8 + rand() * 0.7,
      x: Math.sin(a) * 1.9,
      y: 4.4 + rand() * 0.7,
      z: Math.cos(a) * 1.9,
      squash: 0.66,
      hex: hues[i],
      seed: seed * 3 + i,
    });
  }
  const parts: THREE.BufferGeometry[] = [
    colored(
      new THREE.CylinderGeometry(
        0.2,
        detail ? 0.28 : 0.9,
        detail ? 3.4 : 4.4,
        detail === 2 ? 5 : 3,
        1,
        true,
      ),
      '#6a5646',
      detail ? 3.3 : 2,
    ),
  ];
  const roots = [0, 3, 6][detail];
  for (let i = 0; i < roots; i++) {
    // Each root arches out from the trunk down into the mud.
    const a = i * 2.2 + rand() * 0.5;
    const r = 2.2 + rand() * 1.1;
    parts.push(limb(Math.sin(a) * r, 2.6, -0.3, Math.cos(a) * r, 0.13, '#7a6452'));
  }
  for (const l of crown) parts.push(leaves(l, detail));
  if (detail === 2) sprigs(crown, 3, seed + 35, parts);
  return topLit(merge(parts), 0.66, 1.12);
}

/** A sabal palm (~10 m): a slim grey trunk, a brown skirt of old fronds, a fan of green ones. */
export function palmGeometry(detail: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const lean = (rand() - 0.5) * 0.12;
  const parts: THREE.BufferGeometry[] = [
    colored(
      new THREE.CylinderGeometry(0.22, 0.3, 8.6, detail === 2 ? 5 : 3, 1, true),
      '#8a7d6a',
      4.3,
    ),
  ];
  if (detail === 2)
    parts.push(colored(new THREE.ConeGeometry(0.9, 1.6, 5, 1, true), '#7d6a4a', 8.2));
  // Fronds: folded leaves, wide in the middle, drooping to a point; every detail has the first
  // six, so the fan keeps its star from afar.
  const n = [6, 6, 11][detail];
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + rand() * 0.3;
    const lift = i % 2 ? 0.95 : 0.1;
    parts.push(frond(a, lift, 3.3, i % 3 ? '#5b7d3e' : '#66874a', detail > 0));
  }
  const g = merge(parts);
  g.rotateZ(lean);
  return topLit(g, 0.7, 1.1);
}

/** A palm frond from the trunk's head out along yaw `a`: both faces drawn, 4 or 8 triangles. */
function frond(a: number, lift: number, len: number, hex: string, bend: boolean) {
  const w = 0.62;
  const mid = len * 0.5;
  const tip = lift - 1.1;
  // Root, left and right shoulders, spine at the shoulders, tip.
  const R = [0, 0, 0];
  const S = [0, lift, mid];
  const l = [-w, lift - 0.22, mid];
  const r = [w, lift - 0.22, mid];
  const T = [0, tip, len];
  const faces = bend ? [R, S, l, R, r, S, S, T, l, S, r, T] : [R, r, l, l, r, T];
  const v: number[] = [];
  for (let i = 0; i < faces.length; i += 3) {
    v.push(...faces[i], ...faces[i + 1], ...faces[i + 2]);
    v.push(...faces[i], ...faces[i + 2], ...faces[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return colored(g.rotateY(a), hex, 9);
}

/**
 * The Old Cypress: centuries old, `top` m tall, a huge fluted foot, a massive trunk splitting
 * into heavy limbs, a wide flat crown of many tiers, and moss hanging thick from all of it.
 */
export function giantGeometry(top: number): THREE.BufferGeometry {
  const rand = mulberry32(77);
  const k = top / 44;
  const parts: THREE.BufferGeometry[] = [
    painted(
      new THREE.CylinderGeometry(1.6, 4.6, 7, 12, 2, true),
      (x, y, z, o) => {
        const a = Math.atan2(x, z) * 6;
        o.set(BARK).lerp(new THREE.Color(BARK_PALE), 0.35 + 0.35 * Math.cos(a) + y * 0.03);
      },
      3.5,
    ),
    colored(new THREE.CylinderGeometry(1.0, 1.6, 20, 9, 1, true), BARK_PALE, 17),
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand() * 0.5;
    const out = 7 + rand() * 6;
    parts.push(limb(Math.sin(a) * out, 22, 30 + rand() * 5, Math.cos(a) * out, 0.6, BARK));
  }
  const hues = ['#4f6a38', '#587340', '#617d46', '#546e3c'];
  const crown: Lobe[] = [];
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2;
    const u = rand();
    const off = 3 + (1 - u * 0.6) * 9 * Math.sqrt(rand());
    crown.push({
      r: 4.5 + rand() * 2.2,
      x: Math.sin(a) * off,
      y: 29 + u * 11,
      z: Math.cos(a) * off,
      squash: 0.5,
      hex: hues[i % 4],
      seed: 300 + i,
    });
  }
  for (const l of crown) parts.push(leaves(l, 2));
  sprigs(crown, 5, 97, parts);
  hang(crown, 64, 6, 99, parts);
  // Knees round its foot.
  for (let i = 0; i < 14; i++) {
    const a = rand() * Math.PI * 2;
    const r = 6 + rand() * 9;
    parts.push(
      colored(new THREE.ConeGeometry(0.35, 0.9 + rand(), 5), BARK_PALE, 0.4).translate(
        Math.sin(a) * r,
        0,
        Math.cos(a) * r,
      ),
    );
  }
  const g = merge(parts);
  g.scale(k, k, k);
  return topLit(g, 0.6, 1.12);
}
