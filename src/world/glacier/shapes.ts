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
