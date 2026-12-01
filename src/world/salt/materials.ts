import * as THREE from 'three';
import { getToonGradient } from '../Terrain';
import { withMist } from '../Mist';

/** Seconds, shared by Salt Mirror's moving things (set in SaltWorld.frame). */
export const saltTime = { value: 0 };

/**
 * Flags: white cloth (each instance takes its colours) that ripples out from the pole, the
 * wave running along it, stronger toward the free edge (`aFlutter`).
 */
export function flagMaterial(): THREE.MeshToonMaterial {
  const m = withMist(
    new THREE.MeshToonMaterial({
      vertexColors: true,
      gradientMap: getToonGradient(),
      side: THREE.DoubleSide,
    }),
  );
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uSaltTime = saltTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aFlutter;\nuniform float uSaltTime;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
  float fPh = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
  float fw = sin(uSaltTime * 5.5 - transformed.x * 3.2 + fPh) + 0.4 * sin(uSaltTime * 9.0 - transformed.x * 5.0 + fPh * 2.0);
  transformed.z += fw * 0.16 * aFlutter;
  transformed.y -= aFlutter * aFlutter * 0.08;
#endif`,
      );
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}|saltflag`;
  return m;
}

/**
 * Flamingos in flight: each instance is one bird of a skein circling a lagoon. Its matrix is
 * only the circle's centre; `aFly` (radius, starting angle, speed in m/s with the turn's sign,
 * height) and `aSlot` (metres to the side and back in the skein, wingbeat phase) place it.
 * The bird flies along the circle's tangent, its wings (`aWing`) beating slow and deep.
 */
export function skeinMaterial(): THREE.MeshToonMaterial {
  const m = withMist(
    new THREE.MeshToonMaterial({
      vertexColors: true,
      gradientMap: getToonGradient(),
      side: THREE.DoubleSide,
    }),
  );
  const prev = m.onBeforeCompile.bind(m);
  m.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.uniforms.uSaltTime = saltTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aFly;
attribute vec3 aSlot;
attribute float aWing;
uniform float uSaltTime;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
  // Where along its circle the skein is, and the way it flies (the tangent).
  float skA = aFly.y + uSaltTime * aFly.z / aFly.x;
  float skS = sign(aFly.z);
  vec2 skDir = vec2(cos(skA), -sin(skA)) * skS;
  vec2 skRight = vec2(-skDir.y, skDir.x);
  float skC = skDir.y;
  float skSn = skDir.x;
  // Turn the bird to face its way (yaw about y: local +z onto skDir).
  objectNormal = vec3(objectNormal.x * skC + objectNormal.z * skSn, objectNormal.y,
    -objectNormal.x * skSn + objectNormal.z * skC);`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  // Slow, deep wingbeats, the skein rippling along its length.
  float skBeat = sin(uSaltTime * 4.2 + aSlot.z);
  transformed.y += skBeat * 0.55 * aWing * aWing + skBeat * 0.05;
  transformed = vec3(transformed.x * skC + transformed.z * skSn, transformed.y,
    -transformed.x * skSn + transformed.z * skC);
  vec2 skP = vec2(sin(skA), cos(skA)) * aFly.x - skDir * aSlot.y + skRight * aSlot.x;
  transformed += vec3(skP.x, aFly.w + sin(uSaltTime * 0.3 + aSlot.z) * 1.5, skP.y);`,
      );
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}|saltskein`;
  return m;
}

const lagoonVert = /* glsl */ `
#include <fog_pars_vertex>
varying vec3 vWorld;
varying vec2 vLocal;
void main() {
  vLocal = position.xz;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const lagoonFrag = /* glsl */ `
#include <fog_pars_fragment>
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uLight;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform float uTime;
uniform sampler2D tMirror;
uniform mat4 uMirrorMatrix;
uniform float uMirror;
varying vec3 vWorld;
varying vec2 vLocal;

float lHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float lNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(lHash(i), lHash(i + vec2(1.0, 0.0)), u.x), mix(lHash(i + vec2(0.0, 1.0)), lHash(i + 1.0), u.x), u.y);
}

void main() {
  float r = length(vLocal);
  vec2 p = vWorld.xz;
  // Red water: rust in the middle, pink toward the shallows, streaked where the algae drift
  // in bands, with pale wisps of borax foam.
  float band = lNoise(vec2(dot(p, vec2(0.03, 0.012)), dot(p, vec2(-0.012, 0.03))) * 3.0);
  vec3 col = mix(uDeep, uShallow, smoothstep(0.2, 1.0, r) * 0.8 + band * 0.25);
  float foam = smoothstep(0.72, 0.9, lNoise(p * 0.05 + vec2(uTime * 0.01, 0.0))) * smoothstep(0.5, 0.95, r);
  col = mix(col, uFoam, foam * 0.55);
  col *= uLight;
  vec2 g = vec2(cos(p.x * 0.13 + uTime * 0.8), cos(p.y * 0.11 + uTime * 0.6)) * 0.4
    + vec2(cos((p.x + p.y) * 0.27 - uTime * 1.2), cos((p.x - p.y) * 0.23 + uTime)) * 0.2;
  vec3 n = normalize(vec3(-g.x * 0.08, 1.0, -g.y * 0.08));
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  // The red water mirrors less than the clear film, more at a grazing look.
  vec3 refl = texture2DProj(tMirror, uMirrorMatrix * vec4(vWorld.x + n.x * 5.0, vWorld.y, vWorld.z + n.z * 5.0, 1.0)).rgb;
  vec3 h = normalize(uSunDir + v);
  refl += uSun * pow(max(dot(n, h), 0.0), 200.0) * 1.2 * smoothstep(-0.05, 0.1, uSunDir.y);
  float alpha = 1.0 - smoothstep(0.96, 1.08, r);
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
  #include <fog_fragment>
  // The reflection after the fog: it carries its own path's haze (as the shared water's).
  gl_FragColor.rgb = mix(gl_FragColor.rgb, refl, uMirror * (0.1 + 0.45 * fres));
}`;

/** Uniforms of the lagoons' red water (set per frame by Lagoons). */
export interface LagoonUniforms {
  [k: string]: THREE.IUniform;
}

export function lagoonMaterial(mirror: LagoonUniforms): THREE.ShaderMaterial {
  const u: LagoonUniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uDeep: { value: new THREE.Color('#7a2219') },
      uShallow: { value: new THREE.Color('#c4584a') },
      uFoam: { value: new THREE.Color('#f6eee6') },
      uLight: { value: new THREE.Color(1, 1, 1) },
      uSun: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uTime: { value: 0 },
    },
  ]);
  Object.assign(u, mirror);
  return new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: lagoonVert,
    fragmentShader: lagoonFrag,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
}
