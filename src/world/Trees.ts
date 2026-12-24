import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Config } from '../core/Config';
import { smoothstep } from '../core/math';
import { getToonGradient } from './Terrain';
import { hash2 } from './noise';
import { ContactShadows, type GroundFn } from './ContactShadows';
import { ShadowCasters } from './ShadowCasters';
import { commitInstances } from './instances';

/** Floats stored per tree in a chunk's scatter list: type, x, y, z, scale, rotY, tint. */
export const TREE_STRIDE = 7;

/** Non-indexed copy lifted by y, painted one flat colour, with crisp per-face normals. */
export function colored(g: THREE.BufferGeometry, hex: string, y = 0): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  return painted(g, (_x, _y, _z, out) => out.copy(c), y);
}

/** As `colored`, with the colour a function of the (unlifted) vertex position. */
export function painted(
  g: THREE.BufferGeometry,
  colorAt: (x: number, y: number, z: number, out: THREE.Color) => void,
  y = 0,
): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const pos = ng.getAttribute('position');
  const n = pos.count;
  const col = new Float32Array(n * 3);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    colorAt(pos.getX(i), pos.getY(i), pos.getZ(i), c);
    col.set([c.r, c.g, c.b], i * 3);
  }
  ng.translate(0, y, 0);
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.deleteAttribute('uv');
  ng.computeVertexNormals(); // non-indexed -> per-face normals: crisp low-poly facets
  return ng;
}

/**
 * Nudges every vertex by a hash of where it sits, so coincident corners (a polyhedron's faces
 * share none) move together and the surface stays closed: lumpy, not cracked.
 */
export function jitter(
  g: THREE.BufferGeometry,
  amount: number,
  seed: number,
): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const qx = Math.round(x * 1000);
    const qy = Math.round(y * 1000);
    const qz = Math.round(z * 1000);
    pos.setXYZ(
      i,
      x + (hash2(qx ^ qy, qz, seed) - 0.5) * amount,
      y + (hash2(qy ^ qz, qx, seed + 1) - 0.5) * amount,
      z + (hash2(qz ^ qx, qy, seed + 2) - 0.5) * amount,
    );
  }
  return g;
}

/**
 * Light from above, painted in: vertex colours darken toward the bottom of the whole shape (the
 * shaded underside of a crown, the foot of the trunk) and lift at the top, so a tree reads as a
 * rounded mass in the sun even where the toon bands are flat. Returns the same geometry.
 */
export function topLit(g: THREE.BufferGeometry, dark = 0.62, light = 1.12): THREE.BufferGeometry {
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const pos = g.getAttribute('position');
  const col = g.getAttribute('color');
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - min.y) / (max.y - min.y || 1);
    const f = dark + (light - dark) * Math.pow(t, 0.7);
    col.setXYZ(i, col.getX(i) * f, col.getY(i) * f, col.getZ(i) * f);
  }
  return g;
}

/** Ball of foliage: a lumpy icosahedron whose facets go lighter toward its sunlit top. */
export function lobe(
  r: number,
  x: number,
  y: number,
  z: number,
  hex: string,
  seed: number,
  squash = 0.82,
) {
  const c = new THREE.Color(hex);
  const cool = new THREE.Color(hex).offsetHSL(0.03, 0.02, -0.08);
  const g = jitter(new THREE.IcosahedronGeometry(r, 0), r * 0.32, seed);
  g.scale(1, squash, 1);
  return painted(
    g,
    (_x, py, _z, out) => out.copy(cool).lerp(c, smoothstep(-r, r * 0.6, py)),
    y,
  ).translate(x, 0, z);
}

/** Tapered limb from (0, y0, 0) out to (x, y1, z): makes the crown sit on a real branch. */
export function limb(x: number, y0: number, y1: number, z: number, r: number, hex: string) {
  const dir = new THREE.Vector3(x, y1 - y0, z);
  const g = new THREE.CylinderGeometry(r * 0.5, r, dir.length(), 4).translate(
    0,
    dir.length() / 2,
    0,
  );
  g.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()),
  );
  return colored(g, hex, y0);
}

