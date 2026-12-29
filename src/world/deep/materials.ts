import * as THREE from 'three';
import { withRise } from '../Rise';
import { getToonGradient } from '../Terrain';
import { SEA_PARS, seaUniforms, withSea } from './sea';

const toon = (side: THREE.Side = THREE.FrontSide): THREE.MeshToonMaterial =>
  new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: getToonGradient(), side });

/** Value noise in space, and the paint and the living light that grow on rock under the sea. */
const GROWTH_PARS = /* glsl */ `
float gHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1130, 0.1370));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float gNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gHash(i), gHash(i + vec3(1, 0, 0)), f.x), mix(gHash(i + vec3(0, 1, 0)), gHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(gHash(i + vec3(0, 0, 1)), gHash(i + vec3(1, 0, 1)), f.x), mix(gHash(i + vec3(0, 1, 1)), gHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// Specks of living light: a point in some of the cells of a lattice, near its surface.
vec3 livingLight(vec3 w, float size, float share) {
  vec3 q = w / size;
  vec3 c = floor(q);
  float r = gHash(c + 3.1);
  if (r > share) return vec3(0.0);
  vec3 at = vec3(gHash(c + 7.7), gHash(c + 13.3), gHash(c + 21.9)) * 0.6 + 0.2;
  float d = length(fract(q) - at);
  float pulse = 0.6 + 0.4 * sin(uSeaTime * 1.3 + r * 200.0);
  vec3 hue = mix(vec3(0.1, 0.95, 0.85), vec3(0.42, 0.45, 1.0), step(share * 0.55, r));
  hue = mix(hue, vec3(1.0, 0.42, 0.75), step(share * 0.88, r));
  // Nothing left at the cell's sides, or its halo would end in a line.
  vec3 rim = smoothstep(0.0, 0.2, fract(q)) * smoothstep(1.0, 0.8, fract(q));
  return hue * pulse * (exp(-d * d * 60.0) * 1.5 + exp(-d * d * 12.0) * 0.16) * rim.x * rim.y * rim.z;
}`;

/**
 * Rock and sea floor, painted per pixel: broad mottling, crusts of pink, ochre and violet
 * coralline growth on what is steep, and, in the dark, specks of living light that brighten in
 * rings round the bird as it passes over. `sand` ripples what lies level (the ground).
 */
export function growthMaterial(sand: boolean): THREE.MeshToonMaterial {
  const m = toon();
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <clipping_planes_pars_fragment>',
        `#include <clipping_planes_pars_fragment>\n${GROWTH_PARS}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
{
  vec3 gN = inverseTransformDirection(normalize(vNormal), viewMatrix);
  float far = 1.0 - smoothstep(70.0, 240.0, distance(vSea, cameraPosition));
  float broad = gNoise(vSea * 0.085);
  float mid = gNoise(vSea * 0.33 + 4.0);
  float fine = mix(0.5, gNoise(vSea * 1.5 + 9.0), far);
  float steep = smoothstep(0.88, 0.62, gN.y);
  float paint = (broad - 0.5) * 0.36 + (mid - 0.5) * 0.36 + (fine - 0.5) * 0.4;
  diffuseColor.rgb *= 1.0 + paint * (${sand ? '0.45 + 0.55 * steep' : '1.0'});
  // Crusts: each patch its own colour, broken at the edges by the finer noise.
  float crust = smoothstep(0.52, 0.66, mid * 0.62 + fine * 0.38 + (broad - 0.5) * 0.3) * ${sand ? 'steep' : '(0.35 + 0.65 * steep)'};
  float hueAt = gNoise(vSea * 0.055 + 30.0);
  vec3 crustC = mix(vec3(0.52, 0.12, 0.2), vec3(0.6, 0.28, 0.07), smoothstep(0.38, 0.5, hueAt));
  crustC = mix(crustC, vec3(0.24, 0.13, 0.46), smoothstep(0.55, 0.66, hueAt));
  diffuseColor.rgb = mix(diffuseColor.rgb, crustC * (0.75 + 0.6 * fine), crust * 0.72);
  // Ledges stand out as lines of shade across a wall.
  float ledge = sin(vSea.y * 0.55 + broad * 9.0) * 0.5 + 0.5;
  diffuseColor.rgb *= 1.0 - 0.24 * steep * smoothstep(0.55, 0.95, ledge);
  ${
    sand
      ? /* glsl */ `// Sand lies in ripples, bent by the ground's own swells.
  float rip = sin(vSea.x * 1.15 + vSea.z * 0.55 + (mid + broad * 2.0) * 7.0);
  diffuseColor.rgb *= 1.0 + 0.085 * rip * (1.0 - steep) * far;`
      : ''
  }
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
{
  float dark = 1.0 - seaLight(vSea.y) * uDaylight * 1.7;
  float eyeD = distance(vSea, cameraPosition);
  if (dark > 0.05 && eyeD < 170.0) {
    dark = smoothstep(0.05, 0.75, dark);
    // Asleep, a faint scatter; awake round the bird, and rings of light run out from under it.
    float d = distance(vSea, uBird);
    float near = 1.0 - smoothstep(uWake * 0.35, uWake, d);
    float ring = 0.6 + 0.4 * sin(d * 0.42 - uSeaTime * 3.2);
    float awake = 0.26 + 1.5 * near * ring;
    vec3 lit = livingLight(vSea, 2.1, 0.3) + livingLight(vSea + 50.0, 5.3, 0.26) * 1.2;
    totalEmissiveRadiance += lit * dark * awake * uGlow * (1.0 - smoothstep(60.0, 170.0, eyeD));
  }
}`,
      );
  };
  m.customProgramCacheKey = () => `deep-growth-${sand}`;
  return withSea(m);
}

