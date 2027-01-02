import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash2 } from './noise';

const c = new THREE.Color();
const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

export type V3 = readonly [number, number, number];

/**
 * Builds a shape from simple ones, each with its colour (vertex colours) and a number saying what
 * it is (`aPart`: leaf, lamp, roof...), for a level's own shader to tell its parts by.
 */
export class Shape {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(
    g: THREE.BufferGeometry,
    color: string,
    part = 0,
    /** Shaded from the shape's foot (dark) to its top (light), by this much. */
    grade = 0,
  ): this {
    const x = g.index ? g.toNonIndexed() : g;
    x.deleteAttribute('uv');
    const P = x.getAttribute('position');
    const n = P.count;
    const col = new Float32Array(n * 3);
    c.set(color);
    x.computeBoundingBox();
    const { min, max } = x.boundingBox!;
    for (let k = 0; k < n; k++) {
      const t = (P.getY(k) - min.y) / (max.y - min.y || 1);
      const s = 1 + grade * (t * 1.5 - 1);
      col.set([c.r * s, c.g * s, c.b * s], k * 3);
    }
    x.setAttribute('color', new THREE.BufferAttribute(col, 3));
    x.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
    this.parts.push(x);
    return this;
  }

  /** A soft round mass: an icosahedron with the light running round it. */
  puff(
    x: number,
    y: number,
    z: number,
    r: number,
    color: string,
    part: number,
    detail = 0,
    sy = 1,
    grade = 0.4,
  ): this {
    const g = new THREE.IcosahedronGeometry(r, detail);
    const P = g.getAttribute('position');
    const N = new Float32Array(P.count * 3);
    for (let k = 0; k < P.count; k++) {
      // A little lumpy (coincident corners alike, so it stays closed).
      const h = hash2(
        Math.round(P.getX(k) * 64 + P.getY(k) * 640),
        Math.round(P.getZ(k) * 64) + 7,
        Math.round(x * 8 + y * 64),
      );
      const s = detail > 0 ? 0.9 + h * 0.22 : 1;
      const l = Math.hypot(P.getX(k), P.getY(k), P.getZ(k));
      N.set([P.getX(k) / l, P.getY(k) / l, P.getZ(k) / l], k * 3);
      P.setXYZ(k, P.getX(k) * s, P.getY(k) * s * sy, P.getZ(k) * s);
    }
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.translate(x, y, z);
    return this.add(g, color, part, grade);
  }

  stick(a: V3, b: V3, ra: number, rb: number, color: string, part = 0, sides = 5): this {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    const g = new THREE.CylinderGeometry(rb, ra, len, sides, 1, true).translate(0, len / 2, 0);
    m.compose(
      new THREE.Vector3(...a),
      q.setFromUnitVectors(UP, d.normalize()),
      new THREE.Vector3(1, 1, 1),
    );
    return this.add(g.applyMatrix4(m), color, part);
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, hex: string, part = 0) {
    return this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex, part);
  }

  cone(
    r: number,
    h: number,
    sides: number,
    x: number,
    y: number,
    z: number,
    hex: string,
    part = 0,
    grade = 0,
  ) {
    return this.add(
      new THREE.ConeGeometry(r, h, sides, 1, true).translate(x, y + h / 2, z),
      hex,
      part,
      grade,
    );
  }

  /** A gabled roof: ridge along x. */
  gable(w: number, h: number, d: number, y: number, hex: string, part = 0): this {
    const a = w / 2;
    const b = d / 2;
    const t = [
      [-a, 0, b, a, 0, b, a, h, 0],
      [-a, 0, b, a, h, 0, -a, h, 0],
      [a, 0, -b, -a, 0, -b, -a, h, 0],
      [a, 0, -b, -a, h, 0, a, h, 0],
      [a, 0, b, a, 0, -b, a, h, 0],
      [-a, 0, -b, -a, 0, b, -a, h, 0],
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(t.flat(), 3));
    g.translate(0, y, 0);
    g.computeVertexNormals();
    return this.add(g, hex, part);
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts)!;
    for (const p of this.parts) p.dispose();
    return g;
  }
}
