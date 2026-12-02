import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../noise';
import { colored, jitter, painted, topLit } from '../Trees';

/**
 * The Dune Sea's shapes, in metres, standing on y = 0 and facing +z: acacias (three details),
 * dry grass and dark rocks, camels (carrying loads, or ridden by a herder in indigo; their legs
 * marked for the walk in the vertex shader), the oases' mud-brick houses, the home oasis'
 * tower, tents, a well, the buried cities' columns, gate and walls, and the small glowing
 * shapes (windows, fires, lanterns). Low poly, vertex coloured, flat shaded.
 */

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
};

// --- Acacia -----------------------------------------------------------------------------------

/**
 * An umbrella acacia (~5 m): a forked trunk under a wide flat crown, a pad or two of foliage
 * (`detail` 0 far: one pad on a stick; 1 mid; 2 near: three pads and the fork).
 */
export function acaciaGeometry(detail: number): THREE.BufferGeometry {
  const rand = mulberry32(31 + detail);
  const bark = '#6d5641';
  const parts: THREE.BufferGeometry[] = [];
  if (detail === 0) {
    parts.push(colored(new THREE.CylinderGeometry(0.14, 0.24, 3.8, 3, 1, true), bark, 1.9));
    parts.push(colored(new THREE.CylinderGeometry(2.8, 2.2, 0.7, 6), '#7f8b4f', 4.1));
    return topLit(merge(parts), 0.66, 1.12);
  }
  const seg = detail === 2 ? 5 : 4;
  parts.push(
    colored(new THREE.CylinderGeometry(0.13, 0.22, 2.2, seg, 1, true).translate(0, 1.1, 0), bark),
  );
  // The fork: two limbs leaning out to carry the crown wide.
  for (const [a, lean] of [
    [0.3, 0.55],
    [3.4, 0.5],
  ] as const) {
    const limb = new THREE.CylinderGeometry(0.08, 0.13, 2.2, seg, 1, true)
      .translate(0, 1.1, 0)
      .rotateZ(lean)
      .rotateY(a)
      .translate(0, 2.0, 0);
    parts.push(colored(limb, bark));
  }
  const pads = detail === 2 ? 3 : 2;
  for (let k = 0; k < pads; k++) {
    const a = (k / pads) * Math.PI * 2 + rand();
    const r = 1.5 + rand() * 0.6;
    const pad = new THREE.CylinderGeometry(r, r * 0.75, 0.55, detail === 2 ? 7 : 6).translate(
      Math.sin(a) * 1.1,
      3.9 + rand() * 0.4,
      Math.cos(a) * 1.1,
    );
    parts.push(colored(jitter(pad, 0.25, 40 + k), k % 2 ? '#7c8a4c' : '#8a9858'));
  }
  return topLit(merge(parts), 0.62, 1.15);
}

/** A tuft of dry desert grass (~1 m). */
export function tussockGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const blade = new THREE.ConeGeometry(0.16, 0.9, 3, 1, true)
      .translate(0, 0.45, 0)
      .rotateX(0.35)
      .rotateY(a);
    parts.push(colored(blade, k % 2 ? '#c8ad6e' : '#b39859'));
  }
  return merge(parts);
}

/** A weathered dark rock (~1 m), wind-polished on top. */
export function rockGeometry(seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const g = new THREE.IcosahedronGeometry(1, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const k = 0.75 + rand() * 0.4;
    pos.setXYZ(i, pos.getX(i) * k * 1.3, pos.getY(i) * k * 0.6, pos.getZ(i) * k);
  }
  const dark = new THREE.Color('#5e4a3e');
  const pale = new THREE.Color('#8a6d58');
  return painted(g, (_x, y, _z, o) => o.copy(dark).lerp(pale, Math.max(0, y * 1.4)), 0.2);
}

// --- Camels -----------------------------------------------------------------------------------

const CAMEL = new THREE.Color('#c39a6b');
const CAMEL_DARK = new THREE.Color('#a57d53');

