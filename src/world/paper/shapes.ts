import * as THREE from 'three';
import { KIND } from './pigments';

/** A role (see `withPaint`): brightness, place in the pigment's palette, share left white. */
export type Role = readonly [number, number, number];
type V3 = readonly [number, number, number];

/** Folds a shape out of flat triangles, each with its own role and a flat normal. */
export class Folder {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly extra: number[] = [];

  tri(a: V3, b: V3, c: V3, r: Role, tag = 0): this {
    this.pos.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) {
      this.col.push(...r);
      this.extra.push(tag);
    }
    return this;
  }

  quad(a: V3, b: V3, c: V3, d: V3, r: Role, tag = 0): this {
    return this.tri(a, b, c, r, tag).tri(a, c, d, r, tag);
  }

  /** `tag`: the name of a float attribute holding each triangle's tag, if the shape has one. */
  build(tag?: string): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (tag) g.setAttribute(tag, new THREE.Float32BufferAttribute(this.extra, 1));
    g.computeVertexNormals();
    return g;
  }
}

/** A pleated skirt: a cone whose hem goes in and out in `n` folds. */
function pleats(
  f: Folder,
  y0: number,
  y1: number,
  out: number,
  into: number,
  n: number,
  top: number,
  lit: Role,
  dim: Role,
  turn = 0,
): void {
  const at = (k: number, r: number, y: number): V3 => {
    const a = turn + (k / (n * 2)) * Math.PI * 2;
    return [Math.sin(a) * r, y, Math.cos(a) * r];
  };
  for (let k = 0; k < n * 2; k++) {
    const r0 = k % 2 ? into : out;
    const r1 = k % 2 ? out : into;
    const h0 = y0 + (k % 2 ? 0.12 : 0) * (y1 - y0);
    const h1 = y0 + (k % 2 ? 0 : 0.12) * (y1 - y0);
    const role = k % 2 ? lit : dim;
    if (top <= 0) f.tri(at(k, r0, h0), at(k + 1, r1, h1), [0, y1, 0], role);
    else
      f.quad(at(k, r0, h0), at(k + 1, r1, h1), at(k + 1, r1 * top, y1), at(k, r0 * top, y1), role);
  }
}

/** A square post from y0 to y1. */
function post(f: Folder, r0: number, r1: number, y0: number, y1: number, role: Role): void {
  const c = (k: number, r: number, y: number): V3 => {
    const a = (k / 4) * Math.PI * 2;
    return [Math.sin(a) * r, y, Math.cos(a) * r];
  };
  for (let k = 0; k < 4; k++)
    f.quad(c(k, r0, y0), c(k + 1, r0, y0), c(k + 1, r1, y1), c(k, r1, y1), role);
}

const TRUNK: Role = [0.62, 0.3, 0.12];

/** A fir of three pleated skirts. 11 m tall. */
export function firShape(near: boolean): THREE.BufferGeometry {
  const f = new Folder();
  const n = near ? 7 : 4;
  if (near) post(f, 0.45, 0.35, -0.6, 2.4, TRUNK);
  const lit: Role = [0.86, 0.42, 0.06];
  const dim: Role = [0.7, 0.5, 0.03];
  pleats(f, 1.3, 6.2, 3.5, 2.3, n, 0, dim, [0.6, 0.55, 0], 0);
  if (near) pleats(f, 4.1, 8.7, 2.7, 1.75, n, 0, lit, dim, 0.2);
  pleats(f, near ? 6.6 : 4.8, 11, near ? 1.9 : 2.5, 1.2, n, 0, [0.96, 0.36, 0.14], lit, 0.4);
  return f.build();
}

