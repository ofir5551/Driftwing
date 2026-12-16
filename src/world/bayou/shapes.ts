import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { mulberry32 } from '../noise';
import { colored, limb, lobe, painted, topLit } from '../Trees';
import {
  CABIN_HALF,
  DOCK_LEN,
  STACK_APART,
  STACK_AT,
  STACK_TOP,
  STEAMER_HD,
  STEAMER_HL,
} from './BayouLayout';

/**
 * Firefly Bayou's shapes, in metres, standing on y = 0 and facing +z: the trees (bald cypress,
 * live oak, mangrove on its prop roots, sabal palm, and the Old Cypress), all but the palm hung
 * with Spanish moss; the stilt cabin, its dock, a pirogue and a lantern post; the sunk paddle
 * steamer; cypress knees, lily pads, cattails, egrets, herons, alligators and floating logs.
 * Low poly, vertex coloured, flat shaded.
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

/**
 * Spanish moss: a strand hanging from (x, y, z), a thin three-sided cone point down, pale
 * grey-green, darker toward its tip.
 */
function moss(x: number, y: number, z: number, len: number, r: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, len, 3, 1, true).rotateX(Math.PI);
  return painted(g, (_x, py, _z, o) =>
    o.copy(MOSS_DARK).lerp(MOSS, smoothstep(-len / 2, len / 2, py)),
  ).translate(x, y - len / 2, z);
}

/** `n` moss strands hung round a ring of radius `r` at height `y` (seeded). */
function mossRing(
  n: number,
  r: number,
  y: number,
  len: number,
  seed: number,
  out: THREE.BufferGeometry[],
): void {
  const k = Config.bayou.moss;
  const count = Math.round(n * k);
  const rand = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const a = (i / Math.max(1, count)) * Math.PI * 2 + rand() * 0.8;
    const rr = r * (0.45 + 0.55 * rand());
    out.push(
      moss(
        Math.sin(a) * rr,
        y + (rand() - 0.5) * 1.2,
        Math.cos(a) * rr,
        len * (0.6 + 0.6 * rand()),
        0.22 + 0.15 * rand(),
      ),
    );
  }
}

/**
 * A bald cypress (~20 m at scale 1): a buttressed foot flaring out of the water, a straight
 * tapering trunk, and a flat-topped crown of feathery tiers hung with moss. `detail`: 2 near
 * (~150 triangles), 1 mid (~90), 0 distant (~30): a swamp is thousands of them.
 */
export function cypressGeometry(detail: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [
    // The buttress: wide at the waterline, fluted.
    painted(
      new THREE.CylinderGeometry(0.55, 1.6, 3.4, detail === 2 ? 6 : 4, 1, true),
      (x, y, z, o) => {
        const a = Math.atan2(x, z) * 4;
        o.set(BARK).lerp(new THREE.Color(BARK_PALE), 0.3 + 0.3 * Math.cos(a) + y * 0.05);
      },
      1.7,
    ),
    colored(
      new THREE.CylinderGeometry(0.3, 0.55, 12, detail === 2 ? 5 : 3, 1, true),
      BARK_PALE,
      9.4,
    ),
  ];
  const hues = ['#556f3c', '#5e7a42', '#678449', '#5a7440'];
  if (detail === 0) {
    // One broad flat crown: from afar a cypress is its silhouette.
    parts.push(lobe(4.2, 0, 15, 0, hues[seed % 4], seed * 7, 0.42));
    return topLit(merge(parts), 0.66, 1.1);
  }
  const tiers = detail === 2 ? 4 : 3;
  for (let i = 0; i < tiers; i++) {
    const u = i / (tiers - 1);
    const a = rand() * Math.PI * 2;
    const off = (1 - u * 0.5) * (1.5 + rand() * 1.3);
    const r = 3 + rand() * 1.3 - u * 0.5;
    parts.push(
      lobe(
        r,
        Math.sin(a) * off,
        11.5 + u * 6.6 + rand() * 0.6,
        Math.cos(a) * off,
        hues[i % 4],
        seed * 7 + i,
        0.48,
      ),
    );
  }
  // Limbs out to the tiers (near only).
  if (detail === 2)
    for (let i = 0; i < 2; i++) {
      const a = i * Math.PI + rand();
      parts.push(
        limb(Math.sin(a) * 2.6, 10.5 + i * 1.5, 12.5 + i * 1.6, Math.cos(a) * 2.6, 0.2, BARK),
      );
    }
  mossRing(detail === 2 ? 7 : 4, 3.2, 12, 3.4, seed + 11, parts);
  return topLit(merge(parts), 0.66, 1.1);
}

