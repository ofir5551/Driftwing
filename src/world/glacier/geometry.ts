import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { smoothstep } from '../../core/math';
import { archGeometry } from '../canyon/geometry';
import { createNoise2D } from '../noise';
import { painted } from '../Trees';
import { ARCH_LEG, ARCH_OUT_X, ARCH_OUT_Y } from './GlacierLayout';

/** 0..1 from any number (pure). */
const hash1 = (x: number): number => {
  const s = Math.sin(x * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * The Glacier Shelf's ice and life in unit shapes, scaled per instance to the layout's
 * collision shapes: the arches (Red Canyons' swept band, in the ice's proportions), the three
 * kinds of iceberg (lathed, smooth-shaded, their lumps kept inside the solid's core on
 * average), and a whale with its blow. The ice's vertex colours are a tint the ice shader
 * (materials.ts) layers its strata and glow over: deep blue where it is thin or under, white
 * where snow lies.
 */

const DEEP = new THREE.Color('#5d9fcf');
const PALE = new THREE.Color('#cfe6f1');
const SNOW = new THREE.Color('#f6f9fc');
const WATERLINE = new THREE.Color('#6cc3d2');
const tmp = new THREE.Color();

/**
 * A unit ice arch (the opening 1 wide either side and 1 high; see GlacierLayout's IceArch):
 * deep blue on the opening's underside, paling out through the band to a snow-white back.
 */
export function iceArchGeometry(seed: number, rings: number, sides: number): THREE.BufferGeometry {
  const g = archGeometry(seed, rings, sides, { outX: ARCH_OUT_X, outY: ARCH_OUT_Y, leg: ARCH_LEG });
  const pos = g.getAttribute('position');
  const col = g.getAttribute('color') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // How far out through the band: 0 on the opening's surface, 1 on the back.
    const q = y > 0 ? Math.hypot(x, y) : Math.abs(x);
    const out = smoothstep(1, ARCH_OUT_X * 0.95, q);
    tmp.copy(DEEP).lerp(PALE, out);
    // Snow lies along the back's crown.
    tmp.lerp(SNOW, smoothstep(ARCH_OUT_Y * 0.82, ARCH_OUT_Y * 0.97, y) * out);
    col.setXYZ(i, tmp.r, tmp.g, tmp.b);
  }
  col.needsUpdate = true;
  return g;
}

/** Index of a lathe grid: `rows` rings of `sides` points, each ring closed round. */
function latheIndex(rows: number, sides: number): number[] {
  const idx: number[] = [];
  for (let r = 0; r < rows - 1; r++)
    for (let k = 0; k < sides; k++) {
      const a = r * sides + k;
      const b = r * sides + ((k + 1) % sides);
      idx.push(a, a + sides, b, b, a + sides, b + sides);
    }
  return idx;
}

/**
 * A lathed berg in unit radius and height: rings from below the waterline (-0.3) to the top,
 * each pushed out and in by a smooth function of angle and height (so the lumps run down the
 * flanks as flutes), the radius at height t given by `profile`. A peak (`apex`) closes the
 * top. Smooth-shaded; coloured by height (blue below, white above, a turquoise waterline).
 */
function lathe(
  seed: number,
  sides: number,
  rows: number,
  profile: (t: number) => number,
  colorAt: (y: number, out: THREE.Color) => void,
): THREE.BufferGeometry {
  const n = createNoise2D(seed * 131 + 17);
  const P: number[] = [];
  for (let r = 0; r < rows; r++) {
    const t = -0.3 + (1.3 * r) / (rows - 1);
    // Clamped: the last ring lands a hair past 1 in floating point.
    const pr = profile(Math.min(Math.max(t, 0), 1)) * (t < 0 ? 1 + t * 0.2 : 1);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      // Lumps (0.88..1.0: the solid core is 0.94) with a fine fluting down the flanks.
      const lump =
        0.94 +
        0.05 * n(Math.cos(a) * 1.4 + t * 0.6, Math.sin(a) * 1.4 - t * 0.4) +
        0.01 * Math.sin(a * 9 + seed * 5);
      P.push(Math.cos(a) * pr * lump, t, Math.sin(a) * pr * lump);
    }
  }
  // The apex.
  P.push(0, 1, 0);
  const idx = latheIndex(rows, sides);
  const top = rows * sides;
  const last = (rows - 1) * sides;
  for (let k = 0; k < sides; k++) idx.push(last + k, top, last + ((k + 1) % sides));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(idx);
  const col = new Float32Array((P.length / 3) * 3);
  const c = new THREE.Color();
  for (let i = 0; i < P.length / 3; i++) {
    colorAt(P[i * 3 + 1], c);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

const bergColor = (snowFrom: number) => (y: number, out: THREE.Color) => {
  out.copy(DEEP).lerp(PALE, smoothstep(-0.25, 0.3, y));
  out.lerp(WATERLINE, (1 - smoothstep(0, 0.08, Math.abs(y - 0.03))) * 0.6);
  out.lerp(SNOW, smoothstep(snowFrom, snowFrom + 0.15, y));
};

/** A peaked berg: a lumpy cone with a shoulder, its summit leaning off the axis a little. */
export function spireBergGeometry(seed: number): THREE.BufferGeometry {
  const g = lathe(
    seed,
    16,
    14,
    (t) => (1 - t) ** 0.85 * (1 + 0.12 * Math.sin(t * 7 + seed)) * (t > 0.96 ? 0.6 : 1),
    bergColor(0.7),
  );
  // Lean the upper half off the axis, so it reads as a broken pinnacle, not a cone.
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const s = smoothstep(0.3, 1, y);
    p.setX(i, p.getX(i) + 0.18 * s);
    p.setZ(i, p.getZ(i) + 0.08 * s);
  }
  g.computeVertexNormals();
  return g;
}

/** A rounded berg: a weathered dome, wider than tall. */
export function domeBergGeometry(seed: number): THREE.BufferGeometry {
  return lathe(seed, 18, 10, (t) => Math.sqrt(Math.max(1 - t * t, 0)) ** 0.9, bergColor(0.45));
}

/**
 * A tabular berg: sheer fluted sides from below the waterline to a lip that rounds onto a
 * flat snow top (its own vertices, so the lip's edge stays crisp under the toon light). The
 * top swells a touch in the middle, like the shelf it broke from.
 */
export function tableBergGeometry(seed: number): THREE.BufferGeometry {
  const sides = 30;
  const n = createNoise2D(seed * 97 + 3);
  // Broken from the shelf along its crevasses: a plan of 6-7 straight sides, each corner its
  // own distance out, the corners a little rounded. Within a few percent of the solid core
  // (BERG_CORE), so the bird never clips a corner it can see or glances off thin air.
  const m = 6 + Math.floor(hash1(seed * 7.3) * 2);
  const phase = hash1(seed * 3.1) * Math.PI * 2;
  const corner = (k: number) => 0.97 + 0.07 * hash1(seed * 11.7 + (((k % m) + m) % m));
  const poly = (a: number) => {
    const w = (Math.PI * 2) / m;
    const u = (((a - phase) % w) + w) % w;
    const k = Math.floor((((a - phase) / w) % m) + m);
    // Straight between corners (each at its own radius): a chord, in polar form.
    const r0 = corner(k);
    const r1 = corner(k + 1);
    const x0 = r0;
    const x1 = r1 * Math.cos(w);
    const y1 = r1 * Math.sin(w);
    // Where the ray at angle u meets the chord from (x0, 0) to (x1, y1).
    const dx = x1 - x0;
    const den = Math.sin(u) * dx - Math.cos(u) * y1;
    return Math.abs(den) < 1e-6 ? r0 : (-x0 * y1) / den;
  };
  // Side rings: (height, radius scale).
  const rings: [number, number][] = [
    [-0.35, 1.04],
    [-0.02, 1],
    [0.06, 0.97],
    [0.16, 1],
    [0.55, 1],
    [0.9, 0.99],
    [0.98, 0.96],
  ];
  const P: number[] = [];
  const rad = (a: number) =>
    (0.62 * poly(a) + 0.41 * 0.96) * (0.97 + 0.03 * n(Math.cos(a) * 1.6, Math.sin(a) * 1.6)) +
    0.006 * Math.sin(a * 11 + seed * 3);
  for (const [y, s] of rings)
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const r = rad(a) * s;
      P.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
  const idx = latheIndex(rings.length, sides);
  const side = new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  side.setIndex(idx);
  const sc = new Float32Array(P.length);
  const c = new THREE.Color();
  const colorAt = bergColor(0.93);
  for (let i = 0; i < P.length / 3; i++) {
    colorAt(P[i * 3 + 1], c);
    sc.set([c.r, c.g, c.b], i * 3);
  }
  side.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  side.computeVertexNormals();
  // The top: a fan from the middle, a ring inset from the lip.
  const T: number[] = [];
  const top = [
    [0.96, 0.995],
    [0.8, 1.01],
    [0.4, 1.03],
  ];
  const ring = (k: number, j: number) => {
    const a = (k / sides) * Math.PI * 2;
    const r = rad(a) * top[j][0];
    return [Math.cos(a) * r, top[j][1], Math.sin(a) * r];
  };
  for (let j = 0; j < top.length - 1; j++)
    for (let k = 0; k < sides; k++) {
      const a0 = ring(k, j);
      const a1 = ring((k + 1) % sides, j);
      const b0 = ring(k, j + 1);
      const b1 = ring((k + 1) % sides, j + 1);
      T.push(...a0, ...b0, ...a1, ...a1, ...b0, ...b1);
    }
  for (let k = 0; k < sides; k++)
    T.push(...ring(k, top.length - 1), 0, 1.035, 0, ...ring((k + 1) % sides, top.length - 1));
  const cap = new THREE.BufferGeometry();
  cap.setAttribute('position', new THREE.Float32BufferAttribute(T, 3));
  const capped = painted(cap, (x, _y, z, out) =>
    out.copy(SNOW).multiplyScalar(0.97 + 0.03 * Math.sin(x * 9 + z * 7)),
  );
  // Merge needs matching attributes: give the side a non-indexed copy.
  const s2 = side.toNonIndexed();
  s2.computeVertexNormals();
  // Keep the side's smooth normals (toNonIndexed copies them per corner).
  const sn = side.getAttribute('normal');
  const sIdx = side.getIndex()!;
  const nn = s2.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < sIdx.count; i++) {
    const v = sIdx.getX(i);
    nn.setXYZ(i, sn.getX(v), sn.getY(v), sn.getZ(v));
  }
  return mergeGeometries([s2, capped])!;
}