/** Wood, metal, marble and bone: plain toon under the sea. */
export function solidMaterial(range: THREE.Vector2): THREE.MeshToonMaterial {
  return withSea(withRise(toon(THREE.DoubleSide), range));
}

/** 0..1: how far the landmarks' own lamps are lit (dark water, or night). */
export const lampsLit = { value: 0 };

/**
 * A landmark's walls, washed by its own lamps in the dark (`wash`: their colour and strength),
 * so its shape and paint read from afar and not only its windows.
 */
export function siteMaterial(
  range: THREE.Vector2,
  wash: string,
  k: number,
): THREE.MeshToonMaterial {
  const m = toon(THREE.DoubleSide);
  const c = new THREE.Color(wash).multiplyScalar(k);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWash = { value: c };
    shader.uniforms.uLampsLit = lampsLit;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uWash;\nuniform float uLampsLit;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
{
  vec3 wN = inverseTransformDirection(normalize(vNormal), viewMatrix);
  // Strongest on what faces out and up, in broad uneven pools.
  float pool = 0.65 + 0.35 * sin(vSea.y * 0.5 + 1.0) * cos(vSea.x * 0.21 + vSea.z * 0.17);
  totalEmissiveRadiance += diffuseColor.rgb * uWash * uLampsLit * (0.62 + 0.38 * wN.y) * pool;
}`,
      );
  };
  m.customProgramCacheKey = () => 'deep-site';
  return withSea(withRise(m, range));
}

export function rockMaterial(range: THREE.Vector2): THREE.MeshToonMaterial {
  return withRise(growthMaterial(false), range);
}

/** Portholes, braziers, living lamps: HDR, veiled by the water like all else. */
export function glowMaterial(range: THREE.Vector2): THREE.MeshBasicMaterial {
  return withSea(withRise(new THREE.MeshBasicMaterial({ vertexColors: true }), range));
}

/**
 * What the current sways: coral fans a little, kelp a lot (`reach` metres at its top), all of it
 * leaning aside as the bird goes through. Bends about the foot, after the instance is placed.
 */
export function swayMaterial(range: THREE.Vector2, reach: number): THREE.MeshToonMaterial {
  const m = withSea(withRise(toon(THREE.DoubleSide), range));
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uSeaTime;\nuniform vec3 uBird;',
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
#ifdef USE_INSTANCING
{
  vec3 foot = instanceMatrix[3].xyz;
  vec4 at = instanceMatrix * vec4(transformed, 1.0);
  float up = at.y - foot.y;
  float k = ${reach > 2 ? 'position.y * position.y' : 'clamp(up / 3.5, 0.0, 1.4)'};
  float t = uSeaTime * 0.55 + foot.x * 0.021 + foot.z * 0.027;
  at.x += ${reach.toFixed(2)} * k * (sin(t - up * 0.045) + 0.35 * sin(t * 2.1 - up * 0.11 + foot.z));
  at.z += ${reach.toFixed(2)} * k * 0.7 * (cos(t * 0.8 - up * 0.05) + 0.3 * sin(t * 1.7 + foot.x));
  vec3 off = at.xyz - uBird;
  float d = length(off);
  at.xz += off.xz / max(length(off.xz), 0.5) * ${(reach * 0.62).toFixed(2)} * (1.0 - smoothstep(1.0, 11.0, d)) * smoothstep(0.0, 4.0, up);
  vSea = at.xyz;
  mvPosition = viewMatrix * at;
  gl_Position = projectionMatrix * mvPosition;
}
#endif`,
      );
  };
  const key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => `${key}|sway${reach}`;
  return m;
}

