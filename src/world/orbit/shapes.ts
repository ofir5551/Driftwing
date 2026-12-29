import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import { createNoise2D, mulberry32 } from '../noise';
import { colored, painted } from '../Trees';
import { CRAFT, DOCK_OUT, DOCK_R, HULL } from './OrbitLayout';

/**
 * Quiet Orbit's shapes, each built once and drawn instanced. Every body comes in up to three
 * parts: `solid` (toon-lit, painted per vertex), `glow` (lamps and windows, lit after dark)
 * and `glass` (the clear shells). Lengths in metres, about the body's middle; a ring's axis and
 * a craft's nose point along +z; the moons are unit spheres scaled by their radius.
 */
export interface Shape {
  solid: THREE.BufferGeometry;
  glow: THREE.BufferGeometry;
  glass?: THREE.BufferGeometry;
}

const UP = new THREE.Vector3(0, 1, 0);
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const v = new THREE.Vector3();
const one = new THREE.Vector3(1, 1, 1);

/** Stand geometry on a surface: its up along `up`, turned by `turn`, at `at`, scaled by `s`. */
function stand(
  g: THREE.BufferGeometry,
  at: THREE.Vector3,
  up: THREE.Vector3,
  turn: number,
  s = 1,
): THREE.BufferGeometry {
  q.setFromUnitVectors(UP, up).multiply(q2.setFromAxisAngle(UP, turn));
  return g.applyMatrix4(m4.compose(at, q, v.copy(one).multiplyScalar(s)));
}