/** Marks a part's vertices for the walk: which pair of legs (0 or 1) and how far down it swings. */
function legs(g: THREE.BufferGeometry, pair: number, hip: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const a = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    a[i * 2] = pair;
    a[i * 2 + 1] = Math.max(0, (hip - pos.getY(i)) / hip);
  }
  g.setAttribute('aLeg', new THREE.BufferAttribute(a, 2));
  return g;
}

/** Still parts (the body): no swing. */
const still = (g: THREE.BufferGeometry): THREE.BufferGeometry => legs(g, 0, 1e6);

/**
 * A dromedary (~2.3 m at the hump, ~3 m long), walking in a pace: the two legs of a side move
 * together (`aLeg`: x the side, y the swing's weight, 0 at the hip). `rider`: a herder in
 * indigo with a pale turban sits in front of the hump; else a load of striped bags and bundles.
 */
export function camelGeometry(rider: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.IcosahedronGeometry(1, 1).scale(0.48, 0.46, 1.1).translate(0, 1.62, 0);
  parts.push(
    still(painted(body, (_x, y, _z, o) => o.copy(CAMEL).lerp(CAMEL_DARK, y < -0.2 ? 0.5 : 0))),
  );
  parts.push(
    still(
      colored(
        new THREE.IcosahedronGeometry(1, 0).scale(0.38, 0.42, 0.55),
        '#c9a171',
        2.05,
      ).translate(0, 0, -0.1),
    ),
  );
  const neck = new THREE.CylinderGeometry(0.16, 0.24, 1.15, 5)
    .rotateX(-0.75)
    .translate(0, 1.98, 1.25);
  parts.push(still(colored(neck, '#c39a6b')));
  const head = new THREE.BoxGeometry(0.28, 0.3, 0.62).translate(0, 2.4, 1.78);
  parts.push(still(colored(head, '#bd9364')));
  parts.push(
    still(colored(new THREE.BoxGeometry(0.06, 0.12, 0.08).translate(0.1, 2.58, 1.58), '#9c7650')),
  );
  parts.push(
    still(colored(new THREE.BoxGeometry(0.06, 0.12, 0.08).translate(-0.1, 2.58, 1.58), '#9c7650')),
  );
  const hip = 1.4;
  for (const [x, z] of [
    [0.27, 0.72],
    [-0.27, 0.72],
    [0.25, -0.78],
    [-0.25, -0.78],
  ] as const) {
    const leg = new THREE.CylinderGeometry(0.09, 0.07, hip, 4, 2).translate(x, hip / 2, z);
    parts.push(legs(colored(leg, '#b08a5f'), x > 0 ? 0 : 1, hip));
  }
  if (rider) {
    // A saddle in front of the hump, the herder's robe falling over it, a pale turban.
    parts.push(
      still(colored(new THREE.BoxGeometry(0.75, 0.18, 0.7).translate(0, 2.12, 0.42), '#8f3a28')),
    );
    parts.push(
      still(colored(new THREE.ConeGeometry(0.42, 1.05, 6).translate(0, 2.62, 0.42), '#2f3f7a')),
    );
    parts.push(
      still(colored(new THREE.IcosahedronGeometry(0.17, 0).translate(0, 3.25, 0.45), '#7a5a44')),
    );
    parts.push(
      still(
        colored(new THREE.CylinderGeometry(0.2, 0.19, 0.2, 6).translate(0, 3.37, 0.45), '#e4dccb'),
      ),
    );
  } else {
    // Saddlebags slung low either side of the hump (striped wool) and a rolled bundle lying
    // along its back: they ride on the camel, not over it.
    for (const s of [-1, 1]) {
      const bag = new THREE.IcosahedronGeometry(1, 0)
        .scale(0.2, 0.32, 0.4)
        .translate(s * 0.5, 1.5, -0.1);
      parts.push(still(painted(bag, (_x, y, _z, o) => o.set(y > 0.05 ? '#9c3c2a' : '#caa56c'))));
    }
    parts.push(
      still(
        colored(
          new THREE.CylinderGeometry(0.2, 0.2, 0.8, 6)
            .rotateX(Math.PI / 2)
            .translate(0, 2.3, -0.55),
          '#ddd0b4',
        ),
      ),
    );
  }
  return merge(parts);
}

// --- Oasis buildings --------------------------------------------------------------------------