/**
 * What swims by its own body: whales and turtles and rays. Per instance `aSwim` = (phase, beat).
 * `kind` bends it: a whale rolls its whole back into the flukes' stroke, a manta beats its wings,
 * a turtle its flippers.
 */
export function swimMaterial(kind: 'whale' | 'manta' | 'turtle'): THREE.MeshToonMaterial {
  const m = withSea(toon(THREE.DoubleSide));
  const prev = m.onBeforeCompile.bind(m);
  const bend = {
    whale: /* glsl */ `
  float back = clamp((6.0 - transformed.z) / 24.0, 0.0, 1.0);
  transformed.y += 2.7 * back * back * sin(t - transformed.z * 0.085) + 0.2 * sin(t);
  float fin = smoothstep(3.2, 11.0, abs(transformed.x)) * step(-3.0, transformed.z);
  transformed.y += 1.7 * fin * sin(t * 0.5 + 1.0);
  transformed.z -= 1.2 * fin * cos(t * 0.5);`,
    manta: /* glsl */ `
  float wing = abs(transformed.x) / 3.6;
  transformed.y += 1.35 * wing * wing * sin(t - wing * 1.1) + 0.12 * sin(t + 2.0);
  transformed.x *= 1.0 - 0.1 * wing * abs(sin(t - wing));`,
    turtle: /* glsl */ `
  float arm = smoothstep(0.75, 2.2, abs(transformed.x)) * step(0.0, transformed.z);
  transformed.y += 1.1 * arm * sin(t);
  transformed.z -= 0.6 * arm * cos(t);`,
  }[kind];
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 aSwim;\nuniform float uSeaTime;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\n{\n  float t = uSeaTime * aSwim.y + aSwim.x;${bend}\n}`,
      );
  };
  const key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => `${key}|swim-${kind}`;
  return m;
}

/** Fish: whole schools moved in the shader, each fish on its lane, scattering from the bird. */
export function fishMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: seaUniforms,
    vertexShader: /* glsl */ `
${SEA_PARS}
attribute vec4 aHome;  // the round's middle, its radius
attribute vec4 aFish;  // its place along the round (rad), lane, height, own number
attribute vec4 aHue;   // colour; how much it shines by itself
attribute vec3 aRound; // which way round, the school's phase, whirling ball (1)
varying vec3 vCol;
varying vec3 vSea;
varying float vShine;
void main() {
  float n = aFish.w;
  float ball = aRound.z;
  float speed = mix(3.1, 4.6, ball) * (0.92 + 0.16 * n);
  float r = aHome.w + aFish.y;
  float a = aRound.y + aFish.x + aRound.x * uSeaTime * speed / max(aHome.w, 3.0);
  vec3 at = aHome.xyz + vec3(sin(a) * r, aFish.z, cos(a) * r);
  at += vec3(sin(uSeaTime * 0.7 + n * 60.0), 0.6 * sin(uSeaTime * 0.9 + n * 90.0), cos(uSeaTime * 0.6 + n * 40.0)) * 0.5;
  vec3 fwd = vec3(cos(a), 0.05 * sin(uSeaTime + n * 9.0), -sin(a)) * aRound.x;
  // Flinch: the school opens round the bird and closes behind it.
  vec3 off = at - uBird;
  float d = length(off);
  float fear = 1.0 - smoothstep(3.0, 14.0, d);
  at += normalize(off + vec3(0.001)) * fear * fear * 8.0;
  fwd = normalize(mix(fwd, off / max(d, 0.1), fear * 0.75) + vec3(0.0001));
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
  vec3 up = cross(fwd, side);
  float size = mix(1.25, 2.0, fract(n * 7.3)) * mix(1.15, 0.7, ball);
  vec3 p = position * size;
  p.x += 0.16 * size * sin(uSeaTime * (9.0 + 14.0 * fear) + n * 50.0 + position.z * 4.5) * (0.5 - position.z);
  vec3 w = at + side * p.x + up * p.y + fwd * p.z;
  vec3 nrm = side * normal.x + up * normal.y + fwd * normal.z;
  float l = seaLight(w.y);
  vec3 left = vec3(pow(l, 1.35), pow(l, 0.86), pow(l, 0.7));
  float lit = 0.42 + 0.58 * max(nrm.y, 0.0) + 0.35 * max(dot(nrm, uSunDir), 0.0);
  vec3 toLamp = uBird - w;
  float ld = max(length(toLamp), 0.1);
  float lamp = smoothstep(0.72, 0.97, dot(-toLamp / ld, uLampDir)) * (1.0 - smoothstep(20.0, uLampReach, ld));
  // Silver flanks flash as they turn through the light.
  float flash = pow(max(dot(nrm, normalize(uSunDir + normalize(cameraPosition - w))), 0.0), 18.0) * l;
  vCol = aHue.rgb * color * ((uGlint * 1.05 + uShallow * 0.35) * left * lit + vec3(uDark) * uDeep * 2.0 + uLamp * lamp * 0.7);
  vCol += uGlint * flash * 0.8;
  float dark = 1.0 - l * uDaylight * 1.6;
  vShine = aHue.a * smoothstep(0.1, 0.7, dark) * smoothstep(0.02, 0.0, abs(position.y + 0.02) - 0.05);
  vCol += aHue.rgb * aHue.a * smoothstep(0.1, 0.7, dark) * uGlow * 0.55 * (0.6 + 0.4 * sin(uSeaTime * 2.0 + n * 80.0));
  vSea = w;
  // Far fish sink to nothing in the blue rather than ending at a line.
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: /* glsl */ `
${SEA_PARS}
varying vec3 vCol;
varying vec3 vSea;
varying float vShine;
void main() {
  gl_FragColor = vec4(seaFog(vCol, vSea), 1.0);
  #include <colorspace_fragment>
}`,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
}

/**
 * Lantern jellyfish: a clear bell that pulses, its rim and veins alight, arms trailing. By day
 * near the surface it is glass; in the dark it is a lamp. A bird that lands on one dents it.
 */
export function jellyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...seaUniforms, uHit: { value: new THREE.Vector4(0, -999, 0, -99) } },
    vertexShader: /* glsl */ `
${SEA_PARS}
attribute float aArm;
attribute vec4 aJelly; // its rim's middle, radius
attribute float aOwn;
uniform vec4 uHit;     // where a bell was last sprung, and when
varying vec3 vN;
varying vec3 vSea;
varying vec3 vP;
varying float vArm;
varying float vOwn;
varying float vSpring;
void main() {
  float r = aJelly.w;
  float t = uSeaTime * (1.5 - r * 0.07) + aOwn * 40.0;
  // The bell closes quickly and opens slowly; the arms follow a beat behind.
  float beat = pow(0.5 + 0.5 * sin(t), 2.2);
  vec3 p = position;
  float bell = 1.0 - step(0.001, aArm);
  float low = 1.0 - smoothstep(0.0, 0.75, p.y);
  p.xz *= mix(1.0, 1.0 - 0.24 * beat * low, bell);
  p.y += bell * 0.1 * beat;
  float late = sin(t - aArm * 5.0);
  p.xz *= 1.0 - (1.0 - bell) * 0.16 * beat * (1.0 - aArm);
  p.x += (1.0 - bell) * aArm * 0.34 * sin(uSeaTime * 0.7 + aArm * 4.0 + aOwn * 30.0);
  p.z += (1.0 - bell) * aArm * 0.34 * cos(uSeaTime * 0.6 + aArm * 3.4 + aOwn * 50.0);
  p.y += (1.0 - bell) * 0.08 * late * aArm;
  float age = uSeaTime - uHit.w;
  float sprung = (1.0 - smoothstep(0.5, 2.0, distance(uHit.xyz, aJelly.xyz))) * exp(-age * 1.5) * step(0.0, age);
  vSpring = sprung;
  p.y *= 1.0 - 0.55 * sprung * cos(age * 11.0) * bell;
  p.xz *= 1.0 + 0.22 * sprung * cos(age * 11.0) * bell;
  vec3 w = aJelly.xyz + p * r;
  w.y += 0.9 * sin(uSeaTime * 0.35 + aOwn * 20.0);
  vN = normal;
  vP = position;
  vSea = w;
  vArm = aArm;
  vOwn = aOwn;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: /* glsl */ `
