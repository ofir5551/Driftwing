import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { markUsed } from '../instances';
import { cranePose, FLOCK, GREAT, greatCranePose, type CranePose } from './cranes';
import type { Flowers } from './Flowers';
import { paintDepth, paperMaterial, type PaintOptions } from './paint';
import type { Flower, PaperLayout } from './PaperLayout';
import { PIGMENTS } from './pigments';
import { craneShape } from './shapes';

const CAP = 120;
/** m within which flocks are drawn. */
const REACH = 720;

/** Each wing turns about the crane's back by the instance's own angle. */
const BEAT: NonNullable<PaintOptions['vertex']> = {
  pars: 'attribute float aWing;\nattribute float aBeat;',
  body: /* glsl */ `{
  float w = abs(aWing);
  // The tips lag behind the stroke a little.
  float a = aBeat * (0.8 + 0.2 * w);
  transformed.x = mix(transformed.x, aWing * cos(a), step(0.001, w));
  transformed.y += w * sin(a);
}`,
};

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'YXZ');
const p = new THREE.Vector3();
const s = new THREE.Vector3();
const pose: CranePose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, wing: 0 };

/** The origami cranes: a sleeping flock round every flower, and the great one on its lake. */
export class CraneFlock {
  readonly mesh: THREE.InstancedMesh;
  private readonly beat = new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1);
  private readonly ink = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
  private readonly near: Flower[] = [];
  private lastX = NaN;
  private lastZ = NaN;
  private n = 0;

  constructor(
    private readonly L: PaperLayout,
    private readonly flowers: Flowers,
  ) {
    const g = craneShape();
    g.setAttribute('aBeat', this.beat);
    g.setAttribute('aInk', this.ink);
    const o: PaintOptions = { own: true, vertex: BEAT };
    this.mesh = new THREE.InstancedMesh(g, paperMaterial(o, true), CAP);
    this.mesh.customDepthMaterial = paintDepth(o);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.name = 'paper-cranes';
  }

  private put(scale: number, pigment: number, cover: number): void {
    if (this.n >= CAP) return;
    e.set(0, pose.yaw, pose.bank);
    m.compose(p.set(pose.x, pose.y, pose.z), q.setFromEuler(e), s.setScalar(scale));
    this.mesh.setMatrixAt(this.n, m);
    this.beat.setX(this.n, pose.wing);
    const c = PIGMENTS[pigment].rgb;
    this.ink.setXYZW(this.n, c[0], c[1], c[2], cover);
    this.n++;
  }

  frame(x: number, z: number): void {
    if (!((x - this.lastX) ** 2 + (z - this.lastZ) ** 2 < 60 * 60)) {
      this.lastX = x;
      this.lastZ = z;
      this.near.length = 0;
      this.L.flowersNear(x, z, REACH, this.near);
    }
    this.n = 0;
    const home = this.L.flower(0, 0)!;
    const w = this.flowers.state(home);
    if (Math.hypot(x - this.L.nest.x, z - this.L.nest.z) < Config.render.drawDistance + 260) {
      const since = w ? w.since : -1;
      greatCranePose(this.L, since, pose);
      this.put(GREAT, home.pigment, 0.9 * smoothstep(1.2, 4, since));
    }
    for (const f of this.near) {
      const since = this.flowers.state(f)?.since ?? -1;
      for (let k = 0; k < FLOCK; k++) {
        cranePose(this.L, f, k, since, pose);
        // Every third stays white: the flock keeps some of the paper it came from.
        this.put(2.1, f.pigment, k % 3 === 2 ? 0 : smoothstep(0.4, 1.4, since - k * 0.2));
      }
    }
    this.mesh.count = this.n;
    markUsed(this.mesh.instanceMatrix, this.n);
    markUsed(this.beat, this.n);
    markUsed(this.ink, this.n);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.customDepthMaterial?.dispose();
    this.mesh.dispose();
  }
}