/** A box between two points, `w` wide: struts, booms and ribs. */
function strut(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  w: number,
  hex: string,
): THREE.BufferGeometry {
  const d = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const g = colored(new THREE.BoxGeometry(w, d.length(), w), hex);
  q.setFromUnitVectors(UP, d.normalize());
  return g.applyMatrix4(
    m4.compose(new THREE.Vector3((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), q, one),
  );
}

const CROWNS = ['#6fae6a', '#5b9c63', '#86b862', '#9cc46c', '#f0b9c8', '#e8a24c', '#f4d7dd'];
const TRUNK = '#7a5a48';

/** A little storybook tree, ~5 m tall: round, tall or spreading; its foot at the origin. */
function tree(rand: () => number): THREE.BufferGeometry[] {
  const hex = CROWNS[Math.floor(rand() ** 1.5 * CROWNS.length)];
  const c = new THREE.Color(hex);
  const crown = (g: THREE.BufferGeometry, x: number, y: number, z: number, h: number) => {
    g.translate(x, 0, z);
    // Sunlit on top, shaded beneath, painted in.
    return painted(
      g,
      (_x, gy, _z, out) => out.copy(c).multiplyScalar(0.72 + 0.4 * smoothstep(-h, h, gy)),
      y,
    );
  };
  const kind = rand();
  if (kind < 0.25)
    return [
      colored(new THREE.CylinderGeometry(0.14, 0.2, 1.2, 4), TRUNK, 0.6),
      crown(new THREE.ConeGeometry(1.05, 5, 6), 0, 3.4, 0, 2.5),
    ];
  const trunk = colored(new THREE.CylinderGeometry(0.16, 0.26, 2, 4), TRUNK, 1);
  if (kind < 0.65) return [trunk, crown(new THREE.IcosahedronGeometry(1.75, 1), 0, 3.2, 0, 1.7)];
  return [
    trunk,
    crown(new THREE.IcosahedronGeometry(1.5, 0), 0.5, 3.3, 0.2, 1.5),
    crown(new THREE.IcosahedronGeometry(1.25, 0), -0.9, 2.8, -0.3, 1.2),
  ];
}

const ROOFS = ['#c96f52', '#5f7fa8', '#d99a4e', '#7d6aa0'];

/** A cottage, ~7 m long, and its lit windows; its foot at the origin. */
function cottage(rand: () => number): {
  solid: THREE.BufferGeometry[];
  glow: THREE.BufferGeometry[];
} {
  const roof = ROOFS[Math.floor(rand() * ROOFS.length)];
  const prism = new THREE.CylinderGeometry(0.01, 3.4, 2.4, 4, 1).rotateY(Math.PI / 4);
  prism.scale(1.55, 1, 1.08);
  const solid = [
    colored(new THREE.BoxGeometry(6.4, 3, 4.4), '#f3e6d0', 1.5),
    colored(prism, roof, 4.2),
    colored(new THREE.BoxGeometry(0.7, 1.8, 0.7).translate(1.6, 0, 0.6), '#b98a72', 4.8),
    colored(new THREE.BoxGeometry(1.1, 2, 0.12).translate(0, 0, 2.24), '#8a5a44', 1),
  ];
  const glow = [-2, 2].flatMap((x) => [
    colored(new THREE.BoxGeometry(1.1, 1.1, 0.1).translate(x, 0, 2.23), '#ffd08a', 1.7),
    colored(new THREE.BoxGeometry(1.1, 1.1, 0.1).translate(x, 0, -2.23), '#ffc070', 1.7),
  ]);
  return { solid, glow };
}

/** A lamp post: its pole (solid) and its globe (glow). */
function lamp(): { solid: THREE.BufferGeometry; glow: THREE.BufferGeometry } {
  return {
    solid: colored(new THREE.BoxGeometry(0.12, 2.6, 0.12), '#5a5048', 1.3),
    glow: colored(new THREE.IcosahedronGeometry(0.32, 0), '#ffdca0', 2.8),
  };
}

/** A quad strip surface from a grid of points, coloured per vertex. */
function sheet(
  nu: number,
  nv: number,
  at: (u: number, v: number, out: THREE.Vector3) => void,
  color: (u: number, v: number, out: THREE.Color) => void,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const p = new THREE.Vector3();
  const c = new THREE.Color();
  const put = (i: number, j: number): void => {
    at(i / nu, j / nv, p);
    pos.push(p.x, p.y, p.z);
    color(i / nu, j / nv, c);
    col.push(c.r, c.g, c.b);
  };
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      put(i, j);
      put(i + 1, j);
      put(i, j + 1);
      put(i, j + 1);
      put(i + 1, j);
      put(i + 1, j + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * A garden ring: a wheel whose inner face is a strip of countryside, 750 m round: fields and
 * woods, a stream with ponds, a lamplit path, cottages. A glass vault on brass ribs covers it;
 * outside, a pale hull with coloured bands and portholes. `segs` sets how finely it turns.
 */
export function ringShape(seed: number): Shape {
  const O = Config.orbit;
  const R = O.ringR;
  const W = O.ringHalf;
  const rand = mulberry32(seed + 5);
  const n2 = createNoise2D(seed + 6);
  const TAU = Math.PI * 2;
  /** The point at angle a (0: the lowest), z along the axis, h above the ground. */
  const at = (a: number, z: number, h: number, out: THREE.Vector3): THREE.Vector3 =>
    out.set(Math.sin(a) * (R - h), -Math.cos(a) * (R - h), z);
  // The noise is read on a circle, so the land meets itself.
  const land = (a: number, z: number, f: number): number =>
    n2(Math.sin(a) * R * f + z * f * 0.8, Math.cos(a) * R * f + z * f * 0.6);
  const stream = (a: number): number => 9 * Math.sin(a * 3 + 1) + 4 * Math.sin(a * 7);
  const path = (a: number): number => -7 + 7 * Math.sin(a * 4) + 3 * Math.sin(a * 9 + 2);
  const wet = (a: number, z: number): number =>
    Math.abs(z - stream(a)) - 1.6 - 3.4 * smoothstep(0.25, 0.75, land(a, 0, 0.012));
  const rise = (a: number, z: number): number => {
    const hill = 1.6 + 1.6 * land(a, z, 0.02);
    return hill * smoothstep(0, 5, wet(a, z)) * smoothstep(0, 4, Math.abs(z - path(a)) - 1) - 0.3;
  };
  const p = new THREE.Vector3();
  const up = new THREE.Vector3();
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  const grass = new THREE.Color('#7fb765');
  const lush = new THREE.Color('#5f9f58');
  const wheat = new THREE.Color('#e6c56a');
  const lav = new THREE.Color('#a48bd0');
  const water = new THREE.Color('#6cc4dc');
  const sand = new THREE.Color('#e9dcb4');
  solid.push(
    sheet(
      300,
      24,
      (u, w, out) => at(u * TAU, lerp(-W, W, w), rise(u * TAU, lerp(-W, W, w)), out),
      (u, w, out) => {
        const a = u * TAU;
        const z = lerp(-W, W, w);
        out.copy(grass).lerp(lush, clamp(0.5 + land(a, z, 0.05), 0, 1));
        // Fields: squares of wheat and lavender on some stretches.
        const plot = Math.floor(u * 45) + Math.floor((z + W) / 13) * 7;
        if (land(Math.floor(u * 15) / 15 + 0.1, 0, 0.05) > 0.1 && plot % 3 !== 0)
          out.lerp(plot % 2 ? wheat : lav, 0.6);
        if (Math.abs(z - path(a)) < 1.8) out.copy(sand);
        if (wet(a, z) < 0) out.copy(water);
      },
    ),
  );

  // Hull: its outer face and sides, in bands, and the lip the vault stands on.
  const ivory = new THREE.Color('#ece4d6');
  const band = new THREE.Color('#d98a5b');
  const slate = new THREE.Color('#66789c');
  const prof: [number, number][] = [
    [W, -6],
    [W, 3],
    [W * 0.86, HULL],
    [-W * 0.86, HULL],
    [-W, 3],
    [-W, -6],
  ];
  for (let k = 0; k < prof.length - 1; k++)
    solid.push(
      sheet(
        120,
        k === 2 ? 5 : 2,
        (u, w, out) =>
          at(
            u * TAU,
            lerp(prof[k + 1][0], prof[k][0], w),
            -lerp(prof[k + 1][1], prof[k][1], w),
            out,
          ),
        (u, w, out) => {
          const panel = (Math.floor(u * 120) * 7 + Math.floor(w * 5)) % 5;
          out.copy(ivory).multiplyScalar(0.9 + panel * 0.025);
          if (k === 2 && Math.abs(w - 0.5) < 0.15) out.copy(slate);
          else if ((k === 0 || k === 4) && Math.floor(u * 120) % 10 < 1) out.copy(band);
        },
      ),
    );
  // Portholes along both sides, a lit line seen from far off.
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * TAU;
    for (const s of [-1, 1]) {
      const g = colored(new THREE.BoxGeometry(2.6, 1.1, 0.3), i % 6 ? '#ffd9a0' : '#9fe8ff');
      at(a, s * (W + 0.1), -0.6, p);
      up.set(-Math.sin(a), Math.cos(a), 0);
      glow.push(stand(g, p.clone(), up, 0));
    }
  }
  // The vault's brass ribs, and rails along it.
  const arch = (w: number): [number, number] => {
    const t = lerp(0, Math.PI, w);
    // A flattened arch: from one lip up to the glass' height and down to the other.
    return [Math.cos(t) * W, 6 + (O.ringGlass - 6) * Math.sin(t) ** 0.7];
  };
  const a1 = new THREE.Vector3();
  const a2 = new THREE.Vector3();
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU;
    for (let k = 0; k < 8; k++) {
      const [z1, h1] = arch(k / 8);
      const [z2, h2] = arch((k + 1) / 8);
      at(a, z1, h1, a1);
      at(a, z2, h2, a2);
      solid.push(strut(a1.x, a1.y, a1.z, a2.x, a2.y, a2.z, i % 6 ? 0.45 : 0.9, '#c9a468'));
    }
  }
  for (const w of [0.25, 0.5, 0.75])
    for (let i = 0; i < 72; i++) {
      const [z, h] = arch(w);
      at((i / 72) * TAU, z, h, a1);
      at(((i + 1) / 72) * TAU, z, h, a2);
      solid.push(strut(a1.x, a1.y, a1.z, a2.x, a2.y, a2.z, 0.35, '#c9a468'));
    }

  // Woods, orchards, cottages and lamps.
  for (let i = 0; i < 760; i++) {
    const a = rand() * TAU;
    const z = lerp(-W + 3, W - 3, rand());
    if (wet(a, z) < 1.2 || Math.abs(z - path(a)) < 3.2) continue;
    if (land(a, z, 0.035) < -0.25 + 0.5 * rand()) continue;
    at(a, z, rise(a, z) - 0.1, p);
    up.set(-Math.sin(a), Math.cos(a), 0);
    const s = 0.75 + 0.6 * rand();
    const turn = rand() * TAU;
    for (const g of tree(rand)) solid.push(stand(g, p, up, turn, s));
  }
  for (let i = 0; i < 26; i++) {
    const a = ((i + 0.6 * rand()) / 26) * TAU;
    const z = path(a) + (i % 2 ? 6.5 : -6.5);
    if (Math.abs(z) > W - 5 || wet(a, z) < 4) continue;
    at(a, z, rise(a, z) - 0.2, p);
    up.set(-Math.sin(a), Math.cos(a), 0);
    const c = cottage(rand);
    const turn = i % 2 ? Math.PI / 2 : -Math.PI / 2;
    for (const g of c.solid) solid.push(stand(g, p, up, turn, 1.1));
    for (const g of c.glow) glow.push(stand(g, p, up, turn, 1.1));
  }
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * TAU;
    const z = path(a) + 2.4;
    at(a, z, rise(a, z) - 0.1, p);
    up.set(-Math.sin(a), Math.cos(a), 0);
    const l = lamp();
    solid.push(stand(l.solid, p, up, 0));
    glow.push(stand(l.glow, p, up, 0));
  }

  const glass = sheet(
    120,
    12,
    (u, w, out) => {
      const [z, h] = arch(w);
      at(u * TAU, z, h, out);
    },
    (_u, _w, out) => out.setRGB(1, 1, 1),
  );
  glass.deleteAttribute('normal');
  // Rounded normals, so the sheen runs over the vault instead of stepping pane by pane.
  const gp = glass.getAttribute('position');
  const nor = new Float32Array(gp.count * 3);
  for (let i = 0; i < gp.count; i++) {
    const r = Math.hypot(gp.getX(i), gp.getY(i)) || 1;
    const h = (R - r - 6) / (O.ringGlass - 6);
    v.set((-gp.getX(i) / r) * h, (-gp.getY(i) / r) * h, (gp.getZ(i) / W) * 1.1).normalize();
    nor.set([v.x, v.y, v.z], i * 3);
  }
  glass.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return { solid: mergeGeometries(solid)!, glow: mergeGeometries(glow)!, glass };
}