/** A honeycomb paper ball on a stick: fins fanned round into a globe. 10 m tall. */
export function globeShape(near: boolean): THREE.BufferGeometry {
  const f = new Folder();
  post(f, 0.34, 0.28, -0.6, 5, TRUNK);
  const n = near ? 9 : 5;
  const rows = near
    ? [
        [2.9, 0.7],
        [4.1, 2.7],
        [6.4, 3.5],
        [8.6, 2.5],
        [9.8, 0.6],
      ]
    : [
        [3, 1.2],
        [6.4, 3.5],
        [9.6, 1.1],
      ];
  for (let k = 0; k < n * 2; k++) {
    // Every other edge is drawn in: the paper's cells.
    const at = (i: number, r: number, y: number): V3 => {
      const a = (i / (n * 2)) * Math.PI * 2;
      const q = i % 2 ? 0.76 : 1;
      return [Math.sin(a) * r * q, y, Math.cos(a) * r * q];
    };
    for (let s = 0; s < rows.length - 1; s++) {
      const [y0, r0] = rows[s];
      const [y1, r1] = rows[s + 1];
      const u = s / (rows.length - 1);
      const role: Role = [0.74 + u * 0.24 - (k % 2) * 0.09, 0.06 + u * 0.1, 0.02 + u * 0.24];
      f.quad(at(k, r0, y0), at(k + 1, r0, y0), at(k + 1, r1, y1), at(k, r1, y1), role);
    }
  }
  return f.build();
}

/** A tall leaf folded down its middle, crossed with another: a poplar. 14 m tall. */
export function leafShape(near: boolean): THREE.BufferGeometry {
  const f = new Folder();
  if (near) post(f, 0.35, 0.25, -0.6, 3, TRUNK);
  const n = near ? 4 : 3;
  for (let k = 0; k < n * 2; k++) {
    const a0 = (k / (n * 2)) * Math.PI * 2;
    const a1 = ((k + 1) / (n * 2)) * Math.PI * 2;
    const q0 = k % 2 ? 0.45 : 1;
    const q1 = k % 2 ? 1 : 0.45;
    const p = (a: number, r: number, y: number): V3 => [Math.sin(a) * r, y, Math.cos(a) * r];
    const lit = k % 2;
    f.tri(p(a1, 1.9 * q1, 5.4), p(a0, 1.9 * q0, 5.4), [0, 1.4, 0], [0.62 + lit * 0.08, 0.62, 0]);
    f.tri(p(a0, 1.9 * q0, 5.4), p(a1, 1.9 * q1, 5.4), [0, 14, 0], [0.8 + lit * 0.14, 0.7, 0.12]);
  }
  return f.build();
}

/** A house folded from a strip: walls, a creased roof that overhangs, a chimney. ~8 m wide. */
export function houseShape(): THREE.BufferGeometry {
  const f = new Folder();
  const w = 3.6;
  const d = 4.6;
  const h = 4.4;
  const top = 8.2;
  const wall: Role = [0.98, 0, 0.72];
  const side: Role = [0.9, 0.1, 0.62];
  f.quad([-w, 0, d], [w, 0, d], [w, h, d], [-w, h, d], wall);
  f.quad([w, 0, -d], [-w, 0, -d], [-w, h, -d], [w, h, -d], wall);
  f.quad([w, 0, d], [w, 0, -d], [w, h, -d], [w, h, d], side);
  f.quad([-w, 0, -d], [-w, 0, d], [-w, h, d], [-w, h, -d], side);
  f.tri([-w, h, d], [w, h, d], [0, top, d], wall);
  f.tri([w, h, -d], [-w, h, -d], [0, top, -d], wall);
  const o = 0.7;
  const e = 1.02;
  const drop = h - 0.75;
  const roof: Role = [0.95, 1, 0.02];
  const roof2: Role = [0.82, 0.96, 0];
  f.quad(
    [w + 0.75, drop, d + o],
    [w + 0.75, drop, -d - o],
    [0, top * e, -d - o],
    [0, top * e, d + o],
    roof,
  );
  f.quad(
    [-w - 0.75, drop, -d - o],
    [-w - 0.75, drop, d + o],
    [0, top * e, d + o],
    [0, top * e, -d - o],
    roof2,
  );
  // The roof's underside, seen where it overhangs.
  f.quad(
    [w + 0.75, drop, -d - o],
    [w + 0.75, drop, d + o],
    [w - 0.2, h, d + o],
    [w - 0.2, h, -d - o],
    roof2,
  );
  f.quad(
    [-w - 0.75, drop, d + o],
    [-w - 0.75, drop, -d - o],
    [-w + 0.2, h, -d - o],
    [-w + 0.2, h, d + o],
    roof2,
  );
  // A chimney and a door.
  const cx = 1.7;
  const cz = -2;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const b = a + Math.PI / 2;
    const r = 0.75;
    f.quad(
      [cx + Math.sin(a) * r, 5, cz + Math.cos(a) * r],
      [cx + Math.sin(b) * r, 5, cz + Math.cos(b) * r],
      [cx + Math.sin(b) * r, 9, cz + Math.cos(b) * r],
      [cx + Math.sin(a) * r, 9, cz + Math.cos(a) * r],
      [0.86, 0.5, 0.3],
    );
  }
  f.quad(
    [-0.8, 0, d + 0.05],
    [0.8, 0, d + 0.05],
    [0.8, 2.7, d + 0.05],
    [-0.8, 2.7, d + 0.05],
    [0.7, 0.45, 0],
  );
  return f.build();
}

