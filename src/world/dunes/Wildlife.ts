import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Config } from '../../core/Config';
import { clamp, lerp, smoothstep } from '../../core/math';
import { commitInstances } from '../instances';
import { withMist } from '../Mist';
import { SHADOW_LAYER } from '../ShadowCasters';
import { getToonGradient } from '../Terrain';
import { colored, painted } from '../Trees';
import type { DuneLayout } from './DuneLayout';
import type { DuneLife, Herd } from './life';

/** How far from the camera gazelles are drawn (m), and at most how many. */
const HERD_RANGE = 600;
const CAP = 160;

/**
 * A gazelle (~1.5 m long, 0.9 m at the shoulder), facing +z: a fawn back over a white belly with
 * a dark stripe along the flank, a slim neck and small head, lyre horns, legs held stiff (they
 * bound with their legs straight, the pronk), a flicking dark tail.
 */
function gazelleGeometry(): THREE.BufferGeometry {
  const body = painted(
    new THREE.IcosahedronGeometry(1, 1).scale(0.2, 0.24, 0.58).translate(0, 0.85, 0),
    (_x, y, _z, o) => {
      const v = y - 0.85;
      o.set(v < -0.1 ? '#efe6d6' : Math.abs(v + 0.04) < 0.045 ? '#4b3527' : '#c8955c');
    },
  );
  const parts: THREE.BufferGeometry[] = [body];
  const neck = new THREE.CylinderGeometry(0.06, 0.1, 0.55, 5)
    .rotateX(-0.6)
    .translate(0, 1.12, 0.48);
  parts.push(colored(neck, '#c8955c'));
  parts.push(colored(new THREE.BoxGeometry(0.13, 0.15, 0.3).translate(0, 1.36, 0.7), '#c08b55'));
  for (const s of [-1, 1]) {
    const horn = new THREE.ConeGeometry(0.025, 0.42, 3)
      .rotateX(-0.45)
      .translate(s * 0.05, 1.6, 0.6);
    parts.push(colored(horn, '#2e241c'));
    const ear = new THREE.ConeGeometry(0.04, 0.16, 3)
      .rotateZ(s * 0.9)
      .translate(s * 0.1, 1.46, 0.6);
    parts.push(colored(ear, '#b58050'));
  }
  for (const [x, z] of [
    [0.1, 0.38],
    [-0.1, 0.38],
    [0.1, -0.38],
    [-0.1, -0.38],
  ] as const)
    parts.push(
      colored(new THREE.CylinderGeometry(0.03, 0.025, 0.72, 4).translate(x, 0.36, z), '#d7c2a2'),
    );
  parts.push(
    colored(new THREE.ConeGeometry(0.04, 0.2, 3).rotateX(-2.4).translate(0, 0.9, -0.6), '#3a2a20'),
  );
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

/**
 * A lanner falcon (~1 m across), facing +z: slate back, pale breast, long pointed wings swept
 * back (`aWing`: 0 at the body, 1 at the tips, for the flap), a long tail.
 */
function falconGeometry(): THREE.BufferGeometry {
  // Each part tagged with how far it flaps: `w` at its tips, scaled by distance from the body.
  const tag = (g: THREE.BufferGeometry, w: number): THREE.BufferGeometry => {
    const pos = g.getAttribute('position');
    const a = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) a[i] = w * Math.min(1, Math.abs(pos.getX(i)) / 0.5);
    g.setAttribute('aWing', new THREE.BufferAttribute(a, 1));
    return g;
  };
  const parts: THREE.BufferGeometry[] = [
    tag(
      painted(new THREE.IcosahedronGeometry(1, 0).scale(0.09, 0.08, 0.3), (_x, y, _z, o) =>
        o.set(y < 0 ? '#f1e6d2' : '#7a8190'),
      ),
      0,
    ),
    tag(colored(new THREE.BoxGeometry(0.05, 0.08, 0.1).translate(0, 0.05, 0.3), '#4a4f5a'), 0),
    tag(
      colored(
        new THREE.ConeGeometry(0.07, 0.32, 3).rotateX(Math.PI / 2).translate(0, 0, -0.38),
        '#5e6470',
      ),
      0,
    ),
  ];
  for (const s of [-1, 1]) {
    // A long pointed wing swept back from the shoulder.
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.12);
    shape.lineTo(0.55, -0.12);
    shape.lineTo(0.5, -0.2);
    shape.lineTo(0, -0.12);
    const g = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    if (s < 0) g.scale(-1, 1, 1);
    parts.push(tag(colored(g, '#757c88'), 1));
  }
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

