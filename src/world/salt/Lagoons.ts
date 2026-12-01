import * as THREE from 'three';
import { Config } from '../../core/Config';
import { clamp } from '../../core/math';
import { mirrorUniforms } from '../../fx/Mirror';
import type { DayCycle } from '../DayCycle';
import { hash2 } from '../noise';
import type { Lagoon, SaltLayout } from './SaltLayout';
import { flyingFlamingoGeometry } from './shapes';
import { lagoonMaterial, skeinMaterial } from './materials';
import { MIRROR_LAYER } from '../../fx/Mirror';

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const sc = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);
const MAX_LAGOONS = 24;
/** Skeins per lagoon at most, and birds per skein at most. */
const SKEINS = 3;
const BIRDS = 13;

/**
 * The lagoons' red water (a disc over each lagoon in view, drawn after the shared water, its
 * own colour with a weaker mirror) and the flamingos flying in skeins round them, wide and
 * slow at a few tens of metres, wings beating in the vertex shader. Laid out again when the
 * bird has moved a way.
 */
export class Lagoons {
  readonly group = new THREE.Group();
  private readonly water: THREE.InstancedMesh;
  private readonly skeins: THREE.InstancedMesh;
  private readonly fly: THREE.InstancedBufferAttribute;
  private readonly slot: THREE.InstancedBufferAttribute;
  private readonly found: Lagoon[] = [];
  private lastX = NaN;
  private lastZ = NaN;

  constructor(private readonly L: SaltLayout) {
    const disc = new THREE.CircleGeometry(1.08, 56).rotateX(-Math.PI / 2);
    this.water = new THREE.InstancedMesh(disc, lagoonMaterial(mirrorUniforms), MAX_LAGOONS);
    this.water.count = 0;
    this.water.frustumCulled = false;
    this.water.renderOrder = 2; // over the shared water plane
    this.water.name = 'lagoon-water';
    const g = flyingFlamingoGeometry();
    const cap = MAX_LAGOONS * SKEINS * BIRDS;
    this.fly = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.slot = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    g.setAttribute('aFly', this.fly);
    g.setAttribute('aSlot', this.slot);
    this.skeins = new THREE.InstancedMesh(g, skeinMaterial(), cap);
    this.skeins.count = 0;
    this.skeins.frustumCulled = false;
    this.skeins.name = 'flamingo-skeins';
    this.skeins.layers.enable(MIRROR_LAYER);
    this.group.add(this.water, this.skeins);
  }

  update(px: number, pz: number): void {
    if (Math.hypot(px - this.lastX, pz - this.lastZ) < 60) return;
    this.lastX = px;
    this.lastZ = pz;
    const found = this.found;
    found.length = 0;
    const range = Config.render.drawDistance * 1.1;
    this.L.lagoonsNear(px, pz, range, found);
    let nw = 0;
    let nb = 0;
    const F = this.fly.array as Float32Array;
    const S = this.slot.array as Float32Array;
    for (const lg of found) {
      if (nw >= MAX_LAGOONS) break;
      q.setFromAxisAngle(up, lg.yaw);
      m.compose(p.set(lg.x, Config.world.waterLevel + 0.02, lg.z), q, sc.set(lg.rx, 1, lg.rz));
      this.water.setMatrixAt(nw++, m);
      // Skeins: one to three, each a line of birds swept back in a shallow V.
      const hx = Math.round(lg.x);
      const hz = Math.round(lg.z);
      const n = 1 + Math.floor(hash2(hx, hz, 201) * SKEINS);
      for (let k = 0; k < n; k++) {
        const R = Math.max(lg.rx, lg.rz) * (1.2 + hash2(hx + k, hz, 202) * 1.4);
        const a0 = hash2(hx, hz + k, 203) * Math.PI * 2;
        const v = (11 + hash2(hx + k, hz + k, 204) * 3) * (hash2(hx - k, hz, 205) < 0.5 ? -1 : 1);
        const h = 22 + hash2(hx, hz - k, 206) * 40;
        const birds = 6 + Math.floor(hash2(hx + 2 * k, hz, 207) * (BIRDS - 6));
        m.makeTranslation(lg.x, 0, lg.z);
        for (let b = 0; b < birds; b++) {
          const i = nb++;
          this.skeins.setMatrixAt(i, m);
          F.set([R, a0, v, h], i * 4);
          // A shallow V: alternate sides, each pair further back.
          const side = b === 0 ? 0 : (b % 2 === 0 ? 1 : -1) * Math.ceil(b / 2) * 1.9;
          const back = Math.ceil(b / 2) * 2.6 + (hash2(i, k, 208) - 0.5) * 0.6;
          S.set([side, back, b * 0.7 + hash2(i, hz, 209) * 0.8], i * 3);
        }
      }
    }
    this.water.count = nw;
    this.water.instanceMatrix.needsUpdate = true;
    this.skeins.count = nb;
    this.skeins.instanceMatrix.needsUpdate = true;
    this.fly.needsUpdate = true;
    this.slot.needsUpdate = true;
  }

  frame(day: DayCycle, time: number): void {
    const u = (this.water.material as THREE.ShaderMaterial).uniforms;
    const pal = day.palette;
    // The water's own colour takes the hour's light: full by day, dim and cool by night.
    const lum = clamp((pal.fog.r * 0.3 + pal.fog.g * 0.55 + pal.fog.b * 0.15) * 1.5, 0.15, 1.05);
    (u.uLight.value as THREE.Color).copy(pal.hemiSky).lerp(pal.sun, 0.4).multiplyScalar(lum);
    (u.uSun.value as THREE.Color).copy(pal.sun);
    (u.uSunDir.value as THREE.Vector3).copy(day.sunDir);
    u.uTime.value = time;
  }

  dispose(): void {
    this.water.geometry.dispose();
    (this.water.material as THREE.Material).dispose();
    this.water.dispose();
    this.skeins.geometry.dispose();
    (this.skeins.material as THREE.Material).dispose();
    this.skeins.dispose();
  }
}
