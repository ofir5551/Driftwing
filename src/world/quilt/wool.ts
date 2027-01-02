import * as THREE from 'three';
import { bakeNoiseTile, TILE } from '../orbit/noiseTile';
import {
  AIR,
  BLOSSOM,
  CLOTH,
  FULL,
  LEAVES,
  LIGHT,
  PRINT,
  ROOFS,
  THREAD,
  WALLS,
  YARN,
} from './palette';
import { KIND, KINDS, TILT } from './QuiltLayout';

/**
 * How wool, cloth and the turning year look, shared by everything in the Patchwork Year: one
 * set of uniforms (where the eye is, which way the bird flies) and the GLSL that reads them.
 * Every patch, tree, roof and cloud asks the same question, "what time of year is it where I
 * am?", and no one of them keeps any state.
 */
export const GOLDS = 6;

const EMPTY = new THREE.DataTexture(new Uint8Array(4), 1, 1);
const colors = (list: readonly string[]): THREE.Color[] => list.map((c) => new THREE.Color(c));
const rgb = (list: readonly (readonly [number, number, number])[]): THREE.Color[] =>
  list.map((c) => new THREE.Color(c[0], c[1], c[2]));

export const yearUniforms = {
  /** The time of year straight ahead (0..1, see `yearOf`). */
  uYear: { value: 0 },
  uYearEye: { value: new THREE.Vector2() },
  /** sin and cos of the way the eye looks. */
  uYearLook: { value: new THREE.Vector2(0, 1) },
  uYearSpread: { value: 1.5 },
  uYearNear: { value: new THREE.Vector2(30, 260) },
  uWoolTime: { value: 0 },
  /** Fibres and blotches: a tiling noise. */
  tWool: { value: EMPTY as THREE.DataTexture },
  /** m from the eye at which scenery begins to shrink away, and is gone. */
  uWoolRise: { value: new THREE.Vector2(600, 800) },
  /** The latest finished tree's ripple: x, z, radius, strength. */
  uRipple: { value: new THREE.Vector4(0, 0, -1e4, 0) },
  /** Finished trees: x, z, how far the gold thread has run out (m), brightness. */
  uGold: { value: Array.from({ length: GOLDS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uAir: { value: rgb(AIR) },
  uLight: { value: rgb(LIGHT) },
  uFuzz: { value: 0.5 },
  uPuff: { value: 0.85 },
  uStitch: { value: 0.8 },
  uThread: { value: new THREE.Color(THREAD) },
  /** 0..1: how dark it is. */
  uDark: { value: 0 },
};

/** Vertex and fragment: the time of year at a place, and blending the four seasons by it. */
export const YEAR_PARS = /* glsl */ `
uniform float uYear;
uniform vec2 uYearEye;
uniform vec2 uYearLook;
uniform float uYearSpread;
uniform vec2 uYearNear;
// Signed turns from straight ahead to a direction (+ to the left).
float aside(vec2 d) {
  return atan(d.x * uYearLook.y - d.y * uYearLook.x, dot(d, uYearLook)) / 6.2831853;
}
// Not wrapped, so it can be carried across a triangle.
float seasonAt(vec2 xz) {
  vec2 d = xz - uYearEye;
  return uYear - aside(d + vec2(1e-4)) * uYearSpread * smoothstep(uYearNear.x, uYearNear.y, length(d));
}
// The season begun, the next, and how far between them.
void between(float s, out int a, out int b, out float f) {
  float t = fract(s) * 4.0;
  a = int(t) % 4;
  b = (a + 1) % 4;
  f = smoothstep(0.3, 0.7, fract(t));
}
float winterAt(float s) {
  float d = abs(fract(s - 0.75 + 0.5) - 0.5);
  return 1.0 - smoothstep(0.1, 0.16, d);
}
// 1 at the height of the season at \`at\`, 0 by the next.
float seasonNear(float s, float at, float half_) {
  float d = abs(fract(s - at + 0.5) - 0.5);
  return 1.0 - smoothstep(half_ * 0.72, half_, d);
}
uint mix2(uint x, uint z, uint seed) {
  uint h = (x * 0x27d4eb2du) ^ (z * 0x165667b1u) ^ (seed * 0x9e3779b1u);
  h = (h ^ (h >> 15)) * 0x85ebca6bu;
  h = (h ^ (h >> 13)) * 0xc2b2ae35u;
  return h ^ (h >> 16);
}
// The plan's own hash2, bit for bit.
float cellHash(float x, float z, uint seed) {
  return float(mix2(uint(int(x)), uint(int(z)), seed)) / 4294967296.0;
}`;

/** Fragment: haze and light take the season's tint, wherever it is drawn. */
export const AIR_PARS = /* glsl */ `
uniform vec3 uAir[4];
uniform vec3 uLight[4];
uniform float uDark;
vec3 airOf(float s) {
  int a; int b; float f;
  between(s, a, b, f);
  return mix(mix(uAir[a], uAir[b], f), vec3(1.0), uDark * 0.5);
}
vec3 lightOf(float s) {
  int a; int b; float f;
  between(s, a, b, f);
  return mix(mix(uLight[a], uLight[b], f), vec3(1.0), uDark * 0.5);
}`;

const FOG = /* glsl */ `#ifdef USE_FOG
{
  float ff = smoothstep(fogNear, fogFar, vFogDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * airOf(vSeason), ff);
}
#endif`;

/** Flags of a part (the w of \`aPart\`): what its colour and size follow. */
export const PART = {
  /** Its own colour; snow lies on what faces up. */
  plain: 0,
  /** A ball of a tree's wool: its species' colours, shrinking to snow on the boughs in winter. */
  leaf: 1,
  /** An apple: there in summer and autumn. */
  fruit: 2,
  wall: 3,
  roof: 4,
  /** A flower's head, in the season's colours; the flower is not there in winter. */
  blossom: 5,
  /** Corn: short and green, tall and gold, stubble, gone. */
  corn: 6,
  /** Its own colour, and snow never lies on it (wool on a sheep, a snowman). */
  clean: 7,
} as const;

export interface WoolOptions {
  /** Which of the three trees' wools its leaves are (`LEAVES`). */
  tree?: number;
  /** Only there round one time of year: its height, and how far either side. */
  when?: readonly [number, number];
  /** Turns about its own z axis, rad/s. */
  spin?: number;
  /** Rocks on the water. */
  float?: boolean;
  /** Ragged edges (balls of wool). */
  fuzzy?: boolean;
  /** Breathes: m its sides rise. */
  breathe?: number;
  /** Extra vertex code after the shape is made (reads and writes \`transformed\`). */
  vertex?: { pars: string; body: string };
  /** Extra code after the colour is mixed (writes \`col\`). */
  color?: { pars: string; body: string };
}

const WOOL_UNIFORMS = {
  uLeaf: { value: colors(LEAVES.flat(2)) },
  uFull: { value: [...FULL] },
  uBlossom: { value: colors(BLOSSOM.flat()) },
  uWall: { value: colors(WALLS) },
  uRoof: { value: colors(ROOFS) },
};

function vertexPatch(shader: { vertexShader: string }, o: WoolOptions, depth: boolean): void {
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      /* glsl */ `#include <common>
attribute vec4 aPart;
varying float vSeason;
varying vec3 vRoot;
varying vec3 vLocal;
varying float vPart;
varying float vUpward;
varying vec3 vWool;
varying float vBall;
uniform float uWoolTime;
uniform vec2 uWoolRise;
uniform vec4 uRipple;
uniform float uFull[4];
${YEAR_PARS}
${o.vertex?.pars ?? ''}`,
    )
    .replace(
      '#include <begin_vertex>',
      /* glsl */ `#include <begin_vertex>
vPart = aPart.w;
vec3 rootAt = vec3(0.0);
#ifdef USE_INSTANCING
  rootAt = instanceMatrix[3].xyz;
#endif
rootAt = (modelMatrix * vec4(rootAt, 1.0)).xyz;
uint seedOf = mix2(uint(int(floor(rootAt.x * 4.0))), uint(int(floor(rootAt.z * 4.0))), 3u);
vRoot = vec3(float(seedOf & 1023u), float((seedOf >> 10) & 1023u), float((seedOf >> 20) & 1023u)) / 1023.0;
// Each thing turns with the year a little before or after its neighbours.
vSeason = seasonAt(rootAt.xz) + (vRoot.x - 0.5) * 0.07;
vLocal = transformed - aPart.xyz;
{
  int sa; int sb; float sf;
  between(vSeason, sa, sb, sf);
  float part = aPart.w;
  vBall = fract(sin(dot(aPart.xyz + rootAt.xzx * 0.37, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  if (part > 0.5 && part < 1.5) {
    float full = mix(uFull[sa], uFull[sb], sf);
    transformed = aPart.xyz + vLocal * full;
    // Snow sits on top of its bough.
    transformed.y += (1.0 - full) * 0.35 * length(vLocal);
  } else if (part > 1.5 && part < 2.5) {
    transformed = aPart.xyz + vLocal * seasonNear(vSeason, 0.42, 0.2);
  } else if (part > 4.5 && part < 5.5) {
    transformed *= 1.0 - winterAt(vSeason);
  } else if (part > 5.5 && part < 6.5) {
    float grown = seasonNear(vSeason, 0.25, 0.17) * 0.72 + 0.28;
    transformed.y *= grown * (1.0 - winterAt(vSeason));
    transformed.xz *= 1.0 - winterAt(vSeason);
  }
}
${o.when ? `transformed *= seasonNear(vSeason, ${o.when[0].toFixed(3)}, ${o.when[1].toFixed(3)});` : ''}
${
  o.spin
    ? `{
  float turn = uWoolTime * ${o.spin.toFixed(3)} * (0.7 + 0.6 * vRoot.y) + vRoot.z * 6.28;
  float ca = cos(turn), sa = sin(turn);
  transformed.xy = mat2(ca, sa, -sa, ca) * transformed.xy;
}`
    : ''
}
${
  o.float
    ? `{
  float rock = sin(uWoolTime * 0.9 + vRoot.x * 6.28) * 0.08;
  transformed.y += transformed.x * rock + 0.1 * sin(uWoolTime * 1.3 + vRoot.y * 20.0);
}`
    : ''
}
${o.breathe ? `transformed *= 1.0 + ${o.breathe.toFixed(4)} * sin(uWoolTime * 1.1) * smoothstep(0.0, 6.0, transformed.y);` : ''}
${o.vertex?.body ?? ''}
#ifdef USE_INSTANCING
{
  // The ripple of a finished tree bounces whatever it runs under.
  float rp = (distance(rootAt.xz, uRipple.xy) - uRipple.z) / 16.0;
  float hop = uRipple.w * exp(-rp * rp);
  transformed.y *= 1.0 + 0.5 * hop;
  transformed.xz *= 1.0 - 0.12 * hop;
  ${
    // (In the shadow pass the "camera" is the sun's: nothing shrinks there.)
    depth
      ? ''
      : 'transformed *= 1.0 - smoothstep(uWoolRise.x, uWoolRise.y, distance(rootAt.xz, uYearEye));'
  }
}
#endif`,
    )
    .replace(
      '#include <project_vertex>',
      /* glsl */ `#include <project_vertex>
${
  depth
    ? ''
    : `{
  vec3 wn = objectNormal;
  #ifdef USE_INSTANCING
    wn = mat3(instanceMatrix) * wn;
  #endif
  vUpward = normalize(mat3(modelMatrix) * wn).y;
}`
}
#ifdef USE_INSTANCING
  vWool = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vWool = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`,
    );
}

const key = (o: WoolOptions): string =>
  `wool|${o.tree ?? 0}|${o.when?.join() ?? ''}|${o.spin ?? 0}|${o.float ? 'f' : ''}${o.fuzzy ? 'z' : ''}|${o.breathe ?? 0}|${o.vertex?.body ?? ''}|${o.color?.body ?? ''}`;

const VARYINGS = /* glsl */ `
varying float vSeason;
varying vec3 vRoot;
varying vec3 vLocal;
varying float vPart;
varying float vUpward;
varying vec3 vWool;
varying float vBall;`;

/** Makes a lit material of wool: season's colours, snow, a soft sheen and ragged edges. */
export function withWool<T extends THREE.Material>(m: T, o: WoolOptions = {}): T {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, yearUniforms, WOOL_UNIFORMS);
    vertexPatch(shader, o, false);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
${VARYINGS}
${YEAR_PARS}
${AIR_PARS}
uniform sampler2D tWool;
uniform float uFuzz;
uniform vec3 uLeaf[36];
uniform vec3 uBlossom[12];
uniform vec3 uWall[4];
uniform vec3 uRoof[4];
${o.color?.pars ?? ''}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `{
  vec3 col = vColor.rgb;
  int sa; int sb; float sf;
  between(vSeason, sa, sb, sf);
  float snow = winterAt(vSeason) * smoothstep(0.15, 0.6, vUpward);
  int pick = int(vRoot.y * 2.999);
  if (vPart > 0.5 && vPart < 1.5) {
    // (A few balls on every tree are of its neighbour's wool.)
    int two = (pick + (vColor.b > 0.5 ? 1 : 0)) % 3;
    int base = ${(o.tree ?? 0) * 12} + two;
    // Ball by ball, never the whole crown at once (and never the mud between two colours).
    float turn = fract(vSeason) * 4.0;
    float own = smoothstep(-0.05, 0.05, fract(turn) - 0.22 - 0.56 * vBall);
    col = mix(uLeaf[base + sa * 3], uLeaf[base + sb * 3], own) * vColor.r;
    snow = 0.0;
  } else if (vPart > 2.5 && vPart < 3.5) {
    col = uWall[int(vRoot.y * 3.999)] * vColor.r;
  } else if (vPart > 3.5 && vPart < 4.5) {
    col = uRoof[int(vRoot.z * 3.999)] * vColor.r;
  } else if (vPart > 4.5 && vPart < 5.5) {
    col = vColor.r < 0.01 ? vec3(0.16, 0.34, 0.1)
      : mix(uBlossom[sa * 3 + pick], uBlossom[sb * 3 + pick], sf) * vColor.r;
    snow = 0.0;
  } else if (vPart > 5.5 && vPart < 6.5) {
    col = mix(vec3(0.3, 0.52, 0.13), vec3(0.86, 0.56, 0.1), smoothstep(0.08, 0.2, fract(vSeason + 0.2) - 0.2)) * vColor.r;
    snow = 0.0;
  } else if (vPart > 6.5) snow = 0.0;
  ${o.color?.body ?? ''}
  // Strands: the noise drawn out along a ball's own surface.
  vec3 q = vLocal * 0.31 + vRoot * 3.0;
  float strand = texture2D(tWool, vec2(q.x + q.z * 0.7, q.y * 2.3)).b * 0.6
    + texture2D(tWool, vec2(q.z * 2.1 - q.y, q.x * 1.9 + q.y * 0.4)).r * 0.4 - 0.5;
  col = mix(col, vec3(0.9, 0.94, 1.0), snow);
  col *= 1.0 + strand * 0.42;
  diffuseColor.rgb = col * lightOf(vSeason);
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
{
  // Wool has no hard edge: it thins to single hairs at the rim, and the light catches in them.
  float ndv = abs(dot(normalize(vViewPosition), normal));
  float rim = 1.0 - ndv;
${
  o.fuzzy
    ? /* glsl */ `  float closer = 1.0 - smoothstep(60.0, 260.0, length(vViewPosition));
  if (closer > 0.0 && vPart < 1.5) {
    vec3 hq = vLocal * 0.9 + vRoot * 5.0;
    float hair = texture2D(tWool, vec2(hq.x + hq.z, hq.y * 1.7 - hq.z)).b;
    if (ndv < uFuzz * closer * hair * hair) discard;
  }`
    : ''
}
  diffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb * 1.5 + 0.06, vec3(1.0)), rim * rim * 0.55);
}`,
      )
      // Light soaks round a soft thing: no side of it is ever quite dark.
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
  reflectedLight.indirectDiffuse += diffuseColor.rgb * directionalLights[0].color * RECIPROCAL_PI
    * 0.2 * (1.0 - max(0.0, dot(normal, directionalLights[0].direction)));
#endif`,
      )
      .replace('#include <fog_fragment>', FOG);
  };
  m.customProgramCacheKey = () => key(o);
  return m;
}