const MUD = new THREE.Color('#b8875a');
const MUD_PALE = new THREE.Color('#cfa173');
const MUD_DARK = new THREE.Color('#9a6f49');

/** Mud brick: paler toward the top, the wall's foot darkened by the sand thrown up against it. */
const mud = (g: THREE.BufferGeometry, h: number, y = 0): THREE.BufferGeometry =>
  painted(
    g,
    (_x, vy, _z, o) => {
      const t = (vy + h / 2) / h;
      o.copy(MUD_DARK)
        .lerp(MUD, Math.min(1, t * 4))
        .lerp(MUD_PALE, Math.max(0, t - 0.6));
    },
    y,
  );

/**
 * A flat-roofed mud-brick house (~6 x 5.5 x 6 m): a low parapet round the roof with its corners
 * raised into little horns, a dark doorway, a palm-trunk spout and beam ends poking out.
 */
export function houseGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [mud(new THREE.BoxGeometry(6, 4.6, 6), 4.6, 2.3)];
  const top = 4.6;
  for (const [x, z, w, d] of [
    [0, 2.85, 6, 0.3],
    [0, -2.85, 6, 0.3],
    [2.85, 0, 0.3, 6],
    [-2.85, 0, 0.3, 6],
  ] as const)
    parts.push(colored(new THREE.BoxGeometry(w, 0.55, d).translate(x, top + 0.27, z), '#c2915f'));
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      parts.push(
        colored(
          new THREE.ConeGeometry(0.28, 0.9, 4).translate(sx * 2.85, top + 0.9, sz * 2.85),
          '#c99866',
        ),
      );
  parts.push(colored(new THREE.BoxGeometry(1.2, 2.2, 0.1).translate(0.8, 1.1, 3.02), '#4a3527'));
  for (let k = -2; k <= 2; k++)
    parts.push(
      colored(new THREE.BoxGeometry(0.16, 0.16, 0.5).translate(k * 1.2, 3.9, 3.1), '#6e5038'),
    );
  parts.push(colored(new THREE.BoxGeometry(0.2, 0.2, 0.9).translate(-1.8, 4.3, 3.3), '#7a5b3f'));
  return merge(parts);
}

/**
 * The home oasis' tower (~19 m): a tapering mud-brick tower (a ksar's granary keep), its walls
 * studded with the ends of palm beams, small dark windows up its face, a crenellated top with
 * horns at the corners.
 */
export function towerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const h = 17;
  const body = new THREE.CylinderGeometry(2.4, 3.6, h, 4, 4)
    .rotateY(Math.PI / 4)
    .translate(0, h / 2, 0);
  parts.push(mud(body, h));
  // Beam ends in rows up the faces.
  for (let row = 0; row < 5; row++) {
    const y = 3 + row * 3;
    const w = 3.6 - (y / h) * 1.2;
    for (let k = -1; k <= 1; k++)
      for (const [nx, nz] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ] as const) {
        const g = new THREE.BoxGeometry(0.18, 0.18, 0.18);
        g.translate(nx * w * 0.72 + nz * k * 0.9, y, nz * w * 0.72 + nx * k * 0.9);
        parts.push(colored(g, '#6e5038'));
      }
  }
  // Crenellations and horns.
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    for (let m = -1; m <= 1; m += 2) {
      const g = new THREE.BoxGeometry(0.7, 1.1, 0.4);
      g.translate(m * 0.9, h + 0.55, 2.2).rotateY(a);
      parts.push(colored(g, '#c99866'));
    }
    const horn = new THREE.ConeGeometry(0.35, 1.8, 4).translate(1.65, h + 0.9, 1.65).rotateY(a);
    parts.push(colored(horn, '#cf9e6b'));
  }
  parts.push(colored(new THREE.BoxGeometry(1.2, 2.4, 0.2).translate(0, 1.2, 3.45), '#4a3527'));
  return merge(parts);
}

