import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { smoothstep } from '../../core/math';
import { colored, painted, topLit } from '../Trees';

/**
 * The Glacier Shelf's props, in metres, merged into one vertex-coloured geometry each for one
 * instanced draw in Aurora Fjords' prop material (it lights windows after dark and flies the
 * seabirds). Every shape carries `aFx` (paint, glow, wing): `paint` 1 takes the instance's
 * colour (a hut's red or orange panels) and 0 keeps its own; `glow` marks window glass and
 * the mast's beacon. Local +z faces the water: a hut's windows, the flag's fly.
 */

function fx(g: THREE.BufferGeometry, paint: number, glow = 0): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const a = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    a[i * 3] = paint;
    a[i * 3 + 1] = glow;
  }
  g.setAttribute('aFx', new THREE.BufferAttribute(a, 3));
  return g;
}

const box = (
  w: number,
  h: number,
  d: number,
  hex: string,
  x: number,
  y: number,
  z: number,
  paint = 0,
  glow = 0,
) => fx(colored(new THREE.BoxGeometry(w, h, d), hex, y).translate(x, 0, z), paint, glow);

const quad = (w: number, h: number, hex: string, x: number, y: number, z: number, glow = 0) =>
  fx(colored(new THREE.PlaneGeometry(w, h), hex, y).translate(x, 0, z), 0, glow);

/**
 * A research hut on stilts (~130 tris): 10 x 5.5 m, its floor at 0 and its roof at 3.3; legs
 * reaching 1.6 m down to the snow (the wind scours under it), insulated panels in the
 * instance's paint with white corner trim, a low roof with snow on it, a row of windows (they
 * glow after dark) and a door with steps, all looking out along +z.
 */
export function hutGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-4.3, 0, 4.3])
    for (const z of [-2, 2]) parts.push(box(0.28, 1.7, 0.28, '#3b3f46', x, -0.75, z));
  parts.push(
    box(10.2, 0.3, 5.7, '#4b5058', 0, 0.05, 0),
    box(10, 2.7, 5.5, '#ffffff', 0, 1.55, 0, 1),
    // White trim at the corners and along the eaves.
    box(0.25, 2.75, 0.25, '#f2f2ee', 5, 1.55, 2.75),
    box(0.25, 2.75, 0.25, '#f2f2ee', -5, 1.55, 2.75),
    box(0.25, 2.75, 0.25, '#f2f2ee', 5, 1.55, -2.75),
    box(0.25, 2.75, 0.25, '#f2f2ee', -5, 1.55, -2.75),
    box(10.3, 0.25, 5.8, '#e8ecef', 0, 2.95, 0),
  );
  // A low gable roof, snow lying on it.
  const s = new THREE.Shape();
  s.moveTo(-2.95, 0);
  s.lineTo(2.95, 0);
  s.lineTo(0, 0.42);
  s.closePath();
  const roof = new THREE.ExtrudeGeometry(s, { depth: 10.4, bevelEnabled: false })
    .translate(0, 0, -5.2)
    .rotateY(Math.PI / 2);
  parts.push(
    fx(
      painted(roof, (_x, y, _z, out) => out.set(y > 0.05 ? '#f4f7fa' : '#5c616a'), 3.05),
      0,
    ),
  );
  // Windows to the water, one at each end, a door with its steps.
  for (const x of [-3.2, -1.2, 2.6]) {
    parts.push(
      quad(1.3, 1.0, '#e8ecef', x, 1.85, 2.77),
      quad(1.05, 0.78, '#26303c', x, 1.85, 2.79, 1),
    );
  }
  for (const sx of [-1, 1]) {
    const g = colored(
      new THREE.PlaneGeometry(0.9, 0.7).rotateY((sx * Math.PI) / 2),
      '#26303c',
      1.9,
    );
    parts.push(fx(g.translate(sx * 5.02, 0, 0), 0, 1));
  }
  parts.push(
    quad(1.0, 2.0, '#3c4450', 0.6, 1.2, 2.78),
    box(1.4, 0.18, 0.8, '#4b5058', 0.6, -0.35, 3.2),
    box(1.4, 0.18, 0.8, '#4b5058', 0.6, -0.95, 3.7),
  );
  return topLit(mergeGeometries(parts)!, 0.86, 1.05);
}