/** The depth material a shape with this patch casts its shadow in, so that it matches. */
export function woolDepth(o: WoolOptions): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, yearUniforms, WOOL_UNIFORMS);
    vertexPatch(shader, o, true);
  };
  m.customProgramCacheKey = () => `depth|${key(o)}`;
  return m;
}

export function woolMaterial(o: WoolOptions = {}, twoSided = false): THREE.MeshLambertMaterial {
  return withWool(
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: twoSided ? THREE.DoubleSide : THREE.FrontSide,
    }),
    o,
  );
}

/** Fragment: which patch of the quilt a place lies on (`QuiltLayout.patch`, line for line). */
const patchPars = (patch: number): string => /* glsl */ `
struct Patch { float id; float kind; vec2 uv; vec2 gap; float edge; };
Patch patchOf(vec2 xz) {
  const float P = ${patch.toFixed(2)};
  const float W = P * 1.3;
  const vec2 R = vec2(${Math.cos(TILT).toFixed(7)}, ${Math.sin(TILT).toFixed(7)});
  float a = xz.x * R.x + xz.y * R.y;
  float b = xz.y * R.x - xz.x * R.y;
  float u0 = a + 15.0 * sin(b * 0.0105 + 1.7) + 6.0 * sin(b * 0.023);
  float v0 = b + 15.0 * sin(a * 0.0093 + 0.4) + 6.0 * sin(a * 0.021 + 2.0);
  float j = floor(v0 / P);
  float u1 = u0 + cellHash(j, 31.0, 5u) * W;
  float i = floor(u1 / W);
  vec2 uv = vec2(u1 - (i + 0.5) * W, v0 - (j + 0.5) * P);
  vec2 h = vec2(W, P) * 0.5;
  vec2 s = vec2(0.0);
  float cut = cellHash(i, j, 11u);
  if (cut < 0.34) {
    s.x = uv.x < 0.0 ? 0.0 : 1.0;
    h.x *= 0.5;
    uv.x += s.x > 0.5 ? -h.x : h.x;
  } else if (cut < 0.5) {
    s.y = uv.y < 0.0 ? 0.0 : 1.0;
    h.y *= 0.5;
    uv.y += s.y > 0.5 ? -h.y : h.y;
  }
  Patch p;
  p.id = cellHash(i * 2.0 + s.x, j * 2.0 + s.y, 17u);
  float k = cellHash(i * 2.0 + s.x, j * 2.0 + s.y, 23u);
  p.kind = k < 0.34 ? 0.0 : k < 0.58 ? 1.0 : k < 0.74 ? 2.0 : k < 0.86 ? 3.0 : 4.0;
  p.uv = uv;
  p.gap = h - abs(uv);
  p.edge = min(p.gap.x, p.gap.y);
  return p;
}
// A running stitch: dashes along a line, \`off\` m from it, \`along\` m down it.
float stitches(float off, float along, float px) {
  float w = smoothstep(0.2 + px, 0.1, abs(off)) * min(1.0, 0.24 / max(px, 0.01));
  float d = abs(fract(along / 2.6) - 0.5);
  float dash = mix(smoothstep(0.36 + px * 0.2, 0.3 - px * 0.1, d), 0.66, smoothstep(0.5, 1.4, px));
  return w * dash * (1.0 - smoothstep(1.1, 2.4, px));
}`;

