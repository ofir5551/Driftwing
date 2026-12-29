import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';

/** m: how far round the eye the deck and the curtains are drawn, and the curtains' own step. */
const REACH = 1000;
const STEP = 12;
/** m between one curtain and the next, and how tall they stand. */
const LINES = 420;
const TALL = 130;

const deckVert = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const deckFrag = /* glsl */ `
uniform sampler2D uTile;
uniform vec3 uLow;
uniform vec3 uHigh;
uniform float uTime;
uniform float uGlow;
uniform vec3 uBird;
varying vec3 vWorld;
void main() {
  vec2 p = vWorld.xz;
  // Long soft streamers, combed one way, drifting through each other.
  vec2 w = (texture2D(uTile, p * 0.00055 + uTime * 0.0006).rb - 0.5) * 0.5;
  float a = texture2D(uTile, p * vec2(0.0042, 0.0011) + w + vec2(uTime * 0.0016, 0.0)).r;
  float b = texture2D(uTile, p * vec2(0.013, 0.0034) + w * 2.0 - vec2(uTime * 0.0034, 0.0)).g;
  float big = texture2D(uTile, p * 0.0009 + 0.3).b;
  float veil = smoothstep(0.38, 0.85, a * 0.6 + b * 0.4);
  veil *= 0.25 + 0.75 * smoothstep(0.3, 0.7, big);
  float d = distance(p, cameraPosition.xz);
  float far = 1.0 - smoothstep(${(REACH * 0.35).toFixed(1)}, ${(REACH * 0.95).toFixed(1)}, d);
  // Edge on, a thin sheet shows more of itself.
  vec3 v = normalize(cameraPosition - vWorld);
  float graze = 1.0 / (0.35 + 1.6 * abs(v.y));
  // It wakes under the bird: rings spreading from where it flies low.
  float r = distance(p, uBird.xz);
  float wake = exp(-r * 0.075) * uBird.y;
  wake *= 0.75 + 0.5 * sin(r * 0.5 - uTime * 7.0);
  vec3 col = mix(uLow, uHigh, smoothstep(0.3, 0.75, b));
  // From high above it all but vanishes: it belongs to the bird that comes down to it.
  float close = mix(1.0, 0.16, smoothstep(30.0, 170.0, cameraPosition.y - vWorld.y));
  float k = veil * far * graze * uGlow * close + wake * 0.45;
  gl_FragColor = vec4(col * k, 1.0);
  #include <colorspace_fragment>
}`;

const curtainVert = /* glsl */ `
attribute float aLine;
uniform float uTime;
varying float vAlong;
varying float vUp;
varying float vFade;
varying float vLine;
void main() {
  // World-fixed lines, drawn only round the eye: the strip slides along them step by step.
  float x = position.x + floor(cameraPosition.x / ${STEP.toFixed(1)}) * ${STEP.toFixed(1)};
  float line = aLine + floor(cameraPosition.z / ${LINES.toFixed(1)});
  float z = (line + 0.5) * ${LINES.toFixed(1)} + 90.0 * sin(x * 0.0048 + line * 2.1) + 34.0 * sin(x * 0.013 + line * 5.0 + uTime * 0.05)
    + 7.0 * sin(x * 0.045 + uTime * 0.35 + line);
  vUp = position.y;
  vAlong = x;
  vLine = line;
  vec3 p = vec3(x, ${Config.orbit.deck.toFixed(1)} + vUp * ${TALL.toFixed(1)}, z);
  float d = distance(p.xz, cameraPosition.xz);
  // Gone right at the eye, so a curtain is flown through as light and never as a wall.
  vFade = (1.0 - smoothstep(${(REACH * 0.45).toFixed(1)}, ${(REACH * 0.9).toFixed(1)}, d)) * smoothstep(12.0, 70.0, d);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const curtainFrag = /* glsl */ `
