import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';
import { commitInstances, markUsed } from '../instances';
import { withMist } from '../Mist';
import { SHADOW_LAYER } from '../ShadowCasters';
import { getToonGradient } from '../Terrain';
import { colored, painted } from '../Trees';
import { BASKET_DROP, ENVELOPE, type Balloon, type DuneLife } from './life';
import { flameGeometry } from './shapes';

/** How far off a balloon is drawn (m): they hang high and read from far away. */
const RANGE = 2200;
const CAP = 24;

/** Each design's gores, round the envelope in turn, and the band round its waist. */
const DESIGNS: readonly (readonly string[])[] = [
  ['#d9452f', '#f2c14b'],
  ['#2f6fc4', '#f4efe2', '#2f6fc4', '#e6b13c'],
  ['#d9452f', '#f08a2e', '#f2c94b', '#5aa654', '#3a7fc8', '#7a4fa8'],
];
const BANDS = ['#f6efe0', '#c93a2e', '#f6efe0'];

/**
 * A hot-air balloon (~28 m tall): a teardrop envelope of coloured gores over its mouth, a band
 * round the waist, four ropes down to a wicker basket and the burner over it. Built in metres
 * round the envelope's middle (the basket hangs BASKET_DROP below it).
 */
function balloonGeometry(design: number): THREE.BufferGeometry {
  const R = ENVELOPE;
  const prof: THREE.Vector2[] = [];
  // From the mouth up: narrow skirt, swelling to the widest just above the middle, round crown.
  for (let k = 0; k <= 12; k++) {
    const t = k / 12;
    const y = -R * 1.1 + t * R * 2.1;
    const a = Math.min(1, t * 1.15);
    const r = R * Math.sin(Math.PI * (0.13 + 0.87 * a)) * (t > 0.85 ? 1 - (t - 0.85) * 2.2 : 1);
    prof.push(new THREE.Vector2(Math.max(r, 0.01), y));
  }
  prof[0].x = R * 0.2;
  const gores = DESIGNS[design];
  const band = new THREE.Color(BANDS[design]);
  const env = painted(new THREE.LatheGeometry(prof, 16), (x, y, z, o) => {
    const k = Math.floor(((Math.atan2(x, z) / (Math.PI * 2) + 0.5) * 16 + 0.5) % 16);
    o.set(gores[k % gores.length]);
    if (Math.abs(y + R * 0.25) < R * 0.09) o.copy(band);
  });
  const parts: THREE.BufferGeometry[] = [env];
  const mouth = -R * 1.1;
  const basket = -BASKET_DROP;
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    const top = new THREE.Vector3(sx * R * 0.16, mouth, sz * R * 0.16);
    const bot = new THREE.Vector3(sx * 0.65, basket + 1.1, sz * 0.65);
    const len = top.distanceTo(bot);
    const rope = new THREE.CylinderGeometry(0.04, 0.04, len, 3, 1, true);
    // Its axis turned from y onto z, then z onto the rope's way.
    rope.rotateX(Math.PI / 2);
    rope.lookAt(new THREE.Vector3().subVectors(top, bot));
    rope.translate((top.x + bot.x) / 2, (top.y + bot.y) / 2, (top.z + bot.z) / 2);
    parts.push(colored(rope, '#4a3a2c'));
  }
  parts.push(
    colored(new THREE.BoxGeometry(1.5, 1.1, 1.5).translate(0, basket + 0.55, 0), '#8a6438'),
  );
  parts.push(
    colored(new THREE.BoxGeometry(1.6, 0.14, 1.6).translate(0, basket + 1.12, 0), '#5c4126'),
  );
  parts.push(
    colored(
      new THREE.CylinderGeometry(0.35, 0.45, 0.5, 6).translate(0, basket + 2.4, 0),
      '#6b6b70',
    ),
  );
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

/**
 * The balloon envelope's glow: a per-instance `aGlow` lights the envelope from inside, strongest
 * low (the burner's flame is under it), so after dark a balloon is a lantern in the sky.
 */