/** The house's windows (they light after dark). */
export function windowShape(): THREE.BufferGeometry {
  const f = new Folder();
  const one: Role = [1, 1, 1];
  const pane = (x: number, y: number, z: number, front: number): void => {
    const s = 0.62;
    if (front)
      f.quad(
        [x - s * front, y - s, z],
        [x + s * front, y - s, z],
        [x + s * front, y + s, z],
        [x - s * front, y + s, z],
        one,
      );
    else {
      const q = Math.sign(x);
      f.quad(
        [x, y - s, z + s * q],
        [x, y - s, z - s * q],
        [x, y + s, z - s * q],
        [x, y + s, z + s * q],
        one,
      );
    }
  };
  for (const q of [1, -1]) {
    pane(-2.2, 2.3, 4.66 * q, q);
    pane(2.2, 2.3, 4.66 * q, q);
    pane(0, 5.6, 4.66 * q, q);
    pane(3.66 * q, 2.4, 1.8, 0);
    pane(3.66 * q, 2.4, -1.8, 0);
  }
  return f.build();
}

/** A pinwheel's stick. The hub is 15 m up, a little in front. */
export const HUB = { y: 15, z: 0.7 };
export function stickShape(): THREE.BufferGeometry {
  const f = new Folder();
  post(f, 0.42, 0.26, -1, HUB.y + 0.4, [0.8, 0.5, 0.5]);
  return f.build();
}

/** A pinwheel's sails, round the origin: a square cut to its corners, every other one folded in. */
export function sailShape(): THREE.BufferGeometry {
  const f = new Folder();
  const R = 7.6;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const at = (r: number, t: number, z: number): V3 => [
      Math.cos(a + t) * r,
      Math.sin(a + t) * r,
      z,
    ];
    const hue = k % 2 ? 0 : 1;
    f.tri([0, 0, 0], at(R, 0, 0), at(R * 0.72, 0.8, 1.5), [0.97, hue, 0.02]);
    f.tri([0, 0, 0.3], at(R * 0.72, 0.8, 1.5), at(R * 0.3, 1.25, 0.6), [
      0.84,
      hue * 0.6 + 0.2,
      0.3,
    ]);
  }
  f.quad([-0.6, 0, 0.7], [0, -0.6, 0.7], [0.6, 0, 0.7], [0, 0.6, 0.7], [1, 0.5, 0.8]);
  return f.build();
}

/** The paper boat everyone has folded. 9 m long; its waterline is y 0. */
export function boatShape(): THREE.BufferGeometry {
  const f = new Folder();
  const L = 4.6;
  const W = 1.7;
  const hull: Role = [0.97, 1, 0.12];
  const hull2: Role = [0.84, 1, 0.05];
  const sail: Role = [1, 0, 0.62];
  const sail2: Role = [0.9, 0.1, 0.5];
  for (const s of [1, -1]) {
    // Each side: a long flank that opens outward, meeting its twin at bow and stern.
    const A: V3 = [-L, 2.1, 0];
    const B: V3 = [L, 2.1, 0];
    const lo0: V3 = [-L * 0.55, -0.7, 0];
    const lo1: V3 = [L * 0.55, -0.7, 0];
    const M: V3 = [0, 1.3, W * s];
    const r = s > 0 ? hull : hull2;
    if (s > 0) f.tri(A, lo0, M, r).tri(lo0, lo1, M, r).tri(lo1, B, M, r);
    else f.tri(lo0, A, M, r).tri(lo1, lo0, M, r).tri(B, lo1, M, r);
    // The peak in the middle.
    const P: V3 = [0, 4.6, 0];
    const q: V3 = [0, 0.8, W * 0.8 * s];
    const u: V3 = [-2.1, 1, 0];
    const v: V3 = [2.1, 1, 0];
    if (s > 0) f.tri(u, q, P, sail).tri(q, v, P, sail2);
    else f.tri(q, u, P, sail2).tri(v, q, P, sail);
  }
  return f.build();
}

