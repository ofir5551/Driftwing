import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../noise';
import { colored, painted } from '../Trees';

/**
 * Salt Mirror's shapes, in metres, standing on y = 0 and facing +z: the giant cacti of the
 * islands (three details), boulders and straw tussocks, salt heaps, flamingos (standing,
 * feeding, flying), the flags before the lodge, jeeps, the salt-brick lodge and the old train
 * (locomotive, wagons, rails). Low poly, vertex coloured, flat shaded.
 */

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
};

const CACTUS = new THREE.Color('#6d8a58');
const CACTUS_RIB = new THREE.Color('#516d45');
const CACTUS_TOP = new THREE.Color('#a8a86a');

/** A ribbed column: the faces alternate rib and groove, the top yellowing with spines. */
function column(r: number, h: number, seg: number, cap: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(
    painted(
      new THREE.CylinderGeometry(r * 0.94, r, h, seg, 1, true),
      (x, y, z, o) => {
        const a = Math.atan2(x, z) * seg;
        o.copy(CACTUS).lerp(CACTUS_RIB, 0.5 + 0.5 * Math.cos(a));
        o.lerp(CACTUS_TOP, Math.max(0, (y / h + 0.5 - 0.85) * 3));
      },
      h / 2,
    ),
  );
  if (cap)
    parts.push(
      colored(new THREE.ConeGeometry(r * 0.94, r * 0.9, seg, 1, true), '#a6a768', h + r * 0.45),
    );
  return merge(parts);
}

/**
 * A giant columnar cactus (~6 m at scale 1): a ribbed trunk with arms that leave it low,
 * run out a little and turn up. `arms` of them round it; `seg` sides (7 near, 5 mid, 4 far,
 * the far one capless).
 */
export function cactusGeometry(arms: number, seg: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const cap = seg > 4;
  const parts: THREE.BufferGeometry[] = [column(0.34, 6, seg, cap)];
  for (let k = 0; k < arms; k++) {
    const a = (k / arms) * Math.PI * 2 + rand() * 0.8;
    const h0 = 1.6 + rand() * 1.8;
    const out = 0.55 + rand() * 0.35;
    const up = 1.4 + rand() * 1.8;
    const r = 0.24;
    const elbow = colored(
      new THREE.CylinderGeometry(r, r, out, Math.max(4, seg - 1), 1, true),
      '#5f7c50',
    )
      .rotateZ(Math.PI / 2)
      .translate(out / 2 + 0.2, h0, 0);
    const rise = column(r, up, Math.max(4, seg - 1), cap).translate(out + 0.2, h0 - 0.1, 0);
    parts.push(elbow.rotateY(a), rise.rotateY(a));
  }
  return merge(parts);
}

/** A rounded boulder of fossil coral (~1 m), its top paler. */
export function boulderGeometry(detail: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const g = new THREE.IcosahedronGeometry(1, detail);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const k = 0.8 + rand() * 0.35;
    pos.setXYZ(i, pos.getX(i) * k * 1.2, pos.getY(i) * k * 0.7, pos.getZ(i) * k);
  }
  const dark = new THREE.Color('#8f7060');
  const pale = new THREE.Color('#c6b099');
  return painted(g, (_x, y, _z, o) => o.copy(dark).lerp(pale, 0.5 + y * 0.6), 0.45);
}

/** A tussock of straw-yellow puna grass (~0.8 m). */
export function tussockGeometry(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(0.6, 0.9, 6, 1, true);
  const base = new THREE.Color('#9c8a48');
  const tip = new THREE.Color('#d9c67a');
  return painted(g, (_x, y, _z, o) => o.copy(base).lerp(tip, y + 0.5), 0.45);
}

/** A heap of raked salt (~1.2 m tall), greyer at its wet foot. */
export function moundGeometry(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(1.15, 1.25, 9, 2, true);
  const pos = g.getAttribute('position');
  const rand = mulberry32(5);
  // Lumpy, not a perfect cone; the apex stays put.
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > 0.6) continue;
    const k = 0.9 + rand() * 0.2;
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  const foot = new THREE.Color('#cfccc6');
  const white = new THREE.Color('#fbfaf6');
  return painted(g, (_x, y, _z, o) => o.copy(foot).lerp(white, Math.min(1, y + 0.75)), 0.62);
}

const PINK = new THREE.Color('#f29a90');
const PINK_DEEP = new THREE.Color('#e46f73');
const BLACK = '#262224';
const LEG = '#e88a86';

/** A flamingo's body: a pink teardrop, the wing coverts deeper pink, black flight feathers. */
function flamingoBody(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.3, 6, 4);
  g.scale(0.62, 0.6, 1.2);
  return painted(g, (_x, y, z, o) => {
    o.copy(PINK).lerp(PINK_DEEP, Math.max(0, y * 2.5));
    if (z < -0.22 && y < 0.08) o.set(BLACK);
  });
}