/**
 * A live oak (~12.5 m tall, ~18 m across at scale 1): a short thick trunk, heavy limbs
 * spreading low (near only), a broad flat crown of dark lobes, draped with moss.
 */
export function oakGeometry(detail: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [
    colored(new THREE.CylinderGeometry(0.6, 0.95, 4.2, detail === 2 ? 6 : 4, 1, true), BARK, 2.1),
  ];
  const hues = ['#435f34', '#4c6a39', '#55733e', '#4a6538'];
  if (detail === 0) {
    parts.push(lobe(7.5, 0, 8.6, 0, hues[seed % 4], seed * 5, 0.42));
    return topLit(merge(parts), 0.64, 1.1);
  }
  const limbs = detail === 2 ? 5 : 4;
  for (let i = 0; i < limbs; i++) {
    const a = (i / limbs) * Math.PI * 2 + rand() * 0.6;
    const out = 4.5 + rand() * 2.5;
    if (detail === 2 && i < 2)
      parts.push(limb(Math.sin(a) * out, 3.6, 6.4 + rand() * 1.2, Math.cos(a) * out, 0.42, BARK));
    parts.push(
      lobe(
        3.2 + rand() * 1.2,
        Math.sin(a) * out,
        8.3 + rand() * 1.3,
        Math.cos(a) * out,
        hues[i % 4],
        seed * 5 + i,
        0.55,
      ),
    );
  }
  mossRing(detail === 2 ? 7 : 4, 6.2, 7.6, 3.8, seed + 21, parts);
  return topLit(merge(parts), 0.64, 1.1);
}

/**
 * A red mangrove (~7 m): a broad dome of glossy dark leaves on a short trunk standing on a cage
 * of arching prop roots that reach out into the water (near only; mid-distance a few stubs).
 */
export function mangroveGeometry(detail: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [
    colored(
      new THREE.CylinderGeometry(0.2, 0.28, 3.4, detail === 2 ? 5 : 3, 1, true),
      '#6a5646',
      3.3,
    ),
  ];
  const hues = ['#3b6434', '#44703a', '#4d7a3f'];
  if (detail === 0) {
    parts.push(lobe(4.2, 0, 4.9, 0, hues[seed % 3], seed * 3, 0.6));
    return topLit(merge(parts), 0.66, 1.12);
  }
  const roots = detail === 2 ? 5 : 3;
  for (let i = 0; i < roots; i++) {
    const a = (i / roots) * Math.PI * 2 + rand() * 0.5;
    const r = 2.2 + rand() * 1.1;
    // Each root arches out from the trunk down into the mud.
    parts.push(limb(Math.sin(a) * r, -0.3, 2.6, Math.cos(a) * r, 0.11, '#7a6452'));
  }
  const lobes = 3;
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rand();
    parts.push(
      lobe(
        3 + rand() * 0.7,
        Math.sin(a) * 1.9,
        4.6 + rand() * 0.8,
        Math.cos(a) * 1.9,
        hues[i % 3],
        seed * 3 + i,
        0.68,
      ),
    );
  }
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
  if (detail === 0) {
    parts.push(lobe(2.2, 0, 9.1, 0, '#5b7d3e', seed, 0.5));
    const g0 = merge(parts);
    g0.rotateZ(lean);
    return topLit(g0, 0.7, 1.1);
  }
  if (detail === 2)
    parts.push(colored(new THREE.ConeGeometry(0.9, 1.6, 5, 1, true), '#7d6a4a', 8.2));
  const n = detail === 2 ? 8 : 5;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand() * 0.3;
    const up = i % 2 ? 0.25 : -0.35;
    const f = colored(new THREE.BoxGeometry(1.1, 0.06, 3.1), i % 3 ? '#5b7d3e' : '#66874a')
      .translate(0, 0, 1.55)
      .rotateX(-up)
      .rotateY(a)
      .translate(0, 9.1, 0);
    parts.push(f);
  }
  const g = merge(parts);
  g.rotateZ(lean);
  return topLit(g, 0.7, 1.1);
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
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2;
    const u = rand();
    const off = 3 + (1 - u * 0.6) * 9 * Math.sqrt(rand());
    parts.push(
      lobe(
        4.5 + rand() * 2.2,
        Math.sin(a) * off,
        29 + u * 11,
        Math.cos(a) * off,
        hues[i % 4],
        300 + i,
        0.5,
      ),
    );
  }
  mossRing(30, 12, 29, 6, 99, parts);
  mossRing(14, 6, 25, 5, 98, parts);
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