/** A herders' tent (~6 m): leather stretched over a low frame, its front open, posts and ropes. */
export function tentGeometry(): THREE.BufferGeometry {
  const roof = new THREE.CylinderGeometry(1.4, 1.4, 6, 7, 1, false, -Math.PI / 2, Math.PI)
    .rotateZ(Math.PI / 2)
    .scale(1, 1.05, 1.5)
    .translate(0, 0.6, 0);
  const parts: THREE.BufferGeometry[] = [
    painted(roof, (x, _y, _z, o) => o.set(Math.round(x) % 2 ? '#7c4a33' : '#6a3d2a')),
  ];
  for (const x of [-2.8, 0, 2.8])
    parts.push(
      colored(new THREE.CylinderGeometry(0.06, 0.06, 2.1, 3).translate(x, 1.05, 2.15), '#6e5038'),
    );
  parts.push(colored(new THREE.BoxGeometry(5.6, 0.08, 2.2).translate(0, 0.05, 0.4), '#a3432f'));
  return merge(parts);
}

/** A well: a ring of mud brick with two posts and a beam over it. */
export function wellGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    mud(new THREE.CylinderGeometry(1.2, 1.3, 0.9, 8, 1, true), 0.9, 0.45),
    colored(new THREE.CylinderGeometry(1.0, 1.0, 0.05, 8).translate(0, 0.6, 0), '#3e5a5a'),
  ];
  for (const x of [-1.2, 1.2])
    parts.push(
      colored(new THREE.CylinderGeometry(0.09, 0.11, 2.6, 4).translate(x, 1.3, 0), '#6e5038'),
    );
  parts.push(colored(new THREE.BoxGeometry(2.8, 0.14, 0.14).translate(0, 2.55, 0), '#6e5038'));
  return merge(parts);
}

/** A little garden wall of palm fronds round a plot (a low fence, 8 m long). */
export function fenceGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 9; k++) {
    const g = new THREE.BoxGeometry(0.75, 1.1 + (k % 3) * 0.12, 0.12).translate(
      -3.6 + k * 0.9,
      0.55,
      0,
    );
    parts.push(colored(g, k % 2 ? '#8e7a4e' : '#a08a58'));
  }
  return merge(parts);
}

// --- The buried city --------------------------------------------------------------------------

const STONE = new THREE.Color('#d8bd92');
const STONE_DARK = new THREE.Color('#b89a72');

/** Pale limestone, its drums banded and weathered darker near the sand. */
function stone(g: THREE.BufferGeometry, y = 0): THREE.BufferGeometry {
  return painted(
    g,
    (_x, vy, _z, o) => {
      o.copy(STONE).lerp(
        STONE_DARK,
        (Math.round(vy * 0.9) % 2 ? 0.25 : 0) + 0.25 * Math.max(0, 1 - vy),
      );
    },
    y,
  );
}

/**
 * A column (~9 m above the sand), its drums stacked under a capital and a block of the
 * architrave; `broken`: a stump with its top shattered (scaled in height per instance).
 */
export function columnGeometry(broken: boolean): THREE.BufferGeometry {
  if (broken) {
    const g = new THREE.CylinderGeometry(0.68, 0.72, 1, 8, 1);
    const pos = g.getAttribute('position');
    // A jagged break across the top.
    for (let i = 0; i < pos.count; i++)
      if (pos.getY(i) > 0.4)
        pos.setY(i, 0.5 - 0.18 * Math.abs(Math.sin(pos.getX(i) * 4 + pos.getZ(i) * 2)));
    return stone(g.translate(0, 0.5, 0));
  }
  const parts: THREE.BufferGeometry[] = [
    stone(new THREE.CylinderGeometry(0.62, 0.72, 8, 8, 4).translate(0, 4, 0)),
    stone(new THREE.CylinderGeometry(1.0, 0.65, 0.6, 8).translate(0, 8.3, 0)),
    stone(new THREE.BoxGeometry(2.2, 0.45, 2.2).translate(0, 8.82, 0)),
  ];
  return merge(parts);
}

/**
 * The gate: two sloping pylons of dressed stone, a lintel across them carved with a winged
 * disc, the sand drifted up against its feet (~11 m tall, 16 m wide, facing +z).
 */