/**
 * A radio mast (~110 tris): a 30 m lattice of three legs braced every few metres, banded red
 * and white for the planes that never come, an aerial and a beacon at the top (it glows).
 */
export function mastGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const H = 30;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const leg = new THREE.CylinderGeometry(0.09, 0.14, H, 4).translate(0, H / 2, 0);
    // Lean each leg in so they meet near the top.
    leg.rotateZ(0.035).rotateY(a);
    leg.translate(Math.cos(a) * 1.0, 0, Math.sin(a) * 1.0);
    parts.push(
      fx(
        painted(leg, (_x, y, _z, out) =>
          out.set(Math.floor(y / 5) % 2 === 0 ? '#c8382e' : '#f2f2ee'),
        ),
        0,
      ),
    );
  }
  for (let y = 3; y < H; y += 4) {
    const r = 1.0 * (1 - (y / H) * 0.95) + 0.05;
    parts.push(
      fx(colored(new THREE.TorusGeometry(r, 0.05, 3, 6).rotateX(Math.PI / 2), '#d9dadc', y), 0),
    );
  }
  parts.push(
    box(0.08, 4, 0.08, '#d9dadc', 0, H + 2, 0),
    box(0.45, 0.45, 0.45, '#ff6a50', 0, H + 0.2, 0, 0, 1),
  );
  return mergeGeometries(parts)!;
}

/** A radome (~180 tris): a white panelled sphere on a short drum, 5.5 m round. */
export function domeGeometry(): THREE.BufferGeometry {
  const sphere = new THREE.SphereGeometry(5.5, 12, 8);
  const shell = painted(sphere, (x, y, z, out) => {
    // Panels: a faint seam pattern from the facets' position.
    const seam = Math.sin(Math.atan2(z, x) * 6) * Math.sin(y * 1.3);
    out.set('#f4f6f8').multiplyScalar(0.95 + 0.05 * smoothstep(-0.2, 0.2, seam));
  });
  return mergeGeometries([
    fx(shell, 0),
    box(7.4, 3.4, 7.4, '#d8dce0', 0, -1.6, 0),
    box(1.2, 2, 0.1, '#3c4450', 0, -2.2, 3.72),
  ])!;
}

/** Fuel drums (~90 tris): a stack of seven in the instance's colour on a pallet. */
export function drumsGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [box(2.6, 0.2, 2.2, '#6b5a45', 0, 0.1, 0)];
  const spots = [
    [-0.75, -0.5],
    [0, -0.5],
    [0.75, -0.5],
    [-0.4, 0.4],
    [0.4, 0.4],
    [0, 0.05, 1],
  ];
  for (const [x, z, up] of spots) {
    const y = up ? 1.6 : 0.65;
    const g = colored(new THREE.CylinderGeometry(0.33, 0.33, 0.9, 7), '#ffffff', y);
    parts.push(fx(g.translate(x, 0, z), 1));
  }
  return mergeGeometries(parts)!;
}

/** A flag on a pole (~30 tris): 4.5 m, the flag in the instance's colour, flying along +x. */
export function flagGeometry(): THREE.BufferGeometry {
  const flag = new THREE.PlaneGeometry(1.5, 0.95, 3, 1);
  const p = flag.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 3) * 0.12);
  const f = colored(flag.translate(0.75, 0, 0), '#ffffff', 4);
  const pole = colored(new THREE.CylinderGeometry(0.05, 0.06, 4.5, 4), '#d0d3d6', 2.25);
  return mergeGeometries([fx(f, 1), fx(pole, 0)])!;
}

/**
 * An emperor penguin (~70 tris), 1.15 m tall, facing +z: a black back and head, a white front
 * warming to yellow at the breast, gold patches at the ears, a slim dark bill.
 */