// --- Cabins ----------------------------------------------------------------------------------

const PLANK = '#8a7058';
const PLANK_DARK = '#6e5845';
const TIN = new THREE.Color('#8f7d6c');
const RUST = new THREE.Color('#9a5a3a');

/**
 * A stilt cabin (~6.6 m to the ridge over the water), facing +z: a plank box on posts over the
 * water's edge, a deep screened porch in front, a rusty tin roof and a stove pipe.
 */
export function cabinGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const H = CABIN_HALF;
  for (const x of [-H + 0.6, 0, H - 0.6])
    for (const z of [-H + 0.6, 0.2, H - 0.4])
      parts.push(
        colored(new THREE.BoxGeometry(0.28, 3.2, 0.28), '#5c4a3b', 0.4).translate(x, -0.2, z),
      );
  // The floor platform, the body and the porch.
  parts.push(colored(new THREE.BoxGeometry(H * 2 - 0.6, 0.25, H * 2 - 0.4), PLANK_DARK, 1.9));
  parts.push(
    painted(
      new THREE.BoxGeometry(H * 2 - 1.2, 3, 4.6),
      (_x, y, _z, o) => o.set(PLANK).multiplyScalar(0.9 + 0.12 * Math.sin(y * 9)),
      3.5,
    ).translate(0, 0, -1.2),
  );
  // Porch posts and rail.
  for (const x of [-H + 0.8, -1.4, 1.4, H - 0.8])
    parts.push(
      colored(new THREE.BoxGeometry(0.18, 2.7, 0.18), PLANK_DARK, 3.35).translate(x, 0, H - 0.6),
    );
  parts.push(
    colored(new THREE.BoxGeometry(H * 2 - 1.2, 0.12, 0.1), PLANK, 2.95).translate(0, 0, H - 0.6),
  );
  // A door and its dark frame.
  parts.push(colored(new THREE.BoxGeometry(1, 2.1, 0.1), '#4a3a2e', 3.1).translate(0.9, 0, 1.12));
  // The roof: two tin slopes over the whole, porch included, rust streaking down them.
  for (const s of [-1, 1]) {
    const slope = new THREE.BoxGeometry(H + 0.7, 0.12, H * 2 + 0.6);
    const roof = painted(slope, (x, _y, z, o) => {
      o.copy(TIN).lerp(RUST, 0.3 + 0.3 * Math.sin(x * 4 + z * 0.7) * Math.sin(z * 2.3));
    });
    roof.rotateZ(s * -0.5).translate(s * (H * 0.47), 5.6, 0);
    parts.push(roof);
  }
  // Gable ends.
  for (const z of [-H + 0.1, 1.05]) {
    const tri = new THREE.BufferGeometry();
    tri.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [-H + 0.6, 5, z, H - 0.6, 5, z, 0, 6.5, z, H - 0.6, 5, z, -H + 0.6, 5, z, 0, 6.5, z],
        3,
      ),
    );
    parts.push(colored(tri, PLANK));
  }
  parts.push(
    colored(new THREE.CylinderGeometry(0.13, 0.13, 1.6, 5, 1, true), '#3e3a36', 6.5).translate(
      -1.6,
      0,
      -2,
    ),
  );
  return merge(parts);
}

