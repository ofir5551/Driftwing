import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { commitInstances, markUsed } from '../instances';
import { hash2 } from '../noise';
import type { QuiltLayout, Spool } from './QuiltLayout';
import { BOBBIN, greatCrown, LAMP, monthPegs, puff, roundTree, spool, woundTube } from './shapes';
import type { Winder, Wound } from './Winder';
import { GOLDS, woolDepth, woolMaterial, type WoolOptions, YARNS, yearUniforms } from './wool';

const CAP = 32;
/** Saplings that come up round a finished tree, and the puffs its burst throws out. */
const SAPLINGS = 16;
const PUFFS = 60;
/** Points along the thread. */
const THREAD = 28;

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const WIND =
  'attribute vec4 aWind; // share wound, way round, time of year begun, s since it burst';

/** The wool on a spool: laid from the lower disc to the upper as it is wound, each band in its season. */
const WOUND: WoolOptions = {
  vertex: {
    pars: `${WIND}\nvarying vec3 vWound;`,
    body: /* glsl */ `{
  float v = position.y;
  // Laid a little past where the thread is now, and bulging in the middle as a full spool does.
  float laid = 1.0 - smoothstep(aWind.x * 1.08 - 0.07, aWind.x * 1.08, v);
  float fat = mix(${BOBBIN.core.toFixed(2)}, ${BOBBIN.full.toFixed(2)}, pow(sin(3.14159 * clamp(v * 0.94 + 0.03, 0.0, 1.0)), 0.45));
  float r = mix(${(BOBBIN.core - 0.4).toFixed(2)}, fat + 0.2 * sin(v * 132.0), laid);
  // The burst takes it with it.
  r *= aWind.w < 0.0 ? 1.0 : 1.0 - smoothstep(0.1, 0.5, aWind.w);
  transformed = vec3(position.x * r, mix(${BOBBIN.from.toFixed(2)}, ${BOBBIN.to.toFixed(2)}, v), position.z * r);
  vWound = vec3(v, aWind.z, aWind.y);
}`,
  },
  color: {
    pars: 'uniform vec3 uYarn[4];\nvarying vec3 vWound;',
    body: /* glsl */ `{
  int ya; int yb; float yf;
  between(vWound.y + vWound.x * vWound.z, ya, yb, yf);
  col = mix(uYarn[ya], uYarn[yb], yf) * (0.82 + 0.18 * sin(vWound.x * 264.0 + atan(vWool.x, vWool.z)));
}`,
  },
};

/** The crown: every ball springs out of the spool in its own moment, overshoots and settles. */
const CROWN: WoolOptions = {
  fuzzy: true,
  vertex: {
    pars: WIND,
    body: /* glsl */ `{
  float late = fract(sin(dot(aPart.xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float t = max(aWind.w, 0.0) * 1.15 - late * 0.45;
  float up = aWind.w < 0.0 || t < 0.0 ? 0.0 : 1.0 - exp(-t * 4.2) * cos(t * 8.5);
  vec3 heart = vec3(0.0, 25.0, 0.0);
  vec3 sway = vec3(sin(uWoolTime * 0.7 + late * 6.0), 0.0, cos(uWoolTime * 0.6 + late * 9.0)) * 0.25;
  transformed = heart + (aPart.xyz - heart + sway) * up + (transformed - aPart.xyz) * up;
}`,
  },
  color: {
    pars: '',
    body: 'if (vPart > 19.5) totalEmissiveRadiance += col * (0.25 + 2.6 * uDark);',
  },
};

/** The month pegs: each lights as its month is wound on, and all of them go with the burst. */
const PEGS: WoolOptions = {
  vertex: {
    pars: `${WIND}\nvarying float vLit;`,
    body: /* glsl */ `{
  float at = (aPart.w - ${LAMP.toFixed(1)}) / 12.0;
  float gone = fract((at - aWind.z) * aWind.y);
  vLit = step(0.0001, aWind.x) * smoothstep(0.0, 0.03, aWind.x - gone);
  float swell = 1.0 + 0.45 * vLit;
  swell *= aWind.w < 0.0 ? 1.0 : 1.0 - smoothstep(0.0, 0.3, aWind.w);
  transformed = aPart.xyz + (transformed - aPart.xyz) * swell;
}`,
  },
  color: {
    pars: 'varying float vLit;',
    body: 'col *= mix(0.62, 1.0, vLit);\n  totalEmissiveRadiance += col * vLit * (0.22 + 1.1 * uDark);',
  },
};

const SAPLING: WoolOptions = {
  tree: 0,
  fuzzy: true,
  vertex: {
    pars: 'attribute float aGrown;',
    body: 'transformed *= aGrown;',
  },
};