/** The still dock before a ring's mouth, one on each side, about the ring's middle. */
export function dockShape(): Shape {
  const O = Config.orbit;
  const solid: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const y = -O.ringR + 22;
  const rand = mulberry32(77);
  for (const s of [-1, 1]) {
    const z = s * (O.ringHalf + DOCK_OUT);
    solid.push(
      colored(
        new THREE.CylinderGeometry(DOCK_R, DOCK_R * 0.8, 1.4, 20).translate(0, 0, z),
        '#e8dcc6',
        y - 0.75,
      ),
      colored(
        new THREE.CylinderGeometry(DOCK_R * 0.8, 1.2, 3.4, 20).translate(0, 0, z),
        '#c9a468',
        y - 3.1,
      ),
      colored(
        new THREE.CylinderGeometry(DOCK_R - 0.7, DOCK_R - 0.7, 0.2, 20).translate(0, 0, z),
        '#7fb765',
        y,
      ),
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const at = new THREE.Vector3(Math.sin(a) * 7.4, y, z + Math.cos(a) * 7.4);
      const l = lamp();
      solid.push(stand(l.solid, at, UP, 0));
      glow.push(stand(l.glow, at, UP, 0));
      if (i % 3 === 0) {
        at.set(Math.sin(a + 0.5) * 6, y, z + Math.cos(a + 0.5) * 6);
        for (const g of tree(rand)) solid.push(stand(g, at, UP, a, 0.7));
      }
    }
  }
  return { solid: mergeGeometries(solid)!, glow: mergeGeometries(glow)! };
}