/** A plank dock running `DOCK_LEN` m out along +z from its foot, on posts. */
export function dockGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    painted(
      new THREE.BoxGeometry(1.7, 0.16, DOCK_LEN),
      (_x, _y, z, o) => o.set(PLANK).multiplyScalar(0.85 + 0.15 * Math.abs(Math.sin(z * 4.1))),
      0.95,
    ).translate(0, 0, DOCK_LEN / 2),
  ];
  for (let z = 1.5; z < DOCK_LEN; z += 3.5)
    for (const x of [-0.85, 0.85])
      parts.push(
        colored(new THREE.BoxGeometry(0.18, 2.6, 0.18), '#5c4a3b', -0.2).translate(x, 0, z),
      );
  return merge(parts);
}

/** A pirogue (~4.4 m): a narrow flat-bottomed swamp boat with pointed ends, a paddle across it. */
export function pirogueGeometry(): THREE.BufferGeometry {
  const hull = new THREE.CylinderGeometry(0.42, 0.42, 4.4, 8, 1, false, Math.PI / 2, Math.PI);
  hull.rotateX(Math.PI / 2);
  const pos = hull.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const t = 1 - Math.pow(Math.abs(z) / 2.2, 2.5);
    pos.setX(i, pos.getX(i) * Math.max(0.05, t));
  }
  hull.rotateZ(Math.PI);
  return merge([
    colored(hull, '#5a4636', 0.36),
    colored(new THREE.BoxGeometry(0.06, 0.05, 1.8), '#8a7058', 0.42)
      .rotateY(0.7)
      .translate(0.1, 0, 0.3),
  ]);
}

/** A post (~2.4 m) with a lantern hook at its top (the globe is a glow). */
export function postGeometry(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.BoxGeometry(0.16, 2.4, 0.16), '#5c4a3b', 1.2),
    colored(new THREE.BoxGeometry(0.5, 0.08, 0.08), '#3e3a36', 2.3).translate(0.2, 0, 0),
  ]);
}

// --- The steamer -----------------------------------------------------------------------------

const PAINT = new THREE.Color('#d6cfbd');
const PAINT_OLD = new THREE.Color('#a39a86');

/**
 * An old sternwheel paddle steamer (~34 m), bow toward +z, sunk to her main deck: the hull's
 * top just out of the water, two tiers of cabins with peeling white paint, a pilothouse, two
 * tall black stacks with flared crowns, the big paddle wheel at the stern, and green taking her
 * over (vines on the rails, moss hanging from the decks).
 */
