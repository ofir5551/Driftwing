import * as THREE from 'three';
import type { DayCycle } from '../DayCycle';
import { YARNS } from './wool';

const vert = /* glsl */ `
attribute vec3 aRib; // streamer / streamers, height fraction, across (0..1)
uniform float uTime;
varying vec3 vRib;
#include <fog_pars_vertex>
void main() {
  vRib = aRib;
  float spin = uTime * 0.8 + sin(aRib.y * 20.0 - uTime * 3.0 + aRib.x * 20.0) * 0.05;
  float c = cos(spin), s = sin(spin);
  vec3 p = vec3(position.x * c + position.z * s, position.y, -position.x * s + position.z * c);
  p.y += (aRib.z - 0.5) * 0.012;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const frag = /* glsl */ `
uniform float uTime;
uniform vec3 uLight;
uniform vec3 uYarn[4];
varying vec3 vRib;
#include <fog_pars_fragment>
void main() {
  float h = vRib.y;
  float x = abs(vRib.z - 0.5) * 2.0;
  float d = fract(h * 2.0 - uTime * 0.5 + vRib.x * 1.7);
  float wide = smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.72, 1.0, h));
  wide *= smoothstep(0.08, 0.16, d) * smoothstep(0.78, 0.66, d);
  if (x > wide) discard;
  // Two plies of wool, one colour of the year to a strand.
  vec3 c = uYarn[int(vRib.x * 3.999)];
  float twist = sin((h * 220.0 + vRib.z * 3.0));
  float fine = 1.0 - smoothstep(0.1, 0.5, fwidth(h * 35.0));
  c *= (0.95 + 0.2 * twist * fine) * (1.0 - 0.3 * x * x);
  gl_FragColor = vec4(c * uLight, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/**
 * The updrafts here are strands of wool winding up the air, one of each season's colour (the
 * shared streaks are light added to the scene, and would not show on snow).
 */
export function updraftMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: { value: 0 },
      uLight: { value: new THREE.Color(1, 1, 1) },
      uYarn: { value: YARNS },
    },
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.DoubleSide,
    fog: true,
  });
}

/** What the day's sun and sky give something soft and white, lit from all round (into `c`). */
export function softLight(c: THREE.Color, day: DayCycle): THREE.Color {
  const p = day.palette;
  c.copy(p.hemiSky).multiplyScalar(p.hemiIntensity * 0.24);
  c.r += p.sun.r * p.sunIntensity * 0.16;
  c.g += p.sun.g * p.sunIntensity * 0.16;
  c.b += p.sun.b * p.sunIntensity * 0.16;
  return c;
}
