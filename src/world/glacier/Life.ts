import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import { commitInstances } from '../instances';
import { withMist } from '../Mist';
import { getToonGradient } from '../Terrain';
import { colored, painted } from '../Trees';
import type { GlacierLayout } from './GlacierLayout';
import { penguinPose, type PenguinGroup, type PenguinPose } from './GlacierSites';
import { penguinGeometry } from './shapes';

/** Most penguins drawn on the move at once; how far round the bird they are placed. */
const PENGUINS = 260;
const REACH = 520;
/** The petrels that come to fly alongside. */
const PETRELS = 6;
/** A visit: in from behind (s), alongside (Config), away (s). */
const IN = 4;
const OUT = 5;
/** Petrels are drawn larger than life: at their real size alongside they are specks. */
const PETREL = new THREE.Vector3(2.6, 2.6, 2.6);

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'YXZ');
const p = new THREE.Vector3();
const one = new THREE.Vector3(1, 1, 1);

/**
 * A snow petrel (~0.9 m across), facing +z: all white but for its black eye and bill, short
 * rounded wings (`aWing`: 0 at the body, 1 at the tips, for the flap).
 */
function petrelGeometry(): THREE.BufferGeometry {
  const tag = (g: THREE.BufferGeometry, w: number): THREE.BufferGeometry => {
    const pos = g.getAttribute('position');
    const a = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) a[i] = w * Math.min(1, Math.abs(pos.getX(i)) / 0.45);
    g.setAttribute('aWing', new THREE.BufferAttribute(a, 1));
    return g;
  };
  const parts: THREE.BufferGeometry[] = [
    tag(
      painted(new THREE.IcosahedronGeometry(1, 0).scale(0.08, 0.075, 0.22), (_x, y, _z, o) =>
        o.set(y < 0 ? '#e6edf2' : '#fbfcfd'),
      ),
      0,
    ),
    tag(colored(new THREE.BoxGeometry(0.03, 0.03, 0.07).translate(0, 0.02, 0.24), '#1e2126'), 0),
    tag(colored(new THREE.BoxGeometry(0.09, 0.02, 0.03).translate(0, 0.045, 0.17), '#1e2126'), 0),
    tag(
      colored(
        new THREE.ConeGeometry(0.06, 0.18, 3).rotateX(Math.PI / 2).translate(0, 0, -0.27),
        '#f4f7f9',
      ),
      0,
    ),
  ];
  for (const s of [-1, 1]) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.08);
    shape.quadraticCurveTo(0.3, 0.06, 0.46, -0.04);
    shape.lineTo(0.38, -0.1);
    shape.lineTo(0, -0.08);
    const g = new THREE.ShapeGeometry(shape, 3).rotateX(-Math.PI / 2);
    if (s < 0) g.scale(-1, 1, 1);
    parts.push(tag(colored(g, '#f6f8fa'), 1));
  }
  const g = mergeGeometries(
    parts.map((x) => (x.index ? x.toNonIndexed() : x)),
    false,
  )!;
  return g;
}

