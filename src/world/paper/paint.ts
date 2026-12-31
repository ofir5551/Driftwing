import * as THREE from 'three';
import { bakeNoiseTile, TILE } from '../orbit/noiseTile';
import type { PaintMap } from './PaintMap';
import { PIGMENTS } from './pigments';

/**
 * How paper and paint look, shared by everything in the Unpainted Valley: one set of uniforms
 * (the painted window round the bird, the paper's colour in this light, the running fronts) and
 * the GLSL that reads them. The land, trees, houses, water and sky all ask the same map, so a
 * wave of colour crosses all of them as one.
 */
export const FRONTS = 2;

const EMPTY = new THREE.DataTexture(new Uint8Array(4), 1, 1);

export const paintUniforms = {
  tPaint: { value: EMPTY as THREE.DataTexture },
  /** m the painted window spans. */
  uPaintSpan: { value: 2048 },
  /** x, z of the window's centre. */
  uPaintAt: { value: new THREE.Vector2() },
  /** Fibre and blotches: a tiling noise. */
  tFibre: { value: EMPTY as THREE.DataTexture },
  uPaper: { value: new THREE.Color('#f7f1e6') },
  uTint: { value: 1 },
  /** How much painted things shine by themselves (after dark). */
  uShine: { value: 0 },
  /** The flowers' waves on the run: x, z, radius, brightness, and their pigments. */
  uFront: { value: Array.from({ length: FRONTS }, () => new THREE.Vector4(0, 0, -1e4, 0)) },
  uFrontColor: { value: Array.from({ length: FRONTS }, () => new THREE.Color()) },
  uPaintTime: { value: 0 },
  /** 1, down to 0 as the colours fade for a fresh sheet. */
  uPaintFade: { value: 1 },
  /** m from the eye at which trees and houses begin to shrink away, and are gone. */
  uPaperRise: { value: new THREE.Vector2(500, 700) },
};

const vec3s = (list: readonly (readonly number[])[]): string =>
  `vec3[](${list.map((c) => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`).join(', ')})`;
const PALETTES = /* glsl */ `
const vec3 PIGMENT[${PIGMENTS.length}] = ${vec3s(PIGMENTS.map((p) => p.rgb))};
const vec3 MEADOW[${PIGMENTS.length}] = ${vec3s(PIGMENTS.map((p) => p.palette[0]))};
const vec3 MEADOW2[${PIGMENTS.length}] = ${vec3s(PIGMENTS.map((p) => p.palette[1]))};
const vec3 WOOD[${PIGMENTS.length}] = ${vec3s(PIGMENTS.map((p) => p.palette[2]))};
const vec3 ACCENT[${PIGMENTS.length}] = ${vec3s(PIGMENTS.map((p) => p.palette[3]))};`;

/** Vertex and fragment: what lies on the map. */
const MAP_PARS = /* glsl */ `
uniform sampler2D tPaint;
uniform float uPaintSpan;
uniform vec2 uPaintAt;
uniform float uPaintFade;
// The pigment times its cover, and the cover, at a world x, z.
vec4 paintMap(vec2 xz) {
  vec2 d = abs(xz - uPaintAt) / uPaintSpan;
  // The window wraps: past its edge lies the other side's paint, so it fades out before.
  return texture2D(tPaint, xz / uPaintSpan) * uPaintFade * (1.0 - smoothstep(0.43, 0.485, max(d.x, d.y)));
}`;

/** Fragment: the watercolour's edge, and the palette a pigment stands for. */
export const PAINT_PARS = /* glsl */ `
${MAP_PARS}
uniform sampler2D tFibre;
uniform vec3 uPaper;
uniform float uTint;
uniform float uShine;
uniform vec4 uFront[${FRONTS}];
uniform vec3 uFrontColor[${FRONTS}];
uniform float uPaintTime;