/** Metres the moons' trees and cabins are built for: a unit sphere stands for this radius. */
const MOON_SCALE = 50;

/** A small moon, a unit sphere: grass, ponds, woods and a cabin (`garden`), or cratered rock. */
export function moonShape(seed: number, garden: boolean): Shape {
  const rand = mulberry32(seed * 7 + 3);
  const n1 = createNoise2D(seed + 21);
  const n2 = createNoise2D(seed + 22);
  const field = (x: number, y: number, z: number, f: number): number =>
    (n1(x * f + z * f * 0.7, y * f) + n2(z * f - y * f * 0.6, x * f + 5)) * 0.5;
  // Craters: a bowl with a raised lip.
  const pits: [THREE.Vector3, number][] = [];
  for (let i = 0; i < (garden ? 9 : 46); i++) {
    const u = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const at = new THREE.Vector3(Math.sin(a) * s, u, Math.cos(a) * s);
    // The crown stays whole: a cairn may stand there.
    if (at.y > 0.86) continue;
    pits.push([at, garden ? 0.12 + 0.16 * rand() : 0.06 + 0.34 * rand() ** 2.4]);
  }
  const relief = (d: THREE.Vector3): { h: number; pit: number } => {
    let h = 0.022 * field(d.x, d.y, d.z, 2.2) + 0.008 * field(d.x, d.y, d.z, 6);
    let pit = 0;
    for (const [at, r] of pits) {
      const k = Math.acos(clamp(d.dot(at), -1, 1)) / r;
      if (k > 1.5) continue;
      const bowl = 1 - smoothstep(0.25, 1, k);
      h -= bowl * r * (garden ? 0.2 : 0.26);
      if (!garden) h += Math.exp(-(((k - 1.05) / 0.16) ** 2)) * r * 0.09;
      pit = Math.max(pit, bowl);
    }
    return { h: h * smoothstep(1, 0.93, d.y) - 0.004, pit };
  };

  const ball = new THREE.IcosahedronGeometry(1, garden ? 14 : 15);
  const pos = ball.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const d = new THREE.Vector3();
  const c = new THREE.Color();
  const A = new THREE.Color(garden ? '#7db565' : '#b9b2ae');
  const B = new THREE.Color(garden ? '#5c9a5a' : '#8f8a94');
  const low = new THREE.Color(garden ? '#69c0da' : '#77727f');
  const extra = new THREE.Color(garden ? '#e8cf84' : '#d4c8b8');
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    const { h, pit } = relief(d);
    c.copy(A).lerp(B, smoothstep(-0.35, 0.4, field(d.x, d.y, d.z, 3.4)));
    c.lerp(extra, smoothstep(0.25, 0.5, field(d.z, d.x, d.y, 2.1)) * (garden ? 0.7 : 0.55));
    if (garden) {
      if (pit > 0.62) c.copy(low);
      else if (pit > 0.42) c.set('#e9dcb4');
    } else c.lerp(low, pit * 0.55);
    // A pond lies level: the bowl is filled to its shore.
    const lie = garden && pit > 0.62 ? relief(d).h * 0.6 - 0.006 : h;
    d.multiplyScalar(1 + lie);
    pos.setXYZ(i, d.x, d.y, d.z);
    col.set([c.r, c.g, c.b], i * 3);
  }
  ball.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ball.deleteAttribute('uv');
  ball.computeVertexNormals();
  const solid: THREE.BufferGeometry[] = [ball];
  const glow: THREE.BufferGeometry[] = [];
  const S = 1 / MOON_SCALE;
  const spot = (u: number, a: number): THREE.Vector3 => {
    const s = Math.sqrt(1 - u * u);
    return new THREE.Vector3(Math.sin(a) * s, u, Math.cos(a) * s);
  };
  if (garden) {
    const farms = FARMS.map(([u, a]) => spot(u, a));
    for (let i = 0; i < 260; i++) {
      const at = spot(rand() * 1.75 - 0.95, rand() * Math.PI * 2);
      const r = relief(at);
      if (r.pit > 0.25 || at.y > 0.9 || field(at.x, at.y, at.z, 2.6) < -0.3) continue;
      // The cabin's own clearing.
      if (at.distanceTo(HOME) < 0.2 || farms.some((f) => at.distanceTo(f) < 0.2)) continue;
      const foot = at.clone().multiplyScalar(1 + r.h - 0.003);
      const turn = rand() * 6;
      const s = S * (0.85 + 0.8 * rand());
      for (const g of tree(rand)) solid.push(stand(g, foot, at, turn, s));
    }
    const cot = cottage(rand);
    const foot = HOME.clone().multiplyScalar(1 + relief(HOME).h - 0.006);
    for (const g of cot.solid) solid.push(stand(g, foot, HOME, 0.4, S * 1.15));
    for (const g of cot.glow) glow.push(stand(g, foot, HOME, 0.4, S * 1.15));
    // Farms round its middle, each with a lamp at the door and sheep about it.
    for (const at of farms) {
      const lift = (d: THREE.Vector3, k = 0): THREE.Vector3 =>
        d.clone().multiplyScalar(1 + relief(d).h + k);
      const home = cottage(rand);
      const turn = rand() * 6;
      const f = lift(at, -0.006);
      for (const g of home.solid) solid.push(stand(g, f, at, turn, S * 1.15));
      for (const g of home.glow) glow.push(stand(g, f, at, turn, S * 1.15));
      for (let i = 0; i < 9; i++) {
        const by = at
          .clone()
          .add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.36));
        by.normalize();
        if (by.distanceTo(at) < 0.1 || relief(by).pit > 0.3) continue;
        if (i > 1) {
          const face = rand() * 6;
          for (const g of sheep()) solid.push(stand(g, lift(by), by, face, S * 1.1));
          continue;
        }
        const l = lamp();
        solid.push(stand(l.solid, lift(by), by, 0, S * 1.2));
        glow.push(stand(l.glow, lift(by), by, 0, S * 1.2));
      }
    }
    // Lamps from its door up to the crown.
    for (let i = 0; i < 5; i++) {
      const at = HOME.clone().lerp(UP, 0.2 + i * 0.15);
      at.x += 0.07;
      at.normalize();
      const f = at.clone().multiplyScalar(1 + relief(at).h);
      const l = lamp();
      solid.push(stand(l.solid, f, at, 0, S));
      glow.push(stand(l.glow, f, at, 0, S));
    }
  } else {
    // Loose boulders, and crystals glowing in a few of the pits.
    for (let i = 0; i < 34; i++) {
      const at = spot(rand() * 1.8 - 0.95, rand() * Math.PI * 2);
      const r = relief(at);
      const s = 0.015 + 0.03 * rand() ** 2;
      const g = colored(new THREE.DodecahedronGeometry(s, 0), i % 3 ? '#a8a1a0' : '#8d8892');
      solid.push(stand(g, at.clone().multiplyScalar(1 + r.h), at, rand() * 6));
    }
    for (const [at, r] of pits.filter((p) => p[1] > 0.13 && p[1] < 0.24).slice(0, 5))
      for (let k = 0; k < 5; k++) {
        const s = r * (0.16 + 0.2 * rand());
        const dir = at
          .clone()
          .add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.9))
          .normalize();
        const g = colored(
          new THREE.ConeGeometry(s * 0.3, s * 2, 5),
          k % 2 ? '#8fd8ff' : '#c4a4ff',
          s,
        );
        const foot = at.clone().multiplyScalar(1 + relief(at).h - 0.01);
        glow.push(stand(g, foot, dir, 0));
      }
  }
  return {
    solid: mergeGeometries(solid)!,
    glow: glow.length > 0 ? mergeGeometries(glow)! : new THREE.BufferGeometry(),
  };
}
/** Where a garden moon's cabin stands: a little down from the crown. */
const HOME = new THREE.Vector3(0.12, 0.8, 0.58).normalize();

