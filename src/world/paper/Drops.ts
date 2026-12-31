import * as THREE from 'three';
import { Config } from '../../core/Config';
import { markUsed } from '../instances';
import { petalAt, type FallingPetal } from './bursts';
import type { PaintMap } from './PaintMap';
import type { PaperLayout } from './PaperLayout';
import { PIGMENTS } from './pigments';

const DROPS = 96;
/** Numbers per drop: position, velocity, pigment, size (0: free). */
const N = 8;
const PETALS = 420;
/** Per petal: position, velocity, spin phase, life, pigment. */
const M = 9;
const G = 13;
/** Room for a poppy's great petals besides. */
const GREAT = 72;

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const p = new THREE.Vector3();
const v = new THREE.Vector3();
const s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const col = new THREE.Color();

/**
 * Paint in the air: the drops a wingbeat throws ahead of the bird, which fall and blot the
 * paper where they land, and the storm of paper petals a flower throws up as it bursts.
 */
export class Drops {
  readonly group = new THREE.Group();
  private readonly drops = new Float32Array(DROPS * N);
  private readonly petals = new Float32Array(PETALS * M);
  private readonly dropMesh: THREE.InstancedMesh;
  private readonly petalMesh: THREE.InstancedMesh;
  private nextDrop = 0;
  private nextPetal = 0;
  private flying = 0;

