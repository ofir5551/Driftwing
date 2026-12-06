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

/**
 * A sea stack, unit size (radius 1, 1 tall from its foot under the sea to its top): lathed
 * from `stackProfile`, its rings bunched round the rounded rim of the flat top, the plan never
 * quite round and fluted by the columns (pulled in only, so the bird meets the rock no later
 * than drawn). Grey vertex colours shade the foot; the rock paint does the rest.
 */
export function stackGeometry(shape: number, seed: number, SEG: number): THREE.BufferGeometry {
  const ts = [0, 0.06, 0.12, 0.2, 0.3, 0.42, 0.54, 0.66, 0.77, 0.86, 0.93, 0.965, 0.98, 0.992];
  const ph = seed * 31;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (const t of ts) {
    const rad = stackProfile(shape, t);
    for (let k = 0; k < SEG; k++) {
      const a = (k / SEG) * Math.PI * 2;
      const plan =
        1 -
        0.07 * (1 + Math.sin(a * 2 + ph)) -
        0.04 * (1 + Math.sin(a * 3 - ph * 1.7 + t * 4)) -
        0.03 * (1 + Math.sin(a * 9 + ph * 0.3));
      pos.push(Math.cos(a) * rad * plan, t, Math.sin(a) * rad * plan);
      const v = 0.75 + 0.25 * smoothstep(0, 0.3, t);
      col.push(v, v, v);
    }
  }
  const apex = pos.length / 3;
  pos.push(0, 1, 0);
  col.push(1, 1, 1);
  const R = ts.length;
  for (let i = 0; i < R - 1; i++)
    for (let k = 0; k < SEG; k++) {
      const a = i * SEG + k;
      const b = i * SEG + ((k + 1) % SEG);
      idx.push(a, a + SEG, b, b, a + SEG, b + SEG);
    }
  const last = (R - 1) * SEG;
  for (let k = 0; k < SEG; k++) idx.push(last + k, apex, last + ((k + 1) % SEG));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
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
  const a = jitter(new THREE.IcosahedronGeometry(1, 0), 0.35, 71).scale(1.2, 0.75, 1);
  const b = jitter(new THREE.IcosahedronGeometry(0.75, 0), 0.3, 72)
    .scale(1, 0.8, 1)
    .translate(0.9, -0.1, 0.4);
  const green = new THREE.Color('#3f5a2c');
  const yellow = new THREE.Color('#e8c42e');
  const paint = (x: number, y: number, z: number, out: THREE.Color) => {
    const h = Math.sin(x * 13.1 + y * 7.3 + z * 5.7) * 43758.5;
    out.copy(green).lerp(yellow, h - Math.floor(h) > 0.55 && y > -0.2 ? 0.85 : 0);
  };
  return topLit(mergeGeometries([painted(a, paint, 0.6), painted(b, paint, 0.6)])!, 0.7, 1.1);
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
