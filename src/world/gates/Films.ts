import * as THREE from 'three';
import { commitInstances } from '../instances';
import { AIR, airUniforms, WAYS } from './air';
import type { Gate } from './GatesLayout';

const vert = /* glsl */ `
varying vec3 vAt;
varying vec2 vOn;
varying float vSide;
varying float vFar;
varying float vSeed;
uniform float uShow;
void main() {
  vec4 p = instanceMatrix * vec4(position, 1.0);
  vAt = p.xyz;
  vOn = position.xy;
  vec3 root = instanceMatrix[3].xyz;
  vSide = dot(cameraPosition - root, instanceMatrix[2].xyz);
  vFar = smoothstep(0.7, 0.97, distance(cameraPosition, root) / uShow);
  vSeed = fract(root.x * 0.137 + root.z * 0.071);
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const frag = /* glsl */ `
varying vec3 vAt;
varying vec2 vOn;
varying float vSide;
varying float vFar;
varying float vSeed;
uniform float uFilm;
${WAYS}
${AIR}
void main() {
  float r = length(vOn);
  if (r > 1.0) discard;
  float first;
  // (Just on the eye's side of its own ring.)
  vec3 v = vAt - cameraPosition;
  float d = length(v);
  int world = worldAt(vAt - v / d * min(0.4, d * 0.5), first);
  int to = (world + (vSide < 0.0 ? 1 : 3)) & 3;
  // Light runs round the inner edge in tongues, licking in toward the middle.
  float ang = atan(vOn.y, vOn.x) / 6.2831853;
  float a = texture2D(tNoise, vec2(ang * 3.0 + vSeed, r * 0.5 - uTime * 0.035)).g;
  float b = texture2D(tNoise, vec2(ang * 7.0 - uTime * 0.012, r * 0.8 - uTime * 0.05)).r;
  float lick = smoothstep(0.91 - 0.16 * a, 1.0, r - 0.05 * b);
  float edge = (0.07 * smoothstep(0.6, 1.0, r) + lick * 0.95) * uFilm;
  // Too far to see through: a pane of that world's own haze, that thins as one comes near.
  vec3 pane = uMist[to] * 0.85 + uAccent[to] * 0.16;
  vec3 glow = uAccent[to] * edge;
  float cover = vFar * 0.92;
  float h = hazeOver(d);
  float alpha = clamp(cover + edge * 0.5, 0.0, 1.0) * (1.0 - h);
  gl_FragColor = vec4((pane * cover + glow) * (1.0 - h), alpha);
  #include <colorspace_fragment>
}`;

/** The light that plays in a ring's opening, and the pane that closes the far ones. */
export class Films {
  readonly mesh: THREE.InstancedMesh;
  readonly show = { value: 900 };
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();

  constructor(cap: number) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...airUniforms, uShow: this.show },
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 48), mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'gates-film';
  }

  fill(gates: readonly Gate[], turn: (g: Gate, out: THREE.Matrix4) => void): void {
    const n = Math.min(gates.length, this.mesh.instanceMatrix.count);
    for (let i = 0; i < n; i++) {
      turn(gates[i], this.m);
      this.m.scale(this.s.setScalar(gates[i].r));
      this.mesh.setMatrixAt(i, this.m);
    }
    commitInstances(this.mesh, n);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