/**
 * A humpback in metres (~14 m long along +z, ~120 tris): a dark back over a pale belly,
 * tapering to the tail stock, a small dorsal fin two thirds along, long pale flippers and
 * the flukes.
 */
export function whaleGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(1, 12, 8);
  const p = body.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    // Fuller toward the head (+z), the tail stock narrow.
    const taper = 0.45 + 0.55 * smoothstep(-1, 0.3, z);
    p.setXYZ(i, p.getX(i) * 1.5 * taper, p.getY(i) * 1.35 * taper, z * 7);
  }
  const dark = new THREE.Color('#2c3440');
  const belly = new THREE.Color('#9aa3a8');
  const shade = (g: THREE.BufferGeometry) =>
    painted(g, (_x, y, _z, out) => out.copy(belly).lerp(dark, smoothstep(-0.6, 0.1, y)));
  const fin = new THREE.ConeGeometry(0.35, 0.9, 4).translate(0, 1.35, -2.2);
  const flipper = (s: number) =>
    new THREE.BoxGeometry(3.6, 0.15, 0.9)
      .rotateY(s * 0.5)
      .rotateZ(s * -0.35)
      .translate(s * 2.4, -0.5, 2.6);
  const fluke = (s: number) =>
    new THREE.BoxGeometry(2.2, 0.12, 1.1).rotateY(s * -0.35).translate(s * 1.1, 0, -7.4);
  const parts = [
    shade(body),
    shade(fin),
    painted(flipper(1), (_x, _y, _z, out) => out.set('#c9d0d2')),
    painted(flipper(-1), (_x, _y, _z, out) => out.set('#c9d0d2')),
    shade(fluke(1)),
    shade(fluke(-1)),
  ];
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

