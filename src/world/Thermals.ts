import * as THREE from 'three';
import { Config } from '../core/Config';
import { clamp } from '../core/math';
import { hash2 } from './noise';

export interface Thermal {
  x: number;
  z: number;
  base: number; // ground height
  r: number;
  top: number;
}

const MOTES = 160;
const RIBBONS = 4; // helical wind streaks per column
const RIBBON_SEGS = 40;
const RIBBON_TURNS = 1.4; // turns each streak makes from foot to top
const RIBBON_WIDTH = 3.5; // m, the streak's height

/** The column's radius at height fraction h (0 foot .. 1 top): rising air spreads as it climbs. */
export function thermalRadius(r: number, h: number): number {
  return r * (0.8 + 0.5 * h);
}

// Motes spiral up the column entirely in the vertex shader: per-mote angle/radius/phase/speed
// are static attributes, time does the rest. They race up (20-34 m/s) so the column reads as a
// strong updraft, not drifting dust.
const vert = /* glsl */ `
attribute vec4 aMote; // angle, radius (0..1), phase (0..1), speed
uniform float uTime;
uniform float uRadius;
uniform float uHeight;
uniform float uHalfHeight;
varying float vAlpha;
void main() {
  float h = fract(aMote.z + uTime * aMote.w / uHeight);
  float ang = aMote.x + uTime * (0.9 + aMote.w * 0.02) + h * 5.0;
  float rad = uRadius * aMote.y * (0.8 + 0.5 * h);
  vec3 p = vec3(sin(ang) * rad, h * uHeight, cos(ang) * rad);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = 0.45 * projectionMatrix[1][1] * uHalfHeight / max(-mv.z, 0.1);
  vAlpha = smoothstep(0.0, 0.08, h) * smoothstep(1.0, 0.55, h);
}`;

