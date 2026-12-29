import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';
import { commitInstances, markUsed } from '../instances';
import { withRise } from '../Rise';
import { getToonGradient } from '../Terrain';
import { type Body, type OrbitLayout, type Ring } from './OrbitLayout';
import {
  dockShape,
  iceShape,
  moonShape,
  podShape,
  probeShape,
  ringShape,
  satShape,
  type Shape,
} from './shapes';

/** m flown between refills; the buffers hold scenery this much past where it has shrunk away. */
const REFILL = 60;
const ICE_NEAR = 190;
const ICE_MAX = 5200;

const m4 = new THREE.Matrix4();
const at = new THREE.Vector3();
const sc = new THREE.Vector3();
const qy = new THREE.Quaternion();
const qz = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** The parts of one kind of body, drawn from one list of placements. */
class Kind {
  readonly meshes: THREE.InstancedMesh[] = [];
  n = 0;

  constructor(
    name: string,
    s: Shape,
    readonly max: number,
    mats: { solid: THREE.Material; glow: THREE.Material; glass: THREE.Material },
    group: THREE.Group,
  ) {
    const add = (g: THREE.BufferGeometry, m: THREE.Material, part: string): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(g, m, max);
      mesh.count = 0;
      mesh.frustumCulled = false; // its instances span the view
      mesh.name = `${name}-${part}`;
      group.add(mesh);
      this.meshes.push(mesh);
      return mesh;
    };
    add(s.solid, mats.solid, 'solid').castShadow = true;
    if (s.glow.getAttribute('position')) add(s.glow, mats.glow, 'glow');
    if (s.glass) add(s.glass, mats.glass, 'glass').renderOrder = 3;
  }

  put(m: THREE.Matrix4): void {
    if (this.n >= this.max) return;
    for (const mesh of this.meshes) mesh.setMatrixAt(this.n, m);
    this.n++;
  }

  commit(): void {
    for (const mesh of this.meshes) commitInstances(mesh, this.n);
  }
}

/** Lamps and windows: HDR, so bloom haloes them after dark; by day only their own colour. */
function glowMaterial(range: THREE.Vector2): THREE.MeshBasicMaterial {
  return withRise(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), range);
}

/** Clear shells: a sheen toward the edges and the sun's glint, added over what is inside. */
function glassMaterial(range: THREE.Vector2, sun: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uRise: { value: range },
      uSun: { value: sun },
      uSunColor: { value: new THREE.Color() },
      uSheen: { value: new THREE.Color() },
    },
    vertexShader: /* glsl */ `
uniform vec2 uRise;
varying vec3 vN;
varying vec3 vW;
void main() {
  float k = 1.0 - smoothstep(uRise.x, uRise.y, distance(instanceMatrix[3].xz, cameraPosition.xz));
  vec4 w = modelMatrix * instanceMatrix * vec4(position * k, 1.0);
  vN = mat3(instanceMatrix) * normal;
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform vec3 uSheen;
varying vec3 vN;
varying vec3 vW;
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(cameraPosition - vW);
  if (dot(n, v) < 0.0) n = -n;
  float edge = pow(1.0 - dot(n, v), 3.0);
  float glint = pow(max(dot(reflect(-v, n), uSun), 0.0), 140.0);
  vec3 col = uSheen * (0.006 + 0.42 * edge) + uSunColor * glint * 0.5;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * A moon's ground, painted per pixel over its vertex colours (brush strokes, tufts, dust): the
 * bird circles it close by, and a moon-sized triangle's blend of two colours reads as a blur.
 * The noise tile laid on from the three axes of the unit sphere; what stands on it is left be.
 */
function moonMaterial(m: THREE.MeshToonMaterial, tile: THREE.Texture): THREE.MeshToonMaterial {
  m.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: tile };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vUnit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUnit = position;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
uniform sampler2D uTile;
varying vec3 vUnit;
vec4 wrapped(float f, vec3 w) {
  return texture2D(uTile, vUnit.zy * f) * w.x + texture2D(uTile, vUnit.xz * f + 0.3) * w.y
    + texture2D(uTile, vUnit.xy * f + 0.6) * w.z;
}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
{
  float ground = 1.0 - smoothstep(1.02, 1.03, length(vUnit));
  vec3 w = pow(abs(normalize(vUnit)), vec3(4.0));
  w /= w.x + w.y + w.z;
  vec4 broad = wrapped(0.9, w);
  vec4 fine = wrapped(4.2, w);
  float paint = (broad.r - 0.5) * 0.5 + (fine.r - 0.5) * 0.55 + (fine.g - 0.5) * 0.35;
  diffuseColor.rgb *= 1.0 + paint * ground;
  // Warm where the paint is light, cool where it is deep.
  diffuseColor.rgb += vec3(0.03, 0.012, -0.03) * paint * ground;
}`,
      );
  };
  m.customProgramCacheKey = () => 'orbit-moon';
  return m;
}