/** Falcons flap in bursts and glide between, wings beating in the vertex shader. */
function falconMaterial(time: { value: number }): THREE.MeshToonMaterial {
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
    shader.uniforms.uFalconTime = time;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aWing;\nuniform float uFalconTime;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  float fPh = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.11;
  // A burst of quick beats every few seconds, a glide between.
  float fBurst = smoothstep(0.2, 0.6, sin(uFalconTime * 0.9 + fPh));
  transformed.y += sin(uFalconTime * 13.0 + fPh) * 0.22 * aWing * fBurst + aWing * 0.05;
#endif`,
      );
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}|dunefalcon`;
  return m;
}

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'YXZ');
const p = new THREE.Vector3();
/** Falcons are drawn larger than life: at a lanner's real size one alongside is a speck. */
const FALCON = new THREE.Vector3(3, 3, 3);
/** Gazelles a little larger than life too: from the air at a glide they were specks. */
const GAZELLE = new THREE.Vector3(1.4, 1.4, 1.4);
const gz = { x: 0, z: 0, yaw: 0, bound: 0, run: 0 };

/** A falcon's visit: when it comes, which side it flies on, and where it is in the visit. */
interface Visit {
  /** Seconds into the visit (<0: waiting for the next). */
  t: number;
  side: number;
  /** Its own offsets in the bird's frame: to the side, up, ahead (m). */
  sx: number;
  sy: number;
  sz: number;
}

/** A visit: in from behind (s), alongside (s), away (s). */
const IN = 4;
const WITH = 14;
const OUT = 5;

/**
 * The Dune Sea's animals: gazelle herds bounding round their loops on the floors (placed each
 * frame, hopping as they run, slowing to a walk now and then), and a falcon (sometimes a pair)
 * that now and then comes in from behind to fly alongside the bird for a while, beating and
 * gliding, then peels away and climbs off. Both cheap: one instanced mesh each.
 */
export class Wildlife {
  readonly group = new THREE.Group();
  private readonly gazelles: THREE.InstancedMesh;
  private readonly falcons: THREE.InstancedMesh;
  private readonly material: THREE.MeshToonMaterial;
  private readonly falconMat: THREE.MeshToonMaterial;
  private readonly time = { value: 0 };
  private readonly herds: Herd[] = [];
  private readonly visits: Visit[] = [
    { t: -12, side: 1, sx: 5.5, sy: 1.4, sz: 7 },
    { t: -12, side: 1, sx: 10, sy: 3.5, sz: 5 },
  ];
  private pair = false;
  private bx = 0;
  private by = 0;
  private bz = 0;
  private byaw = 0;
  private bspeed = 0;

  constructor(
    private readonly L: DuneLayout,
    private readonly life: DuneLife,
  ) {
    this.material = withMist(
      new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
    );
    this.gazelles = new THREE.InstancedMesh(gazelleGeometry(), this.material, CAP);
    this.gazelles.name = 'gazelle';
    this.falconMat = falconMaterial(this.time);
    this.falcons = new THREE.InstancedMesh(falconGeometry(), this.falconMat, 2);
    this.falcons.name = 'falcon';
    for (const mesh of [this.gazelles, this.falcons]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.layers.enable(SHADOW_LAYER);
      this.group.add(mesh);
    }
  }

  /** The bird's drawn pose this frame (the falcons fly by it). */
  bird(x: number, y: number, z: number, yaw: number, speed: number): void {
    this.bx = x;
    this.by = y;
    this.bz = z;
    this.byaw = yaw;
    this.bspeed = speed;
  }

  update(px: number, pz: number, dt: number, time: number): void {
    this.time.value = time;
    this.placeHerds(px, pz, time);
    this.placeFalcons(dt);
  }

  private placeHerds(px: number, pz: number, time: number): void {
    const L = this.L;
    const herds = this.herds;
    herds.length = 0;
    this.life.herdsNear(px, pz, HERD_RANGE, herds);
    const r2 = HERD_RANGE * HERD_RANGE;
    let n = 0;
    for (const hd of herds)
      for (let k = 0; k < hd.n && n < CAP; k++) {
        this.life.gazelleAt(hd, k, time, gz);
        if ((gz.x - px) ** 2 + (gz.z - pz) ** 2 > r2) continue;
        // The pronk: up off all four feet each bound, higher the faster it runs, the body
        // tipping nose-up as it rises and nose-down as it lands.
        const hop = Math.max(0, Math.sin(gz.bound)) * (0.15 + 0.85 * gz.run);
        e.set(-Math.cos(gz.bound) * 0.22 * gz.run, gz.yaw, 0);
        q.setFromEuler(e);
        m4.compose(p.set(gz.x, L.height(gz.x, gz.z) + hop * 1.2, gz.z), q, GAZELLE);
        this.gazelles.setMatrixAt(n++, m4);
      }
    commitInstances(this.gazelles, n);
  }

  /**
   * A falcon's visit, in the bird's frame: it comes up from behind and below on one side, holds
   * station a little ahead (in sight of the camera, which sits behind the bird), swaying, then
   * banks away outward and climbs off. Then a wait of 30-90 s (shorter with `falcons`).
   */
  private placeFalcons(dt: number): void {
    const f = Config.dunes.falcons;
    let n = 0;
    const flying = this.bspeed > 5 && f > 0;
    for (let k = 0; k < this.visits.length; k++) {
      const v = this.visits[k];
      if (k === 1 && !this.pair) continue;
      if (flying) v.t += dt;
      if (v.t >= IN + WITH + OUT) {
        // Next visit: a wait, a side, and now and then a pair.
        const wait = (30 + Math.random() * 60) / Math.max(f, 0.1);
        v.t = -wait;
        if (k === 0) {
          this.pair = Math.random() < 0.35;
          v.side = Math.random() < 0.5 ? -1 : 1;
          this.visits[1].t = v.t - 0.8;
          this.visits[1].side = v.side;
        }
      }
      if (v.t < 0 || !flying) continue;
      const tIn = smoothstep(0, IN, v.t);
      const tOut = smoothstep(IN + WITH, IN + WITH + OUT, v.t);
      // Its station, eased in from 30 m back and 6 m down, and out away to the side and up.
      const sway = Math.sin(v.t * 0.7 + k * 2) * 1.2;
      const side = v.side * (lerp(v.sx + 6, v.sx + sway, tIn) + tOut * 30);
      const up = lerp(v.sy - 6, v.sy + sway * 0.3, tIn) + tOut * 18;
      const ahead = lerp(-30, v.sz, tIn) - tOut * 10;
      // In the bird's frame: forward (sin yaw, cos yaw), right (-cos yaw, sin yaw).
      const fx = Math.sin(this.byaw);
      const fz = Math.cos(this.byaw);
      const x = this.bx + fx * ahead - fz * side;
      const z = this.bz + fz * ahead + fx * side;
      const y = Math.max(this.by + up, this.L.flightGround(x, z) + 3);
      // Banking into the peel-away, levelling while alongside.
      e.set(0, this.byaw + v.side * tOut * 0.5, clamp(-v.side * tOut * 0.9 + sway * 0.06, -1, 1));
      q.setFromEuler(e);
      m4.compose(p.set(x, y, z), q, FALCON);
      this.falcons.setMatrixAt(n++, m4);
    }
    commitInstances(this.falcons, n);
  }

  dispose(): void {
    for (const mesh of [this.gazelles, this.falcons]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
    this.falconMat.dispose();
  }
}