export function steamerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const L = STEAMER_HL * 2;
  const W = STEAMER_HD * 2 - 1.4;
  const peel = (x: number, y: number, z: number, o: THREE.Color) =>
    o
      .copy(PAINT)
      .lerp(PAINT_OLD, 0.5 + 0.5 * Math.sin(x * 1.7 + z * 0.9) * Math.sin(y * 2.3 + z * 0.4));
  // The hull, its bow pointed.
  const hull = new THREE.BoxGeometry(W, 2.4, L - 4, 1, 1, 4);
  const hp = hull.getAttribute('position');
  for (let i = 0; i < hp.count; i++) {
    const z = hp.getZ(i);
    if (z > (L - 4) / 2 - 0.1) hp.setX(i, hp.getX(i) * 0.25);
  }
  parts.push(colored(hull, '#3e3530', -0.6).translate(0, 0, 2));
  parts.push(
    colored(new THREE.BoxGeometry(W + 0.4, 0.2, L - 6), '#6b5240', 0.7).translate(0, 0, 1),
  );
  // The main deck's cabins and the texas deck over them.
  parts.push(painted(new THREE.BoxGeometry(W - 1.6, 2.6, L - 12), peel, 2.1).translate(0, 0, -1));
  parts.push(
    colored(new THREE.BoxGeometry(W + 0.6, 0.2, L - 9), '#b8ae98', 3.5).translate(0, 0, -0.5),
  );
  parts.push(painted(new THREE.BoxGeometry(W - 3.4, 2.2, L - 18), peel, 4.7).translate(0, 0, -2));
  parts.push(
    colored(new THREE.BoxGeometry(W - 2.6, 0.18, L - 16), '#b8ae98', 5.9).translate(0, 0, -2),
  );
  // Rails, red trim and their posts.
  for (const s of [-1, 1]) {
    parts.push(
      colored(new THREE.BoxGeometry(0.1, 0.1, L - 9), '#8a3a2a', 4.4).translate(
        s * (W / 2 + 0.25),
        0,
        -0.5,
      ),
    );
    parts.push(
      colored(new THREE.BoxGeometry(0.12, 0.7, L - 9), '#d8d2c2', 4).translate(
        s * (W / 2 + 0.25),
        0,
        -0.5,
      ),
    );
  }
  // The pilothouse.
  parts.push(painted(new THREE.BoxGeometry(3.2, 2.2, 3.2), peel, 7.1).translate(0, 0, 4));
  parts.push(colored(new THREE.BoxGeometry(3.4, 0.4, 3.4), '#2e2a28', 8.4).translate(0, 0, 4));
  parts.push(colored(new THREE.BoxGeometry(3.24, 0.7, 3.24), '#2c3a40', 7.4).translate(0, 0, 4));
  // The stacks, crowned.
  for (const s of [-1, 1]) {
    parts.push(
      colored(
        new THREE.CylinderGeometry(0.55, 0.62, STACK_TOP - 5, 7, 1, true),
        '#2b2724',
        (STACK_TOP + 5) / 2,
      ).translate(s * STACK_APART, 0, STACK_AT),
    );
    parts.push(
      colored(
        new THREE.CylinderGeometry(1.0, 0.55, 1, 8, 1, true),
        '#3a332e',
        STACK_TOP - 0.3,
      ).translate(s * STACK_APART, 0, STACK_AT),
    );
  }
  // The stern wheel: a ring of buckets on spokes, half in the water.
  const wz = -STEAMER_HL + 0.6;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    parts.push(
      colored(new THREE.BoxGeometry(W - 1, 0.18, 0.9), '#7a3328')
        .rotateX(a)
        .translate(0, 1.2 + Math.cos(a) * 3, wz - Math.sin(a) * 3),
    );
    parts.push(
      colored(new THREE.BoxGeometry(0.16, 3, 0.16), '#5a4636', 0)
        .translate(0, 1.5, 0)
        .rotateX(a)
        .translate(W / 2 - 0.6, 1.2, wz),
    );
  }
  // Green taking her over: vines on the decks and moss hanging off the rails.
  for (let i = 0; i < 7; i++) {
    const z = -L / 2 + 6 + i * 3.8;
    parts.push(
      lobe(
        1.1 + (i % 3) * 0.3,
        (i % 2 ? 1 : -1) * (W / 2 - 0.4),
        3.9 + (i % 2) * 2.2,
        z,
        '#4f6b38',
        500 + i,
        0.6,
      ),
    );
  }
  for (let i = 0; i < 10; i++) {
    const z = -L / 2 + 5 + i * 2.6;
    parts.push(moss((i % 2 ? 1 : -1) * (W / 2 + 0.3), 3.5, z, 1.6 + (i % 3) * 0.6, 0.2));
  }
  return merge(parts);
}