/** The land: one quilt, every patch in its season's cloth, seamed, quilted and stitched. */
export function quiltMaterial(patch: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, yearUniforms, {
      uCloth: { value: colors(CLOTH.flat(2)) },
      uPrint: { value: colors(PRINT) },
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWool;\nvarying vec3 vUp;\nvarying float vSeason;\n' +
          YEAR_PARS,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vWool = (modelMatrix * vec4(transformed, 1.0)).xyz;
vUp = objectNormal;
vSeason = seasonAt(vWool.xz);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
varying vec3 vWool;
varying vec3 vUp;
varying float vSeason;
${YEAR_PARS}
${AIR_PARS}
${patchPars(patch)}
uniform sampler2D tWool;
uniform vec3 uCloth[${4 * KINDS * 2}];
uniform vec3 uPrint[4];
uniform vec3 uThread;
uniform float uPuff;
uniform float uStitch;
uniform vec4 uGold[${GOLDS}];
uniform vec4 uRipple;
vec2 gPuff = vec2(0.0);
float gSnow = 0.0;`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `{
  // Worked out here from the eye: across a big triangle close by, a bearing bends.
  float s0 = seasonAt(vWool.xz);
  Patch p = patchOf(vWool.xz);
  float px = length(fwidth(vWool.xz)) * 0.7;
  // Patch by patch, each in its own moment, the year soaks through the weave.
  float weave = texture2D(tWool, vWool.xz * 0.021).r;
  float fine = texture2D(tWool, vWool.xz * 0.19).b;
  float s = s0 + (p.id - 0.5) * 0.1 + (weave - 0.5) * 0.09;
  int a; int b; float f;
  between(s, a, b, f);
  int k = int(p.kind) * 2 + (fract(p.id * 7.0) < 0.5 ? 0 : 1);
  vec3 cloth = mix(uCloth[a * ${KINDS * 2} + k], uCloth[b * ${KINDS * 2} + k], f);
  vec3 print = mix(uPrint[a], uPrint[b], f);
  gSnow = winterAt(s);
  // What is woven into it or printed on it, lost in the distance before it can shimmer.
  float see = 1.0 - smoothstep(0.5, 1.7, px);
  vec2 g = p.uv;
  float mark = 0.0;
  if (p.kind < 0.5) {
    // Meadow: little sprigs.
    vec2 c = vec2(g.x / 7.0, g.y / 7.0);
    c.x += 0.5 * mod(floor(c.y), 2.0);
    vec2 o = (fract(c) - 0.5) * 7.0;
    mark = smoothstep(0.62, 0.34, abs(length(o) - 0.55)) * 0.5;
  } else if (p.kind < 1.5) {
    // Corn: corduroy.
    float w = sin(g.y * 2.1);
    cloth *= 1.0 + 0.13 * w * see;
    gPuff.y += cos(g.y * 2.1) * 0.34 * see;
  } else if (p.kind < 2.5) {
    // Flower beds: spots in rows.
    vec2 c = g / 4.6;
    c.x += 0.5 * mod(floor(c.y), 2.0);
    mark = smoothstep(1.25, 0.95, length((fract(c) - 0.5) * 4.6)) * 0.85;
  } else if (p.kind < 3.5) {
    // Orchards: gingham.
    vec2 c = step(0.5, fract(g / 9.0));
    mark = (c.x + c.y) * 0.24;
  } else if (fract(p.id * 13.0) < 0.5) {
    // Zigzags.
    float z = abs(fract(g.x / 9.0) - 0.5) * 9.0;
    mark = smoothstep(0.34, 0.5, abs(fract((g.y + z) / 6.5) - 0.5) * 2.0 - 0.1) * 0.8;
  } else {
    // Tartan.
    vec2 c = abs(fract(g / 13.0) - 0.5);
    mark = (smoothstep(0.16, 0.13, c.x) + smoothstep(0.16, 0.13, c.y)) * 0.34
      + (smoothstep(0.03, 0.02, abs(c.x - 0.3)) + smoothstep(0.03, 0.02, abs(c.y - 0.3))) * 0.3;
  }
  cloth = mix(cloth, print, mark * mix(0.3, 1.0, see) * mix(1.0, 0.6, gSnow));
  // Padding: the cloth sinks to every seam, and to the quilting between them.
  vec2 dir = sign(g);
  vec2 sink = exp(-p.gap / 3.4);
  gPuff += dir * sink * uPuff;
  vec2 dq = vec2(g.x + g.y, g.x - g.y) / 15.0;
  vec2 dz = abs(fract(dq) - 0.5);
  vec2 ds = (fract(dq) - 0.5) * 2.0;
  float inner = smoothstep(3.0, 7.0, p.edge);
  vec2 pinch = sign(ds) * exp(-(0.5 - dz) * 15.0 / 1.9) * inner * 0.42 * uPuff;
  gPuff += vec2(pinch.x + pinch.y, pinch.x - pinch.y) * 0.72;
  float near_ = 1.0 - smoothstep(1.0, 3.0, px);
  cloth *= 1.0 - 0.34 * exp(-p.edge / 0.9) * mix(0.55, 1.0, near_);
  cloth *= 1.0 - 0.1 * (exp(-(0.5 - dz.x) * 15.0) + exp(-(0.5 - dz.y) * 15.0)) * inner * near_;
  // Woolly: fibres close by, soft blotches from afar.
  cloth *= 0.9 + 0.2 * weave + (fine - 0.5) * 0.3 * (1.0 - smoothstep(0.15, 0.7, px));
  // Snow lies thickest in the folds of the pattern and blows off the tops.
  cloth = mix(cloth, vec3(0.9, 0.94, 1.0), gSnow * 0.5 * smoothstep(0.35, 0.7, weave));
  // Down by the water the quilt is bound in cream ribbon.
  float hem = smoothstep(2.5 + px, 2.2, vWool.y) * (1.0 - smoothstep(0.5, 0.0, vWool.y) * 0.3);
  vec3 ribbon = mix(vec3(0.93, 0.8, 0.6), vec3(0.95, 0.97, 1.0), gSnow);
  cloth = mix(cloth, ribbon, hem);
  // The stitches, either side of every seam.
  float st = stitches(p.gap.x - 1.7, g.y + p.id * 9.0, px) + stitches(p.gap.y - 1.7, g.x + p.id * 5.0, px);
  st = clamp(st, 0.0, 1.0) * step(1.2, p.edge) * (1.0 - hem);
  vec3 thread = mix(uThread, vec3(0.42, 0.56, 0.78), gSnow);
  // (Gold round a finished tree: below.)
  // Round a finished tree they have turned to gold.
  float gold = 0.0;
  for (int i = 0; i < ${GOLDS}; i++) {
    float d = distance(vWool.xz, uGold[i].xy);
    gold += uGold[i].w * smoothstep(uGold[i].z, uGold[i].z * 0.72, d) * step(0.5, uGold[i].z)
      * (1.0 + 1.6 * exp(-abs(d - uGold[i].z * 0.9) / 10.0));
  }
  float rp = (distance(vWool.xz, uRipple.xy) - uRipple.z) / 9.0;
  float run = uRipple.w * exp(-rp * rp);
  thread = mix(thread, vec3(1.0, 0.5, 0.06), min(gold, 1.0));
  cloth = mix(cloth, thread, st * mix(uStitch, 1.0, min(gold, 1.0)));
  totalEmissiveRadiance += vec3(1.0, 0.66, 0.2) * (st * gold * (0.55 + 0.9 * uDark) + run * (0.2 + st * 1.4));
  // After dark the patterns keep a breath of their colour.
  totalEmissiveRadiance += cloth * uDark * 0.035;
  diffuseColor.rgb = cloth * lightOf(s0);
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
{
  const vec2 R = vec2(${Math.cos(TILT).toFixed(7)}, ${Math.sin(TILT).toFixed(7)});
  vec2 w = vec2(gPuff.x * R.x - gPuff.y * R.y, gPuff.x * R.y + gPuff.y * R.x);
  vec3 up = normalize(vUp) + vec3(w.x, 0.0, w.y) * (1.0 - 0.35 * gSnow);
  normal = normalize((viewMatrix * vec4(up, 0.0)).xyz);
}`,
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
  reflectedLight.indirectDiffuse += diffuseColor.rgb * directionalLights[0].color * RECIPROCAL_PI
    * 0.12 * (1.0 - max(0.0, dot(normal, directionalLights[0].direction)));
#endif`,
      )
      .replace('#include <fog_fragment>', FOG);
  };
  m.customProgramCacheKey = () => `quilt|${patch}`;
  return m;
}

