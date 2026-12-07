import * as THREE from 'three';
import { Config } from '../../core/Config';
import { clamp, smoothstep } from '../../core/math';
import type { Rumble } from '../../levels/World';
import type { DayCycle } from '../DayCycle';
import { commitInstances } from '../instances';
import type { GlacierLayout } from './GlacierLayout';
import { calveSpot, type CalveSpot } from './GlacierSites';
import { seracGeometry } from './geometry';
import { blowMaterial, iceMaterial } from './materials';

const PUFFS = 14;
/** s: the slab trembles, topples, then floats off and sinks. */
const TREMBLE = 1.4;
const TOPPLE = 2.3;
const FLOAT = 26;
/** m/s sound carries over the water. */
const SOUND = 343;

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const sc = new THREE.Vector3();

/**
 * Now and then, somewhere ahead of the bird and facing it, a slab of an ice cliff breaks off:
 * it trembles, tips out from its foot and falls flat into the sea, throwing up a plume of
 * spray, then floats off as a bergy bit and slowly settles. Its boom reaches the bird as
 * long after as the sound takes to cross the water (`rumble`, which the audio sounds).
 */
export class Calving {
  readonly group = new THREE.Group();
  readonly rumble: Rumble = { loud: 0, near: 0 };
  private readonly pivot = new THREE.Group();
  private readonly slab: THREE.Mesh;
  private readonly puffs: THREE.InstancedMesh;
  private readonly spot: CalveSpot = { x: 0, z: 0, nx: 0, nz: 1, w: 1, h: 1, d: 1 };
  private readonly rand = Math.random;
  /** s until the next calving (counts down while idle), or since this one began. */
  private wait = 10;
  private t = -1;
  private boomAt = -1;
  private boomLoud = 0;
  private boomNear = 0;
  private bx = 0;
  private bz = 0;
  private byaw = 0;
  private known = false;

  constructor(private readonly L: GlacierLayout) {
    this.slab = new THREE.Mesh(seracGeometry(0.17), iceMaterial());
    this.slab.name = 'calving';
    this.pivot.add(this.slab);
    this.puffs = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      blowMaterial(),
      PUFFS,
    );
    this.puffs.name = 'calving-spray';
    this.puffs.frustumCulled = false;
    this.puffs.count = 0;
    this.pivot.visible = false;
    this.group.add(this.pivot, this.puffs);
  }

  /** Where the bird is (each frame). */
  bird(x: number, z: number, yaw: number): void {
    this.bx = x;
    this.bz = z;
    this.byaw = yaw;
    this.known = true;
  }

  frame(dt: number, day: DayCycle): void {
    const K = Config.glacier;
    dt = Math.min(dt, 0.1);
    if (this.boomAt >= 0) {
      this.boomAt -= dt;
      if (this.boomAt < 0) {
        this.rumble.loud = this.boomLoud;
        this.rumble.near = this.boomNear;
      }
    }
    if (this.t < 0) {
      this.wait -= dt;
      if (this.wait > 0 || !this.known || K.calveEvery <= 0) return;
      this.wait = K.calveEvery * (0.6 + 0.8 * this.rand());
      if (!calveSpot(this.L, this.bx, this.bz, this.byaw, this.rand, this.spot)) return;
      this.begin();
    }
    this.t += dt;
    this.pose(this.t);
    this.spray(this.t - TREMBLE - TOPPLE, day);
    if (this.t > TREMBLE + TOPPLE + FLOAT) {
      this.t = -1;
      this.pivot.visible = false;
      this.puffs.count = 0;
    }
  }

  private begin(): void {
    const S = this.spot;
    this.t = 0;
    this.pivot.visible = true;
    // The slab's frame: local +z out from the face, x along it; scaled to its size, its back
    // against the face and its foot at the water, pivoting on its outer lower edge.
    this.slab.scale.set(S.w, S.h, S.d * 1.6);
    this.slab.position.set(0, -0.6, -S.d * 0.5);
    this.pivot.rotation.set(0, Math.atan2(-S.nx, -S.nz), 0, 'YXZ');
  }

  /** The slab at s into the calving: trembling, toppling out, then afloat and settling. */
  private pose(t: number): void {
    const S = this.spot;
    const P = this.pivot;
    // It leans back against the face at first (the cliff rounds back toward its lip).
    let tilt = -0.07;
    let y = 0;
    let out = 0;
    if (t < TREMBLE) tilt += 0.012 * Math.sin(t * 47) * smoothstep(0, TREMBLE, t);
    else if (t < TREMBLE + TOPPLE) {
      // Toppling under gravity: slowly at first, then all at once.
      const u = (t - TREMBLE) / TOPPLE;
      tilt += (Math.PI / 2 + 0.07) * u * u;
      y = -1.5 * smoothstep(0.85, 1, u);
    } else {
      // Afloat: it bobs as the water settles, drifts out and slowly founders.
      const f = t - TREMBLE - TOPPLE;
      tilt = Math.PI / 2 + 0.08 * Math.sin(f * 1.9) * Math.exp(-f * 0.25);
      y = -1.5 - S.d * 0.5 * smoothstep(0, 3, f) - S.d * 1.5 * smoothstep(FLOAT - 8, FLOAT, f);
      out = f * 0.6;
    }
    P.position.set(S.x - S.nx * (2 + out), y, S.z - S.nz * (2 + out));
    P.rotation.x = tilt;
  }

  /** The plume thrown up as it lands (s after it lands; nothing before). */
  private spray(s: number, day: DayCycle): void {
    const S = this.spot;
    if (s < 0 || s > 5) {
      this.puffs.count = 0;
      return;
    }
    if (s < 0.02 && this.boomAt < 0) {
      // The boom sets out across the water.
      const d = Math.hypot(S.x - this.bx, S.z - this.bz);
      this.boomAt = d / SOUND;
      this.boomLoud = Config.glacier.calveLoud * clamp(1.3 - d / 400, 0.35, 1);
      this.boomNear = clamp(1 - d / 300, 0, 1);
    }
    // Along the line where the slab's top struck, out from the foot by its height.
    const tx = -S.nz;
    const tz = S.nx;
    const rise = smoothstep(0, 1.4, s);
    const fade = 1 - smoothstep(1.5, 5, s);
    for (let k = 0; k < PUFFS; k++) {
      const a = (k / (PUFFS - 1) - 0.5) * S.w * 1.2;
      const o = S.h * (0.35 + 0.65 * ((k * 0.618) % 1));
      const r = (3 + S.w * 0.18) * (0.5 + rise) * (0.7 + 0.3 * ((k * 0.37) % 1));
      p.set(
        S.x - S.nx * (2 + o) + tx * a,
        r * 0.6 + rise * S.h * 0.3 * ((k * 0.53) % 1),
        S.z - S.nz * (2 + o) + tz * a,
      );
      m.compose(p, q.identity(), sc.set(r, r * 1.3, r));
      this.puffs.setMatrixAt(k, m);
    }
    commitInstances(this.puffs, PUFFS);
    const mat = this.puffs.material as THREE.MeshBasicMaterial;
    mat.opacity = 0.6 * fade;
    mat.color.copy(day.palette.fog).lerp(day.palette.sun, 0.3).multiplyScalar(1.15);
  }

  dispose(): void {
    this.slab.geometry.dispose();
    (this.slab.material as THREE.Material).dispose();
    this.puffs.geometry.dispose();
    (this.puffs.material as THREE.Material).dispose();
    this.puffs.dispose();
  }
}
