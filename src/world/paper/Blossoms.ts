import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';
import { commitInstances, markUsed } from '../instances';
import type { Flowers } from './Flowers';
import { paintDepth, paperMaterial, type PaintOptions } from './paint';
import type { Flower, PaperLayout } from './PaperLayout';
import { PIGMENTS } from './pigments';
import { heartShape, petalShape, stemShape } from './shapes';

const CAP = 40;
/** Of one kind in reach at once (a sixth of them, and room to spare). */
const EACH = 14;

/** Folds each petal up about its hinge by how far the flower is open. */
const UNFOLD: NonNullable<PaintOptions['vertex']> = {
  pars: 'attribute vec4 aPetal;\nattribute vec3 aLie;\nattribute vec2 aBloom;',
  body: /* glsl */ `if (aPetal.w >= 0.0) {
  float ring = aPetal.z;
  // The outer petals fall open first, the inner ones follow; none quite together.
  float o = clamp(aBloom.x * 1.5 - ring * 0.17 - aPetal.w * 0.16, 0.0, 1.0);
  o = o * o * (3.0 - 2.0 * o);
  float over = sin(o * 3.14159) * 0.16;
  float a = mix(aLie.z, aLie.x, o + over);
  a += 0.035 * sin(uPaintTime * 0.8 + aPetal.x * 3.0 + aBloom.y);
  vec3 b = transformed;
  b.x *= mix(0.4, 1.0, o);
  // A tip that will curl over stands straight in the bud.
  if (b.y < 0.0) b.y *= o;
  float c = cos(a), s = sin(a);
  float z = b.z * c - b.y * s + aPetal.y * mix(0.7, 1.0, o);
  float y = b.y * c + b.z * s + aLie.y;
  float ca = cos(aPetal.x), sa = sin(aPetal.x);
  transformed = vec3(b.x * ca + z * sa, y, z * ca - b.x * sa);
} else transformed.xz *= mix(0.6, 1.0, aBloom.x); // a seed head, drawn in under the bud`,
};

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const s = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);
const col = new THREE.Color();

/**
 * The giant flowers. Asleep, each is a tall folded bud, the one coloured thing in a white
 * country, so it calls from far off; near the bird it opens (`Flowers` says how far), and its
 * heart, dim until then, burns.
 */
export class Blossoms {
  readonly group = new THREE.Group();
  /** One mesh for each kind of flower (`KIND`). */
  private readonly petals: THREE.InstancedMesh[];
  private readonly stems: THREE.InstancedMesh;
  private readonly hearts: THREE.InstancedMesh;
  private readonly bloom: THREE.InstancedBufferAttribute[];
  private readonly ink: THREE.InstancedBufferAttribute[];
  /** Which of its kind's instances each near flower is. */
  private readonly slot: number[] = [];
  private readonly stemInk = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
  private readonly near: Flower[] = [];
  private lastX = NaN;
  private lastZ = NaN;

  constructor(
    private readonly L: PaperLayout,
    private readonly flowers: Flowers,
  ) {
    const o: PaintOptions = { own: true, vertex: UNFOLD };
    const attr = (n: number): THREE.InstancedBufferAttribute[] =>
      PIGMENTS.map(() => new THREE.InstancedBufferAttribute(new Float32Array(EACH * n), n));
    this.bloom = attr(2);
    this.ink = attr(4);
    const mat = paperMaterial(o, true);
    const depth = paintDepth(o);
    this.petals = PIGMENTS.map((_, k) => {
      const g = petalShape(k);
      g.setAttribute('aBloom', this.bloom[k]);
      g.setAttribute('aInk', this.ink[k]);
      const x = new THREE.InstancedMesh(g, mat, EACH);
      x.customDepthMaterial = depth;
      x.castShadow = true;
      return x;
    });
    const st = stemShape(Config.paper.stem);
    st.setAttribute('aInk', this.stemInk);
    this.stems = new THREE.InstancedMesh(st, paperMaterial({ own: true }, true), CAP);
    this.stems.castShadow = true;
    this.hearts = new THREE.InstancedMesh(
      heartShape(),
      new THREE.MeshBasicMaterial({ color: '#fff' }),
      CAP,
    );
    this.hearts.setColorAt(0, col.set('#fff'));
    for (const [x, n] of [
      ...this.petals.map((x, k) => [x, `paper-petals-${k}`] as const),
      [this.stems, 'paper-stems'],
      [this.hearts, 'paper-hearts'],
    ] as const) {
      x.name = n;
      x.count = 0;
      x.frustumCulled = false;
      this.group.add(x);
    }
  }

  update(x: number, z: number): void {
    if ((x - this.lastX) ** 2 + (z - this.lastZ) ** 2 < 60 * 60) return;
    this.lastX = x;
    this.lastZ = z;
    this.near.length = 0;
    this.L.flowersNear(x, z, Config.render.drawDistance + 60, this.near);
    if (this.near.length > CAP) this.near.length = CAP;
    const count = PIGMENTS.map(() => 0);
    this.near.forEach((f, k) => {
      m.compose(p.set(f.x, f.heart, f.z), q.setFromAxisAngle(UP, f.yaw), s);
      const n = Math.min(count[f.pigment]++, EACH - 1);
      this.slot[k] = n;
      this.petals[f.pigment].setMatrixAt(n, m);
      this.stems.setMatrixAt(k, m);
      this.hearts.setMatrixAt(k, m);
    });
    this.petals.forEach((x, k) => commitInstances(x, Math.min(count[k], EACH)));
    for (const i of [this.stems, this.hearts]) commitInstances(i, this.near.length);
  }

  frame(time: number, day: DayCycle): void {
    const dark = smoothstep(0.25, 0.9, day.palette.stars);
    for (let k = 0; k < this.near.length; k++) {
      const f = this.near[k];
      const w = this.flowers.state(f);
      const c = PIGMENTS[f.pigment].rgb;
      const n = this.slot[k];
      this.bloom[f.pigment].setXY(n, w?.open ?? 0, f.i * 2.1 + f.j * 3.7);
      this.ink[f.pigment].setXYZW(n, c[0], c[1], c[2], 1);
      // Its stem is bare until the colour runs out over the land.
      const st = w && w.since >= 0 ? smoothstep(0, 0.7, w.since) : 0;
      this.stemInk.setXYZW(k, c[0], c[1], c[2], st);
      // The heart burns up as it bursts and settles to a lamp.
      const flash = w && w.since >= 0 ? 3.2 * Math.exp(-w.since * 1.1) : 0;
      const breath = 0.75 + 0.25 * Math.sin(time * 1.4 + f.i + f.j * 2);
      const lit = 0.75 + (0.5 + 1.4 * dark * Config.paper.lamps) * breath + flash;
      col.setRGB(
        lit * (0.55 + 0.45 * c[0]),
        lit * (0.48 + 0.42 * c[1]),
        lit * (0.36 + 0.42 * c[2]),
      );
      this.hearts.setColorAt(k, col);
    }
    const n = this.near.length;
    this.petals.forEach((x, k) => {
      markUsed(this.bloom[k], x.count);
      markUsed(this.ink[k], x.count);
    });
    markUsed(this.stemInk, n);
    if (this.hearts.instanceColor) markUsed(this.hearts.instanceColor, n);
  }

  dispose(): void {
    for (const x of [...this.petals, this.stems, this.hearts]) {
      x.geometry.dispose();
      (x.material as THREE.Material).dispose();
      x.customDepthMaterial?.dispose();
      x.dispose();
    }
  }
}