/** A flower of the meadow: a stalk and four folded petals. 1.5 m across, taller than life. */
export function tulipShape(): THREE.BufferGeometry {
  const f = new Folder();
  f.tri([-0.09, 0, 0], [0.09, 0, 0], [0, 1.5, 0], [0.7, 0.9, 0]);
  f.tri([0.05, 0.1, 0], [0.55, 0.85, 0.2], [0, 0.6, 0], [0.8, 0.95, 0.05]);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const at = (r: number, t: number, y: number): V3 => [
      Math.sin(a + t) * r,
      y,
      Math.cos(a + t) * r,
    ];
    f.tri([0, 1.35, 0], at(0.42, -0.62, 1.75), at(0.86, 0, 2.05), [1, 0.04, 0.4]);
    f.tri([0, 1.35, 0], at(0.86, 0, 2.05), at(0.42, 0.62, 1.75), [0.9, 0.1, 0.12]);
  }
  return f.build();
}

/** Three blades of folded grass. */
export function bladeShape(): THREE.BufferGeometry {
  const f = new Folder();
  for (let k = 0; k < 3; k++) {
    const a = k * 2.1;
    const x = Math.sin(a);
    const z = Math.cos(a);
    f.tri(
      [x * 0.1 - z * 0.16, 0, z * 0.1 + x * 0.16],
      [x * 0.1 + z * 0.16, 0, z * 0.1 - x * 0.16],
      [x * 0.75, 1.25 + k * 0.2, z * 0.75],
      [0.78 + k * 0.07, 0.4, 0.06],
    );
  }
  return f.build();
}

/** A paper deer, standing: a folded body on four pleats, a bent neck, ears and antlers. */
export function deerShape(): THREE.BufferGeometry {
  const f = new Folder();
  const hide: Role = [0.95, 0.9, 0.12];
  const shade: Role = [0.78, 0.8, 0.02];
  const pale: Role = [1, 0.5, 0.7];
  for (const s of [1, -1]) {
    const w = (a: V3, b: V3, c: V3, r: Role): void => {
      const m = (p: V3): V3 => [p[0] * s, p[1], p[2]];
      if (s > 0) f.tri(m(a), m(b), m(c), r);
      else f.tri(m(b), m(a), m(c), r);
    };
    // Flanks fall from the crease of the back.
    w([0, 2.9, -1.7], [0.62, 1.7, -1.5], [0, 2.7, 1.2], hide);
    w([0.62, 1.7, -1.5], [0.6, 1.6, 1.1], [0, 2.7, 1.2], shade);
    w([0, 2.9, -1.7], [0, 2.1, -2.2], [0.62, 1.7, -1.5], pale);
    // Legs.
    w([0.62, 1.75, -1.55], [0.42, 0, -1.6], [0.6, 1.7, -0.75], shade);
    w([0.6, 1.7, 0.35], [0.42, 0, 0.95], [0.6, 1.65, 1.15], hide);
    // Neck and head.
    w([0, 2.7, 1.2], [0.45, 1.9, 1.25], [0, 4.1, 2.1], hide);
    w([0.45, 1.9, 1.25], [0, 2.1, 1.7], [0, 4.1, 2.1], pale);
    w([0, 4.3, 1.9], [0.32, 3.95, 2.1], [0, 3.6, 3.1], hide);
    w([0.32, 3.95, 2.1], [0, 3.5, 2.2], [0, 3.6, 3.1], shade);
    // Ears and antlers.
    w([0.12, 4.15, 1.95], [0.75, 4.35, 1.7], [0.2, 4.35, 1.85], pale);
    w([0.05, 4.2, 1.95], [0.2, 4.25, 1.9], [0.75, 5.5, 1.5], pale);
    w([0.35, 4.75, 1.75], [0.45, 4.95, 1.7], [0.95, 5, 2.2], pale);
  }
  return f.build();
}