/** Low-poly tree shapes built from primitives, merged so each type is one instanced draw. */
export function pineGeometry(): THREE.BufferGeometry {
  return topLit(
    mergeGeometries([
      colored(new THREE.CylinderGeometry(0.3, 0.4, 2.4, 5), '#8a6a5a', 1.2),
      colored(new THREE.ConeGeometry(2.7, 4.6, 6), '#4f8f72', 4.3),
      colored(new THREE.ConeGeometry(2.1, 3.8, 6), '#5a9b78', 6.6),
      colored(new THREE.ConeGeometry(1.4, 3.2, 6), '#67a77e', 8.6),
    ])!,
    0.72,
    1.1,
  );
}

/**
 * Near pine (~110 triangles): five ragged tiers whose skirts droop and fray, each tier darker
 * underneath and catching light at its shoulders, on a trunk that shows below the lowest skirt.
 */
export function pineDetailGeometry(): THREE.BufferGeometry {
  const parts = [colored(new THREE.CylinderGeometry(0.24, 0.42, 3.4, 6), '#7c5f51', 1.7)];
  const tiers = 5;
  const hues = ['#4a876b', '#4f8f72', '#569675', '#5e9e7a', '#68a87f'];
  for (let i = 0; i < tiers; i++) {
    const u = i / (tiers - 1);
    const r = 2.9 - u * 2.0;
    const h = 3.1 - u * 0.9;
    const g = new THREE.ConeGeometry(r, h, 8, 1);
    // Skirt: the rim droops and frays, alternate points longer, so the tier isn't a clean cone.
    const pos = g.getAttribute('position');
    for (let k = 0; k < pos.count; k++) {
      if (pos.getY(k) > -h / 2 + 0.01) continue;
      const a = Math.atan2(pos.getZ(k), pos.getX(k));
      const fray = 1 + (Math.round(((a + Math.PI) / (Math.PI * 2)) * 8) % 2 ? 0.14 : -0.06);
      pos.setXYZ(k, pos.getX(k) * fray, pos.getY(k) - 0.35 * fray, pos.getZ(k) * fray);
    }
    g.rotateY(i * 0.7);
    const base = new THREE.Color(hues[i]);
    const under = base.clone().offsetHSL(0.02, 0, -0.12);
    parts.push(
      painted(
        g,
        (_x, y, _z, out) => out.copy(under).lerp(base, smoothstep(-h / 2, h / 4, y)),
        3.6 + u * 6.2,
      ),
    );
  }
  return topLit(mergeGeometries(parts)!, 0.74, 1.08);
}

export function roundTreeGeometry(): THREE.BufferGeometry {
  const canopy = new THREE.IcosahedronGeometry(3, 0);
  canopy.scale(1, 0.85, 1);
  const top = new THREE.IcosahedronGeometry(2, 0);
  top.translate(0.6, 1.8, 0.3);
  return topLit(
    mergeGeometries([
      colored(new THREE.CylinderGeometry(0.35, 0.5, 3.4, 5), '#8f6e5c', 1.7),
      colored(canopy, '#94c56d', 5.2),
      colored(top, '#a9d17a', 5.2),
    ])!,
  );
}

/** Crown lobes for the near broadleaf: [radius, x, y, z, colour]. */
const ROUND_LOBES: [number, number, number, number, string][] = [
  [2.5, 0, 5.0, 0, '#8fc068'],
  [1.9, 1.7, 4.5, 0.7, '#98c76e'],
  [2.0, -1.6, 4.7, -0.5, '#86b862'],
  [1.8, 0.3, 4.3, -1.7, '#8fc068'],
  [1.8, -0.5, 4.4, 1.7, '#9ccb73'],
  [1.9, 0.5, 6.6, 0.3, '#a9d17a'],
  [1.4, -0.9, 6.1, -0.7, '#a2ce76'],
  [1.2, 1.2, 6.0, -0.6, '#b0d680'],
];

/**
 * Near broadleaf (~220 triangles): a crown of eight lumpy lobes (cool and shaded beneath, warm
 * on top) on a trunk that forks into two limbs, so the silhouette is a cloud of foliage, not a ball.
 */
export function roundTreeDetailGeometry(): THREE.BufferGeometry {
  return crown(ROUND_LOBES, '#8a6a58', 0.62, 1.14, 0.5);
}