/** Petrels flutter in quick beats and glide, wings beating in the vertex shader. */
function petrelMaterial(time: { value: number }): THREE.MeshToonMaterial {
  const m = withMist(
    new THREE.MeshToonMaterial({
      vertexColors: true,
      gradientMap: getToonGradient(),
      side: THREE.DoubleSide,
    }),
  );
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uPetrelTime = time;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aWing;\nuniform float uPetrelTime;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  float pPh = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.23;
  float pBurst = smoothstep(-0.1, 0.5, sin(uPetrelTime * 1.3 + pPh));
  transformed.y += sin(uPetrelTime * 17.0 + pPh * 3.0) * 0.2 * aWing * pBurst + aWing * 0.04;
#endif`,
      );
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}|petrel`;
  return m;
}

/**
 * The Glacier Shelf's life on the move round the bird: bands of penguins porpoising down the
 * rifts and out at sea, leaping clear in low arcs; lines of them tobogganing on their bellies
 * from the huddles toward the edge and plodding back; and now and then a few snow petrels
 * that come up from behind to fly alongside the bird for a while, then peel away.
 */
export class GlacierLife {
  readonly group = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly penguins: THREE.InstancedMesh;
  private readonly petrels: THREE.InstancedMesh;
  private readonly petrelMat: THREE.MeshToonMaterial;
  private readonly groups: PenguinGroup[] = [];
  private readonly pose: PenguinPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, lie: 0 };
  /** Petrels' visit: s into it (<0: waiting), the side they fly on. */
  private visit = -20;
  private side = 1;
  private lx = NaN;
  private lz = NaN;
  private bx = 0;
  private by = 0;
  private bz = 0;
  private byaw = 0;
  private bspeed = 0;

  constructor(private readonly L: GlacierLayout) {
    const mat = withMist(
      new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
    );
    this.penguins = new THREE.InstancedMesh(penguinGeometry(), mat, PENGUINS);
    this.penguins.name = 'penguins-moving';
    this.petrelMat = petrelMaterial(this.time);
    this.petrels = new THREE.InstancedMesh(petrelGeometry(), this.petrelMat, PETRELS);
    this.petrels.name = 'petrels';
    for (const mesh of [this.penguins, this.petrels]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  /** The bird's drawn pose this frame (the petrels fly by it). */
  bird(x: number, y: number, z: number, yaw: number, speed: number): void {
    this.bx = x;
    this.by = y;
    this.bz = z;
    this.byaw = yaw;
    this.bspeed = speed;
  }

  /** Gather the groups near (px, pz) when the bird has moved on a way. */
  update(px: number, pz: number): void {
    if (Math.hypot(px - this.lx, pz - this.lz) < 60) return;
    this.lx = px;
    this.lz = pz;
    this.L.sites.penguinsNear(px, pz, REACH, this.groups);
  }

  frame(dt: number, time: number): void {
    this.time.value = time;
    this.placePenguins(time);
    this.placePetrels(Math.min(dt, 0.1));
  }

  private placePenguins(time: number): void {
    const P = this.pose;
    const r2 = REACH * REACH;
    let n = 0;
    for (const g of this.groups)
      for (let k = 0; k < g.n && n < PENGUINS; k++) {
        penguinPose(g, k, time, P);
        // Under the water between leaps: not drawn.
        if (P.y < -1.2) continue;
        if ((P.x - this.lx) ** 2 + (P.z - this.lz) ** 2 > r2) continue;
        // Lying, the body tips forward onto its belly, nose up by `pitch`.
        e.set(P.lie * (Math.PI / 2 - P.pitch), P.yaw, 0);
        q.setFromEuler(e);
        m4.compose(p.set(P.x, P.y + P.lie * 0.25, P.z), q, one);
        this.penguins.setMatrixAt(n++, m4);
      }
    commitInstances(this.penguins, n);
  }

  /**
   * The petrels' visit, in the bird's frame: up from behind and below on one side, a loose
   * cluster holding station a little ahead (in sight of the camera), fluttering and swaying,
   * then banking away outward and up. Then a wait.
   */
  private placePetrels(dt: number): void {
    const K = Config.glacier;
    const stay = K.petrelsStay;
    let n = 0;
    const flying = this.bspeed > 5 && K.petrelsEvery > 0;
    if (flying) this.visit += dt;
    if (this.visit >= IN + stay + OUT) {
      this.visit = -K.petrelsEvery * (0.6 + 0.8 * Math.random());
      this.side = Math.random() < 0.5 ? -1 : 1;
    }
    if (this.visit >= 0 && flying) {
      const v = this.visit;
      const fx = Math.sin(this.byaw);
      const fz = Math.cos(this.byaw);
      for (let k = 0; k < PETRELS; k++) {
        // Each its own place in the cluster, coming and going a little apart.
        const lag = k * 0.35;
        const tIn = smoothstep(lag, IN + lag, v);
        const tOut = smoothstep(IN + stay + lag * 0.5, IN + stay + OUT, v);
        const sway = Math.sin(v * 0.9 + k * 1.7) * 1.4;
        const sx = 7 + ((k * 0.618) % 1) * 7;
        const sy = 1 + ((k * 0.41) % 1) * 4;
        const sz = 2 + ((k * 0.73) % 1) * 9;
        const side = this.side * (lerp(sx + 8, sx + sway, tIn) + tOut * 35);
        const up = lerp(sy - 7, sy + sway * 0.4, tIn) + tOut * 20;
        const ahead = lerp(-35, sz, tIn) - tOut * 12;
        const x = this.bx + fx * ahead - fz * side;
        const z = this.bz + fz * ahead + fx * side;
        const y = Math.max(this.by + up, this.L.ground(x, z) + 3);
        e.set(
          0,
          this.byaw + this.side * tOut * 0.5,
          clamp(-this.side * tOut * 0.9 + sway * 0.08, -1, 1),
        );
        q.setFromEuler(e);
        m4.compose(p.set(x, y, z), q, PETREL);
        this.petrels.setMatrixAt(n++, m4);
      }
    }
    commitInstances(this.petrels, n);
  }

  dispose(): void {
    for (const mesh of [this.penguins, this.petrels]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}
