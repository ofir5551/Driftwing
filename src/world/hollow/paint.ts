import * as THREE from 'three';
import { Config } from '../../core/Config';
import { bakeNoiseTile, TILE } from '../orbit/noiseTile';
import { getToonGradient } from '../Terrain';
import { withRoll } from './bend';
import { AROUND, RADIUS } from './roll';

/** Showers the land can show at once (those nearest the bird). */
export const SHOWERS = 8;

/** Shared by everything the Hollow paints; the World sets them each frame. */
export const paintUniforms = {
  tNoise: { value: null as THREE.Texture | null },
  /** Per shower: z, and how far its colour has come either way (m; below 0: none). */
  uShowers: {
    value: Array.from({ length: SHOWERS }, () => new THREE.Vector2(0, -1000)),
  },
  uTime: { value: 0 },
  /** The sheet's lowest line (flat x), over which the axis runs. */
  uAxis: { value: 0 },
  /** 0 by day .. 1 after dark. */
  uDark: { value: 0 },
  uLamps: { value: 1 },
  /** The haze the valley ends in, toward the sun and away from it, and the sun's glow in it. */
  uHaze: { value: new THREE.Color() },
  uBack: { value: new THREE.Color() },
  uGlow: { value: new THREE.Color() },
  /** From the eye to the sun, which hangs on the axis far down the valley. */
  uSunAt: { value: new THREE.Vector3(0, 0, 1) },
  /** Scenery grows out of the ground between these distances from the eye (m). */
  uRise: { value: new THREE.Vector2(800, 900) },
};