function crown(
  lobes: [number, number, number, number, string][],
  bark: string,
  dark: number,
  light: number,
  trunkR: number,
): THREE.BufferGeometry {
  const parts = [
    colored(new THREE.CylinderGeometry(trunkR * 0.65, trunkR, 3.6, 6), bark, 1.8),
    limb(1.3, 3.0, 4.6, 0.6, trunkR * 0.55, bark),
    limb(-1.2, 3.2, 4.8, -0.4, trunkR * 0.5, bark),
  ];
  lobes.forEach(([r, x, y, z, hex], i) => parts.push(lobe(r, x, y, z, hex, 40 + i)));
  return topLit(mergeGeometries(parts)!, dark, light);
}

/** Sakura: the round tree's shape in blossom pinks on a darker trunk. */
export function cherryGeometry(): THREE.BufferGeometry {
  const canopy = new THREE.IcosahedronGeometry(3.2, 0);
  canopy.scale(1.15, 0.7, 1.15);
  const top = new THREE.IcosahedronGeometry(2.1, 0);
  top.translate(-0.7, 1.4, 0.4);
  const side = new THREE.IcosahedronGeometry(1.8, 0);
  side.translate(1.6, 0.3, -0.8);
  return topLit(
    mergeGeometries([
      colored(new THREE.CylinderGeometry(0.3, 0.55, 3.2, 5), '#6d5058', 1.6),
      colored(canopy, '#f2b6c6', 4.6),
      colored(top, '#f8cfd9', 4.6),
      colored(side, '#eaa2b6', 4.6),
    ])!,
    0.75,
    1.08,
  );
}

/** Near sakura: a wide, flat-topped spread of blossom lobes over a dark, forked trunk. */
export function cherryDetailGeometry(): THREE.BufferGeometry {
  return crown(
    [
      [2.4, 0, 4.7, 0, '#f2b6c6'],
      [2.0, 2.1, 4.3, -0.6, '#eaa2b6'],
      [2.0, -2.0, 4.4, 0.6, '#f0aec0'],
      [1.8, 0.5, 4.1, 2.0, '#f6c3d0'],
      [1.8, -0.4, 4.2, -2.0, '#eaa2b6'],
      [1.8, -0.7, 5.9, 0.4, '#f8cfd9'],
      [1.5, 1.2, 5.6, 0.9, '#fbd9e1'],
      [1.3, 1.0, 5.5, -1.3, '#f8cfd9'],
    ],
    '#5f454d',
    0.72,
    1.1,
    0.55,
  );
}

/** A tree's matrix: only the entries a turn about y, a scale and a move touch ever change. */
const m = new THREE.Matrix4();
const p = new THREE.Vector3();
const col = new THREE.Color();

/** What a level with a great many trees may opt in to. */
export interface TreeOptions {
  /**
   * Compass slices the trees are sorted into round the bird, each its own mesh
   * with its own bounds, so the slices behind the camera and off to its sides aren't drawn
   * (default 1: one mesh all the way round, always drawn). More slices, more draw calls.
   */
  slices?: number;
}

/** Instances a slice's mesh starts with room for; it doubles when it runs out. */
const SLICE_START = 256;

/** Give an instanced mesh twice the room, keeping what this refill has put in it so far. */
function grow(mesh: THREE.InstancedMesh): void {
  const matrices = mesh.instanceMatrix.array as Float32Array;
  const colors = mesh.instanceColor!.array as Float32Array;
  mesh.dispose(); // frees the old buffers on the GPU; the renderer makes the new ones
  const n = mesh.instanceMatrix.count * 2;
  mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
  (mesh.instanceMatrix.array as Float32Array).set(matrices);
  (mesh.instanceColor.array as Float32Array).set(colors);
}

/**
 * One global instanced mesh per tree shape (by default round and pine; a scatter list's type
 * field indexes `geometries`), refilled from active chunks when the set changes. A type may
 * also have a detailed shape (`near`), used for trees within Config.render.treeDetail.
 */