// How wet the paper is: the map's soft cover broken into a ragged tide line by the paper's own
// blotches, with the pigment gathered along it as a drying wash leaves it.
float soak(float a, vec2 xz, out float tide) {
  float n = texture2D(tFibre, xz * 0.0105).r * 0.62 + texture2D(tFibre, xz * 0.043 + 0.37).b * 0.38;
  float v = a + (n - 0.5) * 3.4 * a * (1.0 - a);
  float p = smoothstep(0.36, 0.47, v);
  tide = p * (1.0 - smoothstep(0.47, 0.74, v));
  return p;
}
${PALETTES}
// The colour at v (0 meadow, 0.25 its other kind, 0.5 wood, 1 accent) of the palette a pigment stands for (gamma
// space). Where two pigments have run together, so do their palettes.
vec3 shadeOf(vec3 P, float v) {
  vec3 c = vec3(0.0);
  float sum = 0.0;
  float a = clamp(v * 4.0, 0.0, 1.0), b = clamp(v * 4.0 - 1.0, 0.0, 1.0);
  float e = clamp(v * 2.0 - 1.0, 0.0, 1.0);
  for (int k = 0; k < ${PIGMENTS.length}; k++) {
    vec3 d = P - PIGMENT[k];
    float w = exp(-16.0 * dot(d, d));
    c += w * mix(mix(mix(MEADOW[k], MEADOW2[k], a), WOOD[k], b), ACCENT[k], e);
    sum += w;
  }
  return c / sum;
}
// What a role (brightness, place in the palette, share of bare paper) is painted, linear.
vec3 inPaint(vec3 P, vec3 role) {
  vec3 c = mix(shadeOf(P, clamp(role.g, 0.0, 1.0)), vec3(1.0, 0.985, 0.95), clamp(role.b, 0.0, 1.0));
  c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, uTint);
  return c * c * role.r;
}
// The light running along the edge of a flower's wave.
vec3 frontGlow(vec2 xz) {
  vec3 g = vec3(0.0);
  for (int k = 0; k < ${FRONTS}; k++) {
    float d = (distance(xz, uFront[k].xy) - uFront[k].z) / 9.0;
    g += uFrontColor[k] * uFront[k].w * exp(-d * d);
  }
  return g;
}`;

export interface PaintOptions {
  /** Creased land: a \`aFold\` attribute holds the metres to each of a facet's folds. */
  land?: boolean;
  /**
   * Unfolds as its foot is painted: the width and height (shares) it is folded to until then.
   */
  shut?: readonly [number, number];
  /** Turns about its own z axis (a pinwheel's blades), at so many rad/s, once painted. */
  spin?: number;
  /** Rocks on the water. */
  float?: boolean;
  /** Takes its colour from an \`aInk\` instance attribute (pigment, cover), not the map. */
  own?: boolean;
  /** How far the sun behind it shows through the sheet (default 0.5; the land's is less). */
  thin?: number;
  /** Lit evenly from every side (a cloud: it never has a dark one). */
  even?: boolean;
  /** Water: every pigment runs toward blue in it, and bare it is a cool tracing paper. */
  water?: boolean;
  /** Extra vertex code after the shape is made (reads and writes \`transformed\`). */
  vertex?: { pars: string; body: string };
}

const uFoldLine = { value: 0.09 };
/** How strongly a fold shows as a line (live). */
export const foldLine = uFoldLine;

const uBare = { value: 0.2 };
/** How far white paper lights the folds of white paper beside it, which paint soaks up (live). */
export const bareLight = uBare;

/** The vertex half: unfolding, turning, rocking, and shrinking away with distance. */
function vertexPatch(shader: { vertexShader: string }, o: PaintOptions, depth = false): void {
  const varies = o.shut || o.spin || o.float;
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      /* glsl */ `#include <common>
varying vec3 vPaintPos;
varying vec2 vPaintRoot;
uniform float uPaintTime;
uniform vec2 uPaperRise;
${MAP_PARS}
${o.land ? 'attribute vec3 aFold;\nvarying vec3 vFold;' : ''}
${o.own ? 'attribute vec4 aInk;\nvarying vec4 vInk;' : ''}
${o.vertex?.pars ?? ''}`,
    )
    .replace(
      '#include <begin_vertex>',
      /* glsl */ `#include <begin_vertex>
${o.land ? 'vFold = aFold;' : ''}
${o.own ? 'vInk = aInk;' : ''}
vPaintRoot = vec2(0.5);
#ifdef USE_INSTANCING
{
  vec2 root = instanceMatrix[3].xz;
  float seed = fract(sin(dot(floor(root * 4.0), vec2(12.9898, 78.233))) * 43758.5453);
${o.own ? '' : '  vPaintRoot = vec2(seed, fract(seed * 57.31));'}
${
  varies
    ? /* glsl */ `  float pr = smoothstep(0.3, 0.95, paintMap(root).a);
  float turn = uPaintTime * ${(o.spin ?? 0).toFixed(3)} * (0.7 + 0.6 * seed) + seed * 6.28;
${
  o.spin
    ? `  if (pr > 0.0) {
    float ca = cos(turn), sa = sin(turn);
    transformed.xy = mat2(ca, sa, -sa, ca) * transformed.xy;
  }`
    : ''
}
${
  o.shut
    ? `  // It springs a little past open and settles.
  float un = pr + 0.3 * sin(pr * 3.14159) * pr;
  transformed.xz *= mix(${o.shut[0].toFixed(3)}, 1.0, un);
  transformed.y *= mix(${o.shut[1].toFixed(3)}, 1.0, un);`
    : ''
}
${
  o.float
    ? `  float rock = sin(uPaintTime * 0.9 + seed * 6.28) * 0.09;
  transformed.y += transformed.x * rock + 0.08 * sin(uPaintTime * 1.3 + seed * 20.0);`
    : ''
}
  ${
    // (In the shadow pass the "camera" is the sun's: nothing shrinks there.)
    depth
      ? ''
      : 'transformed *= 1.0 - smoothstep(uPaperRise.x, uPaperRise.y, distance(root, cameraPosition.xz));'
  }`
    : ''
}
}
#endif
${o.vertex?.body ?? ''}`,
    )
    .replace(
      '#include <project_vertex>',
      /* glsl */ `#include <project_vertex>