export function gateGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const py = new THREE.CylinderGeometry(2.6, 3.6, 10, 4, 3)
      .rotateY(Math.PI / 4)
      .scale(1, 1, 0.55);
    parts.push(stone(py.translate(s * 5.4, 5, 0)));
    parts.push(stone(new THREE.BoxGeometry(4.4, 0.6, 2.6).translate(s * 5.4, 10.2, 0)));
  }
  parts.push(stone(new THREE.BoxGeometry(8.4, 1.6, 2.2).translate(0, 9.0, 0)));
  // The winged disc on the lintel's face.
  parts.push(
    colored(
      new THREE.CylinderGeometry(0.45, 0.45, 0.15, 8).rotateX(Math.PI / 2).translate(0, 9.0, 1.15),
      '#c9a35f',
    ),
  );
  parts.push(colored(new THREE.BoxGeometry(3.4, 0.35, 0.1).translate(0, 9.0, 1.13), '#b89262'));
  return merge(parts);
}

/** A stretch of broken wall (~6 m long), its top ragged. */
export function wallGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(6, 2.6, 1.1, 6, 1, 1);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++)
    if (pos.getY(i) > 1) pos.setY(i, 1.3 - 0.9 * Math.abs(Math.sin(pos.getX(i) * 1.7 + 0.4)));
  return stone(g.translate(0, 1.3, 0));
}

/** A fallen column drum lying in the sand (~2 m). */
export function drumGeometry(): THREE.BufferGeometry {
  return stone(
    new THREE.CylinderGeometry(0.68, 0.68, 1.8, 8).rotateZ(Math.PI / 2).translate(0, 0.55, 0),
  );
}

// --- Glows ------------------------------------------------------------------------------------

/** A small window pane facing +z (1 x 1.2 m), its colour the material's (dark by day). */
export function paneGeometry(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(0.9, 1.1).translate(0, 0, 0.02);
}

/** A flame or a lantern's globe: a little double cone, lit from inside. */
export function flameGeometry(): THREE.BufferGeometry {
  return new THREE.OctahedronGeometry(0.5, 0).scale(0.7, 1.3, 0.7).translate(0, 0.65, 0);
}

/** A campfire's ring of stones and its logs (the flame is a glow on top). */
export function hearthGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    parts.push(
      colored(
        new THREE.IcosahedronGeometry(0.25, 0).translate(
          Math.sin(a) * 0.85,
          0.12,
          Math.cos(a) * 0.85,
        ),
        '#6b5446',
      ),
    );
  }
  for (const a of [0.4, 2.2]) {
    const log = new THREE.CylinderGeometry(0.09, 0.09, 1.3, 4)
      .rotateZ(Math.PI / 2)
      .rotateY(a)
      .translate(0, 0.15, 0);
    parts.push(colored(log, '#4a3324'));
  }
  return merge(parts);
}

/**
 * A fennec fox sitting up (~0.45 m to the ear tips): a cream body on its haunches, a small head
 * with the great ears that make it, a black-tipped brush of a tail curled round its feet.
 */
export function foxGeometry(): THREE.BufferGeometry {
  const fur = '#e6cfa4';
  const parts: THREE.BufferGeometry[] = [
    colored(new THREE.IcosahedronGeometry(1, 0).scale(0.09, 0.13, 0.11).translate(0, 0.13, 0), fur),
    colored(
      new THREE.IcosahedronGeometry(1, 0).scale(0.07, 0.065, 0.075).translate(0, 0.28, 0.04),
      fur,
    ),
    colored(
      new THREE.ConeGeometry(0.025, 0.07, 4).rotateX(Math.PI / 2).translate(0, 0.27, 0.12),
      '#3a2a20',
    ),
    colored(
      new THREE.CylinderGeometry(0.035, 0.05, 0.22, 5)
        .rotateZ(Math.PI / 2)
        .translate(0.05, 0.03, 0.08),
      '#d9bd8c',
    ),
    colored(new THREE.IcosahedronGeometry(0.03, 0).translate(0.17, 0.03, 0.08), '#2a1e16'),
  ];
  for (const s of [-1, 1]) {
    const ear = new THREE.ConeGeometry(0.045, 0.16, 4)
      .rotateZ(-s * 0.45)
      .translate(s * 0.07, 0.38, 0.02);
    parts.push(colored(ear, '#efd9b3'));
  }
  return merge(parts);
}