/** A standing flamingo (~1.3 m), facing +z; `feeding`: its head down in the water. */
export function flamingoGeometry(feeding: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(flamingoBody().translate(0, 1.0, 0));
  // Legs: one straight, one knee bent as they rest on one.
  parts.push(colored(new THREE.BoxGeometry(0.04, 0.86, 0.04), LEG, 0.43).translate(0.04, 0, 0));
  if (!feeding)
    parts.push(
      colored(new THREE.BoxGeometry(0.04, 0.4, 0.04), LEG, 0.2).translate(-0.05, 0.6, 0.06),
    );
  else
    parts.push(
      colored(new THREE.BoxGeometry(0.04, 0.86, 0.04), LEG, 0.43).translate(-0.06, 0, -0.05),
    );
  // The neck in two pieces (an S when standing, a long curve down when feeding).
  const neck = (len: number, tilt: number, x: number, y: number, z: number) =>
    colored(new THREE.CylinderGeometry(0.035, 0.045, len, 4, 1, true), '#f3a69c')
      .translate(0, len / 2, 0)
      .rotateX(tilt)
      .translate(x, y, z);
  if (!feeding) {
    parts.push(neck(0.42, 0.5, 0, 1.08, 0.24), neck(0.36, -0.35, 0, 1.43, 0.43));
    parts.push(
      colored(new THREE.SphereGeometry(0.075, 5, 3), '#f6b2a8', 1.8).translate(0, 0, 0.32),
    );
    parts.push(
      colored(new THREE.ConeGeometry(0.035, 0.16, 4), BLACK, 0)
        .rotateX(2.3)
        .translate(0, 1.76, 0.42),
    );
  } else {
    parts.push(neck(0.5, 2.0, 0, 1.08, 0.3), neck(0.55, 2.6, 0, 0.66, 0.74));
    parts.push(
      colored(new THREE.SphereGeometry(0.075, 5, 3), '#f6b2a8', 0.2).translate(0, 0, 0.98),
    );
    parts.push(
      colored(new THREE.ConeGeometry(0.035, 0.16, 4), BLACK, 0.08)
        .rotateX(Math.PI)
        .translate(0, 0, 1.02),
    );
  }
  return merge(parts);
}

/**
 * A flamingo in flight (~1.5 m long, 1.6 m across), facing +z: neck straight out ahead, legs
 * trailing, wings pink with black flight feathers. `aWing` is how far out along a wing a vertex
 * lies (0 body .. 1 tip): the shader flaps them.
 */
export function flyingFlamingoGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(flamingoBody());
  parts.push(
    colored(new THREE.CylinderGeometry(0.03, 0.04, 0.75, 4, 1, true), '#f3a69c')
      .rotateX(Math.PI / 2)
      .translate(0, 0.04, 0.68),
  );
  parts.push(
    colored(new THREE.ConeGeometry(0.05, 0.2, 4), BLACK)
      .rotateX(Math.PI / 2)
      .translate(0, 0.02, 1.12),
  );
  parts.push(
    colored(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 3, 1, true), LEG)
      .rotateX(Math.PI / 2)
      .translate(0, -0.02, -0.75),
  );
  // Wings: a broad inner panel and a black-tipped outer one each side, both windings.
  const wing: number[] = [];
  for (const sd of [-1, 1]) {
    const quad = (x0: number, x1: number, f0: number, f1: number, b0: number, b1: number) => {
      wing.push(sd * x0, 0, f0, sd * x1, 0, f1, sd * x1, 0, b1);
      wing.push(sd * x0, 0, f0, sd * x1, 0, b1, sd * x0, 0, b0);
    };
    quad(0.12, 0.45, 0.22, 0.18, -0.2, -0.22);
    quad(0.45, 0.82, 0.18, 0.1, -0.22, -0.12);
  }
  const both = [...wing];
  for (let k = 0; k < wing.length; k += 9)
    both.push(...wing.slice(k, k + 3), ...wing.slice(k + 6, k + 9), ...wing.slice(k + 3, k + 6));
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(both, 3));
  parts.push(
    painted(wg, (x, _y, z, o) => {
      o.copy(PINK).lerp(PINK_DEEP, 0.4);
      if (Math.abs(x) > 0.5 || (Math.abs(x) > 0.3 && z < -0.1)) o.set(BLACK);
    }),
  );
  const g = merge(parts);
  const pos = g.getAttribute('position');
  const w = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) w[i] = Math.max(0, Math.abs(pos.getX(i)) - 0.1) / 0.72;
  g.setAttribute('aWing', new THREE.BufferAttribute(w, 1));
  return g;
}

