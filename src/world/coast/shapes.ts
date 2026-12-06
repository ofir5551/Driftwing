import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { smoothstep } from '../../core/math';
import { Anim, anim } from '../highlands/shapes';
import { colored, jitter, painted, topLit } from '../Trees';
import { stackProfile } from './CoastLayout';

/**
 * Low-poly shapes for the Storm Coast, each merged into one vertex-coloured geometry for one
 * instanced draw: the stacks (lathed from the layout's profile), the villages' houses and
 * chapel, the piers, fishing boats, gorse and the lamps' glass.
 */

const box = (w: number, h: number, d: number, hex: string, x = 0, y = 0, z = 0) =>
  colored(new THREE.BoxGeometry(w, h, d), hex, y).translate(x, 0, z);

/** A gable roof: a triangular prism along z (the ridge), eaves overhanging the walls. */
function gable(w: number, h: number, d: number, hex: string, y: number, rough = 0) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, steps: rough ? 3 : 1 });
  g.translate(0, 0, -d / 2);
  if (rough) jitter(g, rough, 31);
  const base = new THREE.Color(hex);
  const ridge = base.clone().offsetHSL(0, 0, 0.05);
  return painted(g, (_x, py, _z, out) => out.copy(base).lerp(ridge, py / h), y);
}

/** Where each stack silhouette's tiers end (shares of its height): the beds it broke along. */
const TIERS = [
  [0.06, 0.2, 0.36, 0.52, 0.66, 0.8, 0.92, 1],
  [0.06, 0.18, 0.3, 0.42, 0.54, 0.64, 0.74, 0.83, 0.91, 1],
  [0.05, 0.14, 0.3, 0.48, 0.64, 0.8, 0.93, 1],
] as const;

/**
 * A sea stack, unit size (half length 1 across x and z, 1 tall from its foot under the sea to
 * its top; the instance squeezes it across): a block of the cliff's beds, each tier a sheer
 * faceted wall set back a little from the one below, so every bed leaves a ledge (the rock paint
 * greens what faces up, as on the cliffs) and the top is a flat cap of turf. Every tier stands
 * inside `stackProfile` at its top (the profile only narrows going up), so the bird meets the
 * rock no later than drawn. Flat-shaded: broken rock, not a lathe.
 */
export function stackGeometry(shape: number, seed: number, SEG: number): THREE.BufferGeometry {
  const ts = TIERS[shape];
  const ph = seed * 31;
  const pos: number[] = [];
  // The plan: a rough polygon, its corners pulled in by different amounts per tier.
  const ring = (t: number, r: number, tier: number) => {
    const out: number[] = [];
    for (let k = 0; k < SEG; k++) {
      const a = ((k + 0.35 * Math.sin(k * 2.3 + ph)) / SEG) * Math.PI * 2;
      const pull =
        1 -
        0.1 * (0.5 + 0.5 * Math.sin(a * 2 + ph)) -
        0.07 * (0.5 + 0.5 * Math.sin(k * 5.1 + tier * 1.7 + ph));
      out.push(Math.cos(a) * r * pull, t, Math.sin(a) * r * pull);
    }
    return out;
  };
  const quad = (A: number[], B: number[], i: number, j: number) => {
    const a = [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]];
    const b = [A[j * 3], A[j * 3 + 1], A[j * 3 + 2]];
    const c = [B[i * 3], B[i * 3 + 1], B[i * 3 + 2]];
    const d = [B[j * 3], B[j * 3 + 1], B[j * 3 + 2]];
    pos.push(...a, ...c, ...b, ...b, ...c, ...d);
  };
  let prevTop: number[] | null = null;
  let t0 = 0;
  for (let tier = 0; tier < ts.length; tier++) {
    const t1 = ts[tier];
    // Sheer within the tier at the profile's radius at its top (never outside it).
    const r = stackProfile(shape, Math.min(t1, 0.985)) * (tier === ts.length - 1 ? 0.97 : 0.99);
    const lo = ring(t0, r, tier);
    const hi = ring(t1, r, tier);
    // The ledge where this tier steps back from the one below.
    if (prevTop) for (let k = 0; k < SEG; k++) quad(prevTop, lo, k, (k + 1) % SEG);
    for (let k = 0; k < SEG; k++) quad(lo, hi, k, (k + 1) % SEG);
    prevTop = hi;
    t0 = t1;
  }
  // The flat cap.
  const top = prevTop!;
  for (let k = 0; k < SEG; k++) {
    const j = (k + 1) % SEG;
    pos.push(top[k * 3], 1, top[k * 3 + 2], 0, 1, 0, top[j * 3], 1, top[j * 3 + 2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const col: number[] = [];
  for (let i = 1; i < pos.length; i += 3) {
    const v = 0.72 + 0.28 * smoothstep(0, 0.25, pos[i]);
    col.push(v, v, v);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The round tower on the cliff top (after O'Brien's Tower), ~250 tris, 12.5 m to its turret's
 * top: a drum of grey flagstone with a crenellated parapet, a slimmer stair turret beside it,
 * a dark door to the landward side and slit windows.
 */
export function keepGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    colored(new THREE.CylinderGeometry(3.6, 3.9, 10, 14), '#8d8679', 5),
    colored(new THREE.CylinderGeometry(3.85, 3.85, 0.5, 14), '#7d776c', 10.2),
    colored(new THREE.CylinderGeometry(1.35, 1.45, 11.2, 8), '#958e80', 5.6).translate(2.9, 0, 2.3),
    box(1.1, 2, 0.5, '#2c2a28', 0, 1, -3.85),
  ];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    parts.push(box(1.15, 1.1, 0.7, '#8a8377', Math.sin(a) * 3.5, 11, Math.cos(a) * 3.5).rotateY(0));
  }
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.6;
    parts.push(
      box(0.35, 1, 0.3, '#262524', Math.sin(a) * 3.82, 6.5 + (k % 2) * 1.6, Math.cos(a) * 3.82),
    );
  }
  return topLit(mergeGeometries(parts)!);
}