/** Homesteads round a garden moon's middle, where the orbit passes: height and bearing. */
const FARMS: readonly [number, number][] = [
  [0.12, 2.1],
  [-0.2, 3.7],
  [0.28, 5.3],
];

/** A sheep, ~1.6 m long; its feet at the origin. */
function sheep(): THREE.BufferGeometry[] {
  return [
    colored(new THREE.IcosahedronGeometry(0.62, 0).scale(1, 0.8, 1.3), '#f6efe2', 0.8),
    colored(new THREE.BoxGeometry(0.4, 0.45, 0.5).translate(0, 0, 0.95), '#5a4c48', 1),
    colored(new THREE.BoxGeometry(0.5, 0.5, 0.9), '#5a4c48', 0.2),
  ];
}

/** A pair of solar wings along x: dark blue cells in a brass frame. */
function wings(from: number, half: readonly number[], out: THREE.BufferGeometry[]): void {
  const [len, , deep] = half;
  for (const s of [-1, 1]) {
    const n = Math.round((len - from) / 5.5);
    const w = (len - from) / n;
    for (let i = 0; i < n; i++) {
      const x = s * (from + (i + 0.5) * w);
      const hex = i % 2 ? '#2f4c96' : '#3a5cb0';
      for (const z of [-0.5, 0.5])
        out.push(
          colored(new THREE.BoxGeometry(w * 0.9, 0.16, deep * 0.92).translate(x, 0, z * deep), hex),
        );
    }
    out.push(strut(s * from * 0.5, 0, 0, s * len, 0, 0, 0.4, '#d8b070'));
    for (const z of [-deep, deep]) out.push(strut(s * from, 0, z, s * len, 0, z, 0.25, '#d8b070'));
  }
}