/**
 * An origami crane, 3.2 m across the wings, looking along +z. Its wings are tagged with how
 * far out they reach (signed), for the shader to beat them.
 */
export function craneShape(): THREE.BufferGeometry {
  const f = new Folder();
  const a: Role = [1, 0, 0.42];
  const b: Role = [0.86, 0.3, 0.2];
  const w: Role = [1, 0.1, 0.24];
  // The body: a lozenge pinched up along its back.
  for (const s of [1, -1]) {
    const m = (p: V3): V3 => [p[0] * s, p[1], p[2]];
    const t = (p: V3, q: V3, r: V3, role: Role): void => {
      if (s > 0) f.tri(m(p), m(q), m(r), role);
      else f.tri(m(q), m(p), m(r), role);
    };
    t([0, 0.42, 0], [0, 0, -0.75], [0.24, 0.12, 0], b);
    t([0.24, 0.12, 0], [0, 0, 0.75], [0, 0.42, 0], a);
    t([0, 0, -0.75], [0, -0.2, 0], [0.24, 0.12, 0], b);
    t([0, -0.2, 0], [0, 0, 0.75], [0.24, 0.12, 0], b);
    // Neck up and forward, head bent down; tail up and back.
    t([0, -0.05, 0.4], [0.09, 0.12, 0.45], [0, 1.0, 1.35], a);
    t([0.07, 0.95, 1.25], [0, 1.08, 1.3], [0, 0.72, 1.75], [0.9, 1, 0]);
    t([0.09, 0.1, -0.45], [0, -0.05, -0.4], [0, 0.85, -1.5], b);
  }
  g(f, w, b);
  const out = f.build('aWing');
  // Each wing vertex's own reach, not its triangle's: the root stays put.
  const pos = out.getAttribute('position');
  const tag = out.getAttribute('aWing');
  for (let k = 0; k < pos.count; k++) if (tag.getX(k) !== 0) tag.setX(k, pos.getX(k));
  return out;
}

function g(f: Folder, w: Role, b: Role): void {
  for (const s of [1, -1]) {
    const p: V3 = [0.03 * s, 0.38, 0.62];
    const q: V3 = [0.03 * s, 0.38, -0.62];
    const m: V3 = [0.95 * s, 0.4, 0.05];
    const tip: V3 = [1.7 * s, 0.38, -0.3];
    const n: V3 = [0.95 * s, 0.38, -0.55];
    const F = (x: V3, y: V3, z: V3, r: Role): void => {
      if (s > 0) f.tri(x, y, z, r, 1);
      else f.tri(y, x, z, r, 1);
    };
    F(p, m, q, w);
    F(m, n, q, b);
    F(p, tip, m, w);
    F(m, tip, n, b);
  }
}

/** A cloud cut from three sheets, one behind another. ~30 m wide; its thread runs up from it. */
export function cloudShape(): THREE.BufferGeometry {
  const f = new Folder();
  const sheet = (z: number, sx: number, sy: number, dx: number, dy: number, r: Role): void => {
    // Lobes round a flat-bottomed cloud.
    const rim: [number, number][] = [];
    const lobes = [
      [-10, 0.5, 5],
      [-4.5, 4, 6],
      [3, 5, 6.4],
      [9.5, 1, 5.2],
    ];
    for (let k = 0; k <= 26; k++) {
      const x = -15 + (30 * k) / 26;
      let y = 0;
      for (const [cx, cy, cr] of lobes) {
        const u = cr * cr - (x - cx) * (x - cx);
        if (u > 0) y = Math.max(y, cy + Math.sqrt(u));
      }
      rim.push([x * sx + dx, y * sy + dy]);
    }
    for (let k = 0; k < rim.length - 1; k++) {
      const [x0, y0] = rim[k];
      const [x1, y1] = rim[k + 1];
      if (y0 <= dy && y1 <= dy) continue;
      f.quad([x0, dy, z], [x1, dy, z], [x1, y1, z], [x0, y0, z], r);
    }
  };
  sheet(0, 1, 1, 0, 0, [0.95, 0, 0.8]);
  sheet(-1.1, 0.72, 1.12, 5, 0.6, [0.8, 0.1, 0.68]);
  sheet(1.1, 0.62, 0.62, -4.5, -0.8, [1.06, 0, 0.92]);
  f.quad([-0.09, 8, 0], [0.09, 8, 0], [0.09, 90, 0], [-0.09, 90, 0], [0.86, 0, 0.8]);
  return f.build();
}

