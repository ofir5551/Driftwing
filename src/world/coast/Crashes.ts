import * as THREE from 'three';
import { Config } from '../../core/Config';
import { smoothstep } from '../../core/math';
import { MIST_PARS, mistUniforms } from '../Mist';
import { SWELL_PARS, swellCount, swellSet, swellUniforms } from '../swell';
import { SURF_STRIDE, type CoastChunk } from './CoastScatter';

/** The coast at a point on the shore: seaward normal, cliff height, the face's lean. */
export interface Shore {
  nx: number;
  nz: number;
  cliff: number;
  lean: number;
}

/** Share of a swell period a stretch's crash is set up before the crest reaches its middle. */
const LEAD = 0.1;

/** Most sheets of white water on the walls at once. */
const SHEETS = 900;
/** Most shoreline segments watched for crests. */
const SEGS = 6000;
/** Per segment: x0, z0, x1, z1, seaward normal x, z, cliff, lean. */
const SEG = 8;
/** Share of a sheet's length it reaches past each end (none: neighbours meet edge to edge). */
const OVERLAP = 0.0;

const NOISE = /* glsl */ `
float crHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float crNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(crHash(i), crHash(i + vec2(1.0, 0.0)), u.x),
             mix(crHash(i + vec2(0.0, 1.0)), crHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// 3D value noise on world position: continuous from one stretch of wall to the next.
float crHash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
// Turned off the axes, so its lattice never shows as blocks.
const mat3 CR_ROT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
float crNoise3(vec3 p) {
  p = CR_ROT * p;
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(crHash3(i), crHash3(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(crHash3(i + vec3(0.0, 1.0, 0.0)), crHash3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(crHash3(i + vec3(0.0, 0.0, 1.0)), crHash3(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(crHash3(i + vec3(0.0, 1.0, 1.0)), crHash3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}`;