/** A flagpole (~6.5 m) with its finial. */
export function poleGeometry(): THREE.BufferGeometry {
  return merge([
    colored(new THREE.CylinderGeometry(0.05, 0.07, 6.5, 5, 1, true), '#cfd0d2', 3.25),
    colored(new THREE.SphereGeometry(0.1, 5, 3), '#d8c07a', 6.55),
  ]);
}

/**
 * A flag (1.5 x 1 m) on the pole's right at its top, white (each instance takes its colours):
 * `aFlutter` is how far out from the pole a vertex lies, which the shader waves.
 */
export function flagGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1.5, 1, 6, 2).translate(0.78, 5.9, 0);
  const both = mergeGeometries([g, g.clone().rotateY(Math.PI).translate(1.56, 0, 0)], false)!;
  const flag = painted(both, (_x, y, _z, o) => o.setScalar(y > 5.9 ? 1 : 0.88));
  const pos = flag.getAttribute('position');
  const f = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) f[i] = Math.max(0, pos.getX(i) - 0.03) / 1.5;
  flag.setAttribute('aFlutter', new THREE.BufferAttribute(f, 1));
  return flag;
}

/** A white expedition jeep (~4.6 m) with a roof rack, facing +z. */
export function jeepGeometry(): THREE.BufferGeometry {
  const parts = [
    colored(new THREE.BoxGeometry(1.8, 0.9, 4.6), '#eeeeea', 0.9),
    colored(new THREE.BoxGeometry(1.7, 0.75, 2.7), '#e6e6e2', 1.72).translate(0, 0, -0.5),
    // Windows: a dark band round the cabin.
    colored(new THREE.BoxGeometry(1.74, 0.4, 2.6), '#2f3a44', 1.78).translate(0, 0, -0.45),
    colored(new THREE.BoxGeometry(1.5, 0.12, 2.3), '#3b3b3b', 2.16).translate(0, 0, -0.55),
    colored(new THREE.BoxGeometry(1.3, 0.35, 1.6), '#c47a3a', 2.38).translate(0, 0, -0.6),
  ];
  for (const x of [-0.82, 0.82])
    for (const z of [-1.45, 1.4])
      parts.push(
        colored(new THREE.BoxGeometry(0.3, 0.75, 0.75), '#242424', 0.37).translate(x, 0, z),
      );
  return merge(parts);
}

const BRICK = new THREE.Color('#f1ece2');
const BRICK_DARK = new THREE.Color('#d9d0c0');

/** Salt blocks: courses of slightly different whites, every course 0.4 m. */
function bricks(g: THREE.BufferGeometry, y = 0): THREE.BufferGeometry {
  return painted(
    g,
    (x, yy, z, o) => {
      const course = Math.floor((yy + y) / 0.4);
      const t = (Math.sin(course * 12.9898 + (x + z) * 0.7) * 43758.5453) % 1;
      o.copy(BRICK).lerp(BRICK_DARK, Math.abs(t) * 0.6);
    },
    y,
  );
}

/**
 * The salt lodge (26 x 12 m, LODGE_TOP high): a long low hall of salt blocks with two domes,
 * a porch on its front (+z) and a low wall round a terrace, all of salt; dark windows (they
 * glow after dark: `lodgeWindows`).
 */
export function lodgeGeometry(): THREE.BufferGeometry {
  const parts = [
    bricks(new THREE.BoxGeometry(26, 3.6, 12), 1.8),
    colored(new THREE.BoxGeometry(26.6, 0.3, 12.6), '#e3dccd', 3.75),
    bricks(new THREE.SphereGeometry(2.6, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 3.9).translate(
      -6.5,
      0,
      0,
    ),
    bricks(new THREE.SphereGeometry(2.1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 3.9).translate(
      6.5,
      0,
      0,
    ),
    bricks(new THREE.BoxGeometry(6, 2.8, 2.4), 1.4).translate(0, 0, 7.2),
    colored(new THREE.BoxGeometry(6.6, 0.25, 3), '#ded6c6', 2.92).translate(0, 0, 7.3),
  ];
  // The terrace wall: three low runs before the porch.
  parts.push(
    bricks(new THREE.BoxGeometry(30, 0.8, 0.5), 0.4).translate(0, 0, 11),
    bricks(new THREE.BoxGeometry(0.5, 0.8, 5), 0.4).translate(-15, 0, 8.5),
    bricks(new THREE.BoxGeometry(0.5, 0.8, 5), 0.4).translate(15, 0, 8.5),
  );
  for (const [x, z] of LODGE_WINDOWS)
    parts.push(colored(new THREE.BoxGeometry(1.1, 1.3, 0.1), '#4a4640', 2).translate(x, 0, z));
  return merge(parts);
}

/** Window centres on the lodge (x, z), front and back, at 2 m up. */
export const LODGE_WINDOWS: readonly (readonly [number, number])[] = [
  ...[-10.5, -7.5, -4.5, 4.5, 7.5, 10.5].map((x) => [x, 6.03] as const),
  ...[-10.5, -6, -1.5, 3, 7.5].map((x) => [x, -6.03] as const),
];

/** A glowing pane (a window lit from inside, or a lamp's globe). */
export function paneGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1.0, 1.2, 0.14);
}