#ifdef USE_INSTANCING
  vPaintPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vPaintPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`,
    );
}

const optionKey = (o: PaintOptions): string =>
  `paper|${o.water ? 'w' : ''}${o.even ? 'e' : ''}${o.land ? 'l' : ''}${o.own ? 'o' : ''}${o.float ? 'f' : ''}${o.shut?.join() ?? ''}|${o.spin ?? 0}|${o.thin ?? ''}|${o.vertex?.body ?? ''}`;

/**
 * Makes a lit material of paper. Its vertex colours are not colours but roles: how bright a
 * part is, where in its pigment's palette it sits (0 the pigment, 0.5 its neighbour, 1 its
 * accent) and how much of it stays white. Bare, it is white paper with only a breath of those;
 * painted, each part takes its shade of whatever pigment lies on the map under it.
 */
export function withPaint<T extends THREE.Material>(m: T, o: PaintOptions = {}): T {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, paintUniforms, { uFoldLine, uBare });
    vertexPatch(shader, o);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
varying vec3 vPaintPos;
varying vec2 vPaintRoot;
${PAINT_PARS}
uniform float uFoldLine;
uniform float uBare;
${o.land ? 'varying vec3 vFold;' : ''}
${o.own ? 'varying vec4 vInk;' : ''}
vec3 gPigment = vec3(1.0);
float gSoak = 0.0;`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `{
  vec3 role = vColor.rgb;
  role.r *= 0.92 + 0.14 * vPaintRoot.x;
  role.g += (vPaintRoot.y - 0.5) * 0.34;
  float tide = 0.0;
${
  o.own
    ? '  gPigment = vInk.rgb;\n  gSoak = vInk.a;'
    : /* glsl */ `  vec4 lay = paintMap(vPaintPos.xz);
  gPigment = lay.rgb / max(lay.a, 0.004);
  gSoak = lay.a > 0.004 ? soak(lay.a, vPaintPos.xz, tide) : 0.0;`
}
${o.water ? '  gPigment = mix(gPigment, vec3(0.2, 0.62, 0.96), 0.5);' : ''}
  // Fibre in the bare sheet; the same blotches hold more or less of the pigment.
  vec2 fq = vPaintPos.xz * 0.09 + vPaintPos.y * vec2(0.05, 0.07);
  vec3 fib = texture2D(tFibre, fq).rgb;
  float grain = fib.r * 0.6 + texture2D(tFibre, fq * 3.7).b * 0.4 - 0.5;
  vec3 bare = uPaper * mix(1.0, role.r, 0.6) * (1.0 + grain * 0.07);
${o.water ? '  bare *= vec3(0.74, 0.86, 0.95);' : ''}
  vec3 wash = ${o.own ? 'mix(inPaint(gPigment, role), mix(gPigment * gPigment, vec3(1.0), role.b) * role.r, 0.6)' : 'inPaint(gPigment, role)'} * 1.16 * (1.0 + grain * 0.3) * (1.0 - tide * 0.3);
${
  o.land
    ? /* glsl */ `  // The folds: a fine line, pale where the pigment cracked off it, a shade on bare paper.
  float px = fwidth(vPaintPos.x) + fwidth(vPaintPos.z);
  // (At a facet's rim these run past its corners: held at 0, or the exp below runs to infinity.)
  vec3 fold = max(vFold, 0.0);
  vec3 q = smoothstep(vec3(0.12), vec3(0.24 + px), fold);
  float line = (1.0 - min(q.x, min(q.y, q.z))) * (1.0 - smoothstep(0.4, 2.6, px));
  // Light pools away from the folds and dims toward them, as on any creased sheet.
  float well = exp(-min(fold.x, min(fold.y, fold.z)) * 0.34);
  bare *= 1.03 - 0.12 * well;
  wash *= 1.05 - 0.17 * well;
  bare *= 1.0 - line * uFoldLine;
  wash = mix(wash, bare, line * uFoldLine * 1.8);`
    : ''
}
  diffuseColor.rgb = mix(bare, wash, gSoak);
  totalEmissiveRadiance += wash * uShine * gSoak;
  ${o.own ? '' : 'totalEmissiveRadiance += frontGlow(vPaintPos.xz);'}
}`,
      )
      // A fold seen exactly edge on has no area to take a normal from, and normalising nothing is
      // not a number: one such pixel, spread by the bloom, blacks out the whole frame.
      .replace(
        '#include <normal_fragment_begin>',
        /* glsl */ `#include <normal_fragment_begin>
#ifdef FLAT_SHADED
{
  vec3 facet = cross(fdx, fdy);
  float area = dot(facet, facet);
  normal = area > 0.0 ? facet * inversesqrt(area) : vec3(0.0, 0.0, 1.0);
}
#endif`,
      )
      // Paper is thin: the sun behind a sheet glows through it, and light creeps round a fold.
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
  vec3 sunny = directionalLights[0].color;
  sunny = mix(sunny, vec3(dot(sunny, vec3(0.34))), 0.5); // the sheet itself is white
  reflectedLight.indirectDiffuse += diffuseColor.rgb * sunny * RECIPROCAL_PI
    * (uBare * ${o.land || o.water ? '1.0' : '0.35'} * (1.0 - gSoak) * (1.0 - 0.75 * max(0.0, dot(normal, directionalLights[0].direction))) + ${o.land || o.water ? '0.05 + 0.3' : `${o.thin === undefined ? '0.18' : '0.3'} + ${(o.thin ?? 0.5).toFixed(2)}`} * max(0.0, -dot(normal, directionalLights[0].direction)));