function balloonMaterial(): THREE.MeshToonMaterial {
  const m = withMist(
    new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient() }),
  );
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aGlow;\nvarying float vGlow;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  // Lit from the mouth up: brightest low on the envelope, none on the basket and ropes.
  vGlow = aGlow * smoothstep(${(-ENVELOPE * 1.15).toFixed(2)}, ${(-ENVELOPE * 0.9).toFixed(2)}, position.y)
    * (1.0 - 0.6 * smoothstep(${(-ENVELOPE * 0.5).toFixed(2)}, ${ENVELOPE.toFixed(2)}, position.y));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vGlow;',
      );
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}|duneballoon`;
  return m;
}

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const p = new THREE.Vector3();
const sc = new THREE.Vector3();
const at = { x: 0, y: 0, z: 0 };
// HDR (> 1): the burner's flame blooms.
const FLAME = new THREE.Color(6, 3, 0.9);

/**
 * The balloons near the camera, placed each frame where they have drifted to: one instanced
 * mesh per design, their burners flaring for a second or two every few seconds (the flame
 * jumps, the envelope glows), a warm glow kept on after dark. Few: a dozen draws' worth at most.
 */
export class Balloons {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly glows: THREE.InstancedBufferAttribute[] = [];
  private readonly flames: THREE.InstancedMesh;
  private readonly material = balloonMaterial();
  private readonly flameMaterial = new THREE.MeshBasicMaterial({ color: FLAME });
  private readonly near: Balloon[] = [];
  private readonly counts = [0, 0, 0];

  constructor(private readonly life: DuneLife) {
    for (let d = 0; d < DESIGNS.length; d++) {
      const geo = balloonGeometry(d);
      const glow = new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1);
      geo.setAttribute('aGlow', glow);
      const mesh = new THREE.InstancedMesh(geo, this.material, CAP);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.layers.enable(SHADOW_LAYER);
      mesh.name = 'balloon';
      this.meshes.push(mesh);
      this.glows.push(glow);
      this.group.add(mesh);
    }
    this.flames = new THREE.InstancedMesh(flameGeometry(), this.flameMaterial, CAP);
    this.flames.count = 0;
    this.flames.frustumCulled = false;
    this.flames.name = 'balloon-flame';
    this.group.add(this.flames);
  }

  /** How hard a balloon's burner burns at `t`: a roar of a second or two every few seconds. */
  static burn(b: Balloon, t: number): number {
    const c = Math.sin(t * 0.85 + b.phase * 5);
    return Math.pow(Math.max(0, c), 6);
  }

  update(px: number, pz: number, time: number, day: DayCycle): void {
    const near = this.near;
    near.length = 0;
    this.life.balloonsNear(px, pz, RANGE, near);
    this.counts.fill(0);
    let nf = 0;
    const night = smoothstep(0.08, 0.6, day.palette.stars) * Config.dunes.lights;
    for (const b of near) {
      const n = this.counts[b.design];
      if (n >= CAP) continue;
      this.life.balloonAt(b, time, at);
      // A slow turn as it hangs.
      q.setFromAxisAngle(up, b.phase + time * 0.03);
      m4.compose(p.set(at.x, at.y, at.z), q, sc.set(1, 1, 1));
      this.meshes[b.design].setMatrixAt(n, m4);
      const burn = Balloons.burn(b, time);
      // By day only the burns show; after dark it glows warm all the time, flaring with them.
      this.glows[b.design].setX(n, night * (0.9 + burn * 2.4) + (1 - night) * burn * 0.2);
      this.counts[b.design] = n + 1;
      if (nf < CAP) {
        const f = 0.35 + burn * 1.3;
        m4.compose(p.set(at.x, at.y - BASKET_DROP + 2.6, at.z), q, sc.set(f, f * 1.6, f));
        this.flames.setMatrixAt(nf++, m4);
      }
    }
    for (let d = 0; d < this.meshes.length; d++) {
      commitInstances(this.meshes[d], this.counts[d]);
      markUsed(this.glows[d], this.counts[d]);
    }
    commitInstances(this.flames, nf);
  }

  dispose(): void {
    for (const mesh of [...this.meshes, this.flames]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
    this.flameMaterial.dispose();
  }
}
