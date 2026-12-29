import * as THREE from 'three';
import { Config } from '../../core/Config';
import { lerp, smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';
import { mulberry32 } from '../noise';
import { SEA_PARS, seaUniforms } from './sea';

/** Rings spreading on the surface from the last leaps and splashes. */
const RIPPLES = 4;
/** Where the bird has lately been: the plankton there still glows. */
const TRAIL = 10;
/** m: the box round the eye the plankton wraps in. */
const BOX = 58;

/** The open water itself, behind everything. */
function dome(): THREE.Mesh {
  const g = new THREE.SphereGeometry(1, 24, 16);
  const m = new THREE.ShaderMaterial({
    uniforms: seaUniforms,
    vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`,
    fragmentShader: /* glsl */ `
${SEA_PARS}
varying vec3 vDir;
void main() {
  gl_FragColor = vec4(seaColor(normalize(vDir)), 1.0);
  #include <colorspace_fragment>
}`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = -20;
  mesh.name = 'open-water';
  return mesh;
}

/** Rings of quads round the eye, closer together near it. */
function discGeometry(): THREE.BufferGeometry {
  const RINGS = 52;
  const SPOKES = 72;
  const pos: number[] = [0, 0, 0];
  const idx: number[] = [];
  for (let r = 1; r <= RINGS; r++) {
    const d = 1500 * (r / RINGS) ** 2.3;
    for (let s = 0; s < SPOKES; s++) {
      const a = ((s + (r % 2) / 2) / SPOKES) * Math.PI * 2;
      pos.push(Math.sin(a) * d, 0, Math.cos(a) * d);
    }
  }
  const at = (r: number, s: number): number => 1 + (r - 1) * SPOKES + (s % SPOKES);
  for (let s = 0; s < SPOKES; s++) idx.push(0, at(1, s), at(1, s + 1));
  for (let r = 1; r < RINGS; r++)
    for (let s = 0; s < SPOKES; s++)
      idx.push(at(r, s), at(r + 1, s), at(r + 1, s + 1), at(r, s), at(r + 1, s + 1), at(r, s + 1));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

const surfaceVert = /* glsl */ `
uniform float uSurf;
uniform float uSeaTime;
varying vec3 vW;
void main() {
  vec3 p = position + vec3(cameraPosition.x, uSurf, cameraPosition.z);
  float near = 1.0 - smoothstep(60.0, 420.0, length(position.xz));
  p.y += near * (0.7 * sin(p.x * 0.055 + uSeaTime * 0.8) + 0.55 * sin(p.z * 0.071 - uSeaTime * 0.66 + p.x * 0.02));
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const surfaceFrag = /* glsl */ `
${SEA_PARS}
uniform vec3 uSkyTop;
uniform vec3 uSkyLow;
uniform vec4 uRipple[${RIPPLES}];
varying vec3 vW;

float sHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float sNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y);
}
float swell(vec2 p) {
  float t = uSeaTime;
  float h = sin(p.x * 0.055 + t * 0.8) * 0.7 + sin(p.y * 0.071 - t * 0.66 + p.x * 0.02) * 0.55;
  h += (sNoise(p * 0.11 + vec2(t * 0.32, -t * 0.21)) - 0.5) * 2.1;
  h += (sNoise(p * 0.31 + vec2(-t * 0.5, t * 0.4)) - 0.5) * 0.8;
  h += (sNoise(p * 0.83 + vec2(t * 0.8, t * 0.6)) - 0.5) * 0.26;
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 r = uRipple[i];
    float age = t - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 6.0) continue;
    float d = distance(p, r.xy);
    float front = age * 9.0;
    h += r.w * sin((d - front) * 0.9) * exp(-abs(d - front) * 0.16) * exp(-age * 0.7) * 1.2;
  }
  return h;
}
vec3 sky(vec3 d) {
  float up = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(uSkyLow, uSkyTop, pow(up, 0.55));
  float s = max(dot(d, uSunDir), 0.0);
  return c + uGlint * (0.35 * pow(s, 10.0) + 2.6 * pow(s, 420.0));
}
void main() {
  vec3 to = vW - cameraPosition;
  float d = length(to);
  vec3 dir = to / d;
  float e = 0.22 + d * 0.004;
  vec2 p = vW.xz;
  float h = swell(p);
  vec2 g = vec2(swell(p + vec2(e, 0.0)) - h, swell(p + vec2(0.0, e)) - h) / e;
  g *= 1.0 / (1.0 + d * 0.006);
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 col;
  if (uOut < 0.5) {
    // From below: overhead the sky comes through a round window of light; past its edge the
    // surface is a mirror, and shows the deep.
    vec3 r = refract(dir, -n, 1.33);
    vec3 down = reflect(dir, -n);
    vec3 under = seaColor(normalize(down + vec3(0.0, -0.15, 0.0))) * 1.12 + uShallow * 0.1;
    float cosI = max(dot(dir, n), 0.0);
    float window = smoothstep(0.60, 0.80, cosI);
    vec3 above = r == vec3(0.0) ? under : sky(normalize(r)) * 1.25 + uShallow * 0.25;
    col = mix(under, above, window);
    // The ripples' crests catch the light everywhere.
    col += uGlint * smoothstep(0.55, 1.5, h) * (0.10 + 0.22 * window);
    col = mix(col, seaColor(dir), seaVeil(d) * mix(1.0, 0.72, window));
  } else {
    vec3 r = reflect(dir, n);
    r.y = abs(r.y);
    float f = 0.04 + 0.96 * pow(1.0 - max(dot(-dir, n), 0.0), 5.0);
    vec3 body = mix(uDeep, uShallow, 0.34 + 0.22 * smoothstep(-0.6, 1.6, h)) * 0.85;
    col = mix(body, sky(r), clamp(f, 0.0, 0.92));
    col += uGlint * 1.6 * pow(max(dot(r, uSunDir), 0.0), 160.0);
    float foam = 0.0;
    for (int i = 0; i < ${RIPPLES}; i++) {
      vec4 q = uRipple[i];
      float age = uSeaTime - q.z;
      if (q.w <= 0.0 || age < 0.0 || age > 6.0) continue;
      float a = distance(p, q.xy);
      // A thin broken ring running out, and the churned water it leaves, gone to lace.
      float torn = sNoise(p * 0.9 + 3.0) * 0.6 + sNoise(p * 2.6 + age * 0.4) * 0.4;
      float ring = 0.9 * exp(-pow((a - age * 5.0 - 1.0) * 0.8, 2.0)) * smoothstep(0.25, 0.6, torn);
      ring += 0.8 * exp(-a * a * 0.09) * smoothstep(0.42, 0.66, torn);
      foam += q.w * ring * exp(-age * 0.7);
    }
    col = mix(col, uSkyLow * 0.55 + vec3(0.45), clamp(foam, 0.0, 0.85));
    col = mix(col, uHaze, smoothstep(uHazeAt.x, uHazeAt.y, d));
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** Shafts of light slanting down from the surface, standing in a box round the eye. */
function beamsMesh(seed: number, count: number): THREE.Mesh {
  const rand = mulberry32(seed * 13 + 5);
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1, 1, 8).translate(0, -0.5, 0);
  g.index = quad.index;
  g.setAttribute('position', quad.getAttribute('position'));
  const sd = new Float32Array(count * 4);
  for (let i = 0; i < sd.length; i++) sd[i] = rand();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 4));
  g.instanceCount = count;
  const m = new THREE.ShaderMaterial({
    uniforms: { ...seaUniforms, uBeams: { value: 1 } },
    vertexShader: /* glsl */ `
${SEA_PARS}
attribute vec4 aSeed;
varying vec2 vUv;
varying float vA;
void main() {
  const float R = 320.0;
  vec3 axis = -uSunDir;
  vec2 at = mod(aSeed.xy * R - cameraPosition.xz + R * 0.5, R) - R * 0.5;
  // Each opens and closes slowly as the swell overhead focuses the light and lets it go.
  float open = 0.5 + 0.5 * sin(uSeaTime * (0.22 + 0.3 * aSeed.z) + aSeed.w * 40.0);
  float len = 70.0 + 95.0 * aSeed.z;
  float wide = mix(3.0, 13.0, aSeed.w) * (0.7 + 0.5 * open);
  vec3 top = vec3(cameraPosition.x + at.x, uSurf, cameraPosition.z + at.y);
  float t = -position.y;
  vec3 c = top + axis * len * t;
  vec3 side = normalize(cross(axis, cameraPosition - c));
  vec3 p = c + side * position.x * wide * (1.0 + 0.7 * t);
  float d = distance(c, cameraPosition);
  vA = open * smoothstep(14.0, 46.0, d) * (1.0 - smoothstep(R * 0.32, R * 0.48, length(at)));
  vUv = vec2(position.x * 2.0, t);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: /* glsl */ `
${SEA_PARS}
uniform float uBeams;
varying vec2 vUv;
varying float vA;
void main() {
  float x = 1.0 - vUv.x * vUv.x;
  float a = x * x * vA * smoothstep(0.0, 0.06, vUv.y) * pow(1.0 - vUv.y, 1.5);
  // Finer rays within each shaft.
  a *= 0.7 + 0.3 * sin(vUv.x * 9.0 + uSeaTime * 0.7);
  vec3 col = (uGlint * 0.55 + uShallow * 0.6) * a * uBeams;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.name = 'sunbeams';
  return mesh;
}

/** Plankton: pale specks by day; in the dark each lights up where the bird has stirred it. */
function motesMesh(seed: number, count: number): THREE.Mesh {
  const rand = mulberry32(seed * 41 + 17);
  const g = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(2, 2);
  g.index = quad.index;
  g.setAttribute('position', quad.getAttribute('position'));
  const sd = new Float32Array(count * 4);
  for (let i = 0; i < sd.length; i++) sd[i] = rand();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 4));
  g.instanceCount = count;
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...seaUniforms,
      uTrail: { value: Array.from({ length: TRAIL }, () => new THREE.Vector4(0, -999, 0, -99)) },
      uGloom: { value: 0 },
    },
    vertexShader: /* glsl */ `
${SEA_PARS}
attribute vec4 aSeed;
uniform vec4 uTrail[${TRAIL}];
uniform float uGloom;
varying vec2 vUv;
varying vec4 vC;
void main() {
  const float B = ${BOX.toFixed(1)};
  float s = aSeed.w * 90.0;
  vec3 anchor = aSeed.xyz * B + vec3(sin(uSeaTime * 0.21 + s), uSeaTime * -0.22 + sin(uSeaTime * 0.3 + s * 2.0) * 0.6, cos(uSeaTime * 0.17 + s)) * 1.4;
  vec3 rel = mod(anchor - cameraPosition + B * 0.5, B) - B * 0.5;
  vec3 p = cameraPosition + rel;
  float d = length(rel);
  float fade = (1.0 - smoothstep(B * 0.3, B * 0.5, d)) * smoothstep(1.5, 5.0, d);
  float stir = 0.0;
  for (int i = 0; i < ${TRAIL}; i++) {
    float age = uSeaTime - uTrail[i].w;
    float r = 2.6 + age * 1.7;
    stir = max(stir, (1.0 - smoothstep(r * 0.4, r, distance(p, uTrail[i].xyz))) * exp(-age * 0.55));
  }
  float lit = stir * uGloom;
  vec3 living = mix(vec3(0.12, 0.85, 1.0), vec3(0.45, 0.5, 1.0), step(0.72, aSeed.w));
  // Specks in the helmet's lamp shine as dust does in any beam.
  vec3 toLamp = p - uBird;
  float ld = max(length(toLamp), 0.1);
  float beam = smoothstep(0.8, 0.98, dot(toLamp / ld, uLampDir)) * (1.0 - smoothstep(8.0, 46.0, ld));
  vec3 col = (uShallow * 0.5 + vec3(0.12)) * (0.25 + seaLight(p.y)) * 0.8 + uLamp * beam * 0.6;
  col += living * lit * uGlow * 2.2 + living * uGloom * 0.16;
  float over = 1.0 - step(uSurf - 0.4, p.y);
  vC = vec4(col, fade * over * (1.0 - uOut));
  float size = (0.028 + 0.05 * aSeed.w * aSeed.w) * (1.0 + 1.1 * lit) * (0.7 + d * 0.035);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vUv = position.xy;
  gl_Position = projectionMatrix * viewMatrix * vec4(p + (right * position.x + up * position.y) * size, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying vec2 vUv;
varying vec4 vC;
void main() {
  float a = smoothstep(1.0, 0.1, length(vUv)) * vC.a;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vC.rgb * a, 1.0);
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.name = 'plankton';
  return mesh;
}

/** The lamp's own shaft in the water ahead of the bird: a faint cone, brightest at the glass. */
function lampCone(): THREE.Mesh {
  const g = new THREE.CylinderGeometry(0.12, 7.5, 30, 20, 6, true)
    .translate(0, -15, 0)
    .rotateX(-Math.PI / 2);
  const m = new THREE.ShaderMaterial({
    uniforms: seaUniforms,
    vertexShader: /* glsl */ `
varying vec3 vN;
varying vec3 vP;
varying float vT;
void main() {
  vT = position.z / 30.0;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vN = mat3(modelMatrix) * normal;
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uLamp;
varying vec3 vN;
varying vec3 vP;
varying float vT;
void main() {
  float f = abs(dot(normalize(vN), normalize(cameraPosition - vP)));
  float a = pow(f, 1.6) * pow(1.0 - vT, 2.2) * 0.11;
  gl_FragColor = vec4(uLamp * a, 1.0);
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.name = 'lamp-cone';
  return mesh;
}

const Z = new THREE.Vector3(0, 0, 1);

/**
 * The water of Whalesong Deep: the open blue all round, the surface seen from below (the sky
 * through its window of light, a mirror beyond it) and, on a leap, from above, sunbeams, the
 * plankton that lights up in the bird's wake, and the shaft of its helmet's lamp.
 */
export class Waters {
  readonly group = new THREE.Group();
  private readonly open = dome();
  private readonly surface: THREE.Mesh;
  private readonly beams: THREE.Mesh;
  private readonly motes: THREE.Mesh;
  private readonly cone = lampCone();
  private readonly ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, -99, 0));
  private readonly trail: THREE.Vector4[];
  private nextRipple = 0;
  private nextTrail = 0;
  private trailFor = 0;
  private readonly beamCount = 34;
  private readonly moteCount = Config.deep.motes;

  constructor(seed: number) {
    this.surface = new THREE.Mesh(
      discGeometry(),
      new THREE.ShaderMaterial({
        uniforms: {
          ...seaUniforms,
          uSkyTop: { value: new THREE.Color() },
          uSkyLow: { value: new THREE.Color() },
          uRipple: { value: this.ripples },
        },
        vertexShader: surfaceVert,
        fragmentShader: surfaceFrag,
        side: THREE.DoubleSide,
      }),
    );
    this.surface.frustumCulled = false;
    this.surface.name = 'sea-surface';
    this.beams = beamsMesh(seed, this.beamCount);
    this.motes = motesMesh(seed, this.moteCount);
    this.trail = (this.motes.material as THREE.ShaderMaterial).uniforms.uTrail
      .value as THREE.Vector4[];
    this.group.add(this.open, this.surface, this.beams, this.motes, this.cone);
  }

  /** A ring spreads on the surface from (x, z). */
  ripple(x: number, z: number, time: number, strength: number): void {
    this.ripples[this.nextRipple].set(x, z, time, strength);
    this.nextRipple = (this.nextRipple + 1) % RIPPLES;
  }

  frame(
    dt: number,
    time: number,
    day: DayCycle,
    s: { eyeOut: boolean; gloom: number; lit: number },
    bird: THREE.Vector3,
    dir: THREE.Vector3,
  ): void {
    const p = day.palette;
    this.open.visible = this.beams.visible = !s.eyeOut;
    const u = (this.surface.material as THREE.ShaderMaterial).uniforms;
    u.uSkyTop.value.copy(p.skyTop);
    u.uSkyLow.value.copy(p.skyHorizon);
    const night = smoothstep(0.35, 0.95, p.stars);
    (this.beams.material as THREE.ShaderMaterial).uniforms.uBeams.value =
      Config.deep.beams * lerp(1, 0.6, night);
    (this.motes.material as THREE.ShaderMaterial).uniforms.uGloom.value = smoothstep(
      0.35,
      0.8,
      s.gloom,
    );
    const share = Math.max(0.35, Config.render.coverDensity);
    (this.motes.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.floor(
      this.moteCount * Math.min(1, share),
    );
    this.trailFor -= dt;
    if (this.trailFor <= 0) {
      this.trailFor = 0.16;
      this.trail[this.nextTrail].set(bird.x, bird.y, bird.z, time);
      this.nextTrail = (this.nextTrail + 1) % TRAIL;
    }
    this.cone.visible = s.lit > 0.02;
    this.cone.position.copy(bird).addScaledVector(dir, 1.1);
    this.cone.quaternion.setFromUnitVectors(Z, dir);
  }

  dispose(): void {
    for (const m of [this.open, this.surface, this.beams, this.motes, this.cone]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