/** A glass greenhouse: a globe with a garden on a floor across its middle, wings either side. */
export function podShape(seed: number): Shape {
  const R = CRAFT.pod.r;
  const rand = mulberry32(seed + 88);
  const solid: THREE.BufferGeometry[] = [
    colored(new THREE.CylinderGeometry(R * 0.97, R * 0.9, 1, 28), '#7fb765', -2.4),
    colored(new THREE.CylinderGeometry(R * 0.93, R * 0.35, 6.5, 24), '#b98a5e', -6.2),
    colored(new THREE.CylinderGeometry(3.4, 2, 5, 12), '#ece4d6', -11.5),
  ];
  const glow: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 17; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * R * 0.74;
    const at = new THREE.Vector3(Math.sin(a) * r, -1.9, Math.cos(a) * r);
    const s = (0.7 + 0.8 * rand()) * (1 - 0.5 * (r / R));
    for (const g of tree(rand)) solid.push(stand(g, at, UP, a, s));
    if (i % 3 === 0) {
      const l = colored(new THREE.IcosahedronGeometry(0.35, 0), '#ffdca0', 3.4 + 2 * rand());
      glow.push(l.translate(at.z * 0.7, 0, at.x * 0.7));
    }
  }
  // The cage: brass hoops over the glass.
  for (let k = 0; k < 4; k++)
    solid.push(
      colored(new THREE.TorusGeometry(R, 0.2, 4, 36), '#c9a468').rotateY((k * Math.PI) / 4),
    );
  solid.push(
    colored(new THREE.TorusGeometry(R + 0.1, 0.55, 5, 40), '#ece4d6')
      .rotateX(Math.PI / 2)
      .translate(0, -2, 0),
  );
  glow.push(colored(new THREE.IcosahedronGeometry(0.7, 0), '#ff9a7a', R + 1));
  wings(R + 1.5, CRAFT.pod.wing, solid);
  const glass = new THREE.IcosahedronGeometry(R - 0.1, 8);
  glass.deleteAttribute('uv');
  const p = glass.getAttribute('position');
  const nor = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    nor.set([v.x, v.y, v.z], i * 3);
  }
  glass.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return { solid: mergeGeometries(solid)!, glow: mergeGeometries(glow)!, glass };
}