/** One of the flagstone slabs set on edge along the cliff path (a ~1.1 m fence of them). */
export function flagGeometry(): THREE.BufferGeometry {
  return topLit(jitter(box(1.15, 1.15, 0.16, '#6b6c66', 0, 0.5), 0.05, 7));
}

/**
 * Whitewashed cottage (~70 tris), 5.5 x 8 m, eaves 2.9 m, ridge 5.4: a dark slate roof along
 * its length, a red door and deep windows on the long side facing +z... the sea; chimneys at
 * both gables.
 */
export function cottageGeometry(): THREE.BufferGeometry {
  return topLit(
    mergeGeometries([
      box(5.5, 2.9, 8, '#f2efe6', 0, 1.45),
      box(5.56, 0.5, 8.06, '#9d968c', 0, 0.25),
      gable(6.3, 2.5, 8.6, '#3e4450', 2.9),
      box(0.8, 1.6, 0.9, '#d8d2c6', 0, 5.2, 3.6),
      box(0.8, 1.6, 0.9, '#d8d2c6', 0, 5.2, -3.6),
      box(0.1, 1.9, 1.0, '#b2392f', 2.78, 0.95, 0),
      box(0.1, 0.8, 0.8, '#2f3742', 2.78, 1.7, 2.2),
      box(0.1, 0.8, 0.8, '#2f3742', 2.78, 1.7, -2.2),
      box(0.1, 0.8, 0.8, '#2f3742', -2.78, 1.7, 0.8),
    ])!,
    0.78,
    1.06,
  );
}

/**
 * Tarred house under a turf roof (~90 tris), the same size as the cottage: black-tarred plank
 * walls, white window frames, a lumpy green roof of turf.
 */
export function turfHouseGeometry(): THREE.BufferGeometry {
  return topLit(
    mergeGeometries([
      box(5.5, 2.9, 8, '#2c2b2e', 0, 1.45),
      box(5.56, 0.6, 8.06, '#8b857c', 0, 0.3),
      gable(6.2, 2.5, 8.5, '#5c7f38', 2.9, 0.18),
      box(0.12, 1.0, 1.0, '#eeeeea', 2.78, 1.7, 2.1),
      box(0.12, 1.0, 1.0, '#eeeeea', 2.78, 1.7, -2.1),
      box(0.12, 1.9, 1.0, '#7c2d28', 2.78, 0.95, 0),
      box(0.12, 1.0, 1.0, '#eeeeea', -2.78, 1.7, 0),
    ])!,
    0.8,
    1.06,
  );
}

/** The chapel (~80 tris), 6.8 x 12 m: white walls, a slate roof, a bell gable at the front. */
export function chapelGeometry(): THREE.BufferGeometry {
  return topLit(
    mergeGeometries([
      box(6.8, 4.2, 12, '#f4f2ec', 0, 2.1),
      box(6.86, 0.5, 12.06, '#9d968c', 0, 0.25),
      gable(7.6, 3.2, 12.6, '#3a404b', 4.2),
      box(2.2, 3.2, 0.8, '#f4f2ec', 0, 8.2, 5.8),
      gable(2.6, 1.2, 1.0, '#3a404b', 9.8).translate(0, 0, 5.8),
      box(0.9, 1.0, 0.82, '#2e3238', 0, 8.3, 5.8),
      box(1.3, 2.4, 0.1, '#6b3a2e', 0, 1.2, 6.02),
      box(0.1, 1.6, 0.7, '#3d5a7a', 3.42, 2.4, 2.5),
      box(0.1, 1.6, 0.7, '#3d5a7a', 3.42, 2.4, -2.5),
      box(0.1, 1.6, 0.7, '#3d5a7a', -3.42, 2.4, 2.5),
      box(0.1, 1.6, 0.7, '#3d5a7a', -3.42, 2.4, -2.5),
    ])!,
    0.8,
    1.05,
  );
}