uniform sampler2D uTile;
uniform float uTime;
uniform float uGlow;
varying float vAlong;
varying float vUp;
varying float vFade;
varying float vLine;
void main() {
  float rays = texture2D(uTile, vec2(vAlong * 0.0065 + uTime * 0.004, 0.13 + vLine * 0.21)).g;
  float fine = texture2D(uTile, vec2(vAlong * 0.027 - uTime * 0.011, 0.71 + vLine * 0.17)).r;
  float part = smoothstep(0.42, 0.68, texture2D(uTile, vec2(vAlong * 0.0011, 0.4 + vLine * 0.37)).b);
  float tall = 0.25 + 0.75 * rays;
  float k = smoothstep(0.0, 0.05, vUp) * pow(max(1.0 - vUp / tall, 0.0), 1.7) * (0.35 + 0.9 * fine);
  vec3 col = mix(vec3(0.08, 1.0, 0.52), vec3(0.62, 0.2, 1.0), smoothstep(0.12, 0.62, vUp));
  gl_FragColor = vec4(col * k * part * vFade * uGlow, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * The top of the Earth's air, glowing: a sheet of faint streamers at `Config.orbit.deck` (blue
 * by day, green and violet by night), which wakes in rings under a bird that skims it; and,
 * after dark, curtains of aurora standing on it that the bird flies through. All light, added
 * over what is behind; nothing of it is solid.
 */
export class Airglow {
  readonly group = new THREE.Group();
  private readonly deckMat: THREE.ShaderMaterial;
  private readonly curtainMat: THREE.ShaderMaterial;
  private readonly deck: THREE.Mesh;
  private readonly curtains: THREE.Mesh;
  private readonly dayLow = new THREE.Color('#2f7fe0');
  private readonly dayHigh = new THREE.Color('#9fe0ff');
  private readonly nightLow = new THREE.Color('#18c884');
  private readonly nightHigh = new THREE.Color('#8a6cff');

  constructor(tile: THREE.Texture) {
    const add = {
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    } as const;
    this.deckMat = new THREE.ShaderMaterial({
      uniforms: {
        uTile: { value: tile },
        uLow: { value: new THREE.Color() },
        uHigh: { value: new THREE.Color() },
        uTime: { value: 0 },
        uGlow: { value: 0 },
        uBird: { value: new THREE.Vector3() },
      },
      vertexShader: deckVert,
      fragmentShader: deckFrag,
      ...add,
    });
    this.deck = new THREE.Mesh(
      new THREE.CircleGeometry(REACH, 48).rotateX(-Math.PI / 2),
      this.deckMat,
    );
    this.deck.frustumCulled = false;
    this.deck.renderOrder = 2;
    this.deck.name = 'airglow';

    const pos: number[] = [];
    const lines: number[] = [];
    const idx: number[] = [];
    const n = Math.ceil(REACH / STEP);
    for (let l = -2; l <= 2; l++) {
      const base = pos.length / 3;
      for (let i = -n; i <= n; i++)
        for (const y of [0, 1]) {
          pos.push(i * STEP, y, 0);
          lines.push(l);
        }
      for (let i = 0; i < n * 2; i++) {
        const a = base + i * 2;
        idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aLine', new THREE.Float32BufferAttribute(lines, 1));
    g.setIndex(idx);
    this.curtainMat = new THREE.ShaderMaterial({
      uniforms: { uTile: { value: tile }, uTime: { value: 0 }, uGlow: { value: 0 } },
      vertexShader: curtainVert,
      fragmentShader: curtainFrag,
      ...add,
    });
    this.curtains = new THREE.Mesh(g, this.curtainMat);
    this.curtains.frustumCulled = false;
    this.curtains.renderOrder = 2;
    this.curtains.name = 'aurora';
    this.group.add(this.deck, this.curtains);
  }

  frame(time: number, day: DayCycle, bird: { x: number; y: number; z: number }): void {
    const O = Config.orbit;
    const night = smoothstep(0.5, 0.85, day.palette.stars);
    const u = this.deckMat.uniforms;
    u.uTime.value = time;
    u.uGlow.value = O.airglow * (0.1 + 0.16 * night);
    u.uLow.value.copy(this.dayLow).lerp(this.nightLow, night);
    u.uHigh.value.copy(this.dayHigh).lerp(this.nightHigh, night);
    // How strongly the bird wakes it: full on the deck, nothing by 45 m up.
    u.uBird.value.set(bird.x, 1 - smoothstep(4, 45, bird.y - O.deck), bird.z);
    this.deck.position.set(bird.x, O.deck, bird.z);
    this.curtainMat.uniforms.uTime.value = time;
    this.curtainMat.uniforms.uGlow.value = O.aurora * 0.55 * night;
    this.curtains.visible = night > 0.01;
  }

  dispose(): void {
    this.deck.geometry.dispose();
    this.curtains.geometry.dispose();
    this.deckMat.dispose();
    this.curtainMat.dispose();
  }
}