/** A folded star on its thread (they come out after dark). */
export function starShape(): THREE.BufferGeometry {
  const f = new Folder();
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const b = ((k + 1) / 10) * Math.PI * 2;
    const r0 = k % 2 ? 1.2 : 3;
    const r1 = k % 2 ? 3 : 1.2;
    // Plain colours, not roles: it shines by itself.
    const role: Role = k % 2 ? [1, 1, 1] : [0.72, 0.72, 0.72];
    const p: V3 = [Math.sin(a) * r0, Math.cos(a) * r0, 0];
    const q: V3 = [Math.sin(b) * r1, Math.cos(b) * r1, 0];
    f.tri(q, p, [0, 0, 0.8], role);
    f.tri(p, q, [0, 0, -0.8], role);
  }
  f.quad([-0.07, 3, 0], [0.07, 3, 0], [0.07, 70, 0], [-0.07, 70, 0], [0.12, 0.12, 0.14]);
  return f.build();
}

/** How a petal is cut: a pointed leaf, a broad bowl, a narrow blade or a toothed fan. */
type Cut = 'leaf' | 'bowl' | 'blade' | 'fan';

/** One ring of a flower's petals, from the outermost in. */
interface Ring {
  n: number;
  /** m long, and half as wide again as this share of it. */
  len: number;
  wide: number;
  /** m its hinges stand out from the stem, and up from the heart. */
  base: number;
  y: number;
  /** rad it lies at once open: 0 flat, 1.57 upright, below 0 hanging. */
  lie: number;
  /** Share of its length its tip has risen (or, below 0, curled down) by. */
  curl: number;
  cut: Cut;
  role: Role;
  /** rad it stands at in the bud: over 1.57 its tip leans in. */
  shut: number;
}

const ring = (
  cut: Cut,
  n: number,
  len: number,
  wide: number,
  base: number,
  y: number,
  lie: number,
  curl: number,
  role: Role,
  shut = 1.62,
): Ring => ({ cut, n, len, wide, base, y, lie, curl, role, shut });

/** The six kinds, by pigment (`KIND`). Each keeps an outline of its own, open or shut. */
const FLOWERS: readonly (readonly Ring[])[] = [
  // Lotus: three cups, one in another.
  [
    ring('leaf', 9, 33, 0.34, 3.4, -1.2, 0.2, 0.15, [0.96, 0.04, 0.12]),
    ring('leaf', 8, 27, 0.36, 2.6, 0, 0.56, 0.15, [1, 0.02, 0.28]),
    ring('leaf', 7, 19, 0.4, 1.8, 1, 0.98, 0.15, [1, 0, 0.5]),
  ],
  // Lily: six long petals that rise and curl right over.
  [
    ring('leaf', 3, 43, 0.2, 2.2, -0.6, 0.5, -0.5, [0.96, 0.06, 0.2]),
    ring('leaf', 3, 41, 0.23, 1.8, 0.4, 0.66, -0.44, [1, 0.02, 0.42]),
    ring('blade', 6, 17, 0.07, 1, 1, 1.12, 0.1, [1, 1, 0.1]),
  ],
  // Poppy: a wide bowl of four great sheets, dark at the heart.
  [
    ring('bowl', 4, 32, 0.66, 2.6, -1, 0.26, 0.3, [0.98, 0.05, 0.04]),
    ring('bowl', 4, 25, 0.62, 2.2, 0.4, 0.62, 0.3, [1, 0.02, 0.14]),
    ring('blade', 14, 8, 0.12, 3.4, 1, 1, 0.1, [0.42, 0.6, 0]),
  ],
  // Bellflower: tiers of hanging skirts down the stem.
  [
    ring('leaf', 10, 31, 0.28, 2.2, -13.5, -0.42, -0.16, [0.9, 0.12, 0.04]),
    ring('leaf', 9, 25, 0.3, 1.8, -6, -0.32, -0.16, [0.96, 0.06, 0.18]),
    ring('leaf', 8, 19, 0.32, 1.4, 1, -0.2, -0.14, [1, 0.02, 0.36]),
  ],
  // Sunflower: a broad disc with two rows of narrow rays.
  [
    ring('blade', 20, 27, 0.13, 9.5, -0.6, 0.1, 0.06, [0.98, 0.04, 0.04], 1.83),
    ring('blade', 18, 22, 0.14, 9, 0.6, 0.36, 0.06, [1, 0, 0.16], 1.86),
  ],
  // Cornflower: toothed trumpets round a brush of blades.
  [
    ring('fan', 9, 31, 0.36, 2.6, -1, 0.34, 0.12, [0.96, 0.04, 0.06], 1.44),
    ring('fan', 7, 21, 0.36, 2, 0.4, 0.78, 0.12, [1, 0.02, 0.22], 1.5),
    ring('blade', 12, 13, 0.09, 1.2, 1, 1.2, 0.05, [0.9, 0.5, 0.05]),
  ],
];