export function penguinGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(1, 6, 4);
  const p = body.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    // A pear: broad at the belly, narrowing to the shoulders.
    const w = 0.9 + 0.25 * smoothstep(0.4, -0.6, y);
    p.setXYZ(i, p.getX(i) * 0.27 * w, y * 0.42 + 0.44, p.getZ(i) * 0.24 * w);
  }
  const black = new THREE.Color('#1c2027');
  const white = new THREE.Color('#f1f0ea');
  const yellow = new THREE.Color('#f2d77a');
  const gold = new THREE.Color('#f2b23c');
  const front = (x: number, z: number) => smoothstep(-0.02, 0.12, z - Math.abs(x) * 0.35);
  const torso = painted(body, (x, y, z, out) => {
    const f = front(x, z);
    out
      .copy(black)
      .lerp(white, f)
      .lerp(yellow, f * smoothstep(0.62, 0.78, y) * 0.8);
  });
  // The head, gold at the ears (its sides), a slim dark bill.
  const head = painted(new THREE.SphereGeometry(0.15, 5, 3), (x, _y, z, out) =>
    out.copy(black).lerp(gold, smoothstep(0.08, 0.13, Math.abs(x)) * smoothstep(-0.08, 0.02, z)),
  ).translate(0, 0.98, 0.03);
  const bill = colored(
    new THREE.ConeGeometry(0.035, 0.2, 3).rotateX(Math.PI / 2 + 0.25),
    '#2a2a30',
    0.95,
  ).translate(0, 0, 0.22);
  return fx(mergeGeometries([torso, head, bill])!, 0);
}

/**
 * A vertical prism from a plan (u across, v along +z) between heights y0 and y1, its top in
 * `top` and its sides in `side` (each face coloured whole, so the waterline stays crisp).
 */
function prism(
  plan: [number, number][],
  y0: number,
  y1: number,
  side: string,
  top: string,
): THREE.BufferGeometry {
  const s = new THREE.Shape();
  plan.forEach(([u, v], k) => (k === 0 ? s.moveTo(u, v) : s.lineTo(u, v)));
  s.closePath();
  // Extruded along z, then stood up: the plan's v becomes +z, the depth runs down from y1.
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 })
    .rotateX(Math.PI / 2)
    .translate(0, y1, 0)
    .toNonIndexed();
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  const col = new Float32Array(n.count * 3);
  const cs = new THREE.Color(side);
  const ct = new THREE.Color(top);
  for (let i = 0; i < n.count; i++) {
    const c = n.getY(i) > 0.7 ? ct : cs;
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return fx(g, 0);
}

/** A ship's plan: a square-ish stern at -L/2, parallel sides, the bow drawn to a point at +L/2. */
function hullPlan(len: number, beam: number, bow: number, stern: number): [number, number][] {
  const h = len / 2;
  const b = beam / 2;
  const pts: [number, number][] = [
    [-b * 0.8, -h],
    [b * 0.8, -h],
    [b, -h + stern],
    [b, h - bow],
    [b * 0.82, h - bow * 0.45],
    [b * 0.45, h - bow * 0.12],
    [0, h],
    [-b * 0.45, h - bow * 0.12],
    [-b * 0.82, h - bow * 0.45],
    [-b, h - bow],
    [-b, -h + stern],
  ];
  return pts;
}

/**
 * A polar research icebreaker (~700 tris) moored along the ice, 72 m long and 17 wide, its
 * bow to +z, built to `SHIP_PARTS` (GlacierSites): a red hull over a dark waterline band, a
 * white bridge house of two tiers forward of midships with its windows lit after dark, an
 * orange funnel with a black top, a mast with a lamp, cranes, containers and lifeboats.
 */