/** Rivers and lakes: embroidered satin, running stitches for waves; in winter, ice. */
export function satinMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: '#fff' });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, yearUniforms, {
      uSatin: { value: colors(['#5fc3cf', '#2f8fd0', '#2f6f86', '#c9e0f2']) },
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWool;\nvarying float vSeason;\n' + YEAR_PARS,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vWool = (modelMatrix * vec4(transformed, 1.0)).xyz;
vSeason = seasonAt(vWool.xz);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
varying vec3 vWool;
varying float vSeason;
${YEAR_PARS}
${AIR_PARS}
uniform sampler2D tWool;
uniform vec3 uSatin[4];
uniform vec3 uThread;
uniform float uWoolTime;
vec2 gWave = vec2(0.0);`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `{
  float s = seasonAt(vWool.xz);
  vec2 w = vWool.xz;
  float blot = texture2D(tWool, w * 0.006).r;
  int a; int b; float f;
  between(s + (blot - 0.5) * 0.06, a, b, f);
  vec3 col = mix(uSatin[a], uSatin[b], f);
  float ice = winterAt(s + (blot - 0.5) * 0.08);
  float px = length(fwidth(w)) * 0.7;
  float t = uWoolTime * (1.0 - ice);
  // Satin: long soft folds the light slides along.
  float fold = sin(w.x * 0.11 + sin(w.y * 0.05 + t * 0.2) * 2.0 + t * 0.35)
    + 0.6 * sin(w.y * 0.17 - w.x * 0.05 + t * 0.28);
  gWave = vec2(cos(w.x * 0.11 + t * 0.35), cos(w.y * 0.17 + t * 0.28)) * 0.12 * (1.0 - 0.8 * ice);
  col *= 1.0 + 0.1 * fold * (1.0 - ice * 0.7);
  // Waves in running stitch, rocking in their rows.
  float row = w.y + 1.1 * sin(w.x * 0.32 + t * 0.5);
  float r = row / 5.2;
  float n = floor(r);
  float off = (fract(r) - 0.5) * 5.2;
  float along = w.x / 7.0 + cellHash(n, 7.0, 3u) * 5.0 + t * 0.07 * (mod(n, 2.0) * 2.0 - 1.0);
  float dash = smoothstep(0.17, 0.12, abs(fract(along) - 0.5)) * step(cellHash(floor(along), n, 9u), 0.55);
  float wave = smoothstep(0.24 + px, 0.1, abs(off)) * dash * (1.0 - smoothstep(0.7, 2.2, px));
  col = mix(col, uThread, wave * 0.75 * (1.0 - ice));
  // Ice: pale blooms, and the long loops of skaters.
  float bloom = texture2D(tWool, w * 0.03).g;
  vec3 frost = mix(vec3(0.62, 0.79, 0.93), vec3(0.93, 0.97, 1.0), smoothstep(0.35, 0.7, bloom));
  vec2 c = w / 46.0;
  vec2 id = floor(c);
  vec2 o = (fract(c) - 0.5) * 46.0 + (vec2(cellHash(id.x, id.y, 5u), cellHash(id.x, id.y, 6u)) - 0.5) * 12.0;
  float ang = atan(o.y, o.x);
  float track = abs(length(o) - 11.0 - 3.5 * sin(ang * 2.0 + id.x) - 1.5 * sin(ang * 3.0));
  float line = (smoothstep(0.16 + px, 0.05, track) + smoothstep(0.16 + px, 0.05, abs(track - 0.9)))
    * (1.0 - smoothstep(0.5, 1.5, px));
  frost = mix(frost, vec3(1.0), line * 0.8);
  col = mix(col, frost, ice);
  diffuseColor.rgb = col * lightOf(s);
  // The low sky lies on it, more the flatter one looks.
  vec3 v = normalize(cameraPosition - vWool);
  float fres = pow(1.0 - max(v.y, 0.0), 4.0);
  #ifdef USE_FOG
  totalEmissiveRadiance += fogColor * airOf(vSeason) * fres * 0.42;
  #endif
  diffuseColor.rgb *= 1.0 - fres * 0.5;
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
normal = normalize((viewMatrix * vec4(gWave.x, 1.0, gWave.y, 0.0)).xyz);`,
      )
      .replace('#include <fog_fragment>', FOG);
  };
  m.customProgramCacheKey = () => 'quilt-satin';
  return m;
}

/** The one texture all the wool is carded from. */
export function bakeWool(seed: number): THREE.DataTexture {
  const t = new THREE.DataTexture(bakeNoiseTile(seed + 2150), TILE, TILE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  yearUniforms.tWool.value = t;
  return t;
}

/** Nothing of this level is left in the shared uniforms. */
export function clearWool(): void {
  yearUniforms.tWool.value = EMPTY;
  yearUniforms.uRipple.value.set(0, 0, -1e4, 0);
  for (const g of yearUniforms.uGold.value) g.set(0, 0, 0, 0);
}

export const YARNS = colors(YARN);
export { KIND };