/** A lamp post (~3 m) whose globe glows after dark (the globe is a `paneGeometry` on top). */
export function lampGeometry(): THREE.BufferGeometry {
  return colored(new THREE.CylinderGeometry(0.06, 0.08, 3, 4, 1, true), '#5b5650', 1.5);
}

const RUST = new THREE.Color('#7c4a34');
const RUST_DARK = new THREE.Color('#4d3024');
const RUST_PALE = new THREE.Color('#a8714d');

/** Rust streaked dark and pale. */
function rusty(g: THREE.BufferGeometry, y = 0, seed = 1): THREE.BufferGeometry {
  return painted(
    g,
    (x, yy, z, o) => {
      const t = Math.sin(x * 3.1 + seed) * Math.sin(z * 2.3 + yy * 4.1 + seed * 2);
      o.copy(RUST).lerp(t > 0 ? RUST_PALE : RUST_DARK, Math.abs(t) * 0.7);
    },
    y,
  );
}

/** The old steam locomotive (~9 m, TRAIN_TOP high), long abandoned, facing +z. */
export function locoGeometry(): THREE.BufferGeometry {
  const parts = [
    rusty(new THREE.CylinderGeometry(0.95, 0.95, 5.6, 9, 1, false), 0, 3)
      .rotateX(Math.PI / 2)
      .translate(0, 2.1, 1.2),
    rusty(new THREE.BoxGeometry(2.4, 2.6, 2.6), 2.3, 5).translate(0, 0, -2.6),
    rusty(new THREE.BoxGeometry(2.7, 0.2, 3), 3.7, 6).translate(0, 0, -2.6),
    rusty(new THREE.CylinderGeometry(0.28, 0.36, 1.3, 6, 1, true), 3.4, 7).translate(0, 0, 3.3),
    rusty(new THREE.CylinderGeometry(0.4, 0.4, 0.5, 6), 3.15, 8).translate(0, 0, 1.4),
    rusty(new THREE.BoxGeometry(2.6, 0.5, 9), 0.95, 9),
    // The cowcatcher.
    rusty(new THREE.ConeGeometry(0.9, 0.9, 4, 1), 0.6, 10)
      .rotateX(Math.PI / 2)
      .rotateZ(Math.PI / 4)
      .translate(0, 0, 4.9),
  ];
  for (const z of [-3, -1, 1, 3])
    for (const x of [-1.15, 1.15])
      parts.push(
        rusty(new THREE.CylinderGeometry(0.62, 0.62, 0.18, 8), 0, 11)
          .rotateZ(Math.PI / 2)
          .translate(x, 0.62, z),
      );
  return merge(parts);
}

/** An open wagon (~8 m) of rusted iron, facing +z. */
export function wagonGeometry(): THREE.BufferGeometry {
  const parts = [
    rusty(new THREE.BoxGeometry(2.4, 0.3, 8), 1.0, 2),
    rusty(new THREE.BoxGeometry(0.16, 1.3, 8), 1.8, 3).translate(1.12, 0, 0),
    rusty(new THREE.BoxGeometry(0.16, 1.3, 8), 1.8, 4).translate(-1.12, 0, 0),
    rusty(new THREE.BoxGeometry(2.4, 1.3, 0.16), 1.8, 5).translate(0, 0, 3.92),
    rusty(new THREE.BoxGeometry(2.4, 1.3, 0.16), 1.8, 6).translate(0, 0, -3.92),
  ];
  for (const z of [-2.8, 2.8])
    for (const x of [-1.1, 1.1])
      parts.push(
        rusty(new THREE.CylinderGeometry(0.45, 0.45, 0.16, 8), 0, 7)
          .rotateZ(Math.PI / 2)
          .translate(x, 0.45, z),
      );
  return merge(parts);
}

/** 12 m of rail: two rails on sleepers, half sunk in the crust. */
export function railGeometry(): THREE.BufferGeometry {
  const parts = [
    colored(new THREE.BoxGeometry(0.08, 0.12, 12), '#6a4535', 0.12).translate(0.72, 0, 0),
    colored(new THREE.BoxGeometry(0.08, 0.12, 12), '#6a4535', 0.12).translate(-0.72, 0, 0),
  ];
  for (let z = -5.4; z <= 5.5; z += 1.2)
    parts.push(colored(new THREE.BoxGeometry(2.2, 0.08, 0.26), '#8b7764', 0.03).translate(0, 0, z));
  return merge(parts);
}