${SEA_PARS}
varying vec3 vN;
varying vec3 vSea;
varying vec3 vP;
varying float vArm;
varying float vOwn;
varying float vSpring;
void main() {
  vec3 v = normalize(cameraPosition - vSea);
  vec3 n = normalize(vN);
  float edge = pow(1.0 - abs(dot(n, v)), 2.0);
  vec3 hue = vOwn < 0.4 ? vec3(0.95, 0.42, 0.66) : vOwn < 0.72 ? vec3(0.28, 0.78, 1.0) : vec3(1.0, 0.68, 0.32);
  vec3 heart = mix(hue, vec3(1.0, 0.92, 0.85), 0.4);
  float dark = smoothstep(0.1, 0.75, 1.0 - seaLight(vSea.y) * uDaylight * 1.5);
  float a;
  vec3 col;
  if (vArm > 0.0) {
    a = (1.0 - vArm) * 0.6;
    col = hue * (0.25 + 0.95 * dark);
  } else {
    float ang = atan(vP.x, vP.z);
    float veins = smoothstep(0.86, 1.0, abs(cos(ang * 8.0))) * smoothstep(0.1, 0.8, length(vP.xz));
    float rim = smoothstep(0.16, 0.0, abs(vP.y - 0.03));
    float core = 1.0 - smoothstep(0.0, 0.62, length(vP.xz));
    a = 0.14 + 0.5 * edge + 0.3 * veins + 0.45 * rim + 0.34 * core;
    col = hue * (0.3 + 0.55 * edge) + (hue * (0.35 * veins + 0.9 * rim) + heart * 0.75 * core) * (0.35 + 1.15 * dark);
  }
  col *= mix(0.55, uGlow * 0.72, dark) * (1.0 + 2.2 * vSpring);
  col += uShallow * 0.3 * seaLight(vSea.y);
  a = clamp(a, 0.0, 0.92);
  float veil = seaVeil(distance(vSea, cameraPosition));
  gl_FragColor = vec4(seaFog(col, vSea), a * (1.0 - veil * veil));
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Streams of bubbles: each climbs from its foot in a wobble, growing, and starts again. */
export function bubbleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: seaUniforms,
    vertexShader: /* glsl */ `
${SEA_PARS}
attribute vec4 aStream; // foot, how high it runs
attribute vec4 aBub;    // sideways (2), phase, size
varying vec2 vUv;
varying float vA;
void main() {
  float speed = 6.5 + 4.0 * fract(aBub.z * 9.0);
  float h = fract(aBub.z + uSeaTime * speed / aStream.w);
  float y = aStream.y + h * aStream.w;
  float s = aBub.z * 80.0;
  vec3 c = vec3(aStream.x + aBub.x * (1.0 + h * 1.6), y, aStream.z + aBub.y * (1.0 + h * 1.6));
  c.x += 0.5 * sin(y * 0.6 + s);
  c.z += 0.5 * cos(y * 0.5 + s);
  float size = aBub.w * (0.6 + 0.9 * h) * step(y, uSurf - 0.3);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float d = distance(c, cameraPosition);
  vA = smoothstep(0.0, 0.05, h) * smoothstep(1.0, 0.85, h) * (1.0 - seaVeil(d)) * smoothstep(1.0, 5.0, d) * (1.0 - uOut);
  vA *= 0.35 + 0.65 * seaLight(y);
  vUv = position.xy;
  gl_Position = projectionMatrix * viewMatrix * vec4(c + (right * position.x + up * position.y) * size, 1.0);
}`,
    fragmentShader: /* glsl */ `
${SEA_PARS}
varying vec2 vUv;
varying float vA;
void main() {
  float r = length(vUv);
  float ring = smoothstep(1.0, 0.86, r) * (0.18 + 0.8 * smoothstep(0.5, 0.95, r));
  float spark = smoothstep(0.28, 0.0, distance(vUv, vec2(-0.38, 0.42)));
  float a = (ring + spark) * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4((uShallow * 0.9 + uGlint * 0.35 + 0.08) * a, 1.0);
  #include <colorspace_fragment>
}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