// --- Small life and things ---------------------------------------------------------------------

/** A cypress knee: a knobbly stump poking out of the water (~0.8 m). */
export function kneeGeometry(): THREE.BufferGeometry {
  return colored(new THREE.ConeGeometry(0.28, 1.2, 5), BARK_PALE, 0.3);
}

/** A raft of lily pads (~2.5 m across), notched discs at the surface, one white bloom. */
export function lilyGeometry(): THREE.BufferGeometry {
  const rand = mulberry32(17);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = rand() * Math.PI * 2;
    const r = i === 0 ? 0 : 0.5 + rand() * 0.8;
    const s = 0.32 + rand() * 0.25;
    const pad = new THREE.CircleGeometry(s, 7, 0.5, Math.PI * 2 - 0.5)
      .rotateX(-Math.PI / 2)
      .rotateY(rand() * 6.28);
    parts.push(
      colored(pad, i % 2 ? '#4c7a3a' : '#5a8a42', 0.04).translate(
        Math.sin(a) * r,
        0,
        Math.cos(a) * r,
      ),
    );
  }
  parts.push(
    colored(new THREE.ConeGeometry(0.14, 0.16, 6, 1, true), '#f4f0e8', 0.12).rotateX(Math.PI),
  );
  parts.push(colored(new THREE.SphereGeometry(0.05, 4, 2), '#f2d35a', 0.1));
  return merge(parts);
}

/** A clump of cattails and sawgrass (~1.8 m) at the water's edge. */
export function reedGeometry(): THREE.BufferGeometry {
  const rand = mulberry32(23);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2;
    const r = rand() * 0.5;
    const h = 1.2 + rand() * 0.8;
    parts.push(
      colored(new THREE.ConeGeometry(0.08, h, 3, 1, true), i % 2 ? '#6f8a44' : '#8a9a52', h / 2)
        .rotateZ((rand() - 0.5) * 0.3)
        .translate(Math.sin(a) * r, 0, Math.cos(a) * r),
    );
  }
  for (let i = 0; i < 2; i++)
    parts.push(
      colored(new THREE.CylinderGeometry(0.06, 0.06, 0.32, 4), '#5a3e2a', 1.7 + i * 0.15).translate(
        i * 0.25 - 0.1,
        0,
        0.1,
      ),
    );
  return merge(parts);
}

/** A wading bird facing +z: an egret (white, ~1 m) or a great blue heron (grey-blue, ~1.3 m). */
export function waderGeometry(heron: boolean): THREE.BufferGeometry {
  const body = heron ? '#7f8ea0' : '#f6f4ee';
  const neck = heron ? '#c9ccd0' : '#f2f0e9';
  const k = heron ? 1.3 : 1;
  const parts: THREE.BufferGeometry[] = [
    colored(new THREE.SphereGeometry(0.22, 6, 4).scale(0.8, 0.75, 1.5), body, 0.75),
    colored(new THREE.BoxGeometry(0.03, 0.72, 0.03), '#2a2622', 0.36).translate(0.05, 0, 0),
    colored(new THREE.BoxGeometry(0.03, 0.72, 0.03), '#2a2622', 0.36).translate(-0.05, 0, 0),
    colored(new THREE.CylinderGeometry(0.03, 0.045, 0.5, 4, 1, true), neck, 0.25)
      .rotateX(0.35)
      .translate(0, 0.85, 0.22),
    colored(new THREE.SphereGeometry(0.06, 5, 3), neck, 1.3).translate(0, 0, 0.32),
    colored(new THREE.ConeGeometry(0.025, 0.24, 4), '#e0b030', 0)
      .rotateX(Math.PI / 2)
      .translate(0, 1.29, 0.46),
  ];
  const g = merge(parts);
  g.scale(k, k, k);
  return g;
}