/**
 * A stone pier from the beach straight out to sea (local +z), `out` long, deck at `y`, walls
 * down into the water; bollards along its edge and a lamp post at its end.
 */
export function pierGeometry(out: number, halfW: number, y: number): THREE.BufferGeometry {
  const len = out + 6;
  const parts = [
    box(halfW * 2, y + 5, len, '#7d7a74', 0, (y - 5) / 2, len / 2 - 6),
    box(halfW * 2 + 0.1, 0.3, len, '#a8a196', 0, y - 0.1, len / 2 - 6),
    box(0.5, 0.8, 0.5, '#4a4a4c', 0, y + 0.4, out + 0.5),
  ];
  for (let z = 4; z < out; z += 8) {
    parts.push(box(0.35, 0.5, 0.35, '#3d3d40', halfW - 0.4, y + 0.25, z));
    parts.push(box(0.35, 0.5, 0.35, '#3d3d40', -halfW + 0.4, y + 0.25, z));
  }
  parts.push(box(0.16, 4.2, 0.16, '#2c2f33', halfW - 0.5, y + 2.1, out - 1));
  return topLit(mergeGeometries(parts)!, 0.8, 1.05);
}

/** A lamp's glass (or a window): a small cube, glowing after dark through its material. */
export function glassGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1, 1, 1);
}

/**
 * Fishing boat (~110 tris), 9 m: a deep painted hull with a white rail, a wheelhouse aft and a
 * mast with a derrick forward; rides the swell in the prop shader (bob).
 */
export function fishingBoatGeometry(hull: string): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 4.6);
  s.quadraticCurveTo(1.7, 2.6, 1.6, -3.6);
  s.lineTo(-1.6, -3.6);
  s.quadraticCurveTo(-1.7, 2.6, 0, 4.6);
  const h = new THREE.ExtrudeGeometry(s, { depth: 1.8, bevelEnabled: false, curveSegments: 4 });
  h.rotateX(Math.PI / 2).translate(0, 1.2, 0);
  const hc = new THREE.Color(hull);
  const white = new THREE.Color('#ece9e2');
  const dark = new THREE.Color('#2a2c30');
  const g = painted(h, (_x, y, _z, out) => out.copy(y > 1.0 ? white : y > -0.3 ? hc : dark), 0);
  return anim(
    topLit(
      mergeGeometries([
        g,
        box(2.2, 1.9, 2.4, '#f1efe8', 0, 2.15, -1.6),
        box(2.4, 0.2, 2.6, '#c53a2e', 0, 3.2, -1.6),
        box(1.9, 0.5, 0.1, '#2f3742', 0, 2.5, -0.38),
        box(0.16, 5.5, 0.16, '#d8d4cc', 0, 3.9, 1.6),
        box(0.1, 0.1, 3, '#d8d4cc', 0, 4.6, 2.6).rotateX(-0.5),
      ])!,
      0.75,
      1.06,
    ),
    Anim.Bob,
  );
}

/** Gorse (~40 tris): a dark, spiny green mound starred with yellow flowers. */
export function gorseGeometry(): THREE.BufferGeometry {
  // Two soft green lobes and the flowers as little yellow knots on top: blooms painted on the
  // lobes' own faces made the bush a mottled yellow stone.
  const a = jitter(new THREE.IcosahedronGeometry(1, 0), 0.18, 71).scale(1.2, 0.7, 1);
  const b = jitter(new THREE.IcosahedronGeometry(0.72, 0), 0.15, 72)
    .scale(1, 0.75, 1)
    .translate(0.95, -0.12, 0.35);
  const parts = [
    painted(
      a,
      (_x, y, _z, out) => out.set('#3a5429').lerp(new THREE.Color('#5b7a35'), y + 0.5),
      0.55,
    ),
    painted(
      b,
      (_x, y, _z, out) => out.set('#3a5429').lerp(new THREE.Color('#5b7a35'), y + 0.5),
      0.55,
    ),
  ];
  const knots = [
    [0.1, 1.05, 0.2],
    [-0.5, 0.95, -0.3],
    [0.55, 0.9, -0.45],
    [1.0, 0.62, 0.5],
  ];
  for (const [x, y, z] of knots)
    parts.push(colored(new THREE.OctahedronGeometry(0.22, 0), '#f2c62a', y).translate(x, 0, z));
  return topLit(mergeGeometries(parts)!, 0.75, 1.08);
}

/** A sea rock at the cliff foot (~40 tris): dark basalt, wet and weedy low down. */
export function seaRockGeometry(seed: number): THREE.BufferGeometry {
  const g = jitter(new THREE.IcosahedronGeometry(1, 1), 0.45, seed).scale(1.3, 0.8, 1);
  const rock = new THREE.Color('#4a4846');
  const weed = new THREE.Color('#38422a');
  return topLit(
    painted(g, (_x, y, _z, out) => out.copy(weed).lerp(rock, smoothstep(-0.3, 0.3, y))),
    0.7,
    1.1,
  );
}