const frag = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, r) * vAlpha * 0.6;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}`;

// Helical streaks of wind winding up the column, spun round it and dashed so the dashes race
// upward: it reads as air being drawn up, unlike a destination's beacon (a still column of warm
// light). Kept under 1 so bloom leaves it alone.
const ribVert = /* glsl */ `
attribute vec3 aRib; // ribbon index / RIBBONS, height fraction, across (0..1)
uniform float uTime;
varying vec3 vRib;
void main() {
  vRib = aRib;
  float spin = uTime * 0.7;
  float c = cos(spin), s = sin(spin);
  vec3 p = vec3(position.x * c + position.z * s, position.y, -position.x * s + position.z * c);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const ribFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
varying vec3 vRib;
void main() {
  float h = vRib.y;
  // Two or three dashes per streak in flight at once, racing up at ~1.1 column heights a second.
  float d = fract(h * 2.5 - uTime * 0.55 + vRib.x * 1.7);
  float dash = smoothstep(0.0, 0.25, d) * smoothstep(0.75, 0.35, d);
  float edge = sin(vRib.z * 3.14159);
  float a = dash * edge * smoothstep(0.0, 0.1, h) * smoothstep(1.0, 0.6, h) * 0.32;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
}`;

/** One column's streaks: unit radius and height (the group's scale sets both). */
function ribbonGeometry(): THREE.BufferGeometry {
  const verts = RIBBONS * (RIBBON_SEGS + 1) * 2;
  const pos = new Float32Array(verts * 3);
  const rib = new Float32Array(verts * 3);
  const index: number[] = [];
  let v = 0;
  for (let k = 0; k < RIBBONS; k++) {
    const base = v;
    for (let i = 0; i <= RIBBON_SEGS; i++) {
      const h = i / RIBBON_SEGS;
      const a = (k / RIBBONS) * Math.PI * 2 + h * Math.PI * 2 * RIBBON_TURNS;
      const rad = thermalRadius(1, h);
      for (let side = 0; side < 2; side++) {
        // Height in unit space: the group's y scale is the column height.
        const y = h + (side * RIBBON_WIDTH) / Config.thermals.height;
        pos.set([Math.sin(a) * rad, y, Math.cos(a) * rad], v * 3);
        rib.set([k / RIBBONS, h, side], v * 3);
        v++;
      }
      if (i < RIBBON_SEGS) {
        const q = base + i * 2;
        index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRib', new THREE.BufferAttribute(rib, 3));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Rising-air columns on a sparse grid, placed on open low ground. Flying into one launches the
 * bird (the surge is the flight model's; this says where the columns are).
 */
export class Thermals {
  readonly group = new THREE.Group();
  readonly active: Thermal[] = [];
  private readonly pool: THREE.Group[] = [];
  private readonly used: THREE.Group[] = [];
  private readonly moteGeo: THREE.BufferGeometry;
  private readonly moteMat: THREE.ShaderMaterial;
  private readonly ribMat: THREE.ShaderMaterial;
  private readonly ribGeo: THREE.BufferGeometry;
  /** A level's own material for the streaks (`World.updraft`), or null for the wind's. */
  private look: THREE.ShaderMaterial | null = null;
  private lastCx = NaN;
  private lastCz = NaN;

  constructor(
    private readonly groundAt: (x: number, z: number) => number,
    private readonly allowed: (x: number, z: number, r: number) => boolean = () => true,
  ) {
    const motes = new Float32Array(MOTES * 4);
    for (let i = 0; i < MOTES; i++) {
      motes.set(
        [
          Math.random() * Math.PI * 2,
          Math.sqrt(Math.random()),
          Math.random(),
          20 + Math.random() * 14,
        ],
        i * 4,
      );
    }
    this.moteGeo = new THREE.BufferGeometry();
    this.moteGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3),
    );
    this.moteGeo.setAttribute('aMote', new THREE.BufferAttribute(motes, 4));
    this.moteMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRadius: { value: 20 },
        uHeight: { value: Config.thermals.height },
        uHalfHeight: { value: 400 },
        uColor: { value: new THREE.Color('#e6f2ff') },
      },
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ribGeo = ribbonGeometry();
    this.ribMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color('#e6f2ff') }, uTime: { value: 0 } },
      vertexShader: ribVert,
      fragmentShader: ribFrag,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  }

  private thermalAt(i: number, j: number): Thermal | null {
    const seed = Config.world.seed;
    const T = Config.thermals;
    if (hash2(i, j, seed + 60) > T.chance) return null;
    const x = (i + 0.25 + hash2(i, j, seed + 61) * 0.5) * T.cell;
    const z = (j + 0.25 + hash2(i, j, seed + 62) * 0.5) * T.cell;
    const base = Math.max(this.groundAt(x, z), Config.world.waterLevel);
    if (base > T.maxBase) return null; // keep them over valleys and meadows
    const r = T.radius + hash2(i, j, seed + 63) * T.radiusJitter;
    if (!this.allowed(x, z, r)) return null;
    return { x, z, base, r, top: base + T.height };
  }

  update(px: number, pz: number): void {
    const cell = Config.thermals.cell;
    const cx = Math.floor(px / cell);
    const cz = Math.floor(pz / cell);
    if (cx === this.lastCx && cz === this.lastCz) return;
    this.lastCx = cx;
    this.lastCz = cz;
    for (const g of this.used) {
      this.group.remove(g);
      this.pool.push(g);
    }
    this.used.length = 0;
    this.active.length = 0;
    const r = Math.ceil(Math.min(Config.render.drawDistance, 700) / cell);
    for (let j = cz - r; j <= cz + r; j++)
      for (let i = cx - r; i <= cx + r; i++) {
        const t = this.thermalAt(i, j);
        if (!t) continue;
        const g = this.pool.pop() ?? this.makeVisual();
        g.position.set(t.x, t.base, t.z);
        const motes = g.children[0] as THREE.Points;
        const rib = g.children[1] as THREE.Mesh;
        motes.scale.set(t.r / 20, 1, t.r / 20);
        rib.scale.set(t.r, Config.thermals.height, t.r);
        this.group.add(g);
        this.used.push(g);
        this.active.push(t);
      }
  }

  /** Forget the placed columns so the next update re-places them (level switch). */
  reset(): void {
    this.lastCx = this.lastCz = NaN;
  }

  /** Draw the streaks in a level's own material (and leave out the motes), or in the wind's. */
  setLook(look: THREE.ShaderMaterial | null): void {
    this.look = look;
    for (const g of [...this.used, ...this.pool]) {
      g.children[0].visible = !look;
      (g.children[1] as THREE.Mesh).material = look ?? this.ribMat;
    }
  }

  private makeVisual(): THREE.Group {
    const g = new THREE.Group();
    const pts = new THREE.Points(this.moteGeo, this.moteMat);
    pts.frustumCulled = false;
    const rib = new THREE.Mesh(this.ribGeo, this.ribMat);
    if (this.look) rib.material = this.look;
    pts.visible = !this.look;
    rib.renderOrder = 2;
    rib.frustumCulled = false; // spun in the shader
    g.add(pts, rib);
    return g;
  }

  render(time: number, halfHeight: number, tint: THREE.Color): void {
    if (this.look) this.look.uniforms.uTime.value = time;
    this.moteMat.uniforms.uTime.value = time;
    this.moteMat.uniforms.uHalfHeight.value = halfHeight;
    this.moteMat.uniforms.uColor.value.copy(tint);
    this.ribMat.uniforms.uTime.value = time;
    this.ribMat.uniforms.uColor.value.copy(tint);
  }

  /**
   * 0..1 how far inside a column a point is (deeper toward the core), 0 outside it or above its
   * top. The flight model launches the bird on the way in.
   */
  lift(x: number, y: number, z: number): number {
    for (const t of this.active) {
      if (y > t.top || y < t.base - 20) continue;
      const rad = thermalRadius(t.r, clamp((y - t.base) / (t.top - t.base), 0, 1));
      const d2 = (x - t.x) ** 2 + (z - t.z) ** 2;
      if (d2 > rad * rad) continue;
      return 1 - Math.sqrt(d2) / rad;
    }
    return 0;
  }

  nearest(x: number, z: number, radius: number): Thermal | null {
    let best: Thermal | null = null;
    let bd = radius * radius;
    for (const t of this.active) {
      const d = (x - t.x) ** 2 + (z - t.z) ** 2;
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best;
  }
}