  constructor(
    private readonly L: PaperLayout,
    private readonly paint: PaintMap,
  ) {
    // Bright enough to read as wet, short of blooming away.
    this.dropMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.5, 1),
      new THREE.MeshBasicMaterial(),
      DROPS,
    );
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [-0.5, 0, 0, 0, 0.22, 0.75, 0, 0, -0.75, 0.5, 0, 0, 0, 0, -0.75, 0, 0.22, 0.75],
        3,
      ),
    );
    this.petalMesh = new THREE.InstancedMesh(
      g,
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      PETALS + GREAT,
    );
    for (const [x, n] of [
      [this.dropMesh, 'paint-drops'],
      [this.petalMesh, 'paper-confetti'],
    ] as const) {
      x.setColorAt(0, col.set('#fff'));
      x.name = n;
      x.count = 0;
      x.frustumCulled = false;
      this.group.add(x);
    }
  }

  /** A drop from (x, y, z) at velocity (vx, vy, vz); `size` 0..1+ also scales its blot. */
  drop(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    pigment: number,
    size: number,
  ): void {
    const o = this.nextDrop * N;
    this.nextDrop = (this.nextDrop + 1) % DROPS;
    this.drops.set([x, y, z, vx, vy, vz, pigment, size], o);
  }

  /** A wingbeat's worth, thrown ahead and to both sides. */
  flap(x: number, y: number, z: number, yaw: number, speed: number, pigment: number): void {
    const n = Config.paper.drops;
    for (let k = 0; k < n; k++) {
      const side = (k + 0.5) / n - 0.5;
      const a = yaw + side * 1.3 + (Math.random() - 0.5) * 0.2;
      const f = speed * (1.15 + Math.random() * 0.75);
      const wx = Math.cos(yaw) * side * 3;
      const wz = -Math.sin(yaw) * side * 3;
      this.drop(
        x + wx,
        y,
        z + wz,
        Math.sin(a) * f,
        5 + Math.random() * 7,
        Math.cos(a) * f,
        pigment,
        0.7 + Math.random() * 0.6,
      );
    }
  }

  /** A roll's worth: a wheel of drops flung out to both sides as the wings come round. */
  roll(x: number, y: number, z: number, yaw: number, speed: number, pigment: number): void {
    const n = Config.paper.rollDrops;
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const out = Math.cos(a) * (16 + Math.random() * 12);
      const f = speed * (0.9 + Math.random() * 0.5);
      this.drop(
        x + rx * Math.cos(a) * 2,
        y + Math.sin(a) * 2,
        z + rz * Math.cos(a) * 2,
        Math.sin(yaw) * f + rx * out,
        4 + Math.sin(a) * 11,
        Math.cos(yaw) * f + rz * out,
        pigment,
        0.8 + Math.random() * 0.5,
      );
    }
  }

  /** A flower's burst: petals up and out from its heart. */
  burst(x: number, y: number, z: number, pigment: number, share: number): void {
    const n = Math.min(PETALS, Math.round(Config.paper.petals * share));
    for (let k = 0; k < n; k++) {
      const o = this.nextPetal * M;
      this.nextPetal = (this.nextPetal + 1) % PETALS;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random());
      const up = 13 + Math.random() * 25;
      const out = 5 + r * 19;
      this.petals.set(
        [
          x + Math.sin(a) * r * 9,
          y + 2 + Math.random() * 4,
          z + Math.cos(a) * r * 9,
          Math.sin(a) * out,
          up,
          Math.cos(a) * out,
          Math.random() * 40,
          7 + Math.random() * 7,
          // A third of them white.
          Math.random() < 0.33 ? -1 : pigment,
        ],
        o,
      );
    }
    this.flying = 14;
  }

  step(dt: number): void {
    const D = this.drops;
    for (let o = 0; o < D.length; o += N) {
      if (D[o + 7] <= 0) continue;
      D[o + 4] -= G * dt;
      D[o] += D[o + 3] * dt;
      D[o + 1] += D[o + 4] * dt;
      D[o + 2] += D[o + 5] * dt;
      if (D[o + 1] > 90) continue;
      const g = Math.max(this.L.height(D[o], D[o + 2]), Config.world.waterLevel);
      if (D[o + 1] > g) continue;
      const K = Config.paper;
      this.paint.spread(
        D[o],
        D[o + 2],
        K.dropReach * D[o + 7],
        0.9,
        K.dropReach * 0.6,
        PIGMENTS[D[o + 6]].rgb,
      );
      D[o + 7] = 0;
    }
  }

  /**
   * (bx, bz) and `yaw`: the bird's place and heading, for what flies too near the lens. `fall`:
   * the petals a poppy shed, on their way down.
   */
  frame(
    dt: number,
    light: number,
    bx: number,
    bz: number,
    yaw: number,
    fall: readonly FallingPetal[],
  ): void {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const D = this.drops;
    let n = 0;
    for (let o = 0; o < D.length; o += N) {
      if (D[o + 7] <= 0) continue;
      // Between the bird and the eye behind it a drop would fill the screen.
      const ahead = (D[o] - bx) * fx + (D[o + 2] - bz) * fz;
      if (ahead < 1.5 && ahead > -24) continue;
      // Drawn out along their fall, and full size only once well clear of the wings.
      const grown = Math.min(1, Math.max(0.35, ahead / 24));
      v.set(D[o + 3], D[o + 4], D[o + 5]);
      const sp = v.length();
      q.setFromUnitVectors(UP, v.multiplyScalar(1 / Math.max(sp, 0.01)));
      const k = (0.2 + D[o + 7] * 0.5) * grown;
      m.compose(p.set(D[o], D[o + 1], D[o + 2]), q, s.set(k, k * (1 + sp * 0.045), k));
      this.dropMesh.setMatrixAt(n, m);
      this.tint(D[o + 6], light * 1.15);
      this.dropMesh.setColorAt(n++, col);
    }
    this.commit(this.dropMesh, n);
    n = 0;
    if (this.flying > 0) {
      this.flying -= dt;
      const P = this.petals;
      for (let o = 0; o < P.length; o += M) {
        if (P[o + 7] <= 0) continue;
        P[o + 7] -= dt;
        const drag = Math.exp(-1.5 * dt);
        const ph = P[o + 6] + P[o + 7] * 3;
        P[o + 3] = P[o + 3] * drag + Math.sin(ph) * 5 * dt;
        P[o + 5] = P[o + 5] * drag + Math.cos(ph * 0.8) * 5 * dt;
        // They fall at a flutter, not a drop.
        P[o + 4] = Math.max(P[o + 4] * drag - 7 * dt, -3.2);
        P[o] += P[o + 3] * dt;
        P[o + 1] += P[o + 4] * dt;
        P[o + 2] += P[o + 5] * dt;
        e.set(ph * 1.1, ph * 0.7, Math.sin(ph) * 1.2);
        const k = 1.5 * Math.min(1, P[o + 7] * 0.7);
        m.compose(p.set(P[o], P[o + 1], P[o + 2]), q.setFromEuler(e), s.set(k, k, k));
        this.petalMesh.setMatrixAt(n, m);
        // Each turn catches the light.
        this.tint(P[o + 8], light * (0.82 + 0.3 * Math.sin(ph * 1.1)));
        this.petalMesh.setColorAt(n++, col);
      }
    }
    for (const f of fall) {
      if (f.dur <= 0) continue;
      petalAt(f, p);
      const ahead = (p.x - bx) * fx + (p.z - bz) * fz;
      const aside = Math.abs((p.x - bx) * fz - (p.z - bz) * fx);
      if (ahead < 3 && ahead > -26 && aside < 14) continue; // not across the lens
      const ph = f.t * 2.4 + f.r;
      e.set(Math.sin(ph) * 0.9, ph * 0.6, Math.cos(ph * 0.8) * 0.9);
      const k = 5.5 * Math.min(1, f.t * 2.5);
      m.compose(p, q.setFromEuler(e), s.set(k * 1.5, k, k));
      this.petalMesh.setMatrixAt(n, m);
      this.tint(f.pigment, light * (0.95 + 0.25 * Math.sin(ph)));
      this.petalMesh.setColorAt(n++, col);
    }
    this.commit(this.petalMesh, n);
  }

  private tint(pigment: number, k: number): void {
    if (pigment < 0) col.setRGB(0.92, 0.88, 0.8);
    else {
      const c = PIGMENTS[pigment].rgb;
      col.setRGB(c[0] * c[0], c[1] * c[1], c[2] * c[2]);
    }
    col.multiplyScalar(k);
  }

  private commit(x: THREE.InstancedMesh, n: number): void {
    x.count = n;
    markUsed(x.instanceMatrix, n);
    markUsed(x.instanceColor!, n);
  }

  /** A fresh sheet: nothing in the air. */
  clear(): void {
    this.drops.fill(0);
    this.petals.fill(0);
    this.flying = 0;
  }

  dispose(): void {
    for (const x of [this.dropMesh, this.petalMesh]) {
      x.geometry.dispose();
      (x.material as THREE.Material).dispose();
      x.dispose();
    }
  }
}