/** Half a petal's facets along +z from its hinge at the origin (`s` 1 or -1: which half). */
function half(R: Ring, s: number): [V3, V3, V3, Role][] {
  const L = R.len;
  const w = L * R.wide * s;
  const [v, h, p] = R.role;
  // Darker toward the root; one half always a shade under the other, so the crease shows.
  const near: Role = [v * 0.84, h + 0.2, p * 0.5];
  const far: Role = s > 0 ? [v, h, p] : [v * 0.92, h + 0.06, p * 0.8];
  const tipY = L * R.curl;
  const root: V3 = [0, 0, 0];
  if (R.cut === 'blade') {
    const sh: V3 = [w, L * 0.05, L * 0.5];
    const mid: V3 = [0, 0, L * 0.5];
    return [
      [root, sh, mid, near],
      [mid, sh, [0, tipY, L], far],
    ];
  }
  if (R.cut === 'bowl') {
    const mid: V3 = [0, L * 0.02, L * 0.45];
    const lo: V3 = [w * 0.6, L * 0.08, L * 0.22];
    const sh: V3 = [w, L * 0.26, L * 0.66];
    const up: V3 = [w * 0.62, tipY + L * 0.04, L * 0.98];
    const tip: V3 = [0, tipY * 0.7, L * 0.9];
    return [
      [root, lo, mid, near],
      [lo, sh, mid, far],
      [mid, sh, tip, far],
      [tip, sh, up, [far[0] * 0.95, far[1], far[2]]],
    ];
  }
  if (R.cut === 'fan') {
    const mid: V3 = [0, L * 0.02, L * 0.5];
    const lo: V3 = [w * 0.34, L * 0.05, L * 0.36];
    const side: V3 = [w * 1.05, tipY, L * 0.86];
    const dip: V3 = [w * 0.5, tipY * 0.7, L * 0.74];
    return [
      [root, lo, mid, near],
      [lo, side, dip, far],
      [lo, dip, mid, far],
      [mid, dip, [0, tipY, L], far],
    ];
  }
  // A leaf: past its shoulders it lifts on to the tip, or curls over and down.
  const rise = R.curl < 0 ? 0.13 : 0;
  const mid: V3 = [0, L * (0.05 + rise), L * 0.55];
  const lo: V3 = [w * 0.55, L * (0.05 + rise * 0.6), L * 0.26];
  const sh: V3 = [w, L * (0.16 + rise * 0.4), L * 0.6];
  return [
    [root, lo, mid, near],
    [lo, sh, mid, far],
    [mid, sh, [0, tipY, L * (R.curl < 0 ? 0.92 : 1)], far],
  ];
}

/**
 * A flower's petals, by kind, laid flat round its heart (y 0): the shader folds each up about
 * its hinge. Attributes: `aPetal` the petal's angle, its hinge's distance out, its ring and a
 * small stagger (-1: a part that never moves); `aLie` how it lies once open, its
 * hinge's height, and how it stands in the bud.
 */