// A sheet of white water on the face: a quad along a stretch of the shore, standing on the
// water and leaning back with the rock so it hugs it as it climbs.
const sheetVert = /* glsl */ `
#include <fog_pars_vertex>
${SWELL_PARS}
uniform float uTime;
uniform float uOff;
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
varying vec3 vPos;
varying float vU;
varying float vN;
varying float vH;
varying vec2 vNrm;
varying vec4 vC;
void main() {
  // aB.w is the wave: its age here is the time since its crest reached this point, so the
  // climb races along the wall with the crest, the same from one stretch to the next.
  float age = (swellCount(mix(aA.xy, aA.zw, 0.5), uTime) - aB.w) * 6.2831853 / uSwellW;
  if (age < -1.0 || age > aC.y + 1.0) {
    gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
    return;
  }
  float u = mix(-${OVERLAP.toFixed(2)}, 1.0 + ${OVERLAP.toFixed(2)}, position.x);
  vec2 base = mix(aA.xy, aA.zw, u);
  // Each end stands off along the coast's own normal there, shared with the neighbour.
  float ang = aB.x + atan(sin(aB.y - aB.x), cos(aB.y - aB.x)) * clamp(u, 0.0, 1.0);
  vec2 nrm = vec2(sin(ang), cos(ang));
  // From just under the heaving water (no slab showing through it) to over the climb's top.
  float y = mix(swellLift(base, uTime, 900.0) - 0.4, max(aC.x, aC.z) * 1.3 + 8.0, position.y);
  // Stood off the foot past the face's ribs, set back with the rock as it climbs.
  float lean = mix(aB.z, aC.w, clamp(u, 0.0, 1.0));
  float off = max(uOff - lean * 0.45 * max(y, 0.0), -60.0);
  vec3 wp = vec3(base.x + nrm.x * off, y, base.y + nrm.y * off);
  vPos = wp;
  vU = u;
  vN = aB.w;
  vNrm = nrm;
  // The height it climbs, from one end's to the other's (shared with the neighbours there).
  vH = mix(aC.x, aC.z, clamp(u, 0.0, 1.0));
  vC = aC;
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

// The wave climbing the rock: up fast and slowing, its top edge torn into lobes and tatters
// of froth; then it stalls, falls back and parts into streaks pouring down the face.
const sheetFrag = /* glsl */ `
#include <fog_pars_fragment>
${MIST_PARS}
${SWELL_PARS}
${NOISE}
uniform float uTime;
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec3 uSea;
varying vec3 vPos;
varying float vU;
varying float vN;
varying float vH;
varying vec2 vNrm;
varying vec4 vC;
void main() {
  float H = vH;
  if (H < 0.5) discard;
  float age = (swellCount(vPos.xz, uTime) - vN) * 6.2831853 / uSwellW;
  if (age < 0.0 || age > vC.y) discard;
  float tau = 0.22 + H / 110.0;
  float up = 1.0 - exp(-age / tau);
  float fall = max(age - tau * 2.2, 0.0);
  float top = H * up - 3.4 * fall * fall;
  vec3 p = vPos;
  // Billows: the froth's lumps, rolling up with the water and churning.
  vec3 b = vec3(p.x, p.y - H * up * 0.6, p.z);
  float big = crNoise3(b * 0.06 + fract(vN * 0.618) * 70.0);
  float lump = crNoise3(b * 0.17 + vec3(0.0, -age * 0.8, 0.0)) * 0.5 + crNoise3(b * 0.45 + age * 0.5) * 0.3
    + crNoise3(b * 1.2 - age * 0.7) * 0.2;
  // The top edge in rounded lobes, ragged at a finer scale, growing with the climb.
  float edge = top + (big - 0.5) * H * 0.5 * up + (lump - 0.5) * (2.5 + H * 0.12);
  if (p.y > edge) discard;
  float fringe = smoothstep(edge, edge - 1.5 - H * 0.06, p.y);
  // Climbing it is a mass of froth; falling, it parts into streaks drawn down the face.
  float drain = smoothstep(tau * 1.8, tau * 2.2 + 1.2, age);
  vec3 sp = vec3(p.x * 0.16, p.y * 0.03 + age * 1.3, p.z * 0.16);
  float streak = crNoise3(sp) * 0.5 + crNoise3(sp * 2.1 + 3.7) * 0.3 + crNoise3(p * 0.7) * 0.2;
  streak = smoothstep(0.35, 0.7, streak);
  float froth = 0.8 + 0.2 * smoothstep(0.3, 0.8, lump);
  float body = mix(froth, 0.85 * streak * (0.6 + 0.4 * lump), drain);
  // Low down it is solid water; higher, more air.
  body *= mix(1.0, 0.7, smoothstep(0.0, H, p.y));
  float fade = 1.0 - smoothstep(vC.y * 0.6, vC.y, age);
  float a = clamp(body * fringe * fade * min(1.0, 0.55 + H / 40.0), 0.0, 0.95);
  // Seen along the wall the eye looks through more of the water: thicker, as a volume is.
  vec3 v = normalize(cameraPosition - p);
  float facing = max(abs(dot(v.xz, vNrm)), 0.2);
  a = 1.0 - pow(1.0 - min(a, 0.95), 1.0 / facing);
  if (a < 0.01) discard;
  // Lit on the lumps' tops, shaded in their folds.
  float lit = clamp(0.5 + 0.35 * lump + 0.2 * smoothstep(0.0, H, p.y) + 0.15 * (1.0 - fringe), 0.0, 1.0);
  vec3 col = mix(uShade, uLit, lit);
  // Green water showing through low down as it climbs.
  col = mix(col, uSea, (1.0 - smoothstep(0.0, H * 0.3, p.y)) * (1.0 - drain) * 0.3);
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
  #include <fog_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistColor, mistAmount(vPos));
}`;

function instanced(
  base: THREE.BufferGeometry,
  attrs: Record<string, Float32Array>,
): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', base.getAttribute('position'));
  g.setAttribute('uv', base.getAttribute('uv'));
  g.setIndex(base.getIndex());
  for (const [name, arr] of Object.entries(attrs))
    g.setAttribute(
      name,
      new THREE.InstancedBufferAttribute(arr, 4).setUsage(THREE.DynamicDrawUsage),
    );
  return g;
}

/** A ring of instances written a few at a time; ranges are uploaded once drawn. */
class Ring {
  head = 0;
  lo = Infinity;
  hi = -1;
  constructor(
    readonly cap: number,
    readonly mesh: THREE.Mesh,
    readonly names: readonly string[],
  ) {}

  take(): number {
    const k = this.head;
    this.head = (k + 1) % this.cap;
    this.lo = Math.min(this.lo, k);
    this.hi = Math.max(this.hi, k);
    return k;
  }

  flush(): void {
    if (this.hi < this.lo) return;
    const g = this.mesh.geometry;
    for (const name of this.names) {
      // Ranges add up until the next upload (which clears them): a frame not drawn loses none.
      const a = g.getAttribute(name) as THREE.InstancedBufferAttribute;
      a.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4);
      a.needsUpdate = true;
    }
    this.lo = Infinity;
    this.hi = -1;
  }
}

/**
 * The swell meeting the cliffs: when a crest reaches a wall (or a stack) that faces it, the
 * water climbs the face as a sheet of white along the stretch it hits (a set's big wave
 * highest, tens of metres up the tallest walls), its top torn into froth; it stalls, falls
 * back and pours down the rock in streaks. Neighbouring stretches share the height and the
 * normal at their common end, and the wave's age is read from the swell per pixel, so a crash
 * is one sheet racing along the wall with the crest. A floating veil of spray off the top read
 * as cotton, so the torn fringe carries it. The CPU only watches the shore for crests.
 */
export class Crashes {
  readonly group = new THREE.Group();
  private readonly sA = new Float32Array(SHEETS * 4);
  private readonly sB = new Float32Array(SHEETS * 4);
  private readonly sC = new Float32Array(SHEETS * 4);
  private readonly seg = new Float32Array(SEGS * SEG);
  private readonly last = new Float64Array(SEGS);
  private segs = 0;
  private spawned = 0;
  private readonly sheets: Ring;
  private readonly sheetU: Record<string, THREE.IUniform>;

  /** `shore`: the coast's seaward normal, cliff height and face's lean at a point on the shore. */
  constructor(private readonly shore: (x: number, z: number, out: Shore) => void) {
    for (let i = 0; i < SHEETS; i++) this.sB[i * 4 + 3] = 1e9;
    const strip = new THREE.PlaneGeometry(1, 1, 1, 4).translate(0.5, 0.5, 0);
    const sg = instanced(strip, { aA: this.sA, aB: this.sB, aC: this.sC });
    sg.instanceCount = SHEETS;
    const fog = THREE.UniformsLib.fog;
    this.sheetU = THREE.UniformsUtils.merge([
      fog,
      {
        uTime: { value: 0 },
        uLit: { value: new THREE.Color() },
        uShade: { value: new THREE.Color() },
        uSea: { value: new THREE.Color() },
      },
    ]);
    Object.assign(this.sheetU, swellUniforms);
    this.sheetU.uOff = { value: Config.coast.crashOff };
    Object.assign(this.sheetU, mistUniforms);
    const sheet = new THREE.Mesh(
      sg,
      new THREE.ShaderMaterial({
        uniforms: this.sheetU,
        vertexShader: sheetVert,
        fragmentShader: sheetFrag,
        transparent: true,
        fog: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    sheet.name = 'crash-sheets';
    sheet.renderOrder = 3;
    sheet.frustumCulled = false;
    this.sheets = new Ring(SHEETS, sheet, ['aA', 'aB', 'aC']);
    this.group.add(sheet);
  }

  /** Watch the shore of the chunks within reach of (px, pz): the walls a crest can hit. */
  rebuild(items: readonly CoastChunk[], px: number, pz: number, time: number): void {
    const reach = Config.coast.crashRange + Config.world.chunkSize;
    const S = this.seg;
    let n = 0;
    for (const c of items) {
      const dx = c.ox + Config.world.chunkSize / 2 - px;
      const dz = c.oz + Config.world.chunkSize / 2 - pz;
      if (dx * dx + dz * dz > reach * reach) continue;
      const F = c.surf;
      for (let k = 0; k < F.length && n < SEGS; k += SURF_STRIDE) {
        if (F[k + 6] < 10) continue;
        const o = n * SEG;
        for (let j = 0; j < SEG; j++) S[o + j] = F[k + j];
        // The wave now breaking fires at once: its age comes from the swell, so a refill shows
        // it at the right moment of its climb rather than leaving a gap in it.
        this.last[n] =
          Math.floor(swellCount((S[o] + S[o + 2]) / 2, (S[o + 1] + S[o + 3]) / 2, time) + LEAD) - 1;
        n++;
      }
    }
    this.segs = n;
  }

  frame(time: number, camX: number, camZ: number): void {
    const K = Config.coast;
    const S = this.seg;
    const range = Math.min(K.crashRange, Config.render.drawDistance * 0.8);
    const share = Math.max(0.35, Config.render.coverDensity) * K.crash;
    for (let i = 0; i < this.segs; i++) {
      const o = i * SEG;
      const mx = (S[o] + S[o + 2]) / 2;
      const mz = (S[o + 1] + S[o + 3]) / 2;
      // A little before the crest reaches the middle: the stretch between its end and its middle
      // is ready as the crest races along the wall into it (it shows only once the crest is there).
      const n = Math.floor(swellCount(mx, mz, time) + LEAD);
      if (n <= this.last[i]) continue;
      this.last[i] = n;
      const dx = mx - camX;
      const dz = mz - camZ;
      if (dx * dx + dz * dz > range * range || share <= 0) continue;
      this.crash(i, n);
    }
    this.sheets.flush();
    this.sheetU.uTime.value = time;
    this.sheetU.uOff.value = K.crashOff;
  }

  /** Segment i's crash by wave n: a sheet of white water up the face. */
  private crash(i: number, n: number): void {
    const S = this.seg;
    const o = i * SEG;
    // How high it climbs at each end, from smooth fields (the coast's own normal and cliff,
    // the wave's size there, a wander along the wall): a neighbour finds the same height at
    // the end they share, so the sheets join, and a crash tapers where the wall turns away.
    const A = this.at;
    const H0 = this.climb(S[o], S[o + 1], o, n);
    const a0 = Math.atan2(A.nx, A.nz);
    const l0 = A.lean;
    const H1 = this.climb(S[o + 2], S[o + 3], o, n);
    const a1 = Math.atan2(A.nx, A.nz);
    const l1 = A.lean;
    const H = Math.max(H0, H1);
    // Neither end climbs: no sheet (a neighbour that does tapers to nothing at their end).
    if (H < 0.5) return;
    const k = this.sheets.take();
    this.spawned++;
    const q = k * 4;
    this.sA[q] = S[o];
    this.sA[q + 1] = S[o + 1];
    this.sA[q + 2] = S[o + 2];
    this.sA[q + 3] = S[o + 3];
    this.sB[q] = a0;
    this.sB[q + 1] = a1;
    this.sB[q + 2] = l0;
    this.sB[q + 3] = n;
    const tau = 0.22 + H / 110;
    this.sC[q] = H0;
    this.sC[q + 1] = tau * 2.2 + Math.sqrt(H / 3.4) + 0.6;
    this.sC[q + 2] = H1;
    this.sC[q + 3] = l1;
  }

  private readonly at: Shore = { nx: 0, nz: 0, cliff: 0, lean: 0 };

  /**
   * How high wave n climbs the wall at x,z, from the coast there (or segment o's own traced
   * normal and cliff where they disagree), leaving the coast in `at`.
   */
  private climb(x: number, z: number, o: number, n: number): number {
    const K = Config.coast;
    const S = this.seg;
    const dir = swellUniforms.uSwellDir.value;
    const A = this.at;
    this.shore(x, z, A);
    // The coast's field disagrees with the shoreline traced here (a sharp point): trust the trace.
    if (A.nx * S[o + 4] + A.nz * S[o + 5] < 0.3) {
      A.nx = S[o + 4];
      A.nz = S[o + 5];
      A.cliff = S[o + 6];
      A.lean = Math.min(S[o + 7], 1.2);
    }
    const facing = -(A.nx * dir.x + A.nz * dir.y);
    const s = swellSet(n, x, z) * smoothstep(0.05, 0.6, facing) * smoothstep(12, 60, A.cliff);
    const wander = 0.75 + 0.25 * (1 + Math.sin(x * 0.021 + z * 0.017 + n * 1.7));
    return (
      Math.min(A.cliff * 0.6, K.crashHeight) * (0.3 + 0.7 * s) * wander * smoothstep(0.12, 0.4, s)
    );
  }

  /** The water's colours in this light: the foam's (from the surf) and the sea's. */
  light(lit: THREE.Color, shade: THREE.Color, sea: THREE.Color, night: number): void {
    // At night a sheet this big glowed: only the moon's glimmer on it.
    const dim = 1 - 0.4 * night;
    this.sheetU.uLit.value.copy(lit).multiplyScalar(dim);
    this.sheetU.uShade.value.copy(shade).multiplyScalar(dim);
    this.sheetU.uSea.value.copy(sea);
  }

  /** Crashes thrown so far (tests and the debug read-out). */
  get count(): number {
    return this.spawned;
  }

  dispose(): void {
    for (const m of this.group.children as THREE.Mesh[]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
