import * as THREE from 'three';
import { Config } from '../core/Config';
import { clamp, expDecay } from '../core/math';
import type { BirdShape } from './BirdShape';

/** The film's colours, shared by the bird's bubble and its flock's: thin rings of rainbow. */
export const FILM = /* glsl */ `
vec4 film(vec3 n, vec3 v, float drift, float light) {
  if (dot(n, v) < 0.0) n = -n;
  float edge = 1.0 - max(dot(n, v), 0.0);
  // As on a soap bubble: bands that crowd toward the rim and slide slowly down it.
  float thick = edge * edge * 1.5 + 0.16 * sin(n.y * 4.0 + drift) + 0.1 * sin(n.x * 5.0 - drift * 0.7);
  vec3 bands = 0.5 + 0.5 * cos(6.2832 * (thick + vec3(0.0, 0.3, 0.62)));
  vec3 col = mix(vec3(0.62, 0.95, 1.0), bands, 0.62) * light * 1.15;
  // A window of light high on one side, its small echo low on the other.
  float gleam = smoothstep(0.955, 0.995, dot(n, normalize(vec3(-0.55, 0.72, 0.42))))
              + 0.4 * smoothstep(0.975, 0.995, dot(n, normalize(vec3(0.6, -0.62, 0.5))));
  float rim = smoothstep(0.25, 0.95, edge);
  return vec4(col + gleam * light, 0.05 + 0.75 * rim * rim + 0.5 * gleam);
}`;

/** Seconds the film takes to burst, and how far it flies apart (times its size). */
const BURST = 0.16;
const BURST_SIZE = 1.45;

/**
 * The air a bird takes down with it: one thin, shimmering bubble round its head, bill and all.
 * It trembles at every stroke, leans back a little with speed, bursts as the bird leaps out of
 * the sea and gathers again, wobbling, as it dives back in. Built to the measure of any
 * `BirdShape`, in the head's frame.
 */
export class Bubble {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly rest = new THREE.Vector3();
  /** Its size (0: none, 1: whole) and its squash (0: round; + longer), each a loose spring. */
  private size = 1;
  private grow = 0;
  private squash = 0;
  private swing = 0;
  /** Seconds since it burst (Infinity: it hasn't). */
  private burst = Infinity;
  private wet = true;

  constructor(head: BirdShape['head']) {
    const back = head.skull.z - head.skull.r * 1.55;
    const front = head.bill.pos[2] + head.bill.length / 2 + 0.05;
    const long = (front - back) / 2;
    // Round for a short bill; for a crane's an egg, never a tube.
    const round = Math.max(head.skull.r * 1.7, long * 0.8);
    this.rest.set(round, round, Math.max(long, round));
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uTremble: { value: 0 },
        uLight: { value: 1 },
        uFade: { value: 1 },
      },
      vertexShader: /* glsl */ `
uniform float uTime;
uniform float uTremble;
varying vec3 vN;
varying vec3 vV;
void main() {
  // Never quite still: slow swells run over it, and quick ones after a stroke.
  float w = 0.014 * sin(position.x * 4.0 + uTime * 2.3) + 0.014 * sin(position.y * 5.0 - uTime * 1.9)
          + uTremble * (0.05 * sin(position.z * 6.0 - uTime * 21.0) + 0.03 * sin(position.x * 7.0 + uTime * 17.0));
  vec4 mv = modelViewMatrix * vec4(position * (1.0 + w), 1.0);
  vN = normalMatrix * (normal + position * w * 4.0);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: /* glsl */ `
uniform float uTime;
uniform float uLight;
uniform float uFade;
varying vec3 vN;
varying vec3 vV;
${FILM}
void main() {
  vec4 c = film(normalize(vN), normalize(vV), uTime * 0.8, uLight);
  gl_FragColor = vec4(c.rgb, min(c.a, 1.0) * uFade);
  #include <colorspace_fragment>
}`,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 24), this.mat);
    this.mesh.position.set(0, head.bill.pos[1] * 0.4, (front + back) / 2);
    this.mesh.renderOrder = 6;
    this.mesh.name = 'bubble';
    this.mesh.scale.copy(this.rest);
  }

  /**
   * `under`: the bird is under water. `stroke`: seconds since it last beat its wings.
   * `light`: 0..1, how much light there is down here for the film to catch.
   */
  update(dt: number, time: number, under: boolean, stroke: number, light: number): void {
    const B = Config.bubble;
    const u = this.mat.uniforms;
    if (under !== this.wet) {
      this.wet = under;
      if (under) {
        // Gathered from nothing: the spring carries it past its size and back.
        this.size = 0.15;
        this.grow = 0;
        this.burst = Infinity;
      } else this.burst = 0;
    }
    if (!under) {
      // (Time stands still: paused, or set down here. Then it is simply gone.)
      this.burst = dt > 0 ? this.burst + dt : BURST;
      const k = this.burst / BURST;
      this.mesh.visible = k < 1;
      this.mesh.scale.copy(this.rest).multiplyScalar(1 + (BURST_SIZE - 1) * Math.min(k, 1));
      u.uFade.value = Math.max(0, 1 - k);
      return;
    }
    this.mesh.visible = true;
    // (Two loose springs, stepped finely enough for a slow frame.)
    const h = Math.min(dt, 0.05) / 3;
    const kick = stroke < 0.12 ? B.kick : 0;
    for (let i = 0; i < 3; i++) {
      this.grow += ((1 - this.size) * B.spring - this.grow * B.damp) * h;
      this.size += this.grow * h;
      this.swing += (kick - this.squash * B.spring - this.swing * B.damp) * h;
      this.squash += this.swing * h;
    }
    const s = Math.max(0.05, this.size);
    const q = clamp(this.squash, -0.2, 0.2);
    this.mesh.scale.set(
      this.rest.x * s * (1 - q * 0.6),
      this.rest.y * s * (1 - q * 0.6),
      this.rest.z * s * (1 + q),
    );
    const shake = clamp(Math.abs(this.swing) * 0.5 + Math.abs(this.grow) * 0.12, 0, 1);
    u.uTremble.value +=
      (shake - u.uTremble.value) * expDecay(shake > u.uTremble.value ? 14 : 3, dt);
    u.uTime.value = time;
    u.uFade.value = 1;
    u.uLight.value = light;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
