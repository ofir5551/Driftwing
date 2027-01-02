import * as THREE from 'three';
import { sunShadowUniforms } from '../../fx/SunShadows';
import { AIR, airUniforms, LIFT, WAYS } from './air';
import { FROST, GLOW, GREEN, TIDE } from './realms';

/** A thing that stands in every world: lit and dressed by whichever it is seen in. */
export const ALL = -1;

/** What a part of a shape is (its `aPart`). */
export const PART = {
  plain: 0,
  /** Foliage: each tree its own shade of it. */
  leaf: 1,
  /** A window or a lamp: lit after dark. */
  lamp: 2,
  /** Glows of itself, always, and more after dark. */
  glow: 3,
  /** The inner lip of a ring: the light of the world it leads to. */
  lip: 4,
  /** A roof or a sail: one of a few colours, by house. */
  hue: 5,
  /** A band of colour that stays as it is whatever lies on the rest (no snow, no moss). */
  clean: 6,
} as const;

const SHADE = /* glsl */ `
float shade = 1.0;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
{
  DirectionalLightShadow ls = directionalLightShadows[0];
  float lit = receiveShadow ? getShadow(directionalShadowMap[0], ls.shadowMapSize, ls.shadowIntensity, ls.shadowBias, ls.shadowRadius, vDirectionalShadowCoord[0]) : 1.0;
  float gone = smoothstep(uSunShadowFade.x, uSunShadowFade.y, distance(vAt.xz, uSunShadowFocus.xz));
  shade = world == uHere ? mix(lit, 1.0, max(gone, 1.0 - uCast)) : 1.0;
}
#endif`;

const SHADOW_PARS = /* glsl */ `
uniform vec3 uSunShadowFocus;
uniform vec2 uSunShadowFade;`;

/** The whole of a lit material's light and haze, in the place of three's own. */
function relight(
  shader: { fragmentShader: string },
  realm: number,
  pars: string,
  color: string,
  glow: string,
): void {
  const own = realm === ALL ? '' : `if (world != ${realm}) discard;`;
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      /* glsl */ `#include <common>
varying vec3 vAt;
varying vec3 vUp;
${WAYS}
${AIR}
${SHADOW_PARS}
${pars}`,
    )
    .replace(
      'vec4 diffuseColor = vec4( diffuse, opacity );',
      /* glsl */ `float first;
int world = worldAt(vAt, first);
${own}
vec4 diffuseColor = vec4( diffuse, opacity );
vec3 N = normalize(vUp);
vec3 eyeTo = vAt - cameraPosition;
float away = length(eyeTo);
vec3 lightUp = vec3(0.0);`,
    )
    .replace('#include <color_fragment>', color)
    .replace('#include <normal_fragment_begin>', 'vec3 normal = N;')
    .replace('#include <normal_fragment_maps>', '')
    .replace('#include <lights_lambert_fragment>', '')
    .replace(
      '#include <lights_fragment_begin>',
      `${SHADE}
${glow}
reflectedLight.directDiffuse = diffuseColor.rgb * lightIn(world, N, shade) + lightUp;`,
    )
    .replace('#include <lights_fragment_maps>', '')
    .replace('#include <lights_fragment_end>', '')
    .replace(
      '#include <fog_fragment>',
      'gl_FragColor.rgb = through(gl_FragColor.rgb, world, vAt, first);',
    );
}

/** Already has its own light: the shared lighting leaves it be. */
function own<T extends THREE.Material>(m: T): T {
  m.userData.cloudShadow = true;
  (m as unknown as { fog: boolean }).fog = false;
  return m;
}

/** Scattered dots: one to a cell, somewhere in it, each with a number of its own (`y`). */
const DOTS = /* glsl */ `
vec2 dotsAt(vec2 p, float r) {
  vec2 id = floor(p);
  vec3 q = fract(vec3(id.xyx) * vec3(0.1031, 0.103, 0.0973));
  q += dot(q, q.yzx + 33.33);
  vec2 h = fract((q.xx + q.yz) * q.zy);
  float d = length(p - id - 0.5 - (h - 0.5) * (1.0 - r * 2.0));
  return vec2(smoothstep(r, r * 0.6, d), fract(h.x * 7.3 + h.y * 3.1));
}`;