/** An old satellite: a body in gold foil, a dish, an antenna with its red light, two wings. */
export function satShape(): Shape {
  const solid = [
    colored(new THREE.BoxGeometry(4.4, 4.6, 6), '#e0a94e'),
    colored(new THREE.BoxGeometry(4.7, 1, 6.2), '#ece4d6', 1),
    colored(
      new THREE.CylinderGeometry(2.7, 0.5, 1.2, 14, 1, true)
        .rotateX(-Math.PI / 2)
        .translate(0, 0, 4.2),
      '#f2ede2',
    ),
    colored(
      new THREE.CylinderGeometry(0.45, 2.65, 1.1, 14).rotateX(Math.PI / 2).translate(0, 0, 4.15),
      '#c8c2ba',
    ),
    strut(0, 0, 4, 0, 0, 6, 0.2, '#c9a468'),
    strut(0, 2.3, -1.5, 0, 6.4, -1.5, 0.16, '#d8d2c6'),
  ];
  wings(3, CRAFT.sat.wing, solid);
  const glow = [
    colored(new THREE.IcosahedronGeometry(0.4, 0).translate(0, 0, -1.5), '#ff6a5a', 6.6),
  ];
  return { solid: mergeGeometries(solid)!, glow: mergeGeometries(glow)! };
}