export function icebreakerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    prism(hullPlan(72, 17, 20, 4), -1, 1.4, '#3a2a2c', '#3a2a2c'),
    prism(hullPlan(72, 17, 20, 4), 1.4, 8, '#c4302b', '#7d847c'),
    // A white sheer line along the deck's edge, and the bulwark at the bow.
    prism(hullPlan(72.4, 17.3, 20, 4), 7.6, 8.25, '#f1f1ec', '#7d847c'),
  ];
  // The bridge house: a broad lower tier, a narrower upper one, the bridge on top.
  parts.push(
    box(13.6, 6, 19, '#f2f2ee', 0, 11, 12.5),
    box(11, 4.5, 13, '#f2f2ee', 0, 16.25, 14.5),
    box(13, 2.6, 6, '#f2f2ee', 0, 19.8, 18),
    box(13.4, 0.3, 6.4, '#5a6068', 0, 21.2, 18),
  );
  // Windows: the bridge's band all round the front, rows along the tiers (they glow).
  parts.push(quad(12.4, 1.3, '#26303c', 0, 20, 21.02, 1));
  for (const sx of [-1, 1]) {
    const g = colored(new THREE.PlaneGeometry(5.4, 1.2).rotateY((sx * Math.PI) / 2), '#26303c', 20);
    parts.push(fx(g.translate(sx * 6.52, 0, 18), 0, 1));
    for (let row = 0; row < 2; row++)
      for (let k = 0; k < 6; k++) {
        const w = colored(
          new THREE.PlaneGeometry(1.1, 0.8).rotateY((sx * Math.PI) / 2),
          '#26303c',
          0,
        );
        const y = row === 0 ? 10.6 : 16.4;
        const x = row === 0 ? 6.82 : 5.52;
        parts.push(fx(w.translate(sx * x, y, 4.5 + k * 2.9 + row * 1.5), 0, 1));
      }
    // Orange lifeboats on davits beside the upper tier.
    parts.push(box(2.2, 2, 7, '#f07a24', sx * 6.8, 15.6, 9));
  }
  // The funnel: orange, a black top, a white band.
  parts.push(
    box(5.6, 15, 7.4, '#e8862e', 0, 15.5, -3),
    box(5.8, 2, 7.6, '#1f2228', 0, 24, -3),
    box(5.7, 1, 7.5, '#f2f2ee', 0, 19, -3),
  );
  // The mast forward of the bridge with its yard and lamp; a crane and containers aft.
  parts.push(
    box(0.5, 11, 0.5, '#e8e8e2', 0, 26.5, 24),
    box(4.5, 0.25, 0.25, '#e8e8e2', 0, 29.5, 24),
    box(0.6, 0.6, 0.6, '#ffd890', 0, 32.2, 24, 0, 1),
    box(1, 6, 1, '#e3b23a', 4.5, 11, -18),
    fx(
      colored(new THREE.BoxGeometry(0.6, 0.6, 14).rotateX(-0.5), '#e3b23a', 15).translate(
        4.5,
        0,
        -12,
      ),
      0,
    ),
    box(2.4, 2.6, 6, '#2f62ad', -3.5, 9.3, -24),
    box(2.4, 2.6, 6, '#e2772c', -0.8, 9.3, -24),
    box(2.4, 2.6, 6, '#5d8a6c', -3.5, 11.9, -24),
    // The foredeck's winch and the stern's A-frame.
    box(3, 1.4, 2, '#5a6068', 0, 8.7, 28),
    box(0.6, 7, 0.6, '#e3b23a', -6, 11.5, -34),
    box(0.6, 7, 0.6, '#e3b23a', 6, 11.5, -34),
    box(12.6, 0.6, 0.6, '#e3b23a', 0, 15, -34),
  );
  return mergeGeometries(parts)!;
}

/**
 * An old wooden barque frozen into the ice (~600 tris), 40 m long and 10 wide, its bow to +z,
 * built to `SHIP_PARTS`: a dark weathered hull rimed white, snow on its deck, three masts (the
 * mizzen snapped), yards hung with frozen tatters of sail, shrouds down to the rails.
 */