/** An alligator lazing at the surface (~3.6 m), facing +z: only its back, snout and eyes show. */
export function gatorGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    painted(new THREE.SphereGeometry(0.45, 7, 4).scale(0.9, 0.35, 3.4), (_x, y, _z, o) =>
      o.set('#33392a').lerp(new THREE.Color('#4a5236'), y > 0.1 ? 1 : 0),
    ),
    colored(new THREE.SphereGeometry(0.2, 6, 3).scale(1, 0.45, 2.6), '#3a4030', 0.02).translate(
      0,
      0,
      1.85,
    ),
  ];
  for (const s of [-1, 1])
    parts.push(
      colored(new THREE.SphereGeometry(0.07, 4, 3), '#4c5236', 0.12).translate(s * 0.13, 0, 1.15),
    );
  // Scutes down the back.
  for (let i = 0; i < 6; i++)
    parts.push(
      colored(new THREE.ConeGeometry(0.06, 0.12, 4), '#2c3124', 0.16).translate(
        0,
        0,
        0.7 - i * 0.4,
      ),
    );
  return merge(parts);
}

/** A grey log floating in the still water (~5 m). */
export function logGeometry(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.CylinderGeometry(0.28, 0.34, 5, 6, 1).rotateX(Math.PI / 2), '#6a5e52', 0.05),
    colored(new THREE.CylinderGeometry(0.08, 0.1, 1.1, 4).rotateZ(1.1), '#6a5e52', 0.25).translate(
      0.5,
      0,
      1,
    ),
  ]);
}

/** A lit window pane (0.8 x 0.7 m) facing +z. */
export function paneGeometry(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(0.8, 0.7);
}

/** A lantern's globe (~0.4 m). */
export function globeGeometry(): THREE.BufferGeometry {
  return new THREE.OctahedronGeometry(0.2, 1);
}

/**
 * A saw palmetto clump (~56 triangles, ~1.2 m): stiff fans on short stems spreading out of the
 * litter, each fan three blades wide, darker at the heart.
 */
export function palmettoGeometry(): THREE.BufferGeometry {
  const pts: number[] = [];
  const rand = mulberry32(41);
  const n = 7;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rand() * 0.5;
    const tilt = 0.35 + rand() * 0.5;
    const len = 0.8 + rand() * 0.4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // The stem's end, then the fan's rim, three points across.
    const sx = ca * len * 0.35;
    const sz = sa * len * 0.35;
    const sy = 0.35 + 0.25 * (1 - tilt);
    const rim = (s: number): number[] => {
      const b = a + s * 0.42;
      const r = len;
      return [Math.cos(b) * r, sy + 0.35 * (1 - tilt) + 0.15 * Math.abs(s), Math.sin(b) * r];
    };
    const r0 = rim(-1);
    const r1 = rim(-0.33);
    const r2 = rim(0.33);
    const r3 = rim(1);
    pts.push(sx, sy, sz, ...r1, ...r0, sx, sy, sz, ...r2, ...r1, sx, sy, sz, ...r3, ...r2);
    // The stem.
    pts.push(0, 0, 0, sx + sa * 0.04, sy, sz - ca * 0.04, sx - sa * 0.04, sy, sz + ca * 0.04);
  }
  const both: number[] = [...pts];
  for (let k = 0; k < pts.length; k += 9)
    both.push(...pts.slice(k, k + 3), ...pts.slice(k + 6, k + 9), ...pts.slice(k + 3, k + 6));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(both, 3));
  const out = painted(g, (x, y, z, o) =>
    o
      .set('#3d5a30')
      .lerp(new THREE.Color('#7a9152'), smoothstep(0.2, 1.0, Math.hypot(x, z)))
      .multiplyScalar(0.9 + y * 0.2),
  );
  // Light from above, as the grass is: fans seen edge-on would go black.
  const nrm = out.getAttribute('normal');
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  return out;
}
