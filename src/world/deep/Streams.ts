import * as THREE from 'three';
import { Config } from '../../core/Config';
import { mulberry32 } from '../noise';
import type { Currents, Stream } from './currents';
import { SEA_PARS, seaUniforms } from './sea';

/** Long pale streaks, and short bright ones like bubbles swept along, in one stream. */
const LONG = 22;
const SHORT = 16;
/** Strip pieces per point of a stream: it bends smoothly between them. */
const FINE = 1;
/** m the bird flies, and the streams in view are looked up again. */
const EVERY = 40;

const material = (): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    uniforms: { ...seaUniforms, uRide: { value: 0 }, uStreak: { value: 1 } },
    vertexShader: /* glsl */ `
${SEA_PARS}
attribute vec3 aWay;
attribute vec4 aAt;
attribute vec4 aStrand;
uniform float uRide;
varying vec3 vAt;
varying vec3 vShape;
varying float vA;
void main() {
  // aAt: m along, the stream's length, side of the strip; aStrand: angle, radius, length, seed.
  vec3 right = normalize(cross(aWay, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, aWay);
  // Nearly side by side, each wavering in its own time, all turning a little as they go.
  float n = aStrand.w * 40.0;
  float a = aStrand.x + aAt.x * 0.004 + 0.18 * sin(aAt.x * 0.014 + n - uSeaTime * 0.5);
  float r = aStrand.y * (1.0 + 0.16 * sin(aAt.x * 0.019 + n * 1.7 - uSeaTime * 0.8));
  vec3 c = position + (right * cos(a) + up * sin(a)) * r;
  vec3 to = cameraPosition - c;
  float d = length(to);
  bool dash = aStrand.z < 12.0;
  float wide = (dash ? 0.05 : 0.07) + d * (dash ? 0.0011 : 0.0016);
  c += normalize(cross(aWay, to / d)) * aAt.z * wide;
  float ends = smoothstep(0.0, 45.0, aAt.x) * smoothstep(0.0, 45.0, aAt.y - aAt.x);
  // Faint close by, so a ride is a shimmer round the bird and not a rush of lines; gone into the water's veil far off (additive light can't be fogged).
  vA = ends * smoothstep(5.0, 38.0, d) * (1.0 - seaVeil(d)) * (1.0 - uOut) * (dash ? 1.5 : 1.0);
  vAt = vec3(aAt.x, aStrand.z, aStrand.w);
  vShape = vec3(aAt.z, c.y, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(c, 1.0);
}`,
    fragmentShader: /* glsl */ `
${SEA_PARS}
uniform float uRide;
uniform float uStreak;
varying vec3 vAt;
varying vec3 vShape;
varying float vA;
void main() {
  // Each strand is a row of streaks running downstream, bright at the head, thinning behind.
  float speed = 24.0 + 9.0 * vAt.z;
  float s = fract((vAt.x - uSeaTime * speed) / vAt.y + vAt.z * 7.0);
  float streak = smoothstep(0.1, 0.8, s) * smoothstep(1.0, 0.8, s);
  float edge = 1.0 - vShape.x * vShape.x;
  float l = seaLight(vShape.y);
  // By day the light over the sea in it; in the dark, living light, as in the bird's own wake.
  vec3 col = (uShallow * 0.75 + vec3(0.28)) * (0.16 + 0.84 * l) * mix(0.35, 1.0, uDaylight);
  col += mix(vec3(0.12, 0.72, 0.95), vec3(0.42, 0.5, 1.0), step(0.6, vAt.z)) * uGlow
       * 0.55 * (1.0 - smoothstep(0.08, 0.5, l * uDaylight));
  gl_FragColor = vec4(col * streak * edge * vA * uStreak * (1.0 - 0.3 * uRide), 1.0);
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

/** One stream's strands as strips along it; the shader winds them and runs the streaks. */
function strands(st: Stream): THREE.BufferGeometry {
  const rand = mulberry32(Math.floor(st.seed * 1e6) + 3);
  const curve = new THREE.CatmullRomCurve3(
    Array.from(
      { length: st.n },
      (_, i) => new THREE.Vector3(st.pts[i * 3], st.pts[i * 3 + 1], st.pts[i * 3 + 2]),
    ),
  );
  const rows = (st.n - 1) * FINE + 1;
  const count = LONG + SHORT;
  const len = (st.n - 1) * 12;
  const pos = new Float32Array(rows * count * 6);
  const way = new Float32Array(rows * count * 6);
  const at = new Float32Array(rows * count * 6);
  const strand = new Float32Array(rows * count * 8);
  const index: number[] = [];
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const R = Config.deep.currentRadius;
  const rolls = Array.from({ length: count }, (_, k) => [
    rand() * Math.PI * 2,
    R * Math.sqrt(0.08 + 0.92 * rand()),
    k < LONG ? 30 + 45 * rand() : 7 + 4.5 * rand(),
    rand(),
  ]);
  for (let i = 0; i < rows; i++) {
    const u = i / (rows - 1);
    curve.getPoint(u, p);
    curve.getTangent(u, t);
    for (let k = 0; k < count; k++)
      for (let e = 0; e < 2; e++) {
        const v = (k * rows + i) * 2 + e;
        p.toArray(pos, v * 3);
        t.toArray(way, v * 3);
        at[v * 3] = u * len;
        at[v * 3 + 1] = len;
        at[v * 3 + 2] = e * 2 - 1;
        strand.set(rolls[k], v * 4);
        if (e === 0 && i < rows - 1) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aWay', new THREE.BufferAttribute(way, 3));
  g.setAttribute('aAt', new THREE.BufferAttribute(at, 3));
  g.setAttribute('aStrand', new THREE.BufferAttribute(strand, 4));
  g.setIndex(index);
  // Room for the strands round the line, so culling never takes a stream still in view.
  g.computeBoundingSphere();
  g.boundingSphere!.radius += R * 1.5;
  return g;
}

/** Draws the currents near the bird: pale streaks running down each, wavering as they go. */
export class Streams {
  readonly group = new THREE.Group();
  private readonly mat = material();
  private readonly drawn = new Map<Stream, THREE.Mesh>();
  private readonly found: Stream[] = [];
  private lx = Infinity;
  private lz = Infinity;

  constructor(private readonly C: Currents) {}

  /** `ride`: 0..1, how far one has the bird. */
  frame(x: number, z: number, ride: number): void {
    this.mat.uniforms.uRide.value = ride;
    this.mat.uniforms.uStreak.value = Config.deep.currentGlow;
    if (Math.hypot(x - this.lx, z - this.lz) < EVERY) return;
    this.lx = x;
    this.lz = z;
    const near = this.C.near(x, z, Config.deep.currentView, this.found);
    for (const [st, m] of this.drawn) {
      if (near.includes(st)) continue;
      this.drop(st, m);
    }
    for (const st of near) {
      if (this.drawn.has(st)) continue;
      const m = new THREE.Mesh(strands(st), this.mat);
      m.name = 'current';
      m.renderOrder = 4;
      this.drawn.set(st, m);
      this.group.add(m);
    }
  }

  private drop(st: Stream, m: THREE.Mesh): void {
    this.group.remove(m);
    m.geometry.dispose();
    this.drawn.delete(st);
  }

  dispose(): void {
    for (const [st, m] of this.drawn) this.drop(st, m);
    this.mat.dispose();
  }
}