/** The far probe: a great white dish, long booms, and a golden record shining on its side. */
export function probeShape(): Shape {
  const solid = [
    colored(new THREE.CylinderGeometry(1.7, 1.7, 1.5, 10), '#5a5662'),
    colored(new THREE.CylinderGeometry(4.6, 0.8, 1.7, 24, 1, true), '#f4f0e8', 2.4),
    colored(new THREE.CylinderGeometry(4.5, 0.75, 1.6, 24), '#dcd8d0', 2.3),
    strut(0, 2, 0, 0, 5.4, 0, 0.18, '#d8d2c6'),
    strut(1.5, 0, 0, 13, -1.5, 0, 0.24, '#d8b070'),
    strut(-1.5, 0, 0, -8, -1, 1, 0.24, '#d8b070'),
    colored(new THREE.CylinderGeometry(0.6, 0.6, 3.2, 8).translate(-9, 0, 1.1), '#6c6874', -1),
    colored(new THREE.BoxGeometry(1.2, 1.2, 1.2).translate(13, 0, 0), '#ece4d6', -1.5),
    strut(0, -0.6, 1.4, 3.4, -5.5, 6, 0.12, '#d8d2c6'),
    strut(0, -0.6, 1.4, -3.4, -5.5, 6, 0.12, '#d8d2c6'),
  ];
  const glow = [
    colored(
      new THREE.CylinderGeometry(1.15, 1.15, 0.12, 24).rotateX(Math.PI / 2).translate(0, 0, 1.85),
      '#ffc040',
    ),
  ];
  return { solid: mergeGeometries(solid)!, glow: mergeGeometries(glow)! };
}

/** A lump of ice of radius ~1; `fine` for the near ones. */
export function iceShape(seed: number, fine: boolean): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, fine ? 1 : 0);
  const n = createNoise2D(seed + 61);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 1 + 0.3 * n(v.x * 1.3 + v.z, v.y * 1.3 - v.z * 0.6);
    pos.setXYZ(i, v.x * k * 1.12, v.y * k * 0.84, v.z * k);
  }
  const a = new THREE.Color('#f4fcff');
  const b = new THREE.Color('#86c8ea');
  return painted(g, (x, y, z, out) => out.copy(a).lerp(b, clamp(0.5 + n(x * 2 + z, y * 2), 0, 1)));
}
