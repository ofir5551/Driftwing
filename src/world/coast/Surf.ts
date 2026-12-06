import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import type { DayCycle } from '../DayCycle';
import { MIST_PARS, mistUniforms } from '../Mist';
import { SURF_STRIDE, type CoastChunk } from './CoastScatter';
import { SWELL_PARS, swellUniforms } from '../swell';

const vert = /* glsl */ `
#include <fog_pars_vertex>
${SWELL_PARS}
uniform float uTime;
uniform float uFar;
attribute vec3 aFoam;
varying vec3 vFoam;
varying vec3 vWorld;
void main() {
  vFoam = aFoam;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  // Ride the heaving water.
  wp.y += swellLift(wp.xz, uTime, uFar);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

// The surf at every shore, on the swell's beat. aFoam: x = 0 at the rock .. 1 out at sea,
// z = strength. Each crest comes in as a line of white, breaks against the foot in a boil
// that spreads back out to sea and thins into lace before the next; the sets' big waves
// throw the most.
const frag = /* glsl */ `
#include <fog_pars_fragment>
${MIST_PARS}
${SWELL_PARS}
uniform float uTime;
uniform vec3 uFoamLit;
uniform vec3 uFoamShade;
uniform float uSurf;
varying vec3 vFoam;
varying vec3 vWorld;
float sfHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float sfNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sfHash(i), sfHash(i + vec2(1.0, 0.0)), u.x),
             mix(sfHash(i + vec2(0.0, 1.0)), sfHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 p = vWorld.xz;
  float v = vFoam.x;
  float c = swellCount(p, uTime);
  float since = fract(c);
  float big = swellSet(floor(c), p);
  float brk = sfNoise(p * 0.3 + vec2(uTime * 0.3, -uTime * 0.2)) * 0.6 + sfNoise(p * 0.9 - uTime * 0.5) * 0.4;
  // The breaker: the crest's line of white as it nears the rock.
  float line = (1.0 - smoothstep(0.0, 0.06, since)) * smoothstep(0.0, 0.3, v) * (0.7 + 0.5 * big);
  // The boil: thrown back out from the foot after the crest hits, spreading and thinning.
  float reach = 0.15 + since * 1.6;
  float boil = (1.0 - smoothstep(reach - 0.25, reach, v)) * exp(-since * 2.6) * (0.75 + 0.5 * big);
  // Always some churn at the foot, and spent lace between the waves.
  float churn = (1.0 - smoothstep(0.02, 0.25, v)) * 0.7;
  float lace = smoothstep(0.5, 0.78, brk) * (1.0 - v) * 0.45;
  float edge = 1.0 - smoothstep(0.75, 1.0, v);
  float a = clamp(max(max(churn, boil), max(line * 0.85, lace)) * edge * (0.55 + 0.45 * brk), 0.0, 1.0) * uSurf;
  vec3 col = mix(uFoamShade, uFoamLit, 0.45 + 0.55 * brk);
  a *= vFoam.z;
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
  #include <fog_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistColor, mistAmount(vWorld));
}`;

/** Scratch for the foam's sunlit colour (no allocation per frame). */
const SUN = new THREE.Color();

/** Most shoreline segments drawn at once. */
const CAP = 9000;
/** Per segment: 8 foam vertices (4 rows out to sea). */
const VERTS = 8;
const INDICES = 18;
/** The foam's rows: metres out from the shoreline and their place across the band. */
const ROWS = [-1.5, 5, 14, 26];
const VS = [0, 0.25, 0.6, 1];
const RAISE = 0.12;

/**
 * The surf breaking along every shore near the bird, one mesh refilled from the chunks'
 * shoreline segments whenever the chunks change (the spray the crests throw up the cliffs is
 * `Crashes`).
 */
export class Surf {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(CAP * VERTS * 3);
  private readonly foam = new Float32Array(CAP * VERTS * 3);
  private readonly u: Record<string, THREE.IUniform>;

  constructor() {
    this.u = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uFoamLit: { value: new THREE.Color() },
        uFoamShade: { value: new THREE.Color() },
        uSurf: { value: 1 },
        uFar: { value: 900 },
      },
    ]);
    Object.assign(this.u, mistUniforms, swellUniforms);
    const idx = new Uint32Array(CAP * INDICES);
    for (let s = 0; s < CAP; s++) {
      const b = s * VERTS;
      let w = s * INDICES;
      for (let r = 0; r < 3; r++) {
        const a0 = b + r * 2;
        idx[w++] = a0;
        idx[w++] = a0 + 2;
        idx[w++] = a0 + 1;
        idx[w++] = a0 + 1;
        idx[w++] = a0 + 2;
        idx[w++] = a0 + 3;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage),
    );
    g.setAttribute(
      'aFoam',
      new THREE.BufferAttribute(this.foam, 3).setUsage(THREE.DynamicDrawUsage),
    );
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: vert,
        fragmentShader: frag,
        transparent: true,
        fog: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.name = 'surf';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2; // over the water
  }

  /** Refill from the chunks within reach of (px, pz). */
  rebuild(items: readonly CoastChunk[], px: number, pz: number): void {
    const reach = Config.render.propDistance + Config.world.chunkSize;
    const P = this.pos;
    const F = this.foam;
    let n = 0;
    for (const c of items) {
      const dx = c.ox + Config.world.chunkSize / 2 - px;
      const dz = c.oz + Config.world.chunkSize / 2 - pz;
      if (dx * dx + dz * dz > reach * reach) continue;
      const S = c.surf;
      for (let k = 0; k < S.length && n < CAP; k += SURF_STRIDE) {
        const x0 = S[k];
        const z0 = S[k + 1];
        const x1 = S[k + 2];
        const z1 = S[k + 3];
        const nx = S[k + 4];
        const nz = S[k + 5];
        const cliff = S[k + 6];
        // Overlap the neighbours a little so the band never shows a seam.
        const ex = (x1 - x0) * 0.08;
        const ez = (z1 - z0) * 0.08;
        let o = n * VERTS * 3;
        for (let r = 0; r < 4; r++) {
          const out = ROWS[r] * (r === 0 ? 1 : 0.8 + 0.4 * Math.min(cliff / 60, 1));
          for (let e = 0; e < 2; e++) {
            P[o] = (e ? x1 + ex : x0 - ex) + nx * out;
            P[o + 1] = RAISE;
            P[o + 2] = (e ? z1 + ez : z0 - ez) + nz * out;
            F[o] = VS[r];
            F[o + 1] = 0;
            F[o + 2] = 1;
            o += 3;
          }
        }
        n++;
      }
    }
    const g = this.mesh.geometry;
    const pa = g.getAttribute('position') as THREE.BufferAttribute;
    const fa = g.getAttribute('aFoam') as THREE.BufferAttribute;
    pa.clearUpdateRanges();
    fa.clearUpdateRanges();
    pa.addUpdateRange(0, n * VERTS * 3);
    fa.addUpdateRange(0, n * VERTS * 3);
    pa.needsUpdate = true;
    fa.needsUpdate = true;
    g.setDrawRange(0, n * INDICES);
  }

  frame(time: number, day: DayCycle): void {
    const p = day.palette;
    const night = smoothstep(0.2, 0.85, p.stars);
    const sun = smoothstep(-0.05, 0.3, day.sunDir.y);
    // Foam takes the hour's light: the sky's on its shaded side, warmed by the sun on the lit.
    this.u.uFoamShade.value
      .copy(p.hemiSky)
      .multiplyScalar(p.hemiIntensity * 0.7)
      .lerp(p.water, 0.25);
    SUN.copy(p.sun).multiplyScalar(p.sunIntensity * 0.45 * sun);
    (this.u.uFoamLit.value as THREE.Color)
      .copy(p.hemiSky)
      .multiplyScalar(p.hemiIntensity * 0.72)
      .add(SUN)
      .multiplyScalar(1 - 0.35 * night);
    this.u.uSurf.value = Config.coast.surf;
    this.u.uFar.value = Math.min(900, Config.render.drawDistance * 0.88);
    this.u.uTime.value = time;
  }

  /** The foam's colours in this light, sunlit and shaded (the crashes' spray takes them). */
  get lit(): THREE.Color {
    return this.u.uFoamLit.value as THREE.Color;
  }

  get shade(): THREE.Color {
    return this.u.uFoamShade.value as THREE.Color;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