export function petalShape(kind: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const pet: number[] = [];
  const lie: number[] = [];
  FLOWERS[kind].forEach((R, at) => {
    for (let k = 0; k < R.n; k++) {
      const a = ((k + at * 0.5) / R.n) * Math.PI * 2;
      for (const s of [1, -1])
        for (const [p0, p1, p2, role] of half(R, s))
          for (const q of s > 0 ? [p0, p2, p1] : [p0, p1, p2]) {
            pos.push(q[0], q[1], q[2]);
            col.push(...role);
            pet.push(a, R.base, at, ((k * 7) % R.n) / R.n);
            lie.push(R.lie, R.y, R.shut);
          }
    }
  });
  if (kind === KIND.sunflower) {
    // Its seed head: a low dome of facets, wound as the seeds are.
    const at = (r: number, k: number, n: number): V3 => {
      const a = (k / n) * Math.PI * 2;
      return [Math.sin(a) * r, 3.4 * (1 - (r / 10) ** 2), Math.cos(a) * r];
    };
    const tri = (a: V3, b: V3, c: V3, role: Role): void => {
      for (const q of [a, b, c]) {
        pos.push(q[0], q[1], q[2]);
        col.push(...role);
        pet.push(0, 0, 0, -1);
        lie.push(0, 0, 0);
      }
    };
    const n = 14;
    for (let k = 0; k < n; k++) {
      const d = k % 2 ? 0.5 : 0.62;
      tri(at(10, k, n), at(10, k + 1, n), at(6, k + 0.5, n), [d, 0.62, 0]);
      tri(at(10, k + 1, n), at(6, k + 1.5, n), at(6, k + 0.5, n), [d * 0.86, 0.6, 0]);
      tri(at(6, k + 0.5, n), at(6, k + 1.5, n), [0, 3.4, 0], [d * 0.72, 0.56, 0]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aPetal', new THREE.Float32BufferAttribute(pet, 4));
  g.setAttribute('aLie', new THREE.Float32BufferAttribute(lie, 3));
  g.computeVertexNormals();
  return g;
}

/** A flower's stem (its top at y 0) with two folded leaves at the foot. */
export function stemShape(stem: number): THREE.BufferGeometry {
  const f = new Folder();
  const s1: Role = [0.8, 0.5, 0.05];
  post(f, 1.5, 1.05, -stem - 2, 0, s1);
  for (const a of [0.4, 2.7, 4.5]) {
    const x = Math.sin(a);
    const z = Math.cos(a);
    const at = (r: number, side: number, y: number): V3 => [
      x * r + z * side,
      -stem + y,
      z * r - x * side,
    ];
    f.tri(at(0.8, 0, 0), at(8, 3, 7), at(8.5, 0, 5.6), [0.9, 0.46, 0.06]);
    f.tri(at(0.8, 0, 0), at(8.5, 0, 5.6), at(8, -3, 7), [0.74, 0.52, 0.02]);
    f.tri(at(8.5, 0, 5.6), at(8, 3, 7), at(16, 0, 7.4), [0.95, 0.42, 0.1]);
    f.tri(at(8.5, 0, 5.6), at(16, 0, 7.4), at(8, -3, 7), [0.8, 0.5, 0.04]);
  }
  return f.build();
}

/** The heart: a faceted bead with a ring of stamens (it glows). */
export function heartShape(): THREE.BufferGeometry {
  const f = new Folder();
  const one: Role = [1, 0, 0.6];
  const at = (k: number, r: number, y: number): V3 => {
    const a = (k / 8) * Math.PI * 2;
    return [Math.sin(a) * r, y, Math.cos(a) * r];
  };
  for (let k = 0; k < 8; k++) {
    f.quad(at(k, 2.4, 0), at(k + 1, 2.4, 0), at(k + 1, 2.1, 2), at(k, 2.1, 2), one);
    f.tri(at(k, 2.1, 2), at(k + 1, 2.1, 2), [0, 3.2, 0], one);
    f.tri(at(k + 0.4, 2.2, 1), at(k + 0.6, 2.2, 1), at(k + 0.5, 4.6, 5.4), [0.9, 0, 0.8]);
  }
  return f.build();
}