export class Trees {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];
  /**
   * Per type: index into `meshes` of its far and near mesh (-1: no near shape). With slices, a
   * shape has one mesh per slice, in a row from this index.
   */
  private readonly far: number[];
  private readonly near: number[];
  /** Per type: index into `meshes` of its distant shape (-1: none), beyond render.treeFar. */
  private readonly distant: number[];
  private readonly counts: number[];
  private readonly slices: number;
  /** Per mesh, in a sliced forest: the box its trees' feet stand in and their tallest scale. */
  private readonly boxes: THREE.Box3[] = [];
  private readonly scales: number[] = [];
  private readonly casters: ShadowCasters[];
  /** Contact shadows under the trees near the bird (medium and high). */
  readonly contact: ContactShadows;
  /** Crown radius of each type at scale 1 (the far shape's footprint): sizes its contact shadow. */
  private readonly crowns: number[];
  /**
   * The level's ground, so contact shadows lie on the slope (set by the level's decor; without
   * it they lie flat at each tree's foot).
   */
  ground: GroundFn | null = null;
  readonly material: THREE.MeshToonMaterial;

  constructor(
    capacity = 9000,
    geometries = [roundTreeGeometry(), pineGeometry()],
    near: (THREE.BufferGeometry | undefined)[] = [],
    /** Optional cheaper shapes for trees beyond Config.render.treeFar (a level opts in). */
    distant: (THREE.BufferGeometry | undefined)[] = [],
    /**
     * Optional shapes for the sun-shadow proxies (default: the detailed shape, else the far
     * one): a dense forest casts from its far shapes, as the shadow only needs the silhouette.
     */
    casterShapes: (THREE.BufferGeometry | undefined)[] = [],
    options: TreeOptions = {},
  ) {
    const slices = (this.slices = options.slices ?? 1);
    const mat = (this.material = new THREE.MeshToonMaterial({
      vertexColors: true,
      gradientMap: getToonGradient(),
    }));
    // Crowns sway in the wind while trunks stay planted: the push grows with the square of the
    // height up the tree, and each tree's phase comes from where it stands, so a grove ripples.
    const windTime = { value: 0 };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = windTime;
      shader.uniforms.uSway = {
        get value() {
          return Config.world.treeSway;
        },
      };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uWindTime;\nuniform float uSway;',
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec2 wPh = instanceMatrix[3].xz * 0.045;
  float wBend = transformed.y * transformed.y * uSway;
  transformed.x += sin(uWindTime * 1.1 + wPh.x + wPh.y) * wBend;
  transformed.z += sin(uWindTime * 0.83 + wPh.y * 1.3) * wBend * 0.6;
#endif`,
        );
    };
    const tick = () => (windTime.value = performance.now() / 1000);
    const make = (g: THREE.BufferGeometry, cap: number, name: string) => {
      const mesh = new THREE.InstancedMesh(g, mat, cap);
      mesh.onBeforeRender = tick;
      mesh.name = name;
      mesh.count = 0;
      mesh.frustumCulled = false; // instances span the whole view; per-mesh culling would be wrong
      mesh.setColorAt(0, col.set('#fff'));
      return this.meshes.push(mesh) - 1;
    };
    // A sliced shape: a row of meshes, each culled by the bounds its refill gives it.
    const ring = (g: THREE.BufferGeometry, name: string) => {
      if (slices === 1) return make(g, capacity, name);
      const first = this.meshes.length;
      for (let s = 0; s < slices; s++) {
        const mesh = this.meshes[make(g, SLICE_START, name)];
        mesh.frustumCulled = true;
        mesh.boundingSphere = new THREE.Sphere();
      }
      g.computeBoundingSphere();
      return first;
    };
    this.far = geometries.map((g) => ring(g, 'tree'));
    // The near ring holds a small share of the trees in view; overflow falls back to far shapes.
    this.near = geometries.map((_, i) => {
      const g = near[i];
      if (!g) return -1;
      return slices > 1 ? ring(g, 'tree-near') : make(g, Math.ceil(capacity / 3), 'tree-near');
    });
    this.distant = geometries.map((_, i) => {
      const g = distant[i];
      return g ? ring(g, 'tree-distant') : -1;
    });
    if (slices > 1)
      for (let i = 0; i < this.meshes.length; i++) {
        this.boxes.push(new THREE.Box3());
        this.scales.push(0);
      }
    this.counts = this.meshes.map(() => 0);
    for (const mesh of this.meshes) mesh.receiveShadow = true;
    // Sun-shadow casters near the bird, one per type, in the detailed shape where there is one.
    this.casters = geometries.map(
      (g, i) => new ShadowCasters(casterShapes[i] ?? near[i] ?? g, mat, capacity),
    );
    this.crowns = geometries.map((g) => {
      g.computeBoundingBox();
      const b = g.boundingBox!;
      return Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
    });
    this.contact = new ContactShadows(Math.ceil(capacity / 2));
    this.group.add(...this.meshes, ...this.casters.map((c) => c.mesh), this.contact.mesh);
  }

  /**
   * Refill round (px, pz) out to `maxDist`; detailed shapes within `detail` m, distant ones
   * beyond `distant` (0 = never; both the quality preset's unless a level has its own).
   */
  rebuild(
    lists: Iterable<number[]>,
    px: number,
    pz: number,
    maxDist: number,
    detail = Config.render.treeDetail,
    distant = Config.render.treeFar,
  ): void {
    const counts = this.counts;
    counts.fill(0);
    const max2 = maxDist * maxDist;
    const slices = this.slices;
    for (const b of this.boxes) b.makeEmpty();
    this.scales.fill(0);
    const near2 = detail ** 2;
    const far2 = distant > 0 ? distant ** 2 : Infinity;
    // The chunk set (and so this refill) changes about once per chunk flown.
    for (const c of this.casters) c.begin(px, pz, Config.world.chunkSize);
    this.contact.begin(px, pz);
    const blob = Config.light.contactSize;
    for (const list of lists)
      for (let k = 0; k < list.length; k += TREE_STRIDE) {
        const x = list[k + 1];
        const z = list[k + 3];
        const d2 = (x - px) ** 2 + (z - pz) ** 2;
        if (d2 > max2) continue;
        const type = list[k];
        let mi = this.near[type] >= 0 && d2 < near2 ? this.near[type] : this.far[type];
        if (d2 > far2 && this.distant[type] >= 0) mi = this.distant[type];
        const s = list[k + 4];
        if (slices > 1) {
          const turn = Math.atan2(x - px, z - pz) / (Math.PI * 2) + 0.5;
          mi += Math.min(slices - 1, Math.floor(turn * slices));
          if (counts[mi] >= this.meshes[mi].instanceMatrix.count) grow(this.meshes[mi]);
          this.boxes[mi].expandByPoint(p.set(x, list[k + 2], z));
          this.scales[mi] = Math.max(this.scales[mi], s);
        } else if (counts[mi] >= this.meshes[mi].instanceMatrix.count) mi = this.far[type];
        const mesh = this.meshes[mi];
        const idx = counts[mi];
        if (idx >= mesh.instanceMatrix.count) continue;
        // The matrix written out: a turn about y, a scale and a place (no quaternion to
        // build and compose, for thousands of trees a refill).
        const cos = Math.cos(list[k + 5]) * s;
        const sin = Math.sin(list[k + 5]) * s;
        const e = m.elements;
        e[0] = e[10] = cos;
        e[2] = -sin;
        e[8] = sin;
        e[5] = s * (0.9 + list[k + 6] * 0.3);
        e[12] = x;
        e[13] = list[k + 2];
        e[14] = z;
        mesh.setMatrixAt(idx, m);
        this.casters[type].add(x, z, m);
        this.contact.add(x, list[k + 2], z, this.crowns[type] * s * blob, this.ground);
        // Per-tree tint: slight hue/brightness drift so groves look painted, not stamped.
        const t = list[k + 6];
        const tints = mesh.instanceColor!.array;
        tints[idx * 3] = 0.88 + t * 0.2;
        tints[idx * 3 + 1] = 0.92 + t * 0.12;
        tints[idx * 3 + 2] = 0.85 + (1 - t) * 0.2;
        counts[mi]++;
      }
    for (let i = 0; i < this.meshes.length; i++) {
      const mesh = this.meshes[i];
      commitInstances(mesh, counts[i]);
      if (slices > 1) this.bound(i);
    }
    for (const c of this.casters) c.end();
    this.contact.end();
  }

  /** A slice's bounds: the box its trees stand in, grown by the largest tree's size. */
  private bound(i: number): void {
    const mesh = this.meshes[i];
    mesh.visible = mesh.count > 0;
    if (!mesh.boundingSphere || mesh.count === 0) return;
    this.boxes[i].getBoundingSphere(mesh.boundingSphere);
    const g = mesh.geometry.boundingSphere!;
    // A tree reaches `g` from its foot at scale 1, up to 1.2x taller by its tint (see rebuild).
    mesh.boundingSphere.radius += (g.center.length() + g.radius) * this.scales[i] * 1.2;
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
    for (const c of this.casters) c.dispose();
    this.contact.dispose();
    this.material.dispose();
  }
}