/** A whale's blow: a soft column of spray, 1 m round and tall (scaled by how hard it blows). */
export function blowGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 8, 6);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    // A plume: narrow at its foot, billowing out at its head.
    const w = 0.35 + 0.65 * smoothstep(-1, 0.6, y);
    p.setXYZ(i, p.getX(i) * w, (y + 1) * 2.2, p.getZ(i) * w);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * A unit serac (about 1 wide, deep and high, its foot at 0): a cluster of ice blocks broken
 * off along the crevasses and left standing, a tall one shouldered by two lower, faceted
 * (flat-shaded), their faces knocked in and out, each top cut on its own slant and capped
 * with snow, deep blue low on the flanks.
 */
export function seracGeometry(seed: number): THREE.BufferGeometry {
  const n = createNoise2D(seed * 97 + 5);
  const block = (
    w: number,
    h: number,
    d: number,
    x: number,
    z: number,
    tilt: number,
    k: number,
  ) => {
    const g = new THREE.BoxGeometry(1, 1, 1, 2, 3, 2).translate(0, 0.5, 0);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const bx = p.getX(i);
      const by = p.getY(i);
      const bz = p.getZ(i);
      // A function of position, so the box's split corners move together and stay closed.
      const jx = 0.16 * n(by * 3.1 + bz * 2.3 + k, bx * 1.7 + 1);
      const jz = 0.16 * n(bx * 2.9 + by * 2.1, bz * 1.3 + 7 + k);
      // The top on a slant, broken; the block narrowing as the sun pares it.
      const top = by > 0.99 ? tilt * (bx + 0.5 * bz) + 0.12 * n(bx * 3 + k, bz * 3) : 0;
      const t = 1 - 0.22 * by;
      p.setXYZ(i, (bx * t + jx) * w + x, (by + top) * h, (bz * t + jz) * d + z);
    }
    return g;
  };
  const parts = [
    block(0.62, 1, 0.7, 0.05, 0, -0.32, 0),
    block(0.5, 0.62, 0.55, -0.42, 0.18, 0.25, 3),
    block(0.42, 0.4, 0.5, 0.3, -0.38, -0.2, 7),
  ];
  const ng = mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
  ng.computeVertexNormals();
  const q = ng.getAttribute('position');
  const col = new Float32Array(q.count * 3);
  const nrm = ng.getAttribute('normal');
  for (let i = 0; i < q.count; i++) {
    const y = q.getY(i);
    tmp.copy(DEEP).lerp(PALE, smoothstep(0.0, 0.8, y));
    // Snow on whatever faces up.
    tmp.lerp(SNOW, smoothstep(0.55, 0.85, nrm.getY(i)));
    col.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.deleteAttribute('uv');
  return ng;
}