/** Ice that tumbles slowly where it floats, each lump at its own pace, flashing in the sun. */
function iceMaterial(range: THREE.Vector2, time: { value: number }): THREE.MeshPhongMaterial {
  const m = new THREE.MeshPhongMaterial({
    vertexColors: true,
    fog: false,
    shininess: 38,
    specular: '#b8d4e8',
    // Light finds its way right through: blue in the shade, never grey.
    emissive: '#1d5f86',
    emissiveIntensity: 0.55,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTumble = time;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
uniform float uTumble;
mat3 tumble(vec3 at) {
  float h = fract(sin(dot(at, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float a = h * 6.2831853 + uTumble * (0.08 + 0.3 * h);
  vec3 u = normalize(vec3(h - 0.5, 0.7, fract(h * 7.0) - 0.5));
  float c = cos(a), s = sin(a);
  return mat3(c) + (1.0 - c) * outerProduct(u, u) + s * mat3(0.0, u.z, -u.y, -u.z, 0.0, u.x, u.y, -u.x, 0.0);
}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nmat3 spun = tumble(instanceMatrix[3].xyz);\nobjectNormal = spun * objectNormal;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed = spun * transformed;',
      );
  };
  m.customProgramCacheKey = () => 'orbit-ice';
  return withRise(m, range);
}

/**
 * Everything that hangs over the Earth, drawn: one set of instanced meshes per kind of body,
 * refilled every `REFILL` metres from the layout's cells round the bird. Scenery grows from
 * nothing at the edge of its reach (there is no haze up here to hide it in). The rings turn.
 */
export class OrbitDecor {
  readonly group = new THREE.Group();
  private readonly solid: THREE.MeshToonMaterial;
  private readonly ground: THREE.MeshToonMaterial;
  private readonly glow: THREE.MeshBasicMaterial;
  private readonly glass: THREE.ShaderMaterial;
  private readonly iceMat: THREE.MeshPhongMaterial;
  private readonly ring: Kind;
  private readonly dock: Kind;
  private readonly gardens: Kind[];
  private readonly rocks: Kind[];
  private readonly pod: Kind;
  private readonly sat: Kind;
  private readonly probe: Kind;
  private readonly iceNear: THREE.InstancedMesh;
  private readonly iceFar: THREE.InstancedMesh;
  /** Where scenery starts to shrink with distance, and where it is gone (shared, live). */
  private readonly range = new THREE.Vector2(800, 900);
  private readonly iceRange = new THREE.Vector2(500, 600);
  private readonly time = { value: 0 };
  private readonly near: Body[] = [];
  private readonly rings: Ring[] = [];
  private cx = NaN;
  private cz = NaN;

  constructor(
    private readonly L: OrbitLayout,
    sun: THREE.Vector3,
    tile: THREE.Texture,
  ) {
    const seed = L.seed;
    const toon = (): THREE.MeshToonMaterial =>
      new THREE.MeshToonMaterial({
        vertexColors: true,
        gradientMap: getToonGradient(),
        fog: false,
        side: THREE.DoubleSide,
      });
    this.solid = withRise(toon(), this.range);
    this.ground = withRise(moonMaterial(toon(), tile), this.range);
    this.glow = glowMaterial(this.range);
    this.glass = glassMaterial(this.range, sun);
    this.iceMat = iceMaterial(this.iceRange, this.time);
    const mats = { solid: this.solid, glow: this.glow, glass: this.glass };
    const moon = { ...mats, solid: this.ground };
    const g = this.group;
    this.ring = new Kind('ring', ringShape(seed), 6, mats, g);
    this.dock = new Kind('dock', dockShape(), 6, mats, g);
    this.gardens = [0, 1].map(
      (k) => new Kind('garden-moon', moonShape(seed + k, true), 24, moon, g),
    );
    this.rocks = [0, 1].map((k) => new Kind('moon', moonShape(seed + 9 + k, false), 24, moon, g));
    this.pod = new Kind('greenhouse', podShape(seed), 16, mats, g);
    this.sat = new Kind('satellite', satShape(), 16, mats, g);
    this.probe = new Kind('probe', probeShape(), 1, mats, g);
    const ice = (fine: boolean, max: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(iceShape(seed, fine), this.iceMat, max);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.name = fine ? 'ice-near' : 'ice-far';
      g.add(mesh);
      return mesh;
    };
    this.iceNear = ice(true, 900);
    this.iceFar = ice(false, ICE_MAX);
  }

  private reach(): void {
    const far = Config.render.drawDistance * Config.orbit.reach;
    this.range.set(far * 0.86, far);
    this.iceRange.set(far * 0.5, far * 0.68);
  }

  update(px: number, pz: number, force = false): void {
    if (!force && Math.hypot(px - this.cx, pz - this.cz) < REFILL) return;
    this.cx = px;
    this.cz = pz;
    this.reach();
    const all = [
      this.ring,
      this.dock,
      ...this.gardens,
      ...this.rocks,
      this.pod,
      this.sat,
      this.probe,
    ];
    for (const k of all) k.n = 0;
    this.rings.length = 0;
    const R = this.range.y + REFILL;
    for (const b of this.L.bodiesNear(px, pz, R, this.near)) {
      if (Math.hypot(b.x - px, b.z - pz) > R) continue;
      at.set(b.x, b.y, b.z);
      qy.setFromAxisAngle(Y, b.yaw);
      m4.compose(at, qy, sc.setScalar(b.kind === 'moon' ? b.r : 1));
      if (b.kind === 'ring') {
        this.rings.push(b);
        this.ring.put(m4);
        this.dock.put(m4);
      } else if (b.kind === 'moon') {
        const list = b.garden ? this.gardens : this.rocks;
        list[Math.abs(Math.round(b.x * 3 + b.z)) % list.length].put(m4);
      } else (b.kind === 'pod' ? this.pod : b.kind === 'sat' ? this.sat : this.probe).put(m4);
    }
    for (const k of all) k.commit();
    this.fillIce(px, pz);
  }

  private fillIce(px: number, pz: number): void {
    const S = Config.orbit.iceCell;
    const R = this.iceRange.y + REFILL;
    let n = 0;
    let f = 0;
    const j1 = Math.floor((pz + R) / S);
    for (let j = Math.floor((pz - R) / S); j <= j1; j++) {
      const w = Math.sqrt(Math.max(R * R - ((j + 0.5) * S - pz) ** 2, 0));
      const i1 = Math.floor((px + w) / S);
      for (let i = Math.floor((px - w) / S); i <= i1; i++)
        for (const c of this.L.iceCell(i, j)) {
          at.set(c.x, c.y, c.z);
          m4.compose(at, qy.identity(), sc.setScalar(c.r));
          if (Math.hypot(c.x - px, c.z - pz) < ICE_NEAR && n < 900)
            this.iceNear.setMatrixAt(n++, m4);
          else if (f < ICE_MAX) this.iceFar.setMatrixAt(f++, m4);
        }
    }
    commitInstances(this.iceNear, n);
    commitInstances(this.iceFar, f);
  }

  frame(time: number, day: DayCycle): void {
    const O = Config.orbit;
    const p = day.palette;
    this.time.value = time;
    const night = smoothstep(0.2, 0.7, p.stars);
    this.glow.color.setScalar(0.85 + O.windows * night);
    const u = this.glass.uniforms;
    u.uSunColor.value.copy(p.sun).multiplyScalar(p.sunIntensity);
    u.uSheen.value
      .copy(p.hemiGround)
      .lerp(p.sun, 0.35)
      .multiplyScalar(0.5 + 0.35 * p.sunIntensity);
    // The rings turn on their axes (the docks stand still).
    for (let i = 0; i < this.rings.length && i < this.ring.max; i++) {
      const r = this.rings[i];
      at.set(r.x, r.y, r.z);
      qy.setFromAxisAngle(Y, r.yaw).multiply(qz.setFromAxisAngle(Z, time * O.spin));
      m4.compose(at, qy, sc.setScalar(1));
      for (const mesh of this.ring.meshes) mesh.setMatrixAt(i, m4);
    }
    for (const mesh of this.ring.meshes) markUsed(mesh.instanceMatrix, mesh.count);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) {
        o.geometry.dispose();
        o.dispose();
      }
    });
    for (const m of [this.solid, this.ground, this.glow, this.glass, this.iceMat]) m.dispose();
  }
}