const LAND: readonly string[] = [
  // Green: meadow in two greens, drifts of flowers, worn paths of shade under the woods.
  /* glsl */ `
  vec3 c = mix(vec3(0.16, 0.36, 0.06), vec3(0.4, 0.58, 0.12), smoothstep(0.25, 0.75, broad.r));
  c = mix(c, vec3(0.62, 0.66, 0.2), 0.45 * smoothstep(0.55, 0.85, broad.b));
  c *= 0.86 + 0.28 * mid.r + (fine.b - 0.5) * 0.4 * close;
  // Drifts of flowers: dots close by, a wash of their colour from afar.
  float drift = smoothstep(0.56, 0.72, drifts.b) * (1.0 - wood) * smoothstep(0.8, 0.95, N.y);
  float which = drifts.r + (mid.b - 0.5) * 0.3;
  vec3 flower = which < 0.44 ? vec3(0.92, 0.12, 0.05) : which < 0.58 ? vec3(1.0, 0.74, 0.08) : vec3(1.0, 0.93, 0.95);
  vec2 d1 = dotsAt(at * 0.9, 0.3);
  vec2 d2 = dotsAt(mat2(0.8, 0.6, -0.6, 0.8) * at * 0.62, 0.3);
  float dots = max(d1.x * step(d1.y, 0.75), d2.x * step(d2.y, 0.8));
  c = mix(c, flower * (0.85 + 0.3 * d1.y), drift * mix(0.3, dots, close));
  c = mix(c, vec3(0.1, 0.22, 0.05), wood * 0.75);
  c = mix(c, vec3(0.5, 0.44, 0.32), smoothstep(0.82, 0.7, N.y) * 0.8);
  c = mix(c, vec3(0.74, 0.62, 0.38), smoothstep(2.4, 1.2, y + mid.r));
  c = mix(c, vec3(0.1, 0.24, 0.2), smoothstep(0.1, -2.5, y));`,
  // Tide: white sand, bright green crowns of islands, and under the sea a garden.
  /* glsl */ `
  vec3 c = mix(vec3(0.12, 0.42, 0.12), vec3(0.42, 0.62, 0.16), smoothstep(0.3, 0.7, broad.r));
  c *= 0.86 + 0.3 * mid.r + (fine.b - 0.5) * 0.36 * close;
  c = mix(c, vec3(0.07, 0.24, 0.08), wood * 0.7);
  c = mix(c, vec3(0.66, 0.5, 0.36), smoothstep(0.84, 0.7, N.y));
  vec3 sand = vec3(0.92, 0.78, 0.54) * (0.92 + 0.14 * mid.r + (fine.b - 0.5) * 0.14 * close);
  c = mix(c, sand, smoothstep(4.6, 2.9, y + mid.r * 1.6));
  // Wet where the last wave ran up.
  float wash = 0.45 + 0.5 * sin(uTime * 0.7 + mid.r * 7.0);
  c *= 1.0 - 0.34 * smoothstep(wash + 0.5, wash, y) * step(0.0, y);
  if (y < 0.5) {
    float deep = -y;
    vec3 bed = mix(sand, vec3(0.3, 0.42, 0.24), smoothstep(0.5, 0.64, broad.b) * 0.7);
    float reef = smoothstep(0.55, 0.66, drifts.r) * smoothstep(1.0, 3.5, deep);
    vec3 coral = mix(vec3(0.95, 0.36, 0.34), vec3(0.95, 0.66, 0.2), step(0.5, mid.b));
    coral = mix(coral, vec3(0.55, 0.3, 0.75), step(0.62, mid.r));
    bed = mix(bed, coral * (0.4 + 0.9 * fine.r), reef * 0.8);
    // The sun through ripples, a net of light over the sand.
    vec2 q = at * 0.07 + vec2(uTime * 0.012, uTime * 0.009);
    float net = texture2D(tNoise, q).g * texture2D(tNoise, q * 1.37 - uTime * 0.007).g;
    bed *= 0.78 + 1.5 * smoothstep(0.42, 0.72, net) * exp(-deep * 0.12) * closer;
    // Water takes the red first.
    bed *= exp(-deep * vec3(0.3, 0.055, 0.045));
    bed = mix(bed, uSea[1] * vec3(0.5, 0.9, 1.0), 1.0 - exp(-deep * 0.1));
    c = mix(c, bed, smoothstep(0.1, -0.5, y));
    // Foam where the sea laps the sand.
    float lap = y + 0.34 + 0.3 * sin(uTime * 0.7 + mid.r * 7.0);
    lightUp += vec3(0.75) * lightIn(1, N, 1.0) * smoothstep(0.34, 0.0, abs(lap)) * (0.35 + 0.65 * fine.g);
  }`,
  // Glow: deep moss, threads of light running under it from tree to tree.
  /* glsl */ `
  vec3 c = mix(vec3(0.075, 0.05, 0.2), vec3(0.16, 0.09, 0.34), smoothstep(0.25, 0.75, broad.r));
  c = mix(c, vec3(0.03, 0.2, 0.24), 0.8 * smoothstep(0.5, 0.75, broad.b));
  c *= 0.8 + 0.4 * mid.r + (fine.b - 0.5) * 0.5 * close;
  c = mix(c, vec3(0.05, 0.04, 0.14), wood * 0.5);
  c = mix(c, vec3(0.2, 0.14, 0.3), smoothstep(0.84, 0.7, N.y));
  float night = 0.5 + 0.7 * uDark[2];
  float line = texture2D(tNoise, at * 0.013 + (mid.rb - 0.5) * 0.05).r;
  float w = 0.008 + 0.02 * smoothstep(60.0, 500.0, away);
  float vein = smoothstep(w, w * 0.25, abs(line - 0.5));
  float run = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(broad.b * 40.0 - uTime * 0.9), 3.0);
  vec3 tone = mix(vec3(0.1, 0.85, 1.0), vec3(1.0, 0.25, 0.85), smoothstep(0.35, 0.65, broad.r));
  lightUp += tone * vein * run * night * 0.85 * (1.0 - smoothstep(200.0, 620.0, away) * 0.7);
  vec2 d1 = dotsAt(mat2(0.8, 0.6, -0.6, 0.8) * at * 0.42, 0.16);
  float spot = d1.x * step(d1.y, smoothstep(0.45, 0.75, drifts.b) * 0.7) * closer;
  lightUp += mix(vec3(0.3, 1.0, 0.75), vec3(1.0, 0.5, 0.9), step(0.5, fract(d1.y * 9.0))) * spot * night * 0.5;
  lightUp += vec3(0.05, 0.5, 0.6) * smoothstep(3.0, 0.2, y) * night * (0.5 + 0.5 * mid.g);
  c = mix(c, vec3(0.03, 0.14, 0.2), smoothstep(1.2, -1.0, y));`,
  // Frost: snow over everything, blue in its folds, bare rock where it can't lie.
  /* glsl */ `
  vec2 wind = vec2(at.x * 0.8 + at.y * 0.6, at.y * 0.8 - at.x * 0.6);
  // (Read well above the texture's own grain, which would show as a weave.)
  float rib = texture2D(tNoise, wind * vec2(0.022, 0.006), 2.5).r;
  float rib2 = texture2D(tNoise, wind * vec2(0.022, 0.006) + vec2(0.02, 0.0), 2.5).r;
  N = normalize(N + vec3(0.8, 0.0, -0.6) * (rib - rib2) * 1.1 * (1.0 - smoothstep(160.0, 520.0, away)));
  vec3 c = mix(vec3(0.62, 0.72, 0.88), vec3(0.84, 0.87, 0.92), smoothstep(0.3, 0.7, rib * 0.6 + broad.r * 0.4));
  c = mix(c, vec3(0.5, 0.62, 0.82), wood * 0.4);
  float bare = smoothstep(0.8, 0.66, normalize(vUp).y + (mid.r - 0.5) * 0.3);
  vec3 rock = mix(vec3(0.2, 0.23, 0.32), vec3(0.36, 0.38, 0.48), mid.r) * (0.75 + 0.5 * fine.r);
  c = mix(c, rock, bare);
  c = mix(c, vec3(0.5, 0.72, 0.88), smoothstep(1.0, 0.0, y));
  // Grains that catch the light as the eye moves past them.
  float g1 = texture2D(tNoise, at * 0.117 + eyeTo.xz / away * 0.06).a;
  lightUp += uSunLight[3] * g1 * (1.0 - bare) * (1.0 - smoothstep(10.0, 55.0, away)) * 1.1;`,
];

