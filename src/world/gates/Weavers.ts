import * as THREE from 'three';
import { Config } from '../../core/Config';
import { commitInstances } from '../instances';
import { AIR, airUniforms, WAYS } from './air';
import type { Gate } from './GatesLayout';
import { frameOf } from './frame';

/** Rings drawn at once that have one. */
const MOST = 6;
const LONG = 90;
const ROUND = 10;
/** Share of its way round a ring the fish is long. */
const LENGTH = 0.58;

/** Which rings have a ribbon fish: the first of the opening, and about two in five standing ones. */
export function hasWeaver(g: Gate): boolean {
  if (g.id === 'home:0') return true;
  if (g.flat || g.r > 60 || g.id.startsWith('home')) return false;
  const h = Math.sin(g.x * 12.9898 + g.z * 78.233) * 43758.5453;
  return h - Math.floor(h) < 0.4;
}

const vert = /* glsl */ `
attribute float aAlong;
attribute float aRound;
attribute float aFin;
uniform float uTime;
uniform float uEvery;
varying vec3 vAt;
varying vec3 vUp;
varying vec3 vOn;
varying float vLoop;
varying float vPast;
varying float vFin;
// Once round: through the opening, out past the stone, and back, like a link of a chain.
vec3 wayAt(float s, float r) {
  float a = s * 6.2831853;
  float in_ = 9.0;
  float mid = (in_ + r + 17.0) * 0.5;
  float rad = (r + 17.0 - in_) * 0.5;
  float y = 4.5 * sin(a * 2.0 + floor(s + 0.5) * 1.7) * (1.0 - cos(a)) * 0.5 + 2.2 * sin(s * 3.1);
  return vec3(mid - rad * cos(a), y, rad * 1.5 * sin(a));
}
void main() {
  float r = length(instanceMatrix[0].xyz);
  mat3 turn = mat3(instanceMatrix[0].xyz / r, instanceMatrix[1].xyz / r, instanceMatrix[2].xyz / r);
  vec3 root = instanceMatrix[3].xyz;
  float s = uTime / uEvery + fract(root.x * 0.0137 + root.z * 0.0071) - aAlong * ${LENGTH.toFixed(2)};
  vLoop = s;
  vec3 c = wayAt(s, r);
  // It swims: a wave runs down it, widest at the tail.
  vec3 f = normalize(wayAt(s + 0.004, r) - wayAt(s - 0.004, r));
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), f));
  vec3 up = cross(f, side);
  float wave = sin(aAlong * 21.0 - uTime * 5.2) * (0.25 + 1.5 * aAlong);
  c += side * wave * 0.75;
  float t = aAlong;
  float thick = 1.75 * pow(max(0.0, min(1.0, t * 9.0 + 0.16)), 0.6) * (1.0 - t * 0.86);
  vec3 p = c;
  vec3 nn;
  if (aFin < 0.5) {
    nn = side * sin(aRound) * 0.82 + up * cos(aRound);
    p += nn * thick;
  } else {
    // Fins: a long silk frill along its back, and two wide ones behind the head.
    float flow = sin(aAlong * 30.0 - uTime * 4.0 + aFin) * 0.4;
    if (aFin < 1.5) { nn = side; p += up * (thick + aRound * (1.1 + 2.2 * sin(min(1.0, t * 1.15) * 3.14159) + 1.6 * t)) + side * flow * aRound * 1.5; }
    else {
      float e = aFin < 2.5 ? 1.0 : -1.0;
      nn = up;
      p += side * e * (thick * 0.7 + aRound * 4.6) + up * (flow * aRound * 2.6 + 0.6 * aRound) - f * aRound * aRound * 3.4;
    }
  }
  vFin = aFin > 0.5 ? aRound : 0.0;
  vOn = vec3(aAlong, aRound, aFin);
  vec3 w = root + turn * p;
  vPast = dot(w - root, turn[2]);
  vAt = w;
  vUp = turn * nn;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const frag = /* glsl */ `