export function bakePaint(seed: number): THREE.DataTexture {
  const t = new THREE.DataTexture(bakeNoiseTile(seed + 61), TILE, TILE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  paintUniforms.tNoise.value = t;
  return t;
}

/** How far the land at z is in flower. */
export const BLOOM_PARS = /* glsl */ `
uniform vec2 uShowers[${SHOWERS}];
float bloomAt(float z) {
  float b = 0.0;
  for (int i = 0; i < ${SHOWERS}; i++)
    b = max(b, 1.0 - smoothstep(uShowers[i].y - 46.0, uShowers[i].y, abs(z - uShowers[i].x)));
  return b;
}`;

/** The haze in a direction: the air the far land melts into, and the dome, by the same sums. */
export const HAZE_PARS = /* glsl */ `
uniform vec3 uHaze;
uniform vec3 uBack;
uniform vec3 uGlow;
uniform vec3 uSunAt;
vec3 hazeAt(vec3 d) {
  float s = max(dot(d, uSunAt), 0.0);
  float s2 = s * s;
  float s8 = s2 * s2 * s2 * s2;
  vec3 c = mix(uBack, uHaze, smoothstep(-0.85, 0.35, d.z));
  return c + uGlow * (0.06 * s2 * s2 + 0.1 * s8 * s8 * s8);
}`;

/** Colours are written here as they look; light is reckoned on their squares, near enough. */
const DEEPEN = /* glsl */ `
vec3 deepen(vec3 c) { return c * (c * 0.94 + 0.06); }`;

/** Flower colours, by a number 0..1 (drifts of one kind, a few kinds to a hillside). */
const PETALS = /* glsl */ `
${DEEPEN}
vec3 petals(float h) {
  const vec3 P[6] = vec3[](vec3(1.0, 0.36, 0.56), vec3(1.0, 0.86, 0.9), vec3(0.58, 0.36, 0.95), vec3(1.0, 0.72, 0.1), vec3(1.0, 0.24, 0.16), vec3(0.36, 0.52, 1.0));
  return deepen(P[int(clamp(h, 0.0, 0.999) * 6.0)]);
}`;

/** The colours a hillside comes out in, one melting into the next (0..1). */
const MEADOW = /* glsl */ `
vec3 meadow(float t) {
  const vec3 rose = vec3(0.86, 0.17, 0.33);
  const vec3 blush = vec3(0.92, 0.55, 0.62);
  const vec3 violet = vec3(0.34, 0.17, 0.8);
  const vec3 gold = vec3(0.95, 0.6, 0.07);
  t = clamp(t, 0.0, 1.0) * 4.0;
  vec3 c = mix(gold, blush, smoothstep(0.7, 1.3, t));
  c = mix(c, rose, smoothstep(1.5, 2.1, t));
  return mix(c, violet, smoothstep(2.3, 2.9, t));
}`;

const FOG = /* glsl */ `
#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeAt(normalize(vRolled)), smoothstep(fogNear, fogFar, vFogDepth));
#endif`;

/** The land: painted per pixel from where it lies, \`aLand\` (bank, wood, field, village) and bloom. */
export function landMaterial(): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getToonGradient() });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, paintUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 aLand;\nvarying vec4 vLand;\nvarying vec3 vFlat;\nvarying float vBloom;\nvarying float vUp;\n' +
          BLOOM_PARS,
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvLand = aLand;\nvFlat = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvBloom = bloomAt(vFlat.z);\nvUp = normal.y;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
uniform sampler2D tNoise;
uniform float uDark;
uniform float uLamps;
varying vec4 vLand;
varying vec3 vFlat;
varying float vBloom;
varying float vUp;
varying vec3 vRolled;
${HAZE_PARS}
${PETALS}
${MEADOW}
float cell(vec2 p) {
  p.x = mod(p.x, ${(AROUND / 50).toFixed(1)});
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 landPaint(out vec3 lamp) {
  vec2 p = vFlat.xz;
  vec4 wide = texture2D(tNoise, p / 400.0);
  vec4 mid = texture2D(tNoise, p / 100.0);
  vec4 fine = texture2D(tNoise, p / 25.0);
  vec4 near_ = texture2D(tNoise, p / 6.25);
  float b = vBloom * smoothstep(0.0, 0.3, vBloom + (mid.r - 0.5) * 0.5);
  // Grass: sunburnt gold-green, and after rain deep emerald.
  vec3 dry = mix(vec3(0.47, 0.53, 0.19), vec3(0.68, 0.62, 0.3), smoothstep(0.35, 0.75, wide.r + (mid.b - 0.5) * 0.4));
  vec3 lush = mix(vec3(0.1, 0.46, 0.15), vec3(0.26, 0.62, 0.16), smoothstep(0.3, 0.7, wide.b + (mid.r - 0.5) * 0.5));
  vec3 c = mix(mix(dry, lush, 0.34), lush, b);
  c *= 0.84 + 0.2 * fine.r + 0.16 * near_.b;

  // Little fields, each of one crop, sown in rows one way or the other, hedged about.
  vec2 g = (p + (vec2(mid.r, mid.b) - 0.5) * 11.0) / vec2(50.0, 62.0);
  vec2 id = floor(g);
  vec2 f = fract(g);
  float h = cell(id);
  if (fract(h * 7.0) > 0.5) { float k = step(0.5, f.y); id.y += k * 0.37; f.y = fract(f.y * 2.0); h = fract(h + k * 0.43); }
  const vec3 CROP[6] = vec3[](vec3(0.86, 0.68, 0.33), vec3(0.38, 0.55, 0.22), vec3(0.56, 0.47, 0.74), vec3(0.9, 0.78, 0.28), vec3(0.58, 0.41, 0.26), vec3(0.6, 0.68, 0.32));
  vec3 crop = CROP[int(h * 5.999)];
  float s = fract(h * 13.0) > 0.5 ? p.x : p.y;
  float fw = fwidth(s);
  // Rows, each of its own plants close to, and broader bands of them from afar.
  float q = s * 3.1416 + (near_.r - 0.5) * 1.8;
  float rows = sin(q) * (1.0 - smoothstep(0.35, 1.1, fw));
  float bands = sin(s * 0.7854 + h * 6.0) * (1.0 - smoothstep(1.2, 4.0, fw));
  crop *= 0.93 + 0.1 * rows * (0.5 + near_.g) + 0.05 * bands + 0.3 * (fine.r - 0.5) + 0.22 * (near_.b - 0.5) * (1.0 - smoothstep(0.1, 0.6, fw));
  crop = mix(crop, crop * vec3(0.86, 1.2, 0.8) + vec3(0.0, 0.05, 0.0), b * 0.6);
  float tilled = smoothstep(0.42, 0.58, vLand.z + (mid.b - 0.5) * 0.3) * smoothstep(20.0, 26.0, vLand.x);
  c = mix(c, crop, tilled);
  vec2 e = min(f, 1.0 - f) * vec2(50.0, 40.0);
  float edge = min(e.x, e.y);
  float hedge = 1.0 + 1.1 * (fine.g - 0.3) + 0.8 * (near_.r - 0.5);
  c = mix(c, vec3(0.16, 0.31, 0.12) * (0.75 + 0.6 * near_.g), tilled * (1.0 - smoothstep(hedge, hedge + 0.35 + fwidth(edge) * 1.5, edge)) * 0.85);

  // Under the trees.
  c = mix(c, mix(vec3(0.13, 0.27, 0.09), vec3(0.1, 0.34, 0.12), b), vLand.y * 0.75);

  // Flowers, after the rain: drifts of one colour, dots close to, a wash from afar.
  float drift = smoothstep(0.36, 0.7, mid.g * 0.62 + fine.g * 0.2 + wide.r * 0.24) * b * (1.0 - vLand.y * 0.5);
  float dots = smoothstep(0.42, 0.7, near_.g + (fine.r - 0.5) * 0.3);
  float far_ = smoothstep(0.03, 0.25, fw);
  // (One hillside runs into the next as a dyer's colours do.)
  vec3 bed = meadow(wide.g * 1.25 + (mid.b - 0.5) * 0.5);
  bed *= 0.8 + 0.4 * fine.b;
  c = deepen(c);
  c = mix(c, bed, drift * mix(dots, 0.78, far_) * (1.0 - tilled * 0.8));

  // Steep ground shows its earth.
  c = mix(c, vec3(0.22, 0.13, 0.06) * (0.8 + 0.4 * fine.r), smoothstep(0.78, 0.6, vUp) * 0.7);
  // The towpath, along every bank; the sand by the water.
  float path = smoothstep(1.9, 1.3, abs(vLand.x - 15.0 + (mid.r - 0.5) * 2.0));
  c = mix(c, vec3(0.62, 0.44, 0.24) * (0.9 + 0.2 * near_.r), path * 0.9);
  c = mix(c, vec3(0.72, 0.56, 0.31) * (0.92 + 0.16 * fine.r), smoothstep(6.0, 1.0, vLand.x + (fine.b - 0.5) * 5.0));
  // A village's square and lanes.
  float paved = smoothstep(0.55, 0.75, vLand.w + (fine.r - 0.5) * 0.25);
  c = mix(c, vec3(0.58, 0.42, 0.29) * (0.86 + 0.28 * near_.b), paved * 0.85);
  // Lamplight on the ground about the houses.
  // (From across the valley the villages are its stars.)
  lamp = vec3(1.0, 0.5, 0.16) * smoothstep(0.1, 1.0, vLand.w) * uDark * uLamps * (0.42 + 1.5 * smoothstep(160.0, 420.0, length(vRolled)) * (0.5 + near_.g));
  // And what has flowered glows a little of itself after dark.
  lamp += bed * drift * mix(dots, 0.78, far_) * uDark * 0.2;
  return c;
}`,
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nvec3 lampLight;\ndiffuseColor.rgb = landPaint(lampLight);',
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lampLight * (0.35 + diffuseColor.rgb);',
      )
      .replace('#include <fog_fragment>', FOG);
  };
  m.customProgramCacheKey = () => 'hollow-land';
  return withRoll(m);
}

/** What a corner of a shape is (\`aPart\`). */
export const PART = {
  /** Its own colour. */
  plain: 0,
  /** Leaves: each tree its own green, and blossom after the rain. */
  leaf: 1,
  /** Lit after dark. */
  lamp: 2,
  /** A flower's head: there only after the rain. */
  petal: 3,
  /** Coloured by the thing's own hue (roofs, boats, kites). */
  hue: 4,
  /** White cloud. */
  cloud: 5,
} as const;

export interface PropOptions {
  /** Metres it sways at its top in the wind. */
  sway?: number;
  /** Turns about its own forward axis (sails; rad/s). */
  spin?: number;
  /** Rides the water. */
  float?: boolean;
  /** Draws back from the eye (a cloud the bird flies into parts for it). */
  parts?: boolean;
  /** m from the eye by which it has sunk into the ground (default: the scenery's own reach). */
  reach?: number;
  two?: boolean;
  /** Soft at its edges (clouds). */
  soft?: boolean;
}

/** Anything that stands on the land. */
export function propMaterial(o: PropOptions = {}): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap: getToonGradient(),
    side: o.two ? THREE.DoubleSide : THREE.FrontSide,
    transparent: o.soft ?? false,
    depthWrite: !o.soft,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, paintUniforms);
    const f = (v: number): string => v.toFixed(4);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
attribute float aPart;
attribute float aHue;
uniform float uTime;
uniform vec2 uRise;
varying float vPart;
varying float vHue;
varying float vBloom;
${o.soft ? 'varying vec3 vFace;\nvarying vec2 vTurn;\nuniform float uAxis;' : ''}
${BLOOM_PARS}`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
{
  vPart = aPart;
  vHue = aHue;
  vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vBloom = smoothstep(0.1 + 0.5 * aHue, 0.4 + 0.5 * aHue, bloomAt(root.z));
  ${o.spin ? `{ float a = uTime * ${f(o.spin)} + aHue * 6.0; float cs = cos(a), sn = sin(a); transformed.xy = mat2(cs, sn, -sn, cs) * transformed.xy; }` : ''}
  ${o.sway ? `{ float k = transformed.y * transformed.y; transformed.x += sin(uTime * 0.9 + root.x * 0.05 + root.z * 0.07) * k * ${o.sway.toFixed(6)}; transformed.z += cos(uTime * 0.7 + root.z * 0.06) * k * ${(o.sway * 0.7).toFixed(6)}; }` : ''}
  ${o.float ? 'transformed.y += 0.12 * sin(uTime * 1.1 + root.x + root.z); transformed.x += transformed.y * 0.06 * sin(uTime * 0.8 + root.z);' : ''}
  // Flowers open with the bloom.
  if (aPart > 2.5 && aPart < 3.5) transformed = mix(vec3(0.0), transformed, vBloom);
  ${o.parts ? 'transformed *= smoothstep(18.0, 75.0, distance(root, cameraPosition));' : ''}
  ${
    o.soft
      ? // Which way the skin faces once the sheet is rolled, to thin it where it turns away.
        `{ float t = (root.x - uAxis) / ${f(RADIUS)}; vTurn = vec2(cos(t), sin(t)); vFace = mat3(instanceMatrix) * normal; }`
      : ''
  }
  ${o.reach ? `transformed *= 1.0 - smoothstep(${f(o.reach * 0.7)}, ${f(o.reach)}, distance(root, cameraPosition));` : ''}
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
uniform float uDark;
uniform float uLamps;
varying float vPart;
varying float vHue;
varying float vBloom;
varying vec3 vRolled;
${o.soft ? 'varying vec3 vFace;\nvarying vec2 vTurn;' : ''}
${HAZE_PARS}
${PETALS}
vec3 blossom(float h) {
  return deepen(h < 0.42 ? vec3(1.0, 0.56, 0.7) : h < 0.66 ? vec3(1.0, 0.86, 0.88) : h < 0.82 ? vec3(0.76, 0.5, 0.98) : vec3(1.0, 0.72, 0.28));
}
vec3 dyed(float h) {
  return deepen(h < 0.5 ? vec3(0.9, 0.36, 0.23) : h < 0.72 ? vec3(0.94, 0.52, 0.28) : h < 0.88 ? vec3(0.25, 0.5, 0.68) : vec3(0.95, 0.72, 0.3));
}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
int part = int(vPart + 0.5);
if (part == 1) {
  vec3 leaf = diffuseColor.rgb;
  leaf *= mix(vec3(1.25, 1.05, 0.7), vec3(0.8, 1.0, 1.0), vHue);
  float shade = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) * 2.6;
  leaf = mix(leaf, mix(leaf * vec3(0.7, 1.25, 0.8), blossom(fract(vHue * 7.3)) * clamp(shade, 0.55, 1.15), step(fract(vHue * 3.7), 0.72)), vBloom);
  diffuseColor.rgb = leaf;
} else if (part == 3) diffuseColor.rgb *= petals(vHue);
else if (part == 4) diffuseColor.rgb *= dyed(vHue);
${
  o.soft
    ? `{
  vec3 f = normalize(vFace);
  f.xy = vec2(f.x * vTurn.x - f.y * vTurn.y, f.x * vTurn.y + f.y * vTurn.x);
  diffuseColor.a = smoothstep(0.08, 0.75, -dot(f, normalize(vRolled))) * 0.9;
}`
    : ''
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
if (part == 2) totalEmissiveRadiance += vec3(1.0, 0.56, 0.2) * 3.2 * uDark * uLamps;
else if (part == 1) totalEmissiveRadiance += diffuseColor.rgb * (0.05 + vBloom * (0.1 + 0.16 * uDark));
else if (part == 3) totalEmissiveRadiance += diffuseColor.rgb * (0.15 + 0.3 * uDark);
else if (part == 5) totalEmissiveRadiance += uHaze * 0.24;`,
      )
      .replace('#include <fog_fragment>', FOG);
  };
  m.customProgramCacheKey = () => `hollow-prop|${JSON.stringify(o)}`;
  return withRoll(m);
}

export function clearPaint(): void {
  for (const s of paintUniforms.uShowers.value) s.set(0, -1000);
  paintUniforms.tNoise.value = null;
}

/** m from the eye to the end of what is drawn. */
export const hollowFar = (): number => Config.hollow.reach;