/** The land as one world has it. */
export function landMaterial(realm: number): THREE.MeshLambertMaterial {
  const m = own(new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, airUniforms, sunShadowUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vAt;\nvarying vec3 vUp;\n${LIFT}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `vec3 objectNormal = normal;
float steep = steeperIn(${realm}, position.y);
objectNormal = normalize(vec3(normal.x * steep, normal.y, normal.z * steep));`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
transformed.y = landIn(${realm}, position.y);
vAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
vUp = objectNormal;`,
      );
    relight(
      shader,
      realm,
      DOTS,
      /* glsl */ `{
  vec2 at = vAt.xz;
  float y = vAt.y;
  float wood = vColor.r;
  vec4 broad = texture2D(tNoise, at * 0.0031);
  vec4 drifts = texture2D(tNoise, at * 0.0071 + 0.37);
  vec4 mid = texture2D(tNoise, at * 0.027);
  vec4 fine = texture2D(tNoise, at * 0.21);
  float close = 1.0 - smoothstep(40.0, 150.0, away);
  float closer = 1.0 - smoothstep(70.0, 260.0, away);
  ${LAND[realm]}
  diffuseColor.rgb = c;
}`,
      '',
    );
  };
  m.customProgramCacheKey = () => `gates-land|${realm}`;
  return m;
}

export interface PropOptions {
  /** The world it stands in, or `ALL`. */
  realm: number;
  /** Stands over the sea on legs rather than going under (the drowned world's houses). */
  stilts?: boolean;
  /** Placed by its own height, not the land's. */
  fixed?: boolean;
  /** Only this share of the spots has one. */
  share?: number;
  /** Bends in the wind, by this much. */
  sway?: number;
  /** Turns about its own z axis, rad/s. */
  spin?: number;
  /** A leap out of the sea and back, over and over. */
  leap?: boolean;
  /** Drifts up into the sky, and starts again below. */
  rise?: boolean;
  /** Rocks on the water. */
  rock?: boolean;
}

const MOVE = (o: PropOptions): string =>
  [
    o.sway
      ? `{ float b = ${o.sway.toFixed(4)} * position.y * position.y;
  transformed.x += b * sin(uTime * 1.1 + root.x * 0.05 + root.z * 0.03);
  transformed.z += b * 0.6 * cos(uTime * 0.9 + root.z * 0.05); }`
      : '',
    o.spin
      ? `{ float a = uTime * ${o.spin.toFixed(3)} + seed * 6.28; float ca = cos(a), sa = sin(a);
  transformed.xy = mat2(ca, sa, -sa, ca) * transformed.xy; objectNormal.xy = mat2(ca, sa, -sa, ca) * objectNormal.xy; }`
      : '',
    o.leap
      ? `{ float a = (fract(uTime / 7.0 + seed) - 0.5) * 9.0; a = clamp(a, -2.2, 2.2); float ca = cos(a), sa = sin(a);
  vec2 yz = vec2(transformed.y + 8.0, transformed.z);
  transformed.y = yz.x * ca - yz.y * sa - 5.4; transformed.z = yz.x * sa + yz.y * ca;
  objectNormal.yz = vec2(objectNormal.y * ca - objectNormal.z * sa, objectNormal.y * sa + objectNormal.z * ca); }`
      : '',
    o.rise
      ? `{ float k = fract(uTime / 46.0 + seed);
  transformed *= smoothstep(0.0, 0.08, k) * smoothstep(1.0, 0.85, k) * (1.0 + 0.06 * sin(uTime * 2.0 + seed * 30.0));
  transformed.y += 4.0 + k * 78.0; transformed.x += 6.0 * sin(k * 9.0 + seed * 20.0); transformed.z += 6.0 * cos(k * 7.0 + seed * 11.0); }`
      : '',
    o.rock
      ? `{ float a = 0.09 * sin(uTime * 0.9 + seed * 6.28);
  transformed.y += transformed.x * a + 0.14 * sin(uTime * 1.2 + seed * 20.0); transformed.x -= transformed.y * a; }`
      : '',
  ].join('\n');

function propVertex(shader: { vertexShader: string }, o: PropOptions, depth: boolean): void {
  const lift =
    o.realm === ALL || o.fixed
      ? ''
      : `
  float low = landIn(${o.realm}, root.y);
  ${o.stilts ? 'low = max(low, 0.9);' : ''}
  ${!o.stilts && o.realm === TIDE ? 'if (low < 0.5) transformed *= 0.0;' : ''}
  transformed.y += (low - root.y) / tall;`;
  // (A depth shader only makes its normals for a displacement map: everything goes in later.)
  const at = depth ? '#include <begin_vertex>' : '#include <beginnormal_vertex>';
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      /* glsl */ `#include <common>
attribute float aPart;
varying vec3 vAt;
varying vec3 vUp;
varying float vPart;
varying float vSeed;
varying float vSide;
varying float vOver;
uniform float uTime;
uniform vec2 uRise;
${LIFT}`,
    )
    .replace(
      at,
      /* glsl */ `vec3 objectNormal = normal;
vec3 transformed = position;
vec3 root = vec3(0.0);
float tall = 1.0;
#ifdef USE_INSTANCING
  root = instanceMatrix[3].xyz;
  tall = length(instanceMatrix[1].xyz);
#endif
float seed = fract(sin(dot(root.xz, vec2(12.9898, 78.233))) * 43758.5453);
vSeed = seed;
vPart = aPart;
vSide = 0.0;
vOver = position.z;
${MOVE(o)}
${o.share !== undefined ? `if (fract(seed * 7.31) > ${o.share.toFixed(3)}) transformed *= 0.0;` : ''}
${lift}
${
  // (In the shadow pass the "camera" is the sun's: nothing shrinks there.)
  depth || o.realm === ALL
    ? ''
    : 'transformed *= 1.0 - smoothstep(uRise.x, uRise.y, distance(root.xz, cameraPosition.xz));'
}
#ifdef USE_INSTANCING
  vAt = (instanceMatrix * vec4(transformed, 1.0)).xyz;
  vUp = mat3(instanceMatrix) * objectNormal;
  // Which side of a ring the eye is on: which world its lip is lit by.
  vSide = dot(cameraPosition - root, instanceMatrix[2].xyz);
#else
  vAt = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vUp = mat3(modelMatrix) * objectNormal;
#endif`,
    )
    .replace('#include <begin_vertex>', '');
}