/** Puffs of wool: thrown from the crown, slowed by the air, drifting down. */
const PUFF: WoolOptions = {
  fuzzy: true,
  vertex: {
    pars: 'attribute vec4 aFling; // way out, and when\nuniform float uBurst; // s since it did\nvarying vec3 vDye;\nattribute vec3 aDye;',
    body: /* glsl */ `{
  float t = max(0.0, uBurst - aFling.w);
  float air = (1.0 - exp(-t * 1.5)) / 1.5;
  vec3 at = aFling.xyz * air;
  at.y -= 2.6 * max(0.0, t - air);
  at.xz += vec2(sin(t * 1.3 + aFling.x), cos(t * 1.1 + aFling.z)) * 0.8 * t;
  float size = (0.7 + 1.1 * fract(aFling.y * 7.3)) * smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(5.0, 8.0, t));
  transformed = transformed * size + at;
  vDye = aDye;
}`,
  },
  color: { pars: 'varying vec3 vDye;', body: 'col = vDye;' },
};

const threadVert = /* glsl */ `
attribute vec2 aAlong; // share of the way, side
uniform vec3 uFrom;
uniform vec3 uTo;
uniform float uTight;
uniform float uTime;
varying vec2 vAlong;
varying float vDepth;
void main() {
  vAlong = aAlong;
  float u = aAlong.x;
  vec3 a = mix(uFrom, uTo, u);
  // Slack when it has just caught, humming when it is tight.
  float belly = sin(3.14159 * u);
  a.y -= belly * mix(9.0, 1.1, uTight);
  a.y += belly * sin(uTime * 9.0 + u * 20.0) * 0.12;
  vec4 v0 = viewMatrix * vec4(a, 1.0);
  vec4 v1 = viewMatrix * vec4(a + (uTo - uFrom) * 0.01, 1.0);
  vec2 d = normalize(v1.xy / max(-v1.z, 0.1) - v0.xy / max(-v0.z, 0.1) + 1e-6);
  // Never thinner than a hair on the screen.
  float w = max(0.07, -v0.z * 0.0026);
  v0.xy += vec2(-d.y, d.x) * aAlong.y * w;
  vDepth = -v0.z;
  gl_Position = projectionMatrix * v0;
}`;
const threadFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uShown;
varying vec2 vAlong;
varying float vDepth;
void main() {
  if (vAlong.x > uShown) discard;
  // Two plies twisted together.
  float twist = 0.5 + 0.5 * sin(vAlong.x * 420.0 + vAlong.y * 2.2);
  float round_ = 1.0 - 0.35 * vAlong.y * vAlong.y;
  gl_FragColor = vec4(uColor * (0.8 + 0.35 * twist * (1.0 - smoothstep(20.0, 90.0, vDepth))) * round_, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * The great spools, the wool wound on them, the trees they burst into with the saplings that
 * come up round each, and the thread that runs to one from the bird's tail.
 */
export class Spools {
  readonly group = new THREE.Group();
  private readonly posts: THREE.InstancedMesh;
  private readonly wool: THREE.InstancedMesh;
  private readonly crowns: THREE.InstancedMesh;
  private readonly pegs: THREE.InstancedMesh;
  private readonly saplings: THREE.InstancedMesh;
  private readonly puffs: THREE.InstancedMesh;
  private readonly thread: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly wind = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
  private readonly grown = new THREE.InstancedBufferAttribute(
    new Float32Array(GOLDS * SAPLINGS),
    1,
  );
  private readonly uBurst = { value: 99 };
  private readonly near: Spool[] = [];
  /** The finished trees whose gold and saplings are shown (the nearest few). */
  private readonly shown: (Spool | null)[] = [];
  private lastX = NaN;
  private lastZ = NaN;
  private lastCount = -1;
  private lastWound = 0;
  private dusk = 0;

  constructor(
    private readonly L: QuiltLayout,
    private readonly winder: Winder,
  ) {
    const make = (
      g: THREE.BufferGeometry,
      o: WoolOptions,
      n: number,
      name: string,
      extra?: Record<string, THREE.IUniform>,
    ): THREE.InstancedMesh => {
      const mat = woolMaterial(o);
      const depth = woolDepth(o);
      if (extra)
        for (const x of [mat, depth]) {
          const before = x.onBeforeCompile.bind(x);
          x.onBeforeCompile = (shader, r) => {
            before(shader, r);
            Object.assign(shader.uniforms, extra);
          };
        }
      const x = new THREE.InstancedMesh(g, mat, n);
      x.customDepthMaterial = depth;
      x.castShadow = true;
      x.frustumCulled = false;
      x.count = 0;
      x.name = name;
      this.group.add(x);
      return x;
    };
    this.posts = make(spool(), {}, CAP, 'quilt-spool');
    const tube = woundTube();
    tube.setAttribute('aWind', this.wind);
    this.wool = make(tube, WOUND, CAP, 'quilt-wound', { uYarn: { value: YARNS } });
    const crown = greatCrown();
    crown.setAttribute('aWind', this.wind);
    this.crowns = make(crown, CROWN, CAP, 'quilt-crown');
    const pegs = monthPegs();
    pegs.setAttribute('aWind', this.wind);
    this.pegs = make(pegs, PEGS, CAP, 'quilt-months');
    const young = roundTree(true);
    young.setAttribute('aGrown', this.grown);
    this.saplings = make(young, SAPLING, GOLDS * SAPLINGS, 'quilt-sapling');
    const bit = puff();
    const fling = new Float32Array(PUFFS * 4);
    const dye = new Float32Array(PUFFS * 3);
    for (let k = 0; k < PUFFS; k++) {
      const a = k * 2.39996;
      const out = 16 + 26 * hash2(k, 1, 9);
      fling.set(
        [Math.sin(a) * out, 8 + 24 * hash2(k, 2, 9), Math.cos(a) * out, 0.15 * hash2(k, 3, 9)],
        k * 4,
      );
      const y = YARNS[k % 4];
      dye.set([y.r, y.g, y.b], k * 3);
    }
    bit.setAttribute('aFling', new THREE.InstancedBufferAttribute(fling, 4));
    bit.setAttribute('aDye', new THREE.InstancedBufferAttribute(dye, 3));
    this.puffs = make(bit, PUFF, PUFFS, 'quilt-puffs', { uBurst: this.uBurst });
    this.puffs.castShadow = false;
    this.puffs.visible = false;

    const g = new THREE.BufferGeometry();
    const along = new Float32Array((THREAD + 1) * 4);
    const index: number[] = [];
    for (let k = 0; k <= THREAD; k++) {
      along.set([k / THREAD, -1, k / THREAD, 1], k * 4);
      if (k < THREAD) index.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    }
    g.setAttribute('aAlong', new THREE.BufferAttribute(along, 2));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((THREAD + 1) * 6), 3));
    g.setIndex(index);
    this.thread = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: {
          uFrom: { value: new THREE.Vector3() },
          uTo: { value: new THREE.Vector3() },
          uTight: { value: 0 },
          uShown: { value: 0 },
          uTime: { value: 0 },
          uColor: { value: new THREE.Color() },
        },
        vertexShader: threadVert,
        fragmentShader: threadFrag,
        side: THREE.DoubleSide,
      }),
    );
    this.thread.frustumCulled = false;
    this.thread.visible = false;
    this.thread.name = 'quilt-thread';
    this.group.add(this.thread);
  }

  update(x: number, z: number, force = false): void {
    if (!force && (x - this.lastX) ** 2 + (z - this.lastZ) ** 2 < 60 * 60) return;
    this.lastX = x;
    this.lastZ = z;
    this.near.length = 0;
    this.L.spoolsNear(x, z, Config.render.drawDistance + 60, this.near);
    if (this.near.length > CAP) this.near.length = CAP;
    this.place();
    this.lastCount = -1;
  }

  /** Spools with wool on come first, so only they draw any. */
  private place(): void {
    const W = this.winder;
    this.lastWound = W.wound.length;
    const has = (f: Spool): number => (W.state(f) ? 0 : 1);
    this.near.sort((a, b) => has(a) - has(b));
    let n = 0;
    this.near.forEach((f, k) => {
      m.makeTranslation(f.x, f.y, f.z);
      this.pegs.setMatrixAt(k, m);
      m.compose(
        p.set(f.x, f.y, f.z),
        q.setFromAxisAngle(UP, f.i * 1.3 + f.j * 2.1),
        s.set(1, 1, 1),
      );
      for (const i of [this.posts, this.wool, this.crowns]) i.setMatrixAt(k, m);
      if (!has(f)) n++;
    });
    commitInstances(this.posts, this.near.length);
    commitInstances(this.pegs, this.near.length);
    commitInstances(this.wool, n);
    commitInstances(this.crowns, n);
  }

  /** The finished trees nearest the bird get the gold thread and the saplings. */
  private choose(x: number, z: number): void {
    const done = this.winder.wound.filter((w) => w.since >= 0);
    // The latest burst's puffs fly from its crown.
    const fresh = done.reduce<Wound | null>((a, b) => (a && a.since < b.since ? a : b), null);
    if (fresh) {
      m.makeTranslation(fresh.f.x, fresh.f.y + 30, fresh.f.z);
      for (let k = 0; k < PUFFS; k++) this.puffs.setMatrixAt(k, m);
      commitInstances(this.puffs, PUFFS);
    }
    done.sort((a, b) => Math.hypot(a.f.x - x, a.f.z - z) - Math.hypot(b.f.x - x, b.f.z - z));
    for (let n = 0; n < GOLDS; n++) {
      const f = (this.shown[n] = done[n]?.f ?? null);
      for (let k = 0; k < SAPLINGS; k++) {
        if (!f) {
          m.makeTranslation(0, -999, 0);
        } else {
          const a = (k / SAPLINGS) * Math.PI * 2 + hash2(f.i * 7 + k, f.j, 41);
          const r = 27 + 42 * hash2(f.i, f.j * 7 + k, 42);
          const sx = f.x + Math.sin(a) * r;
          const sz = f.z + Math.cos(a) * r;
          const y = this.L.height(sx, sz);
          const size = y > 2.5 ? 0.5 + 0.35 * hash2(k, f.i + f.j * 3, 43) : 1e-3;
          m.compose(p.set(sx, y, sz), q.setFromAxisAngle(UP, a * 3), s.set(size, size, size));
        }
        this.saplings.setMatrixAt(n * SAPLINGS + k, m);
      }
    }
    commitInstances(this.saplings, Math.min(done.length, GOLDS) * SAPLINGS);
  }

  /** `bx..` is where the bird is drawn. */
  frame(time: number, bx: number, by: number, bz: number, yaw: number, dark: number): void {
    const K = Config.quilt;
    const W = this.winder;
    this.dusk = dark;
    if (W.wound.length !== this.lastWound) this.place();
    let done = 0;
    for (const w of W.wound) if (w.since >= 0) done++;
    if (done !== this.lastCount) {
      this.lastCount = done;
      this.choose(bx, bz);
    }
    for (let k = 0; k < this.near.length; k++) {
      const w = W.state(this.near[k]);
      this.wind.setXYZW(k, w?.share ?? 0, -(w?.turn ?? -1), w?.from ?? 0, w?.since ?? -1);
    }
    markUsed(this.wind, this.near.length);

    let last = Infinity;
    yearUniforms.uRipple.value.set(0, 0, -1e4, 0);
    this.uBurst.value = 99;
    for (let n = 0; n < GOLDS; n++) {
      const g = yearUniforms.uGold.value[n];
      const f = this.shown[n];
      const since = f ? (W.state(f)?.since ?? -1) : -1;
      if (!f || since < 0) {
        g.set(0, 0, 0, 0);
        for (let k = 0; k < SAPLINGS; k++) this.grown.setX(n * SAPLINGS + k, 0);
        continue;
      }
      const run = 1 - Math.exp(-since * 0.85);
      g.set(f.x, f.z, K.goldReach * run, K.gold);
      for (let k = 0; k < SAPLINGS; k++) {
        const t = since - 0.5 - hash2(k, f.i * 3 + f.j, 44) * 1.4;
        this.grown.setX(n * SAPLINGS + k, t < 0 ? 0 : 1 - Math.exp(-t * 3) * Math.cos(t * 7));
      }
      if (since < last) {
        last = since;
        yearUniforms.uRipple.value.set(f.x, f.z, since * 95, Math.exp(-since * 0.8));
        this.uBurst.value = since;
      }
    }
    markUsed(this.grown, GOLDS * SAPLINGS);
    this.puffs.visible = this.uBurst.value < 9;

    const f = W.spool;
    this.thread.visible = f !== null;
    if (!f) return;
    const w = W.state(f)!;
    const u = this.thread.material.uniforms;
    u.uTime.value = time;
    u.uTight.value = smoothstep(0, 1, W.hold);
    u.uShown.value = smoothstep(0, 0.45, W.hold) * 1.001;
    (u.uFrom.value as THREE.Vector3).set(
      bx - Math.sin(yaw) * 1.2,
      by - 0.15,
      bz - Math.cos(yaw) * 1.2,
    );
    // It runs to the spool's near side, at the height being wound now.
    const a = Math.atan2(bx - f.x, bz - f.z) - w.turn * 0.9;
    const r = BOBBIN.full * 0.9;
    (u.uTo.value as THREE.Vector3).set(
      f.x + Math.sin(a) * r,
      f.y + BOBBIN.from + (BOBBIN.to - BOBBIN.from) * Math.min(w.share, 1),
      f.z + Math.cos(a) * r,
    );
    const t = yearUniforms.uYear.value * 4;
    const k = Math.floor(t) % 4;
    (u.uColor.value as THREE.Color)
      .lerpColors(YARNS[k], YARNS[(k + 1) % 4], smoothstep(0.3, 0.7, t - Math.floor(t)))
      .multiplyScalar(1 - 0.45 * this.dusk);
  }

  dispose(): void {
    for (const x of [this.posts, this.wool, this.crowns, this.pegs, this.saplings, this.puffs]) {
      x.geometry.dispose();
      (x.material as THREE.Material).dispose();
      x.customDepthMaterial?.dispose();
      x.dispose();
    }
    this.thread.geometry.dispose();
    this.thread.material.dispose();
  }
}