export function wreckGeometry(): THREE.BufferGeometry {
  const plan = hullPlan(40, 10, 11, 3);
  const parts: THREE.BufferGeometry[] = [
    prism(plan, -3, 2.2, '#2f2622', '#2f2622'),
    prism(plan, 2.2, 5.2, '#4a3a2e', '#e9eef3'),
    // Rime along the rail.
    prism(hullPlan(40.3, 10.3, 11, 3), 5.0, 5.6, '#dfe8ef', '#eef3f7'),
    // A deckhouse aft, snowed over.
    box(5, 2.2, 6, '#4a3a2e', 0, 6.5, -12),
    box(5.4, 0.4, 6.4, '#eef3f7', 0, 7.8, -12),
  ];
  const masts: [number, number][] = [
    [11, 24],
    [0, 26],
    [-11, 12],
  ];
  for (const [v, h] of masts) {
    const mast = colored(new THREE.CylinderGeometry(0.22, 0.32, h, 5), '#3d3129', 5.2 + h / 2);
    parts.push(fx(mast.translate(0, 0, v), 0));
    if (h < 15) {
      // The snapped mizzen: a jagged white break.
      parts.push(
        fx(
          colored(new THREE.ConeGeometry(0.3, 0.8, 5), '#eef3f7', 5.2 + h + 0.3).translate(0, 0, v),
          0,
        ),
      );
      continue;
    }
    for (const [y, w] of [
      [h * 0.45, 9],
      [h * 0.72, 7],
      [h * 0.92, 5],
    ] as const) {
      const yard = colored(
        new THREE.CylinderGeometry(0.12, 0.12, w, 4).rotateZ(Math.PI / 2),
        '#3d3129',
        5.2 + y,
      );
      parts.push(fx(yard.translate(0, 0, v), 0));
      // Frozen tatters of sail hanging from it.
      const sail = new THREE.PlaneGeometry(w * 0.8, 2.2, 3, 1);
      const p = sail.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        // A torn lower edge, a little belly.
        if (p.getY(i) < 0) p.setY(i, p.getY(i) + 0.9 * Math.abs(Math.sin(x * 2.1 + v)));
        p.setZ(i, 0.25 * Math.cos(x * 0.6));
      }
      const sg = colored(sail, '#d9d6c8', 5.2 + y - 1.2);
      parts.push(fx(sg.translate(0, 0, v + 0.2), 0));
    }
    // Shrouds: from near the masthead down to either rail.
    for (const sx of [-1, 1]) {
      const top = new THREE.Vector3(0, 5.2 + h * 0.9, v);
      const foot = new THREE.Vector3(sx * 4.6, 5.6, v - 1.5);
      const len = top.distanceTo(foot);
      // Laid along z, then turned to point from the masthead to the rail.
      const g = new THREE.CylinderGeometry(0.05, 0.05, len, 3).rotateX(Math.PI / 2);
      g.lookAt(foot.clone().sub(top));
      const mid = top.clone().add(foot).multiplyScalar(0.5);
      parts.push(fx(colored(g.translate(mid.x, mid.y, mid.z), '#2a2420'), 0));
    }
  }
  // The bowsprit.
  parts.push(
    fx(
      colored(
        new THREE.CylinderGeometry(0.14, 0.2, 9, 4).rotateX(Math.PI / 2 - 0.35),
        '#3d3129',
        7.2,
      ).translate(0, 0, 23),
      0,
    ),
  );
  return mergeGeometries(parts)!;
}

/** A pyramid tent (~12 tris), 2.4 m tall, in the instance's colour; a pole tip and a flap. */
export function tentGeometry(): THREE.BufferGeometry {
  const t = colored(new THREE.ConeGeometry(1.9, 2.4, 4, 1).rotateY(Math.PI / 4), '#ffffff', 1.2);
  return mergeGeometries([
    fx(t, 1),
    box(0.06, 0.5, 0.06, '#3b3f46', 0, 2.55, 0),
    quad(0.7, 1.1, '#3b2f26', 0, 0.55, 1.36),
  ])!;
}

/** A man-hauled sledge (~60 tris), 4 m long, its load in the instance's colour. */
export function sledGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-0.45, 0.45]) {
    parts.push(box(0.08, 0.1, 4, '#5d4a36', sx, 0.08, 0));
    parts.push(
      fx(
        colored(new THREE.BoxGeometry(0.08, 0.08, 0.5).rotateX(0.7), '#5d4a36', 0.25).translate(
          sx,
          0,
          2.05,
        ),
        0,
      ),
    );
  }
  parts.push(
    box(1.0, 0.08, 3.4, '#7a634a', 0, 0.35, 0),
    box(0.9, 0.5, 1.2, '#ffffff', 0, 0.65, -0.7, 1),
    box(0.8, 0.4, 0.9, '#3a5a8a', 0, 0.6, 0.6),
  );
  return mergeGeometries(parts)!;
}

/** A lamp post (~40 tris), 4.5 m: a dark post, its head lit after dark (glow). */
export function lampGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    box(0.16, 4.5, 0.16, '#3b3f46', 0, 2.25, 0),
    box(0.9, 0.12, 0.12, '#3b3f46', 0.4, 4.4, 0),
    box(0.45, 0.25, 0.45, '#3b3f46', 0.75, 4.25, 0),
    box(0.36, 0.12, 0.36, '#ffe0a0', 0.75, 4.08, 0, 0, 1),
  ])!;
}