/**
 * A unit bergy bit (radius 1, its waterline at 0): a lump of broken ice afloat, low and
 * faceted, turquoise under the water and white above.
 */
export function bitGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k =
      0.8 + 0.35 * hash1(Math.round(x * 50) * 7 + Math.round(y * 50) * 13 + Math.round(z * 50));
    p.setXYZ(i, x * k, (y > 0 ? y * 0.55 : y * 0.8) * k + 0.1, z * k);
  }
  const ng = g.index ? g.toNonIndexed() : g;
  ng.computeVertexNormals();
  const q = ng.getAttribute('position');
  const col = new Float32Array(q.count * 3);
  for (let i = 0; i < q.count; i++) {
    const y = q.getY(i);
    tmp
      .copy(WATERLINE)
      .lerp(PALE, smoothstep(-0.05, 0.25, y))
      .lerp(SNOW, smoothstep(0.35, 0.6, y));
    col.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.deleteAttribute('uv');
  return ng;
}

/**
 * An orca (~7 m, ~220 tris), facing +z: black above, white below and in the patch behind the
 * eye, a grey saddle behind the tall dorsal fin (a bull's, 1.6 m), broad paddle flippers.
 */
export function orcaGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(1, 12, 8);
  const p = body.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const taper = 0.4 + 0.6 * smoothstep(-1, 0.25, z);
    p.setXYZ(i, p.getX(i) * 0.85 * taper, p.getY(i) * 0.9 * taper, z * 3.6);
  }
  const black = new THREE.Color('#15181d');
  const white = new THREE.Color('#eef1f2');
  const saddle = new THREE.Color('#7d848c');
  const skin = painted(body, (x, y, z, out) => {
    out.copy(black);
    // The white belly, sweeping up the flank toward the tail.
    out.lerp(white, smoothstep(-0.25, -0.4, y - 0.08 * z));
    // The eye patch: high on the side, behind the eye.
    const ex = Math.abs(x) - 0.45;
    if (Math.hypot(z - 2.2, y - 0.25, ex) < 0.42) out.copy(white);
    // The saddle behind the fin.
    if (y > 0.55 && z < -0.4 && z > -1.6) out.lerp(saddle, 0.6);
  });
  const fin = painted(
    new THREE.ConeGeometry(0.28, 1.6, 4).scale(0.35, 1, 1).translate(0, 1.55, -0.3),
    (_x, _y, _z, o) => o.copy(black),
  );
  const flipper = (s: number) =>
    painted(
      new THREE.BoxGeometry(1.4, 0.12, 0.8).rotateZ(s * -0.4).translate(s * 0.95, -0.45, 1.6),
      (_x, _y, _z, o) => o.copy(black),
    );
  const fluke = (s: number) =>
    painted(
      new THREE.BoxGeometry(1.2, 0.1, 0.6).rotateY(s * -0.4).translate(s * 0.6, 0, -3.7),
      (_x, _y, _z, o) => o.copy(black),
    );
  return mergeGeometries(
    [skin, fin, flipper(1), flipper(-1), fluke(1), fluke(-1)].map((g) =>
      g.index ? g.toNonIndexed() : g,
    ),
  )!;
}