${
  o.even
    ? /* glsl */ `#if NUM_HEMI_LIGHTS > 0
  reflectedLight.directDiffuse = vec3(0.0);
  reflectedLight.indirectDiffuse = diffuseColor.rgb * RECIPROCAL_PI
    * (mix(hemisphereLights[0].skyColor, hemisphereLights[0].groundColor, 0.3) + sunny * 0.62);
#endif`
    : ''
}
#endif`,
      )
      // The haze over painted land carries its colour; over bare land it is the paper's.
      .replace(
        '#include <fog_fragment>',
        /* glsl */ `#ifdef USE_FOG
{
  float ff = smoothstep(fogNear, fogFar, vFogDepth);
  vec3 air = fogColor * mix(vec3(1.0), 0.55 + 0.75 * gPigment * gPigment, gSoak * 0.6);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, air, ff);
}
#endif`,
      );
  };
  m.customProgramCacheKey = () => optionKey(o);
  return m;
}

/** The depth material a shape with this patch casts its shadow in, so that it matches. */
export function paintDepth(o: PaintOptions): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, paintUniforms);
    vertexPatch(shader, { ...o, own: false }, true);
  };
  m.customProgramCacheKey = () => `depth|${optionKey(o)}`;
  return m;
}

/** White paper, lit; its vertex colours are roles (see `withPaint`). */
export function paperMaterial(o: PaintOptions = {}, twoSided = false): THREE.MeshLambertMaterial {
  return withPaint(
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      // Every fold is a flat facet, whichever way it is bent just now.
      flatShading: true,
      side: twoSided ? THREE.DoubleSide : THREE.FrontSide,
    }),
    o,
  );
}

/** The two textures every paper material reads: the painted window and the paper's fibre. */
export class PaintTextures {
  readonly map: THREE.DataTexture;
  readonly fibre: THREE.DataTexture;
  /** The fibre's texels (the picture soaks its colours by the same blotches). */
  readonly blotches: Uint8Array<ArrayBuffer>;

  constructor(
    private readonly paint: PaintMap,
    seed: number,
  ) {
    this.map = new THREE.DataTexture(paint.data, paint.size, paint.size, THREE.RGBAFormat);
    this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping;
    this.map.magFilter = this.map.minFilter = THREE.LinearFilter;
    this.map.generateMipmaps = false;
    this.fibre = new THREE.DataTexture(
      (this.blotches = bakeNoiseTile(seed + 1950)),
      TILE,
      TILE,
      THREE.RGBAFormat,
    );
    this.fibre.wrapS = this.fibre.wrapT = THREE.RepeatWrapping;
    this.fibre.magFilter = THREE.LinearFilter;
    this.fibre.minFilter = THREE.LinearMipmapLinearFilter;
    this.fibre.generateMipmaps = true;
    this.fibre.needsUpdate = true;
    paintUniforms.tPaint.value = this.map;
    paintUniforms.tFibre.value = this.fibre;
    paintUniforms.uPaintSpan.value = paint.span;
  }

  /** Send the window to the shaders if it changed (256 kB, in a frame something was painted). */
  update(): void {
    if (!this.paint.dirty) return;
    this.paint.dirty = false;
    this.map.needsUpdate = true;
  }

  dispose(): void {
    this.map.dispose();
    this.fibre.dispose();
    paintUniforms.tPaint.value = EMPTY;
    paintUniforms.tFibre.value = EMPTY;
    for (const f of paintUniforms.uFront.value) f.set(0, 0, -1e4, 0);
  }
}