varying vec3 vAt;
varying vec3 vUp;
varying vec3 vOn;
varying float vLoop;
varying float vPast;
varying float vFin;
${WAYS}
${AIR}
void main() {
  // Each time round it is one world further on, so its head may be in the next while its tail
  // is still in this one. Near the opening itself the plane says which side is which.
  float turnAt = floor(vLoop + 0.5);
  float w = abs(vLoop - turnAt) < 0.2 ? turnAt - (vPast < 0.0 ? 1.0 : 0.0) : floor(vLoop);
  int mine = int(mod(w, 4.0));
  float first;
  if (worldAt(vAt, first) != mine) discard;
  vec3 N = normalize(vUp);
  if (!gl_FrontFacing) N = -N;
  float t = vOn.x;
  float scale = texture2D(tNoise, vec2(t * 9.0, vOn.y * 0.3)).r;
  vec3 a = vec3(1.0, 0.94, 0.86);
  vec3 b = vec3(1.0, 0.24, 0.05);
  float patch_ = smoothstep(0.48, 0.54, texture2D(tNoise, vec2(t * 1.7 + 0.2, vOn.y * 0.16)).b);
  vec3 c = mix(a, b, patch_);
  if (vOn.z < 0.5) {
    c *= 0.86 + 0.28 * step(0.5, fract(t * 130.0 + 0.5 * step(0.5, fract(vOn.y * 1.9099)))) ;
    // An eye either side of the head.
    float eyeAt = length(vec2((t - 0.026) * 62.0, (abs(abs(vOn.y) - 1.35)) * 2.4));
    c = mix(c, vec3(0.03, 0.02, 0.05), smoothstep(0.3, 0.24, eyeAt));
  } else c = mix(c, vec3(1.0, 0.55, 0.2), 0.35) * (0.8 + 0.35 * sin(vOn.x * 420.0 + vOn.y * 3.0) * 0.4);
  vec3 light = lightIn(mine, N, 1.0) + 0.25 * lightIn(mine, -N, 1.0);
  vec3 col = c * light;
  // Lit from within, more the darker the world.
  col += c * (0.1 + 0.55 * uDark[mine]) * (0.6 + 0.4 * scale) + uAccent[mine] * vFin * 0.16;
  col = through(col, mine, vAt, first);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * Ribbon fish as long as a boat, each swimming round and round through its ring: in at the
 * opening, out past the stone, and in again. Every time round it is a world further on, so in
 * any one world it comes out of nowhere, swims by, and is gone into the ring, a length at a time.
 */
export class Weavers {
  readonly mesh: THREE.InstancedMesh;
  private readonly every = { value: 12 };
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();

  constructor() {
    const along: number[] = [];
    const round: number[] = [];
    const fin: number[] = [];
    const quad = (t0: number, t1: number, a0: number, a1: number, f: number): void => {
      for (const [t, a] of [
        [t0, a0],
        [t1, a0],
        [t1, a1],
        [t0, a0],
        [t1, a1],
        [t0, a1],
      ]) {
        along.push(t);
        round.push(a);
        fin.push(f);
      }
    };
    const TAU = Math.PI * 2;
    for (let i = 0; i < LONG; i++) {
      // (Closer together at the head, where its shape turns fastest.)
      const t0 = (i / LONG) ** 1.35;
      const t1 = ((i + 1) / LONG) ** 1.35;
      for (let k = 0; k < ROUND; k++)
        quad(t0, t1, (k / ROUND) * TAU - Math.PI, ((k + 1) / ROUND) * TAU - Math.PI, 0);
      if (t0 > 0.06) for (let k = 0; k < 2; k++) quad(t0, t1, k / 2, (k + 1) / 2, 1);
      if (t0 > 0.075 && t0 < 0.17)
        for (const f of [2, 3]) for (let k = 0; k < 4; k++) quad(t0, t1, k / 4, (k + 1) / 4, f);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(along.length * 3), 3));
    g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
    g.setAttribute('aRound', new THREE.Float32BufferAttribute(round, 1));
    g.setAttribute('aFin', new THREE.Float32BufferAttribute(fin, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...airUniforms, uEvery: this.every },
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, MOST);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'gates-weaver';
  }

  fill(gates: readonly Gate[]): void {
    let n = 0;
    for (const g of gates) {
      if (n >= MOST) break;
      if (!hasWeaver(g)) continue;
      frameOf(g, this.m);
      this.m.scale(this.s.setScalar(g.r));
      this.mesh.setMatrixAt(n++, this.m);
    }
    commitInstances(this.mesh, n);
    this.every.value = Config.gates.weaverEvery;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