const key = (o: PropOptions): string => `gates-prop|${JSON.stringify(o)}`;

/** Everything that stands on the land. */
export function propMaterial(o: PropOptions, twoSided = false): THREE.MeshLambertMaterial {
  const m = own(
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: twoSided ? THREE.DoubleSide : THREE.FrontSide,
    }),
  );
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, airUniforms, sunShadowUniforms);
    propVertex(shader, o, false);
    relight(
      shader,
      o.realm,
      'varying float vPart;\nvarying float vSeed;\nvarying float vSide;\nvarying float vOver;',
      /* glsl */ `{
  vec3 c = vColor.rgb;
  if (!gl_FrontFacing) N = -N;
  float dark = uDark[world];
  if (vPart > 0.5 && vPart < 1.5) {
    c *= mix(vec3(0.82, 0.9, 0.9), vec3(1.2, 1.08, 0.8), fract(vSeed * 3.7));
    c *= 0.84 + 0.32 * texture2D(tNoise, vAt.xz * 0.11 + vAt.y * 0.07).r;
  } else if (vPart > 1.5 && vPart < 2.5) {
    lightUp += vec3(1.0, 0.56, 0.2) * 1.9 * dark * uLamps;
  } else if (vPart > 2.5 && vPart < 3.5) {
    lightUp += c * (0.5 + 1.1 * dark) * (0.85 + 0.15 * sin(uTime * 1.3 + vSeed * 40.0));
    c *= 0.5;
  } else if (vPart > 3.5 && vPart < 4.5) {
    // (What is past the ring's own plane is already seen in the world it leads to.)
    int to = vSide * vOver < 0.0 ? world : (world + (vSide < 0.0 ? 1 : 3)) & 3;
    float run = 0.6 + 0.4 * sin(atan(vAt.y, vAt.x + vAt.z) * 6.0 + uTime * 1.4);
    lightUp += uAccent[to] * (0.7 + 0.5 * dark) * run;
    c *= 0.4;
  } else if (vPart > 4.5 && vPart < 5.5) {
    float h = fract(vSeed * 5.3);
    ${
      o.realm === TIDE
        ? 'c *= h < 0.6 ? vec3(0.06, 0.24, 0.62) : h < 0.82 ? vec3(0.9, 0.34, 0.22) : vec3(0.05, 0.5, 0.55);'
        : o.realm === GLOW
          ? 'vec3 hue = h < 0.4 ? vec3(0.9, 0.16, 0.5) : h < 0.72 ? vec3(0.14, 0.45, 0.85) : vec3(0.5, 0.2, 0.9);\n    c *= hue; lightUp += c * (0.16 + 0.5 * dark);'
          : 'c *= h < 0.5 ? vec3(0.78, 0.2, 0.1) : h < 0.78 ? vec3(0.86, 0.4, 0.14) : vec3(0.32, 0.3, 0.42);'
    }
  }
  ${o.realm === FROST ? 'if (vPart < 1.5 || (vPart > 4.5 && vPart < 5.5)) c = mix(c, vec3(0.92, 0.96, 1.0), smoothstep(0.12, 0.5, N.y + (texture2D(tNoise, vAt.xz * 0.17).r - 0.5) * 0.4));' : ''}
  ${
    o.realm === ALL
      ? /* glsl */ `
  if (vPart < 0.5) {
    // The stone: weathered, and dressed by whatever world it is seen in.
    float grain = texture2D(tNoise, vec2(vAt.x + vAt.z, vAt.y) * 0.09).r;
    c *= 0.72 + 0.55 * grain;
    float lie = smoothstep(0.25, 0.75, N.y + (grain - 0.5) * 0.9);
    if (world == ${GREEN}) c = mix(c, vec3(0.2, 0.36, 0.08), lie * 0.85);
    else if (world == ${TIDE}) {
      c = mix(c, vec3(0.12, 0.2, 0.14), smoothstep(3.0, 0.6, vAt.y + grain * 2.0) * 0.8);
      c = mix(c, vec3(0.96, 0.9, 0.76), lie * 0.5);
    } else if (world == ${GLOW}) {
      c *= vec3(0.55, 0.48, 0.86);
      float moss = smoothstep(0.56, 0.7, texture2D(tNoise, vec2(vAt.x - vAt.z, vAt.y) * 0.06).b);
      lightUp += vec3(0.1, 0.8, 0.75) * moss * (0.12 + 0.3 * uDark[2]);
    } else c = mix(c * vec3(0.8, 0.88, 1.05), vec3(0.93, 0.97, 1.0), lie);
  }`
      : ''
  }
  diffuseColor.rgb = c;
}`,
      '',
    );
  };
  m.customProgramCacheKey = () => key(o);
  return m;
}

/** The depth material a shape with this patch casts its shadow in, so that it matches. */
export function propDepth(o: PropOptions): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, airUniforms);
    propVertex(shader, o, true);
  };
  m.customProgramCacheKey = () => `depth|${key(o)}`;
  return m;
}
